'use strict'

const { createHash, randomUUID } = require('node:crypto')
const mongoose = require('mongoose')
const { MongoMemoryServer } = require('mongodb-memory-server')
const { journal } = require('../services/merchantJournal')
const { register, verifyRegisters } = require('../services/merchantRegister')

jest.setTimeout(120000)
let server, db, owner, scope, ledger, heads, pages
const expense = (revision, value = 1) => ({ kind: 'expense', name: 'ن'.repeat(120), value, key: randomUUID(), revision })
function event(input) {
  const { name, value, kind, key, revision } = input
  return { name, value, kind, id: key, number: revision + 1, date: '2026-12-01T01:00:00.000Z',
    digest: createHash('sha256').update(JSON.stringify(input)).digest('hex') }
}
async function seed(n) {
  const events = Array.from({ length: n }, (_, i) => event(expense(i)))
  await heads.insertOne({ _id: scope, revision: n, events })
  return events
}

beforeAll(async () => {
  server = await MongoMemoryServer.create({ instance: { storageEngine: 'wiredTiger' } })
  await mongoose.connect(server.getUri('test_register_pages'))
  db = mongoose.connection.db
  heads = db.collection('merchant_registers')
  pages = db.collection('merchant_register_pages')
})
beforeEach(() => {
  const id = String(new mongoose.Types.ObjectId())
  owner = { id, ownerId: id, role: 'supplier' }
  scope = id + ':personal'
  ledger = register(owner)
})
afterAll(async () => {
  await mongoose.disconnect()
  if (server) await server.stop()
})

test('old small journals upgrade on write only, preserving order, scope and earlier operation keys', async () => {
  const input = expense(0, 15)
  const original = { _id: scope, revision: 1, events: [event(input)] }
  await heads.insertOne(original)
  expect((await ledger.read()).revision).toBe(1)
  expect(await ledger.save(input)).toMatchObject({ replay: true })
  expect(await heads.findOne({ _id: scope })).toEqual(original)
  expect(await register({ ...owner, organizationId: 'other' }).read()).toMatchObject({ revision: 0, journal: [] })
  await ledger.save(expense(1, 25))
  expect(await heads.findOne({ _id: scope })).toMatchObject({ revision: 2, format: 2, sealed: 0 })
  const state = await ledger.read()
  expect(state.journal.map(row => row.number)).toEqual([2, 1])
  expect(state.totals.expenses).toBe(40)
  await expect(ledger.save({ ...input, value: 99 })).rejects.toMatchObject({ code: 'CONFLICT' })
})

test('a valid old journal crosses the former 10 MiB cap without dropping the first or last receipt', async () => {
  const size = object => mongoose.mongo.BSON.calculateObjectSize(object)
  const first = expense(0)
  const events = [event(first)]
  const limit = 10 * 1024 * 1024
  let bytes = size({ events })
  for (;;) {
    const row = event(expense(events.length))
    const added = size(row) + String(events.length).length + 2
    if (bytes + added > limit) break
    bytes += added
    events.push(row)
  }
  const revision = events.length
  const next = expense(revision)
  expect(size({ events })).toBeLessThanOrEqual(limit)
  expect(size({ events: events.concat(event(next)) })).toBeGreaterThan(limit)
  await heads.insertOne({ _id: scope, revision, events })
  await ledger.save(next)
  expect((await heads.findOne({ _id: scope })).events).toHaveLength(1)
  expect((await pages.findOne({ scope })).end).toBe(revision)
  const state = await ledger.read()
  expect(state.revision).toBe(revision + 1)
  expect(state.totals.expenses).toBe(revision + 1)
  expect(state.journal.at(-1).id).toBe(first.key)
  expect(state.journal[0].id).toBe(next.key)
  expect(await ledger.save(first)).toMatchObject({ replay: true })
  await expect(ledger.save({ ...first, value: 4 })).rejects.toMatchObject({ code: 'CONFLICT' })
})

test('two initial writers and simultaneous page rolls have one winner and replay identical requests', async () => {
  const same = expense(0)
  const results = await Promise.all([ledger.save(same), ledger.save(same)])
  expect(results.map(r => r.replay).sort()).toEqual([false, true])
  const another = register({ ...owner, organizationId: 'two' })
  const secondScope = owner.id + ':two'
  await heads.insertOne({ _id: secondScope, revision: 256, events: Array.from({ length: 256 }, (_, i) => event(expense(i))) })
  const attempts = [expense(256, 2), expense(256, 3)]
  const batch = await Promise.allSettled(attempts.map(input => another.save(input)))
  expect(batch.filter(b => b.status === 'fulfilled')).toHaveLength(1)
  expect(batch.find(b => b.status === 'rejected').reason.code).toBe('CONFLICT')
  const winner = attempts[batch.findIndex(b => b.status === 'fulfilled')]
  expect(await another.save(winner)).toEqual({ id: winner.key, replay: true })
  expect(await pages.countDocuments({ scope: secondScope })).toBe(1)
  expect((await another.read()).totals.expenses).toBe(256 + winner.value)
  expect((await ledger.read()).totals.expenses).toBe(1)
})

test('a crash between staging and publication leaves the old head readable and retry reuses the staged page', async () => {
  await seed(256)
  const blocked = journal({ collection: name => name === 'merchant_registers'
    ? { findOne: query => heads.findOne(query), replaceOne: async () => { throw Error('power loss') } }
    : db.collection(name) }, scope)
  const next = expense(256, 42)
  await expect(blocked.append(await blocked.load(), event(next))).rejects.toThrow('power loss')
  expect(await pages.countDocuments({ scope })).toBe(1)
  expect((await ledger.read()).revision).toBe(256)
  await ledger.save(next)
  expect((await ledger.read()).totals.expenses).toBe(298)
  expect(await pages.countDocuments({ scope })).toBe(1)
  expect(await ledger.save(next)).toMatchObject({ replay: true })
})

test('independent page and head edits or removal cannot produce a partial book or accept another write', async () => {
  await seed(256)
  await ledger.save(expense(256))
  const page = await pages.findOne({ scope })
  const head = await heads.findOne({ _id: scope })
  const reject = async () => {
    await expect(ledger.read()).rejects.toMatchObject({ code: 'REGISTER_INTEGRITY' })
    await expect(ledger.save(expense(257))).rejects.toMatchObject({ code: 'REGISTER_INTEGRITY' })
  }
  await pages.updateOne({ scope }, { $inc: { 'events.0.value': 1 } })
  await reject()
  await expect(verifyRegisters(db)).rejects.toMatchObject({ code: 'REGISTER_INTEGRITY' })
  await pages.replaceOne({ scope }, page)
  await heads.updateOne({ _id: scope }, { $inc: { 'events.0.value': 1 } })
  await reject()
  await heads.deleteOne({ _id: scope })
  await reject()
  await heads.insertOne(head)
  await pages.deleteOne({ scope })
  await reject()
  await pages.insertOne(page)
  expect((await ledger.read()).revision).toBe(257)
})

test('incomplete and malformed legacy records are rejected instead of silently reset', async () => {
  const rows = await seed(2)
  for (const changes of [{ revision: 1 }, { revision: 2, events: [rows[1], rows[0]] },
    { events: [rows[0], { ...rows[1], id: rows[0].id }] }, { events: null }]) {
    await heads.updateOne({ _id: scope }, { $set: changes })
    await expect(ledger.read()).rejects.toMatchObject({ code: 'REGISTER_INTEGRITY' })
  }
})

test('a retry finishes an interrupted first receipt, and an orphaned receipt prevents a partial backup', async () => {
  const input = expense(0, 125)
  const writer = journal(db, scope)
  const snapshot = await writer.load()
  expect(await writer.append(snapshot, event(input))).toBe(true)
  // The first head was written just before the simulated interruption.
  const origins = db.collection('merchant_register_origins')
  expect(await origins.findOne({ _id: scope })).toBeNull()
  expect(await ledger.save(input)).toEqual({ replay: true, id: input.key })
  expect((await ledger.read()).totals.expenses).toBe(125)
  const receipt = await origins.findOne({ _id: scope })
  expect(receipt.hash).toMatch(/^[a-f0-9]{64}$/)
  await origins.updateOne({ _id: scope }, { $set: { hash: '0'.repeat(64) } })
  await expect(ledger.read()).rejects.toMatchObject({ code: 'REGISTER_INTEGRITY' })
  await origins.replaceOne({ _id: scope }, receipt)
  const head = await heads.findOne({ _id: scope })
  await heads.deleteOne({ _id: scope })
  await expect(verifyRegisters(db)).rejects.toMatchObject({ code: 'REGISTER_INTEGRITY' })
  await heads.insertOne(head)
  expect((await ledger.read()).revision).toBe(1)
})
