import { agreedProduct } from '../../common/CommercialAgreement';

// Advisory only: a quote neither holds stock nor changes the buyer's requested amount.
export function quoteStock(rfq, item) {
  const id = rfq?.productId?._id;
  const terms = agreedProduct(rfq);
  const unit = terms?.unit;
  const requested = rfq?.quantity;
  const stock = item?.stock;
  if (!id || item?._id !== id || !stock || !unit || item.unitChanged ||
      (terms.id && terms.id !== id) || (terms._id && terms._id !== id) ||
      item.unit !== unit || stock.unit !== unit || rfq.productId.unit !== unit ||
      !Number.isSafeInteger(requested) || requested < 1) return null;
  const { quantity, reserved, available, cost } = stock;
  // Never substitute physical quantity or an assumed zero for an unknown free balance.
  if (![quantity, reserved, available].every(n => Number.isSafeInteger(n) && n >= 0) ||
      quantity - reserved !== available) return null;
  const unitCost = item.currency === 'MAD' && rfq.currency === 'MAD' &&
    Number.isSafeInteger(cost) && cost > 0 ? cost : null;
  return { requested, available, missing:Math.max(0, requested - available), unit, unitCost };
}

export function stockMessage(l, check, compact = false) {
  const { requested, available, missing, unit } = check;
  const amount = requested + (compact ? '' : ' ' + unit);
  if (!missing) return l('المطلوب ' + amount + ' · المتاح ' + available,
    'Demande : ' + amount + ' · Disponible : ' + available,
    'Requested: ' + amount + ' · Available: ' + available);
  return l('ناقص ' + missing + ' · المتاح ' + available + ' من ' + amount,
    'Manque ' + missing + (compact ? ' · Dispo ' + available + '/' + requested : ' · Dispo : ' + available + ' sur ' + amount),
    'Short ' + missing + ' · ' + available + ' of ' + amount + ' available');
}
