'use strict'

// Synthetic, loopback-only profiles. Never open an application URI or a
// caller-supplied database path. The disposable preview remains the default.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { MongoMemoryServer } = require('mongodb-memory-server')
const { MongoClient } = require('mongoose').mongo
const { backupDatabase, restoreDatabase, validateBackup } = require('../services/backup')

const root = path.join(os.homedir(), '.jomla-synthetic-office')
const label = /^[a-z][a-z0-9-]{0,55}$/
const marker = 'jomla-office-rehearsal-v1'

function safeDirectory(dir) {
  const stat = fs.lstatSync(dir)
  if (!stat.isDirectory() || stat.isSymbolicLink() || fs.realpathSync(dir) !== path.resolve(dir)) {
    throw Error('Unsafe office directory')
  }
}

function location(prefix, name) {
  if (typeof name !== 'string' || !label.test(name)) throw Error('Invalid local office name')
  if (!fs.existsSync(root)) fs.mkdirSync(root, { mode: 0o700 })
  safeDirectory(root)
  return path.join(root, prefix + '-' + name)
}

function profile(name, mode = 'open') {
  const dir = location('profile', name)
  const fresh = !fs.existsSync(dir)
  if (!fresh && mode === 'restore') throw Error('A restore requires a new profile')
  if (fresh && mode === 'existing') throw Error('Profile not found')
  const dbPath = path.join(dir, 'data')
  const uploads = path.join(dir, 'media')
  const logs = path.join(dir, 'logs')
  const ready = path.join(dir, 'ready.json')
  let database
  if (fresh) {
    fs.mkdirSync(dir, { mode: 0o700 })
    fs.mkdirSync(dbPath, { mode: 0o700 })
    if (mode !== 'restore') fs.mkdirSync(uploads, { mode: 0o700 })
    fs.mkdirSync(logs, { mode: 0o700 })
    database = 'office_' + randomUUID().replace(/-/g, '')
  } else {
    for (const child of [dir, dbPath, uploads, logs]) safeDirectory(child)
    if (!fs.existsSync(ready) || !fs.lstatSync(ready).isFile() || !fs.existsSync(path.join(dbPath, 'WiredTiger'))) {
      throw Error('Incomplete office profile. Refusing to reseed.')
    }
    const saved = JSON.parse(fs.readFileSync(ready, 'utf8'))
    if (saved.format !== marker || !/^office_[a-f0-9]{32}$/.test(saved.database)) throw Error('Invalid profile metadata')
    database = saved.database
  }
  return { dbPath, uploads, logs, ready, database, fresh }
}

async function startDatabase(p) {
  if (process.env.NODE_ENV !== 'test') throw Error('Local office only')
  return MongoMemoryServer.create({ instance: { ip: '127.0.0.1', storageEngine: 'wiredTiger',
    dbPath: p.dbPath, dbName: p.database, args: ['--wiredTigerCacheSizeGB', '0.25'] } })
}

async function inspect(db) {
  const info = await db.collection('office_preview_identity').findOne({ _id: marker })
  if (!info || !await db.collection('suppliers').findOne({ _id: info.owner }, { projection: { _id: 1 } })) {
    throw Error('Missing preview identity. Refusing to reseed.')
  }
  const { verifyRegisters } = require('../services/merchantRegister')
  return verifyRegisters(db)
}

async function initialize(p, db, owner) {
  if (!p.fresh || db.databaseName !== p.database) throw Error('Expected a fresh local profile')
  if (owner) await db.collection('office_preview_identity').insertOne({ _id: marker, owner },
    { writeConcern: { w: 'majority', j: true } })
  const counts = await inspect(db)
  fs.writeFileSync(p.ready, JSON.stringify({ format: marker, database: p.database }), { flag: 'wx', mode: 0o600 })
  return counts
}

// Called before accepting requests or after draining all writers. Each
// destination is exclusive, and the existing backup service checks every file.
async function snapshot(p, server, name) {
  const uri = server.getUri(p.database)
  const client = new MongoClient(uri)
  let counts
  try {
    await client.connect()
    counts = await inspect(client.db(p.database))
  } finally { await client.close() }
  if (!name && !counts.entries) return counts
  const id = name || 'auto-' + randomUUID()
  const output = location('archive', id)
  await backupDatabase({ uri, output, uploads: p.uploads, includeMedia: true })
  await validateBackup(output)
  return { ...counts, archive: id }
}

// Only after WiredTiger owns this profile. An interrupted process leaves
// this marker behind. Checkpoint the recovered book before accepting writes.
async function beginSession(p, server) {
  const active = path.join(path.dirname(p.ready), 'session-active')
  const interrupted = fs.existsSync(active)
  if (interrupted) {
    if (!fs.lstatSync(active).isFile() || fs.readFileSync(active, 'utf8') !== p.database) {
      throw Error('Invalid local office session marker')
    }
  } else {
    fs.writeFileSync(active, p.database, { mode: 0o600, flag: 'wx' })
  }
  const recovered = interrupted ? await snapshot(p, server) : undefined
  return { recovered, finish: () => fs.unlinkSync(active) }
}

async function offline(action, source, target) {
  if (!['backup', 'restore'].includes(action) || !source || !target) throw Error('Expected backup PROFILE ARCHIVE or restore ARCHIVE NEW_PROFILE')
  const saving = action === 'backup'
  const archive = location('archive', saving ? target : source)
  if (!saving) {
    safeDirectory(archive)
    const { manifest } = await validateBackup(archive)
    if (!manifest.media.included || !manifest.collections.some(c => c.name === 'office_preview_identity')) {
      throw Error('Expected a complete local office backup')
    }
  }
  const p = profile(saving ? source : target, saving ? 'existing' : 'restore')
  // WiredTiger must acquire the data directory lock. No backup can run
  // through this command while a preview owns that directory.
  const server = await startDatabase(p)
  try {
    if (saving) return await snapshot(p, server, target)
    const uri = server.getUri(p.database)
    await restoreDatabase({ uri, archive, targetDatabase: p.database, confirmTarget: p.database,
      configuredProductionUri: 'mongodb://127.0.0.1:1/disabled_original', mediaTarget: p.uploads })
    const client = new MongoClient(uri)
    try {
      await client.connect()
      return await initialize(p, client.db(p.database))
    } finally { await client.close() }
  } finally { await server.stop({ doCleanup: false, force: false }) }
}

if (require.main === module) {
  process.env.NODE_ENV = 'test'
  require('dotenv').config = () => ({ parsed: {} })
  process.env.MONGODB_URI = 'mongodb://127.0.0.1:1/disabled_original'
  process.env.DISABLE_REDIS = '1'
  if (process.argv.length !== 5) throw Error('Use backup PROFILE ARCHIVE or restore ARCHIVE NEW_PROFILE')
  offline(...process.argv.slice(2))
    .then(counts => console.log(JSON.stringify(counts)))
    .catch(error => { console.error('Office copy failed:', error.message); process.exitCode = 1 })
}

module.exports = { profile, startDatabase, inspect, initialize, snapshot, beginSession, offline }
