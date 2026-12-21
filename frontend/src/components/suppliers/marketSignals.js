import { sameVariant } from './office/opportunities';

const week = 7 * 86400000;

// Predict one week from pairs of preceding weeks in this product's history.
// Validate on the three most recent weeks, training only on earlier windows.
function predict(history) {
  const last = history.length-1;
  const samples = [];
  for (let i=2;i<=last;i++) {
    const distance = Math.abs(history[i-2]-history[last-1]) + Math.abs(history[i-1]-history[last]);
    samples.push({distance,value:history[i]});
  }
  const nearest = samples.sort((a,b)=>a.distance-b.distance).slice(0,3);
  return nearest.reduce((sum,r)=>sum+r.value/(1+r.distance),0) /
    nearest.reduce((sum,r)=>sum+1/(1+r.distance),0);
}

export function forecast(history) {
  if (history.length<10 || history.filter(v=>v>0).length<6) return null;
  let error=0, baseline=0;
  for (let i=history.length-3;i<history.length;i++) {
    error+=Math.abs(history[i]-predict(history.slice(0,i)));
    baseline+=Math.abs(history[i]-history[i-1]);
  }
  if (error>baseline || error>history.slice(-3).reduce((sum,n)=>sum+n,0)*0.5) return null;
  return Math.round(predict(history));
}

export function demandRows(catalogue,requests,now) {
  const map = new Map(catalogue.map(product=>[product._id,{product,history:Array(10).fill(0),accepted:0}]));
  for(const request of requests){
    const item=map.get(request.productId?._id || request.decision?.agreement?.product?.id || request.productId);
    const age=now-Date.parse(request.createdAt);
    if(!item || !(age>=0 && age<10*week) || request.status==='creating') continue;
    item.history[9-Math.floor(age/week)]++;
    if(age<week && request.status==='accepted') item.accepted++;
  }
  return [...map.values()].map(({product,history,accepted})=>{
    const days=now-Date.parse(product.createdAt);
    return {product, accepted, current:history[9], previous:days>=2*week ? history[8] : null,
      estimate: days>=10*week ? forecast(history) : null};
  }).sort((a,b)=>b.current-a.current || b.accepted-a.accepted || (b.previous||0)-(a.previous||0));
}

// Only compare complete sets of public, priced offers for the same quantity.
// One lowest qualifying quote per OTHER supplier keeps duplicate listings from skewing the median.
export function marketComparison(data,product,owner,quantity) {
  if(data?.anchorId!==product._id || data.quantity!==quantity || !data.familyKnown ||
     data.currency!==product.currency || data.unit!==product.unit || !Array.isArray(data.offers) ||
     data.total!==data.offers.length || !owner) return null;
  let ours;
  const prices = new Map();
  for(const p of data.offers) {
    const id=p.supplierId?._id, quote=p.quote;
    if (!id || p.unit!==product.unit || p.currency!==product.currency || p.moq>quantity ||
        !sameVariant(product.name,p.name) || quote?.kind!=='fixed' || !(quote.total>0) ||
        !Number.isFinite(quote.unitPrice) || quote.unitPrice<=0) continue;
    if(id===owner) {
      if(p._id===product._id) ours=quote.unitPrice;
    } else prices.set(id,Math.min(prices.get(id) ?? Infinity,quote.unitPrice));
  }
  if(!ours || !prices.size) return null;
  const sorted=[...prices.values()].sort((a,b)=>a-b);
  const i=Math.floor(sorted.length/2);
  return {ours,count:sorted.length,median:(sorted[i]+sorted[Math.floor((sorted.length-1)/2)])/2};
}
