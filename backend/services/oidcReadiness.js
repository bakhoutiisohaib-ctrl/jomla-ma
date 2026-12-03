// Read-only preactivation snapshot. Requires external quiescence; not a
// production startup permit. Does not create/repair indexes or mutate accounts.
const {ObjectId}=require('mongodb')
const {INDEXES,ACTION,UNKNOWN}=require('./oidcAccountFlow')
const {indexMatches}=require('./externalIdentity')
const {COLLECTION:CHALLENGES,TTL_INDEX:CT}=require('./oidcAuthorizationFlow')
const {COLLECTION:HANDOFFS,TTL_INDEX:HT}=require('./oidcHandoff')
const {COLLECTION:ABUSE,TTL_INDEX:AT}=require('./oidcAbuseGuard')
const MAX_ROWS=10000,hash=/^[a-f0-9]{64}(?![\s\S])/,id=/^[a-f0-9]{24}(?![\s\S])/
const fields={apple:['authAppleIdentityHash','authAppleLinkAuditId'],microsoft:['authMicrosoftIdentityHash','authMicrosoftLinkAuditId']}
const read={maxTimeMS:5000,readPreference:'primary',collation:{locale:'simple'}}
const ttl=(i,s)=>i.name===s.name&&i.expireAfterSeconds===0&&JSON.stringify(i.key)===JSON.stringify(s.key)&&!i.unique&&!i.sparse&&!i.hidden&&!i.partialFilterExpression&&(!i.collation||i.collation.locale==='simple')
async function inspectOidcReadiness(db){
 const blockers=new Set(),missing=[],counts={identityRows:0,unresolvedAudits:0,challengeRows:0,handoffRows:0}
 const result=()=>({status:blockers.size?'BLOCKED':missing.length?'SETUP_REQUIRED':'DATABASE_CHECK_PASS',blockers:[...blockers],missing,counts})
 try{
  const names=['suppliers','auditlogs',CHALLENGES,HANDOFFS,ABUSE],meta=await db.listCollections({name:{$in:names}},{nameOnly:false,maxTimeMS:5000}).toArray(),exists=new Map(meta.map(x=>[x.name,x]))
  for(const name of names){
   const m=exists.get(name)
   if(!m){if(['suppliers','auditlogs'].includes(name))blockers.add('BASE_COLLECTION_MISSING');else missing.push(name);continue}
   if(m.type!=='collection'||m.options?.timeseries||m.options?.capped||(m.options?.collation&&m.options.collation.locale!=='simple')||([CHALLENGES,HANDOFFS,ABUSE].includes(name)&&m.options?.validator&&Object.keys(m.options.validator).length))blockers.add('COLLECTION_OPTIONS_REVIEW')
  }
  if(blockers.size)return result()
  const specs=[...INDEXES.map(s=>['suppliers',s,(i,s)=>!i.hidden&&indexMatches(i,s)]),[CHALLENGES,{name:CT,key:{expiresAt:1}},ttl],[HANDOFFS,{name:HT,key:{expiresAt:1}},ttl],[ABUSE,{name:AT,key:{expiresAt:1}},ttl]]
  for(const name of names){
   const ix=exists.has(name)?await db.collection(name).indexes({maxTimeMS:5000,readPreference:'primary'}):[]
   if(exists.has(name)&&!ix.some(i=>i.name==='_id_'&&JSON.stringify(i.key)==='{"_id":1}'))blockers.add('ID_INDEX_REVIEW')
   if(ix.some(i=>Object.hasOwn(i,'expireAfterSeconds')&&!specs.some(([n,s,m])=>name===n&&i.name===s.name&&m(i,s))))blockers.add('UNEXPECTED_TTL_INDEX')
   for(const [n,s,match] of specs.filter(x=>x[0]===name)){
    const named=ix.find(i=>i.name===s.name)
    if(named){if(!match(named,s))blockers.add('INDEX_DEFINITION_MISMATCH')}
    else if(ix.some(i=>JSON.stringify(i.key)===JSON.stringify(s.key)))blockers.add('INDEX_KEY_CONFLICT')
    else missing.push(s.name)
   }
  }
  const accounts=db.collection('suppliers'),audits=db.collection('auditlogs'),all=Object.values(fields).flat(),seen={apple:new Set(),microsoft:new Set()},receipts=new Map()
  const rows=accounts.find({$or:all.map(f=>({[f]:{$exists:true}}))},{...read,projection:Object.fromEntries(['_id','role',...all].map(f=>[f,1]))}).limit(MAX_ROWS+1).batchSize(64)
  for await(const row of rows){
   if(++counts.identityRows>MAX_ROWS){blockers.add('SCAN_LIMIT_EXCEEDED');break}
   for(const [p,[field,receipt]] of Object.entries(fields)){
    if(!Object.hasOwn(row,field)){if(Object.hasOwn(row,receipt))blockers.add('ORPHAN_RECEIPT');continue}
    if(typeof row[field]!=='string'||!hash.test(row[field])){blockers.add('MALFORMED_IDENTITY');continue}
    if(seen[p].has(row[field]))blockers.add('DUPLICATE_IDENTITY')
    seen[p].add(row[field])
    const r=row[receipt]
    if(typeof r!=='string'||!id.test(r)||row._id?._bsontype!=='ObjectId'||!['buyer','supplier'].includes(row.role)||receipts.has(r))blockers.add('OIDC_RECEIPT_REVIEW')
    else receipts.set(r,{target:String(row._id),provider:p,role:row.role})
   }
  }
  const keys=[...receipts.keys()]
  for(let offset=0;offset<keys.length;offset+=500){
   const batch=keys.slice(offset,offset+500),proven=new Set()
   const events=await audits.find({_id:{$in:batch.map(x=>new ObjectId(x))}},{...read,projection:{action:1,targetType:1,targetId:1,phase:1,'details.provider':1,performedBy:1}}).toArray()
   for(const e of events){const r=receipts.get(String(e._id))
    if(e.action===ACTION&&e.targetType==='Supplier'&&e.phase==='completed'&&e.details?.provider===r.provider&&e.targetId?._bsontype==='ObjectId'&&e.performedBy?.id?._bsontype==='ObjectId'&&String(e.targetId)===r.target&&String(e.performedBy.id)===r.target&&e.performedBy.role===r.role)proven.add(String(e._id))
   }
   if(batch.some(x=>!proven.has(x)))blockers.add('OIDC_RECEIPT_REVIEW')
  }
  counts.unresolvedAudits=await audits.countDocuments({action:ACTION,targetType:'Supplier',$or:[{phase:'pending'},{phase:'failed',failure:{$in:[UNKNOWN,'GOOGLE_LINK_OUTCOME_UNKNOWN','PHONE_LINK_OUTCOME_UNKNOWN']}}]},{...read,limit:MAX_ROWS+1})
  if(counts.unresolvedAudits)blockers.add('UNRESOLVED_LINK_AUDIT')
  for(const [name,counter] of [[CHALLENGES,'challengeRows'],[HANDOFFS,'handoffRows']])if(exists.has(name)){counts[counter]=await db.collection(name).countDocuments({}, {...read,limit:MAX_ROWS+1});if(counts[counter])blockers.add('ACTIVE_CALLBACK_STATE')}
  return result()
 }catch{return {status:'BLOCKED',blockers:['INSPECTION_UNAVAILABLE'],missing:[],counts:{identityRows:0,unresolvedAudits:0,challengeRows:0,handoffRows:0}}}
}
module.exports={inspectOidcReadiness}
