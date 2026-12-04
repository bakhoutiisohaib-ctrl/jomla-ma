'use strict'
// Unwired lab candidate. No CLI, timer, service installation or general URL/command input.
// One owner-serialized reconciler per managed broker; adapters must be bounded and
// stop() must confirm that the service and its listeners are absent before returning true.
const {isIPv4,BlockList}=require('node:net')
const {Resolver}=require('node:dns/promises')
const HOST='www.googleapis.com', MIN_RETRY_MS=5000, MAX_REFRESH_MS=60000, MAX_CANDIDATES=2
const blocked=new BlockList()
for(const [ip,bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]])blocked.addSubnet(ip,bits,'ipv4')
const publicV4=ip=>typeof ip==='string'&&isIPv4(ip)&&!blocked.check(ip,'ipv4')
function normalize(records){
 if(!Array.isArray(records)||!records.length||records.length>32)throw Error('DNS_INVALID')
 const map=new Map()
 for(const r of records){
  if(!r||!publicV4(r.address)||!Number.isSafeInteger(r.ttl)||r.ttl<5||r.ttl>2147483647)throw Error('DNS_INVALID')
  map.set(r.address,Math.min(map.get(r.address)??Infinity,r.ttl))
 }
 return {addresses:[...map.keys()].sort(),ttlMs:Math.min(MAX_REFRESH_MS,...Array.from(map.values(),v=>v*1000))}
}
async function resolveGoogleA(){
 const resolver=new Resolver({timeout:1500,tries:1})
 const timer=setTimeout(()=>resolver.cancel(),4000)
 try{return await resolver.resolve4(HOST,{ttl:true})}finally{clearTimeout(timer)}
}
function createAddressReconciler({resolveRecords=resolveGoogleA,stop,launch,check,clock=()=>Number(process.hrtime.bigint()/1000000n)}={}){
 if([resolveRecords,stop,launch,check,clock].some(f=>typeof f!=='function'))throw Error('ADAPTER_INVALID')
 let current=null,initialized=false,locked=false,next=0,last=-1,active=null,retryAfter=null
 const result=(state)=>Object.freeze({state,address:current,nextCheckMs:next})
 const time=()=>{const t=clock();if(!Number.isSafeInteger(t)||t<0||t<last||t>Number.MAX_SAFE_INTEGER-MAX_REFRESH_MS)throw Error('CLOCK_INVALID');last=t;return t}
 async function clear(){
  current=null
  try{if(await stop()!==true)throw Error()}catch{locked=true;return false}
  return true
 }
 async function healthy(address){try{return await check(address)===true}catch{return false}}
 async function run(){
  if(locked)return result('locked')
  let t
  try{t=time()}catch{await clear();locked=true;return result('locked')}
  if(t<next)return result('not_due')
  if(!initialized){if(!await clear())return result('locked');initialized=true}
  let records,leaseEnd
  try{const started=time();records=normalize(await resolveRecords());leaseEnd=started+records.ttlMs;if(time()>=leaseEnd)throw Error('DNS_EXPIRED')}
  catch{if(!await clear())return result('locked');next=t+MIN_RETRY_MS;return result('dns_unavailable')}
  try{
   const old=current
   if(old&&records.addresses.includes(old)&&await healthy(old)&&time()<leaseEnd){next=leaseEnd;return result('retained')}
   if(!await clear())return result('locked')
   const ordered=[...records.addresses.filter(a=>a!==old),...records.addresses.filter(a=>a===old)]
   const index=old?0:(ordered.indexOf(retryAfter)+1)%ordered.length
   const candidates=[...ordered.slice(index),...ordered.slice(0,index)].slice(0,MAX_CANDIDATES)
   for(const address of candidates){
    if(time()>=leaseEnd)break
    let ok=false
    try{ok=await launch(address)===true&&await healthy(address)&&time()<leaseEnd}catch{}
    if(ok){current=address;retryAfter=null;next=leaseEnd;return result(old?'rotated':'started')}
    retryAfter=address
    if(!await clear())return result('locked')
   }
   next=Math.max(time(),t)+MIN_RETRY_MS;return result('unavailable')
  }catch{await clear();locked=true;return result('locked')}
 }
 function reconcile(){
  if(active)return active
  active=run().finally(()=>{active=null})
  return active
 }
 return Object.freeze({reconcile})
}
module.exports={HOST,normalize,resolveGoogleA,createAddressReconciler}
