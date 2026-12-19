'use strict'

const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { randomUUID } = require('node:crypto')
const mongoose = require('mongoose')
const { register } = require('../services/merchantRegister')

jest.setTimeout(180000)
let sandbox, storage, server
const owner = new mongoose.Types.ObjectId()
const actor = { role: 'supplier', id: String(owner), ownerId: String(owner) }
const expense = revision => ({ kind: 'expense', name: 'نقل', value: 2, key: randomUUID(), revision })
const counts = { registers: 1, entries: 513 }

beforeAll(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'jomla-office-durability-'))
  const home = jest.spyOn(os, 'homedir').mockReturnValue(sandbox)
  try { storage = require('../scripts/office-local') } finally { home.mockRestore() }
})
async function open(profile) {
  expect(path.relative(sandbox, profile.dbPath).split(path.sep)[0]).toBe('.jomla-synthetic-office')
  server = await storage.startDatabase(profile)
  await mongoose.connect(server.getUri(profile.database))
  return mongoose.connection.db
}
async function close() {
  await mongoose.disconnect()
  if (server) await server.stop({ doCleanup: false, force: false })
  server = undefined
}
async function seed(p) {
  const db = await open(p)
  await db.collection('suppliers').insertOne({ _id: owner })
  await storage.initialize(p, db, owner)
  return db
}
afterEach(close)
afterAll(() => {
  if (sandbox) fs.rmSync(sandbox, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 })
})

test('a paged register and media survive a restart and a separate restore without losing replay protection', async () => {
  const p = storage.profile('source')
  const db = await seed(p)
  fs.writeFileSync(path.join(p.uploads, 'photo.png'), Buffer.from([137, 80, 78, 71]))
  const ledger = register(actor)
  const first = expense(0)
  await ledger.save(first)
  for (let i = 1; i < counts.entries; i++) await ledger.save(expense(i))
  expect(await db.collection('merchant_register_pages').countDocuments()).toBe(2)
  const saved = await ledger.read()
  expect(saved.totals.expenses).toBe(1026)
  await close()

  const reopened = storage.profile('source', 'existing')
  expect(await storage.inspect(await open(reopened))).toEqual(counts)
  expect(await register(actor).read()).toEqual(saved)
  const archive = await storage.snapshot(reopened, server)
  expect(archive).toMatchObject({ ...counts, archive: expect.stringMatching(/^auto-/) })
  await expect(storage.snapshot(reopened, server, archive.archive)).rejects.toThrow(/exists/)
  await close()

  await expect(storage.offline('restore', archive.archive, 'source')).rejects.toThrow(/new profile/)
  expect(await storage.offline('restore', archive.archive, 'recovered')).toEqual(counts)
  const copy = storage.profile('recovered', 'existing')
  expect(copy.database).not.toBe(p.database)
  expect(fs.readFileSync(path.join(copy.uploads, 'photo.png'))).toEqual(Buffer.from([137, 80, 78, 71]))
  await open(copy)
  const restored = register(actor)
  expect(await restored.read()).toEqual(saved)
  expect(await restored.save(first)).toMatchObject({ replay: true })
  await restored.save(expense(counts.entries))
  expect((await restored.read()).revision).toBe(514)
  await close()
  await open(storage.profile('source', 'existing'))
  expect(await register(actor).read()).toEqual(saved)
})

test('damaged archive bytes fail validation before a target is created', async () => {
  const p = storage.profile('photos')
  await seed(p)
  fs.writeFileSync(path.join(p.uploads, 'item.png'), 'before')
  await close()
  await storage.offline('backup', 'photos', 'photos-safe')
  const root = path.dirname(path.dirname(p.ready))
  fs.writeFileSync(path.join(root, 'archive-photos-safe', 'media', 'item.png'), 'broken')
  await expect(storage.offline('restore', 'photos-safe', 'bad')).rejects.toThrow(/checksum/)
  expect(fs.existsSync(path.join(root, 'profile-bad'))).toBe(false)
  expect(fs.readFileSync(path.join(p.uploads, 'item.png'), 'utf8')).toBe('before')
})

test('invalid labels, incomplete profiles and lost identity never trigger a replacement seed', async () => {
  for (const name of ['..', 'a/b', '/tmp', 'profile.txt', 'a'.repeat(57), '']) {
    expect(() => storage.profile(name)).toThrow(/Invalid/)
  }
  expect(() => storage.profile('missing', 'existing')).toThrow(/not found/)
  storage.profile('incomplete')
  expect(() => storage.profile('incomplete')).toThrow(/reseed/)
  const p = storage.profile('identity')
  const db = await seed(p)
  await expect(storage.initialize(p, db, owner)).rejects.toThrow()
  await db.collection('office_preview_identity').updateOne({}, { $set: { owner: new mongoose.Types.ObjectId() } })
  await expect(storage.inspect(db)).rejects.toThrow(/identity/)
  await expect(storage.snapshot(p, server, 'invalid')).rejects.toThrow(/identity/)
  await close()
  fs.writeFileSync(p.ready, JSON.stringify({ format: 'jomla-office-rehearsal-v1', database: 'production' }))
  expect(() => storage.profile('identity')).toThrow(/metadata/)
})

test('an interrupted session gets an extra validated archive on the next start before any new writes', async () => {
  const p = storage.profile('interrupted')
  await seed(p)
  const fresh = await storage.beginSession(p, server)
  expect(fresh.recovered).toBeUndefined()
  const first = expense(0)
  await register(actor).save(first)
  await close() // No orderly session finish or shutdown archive.
  const same = storage.profile('interrupted', 'existing')
  await open(same)
  const recovered = await storage.beginSession(same, server)
  expect(recovered.recovered).toMatchObject({ registers: 1, entries: 1, archive: expect.stringMatching(/^auto-/) })
  expect(await register(actor).save(first)).toMatchObject({ replay: true })
  recovered.finish()
  const clean = await storage.beginSession(same, server)
  expect(clean.recovered).toBeUndefined()
  clean.finish()
})
