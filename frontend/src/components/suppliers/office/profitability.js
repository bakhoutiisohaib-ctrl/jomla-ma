import { age, nowLocal } from './moroccoTime';
import { availableUnits } from './officeInsights';

// The ledger stores integer centimes. Allocate merchandise only. Freight,
// overhead, cash collection and credit are handled in the overall report.
export function profitability(book,days,asOf) {
  let incomplete=false;
  const day=nowLocal(asOf).day;
  const products=new Map(), customers=new Map(), sales=new Map();
  const inPeriod=date=>{
    const n=age(date,day);
    return n!==null && n>=0 && n<days && Date.parse(date)<=asOf.getTime();
  };
  function post(doc,line,revenue,cost,units){
    if(![revenue,cost,units].every(Number.isSafeInteger) || !line.productId || !line.unit || !line.name){
      incomplete=true;
      return;
    }
    const apply=(map,id,name,unit)=>{
      const row=map.get(id)||{id,name,unit,revenue:0,cost:0,units:0,orders:new Set()};
      row.revenue+=revenue;
      row.cost+=cost;
      row.units+=units;
      row.orders.add(doc.id);
      map.set(id,row);
    };
    apply(products,JSON.stringify([line.productId,line.unit]),line.name,line.unit);
    if(doc.client?.id)apply(customers,doc.client.id,doc.client.name);
  }
  for(const doc of book.documents){
    if(doc.kind!=='sale')continue;
    sales.set(doc.id,doc);
    if(!inPeriod(doc.date))continue;
    for(const line of doc.lines)post(doc,line,line.quantity*line.price,line.quantity*line.cost,line.quantity);
  }
  for(const event of book.journal){
    if(event.kind!=='return' || !inPeriod(event.date))continue;
    const doc=sales.get(event.saleId);
    const line=doc?.lines.find(l=>l.productId===event.productId);
    if(!line){incomplete=true;continue;}
    post(doc,line,-event.value,event.restock ? -event.quantity*line.cost : 0,-event.quantity);
  }
  const rank=map=>Array.from(map.values(),r=>{
    const profit=r.revenue-r.cost;
    return {...r,orders:r.orders.size,profit,margin:r.revenue>0 ? 100*profit/r.revenue : null};
  }).sort((a,b)=>b.profit-a.profit || b.revenue-a.revenue);
  return incomplete ? null : {products:rank(products),customers:rank(customers)};
}

export function idleStock(book,asOf){
  const today=nowLocal(asOf).day;
  const counts=new Map();
  const recent=new Set();
  for(const r of book.journal) {
    if(r.kind!=='count'||!r.unit||!Number.isFinite(Date.parse(r.date))||Date.parse(r.date)>asOf.getTime())continue;
    const last=counts.get(r.productId);
    if(!last || Date.parse(last.date)<Date.parse(r.date))counts.set(r.productId,r);
  }
  for(const sale of book.documents){
    if(sale.kind==='sale' && Date.parse(sale.date)<=asOf.getTime() && age(sale.date,today)<30){
      for(const line of sale.lines)recent.add(line.productId);
    }
  }
  const items=[];
  for(const p of book.products){
    const free=availableUnits(p), count=counts.get(p._id);
    if(recent.has(p._id) || !free || !count || count.unit!==p.unit || count.quantity<=0 ||
      age(count.date,today)<30 || !Number.isSafeInteger(p.stock.cost*free)) continue;
    items.push({product:p,free,capital:p.stock.cost*free});
  }
  return items.sort((a,b)=>b.capital-a.capital);
}
