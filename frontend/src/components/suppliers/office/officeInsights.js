// Use civil dates in Morocco even when the device is abroad; avoid 23/25-hour day arithmetic.
const clock = new Intl.DateTimeFormat('en-GB', { timeZone:'Africa/Casablanca', hourCycle:'h23',
  year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit' });

export function nowLocal(instant = new Date()) {
  const parts = Object.fromEntries(clock.formatToParts(instant).map(({type,value}) => [type,value]));
  return { day:parts.year + '-' + parts.month + '-' + parts.day, time:parts.hour + ':' + parts.minute };
}
export function age(instant, today) {
  if (!instant || !Number.isFinite(Date.parse(instant))) return null;
  return (Date.parse(today) - Date.parse(nowLocal(new Date(instant)).day)) / 86400000;
}
export const remaining = product => product?.stock?.available ?? product?.stock?.quantity ?? 0;
// Only a reconciled, same-unit count can support an availability or sell-through estimate.
export function availableUnits(product) {
  const stock = product?.stock;
  if (!stock || product.unitChanged || !product.unit || product.unit !== stock.unit) return null;
  const {quantity, reserved, available} = stock;
  return [quantity,reserved,available].every(n => Number.isSafeInteger(n) && n >= 0) &&
    quantity - reserved === available ? available : null;
}

export const forOrder = (book,id) => book.shipments?.find(row => row.rfqId === id);
export const taskFor = (book,target,targetId) => book.reminders?.find(row => row.target === target && row.targetId === targetId);
export const dueAt = row => row.due + ' ' + (row.time || '00:00');
export const ready = (row,now) => dueAt(row) <= now.day + ' ' + now.time;
export const finished = (book,id) => book.documents.some(doc => doc.rfqId === id);

export function prioritise(rows, preference) {
  return [...rows].sort((a,b) => a.rank - b.rank ||
    Number(b.type === preference) - Number(a.type === preference) ||
    a.when.localeCompare(b.when) || a.id.localeCompare(b.id));
}

// Recognize returns on their actual date. A collection settles credit, never a second sale.
export function compare(book, days, today) {
  const periods = Array.from({length:2}, () => ({ sales:0, cost:0, expenses:0, profit:0, site:0, counter:0 }));
  const periodOf = row => {
    const distance = age(row.date,today);
    return distance === null || distance < 0 ? undefined : periods[Math.floor(distance / days)];
  };
  const sales = new Map();
  for (const doc of book.documents) {
    if (doc.kind !== 'sale') continue;
    sales.set(doc.id,doc);
    const period = periodOf(doc);
    if (!period) continue;
    period.sales += doc.total;
    period[doc.source] += doc.total;
    for (const line of doc.lines) period.cost += line.quantity * line.cost;
  }
  for (const row of book.journal) {
    if (!['expense','return'].includes(row.kind)) continue;
    const period = periodOf(row);
    if (!period) continue;
    if (row.kind === 'expense') period.expenses += row.value;
    else {
      const sale = sales.get(row.saleId);
      period.sales -= row.value;
      period[sale.source] -= row.value;
      if (row.restock) period.cost -= row.quantity * sale.lines.find(l => l.productId === row.productId).cost;
    }
  }
  for (const p of periods) p.profit = p.sales - p.cost - p.expenses;
  return periods;
}

// Highlight one recorded change. This is a comparison, not a prediction of future earnings.
export function profitReview(current, previous) {
  if (!(previous.sales > 0 && current.profit < previous.profit)) return null;
  const movements = [
    { key:'sales', delta:previous.sales - current.sales },
    { key:'cost', delta:current.cost - previous.cost },
    { key:'expenses', delta:current.expenses - previous.expenses }
  ];
  return movements.filter(m => Number.isSafeInteger(m.delta) && m.delta > 0).sort((a,b) => b.delta-a.delta)[0] || null;
}

export function productActivity(book, requests, today) {
  const list = new Map(book.products.filter(p => p.isDraft === false && p.moderationStatus !== 'hidden').map(p =>
    [p._id,{ product:p, inquiries:0, accepted:0, units:0, week:0 }]));
  for (const r of requests) {
    const item = list.get(r.productId?._id || r.decision?.agreement?.product?.id || r.productId);
    if (item) {
      item.inquiries++;
      if (r.status === 'accepted') item.accepted++;
    }
  }
  const observed = new Set();
  for (const event of book.journal) {
    if (event.kind === 'count' && event.unit && list.get(event.productId)?.product.unit === event.unit &&
        age(event.date,today) >= 6) observed.add(event.productId);
  }
  for (const doc of book.documents) {
    if (doc.kind !== 'sale') continue;
    const distance = age(doc.date,today);
    if (distance === null || distance < 0) continue;
    for (const line of doc.lines) {
      const item = list.get(line.productId);
      if (!item || item.product.unit !== line.unit) continue;
      const net = line.quantity - (line.returned || 0);
      item.units += net;
      if (distance >= 6) observed.add(line.productId);
      if (distance < 7) item.week += net;
    }
  }
  for (const item of list.values()) {
    const free = availableUnits(item.product);
    if (observed.has(item.product._id) && item.week > 0 && free !== null) {
      item.cover = Math.ceil(free * 7 / item.week);
    }
  }
  return [...list.values()].sort((a,b) => b.inquiries-a.inquiries || (b.product.views || 0)-(a.product.views || 0));
}
