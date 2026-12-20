process.env.JWT_SECRET = 'merchant-isolation-tests-not-for-live-use'
const { randomUUID } = require('node:crypto')
const request = require('supertest')
const mongoose = require('mongoose')
const { MongoMemoryServer } = require('mongodb-memory-server')
const app = require('../server')
const fixtures = require('./helpers/tradeFixtures')
const Product = require('../models/Product')

let mongo, f, productId
const path = '/api/merchant-office'
const auth = (who = 'supplier') => ({ Authorization: 'Bearer ' + f.tokens[who] })
const read = (who) => request(app).get(path).set(auth(who))
const post = (revision, data, who) => request(app).post(path).set(auth(who)).send({ key: randomUUID(), revision, ...data })
const count = (quantity = 12) => ({ kind: 'count', productId, quantity, min: 2, cost: 1500 })
const lines = (quantity = 2) => [{ productId, quantity, price: 2500 }]

beforeAll(async () => {
  mongo = await MongoMemoryServer.create({ instance: { storageEngine: 'wiredTiger' } })
  await mongoose.connect(mongo.getUri())
}, 120000)
beforeEach(async () => {
  f = await fixtures()
  productId = String(f.product._id)
  app.locals.merchantOffice = true
})
afterAll(async () => {
  delete app.locals.merchantOffice
  await mongoose.disconnect()
  if (mongo) await mongo.stop()
}, 120000)

test('off by default, owner only, and no stock guessed from the catalogue', async () => {
  app.locals.merchantOffice = false
  await read().expect(404)
  const profile = () => request(app).get('/api/suppliers/me/profile').set(auth())
  expect((await profile()).body.merchantOffice).toBeUndefined()
  app.locals.merchantOffice = true
  expect((await profile()).body.merchantOffice).toBe(true)
  await request(app).get(path).expect(401)
  await read('buyer').expect(403)
  await post(0, count(), 'staff').expect(403)
  await post(0, count(), 'otherSupplier').expect(400)
  const result = await read().expect(200)
  expect(result.headers['cache-control']).toMatch(/no-store/)
  expect(result.body.products[0].stock).toBeNull()
  await post(0, { kind: 'sale', lines: lines(), paid: 5000 }).expect(409)
  await post(0, count()).expect(200)
  expect((await read('otherSupplier')).body).toMatchObject({ revision: 0, products: [], clients: [], journal: [] })
})

test('counter sale, cost, partial payment, settlement, expenses, and safe retries', async () => {
  await post(0, count()).expect(200)
  const sale = { kind: 'sale', key: randomUUID(), lines: lines(), paid: 2500 }
  await post(1, sale).expect(400)
  sale.clientName = 'زبون تجريبي'
  await post(1, sale).expect(200)
  expect((await post(1, sale)).body.replay).toBe(true)
  await post(1, { ...sale, paid: 0 }).expect(409)
  let state = (await read()).body
  expect(state.clients[0].credit).toBe(2500)
  expect(state.products[0].stock.quantity).toBe(10)
  const payment = { kind: 'payment', saleId: sale.key, value: 2500 }
  await post(2, { ...payment, value: 2501 }).expect(400)
  await post(2, payment).expect(200)
  await post(3, payment).expect(400)
  await post(3, { kind: 'expense', name: 'النقل', value: 500 }).expect(200)
  state = (await read()).body
  expect(state.totals).toMatchObject({ sales: 5000, counter: 5000, site: 0, credit: 0, profit: 1500, cost: 3000, expenses: 500 })
  expect(state.clients[0]).toMatchObject({ credit: 0, spent: 5000 })
  expect(state.documents[0]).toMatchObject({ paid: 2500, credit: 0 })
  expect(state.revision).toBe(4)
  expect(await Product.findById(productId).lean()).toMatchObject({ moq: 10, availability: 'in_stock', inStock: true })
})

test('quotes do not issue stock; one explicit conversion with frozen terms', async () => {
  const quoteId = (await post(0, { kind: 'quote', lines: lines() }).expect(200)).body.id
  expect((await read()).body.totals.sales).toBe(0)
  const conversion = { kind: 'sale', quoteId, paid: 0, clientName: 'سعيد' }
  await post(1, conversion).expect(409)
  await post(1, count(2)).expect(200)
  await post(2, { ...conversion, lines: lines(1) }).expect(400)
  await post(2, conversion).expect(200)
  await post(3, conversion).expect(409)
  const state = (await read()).body
  expect(state.documents[1].converted).toBe(true)
  expect(state.totals.credit).toBe(5000)
  expect(state.products[0].stock.quantity).toBe(0)
})

test('stale or simultaneous writes cannot double issue or drive stock negative', async () => {
  await post(0, count(2.5)).expect(400)
  await post(0, count(2)).expect(200)
  const sale = { kind: 'sale', lines: lines(), paid: 5000 }
  const results = await Promise.all([post(1, sale), post(1, sale)])
  expect(results.map(r => r.status).sort()).toEqual([200, 409])
  await post(2, sale).expect(409)
  expect((await read()).body.totals.sales).toBe(5000)
})

test('website conversion is explicit and uses the verified buyer agreement once', async () => {
  const opened = await request(app).post('/api/rfq').set(auth('buyer')).send({
    productId, quantity: 10, buyerPhone: '+212600000001'
  }).expect(201)
  const rfqId = opened.body.rfq._id
  const sale = { kind: 'sale', rfqId, paid: 10000 }
  await post(0, count(12)).expect(200)
  await post(1, sale).expect(409)
  const offer = await request(app).put('/api/rfq/' + rfqId + '/respond').set(auth()).send({
    unitPrice: 25, deliveryDays: 4, paymentTerms: 'عند التسليم'
  }).expect(200)
  await request(app).put('/api/rfq/' + rfqId + '/action').set(auth('buyer')).send({
    action: 'accept', offerId: offer.body.offer._id
  }).expect(200)
  expect((await read()).body.totals.sales).toBe(0)
  await post(0, sale, 'otherSupplier').expect(409)
  await post(1, { ...sale, lines: lines(1) }).expect(400)
  await post(1, sale).expect(200)
  await post(2, sale).expect(409)
  const state = (await read()).body
  expect(state.documents[0].client.name).toBe(f.buyer.name)
  expect(state.totals).toMatchObject({ site: 25000, counter: 0, credit: 15000 })
  expect(state.products[0].stock.quantity).toBe(2)
})

test('follow-up notes stay private; invalid dates, stale completions and other owners are rejected', async () => {
  const client = await post(0, { kind:'client', clientName:'عميل' }).expect(200)
  const task = { kind:'reminder', target:'client', targetId:client.body.id, due:'2026-12-15', time:'08:15', note:'مقاسات' }
  await post(1, { ...task, due:'2026-02-30' }).expect(400)
  await post(1, { ...task, time:'24:60' }).expect(400)
  await post(0, task, 'otherSupplier').expect(409)
  const first = await post(1, task).expect(200)
  const next = await post(2, { ...task, due:'2026-12-16' }).expect(200)
  const done = { ...task, kind:'done', reminderId:first.body.id }
  await post(3, done).expect(409)
  expect((await read()).body.reminders).toHaveLength(1)
  expect((await read('otherSupplier')).body.journal).toEqual([])
  await post(3, { ...done, reminderId:next.body.id }).expect(200)
  expect((await read()).body.reminders).toEqual([])
})

test('credit reminder cleared by full settlement, not a partial payment; quotes close on conversion', async () => {
  await post(0, count()).expect(200)
  const quoteId = (await post(1, { kind:'quote', lines:lines(), clientName:'ياسين' }).expect(200)).body.id
  await post(2, { kind:'reminder', target:'quote', targetId:quoteId, due:'2026-12-15' }).expect(200)
  const saleId = (await post(3, { kind:'sale', quoteId, paid:500, due:'2026-12-18' }).expect(200)).body.id
  const payment = { kind:'payment', saleId, value:1000 }
  await post(4, payment).expect(200)
  expect((await read()).body.reminders.map(x => x.target)).toEqual(['credit'])
  await post(5, { ...payment, value:3500 }).expect(200)
  expect((await read()).body.reminders).toEqual([])
  await post(6, { kind:'reminder', target:'credit', targetId:saleId, due:'2026-12-20' }).expect(409)
})

test('partial return offsets credit before refund; replay and over-return do not restock twice', async () => {
  await post(0, count(10)).expect(200)
  const saleId = (await post(1, { kind:'sale', clientName:'علي', lines:lines(3), paid:3000, due:'2026-12-20' }).expect(200)).body.id
  const returned = { kind:'return', saleId, productId, quantity:2, reason:'مقاس', restock:true, confirmRefund:500, key:randomUUID() }
  await post(0, returned, 'otherSupplier').expect(409)
  await post(2, { ...returned, confirmRefund:0 }).expect(409)
  await post(2, returned).expect(200)
  expect((await post(2, returned)).body.replay).toBe(true)
  let state = (await read()).body
  expect(state.totals).toMatchObject({ sales:2500, credit:0, cost:1500, profit:1000 })
  expect(state.clients[0]).toMatchObject({ credit:0, spent:2500, orders:1 })
  expect(state.products[0].stock.quantity).toBe(9)
  expect(state.reminders).toEqual([])
  expect(state.documents[0]).toMatchObject({ net:2500, total:7500, refunded:500, credit:0 })
  await post(3, { ...returned, key:randomUUID() }).expect(409)
  await post(3, { ...returned, key:randomUUID(), quantity:1, restock:false, confirmRefund:2500 }).expect(200)
  state = (await read()).body
  expect(state.products[0].stock.quantity).toBe(9)
  expect(state.clients[0].lastPurchase).toBeUndefined()
  expect(state.totals).toMatchObject({ sales:0, credit:0, profit:-1500 })
})

test('private fulfilment reserves accepted units, releases or delivers exactly once and blocks overselling', async () => {
  const opened = await request(app).post('/api/rfq').set(auth('buyer')).send({
    productId, quantity:10, buyerPhone:'+212600000001'
  }).expect(201)
  const rfqId = opened.body.rfq._id
  const task = { kind:'reminder', target:'request', targetId:rfqId, due:'2026-12-17' }
  const step = stage => ({ kind:'shipment', rfqId, stage })
  const sale = { kind:'sale', rfqId, paid:25000 }
  await post(0, task, 'otherSupplier').expect(409)
  await post(0, task).expect(200)
  await post(1, count(12)).expect(200)
  await post(2, step('prepared')).expect(409)
  const offer = await request(app).put('/api/rfq/' + rfqId + '/respond').set(auth()).send({
    unitPrice:25, deliveryDays:4, paymentTerms:'عند التسليم'
  }).expect(200)
  await request(app).put('/api/rfq/' + rfqId + '/action').set(auth('buyer')).send({
    action:'accept', offerId:offer.body.offer._id
  }).expect(200)
  await post(0, step('prepared'), 'otherSupplier').expect(409)
  await post(2, step('shipped')).expect(409)
  await post(2, step('prepared')).expect(200)
  expect((await read()).body.products[0].stock).toMatchObject({ quantity:12, reserved:10, available:2 })
  await post(3, count(9)).expect(409)
  await post(3, { kind:'sale', lines:lines(3), paid:7500 }).expect(409)
  await post(3, sale).expect(409)
  await post(3, step('released')).expect(200)
  expect((await read()).body.products[0].stock.available).toBe(12)
  await post(4, step('prepared')).expect(200)
  await post(5, { ...step('shipped'), tracking:'TEST-1' }).expect(200)
  await post(6, step('delivered')).expect(200)
  expect((await read()).body.shipments[0].tracking).toBe('TEST-1')
  await post(7, sale).expect(200)
  await post(8, step('prepared')).expect(409)
  const state = (await read()).body
  expect(state.products[0].stock).toMatchObject({ quantity:2, reserved:0, available:2 })
  expect(state.reminders).toEqual([])
  expect(state.shipments).toEqual([])
  expect(state.totals.sales).toBe(25000)
})

test('the owner gets a private 503 on a damaged or missing small register and cannot overwrite it', async () => {
  const first = randomUUID()
  await post(0, { key: first, kind: 'expense', value: 250, name: 'تجربة' }).expect(200)
  const heads = mongoose.connection.db.collection('merchant_registers')
  const head = await heads.findOne({ 'events.id': first })
  const stopped = async () => {
    const reply = await read().expect(503)
    expect(reply.headers['cache-control']).toMatch(/no-store/)
    expect(reply.body.code).toBe('REGISTER_INTEGRITY')
    expect(reply.body).not.toHaveProperty('journal')
    await post(0, count()).expect(503)
    await post(1, count()).expect(503)
    await read('otherSupplier').expect(200)
    await read('staff').expect(403)
  }
  await heads.updateOne({ _id: head._id }, { $inc: { 'events.0.value': 1 } })
  await stopped()
  await heads.deleteOne({ _id: head._id })
  await stopped()
  expect(await heads.findOne({ _id: head._id })).toBeNull()
  await heads.insertOne(head)
  expect((await read().expect(200)).body.totals.expenses).toBe(250)
})

test('site sale includes agreed shipping once and reserves only product units', async () => {
  const opened = await request(app).post('/api/rfq').set(auth('buyer')).send({
    productId, quantity: 10, buyerPhone: '+212600000001'
  }).expect(201)
  const rfqId = opened.body.rfq._id
  await post(0, count(12)).expect(200)
  const offer = await request(app).put('/api/rfq/' + rfqId + '/respond').set(auth()).send({
    unitPrice: 25, shippingFee: 30, deliveryDays: 4
  }).expect(200)
  await request(app).put('/api/rfq/' + rfqId + '/action').set(auth('buyer')).send({
    action: 'accept', offerId: offer.body.offer._id
  }).expect(200)
  await post(1, { kind: 'sale', rfqId, paid: 28000 }).expect(200)
  const state = (await read()).body
  expect(state.documents[0]).toMatchObject({ total: 28000, shipping: 3000, credit: 0 })
  expect(state.products[0].stock.quantity).toBe(2)
})
