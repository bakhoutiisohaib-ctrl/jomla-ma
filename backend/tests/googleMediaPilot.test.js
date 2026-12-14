process.env.JWT_SECRET = 'isolated-merchant-preview-test-only'
const express = require('express')
const mongoose = require('mongoose')
const request = require('supertest')
const { MongoMemoryServer } = require('mongodb-memory-server')
const fs = require('fs')
const os = require('os')
const path = require('path')
const sharp = require('sharp')
const { mediaFixture, extraPhotos, png } = require('./helpers/mediaFixture')
const Supplier = require('../models/Supplier')
const BackgroundJob = require('../models/BackgroundJob')
const Product = require('../models/Product')
const MediaAsset = require('../models/MediaAsset')
const { generateToken } = require('../middleware/auth')
const { createWorker } = require('../services/jobQueue')
const handlers = require('../services/jobHandlers')
const { requestPreview, enabledFor } = require('../services/googleMediaProvider')

const app = express()
app.use(express.json())
app.use('/api/product-ai', require('../routes/productAI'))
app.use('/api/jobs', require('../routes/jobs'))
app.use((error, req, res, next) => res.status(error.status || 500).json({ code: error.code }))
const route = '/api/product-ai/google-media'
const worker = createWorker({ handlers })
const originalFetch = global.fetch
const original = { ...process.env }
const simulated = jest.fn()
const credential = 'fixture-'.repeat(4)
let mongo, sandbox, owner, other, admin, images, foreign
const auth = who => ({ Authorization: 'Bearer ' + generateToken(who) })
const selection = (patch = {}) => ({ images, kind: 'image', googleConsent: true, hasImageRights: true, ...patch })
const post = (patch, who = owner) => request(app).post(route).set(auth(who)).send(selection(patch))
const status = async id => (await request(app).get('/api/jobs/' + id).set(auth(owner)).expect(200)).body.job
const inline = (type, data, mime_type) => ({ type, data: data.toString('base64'), mime_type })
const response = (content, change = {}) => Response.json({ status: 'completed', steps: [
  { type: 'user_input', content: [inline('image', Buffer.from('never return user input'), 'image/png')] },
  { type: 'model_output', content: [content] }
], ...change })
const run = async () => expect(await worker.runOnce()).toBe(true)

beforeAll(async () => {
  global.fetch = simulated
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'jomla-google-preview-'))
  process.env.UPLOADS_DIR = sandbox
  mongo = await MongoMemoryServer.create({ instance: { storageEngine: 'wiredTiger' } })
  await mongoose.connect(mongo.getUri())
  await BackgroundJob.init()
  const account = (name, role = 'supplier') => Supplier.create({ name, role, email: name + '@preview.test', password: 'fixture-only' })
  owner = await account('owner')
  other = await account('other')
  admin = await account('admin', 'admin')
  const buffer = await sharp(png).withMetadata().png().toBuffer()
  images = [await mediaFixture(owner, { buffer }), ...await extraPhotos(owner)]
  foreign = await mediaFixture(other)
}, 120000)

beforeEach(async () => {
  simulated.mockReset()
  await BackgroundJob.deleteMany({})
  await Supplier.updateOne({ _id: owner._id }, { isActive: true })
  Object.assign(process.env, {
    NODE_ENV: 'development', JOB_WORKER_MODE: 'embedded', JOMLA_GOOGLE_MEDIA_PILOT: 'true',
    JOMLA_GOOGLE_MEDIA_OWNER: String(owner._id), JOMLA_GOOGLE_MEDIA_API_KEY: credential
  })
})
afterEach(() => {
  process.env.NODE_ENV = 'test'
  delete process.env.JOMLA_GOOGLE_MEDIA_PILOT
})
afterAll(async () => {
  await worker.stop()
  await mongoose.disconnect()
  if (mongo) await mongo.stop()
  if (sandbox) fs.rmSync(sandbox, { recursive: true, force: true })
  global.fetch = originalFetch
  for (const key of ['UPLOADS_DIR', 'NODE_ENV', 'JOB_WORKER_MODE', 'JOMLA_GOOGLE_MEDIA_PILOT', 'JOMLA_GOOGLE_MEDIA_OWNER', 'JOMLA_GOOGLE_MEDIA_API_KEY']) {
    if (original[key] === undefined) delete process.env[key]
    else process.env[key] = original[key]
  }
})

test.each([
  ['JOMLA_GOOGLE_MEDIA_PILOT', 'false'], ['JOMLA_GOOGLE_MEDIA_PILOT', ''],
  ['JOMLA_GOOGLE_MEDIA_OWNER', ''], ['JOMLA_GOOGLE_MEDIA_API_KEY', ''],
  ['NODE_ENV', 'production'], ['NODE_ENV', 'test'], ['JOB_WORKER_MODE', 'external']
])('closed for %s=%s, irrespective of existing Google services', async (name, value) => {
  process.env[name] = value
  expect(enabledFor(owner._id)).toBe(false)
  await request(app).get(route).set(auth(owner)).expect(404)
  await post().expect(404)
  expect(await BackgroundJob.countDocuments()).toBe(0)
  expect(simulated).not.toHaveBeenCalled()
})

test('only the named owner may opt in, never visitors, admins or neighbours', async () => {
  await request(app).get(route).set(auth(owner)).expect(200, { available: true })
  await request(app).post(route).send(selection()).expect(401)
  await post({}, other).expect(404)
  await post({}, admin).expect(404)
  expect(simulated).not.toHaveBeenCalled()
})

test('requires explicit transfer and rights consent, three different owned references, no prompt or remote URL', async () => {
  const repeat = await mediaFixture(owner)
  for (const patch of [
    { googleConsent: false }, { googleConsent: 'true' }, { hasImageRights: false }, { kind: 'text' },
    { prompt: 'custom' }, { images: images.slice(0, 2) }, { images: [...images, foreign] },
    { images: [images[0], repeat, images[1]] }, { images: [images[0], images[1], images[0]] },
    { images: [images[0], images[1], foreign] }, { images: [images[0], images[1], 'https://example.org/image.png'] }
  ]) await post(patch).expect(400)
  expect(await BackgroundJob.countDocuments()).toBe(0)
  expect(simulated).not.toHaveBeenCalled()
})

test('racing requests, replay and a different selection cannot incur a second image attempt', async () => {
  const originalCount = await MediaAsset.countDocuments()
  const res = await Promise.all([post(), post(), post()])
  expect(res.map(r => r.status)).toEqual([202, 202, 202])
  const job = res[0].body.job
  expect(new Set(res.map(r => r.body.job.id)).size).toBe(1)
  expect(job).toMatchObject({ maxAttempts: 1, attempts: 0 })
  expect(simulated).not.toHaveBeenCalled()
  await request(app).get(route + '/' + job.id).set(auth(owner)).expect(404)
  simulated.mockResolvedValueOnce(response(inline('image', png, 'image/png')))
  await run()
  const done = await status(job.id)
  expect(done).toMatchObject({ status: 'succeeded', result: { kind: 'image', requiresSupplierReview: true } })
  const [url, options] = simulated.mock.calls[0]
  expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions')
  expect(options).toMatchObject({ redirect: 'error', method: 'POST', headers: { 'x-goog-api-key': credential, 'Api-Revision': '2026-05-20' } })
  expect(options.body).not.toContain('/uploads/')
  expect(options.body).not.toContain(String(owner._id))
  const body = JSON.parse(options.body)
  expect(body).toMatchObject({ model: 'gemini-nano-banana-3', store: false, stream: false, background: false, response_format: { type: 'image', image_size: '1K' } })
  expect(body.input.map(p => p.type)).toEqual(['image', 'image', 'image', 'text'])
  for (const input of body.input.slice(0, 3)) {
    expect(input.mime_type).toBe('image/jpeg')
    const meta = await sharp(Buffer.from(input.data, 'base64')).metadata()
    expect(meta.format).toBe('jpeg')
    expect(meta.exif).toBeUndefined()
  }
  const stored = JSON.stringify(await BackgroundJob.findById(job.id).select('+payload').lean())
  for (const value of [credential, png.toString('base64'), body.input[0].data]) expect(stored).not.toContain(value)
  expect(JSON.stringify(done)).not.toContain(images[0])
  const download = route + '/' + job.id
  await request(app).get(download).expect(401)
  await request(app).get(download).set(auth(other)).expect(404)
  await request(app).get(download).set(auth(admin)).expect(404)
  await request(app).head(download).set(auth(owner)).expect(200).expect('Content-Length', String(png.length))
  await request(app).head(download).set(auth(other)).expect(404)
  const file = await request(app).get(download).set(auth(owner)).expect(200).expect('Cache-Control', 'private, no-store').expect('Content-Type', 'image/png')
  expect(file.body).toEqual(png)
  expect((await post().expect(202)).body.job.id).toBe(job.id)
  await post({ images: [...images].reverse() }).expect(409)
  expect(await worker.runOnce()).toBe(false)
  expect(simulated).toHaveBeenCalledTimes(1)
  expect(await Product.countDocuments()).toBe(0)
  expect(await MediaAsset.countDocuments()).toBe(originalCount)
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 16 * 60 * 1000)
  try { expect(await require('../services/googleMediaPilot').readPreview({ role: 'supplier', ownerId: String(owner._id), id: String(owner._id) }, job.id)).toBeNull() }
  finally { clock.mockRestore() }
})

test('separate five-second movie request, private attachment only (synthetic MP4 boxes)', async () => {
  const box = name => Buffer.concat([Buffer.from([0, 0, 0, 16]), Buffer.from(name + 'isom0000')])
  const bytes = Buffer.concat(['ftyp', 'moov', 'mdat'].map(box))
  simulated.mockResolvedValueOnce(response(inline('video', bytes, 'video/mp4')))
  const { body: { job } } = await post({ kind: 'video' }).expect(202)
  await run()
  expect((await status(job.id)).status).toBe('succeeded')
  expect(JSON.parse(simulated.mock.calls[0][1].body)).toMatchObject({
    model: 'gemini-omni-1.2-flash', response_format: { type: 'video', duration: '5s', resolution: '720p' }, store: false
  })
  await request(app).get(route + '/' + job.id).set(auth(owner)).expect(200)
    .expect('Content-Type', 'video/mp4').expect('Content-Length', String(bytes.length))
    .expect('Content-Disposition', /attachment.*mp4/)
})

test.each(['disabled', 'revoked', 'tampered', 'stale'])('worker checks again before dispatch when %s', async change => {
  const refs = [...images.slice(0, 2), (await extraPhotos(owner, 3))[2]]
  const { body: { job } } = await post({ images: refs }).expect(202)
  if (change === 'disabled') process.env.JOMLA_GOOGLE_MEDIA_PILOT = 'false'
  if (change === 'revoked') await Supplier.updateOne({ _id: owner._id }, { isActive: false })
  if (change === 'tampered') fs.appendFileSync(path.join(sandbox, path.basename(refs[2])), 'tampered')
  if (change === 'stale') await BackgroundJob.collection.updateOne({ _id: new mongoose.Types.ObjectId(job.id) }, { $set: { createdAt: new Date(0) } })
  await run()
  expect((await BackgroundJob.findById(job.id)).status).toBe('failed')
  expect(simulated).not.toHaveBeenCalled()
})

test('a timeout or provider failure cannot leak credentials or schedule a retry', async () => {
  simulated.mockRejectedValueOnce(new Error(credential + ' private payload'))
  const { body: { job } } = await post().expect(202)
  await run()
  const done = await status(job.id)
  expect(done).toMatchObject({ attempts: 1, status: 'failed', error: { code: 'PROVIDER_UNAVAILABLE' } })
  expect(JSON.stringify(done)).not.toContain(credential)
  expect((await post()).body.job.id).toBe(job.id)
  expect(await worker.runOnce()).toBe(false)
  expect(simulated).toHaveBeenCalledTimes(1)
})

test('reject blocked, redirected, oversized, malformed, remote-only and mismatched provider replies', async () => {
  const valid = inline('image', png, 'image/png')
  const fail = () => requestPreview({ ownerId: owner.id, kind: 'image', references: [png, png, png], signal: new AbortController().signal })
  const replies = [
    new Response('retry', { status: 429 }), new Response('redirect', { status: 302 }),
    new Response('{}', { headers: { 'content-type': 'application/json', 'content-length': '30000000' } }),
    response(valid, { status: 'failed' }), response(valid, { steps: [{ type: 'user_input', content: [valid] }] }),
    response({ ...valid, uri: 'https://example.org/file' }), response({ ...valid, mime_type: 'video/mp4' }),
    response({ ...valid, data: 'not-an-image' }), response(inline('image', Buffer.from('invalid'), 'image/png'))
  ]
  for (const reply of replies) {
    simulated.mockResolvedValueOnce(reply)
    await expect(fail()).rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE', retryable: false })
  }
  expect(simulated).toHaveBeenCalledTimes(replies.length)
  simulated.mockResolvedValueOnce(response(inline('video', Buffer.from('not a valid video file'), 'video/mp4')))
  await expect(requestPreview({ ownerId: owner.id, kind: 'video', references: [png, png, png], signal: new AbortController().signal }))
    .rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE' })
})

test('an account revoked during generation gets no preview or automatic second request', async () => {
  simulated.mockImplementationOnce(async () => {
    await Supplier.updateOne({ _id: owner._id }, { isActive: false })
    return response(inline('image', png, 'image/png'))
  })
  const { body: { job } } = await post().expect(202)
  await run()
  await Supplier.updateOne({ _id: owner._id }, { isActive: true })
  expect((await status(job.id)).status).toBe('failed')
  await request(app).get(route + '/' + job.id).set(auth(owner)).expect(404)
  expect(await worker.runOnce()).toBe(false)
  expect(simulated).toHaveBeenCalledTimes(1)
})
