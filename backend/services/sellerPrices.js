const Product = require('../models/Product')
const Store = require('../models/Store')
const { updateProductOnce } = require('./productUpdate')
const { assertProductImagesOwned } = require('./mediaPrivacy')
const { badRequest } = require('../utils/catalog')

const owner = req => req.supplier.ownerId || req.supplier.id
const validId = id => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id)
const money = n => typeof n === 'number' && n > 0 && Number.isSafeInteger(Math.round(n * 100)) && Math.round(n * 100) / 100 === n

// A small projection for the seller's matching, comparison and price tools.
// Cursor pagination avoids loading descriptions, photos and contacts for the full catalogue.
async function cataloguePage(req) {
  const { after } = req.query
  if (after !== undefined && !validId(after)) throw badRequest('راجع صفحة المنتجات')
  const data = await Product.find({ supplierId: owner(req), isDraft: false, moderationStatus: { $ne: 'hidden' },
    ...(after ? { _id: { $gt: after } } : {}) })
    .select('name category currency unit moq price priceTiers pricingMode editRevision isDraft availability city createdAt')
    .sort({ _id: 1 }).limit(501).maxTimeMS(5000)
  const more = data.length > 500
  return { data: data.slice(0, 500), next: more ? String(data[499]._id) : null }
}

function validateBatch(req) {
  const key = req.get('Idempotency-Key')
  const rows = req.body?.items
  if (req.body?.confirm !== true || !/^[a-zA-Z0-9_-]{16,120}$/.test(key || '') ||
      !Array.isArray(rows) || !rows.length || rows.length > 10 ||
      rows.some(r => !validId(r?.id) || !Number.isSafeInteger(r.revision) || r.revision < 0 ||
        !money(r.price) || !Array.isArray(r.tiers) || r.tiers.length > 30 || !r.tiers.every(money)) ||
      new Set(rows.map(r => r.id)).size !== rows.length) throw badRequest('راجع المنتجات والأثمنة وأكد التعديل')
  return { key, rows }
}

// Only prices on existing listings can change. Keep publication, rights,
// moderation, availability, tier boundaries and the media index untouched.
async function savePrices(req) {
  const { key, rows } = validateBatch(req)
  const results = []
  for (const row of rows) {
    const update = { supplier: req.supplier, params: { id: row.id }, body: { price: row.price, priceTiers: row.tiers },
      get: field => field === 'Idempotency-Key' ? 'prices_' + key : String(row.revision) }
    try {
      const saved = await updateProductOnce(update, async product => {
        if (product.isDraft !== false || product.moderationStatus === 'hidden' || product.pricingMode !== 'fixed' ||
            !product.storeId || product.priceTiers.length !== row.tiers.length ||
            !await Store.exists({ _id: product.storeId, supplierId: owner(req), reviewStatus: 'approved',
              isActive: true, adminSuspended: { $ne: true } })) throw badRequest('راجع حالة المنتج والمتجر')
        await assertProductImagesOwned(product)
        product.price = row.price
        product.priceTiers.forEach((tier, i) => { tier.price = row.tiers[i] })
        await product.validate()
      }, { pricesOnly: true })
      results.push({ id: row.id, status: 'saved', revision: saved.product.editRevision, replayed: saved.replayed })
    } catch (e) {
      const status = e.status === 409 ? 'changed' : [400,403,404,422].includes(e.status) || e.name === 'ValidationError' ? 'review' : 'uncertain'
      results.push({ id: row.id, status })
    }
  }
  return { results }
}

module.exports = { cataloguePage, savePrices }
