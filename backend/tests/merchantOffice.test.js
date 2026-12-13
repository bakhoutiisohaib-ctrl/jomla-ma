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
