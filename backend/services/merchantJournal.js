'use strict'

const { createHash } = require('node:crypto')
const { BSON } = require('mongoose').mongo

// A register has a small mutable tail and immutable, ordered pages. The single
// conditional write to the tail is the commit point, also on standalone MongoDB.
const MAX_ROWS = 256
const PAGE_BYTES = 1024 * 1024
const durable = { writeConcern: { w: 'majority', j: true } }
const kinds = new Set(['count', 'client', 'expense', 'quote', 'sale', 'payment', 'reminder', 'done', 'return', 'shipment'])
const pageKey = (scope, end) => scope + ':' + String(end).padStart(16, '0')
const checksum = (scope, previous, revision, events) => createHash('sha256')
  .update(BSON.serialize({ scope, previous, revision, events })).digest('hex')

function inconsistent() {
  throw Object.assign(new Error('REGISTER_INTEGRITY'), { code: 'REGISTER_INTEGRITY', status: 503 })
}

function pageRange(scope, end) {
  return { _id: { $gte: pageKey(scope, 1), $lte: pageKey(scope, end) } }
}

function checkRows(rows, offset, seen) {
  if (!Array.isArray(rows)) inconsistent()
  for (const row of rows) {
    if (!row || row.number !== ++offset || !kinds.has(row.kind) ||
        typeof row.id !== 'string' || !/^[a-f0-9-]{36}$/i.test(row.id) || seen.has(row.id) ||
        typeof row.digest !== 'string' || !/^[a-f0-9]{64}$/.test(row.digest) ||
        typeof row.date !== 'string' || !Number.isFinite(Date.parse(row.date))) inconsistent()
    seen.add(row.id)
  }
}

function checkPage(scope, page, previous, start) {
  if (!Number.isSafeInteger(page.end) || !Array.isArray(page.events) || !page.events.length ||
      page.end !== start + page.events.length || page._id !== pageKey(scope, page.end) ||
      page.scope !== scope || page.previous !== previous ||
      page.hash !== checksum(scope, previous, page.end, page.events)) inconsistent()
}

function journal(db, scope) {
  const heads = db.collection('merchant_registers')
  const pages = db.collection('merchant_register_pages')

  // A small register might have no sealed pages. Keep independent evidence of
  // its first acknowledged entry so losing that one head cannot reset it.
  const origins = db.collection('merchant_register_origins')
  const firstHash = row => checksum(scope, null, 1, [row])
  async function load() {
    const origin = await origins.findOne({ _id: scope })
    let head = await heads.findOne({ _id: scope })
    if (!head) {
      if (origin) inconsistent()
      if (!await pages.findOne(pageRange(scope, Number.MAX_SAFE_INTEGER), { projection: { _id: 1 } })) {
        return { events: [], tail: [], revision: 0, sealed: 0, previous: null }
      }
      // Another writer may have committed after the first read.
      head = await heads.findOne({ _id: scope })
      if (!head) inconsistent()
    }
    const legacy = head.format === undefined
    if (legacy && (head.sealed !== undefined || head.hash !== undefined || head.previous !== undefined)) inconsistent()
    const { revision, events: tail } = head
    const sealed = legacy ? 0 : head.sealed
    if (!Number.isSafeInteger(revision) || !Number.isSafeInteger(sealed) || sealed < 0 ||
        !Array.isArray(tail) || sealed + tail.length !== revision || (!legacy && (head.format !== 2 || !tail.length))) inconsistent()

    let previous = null
    const events = [], seen = new Set()
    if (sealed) {
      // A later writer may already have staged the next page. Read just the
      // prefix referenced by this snapshot, never its uncommitted successor.
      for await (const page of pages.find(pageRange(scope, sealed)).sort({ _id: 1 })) {
        checkPage(scope, page, previous, events.length)
        checkRows(page.events, events.length, seen)
        for (const event of page.events) events.push(event)
        previous = page.hash
      }
    }
    if (events.length !== sealed || (!legacy && (head.previous !== previous ||
        head.hash !== checksum(scope, previous, revision, tail)))) inconsistent()
    checkRows(tail, sealed, seen)
    for (const event of tail) events.push(event)
    if (origin && (!events.length || origin.hash !== firstHash(events[0]))) inconsistent()
    return { events, tail, revision, sealed, previous, head, origin }
  }

  // Publish this only after the head exists. A retry after interruption
  // between these writes can complete the receipt without recording it twice.
  async function confirm(snapshot, record) {
    if (snapshot.origin) return
    const hash = firstHash(snapshot.events[0] || record)
    try {
      await origins.insertOne({ _id: scope, hash }, durable)
    } catch (error) {
      if (error.code !== 11000) throw error
      if ((await origins.findOne({ _id: scope }))?.hash !== hash) inconsistent()
    }
  }

  async function stage(snapshot) {
    const { previous, revision: end, tail: events } = snapshot
    const _id = pageKey(scope, end)
    const hash = checksum(scope, previous, end, events)
    try {
      await pages.insertOne({ _id, scope, previous, end, events, hash }, durable)
    } catch (error) {
      if (error.code !== 11000) throw error
      // Competing writers and recovery after a crash must reuse identical bytes.
      const existing = await pages.findOne({ _id })
      if (!existing || existing.hash !== hash) inconsistent()
      checkPage(scope, existing, previous, snapshot.sealed)
    }
    return hash
  }

  async function append(snapshot, record) {
    const { revision, tail, head } = snapshot
    if (record.number !== revision + 1) inconsistent()
    // Decide only from committed rows. All writers at this revision stage the
    // same page, even if the next operations have very different sizes.
    const roll = tail.length >= MAX_ROWS || BSON.calculateObjectSize({ events: tail }) >= PAGE_BYTES
    const previous = roll ? await stage(snapshot) : snapshot.previous
    const sealed = roll ? revision : snapshot.sealed
    const events = roll ? [record] : tail.concat(record)
    const hash = checksum(scope, previous, record.number, events)
    const next = { _id: scope, format: 2, revision: record.number, sealed, previous, events, hash }
    try {
      if (!head) {
        await heads.insertOne(next, durable)
        return true
      }
      const filter = { _id: scope, revision }
      if (head.format === 2) filter.hash = head.hash
      else filter.format = { $exists: false }
      const result = await heads.replaceOne(filter, next, durable)
      return result.matchedCount === 1
    } catch (error) {
      if (error.code !== 11000) throw error
      return false
    }
  }
  return { load, append, confirm }
}

// Offline, with writes stopped. Return counts only, never customer details.
async function checkJournals(db, project) {
  let registers = 0, entries = 0
  const scopes = new Set()
  for await (const { _id } of db.collection('merchant_registers').find({}, { projection: { _id: 1 } })) {
    if (typeof _id !== 'string') inconsistent()
    const { events } = await journal(db, _id).load()
    project(events)
    scopes.add(_id)
    registers++
    entries += events.length
  }
  for await (const { scope } of db.collection('merchant_register_pages').find({}, { projection: { scope: 1 } })) {
    if (!scopes.has(scope)) inconsistent()
  }
  for await (const { _id } of db.collection('merchant_register_origins').find({}, { projection: { _id: 1 } })) {
    if (!scopes.has(_id)) inconsistent()
  }
  return { registers, entries }
}

module.exports = { journal, checkJournals }
