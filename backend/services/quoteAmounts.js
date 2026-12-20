// RFQ amounts are in major currency units. Calculate in integer minor units.
// Old offers have no separate shipping term. Preserve their original semantics.
function minor(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null
  const cents = Math.round(value * 100)
  return Number.isSafeInteger(cents) && cents / 100 === value ? cents : null
}

function quoteAmounts({ unitPrice, quantity, shippingFee }) {
  if (shippingFee === undefined) return { totalPrice: unitPrice * quantity }
  const price = minor(unitPrice), freight = minor(shippingFee)
  if (!price || freight === null || !Number.isSafeInteger(quantity) || quantity < 1) return null
  const goods = price * quantity, total = goods + freight
  if (!Number.isSafeInteger(total) || minor(goods / 100) !== goods || minor(total / 100) !== total) return null
  return { goodsTotal: goods / 100, shippingFee, totalPrice: total / 100 }
}

module.exports = { quoteAmounts }
