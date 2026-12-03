// Read-only database readiness inspection. Never creates, drops or repairs anything.
const {INDEXES,indexMatches}=require('./externalIdentity')
const {COLLECTION,TTL_INDEX}=require('./googleChallenges')
const MAX_ROWS=10000
const ACTION='ACCOUNT_EXTERNAL_IDENTITY_LINKED'
const UNKNOWN='GOOGLE_LINK_OUTCOME_UNKNOWN'
const fields={authGoogleSubject:/^[\x21-\x7e]{1,255}(?![\s\S])/,authPhoneE164:/^\+212[67][0-9]{8}(?![\s\S])/,authGoogleLinkAuditId:/^[a-f0-9]{24}(?![\s\S])/}
const names={accounts:'suppliers',audits:'auditlogs',challenges:COLLECTION}
const ttl={name:TTL_INDEX,key:{expiresAt:1},expireAfterSeconds:0}
const ttlMatches=i=>i.name===TTL_INDEX&&i.expireAfterSeconds===0&&Object.keys(i.key||{}).length===1&&i.key.expiresAt===1&&!i.partialFilterExpression&&!i.sparse&&!i.unique
const sameKey=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const read={maxTimeMS:5000,readPreference:'primary'}
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k)
async function inspectGoogleReadiness(db){
 const blockers=new Set(),missing=[],counts={identityRows:0,unresolvedAudits:0,challengeRows:0}
 try{
   const meta=await db.listCollections({name:{$in:Object.values(names)}},{nameOnly:false,maxTimeMS:5000}).toArray()
   const byName=new Map(meta.map(x=>[x.name,x]))
   for(const name of Object.values(names)){
     const item=byName.get(name)
     if(!item){if(name!==COLLECTION)blockers.add('BASE_COLLECTION_MISSING');continue}
     if(item.type!=='collection'||item.options?.timeseries||item.options?.capped||(item.options?.collation&&item.options.collation.locale!=='simple'))blockers.add('COLLECTION_OPTIONS_REVIEW')
   }
   if(blockers.size)return {status:'BLOCKED',blockers:[...blockers],missing,counts}
   const accounts=db.collection(names.accounts),audits=db.collection(names.audits)
   async function examine(collection,spec,match,exists=true){
     const indexes=exists?await collection.indexes(read):[]
     const named=indexes.find(i=>i.name===spec.name)
     if(named){if(!match(named,spec))blockers.add('INDEX_DEFINITION_MISMATCH');return}
     if(indexes.some(i=>sameKey(i.key,spec.key))){blockers.add('INDEX_KEY_CONFLICT');return}
     missing.push(spec.name)
   }
   for(const spec of INDEXES)await examine(accounts,spec,indexMatches)
   const challenges=db.collection(COLLECTION)
   await examine(challenges,ttl,ttlMatches,byName.has(COLLECTION))
   const rows=accounts.find({$or:Object.keys(fields).map(f=>({[f]:{$exists:true}}))},{...read,projection:{_id:1,authGoogleSubject:1,authPhoneE164:1,authGoogleLinkAuditId:1}}).limit(MAX_ROWS+1).batchSize(64)
   const seen={authGoogleSubject:new Set(),authPhoneE164:new Set()},receipts=new Map()
   for await(const row of rows){
     if(++counts.identityRows>MAX_ROWS){blockers.add('SCAN_LIMIT_EXCEEDED');break}
     for(const [field,pattern] of Object.entries(fields)){
       if(!own(row,field))continue
       const value=row[field]
       if(typeof value!=='string'||!pattern.test(value)){blockers.add('MALFORMED_IDENTITY');continue}
       if(seen[field]){if(seen[field].has(value))blockers.add('DUPLICATE_IDENTITY');seen[field].add(value)}
     }
     if(own(row,'authGoogleLinkAuditId')&&!own(row,'authGoogleSubject'))blockers.add('ORPHAN_RECEIPT')
     if(typeof row.authGoogleSubject==='string'&&fields.authGoogleSubject.test(row.authGoogleSubject)){
       const receipt=row.authGoogleLinkAuditId
       if(typeof receipt!=='string'||!fields.authGoogleLinkAuditId.test(receipt))blockers.add('GOOGLE_RECEIPT_REVIEW')
       else if(receipts.has(receipt))blockers.add('GOOGLE_RECEIPT_REVIEW')
       else receipts.set(receipt,String(row._id))
     }
   }
   // Verify receipt provenance in bounded batches; never expose subject, ID or audit data.
   const {ObjectId}=require('mongodb')
   const keys=[...receipts.keys()]
   for(let offset=0;offset<keys.length;offset+=500){
     const batch=keys.slice(offset,offset+500)
     const records=await audits.find({_id:{$in:batch.map(id=>new ObjectId(id))}},{...read,projection:{action:1,targetType:1,targetId:1,phase:1,'details.provider':1,'performedBy.id':1}}).toArray()
     const proven=new Set()
     for(const event of records){
       const id=String(event._id),target=receipts.get(id)
       if(event.action===ACTION&&event.targetType==='Supplier'&&event.phase==='completed'&&event.details?.provider==='google'&&event.targetId?._bsontype==='ObjectId'&&event.performedBy?.id?._bsontype==='ObjectId'&&String(event.targetId)===target&&String(event.performedBy.id)===target)proven.add(id)
     }
     if(batch.some(id=>!proven.has(id)))blockers.add('GOOGLE_RECEIPT_REVIEW')
   }
   counts.unresolvedAudits=await audits.countDocuments({action:ACTION,targetType:'Supplier',$or:[{phase:'pending'},{phase:'failed',failure:{$in:[UNKNOWN,'PHONE_LINK_OUTCOME_UNKNOWN','OIDC_LINK_OUTCOME_UNKNOWN']}}]},{...read,limit:MAX_ROWS+1})
   if(counts.unresolvedAudits)blockers.add('UNRESOLVED_LINK_AUDIT')
   if(byName.has(COLLECTION)){
     counts.challengeRows=await challenges.countDocuments({}, {...read,limit:MAX_ROWS+1})
     if(counts.challengeRows)blockers.add('CHALLENGE_COLLECTION_NOT_EMPTY')
   }
   return {status:blockers.size?'BLOCKED':missing.length?'INDEX_SETUP_REQUIRED':'DATABASE_CHECK_PASS',blockers:[...blockers],missing,counts}
 }catch{return {status:'BLOCKED',blockers:['INSPECTION_UNAVAILABLE'],missing:[],counts:{identityRows:0,unresolvedAudits:0,challengeRows:0}}}
}
module.exports={inspectGoogleReadiness,MAX_ROWS}
