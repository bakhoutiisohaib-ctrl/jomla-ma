'use strict'

// Internal registry for the isolated inventory ledger. Scope is resolved by
// the ledger from an authenticated owner, never from an HTTP request body.
// Identities and measurement definitions are immutable in this checkpoint.
const {createHash,randomUUID}=require('node:crypto')
const {parseQuantity}=require('../utils/inventoryQuantities')
const WC={w:1,j:true,wtimeout:10000}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
function fail(code){throw Object.assign(new Error(code),{code})}
function code(v){if(typeof v!=='string'||!/^[A-Z0-9_-]{1,64}$/.test(v))fail('INVALID_REGISTRY_CODE');return v}
function text(v,max,optional=false){
 if(typeof v!=='string'||v.length>max||v!==v.trim()||(!optional&&!v.length)||/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(v))fail('INVALID_REGISTRY_TEXT')
 return v
}
function shape(v,fields){if(!v||Object.getPrototypeOf(v)!==Object.prototype||Object.keys(v).length!==fields.length||!fields.every(k=>Object.hasOwn(v,k)))fail('INVALID_INPUT')}
function item(v){
 shape(v,['code','name','unit','scale'])
 parseQuantity('0',v.scale)
 return {code:code(v.code),name:text(v.name,160),unit:text(v.unit,32),scale:v.scale}
}
function warehouse(v){
 shape(v,['code','name','city','address'])
 return {code:code(v.code),name:text(v.name,160),city:text(v.city,100,true),address:text(v.address,300,true)}
}
function createInventoryRegistry(connection){
 const items=connection.db.collection('inventory_items_i1b')
 const warehouses=connection.db.collection('inventory_warehouses_i1b')
 const config={item:{collection:items,normalize:item},warehouse:{collection:warehouses,normalize:warehouse}}
 const identity=(s,kind,c)=>hash([s.ownerId,s.organizationId,kind,c])
 function verify(d,s,kind,c){
  try{
   if(!d||d.version!==1||d.kind!==kind||d.ownerId!==s.ownerId||d.organizationId!==s.organizationId||d.code!==c||d._id!==identity(s,kind,c)||!Number.isFinite(Date.parse(d.createdAt)))fail('CORRUPT_REGISTRY')
   const normalized=config[kind].normalize(d.definition)
   if(normalized.code!==c||!same(normalized,d.definition))fail('CORRUPT_REGISTRY')
   return normalized
  }catch{fail('CORRUPT_REGISTRY')}
 }
 async function init(){
  for(const {collection} of Object.values(config))await collection.createIndex({ownerId:1,organizationId:1,code:1},{unique:true,name:'owner_org_code_unique',writeConcern:WC})
 }
 async function get(s,kind,c){
  c=code(c)
  const d=await config[kind].collection.findOne({...s,_id:identity(s,kind,c)})
  if(!d)fail(kind==='item'?'ITEM_NOT_REGISTERED':'WAREHOUSE_NOT_REGISTERED')
  return verify(d,s,kind,c)
 }
 async function register(s,kind,input){
  const {collection,normalize}=config[kind],definition=normalize(input),c=definition.code
  const d={_id:identity(s,kind,c),...s,version:1,kind,code:c,definition,createdAt:new Date().toISOString()}
  try{await collection.insertOne(d,{writeConcern:WC});return {...definition,replayed:false}}
  catch(e){if(e.code!==11000)throw e}
  const existing=await get(s,kind,c)
  if(!same(existing,definition))fail('REGISTRY_CONFLICT')
  const ack=await collection.updateOne({...s,_id:d._id},{$set:{replayFence:randomUUID()}},{writeConcern:WC})
  if(ack.matchedCount!==1)fail('CORRUPT_REGISTRY')
  return {...existing,replayed:true}
 }
 async function list(s,kind,after='',limit=50){
  if(after!=='')code(after)
  if(!Number.isInteger(limit)||limit<1||limit>100)fail('INVALID_PAGE')
  const rows=await config[kind].collection.find({...s,code:{$gt:after}}).sort({code:1}).limit(limit+1).toArray()
  const page=rows.slice(0,limit).map(d=>verify(d,s,kind,d.code))
  return {rows:page,next:rows.length>limit?page.at(-1).code:null}
 }
 async function resolve(s,itemCode,locationCode){
  const [definition]=await Promise.all([get(s,'item',itemCode),get(s,'warehouse',locationCode)])
  return definition
 }
 return {init,get,register,list,resolve}
}
module.exports={createInventoryRegistry}
