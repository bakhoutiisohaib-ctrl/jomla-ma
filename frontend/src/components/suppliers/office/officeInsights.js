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

export function productActivity(book, requests, today) {
  const list = new Map(book.products.filter(p => !p.isDraft && p.moderationStatus !== 'hidden').map(p =>
    [p._id,{ product:p, inquiries:0, accepted:0, units:0, week:0 }]));
  for (const r of requests) {
    const item = list.get(r.productId?._id || r.decision?.agreement?.product?.id || r.productId);
    if (item) {
      item.inquiries++;
      if (r.status === 'accepted') item.accepted++;
    }
  }
  const oldest = Math.max(0,...book.documents.filter(d => d.kind === 'sale').map(d => age(d.date,today) || 0));
  for (const doc of book.documents) {
    if (doc.kind !== 'sale') continue;
    const distance = age(doc.date,today);
    for (const line of doc.lines) {
      const item = list.get(line.productId);
      if (!item || item.product.unit !== line.unit) continue;
      const net = line.quantity - (line.returned || 0);
      item.units += net;
      if (distance !== null && distance >= 0 && distance < 7) item.week += net;
    }
  }
  for (const item of list.values()) {
    if (oldest >= 6 && item.week && item.product.stock && !item.product.unitChanged) {
      item.cover = Math.ceil(remaining(item.product) * 7 / item.week);
    }
  }
  return [...list.values()].sort((a,b) => b.inquiries-a.inquiries || (b.product.views || 0)-(a.product.views || 0));
}
