const {parseQuantity,stockBalance,transitionStock}=require('../utils/inventoryQuantities')
const move=(onHand,reserved,type,quantity,remaining)=>transitionStock({onHand,reserved},{type,quantity,...(remaining===undefined?{}:{reservationRemaining:remaining})})
test.each([['100',0,100],['1.25',3,1250],['0.001',3,1],['0',6,0],['9007199254740991',0,Number.MAX_SAFE_INTEGER]])('exact decimal conversion %s scale %s',(v,s,n)=>expect(parseQuantity(v,s)).toBe(n))
test.each([['1.0001',3],['-1',0],['1e3',0],['01',0],['1,5',2],[1.2,2],['9007199254740992',0],['0.1',0],['1',7],[' 1',0],['1.',2]])('rejects invalid or excessive precision %s scale %s',(v,s)=>expect(()=>parseQuantity(v,s)).toThrow())
test('online reservation, external sale, partial fulfillment and release share one physical balance',()=>{
 let b=stockBalance(100,0)
 let t=transitionStock(b,{type:'reserve',quantity:20,reservationRemaining:0})
 expect(t.after).toEqual({onHand:100,reserved:20,available:80})
 expect(t.reservationRemaining).toBe(20)
 t=transitionStock(t.after,{type:'issue',quantity:15})
 expect(t.after).toEqual({onHand:85,reserved:20,available:65})
 t=transitionStock(t.after,{type:'fulfill',quantity:12,reservationRemaining:20})
 expect(t.after).toEqual({onHand:73,reserved:8,available:65})
 expect(t.reservationRemaining).toBe(8)
 t=transitionStock(t.after,{type:'release',quantity:8,reservationRemaining:8})
 expect(t.after).toEqual({onHand:73,reserved:0,available:73})
})
test.each([['issue',81,undefined,'INSUFFICIENT_AVAILABLE'],['reserve',81,0,'INSUFFICIENT_AVAILABLE'],['fulfill',11,10,'INSUFFICIENT_RESERVATION'],['release',11,10,'INSUFFICIENT_RESERVATION'],['reconcile',19,undefined,'COUNT_BELOW_RESERVED'],['release',1,21,'INVALID_RESERVATION'],['receive',0,undefined,'INVALID_QUANTITY'],['issue',-1,undefined,'INVALID_QUANTITY'],['reserve',1,undefined,'INVALID_QUANTITY'],['receive',1,0,'INVALID_COMMAND'],['transfer',1,undefined,'INVALID_COMMAND']])('fails closed: %s %s %s',(type,q,remaining,code)=>expect(()=>move(100,20,type,q,remaining)).toThrow(code))
test('receipt and counted stock report actual delta; no input mutation',()=>{
 const b=Object.freeze({onHand:12,reserved:2,available:999})
 const t=transitionStock(b,Object.freeze({type:'receive',quantity:4}))
 expect(t.before).toEqual({onHand:12,reserved:2,available:10})
 expect(t.after).toEqual({onHand:16,reserved:2,available:14})
 expect(t.delta).toEqual({onHand:4,reserved:0})
 expect(transitionStock(t.after,{type:'reconcile',quantity:9}).delta).toEqual({onHand:-7,reserved:0})
 expect(move(9,0,'reconcile',0).after).toEqual({onHand:0,reserved:0,available:0})
 expect(b.available).toBe(999)
})
test('rejects overflow and invalid balance',()=>{
 expect(()=>move(Number.MAX_SAFE_INTEGER,0,'receive',1)).toThrow('QUANTITY_OVERFLOW')
 expect(()=>stockBalance(1,2)).toThrow('INVALID_BALANCE')
 expect(()=>stockBalance(NaN,0)).toThrow('INVALID_QUANTITY')
 expect(()=>stockBalance(1.1,0)).toThrow('INVALID_QUANTITY')
})
test('small exhaustive state space: successful movements never violate stock or reservation invariants',()=>{
 let accepted=0
 for(let onHand=0;onHand<=12;onHand++)for(let reserved=0;reserved<=onHand;reserved++)
 for(let remaining=0;remaining<=reserved;remaining++)for(let q=0;q<=13;q++)
 for(const type of ['receive','issue','reserve','release','fulfill','reconcile']){
  const scoped=['reserve','release','fulfill'].includes(type)
  const allowed=(type==='reconcile'?q>=reserved:q>0&&(type==='receive'||((type==='issue'||type==='reserve')&&q<=onHand-reserved)||((type==='release'||type==='fulfill')&&q<=remaining)))
  let result
  try{result=move(onHand,reserved,type,q,scoped?remaining:undefined)}catch(e){if(allowed)throw e;continue}
  if(!allowed)throw Error('Unexpected successful movement')
  const a=result.after
  if(a.available!==a.onHand-a.reserved||a.available<0||a.reserved<0||!Number.isSafeInteger(a.onHand)||!Number.isSafeInteger(a.reserved)||(scoped&&(result.reservationRemaining<0||result.reservationRemaining>a.reserved)))throw Error('Invariant failed')
  accepted++
 }
 expect(accepted).toBeGreaterThan(1000)
})
