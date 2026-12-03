'use strict'
// Read-only preactivation inspection during externally confirmed quiescence.
// Never creates, repairs, resets or enables anything.
const {ObjectId}=require('mongodb')
const {INDEXES,indexMatches}=require('./externalIdentity')
const {inspectGoogleReadiness}=require('./googleReadiness')
const {COLLECTION:CHALLENGES,TTL_INDEX:CHALLENGE_TTL}=require('./phoneChallenges')
const {COLLECTION:ABUSE,TTL_INDEX:ABUSE_TTL}=require('./phoneAbuseGuard')
const {COLLECTION:BUDGET,BUDGET_ID}=require('./smsBudget')
const MAX_ROWS=10000
const ACTION='ACCOUNT_EXTERNAL_IDENTITY_LINKED'
const read={maxTimeMS:5000,readPreference:'primary',collation:{locale:'simple'}}
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k)
const phone=/^\+212[67][0-9]{8}(?![\s\S])/
const receipt=/^[a-f0-9]{24}(?![\s\S])/
const ttl=(i,s)=>i.name===s.name&&i.expireAfterSeconds===0&&JSON.stringify(i.key)===JSON.stringify(s.key)&&!i.unique&&!i.sparse&&!i.hidden&&!i.partialFilterExpression&&(!i.collation||i.collation.locale==='simple')
const specs=[
 ...INDEXES.map(spec=>({name:'suppliers',spec,match:(i,s)=>!i.hidden&&indexMatches(i,s)})),
 {name:CHALLENGES,spec:{name:CHALLENGE_TTL,key:{retentionUntil:1},expireAfterSeconds:0},match:ttl},
 {name:ABUSE,spec:{name:ABUSE_TTL,key:{expiresAt:1},expireAfterSeconds:0},match:ttl}
]
async function inspectPhoneReadiness(db,{maxMessages}={}){
 const blockers=new Set(),missing=[],counts={identityRows:0,unresolvedAudits:0,challengeRows:0,abuseRows:0,budgetRows:0}
 const result=()=>({status:blockers.size?'BLOCKED':missing.length?'SETUP_REQUIRED':'DATABASE_CHECK_PASS',blockers:[...blockers],missing,counts})
 if(!Number.isInteger(maxMessages)||maxMessages<1||maxMessages>1000){blockers.add('CAP_CONFIG_INVALID');return result()}
 try{
   const names=['suppliers','auditlogs',CHALLENGES,ABUSE,BUDGET]
   const meta=await db.listCollections({name:{$in:names}},{nameOnly:false,maxTimeMS:5000}).toArray()
   const exists=new Map(meta.map(x=>[x.name,x]))
   for(const name of names){
     const item=exists.get(name)
     if(!item){if(['suppliers','auditlogs'].includes(name))blockers.add('BASE_COLLECTION_MISSING');else missing.push(name);continue}
     if(item.type!=='collection'||item.options?.timeseries||item.options?.capped||(item.options?.collation&&item.options.collation.locale!=='simple'))blockers.add('COLLECTION_OPTIONS_REVIEW')
     if([CHALLENGES,ABUSE,BUDGET].includes(name)&&item.options?.validator&&Object.keys(item.options.validator).length)blockers.add('COLLECTION_OPTIONS_REVIEW')
   }
   if(blockers.size)return result()
   const indexes=new Map()
   for(const name of names){
     const ix=exists.has(name)?await db.collection(name).indexes({maxTimeMS:5000,readPreference:'primary'}):[]
     indexes.set(name,ix)
     if([CHALLENGES,ABUSE,BUDGET].includes(name)&&exists.has(name)&&!ix.some(i=>i.name==='_id_'&&JSON.stringify(i.key)==='{"_id":1}'))blockers.add('ID_INDEX_REVIEW')
     if(ix.some(i=>own(i,'expireAfterSeconds')&&!specs.some(s=>s.name===name&&s.spec.name===i.name&&s.match(i,s.spec))))blockers.add('UNEXPECTED_TTL_INDEX')
   }
   for(const {name,spec,match} of specs){
     const ix=indexes.get(name),named=ix.find(i=>i.name===spec.name)
     if(named){if(!match(named,spec))blockers.add('INDEX_DEFINITION_MISMATCH')}
     else if(ix.some(i=>JSON.stringify(i.key)===JSON.stringify(spec.key)))blockers.add('INDEX_KEY_CONFLICT')
     else missing.push(spec.name)
   }
   // Shared identity indexes also need Google-side duplicate and receipt inspection.
   const google=await inspectGoogleReadiness(db)
   for(const code of google.blockers)blockers.add(code)
   const accounts=db.collection('suppliers'),audits=db.collection('auditlogs'),seen=new Set(),receipts=new Map()
   const rows=accounts.find({$or:[{authPhoneE164:{$exists:true}},{authPhoneLinkAuditId:{$exists:true}}]},{...read,projection:{_id:1,authPhoneE164:1,authPhoneLinkAuditId:1}}).limit(MAX_ROWS+1).batchSize(64)
   for await(const row of rows){
     if(++counts.identityRows>MAX_ROWS){blockers.add('SCAN_LIMIT_EXCEEDED');break}
     if(!own(row,'authPhoneE164')){blockers.add('ORPHAN_RECEIPT');continue}
     if(typeof row.authPhoneE164!=='string'||!phone.test(row.authPhoneE164)){blockers.add('MALFORMED_IDENTITY');continue}
     if(seen.has(row.authPhoneE164))blockers.add('DUPLICATE_IDENTITY')
     seen.add(row.authPhoneE164)
     const r=row.authPhoneLinkAuditId
     if(typeof r!=='string'||!receipt.test(r)||row._id?._bsontype!=='ObjectId'||receipts.has(r))blockers.add('PHONE_RECEIPT_REVIEW')
     else receipts.set(r,String(row._id))
   }
   const keys=[...receipts.keys()]
   for(let offset=0;offset<keys.length;offset+=500){
     const batch=keys.slice(offset,offset+500),proven=new Set()
     const records=await audits.find({_id:{$in:batch.map(x=>new ObjectId(x))}},{...read,projection:{action:1,targetType:1,targetId:1,phase:1,'details.provider':1,'performedBy.id':1}}).toArray()
     for(const e of records){
       const id=String(e._id),target=receipts.get(id)
       if(e.action===ACTION&&e.targetType==='Supplier'&&e.phase==='completed'&&e.details?.provider==='phone'&&e.targetId?._bsontype==='ObjectId'&&e.performedBy?.id?._bsontype==='ObjectId'&&String(e.targetId)===target&&String(e.performedBy.id)===target)proven.add(id)
     }
     if(batch.some(x=>!proven.has(x)))blockers.add('PHONE_RECEIPT_REVIEW')
   }
   counts.unresolvedAudits=await audits.countDocuments({action:ACTION,targetType:'Supplier',$or:[{phase:'pending'},{phase:'failed',failure:{$in:['PHONE_LINK_OUTCOME_UNKNOWN','GOOGLE_LINK_OUTCOME_UNKNOWN','OIDC_LINK_OUTCOME_UNKNOWN']}}]},{...read,limit:MAX_ROWS+1})
   if(counts.unresolvedAudits)blockers.add('UNRESOLVED_LINK_AUDIT')
   for(const [name,counter,code] of [[CHALLENGES,'challengeRows','CHALLENGE_COLLECTION_NOT_EMPTY'],[ABUSE,'abuseRows','ABUSE_COLLECTION_NOT_EMPTY']]){
     if(exists.has(name)){counts[counter]=await db.collection(name).countDocuments({},{...read,limit:MAX_ROWS+1});if(counts[counter])blockers.add(code)}
   }
   if(exists.has(BUDGET)){
     const c=db.collection(BUDGET),docs=await c.find({},read).limit(2).toArray()
     counts.budgetRows=docs.length
     if(!docs.length)missing.push('DISABLED_BUDGET_RECORD')
     else{
       const row=docs[0]
       if(docs.length!==1||Object.keys(row).sort().join(',')!=='_id,enabled,maxMessages,used,version'||row._id!==BUDGET_ID||row.version!==1||row.enabled!==false||row.maxMessages!==maxMessages||!Number.isInteger(row.used)||row.used<0||row.used>maxMessages)blockers.add('BUDGET_RECORD_REVIEW')
       else{
         const exact=await c.findOne({_id:BUDGET_ID,$expr:{$and:['version','maxMessages','used'].map(f=>({$eq:[{$type:'$'+f},'int']}))}},read)
         if(!exact)blockers.add('BUDGET_RECORD_REVIEW')
         if(row.used===maxMessages)blockers.add('BUDGET_EXHAUSTED')
       }
     }
   }else missing.push('DISABLED_BUDGET_RECORD')
   return result()
 }catch{return {status:'BLOCKED',blockers:['INSPECTION_UNAVAILABLE'],missing:[],counts:{identityRows:0,unresolvedAudits:0,challengeRows:0,abuseRows:0,budgetRows:0}}}
}
module.exports={inspectPhoneReadiness,MAX_ROWS}
