const express = require('express')
const request = require('supertest')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { MongoMemoryServer } = require('mongodb-memory-server')
const { MongoClient } = require('mongodb')
const { prepareSourcing, mountPages } = require('../scripts/previewSupport')
const { run } = require('../scripts/sourcingCreationIndex')
const { definition } = require('../services/sourcingCreationIndex')

const id = '0123456789abcdef01234567'
describe('direct navigation in the isolated preview', () => {
  const web = express()
  let build
  beforeAll(() => {
    build = fs.mkdtempSync(path.join(os.tmpdir(), 'preview-pages-'))
    fs.writeFileSync(path.join(build, 'index.html'), '<main>market</main>')
    fs.writeFileSync(path.join(build, 'asset.css'), 'body{}')
    mountPages(web, build)
    web.get('/api/products/:id', (req, res) => res.json({ id: req.params.id }))
    web.use((_req, res) => res.status(404).json({ missing: true }))
  })
  afterAll(() => fs.rmSync(build, { recursive: true, force: true }))

  test.each([
    '/', '/login', '/register', '/auth/oidc/complete', '/forgot-password', '/reset-password',
    '/buyer', '/supplier', '/admin', '/stores', '/cart', '/favorites', '/opportunities',
    '/products/' + id + '?qty=12', '/stores/' + id + '/', '/suppliers/' + id,
    '/opportunities/' + id.toUpperCase()
  ])('GET %s returns the app entry point', async route => {
    await request(web).get(route).expect(200, '<main>market</main>').expect('Cache-Control', 'no-store')
  })

  test('real files and API requests keep their handlers', async () => {
    await request(web).get('/asset.css').expect(200, 'body{}')
    await request(web).get('/api/products/' + id).expect(200, { id })
    await request(web).head('/cart').expect(200).expect('Content-Type', /html/)
    await request(web).post('/buyer').expect(404, { missing: true })
  })
  test.each(['/api/missing', '/api/media/missing.png', '/static/main.js', '/missing',
    '/products/wrong', '/products/' + id + '/extra'])('GET %s stays missing', async route => {
    await request(web).get(route).expect(404, { missing: true })
  })
})

test('an external URI never enters the preview index procedure', async () => {
  await expect(prepareSourcing({ getUri: () => 'mongodb://example.invalid:27017/preview' }, 'preview'))
    .rejects.toThrow('loopback')
})

test('fresh preview, restart and incompatible index preserve the readiness boundary', async () => {
  const server = await MongoMemoryServer.create({ instance: { storageEngine: 'wiredTiger' } })
  const database = 'preview_only'
  const uri = server.getUri(database)
  const client = new MongoClient(uri)
  try {
    await client.connect()
    const check = () => run({ uri, database })
    expect(await check()).toEqual({ ready: false, created: false })
    await prepareSourcing(server, database)
    const collection = client.db().collection('sourcingrequests')
    const row = { buyerId: 'buyer', creationReceipt: { key: 'attempt' } }
    await collection.insertOne({ ...row })
    await prepareSourcing(server, database)
    expect(await check()).toEqual({ ready: true, created: false })
    await expect(collection.insertOne({ ...row })).rejects.toMatchObject({ code: 11000 })
    expect(await collection.countDocuments()).toBe(1)
    const conflict = client.db('incompatible').collection('sourcingrequests')
    await conflict.createIndex({ buyerId: 1 }, { name: definition.options.name })
    await expect(prepareSourcing(server, 'incompatible')).rejects.toThrow('incompatible')
    const existing = (await conflict.indexes()).find(i => i.name === definition.options.name)
    expect(existing.key).toEqual({ buyerId: 1 })
  } finally {
    await client.close()
    await server.stop()
  }
}, 90000)
