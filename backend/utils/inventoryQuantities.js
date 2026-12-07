'use strict'

// Pure quantity arithmetic; no MongoDB, permissions, publication or network IO.
// All stored quantities are integer quanta of one immutable stock unit/scale.
const MAX = Number.MAX_SAFE_INTEGER
function fail(code) {
  throw Object.assign(new Error(code), { code })
}
function integer(value) {
  if (!Number.isSafeInteger(value) || value < 0) fail('INVALID_QUANTITY')
  return value
}
function add(a, b) {
  if (a > MAX - b) fail('QUANTITY_OVERFLOW')
  return a + b
}
function parseQuantity(text, scale) {
  if (!Number.isInteger(scale) || scale < 0 || scale > 6) fail('INVALID_SCALE')
  if (typeof text !== 'string' || text.length > 24 || !/^(0|[1-9]\d*)(?:\.\d+)?$/.test(text)) fail('INVALID_QUANTITY')
  const [whole, fraction = ''] = text.split('.')
  if (fraction.length > scale) fail('INVALID_PRECISION')
  const value = BigInt(whole) * 10n ** BigInt(scale) + BigInt(fraction.padEnd(scale, '0') || '0')
  if (value > BigInt(MAX)) fail('QUANTITY_OVERFLOW')
  return Number(value)
}
function stockBalance(onHand, reserved) {
  integer(onHand)
  integer(reserved)
  if (reserved > onHand) fail('INVALID_BALANCE')
  return { onHand, reserved, available: onHand - reserved }
}
// reservationRemaining must come from a verified reservation for the SAME
// position and order, never a client payload. Persistence must atomically check
// revision, identity, deduplication and update BOTH reservation and stock.
function transitionStock(balance, command) {
  if (!balance || !command) fail('INVALID_COMMAND')
  const before = stockBalance(balance.onHand, balance.reserved)
  const { type, quantity } = command
  if (!['receive', 'issue', 'reserve', 'release', 'fulfill', 'reconcile'].includes(type)) fail('INVALID_COMMAND')
  const q = integer(quantity)
  if (!q && type !== 'reconcile') fail('INVALID_QUANTITY')
  let { onHand, reserved } = before
  let remaining
  if (['reserve', 'release', 'fulfill'].includes(type)) {
    remaining = integer(command.reservationRemaining)
    if (remaining > reserved) fail('INVALID_RESERVATION')
  } else if (Object.hasOwn(command, 'reservationRemaining')) fail('INVALID_COMMAND')
  switch (type) {
    case 'receive': onHand = add(onHand, q); break
    case 'issue':
      if (q > before.available) fail('INSUFFICIENT_AVAILABLE')
      onHand -= q
      break
    case 'reserve':
      if (q > before.available) fail('INSUFFICIENT_AVAILABLE')
      reserved = add(reserved, q)
      remaining = add(remaining, q)
      break
    case 'release':
    case 'fulfill':
      if (q > remaining) fail('INSUFFICIENT_RESERVATION')
      remaining -= q
      reserved -= q
      if (type === 'fulfill') onHand -= q
      break
    case 'reconcile':
      if (q < reserved) fail('COUNT_BELOW_RESERVED')
      onHand = q
      break
  }
  const after = stockBalance(onHand, reserved)
  return { before, after, delta: { onHand: after.onHand - before.onHand, reserved: after.reserved - before.reserved },
    ...(remaining !== undefined ? { reservationRemaining: remaining } : {}) }
}
module.exports = { parseQuantity, stockBalance, transitionStock }
