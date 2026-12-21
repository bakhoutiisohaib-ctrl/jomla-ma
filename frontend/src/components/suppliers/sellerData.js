import { apiRequest } from '../../api/config';
import { getSessionToken } from '../../api/session';

export async function readCatalogue(signal) {
  const token = getSessionToken(), rows = [], seen = new Set();
  let after;
  do {
    const page = await apiRequest('/products/mine/summary' + (after ? '?after=' + after : ''),
      { token, signal, cache:'no-store' });
    if (signal.aborted || token !== getSessionToken() || !Array.isArray(page.data)) throw Error();
    for (const item of page.data) {
      if (!/^[a-f0-9]{24}$/.test(item?._id) || seen.has(item._id) || item.isDraft !== false) throw Error();
      seen.add(item._id);
      rows.push(item);
    }
    if (page.next !== null && (!page.data.length || page.next !== rows[rows.length-1]._id)) throw Error();
    after = page.next;
  } while (after);
  return rows;
}

// The percentage is expressed in hundredths of one percent. Round each
// original price once, including the individual quantity brackets.
export function priceChange(product, points) {
  if (!Number.isInteger(points) || !points || points <= -10000 || points > 10000 ||
      product.isDraft !== false || product.moderationStatus === 'hidden' || product.pricingMode !== 'fixed' ||
      !Number.isSafeInteger(product.editRevision) || product.editRevision < 0) return null;
  const change = price => {
    const cents = Math.round(price * 100);
    if (cents / 100 !== price || cents <= 0 || !Number.isSafeInteger(cents * (10000 + points) + 5000)) return null;
    return Math.floor((cents * (10000 + points) + 5000) / 10000) / 100;
  };
  const price = change(product.price);
  const tiers = (product.priceTiers || []).map(t => change(t.price));
  if (!price || tiers.some(t => !t) ||
      (price === product.price && tiers.every((p,i) => p === product.priceTiers[i].price))) return null;
  return {id:product._id, revision:product.editRevision, price, tiers};
}

export async function commitPrices(items, key, signal, progress) {
  const token = getSessionToken(), results = new Map();
  for (let i=0; i<items.length; i+=10) {
    if (signal.aborted || !token || token !== getSessionToken()) return results;
    const batch = items.slice(i,i+10);
    try {
      const data = await apiRequest('/products/bulk-prices', { method:'POST', headers:{'Idempotency-Key':key},
        token, signal, body:{confirm:true, items:batch} });
      if (!Array.isArray(data.results) || data.results.length !== batch.length ||
          batch.some((r,j) => data.results[j]?.id !== r.id ||
            !['review','saved','changed','uncertain'].includes(data.results[j].status) ||
            (data.results[j].status === 'saved' && data.results[j].revision !== r.revision+1))) throw Error();
      for (const r of data.results) results.set(r.id,r.status);
    } catch {
      for (const r of batch) results.set(r.id,'uncertain');
      break;
    }
    progress(results.size);
  }
  return results;
}
