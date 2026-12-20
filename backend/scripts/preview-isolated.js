// Disposable unless --office PROFILE is requested. Never use the configured application database.
process.env.NODE_ENV = 'test'
const persistent = process.argv[2] === '--office'
if (persistent && process.argv.length !== 4) throw Error('Use --office PROFILE')
process.env.JWT_SECRET = persistent ? require('node:crypto').randomBytes(48).toString('hex') : 'isolated-preview-only-no-real-user-data'
process.env.CLAUDE_API_KEY = ''
process.env.GOOGLE_VISION_KEY = ''
process.env.EXTERNAL_DISCOVERY_ENABLED = 'false'
// Do not import any credential or original database setting during preview.
require('dotenv').config = () => ({ parsed: {} })
const path = require('path')
const fs = require('fs')
const os = require('os')
const storage = persistent && require('./office-local')
const profile = persistent && storage.profile(process.argv[3])
process.env.UPLOADS_DIR = persistent ? profile.uploads : fs.mkdtempSync(path.join(os.tmpdir(), 'jomla-preview-media-'))
process.env.LOG_DIR = persistent ? profile.logs : path.join(process.env.UPLOADS_DIR, 'logs')
process.env.DISABLE_REDIS = '1'
process.env.MONGODB_URI = 'mongodb://127.0.0.1:1/disabled-original'
const express = require('express')
const mongoose = require('mongoose')
const bcrypt = require('bcryptjs')
const sharp = require('sharp')
const { MongoMemoryServer } = require('mongodb-memory-server')
const { prepareSourcing, mountPages } = require('./previewSupport')
const app = require('../server')
const Supplier = require('../models/Supplier')
const Organization = require('../models/Organization')
const Store = require('../models/Store')
const Product = require('../models/Product')
const { saveImage } = require('../middleware/upload')

const studio = persistent || process.env.JOMLA_PREVIEW_PORT === '5058'

async function seed() {
  const password = await bcrypt.hash('LocalPreview-Only123!', 10)
  const supplier = await Supplier.create({ name: 'مورد التجربة المحلية', email: 'supplier@local.test', password, role: 'supplier', city: 'الرباط', phone: '+212600000001' })
  const supplierB = await Supplier.create({ name: 'مورد الاختبار الثاني', email: 'supplier-b@local.test', password, role: 'supplier', city: 'الرباط' })
  await Supplier.create({ name: 'مشتري التجربة المحلية', email: 'buyer@local.test', password, role: 'buyer', city: 'الرباط', phone: '+212600000002' })
  await Supplier.create({ name: 'مشرف التجربة المحلية', email: 'admin@local.test', password, role: 'admin' })
  const organization = await Organization.create({ name: 'شركة التجربة المحلية', ownerSupplierId: supplier._id, city: 'الرباط' })
  const organizationB = await Organization.create({ name: 'شركة الاختبار الثانية', ownerSupplierId: supplierB._id, city: 'الرباط' })
  await Supplier.updateOne({ _id: supplier._id }, { $set: { organizationId: organization._id } })
  const store = await Store.create({ name: 'متجر التجربة المعتمد', supplierId: supplier._id, organizationId: organization._id, slug: 'local-preview', reviewStatus: 'approved', isActive: true, city: 'الرباط', description: 'بيانات اختبار محلية مؤقتة لا تمثل عروضاً تجارية.' })
  const imageUrl = await saveImage({
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
    mimetype: 'image/png'
  }, { id: String(supplier._id), ownerId: String(supplier._id), organizationId: String(organization._id), role: 'supplier', permissions: ['all'] })
  // Keep all previous synthetic sessions intact while trying the three-view editor.
  const images = []
  if (studio) {
    for (const color of ['#337864', '#bb8946']) {
      const buffer = await sharp({ create: { width: 96, height: 64, channels: 3, background: color } }).png().toBuffer()
      images.push(await saveImage({ buffer, mimetype: 'image/png' }, {
        id: String(supplier._id), ownerId: String(supplier._id), organizationId: String(organization._id), role: 'supplier'
      }))
    }
  }
  const product = await Product.create({
    name: 'منتج جملة للتجربة المحلية', category: 'اختبار', description: 'منتج تجريبي لا يمثل مخزوناً أو سعراً تجارياً حقيقياً.',
    supplierId: supplier._id, storeId: store._id, price: 25, currency: 'MAD', moq: 10, unit: 'قطعة', city: 'الرباط', imageUrl, images,
    isDraft: false, hasImageRights: true, imageRights: { source: 'owned', declaredBy: supplier._id, declaredAt: new Date() },
    approvedBy: supplier._id, approvedAt: new Date(), availability: 'in_stock', availabilityConfirmed: true, inStock: true
  })
  for (const [owner, org, color, name] of [[supplier, organization, '#16a085', 'مسودة خاصة للمورد A'], [supplierB, organizationB, '#275bd0', 'مسودة خاصة للمورد B']]) {
    const buffer = await sharp({ create: { width: 96, height: 64, channels: 3, background: color } }).png().toBuffer()
    const privateImage = await saveImage({ buffer, mimetype: 'image/png' }, { id: String(owner._id), ownerId: String(owner._id), organizationId: String(org._id), role: 'supplier', permissions: ['all'] })
    await Product.create({ name, supplierId: owner._id, organizationId: org._id, imageUrl: privateImage, isDraft: true })
  }
  const { enqueueJob } = require('../services/jobQueue')
  await enqueueJob({ type: 'visual_index_product', ownerId: String(supplier._id), requestedBy: String(supplier._id),
    organizationId: String(organization._id), payload: { productId: String(product._id) }, idempotencyKey: 'preview-image' })
  return { owner: supplier._id, imageUrl }
}

let database
async function main() {
  database = persistent ? await storage.startDatabase(profile)
    : await MongoMemoryServer.create({ instance: { storageEngine: 'wiredTiger' } })
  await mongoose.connect(database.getUri(persistent ? profile.database : undefined))
  let fixture, baseline
  if (!persistent || profile.fresh) {
    fixture = await seed()
    if (persistent) baseline = await storage.initialize(profile, mongoose.connection.db, fixture.owner)
  } else {
    baseline = await storage.inspect(mongoose.connection.db)
  }
  // Only after validating any reused synthetic profile, before the worker and listener.
  await prepareSourcing(database, mongoose.connection.name)
  const session = persistent && await storage.beginSession(profile, database)
  if (session?.recovered?.archive) console.log('SYNTHETIC_OFFICE_RECOVERED_BACKUP', JSON.stringify(session.recovered))
  const { createWorker } = require('../services/jobQueue')
  const worker = createWorker({ handlers: require('../services/jobHandlers'), pollMs: 200 })
  const web = express()
  // Separate, opt-in register rehearsal. Never enable the real inventory writer.
  const separateBuild = process.env.JOMLA_PREVIEW_PORT === '5057'
  const port = persistent ? 5059 : studio ? 5058 : separateBuild ? 5057 : process.env.JOMLA_PREVIEW_PORT === '5056' ? 5056 : 5055
  app.locals.merchantOffice = port === 5056 || separateBuild || studio
  const studioBuild = path.resolve(__dirname, '../../.local/seller-media-build')
  const build = studio && fs.existsSync(path.join(studioBuild, 'index.html')) ? studioBuild
    : path.resolve(__dirname, separateBuild ? '../../.local/seller-flow-build' : '../../frontend/build')
  mountPages(web, build)
  web.use(app)
  const server = web.listen(port, '127.0.0.1')
  await require('node:events').once(server, 'listening')
  worker.start()
  console.log('ISOLATED_PREVIEW_READY http://127.0.0.1:' + port)
  if (persistent) console.log('SYNTHETIC_OFFICE_READY', JSON.stringify(baseline))
  else console.log('SYNTHETIC_PREVIEW_IMAGE ' + path.join(process.env.UPLOADS_DIR, path.basename(fixture.imageUrl)))
  let closing = false
  async function shutdown() {
    if (closing) return
    closing = true
    await new Promise(resolve => server.close(resolve))
    try {
      const result = await worker.stop({ graceMs: persistent ? 15000 : 1000 })
      if (persistent) {
        if (!result.drained) throw Error('Worker busy. Take a separate offline backup.')
        const counts = await storage.inspect(mongoose.connection.db)
        if (counts.entries !== baseline.entries) {
          const saved = await storage.snapshot(profile, database)
          console.log('SYNTHETIC_OFFICE_BACKUP', JSON.stringify(saved))
        }
        session.finish()
      }
    } catch (error) {
      console.error('Local backup failed:', error.message)
      process.exitCode = 1
    } finally {
      await mongoose.disconnect()
      await database.stop(persistent ? { doCleanup: false, force: false } : undefined)
      require('../middleware/logger').logger.close()
    }
    if (persistent) return process.exit(process.exitCode || 0)
    const previewRoot = path.resolve(process.env.UPLOADS_DIR)
    // This unique temporary directory contains only the synthetic fixture.
    if (path.dirname(previewRoot) === fs.realpathSync(os.tmpdir()) && path.basename(previewRoot).startsWith('jomla-preview-media-')) {
      try { fs.rmSync(previewRoot, { recursive: true, force: true }) } catch { /* Windows log handles may briefly retain temporary files */ }
    }
    process.exit(0)
  }
  if (persistent && process.send) process.on('message', signal => { if (signal === 'stop') shutdown() })
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}
main().catch(async error => {
  console.error(error.message)
  if (database) {
    await mongoose.disconnect()
    await database.stop(persistent ? { doCleanup: false, force: false } : undefined)
  }
  process.exitCode = 1
})
