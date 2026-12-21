import { age, availableUnits } from './officeInsights';
import { published } from './useOfficeBook';

// Compare names and unit labels only. No price, buyer contacts or cost go into a match.
function clean(value) {
  if (typeof value !== 'string') return '';
  return value.normalize('NFKD').toLowerCase().replace(/[\p{M}\u0640]/gu, '')
    .replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) & 15))
    .replace(/(\d),(?=\d)/g, '$1.').trim().replace(/\s+/g,' ');
}

function unitKey(label) {
  const unit = clean(label);
  if (['قطعة','قطع','piece','pieces','pc','pcs','unit','units','unite','unites'].includes(unit)) return 'piece';
  if (['كيلوغرام','كيلو','كغ','kg','kilogram','kilograms','kilogramme','kilogrammes'].includes(unit)) return 'kg';
  return unit;
}

// Whole-word equivalents only. Never stem arbitrary brand names, model codes,
// dimensions or sizes. The seller still reviews the original buyer text.
const equivalents = new Map();
for (const group of [
  ['قميص','chemise','chemises','shirt','shirts','قمصان','قميجة','قميجات','قمايج','قميجا'],
  ['قطن','قطني','قطنية','coton','cotton'],
  ['سروال','pantalon','pantalons','trousers','سراويل','سراول'],
  ['حذاء','أحذية','صباط','صباطات'],
  ['هاتف','هواتف','تليفون','تليفونات'],
  ['شاحن','chargeur','chargeurs','charger','chargers','شواحن','شارجور','شارجورات'],
  ['كابل','cable','cables','كابلات','كابلو','كابلوات'],
  ['سماعة','سماعات'],
  ['أسود','سوداء','كحل','noir','noire','black'],
  ['أبيض','بيضاء','بيض','blanc','blanche','white'],
  ['أزرق','زرقاء','زرق','bleu','bleue','blue'],
  ['أحمر','حمراء','حمر','rouge','red']
]) {
  for (const term of group) equivalents.set(clean(term),clean(group[0]));
}

function equivalent(word) {
  const bare = word.startsWith('ال') ? word.slice(2) : word;
  return equivalents.get(bare) ?? word;
}

function nameParts(label) {
  const words = clean(label).replace(/^(طلب شراء |اريد |recherche |looking for )/u, '')
    .split(/[\s،,;:()]+/u).filter(word => word && !['بالجملة','للجملة','wholesale','en','gros'].includes(word));
  if (!words.some(word => /\p{L}{2}/u.test(word))) return null;
  const literal = words.join(' ');
  const normalized = words.map(equivalent);
  const key = normalized.join(' ');
  // Keep model numbers, dimensions and common letter sizes tied to the correct variant.
  const variant = words.filter(word => /\d|^(?:xxs|xs|s|m|l|xl|xxl|xxxl|xxxxl)$/u.test(word)).join(' ');
  return { key, words:normalized, variant, literal };
}

export function sameVariant(a,b) {
  const left = nameParts(a), right = nameParts(b);
  return Boolean(left && right && left.variant === right.variant &&
    [...left.words].sort().join(' ') === [...right.words].sort().join(' '));
}

function eligible(row) {
  return row?.status === 'open' && (!row.createdAt || typeof row.createdAt === 'string') && typeof row._id === 'string' && /^[a-zA-Z0-9_-]+$/.test(row._id) &&
    !row.operation && !row.offerRecovery && Array.isArray(row.quotes) && !row.quotes.length &&
    Number.isSafeInteger(row.quantity) && row.quantity > 0 && Boolean(unitKey(row.unit));
}

export function stillOpen(previous, fresh) {
  return eligible(fresh) && ['_id','productName','unit','quantity','buyerCity','category','notes','targetPrice','imageUrl']
    .every(key => previous[key] === fresh[key]);
}

export function matchRequests(rows, products) {
  const catalogue = [];
  for (const product of products) {
    if (!product || product.availability === 'out_of_stock' || !published(product) || product.unitChanged || !product._id) continue;
    const name = nameParts(product.name);
    const unit = unitKey(product.unit);
    if (name && unit) catalogue.push({ product, name, unit, free:availableUnits(product) });
  }
  const matches = new Map();
  if (!catalogue.length) return matches;
  for (const row of rows) {
    if (!eligible(row) || matches.has(row._id)) continue;
    const wanted = nameParts(row.productName);
    if (!wanted) continue;
    const unit = unitKey(row.unit);
    const distinctive = new Set(wanted.words).size >= 2;
    let best;
    for (const entry of catalogue) {
      if (row.quantity < (entry.product.moq || 1) || entry.unit !== unit || entry.name.variant !== wanted.variant) continue;
      const exact = entry.name.key === wanted.key;
      // A single shared generic word should never trigger a suggestion.
      if (!exact && (!distinctive ||
          !wanted.words.every(word => entry.name.words.includes(word)))) continue;
      const fits = entry.free !== null && entry.free >= row.quantity;
      const sameText = entry.name.literal === wanted.literal;
      const nearby = Boolean(clean(row.buyerCity) && clean(row.buyerCity) === clean(entry.product.city));
      const score = (fits ? 8 : entry.free === null ? 4 : 0) + (exact ? 2 : 0) + (sameText ? 0.5 : 0) + (nearby ? 0.25 : 0);
      if (!best || score > best.score) best = { request:row, product:entry.product, free:entry.free, score, nearby, exact };
    }
    if (best) matches.set(row._id,best);
  }
  return new Map([...matches].sort(([,a],[,b]) => b.score - a.score ||
    (Date.parse(b.request.createdAt) || 0) - (Date.parse(a.request.createdAt) || 0)));
}

export function matchText(l, { product, request, free }, compact = false) {
  const count = free === null ? l('تأكد من المخزون','Vérifier le stock','Check stock') :
    free < request.quantity ? l('ناقص ','Manque ','Short by ') + (request.quantity - free) :
      l('المتاح ','Disponible ','Available ') + free;
  if (compact) return request.quantity + ' ' + request.unit + ' · ' + count;
  return [product.name, count + (free === null ? '' : ' ' + product.unit)].join(' · ');
}

// Select one person at a time. A completed reminder suppresses another prompt for 30 days.
export function nextCustomer(book, today) {
  const skip = new Set((book.reminders || []).filter(r => r.target === 'client').map(r => r.targetId));
  for (const entry of book.journal) {
    if (entry.kind === 'done' && entry.target === 'client' && age(entry.date,today) < 30) skip.add(entry.targetId);
  }
  let next;
  for (const client of book.clients) {
    if (!client.id || !client.name || client.credit !== 0 || skip.has(client.id)) continue;
    const days = age(client.lastPurchase,today);
    if (days === null || days < 30) continue;
    if (!next || days > next.days) next = { client, days };
  }
  if (!next) return null;
  const last = book.documents.find(d => d.kind === 'sale' && d.net > 0 && d.client?.id === next.client.id &&
    d.date === next.client.lastPurchase);
  const item = last?.lines?.find(line => line.quantity > (line.returned || 0));
  return { ...next, item:item?.name };
}
