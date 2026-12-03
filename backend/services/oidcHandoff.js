// Private, unmounted, one-use callback handoff. No account data or plaintext code stored.
const {createHash,randomBytes,createCipheriv,createDecipheriv}=require('node:crypto')
const COLLECTION='oidc_callback_handoffs_v1',TTL_INDEX='oidc_callback_expiry_v1',TTL_MS=300000
const part=/^[A-Za-z0-9_-]{43}(?![\s\S])/
const codePattern=/^[\x21-\x7e]{1,4096}(?![\s\S])/
const hash=s=>createHash('sha256').update(s).digest('hex')
const fail=(status=503)=>Object.assign(Error('OIDC_HANDOFF_REJECTED'),{status})
const write={writeConcern:{w:'majority',j:true},maxTimeMS:5000,collation:{locale:'simple'}}
function createOidcHandoff({provider,collection,key,clock=Date.now}={}){
 if(!['apple','microsoft'].includes(provider)||!collection||!Buffer.isBuffer(key)||key.length!==32||typeof clock!=='function')throw fail()
 const secret=Buffer.from(key)
 function now(){const t=clock();if(!Number.isSafeInteger(t)||t<=0||t>8640000000000000-TTL_MS)throw fail();return t}
 async function ready(){
  const indexes=await collection.indexes({maxTimeMS:5000})
  if(!indexes.some(i=>i.name===TTL_INDEX&&i.expireAfterSeconds===0&&i.key?.expiresAt===1&&Object.keys(i.key).length===1&&!i.sparse&&!i.partialFilterExpression))throw fail()
 }
 function selector(state,browser){
  if(typeof state!=='string'||!part.test(state)||typeof browser!=='string'||!part.test(browser))throw fail(403)
  return {_id:hash(state),provider,browserHash:hash(browser)}
 }
 const aad=row=>Buffer.from(JSON.stringify([row._id,row.provider,row.browserHash,row.intent,row.expiresAt.getTime()]))
 function valid(row,sel,t){
  return row&&Object.entries(sel).every(([k,v])=>row[k]===v)&&['login','link'].includes(row.intent)&&row.expiresAt instanceof Date&&row.expiresAt.getTime()>t&&row.expiresAt.getTime()<=t+TTL_MS
 }
 async function begin({state,browser,intent,expiresAt}){
  const sel=selector(state,browser),t=now(),expiry=new Date(expiresAt)
  if(!['login','link'].includes(intent)||!Number.isFinite(expiry.getTime())||expiry.getTime()<=t||expiry.getTime()>t+TTL_MS)throw fail()
  await ready()
  const result=await collection.insertOne({...sel,intent,expiresAt:expiry,phase:'awaiting'},{writeConcern:write.writeConcern,maxTimeMS:5000})
  if(!result.acknowledged)throw fail()
 }
 async function receive({state,browser,code,cancel=false}){
  const sel=selector(state,browser)
  if(typeof cancel!=='boolean'||(!cancel&&(typeof code!=='string'||!codePattern.test(code))))throw fail(400)
  await ready()
  const row=await collection.findOne({...sel,phase:'awaiting',expiresAt:{$gt:new Date(now())}},{readPreference:'primary',maxTimeMS:5000,collation:{locale:'simple'}})
  if(!valid(row,sel,now())||row.phase!=='awaiting')throw fail(403)
  const filter={...sel,phase:'awaiting',intent:row.intent,expiresAt:{$eq:row.expiresAt,$gt:new Date(now())}}
  if(cancel){
   const r=await collection.deleteOne(filter,write)
   if(!r.acknowledged||r.deletedCount!==1)throw fail(403)
   return
  }
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',secret,iv);cipher.setAAD(aad(row))
  const encrypted=Buffer.concat([cipher.update(code,'utf8'),cipher.final()])
  const r=await collection.updateOne(filter,{$set:{phase:'returned',iv:iv.toString('base64url'),tag:cipher.getAuthTag().toString('base64url'),ciphertext:encrypted.toString('base64url')}},write)
  if(!r.acknowledged||r.matchedCount!==1)throw fail(403)
 }
 async function consume({state,browser,intent}){
  const sel=selector(state,browser)
  if(!['login','link'].includes(intent))throw fail(403)
  await ready()
  // Read for exact shape validation, then delete atomically with majority
  // acknowledgement BEFORE decrypting/releasing the code. Lost ack burns it.
  const filter={...sel,intent,phase:'returned',expiresAt:{$gt:new Date(now())}}
  const row=await collection.findOne(filter,{readPreference:'primary',maxTimeMS:5000,collation:{locale:'simple'}})
  if(!valid(row,sel,now())||row.intent!==intent||row.phase!=='returned'||typeof row.iv!=='string'||!/^[A-Za-z0-9_-]{16}$/.test(row.iv)||typeof row.tag!=='string'||!/^[A-Za-z0-9_-]{22}$/.test(row.tag)||typeof row.ciphertext!=='string'||!/^[A-Za-z0-9_-]{1,5462}$/.test(row.ciphertext))throw fail(403)
  const deleted=await collection.deleteOne({...sel,intent,phase:'returned',expiresAt:{$eq:row.expiresAt,$gt:new Date(now())},iv:row.iv,tag:row.tag,ciphertext:row.ciphertext},write)
  if(!deleted.acknowledged||deleted.deletedCount!==1)throw fail(403)
  let code
  try{const d=createDecipheriv('aes-256-gcm',secret,Buffer.from(row.iv,'base64url'));d.setAAD(aad(row));d.setAuthTag(Buffer.from(row.tag,'base64url'));code=Buffer.concat([d.update(Buffer.from(row.ciphertext,'base64url')),d.final()]).toString('utf8')}catch{throw fail()}
  if(!codePattern.test(code)||row.expiresAt.getTime()<=now())throw fail(403)
  return code
 }
 return Object.freeze({begin,receive,consume})
}
module.exports={COLLECTION,TTL_INDEX,TTL_MS,createOidcHandoff}
