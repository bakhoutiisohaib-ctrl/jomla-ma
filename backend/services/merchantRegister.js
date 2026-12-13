'use strict'

const { createHash } = require('node:crypto')
const mongoose = require('mongoose')
const Product = require('../models/Product')
const QuoteRequest = require('../models/QuoteRequest')
const { resolve } = require('./tradeConfirmation')
const { agreementHash } = require('./commercialAgreement')
const { stockBalance, transitionStock } = require('../utils/inventoryQuantities')

// One atomic journal per owner and organisation for the isolated office.
// A count is an explicit merchant entry. Never infer it from MOQ or public availability.
function fail(code, status = 400) {
  throw Object.assign(new Error(code), { status, code })
}
function amount(value, zero = false) {
  if (!Number.isSafeInteger(value) || value < (zero ? 0 : 1)) fail('INVALID_AMOUNT')
  return value
}
function label(value, max = 120) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f]/.test(value)) fail('INVALID_TEXT')
  return value.trim()
}
function sameUnit(stock, unit) {
  if (stock && stock.unit !== unit) fail('UNIT_CHANGED', 409)
}

function readBook(events) {
  const stock = new Map()
  const clients = new Map()
  const documents = new Map()
  const sources = new Set()
  const totals = { counter: 0, site: 0, cost: 0, expenses: 0, credit: 0 }
  for (const row of events) {
    if (row.client && !clients.has(row.client.id)) {
      clients.set(row.client.id, { ...row.client, credit: 0, spent: 0 })
    }
    switch (row.kind) {
      case 'count':
        stock.set(row.productId, { unit: row.unit, quantity: row.quantity, cost: row.cost, min: row.min })
        break
      case 'expense':
        totals.expenses = amount(totals.expenses + row.value)
        break
      case 'quote':
        documents.set(row.id, { ...row, converted: false })
        break
      case 'sale': {
        if (row.quoteId) documents.get(row.quoteId).converted = true
        if (row.rfqId) sources.add(row.rfqId)
        const credit = row.total - row.paid
        documents.set(row.id, { ...row, credit })
        totals[row.source] = amount(totals[row.source] + row.total)
        totals.credit = amount(totals.credit + credit, true)
        if (row.client) {
          const client = clients.get(row.client.id)
          client.credit = amount(client.credit + credit, true)
          client.spent = amount(client.spent + row.total)
        }
        for (const item of row.lines) {
          const position = stock.get(item.productId)
          const before = stockBalance(position.quantity, 0)
          const movement = transitionStock(before, { type: 'issue', quantity: item.quantity })
          position.quantity = movement.after.onHand
          totals.cost = amount(totals.cost + item.quantity * item.cost, true)
        }
        break
      }
      case 'payment': {
        const sale = documents.get(row.saleId)
        sale.credit -= row.value
        clients.get(sale.client.id).credit -= row.value
        totals.credit -= row.value
        break
      }
    }
  }
  totals.sales = amount(totals.counter + totals.site, true)
  totals.profit = totals.sales - totals.cost - totals.expenses
  if (!Number.isSafeInteger(totals.profit)) fail('INVALID_AMOUNT')
  return { stock, clients, documents, sources, totals }
}

async function catalogue(owner) {
  return Product.find({ supplierId: owner }).select('name price unit imageUrl views currency pricingMode isDraft moderationStatus storeId')
    .sort({ createdAt: -1, _id: -1 }).lean()
}

async function view(owner, events) {
  const book = readBook(events)
  const products = (await catalogue(owner)).map(product => {
    const stock = book.stock.get(String(product._id))
    return { ...product, stock: stock || null, unitChanged: Boolean(stock && stock.unit !== product.unit) }
  })
  return {
    revision: events.length, products, totals: book.totals, clients: [...book.clients.values()],
    documents: [...book.documents.values()].reverse(),
    journal: events.filter(row => !['quote', 'sale'].includes(row.kind)).reverse()
  }
}

function party(input, book, id) {
  if (input.clientId) {
    const client = book.clients.get(input.clientId)
    if (!client) fail('UNKNOWN_CLIENT')
    return { id: client.id, name: client.name, phone: client.phone }
  }
  if (!input.clientName) return null
  const phone = input.phone ? label(input.phone, 30) : ''
  if (phone && !/^\+?[\d ()-]{6,30}$/.test(phone)) fail('INVALID_PHONE')
  return { id, name: label(input.clientName, 100), phone }
}

async function fromSite(owner, input, book) {
  if (typeof input.rfqId !== 'string' || !/^[0-9a-f]{24}$/.test(input.rfqId) || book.sources.has(input.rfqId)) fail('INVALID_SOURCE', 409)
  const rfq = await QuoteRequest.findOne({ _id: input.rfqId, supplierId: owner, status: 'accepted' }).lean()
  const agreement = rfq?.decision?.agreement
  if (!agreement || agreement.currency !== 'MAD') fail('INVALID_SOURCE', 409)
  const trade = await resolve('rfq', input.rfqId, String(rfq.currentOfferId), { role: 'supplier', id: owner })
  if (trade.identity.decisionHash !== agreementHash(agreement)) fail('INVALID_SOURCE', 409)
  const price = Math.round(agreement.unitPrice * 100)
  if (Math.abs(price / 100 - agreement.unitPrice) > 1e-8 || price * agreement.quantity !== Math.round(agreement.totalPrice * 100)) {
    fail('INVALID_PRICE')
  }
  return {
    client: { id: 'buyer-' + agreement.buyer.id, name: agreement.buyer.name, phone: agreement.buyer.phone || '' },
    lines: [{ productId: agreement.product.id, name: agreement.product.name, quantity: agreement.quantity, price, unit: agreement.unit }],
    rfqId: input.rfqId
  }
}

async function documentEntry(owner, input, book, id) {
  const sale = input.kind === 'sale'
  if ((input.quoteId || input.rfqId) && (!sale || (input.quoteId && input.rfqId) || input.lines)) fail('INVALID_SOURCE')
  let terms
  if (sale && input.rfqId) terms = await fromSite(owner, input, book)
  else if (sale && input.quoteId) {
    const quote = book.documents.get(input.quoteId)
    if (!quote || quote.kind !== 'quote' || quote.converted) fail('INVALID_SOURCE', 409)
    terms = { client: quote.client || party(input, book, id), lines: quote.lines, quoteId: quote.id }
  } else {
    terms = { client: party(input, book, id), lines: input.lines }
  }
  if (!Array.isArray(terms.lines) || !terms.lines.length || terms.lines.length > 50) fail('INVALID_LINES')
  const ids = new Set(terms.lines.map(line => line?.productId))
  if (ids.size !== terms.lines.length || [...ids].some(key => typeof key !== 'string' || !/^[a-f0-9]{24}$/.test(key))) fail('INVALID_LINES')
  const products = await Product.find({ supplierId: owner, _id: { $in: [...ids] } }).select('name currency unit').lean()
  const fixed = Boolean(terms.quoteId || terms.rfqId)
  let total = 0
  const lines = terms.lines.map(item => {
    const product = products.find(p => String(p._id) === item.productId)
    if (!product?.name || !product.unit || product.currency !== 'MAD') fail('INVALID_PRODUCT')
    const position = book.stock.get(item.productId)
    if (fixed && item.unit !== product.unit) fail('UNIT_CHANGED', 409)
    const quantity = amount(item.quantity)
    const price = amount(item.price)
    if (sale) {
      sameUnit(position, product.unit)
      if (!position || quantity > position.quantity) fail('INSUFFICIENT_AVAILABLE', 409)
    }
    total = amount(total + quantity * price)
    return { productId: item.productId, name: fixed ? item.name : product.name, unit: product.unit, price, quantity,
      ...(sale ? { cost: position.cost } : {}) }
  })
  const document = { ...terms, lines, total, source: terms.rfqId ? 'site' : 'counter' }
  if (!sale) return document
  const paid = amount(input.paid, true)
  if (paid > total || (paid < total && !terms.client)) fail('INVALID_PAYMENT')
  return { ...document, paid }
}

async function entry(owner, input, book, id) {
  switch (input.kind) {
    case 'client': {
      const client = party(input, book, id)
      if (!client || input.clientId) fail('INVALID_TEXT')
      return { client }
    }
    case 'expense':
      return { name: label(input.name), value: amount(input.value) }
    case 'count': {
      if (typeof input.productId !== 'string' || !/^[a-f0-9]{24}$/.test(input.productId)) fail('INVALID_PRODUCT')
      const product = await Product.findOne({ _id: input.productId, supplierId: owner }).select('unit currency name').lean()
      if (!product?.unit || !product.name || product.currency !== 'MAD') fail('INVALID_PRODUCT')
      sameUnit(book.stock.get(input.productId), product.unit)
      return { productId: input.productId, name: product.name, unit: product.unit,
        quantity: amount(input.quantity, true), cost: amount(input.cost, true), min: amount(input.min, true) }
    }
    case 'payment': {
      const sale = book.documents.get(input.saleId)
      if (sale?.kind !== 'sale' || amount(input.value) > sale.credit) fail('INVALID_PAYMENT')
      return { saleId: sale.id, name: sale.client.name, value: input.value }
    }
    case 'sale':
    case 'quote':
      return documentEntry(owner, input, book, id)
    default:
      fail('INVALID_ACTION')
  }
}

function register(actor) {
  if (actor?.role !== 'supplier' || actor.ownerId !== actor.id) fail('FORBIDDEN', 403)
  const owner = actor.id
  const scope = owner + ':' + (actor.organizationId || 'personal')
  const collection = mongoose.connection.collection('merchant_registers')
  const load = async () => (await collection.findOne({ _id: scope }))?.events || []

  async function save(input) {
    if (!input || typeof input.key !== 'string' || !/^[a-f0-9-]{36}$/i.test(input.key) ||
        !Number.isSafeInteger(input.revision) || input.revision < 0) fail('INVALID_ACTION')
    const raw = JSON.stringify(input)
    if (Buffer.byteLength(raw) > 32768) fail('INVALID_ACTION')
    const digest = createHash('sha256').update(raw).digest('hex')
    const events = await load()
    const replay = events.find(row => row.id === input.key)
    if (replay) {
      if (replay.digest !== digest) fail('CONFLICT', 409)
      return { id: replay.id, replay: true }
    }
    if (input.revision !== events.length) fail('CONFLICT', 409)
    const data = await entry(owner, input, readBook(events), input.key)
    const record = { ...data, kind: input.kind, id: input.key, number: events.length + 1, date: new Date().toISOString(), digest }
    // Check the new balances and document budget before the single journal append.
    const next = [...events, record]
    readBook(next)
    if (mongoose.mongo.BSON.calculateObjectSize({ events: next }) > 10 * 1024 * 1024) fail('BOOK_FULL', 409)
    try {
      const result = await collection.updateOne({ _id: scope, revision: events.length },
        { $inc: { revision: 1 }, $push: { events: record } },
        { upsert: !events.length, writeConcern: { w: 1, j: true } })
      if (result.modifiedCount || result.upsertedCount) return { id: record.id, replay: false }
    } catch (error) {
      if (error.code !== 11000) throw error
    }
    if ((await load()).some(row => row.id === input.key && row.digest === digest)) return { id: input.key, replay: true }
    fail('CONFLICT', 409)
  }
  return { read: async () => view(owner, await load()), save }
}
module.exports = { register }
