// Unmounted authorization-code flow. Requires an isolated trusted transport,
// trusted server browser/session context and a private, explicitly indexed store.
// Never pass callback query/body identity fields through as trusted context.
const {randomBytes,createHash,createPrivateKey}=require('node:crypto')
const jwt=require('jsonwebtoken')
const {createOidcIdentityVerifier}=require('./oidcIdentityVerifier')
const COLLECTION='oidc_auth_challenges_v1',TTL_INDEX='oidc_challenge_expiry_v1',TTL_MS=300000
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![\s\S])/
const random=()=>randomBytes(32).toString('base64url')
const valid=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}(?![\s\S])/.test(s)
const digest=s=>createHash('sha256').update(s).digest('hex')
const invalid=()=>Object.assign(Error('OIDC_CHALLENGE_INVALID'),{status:401,code:'OIDC_CHALLENGE_INVALID'})
const unavailable=()=>Object.assign(Error('OIDC_FLOW_UNAVAILABLE'),{status:503,code:'OIDC_FLOW_UNAVAILABLE'})
const own=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(o,k))
const write={writeConcern:{w:'majority',j:true},maxTimeMS:5000}
function scope(c){
 if(!c||!valid(c.browserSecret))throw invalid()
 if(c.intent==='login'&&own(c,['intent','browserSecret']))return {intent:'login',browserHash:digest(c.browserSecret)}
 if(c.intent==='link'&&own(c,['intent','browserSecret','accountId','tokenVersion'])&&typeof c.accountId==='string'&&/^[a-f0-9]{24}(?![\s\S])/.test(c.accountId)&&Number.isSafeInteger(c.tokenVersion)&&c.tokenVersion>=0)return {intent:'link',browserHash:digest(c.browserSecret),accountId:c.accountId,tokenVersion:c.tokenVersion}
 throw invalid()
}
function createOidcAuthorizationFlow({provider,clientId,tenant,microsoftCommon=false,redirectUri,appleTeamId,appleKeyId,applePrivateKey,microsoftSecret,brokerCredentials=false,collection,resolveKey,exchange,clock=Date.now}={}){
 const ms=provider==='microsoft'
 if(typeof brokerCredentials!=='boolean'||(brokerCredentials&&[microsoftSecret,appleTeamId,appleKeyId,applePrivateKey].some(x=>x!==undefined)))throw unavailable()
 if(typeof microsoftCommon!=='boolean'||(microsoftCommon&&(!ms||tenant!=='common')))throw unavailable()
 if(!['apple','microsoft'].includes(provider)||!collection||typeof exchange!=='function'||typeof clock!=='function')throw unavailable()
 let redirect
 try{redirect=new URL(redirectUri)}catch{throw unavailable()}
 if(redirect.protocol!=='https:'||redirect.username||redirect.password||redirect.search||redirect.hash||redirect.href!==redirectUri||
   !redirect.hostname.includes('.')||redirect.hostname==='localhost'||/^[0-9.]+$/.test(redirect.hostname))throw unavailable()
 if(ms&&((!microsoftCommon&&(typeof tenant!=='string'||!uuid.test(tenant)))||(!brokerCredentials&&(typeof microsoftSecret!=='string'||!microsoftSecret||microsoftSecret.length>4096))))throw unavailable()
 let appleKey
 if(!ms&&!brokerCredentials){
   if(!/^[A-Z0-9]{10}$/.test(appleTeamId||'')||! /^[A-Z0-9]{10}$/.test(appleKeyId||''))throw unavailable()
   try{appleKey=createPrivateKey(applePrivateKey);if(appleKey.asymmetricKeyType!=='ec'||appleKey.asymmetricKeyDetails.namedCurve!=='prime256v1')throw unavailable()}catch{throw unavailable()}
 }
 const issuer=ms?'https://login.microsoftonline.com/'+tenant+'/oauth2/v2.0':'https://appleid.apple.com/auth'
 const verify=createOidcIdentityVerifier({provider,clientId,allowedTenants:ms&&!microsoftCommon?[tenant]:undefined,microsoftCommon,resolveKey,clock:()=>Math.floor(clock()/1000)})
 function now(){const t=clock();if(!Number.isSafeInteger(t)||t<=0||t>8640000000000000-TTL_MS)throw unavailable();return new Date(t)}
 async function ready(){
   let indexes;try{indexes=await collection.indexes({maxTimeMS:5000})}catch{throw unavailable()}
   if(!indexes.some(i=>i.name===TTL_INDEX&&i.expireAfterSeconds===0&&i.key?.expiresAt===1&&Object.keys(i.key).length===1&&!i.partialFilterExpression&&!i.sparse))throw unavailable()
 }
 async function begin(context){
   const bound=scope(context);await ready()
   const state=random(),nonce=random(),pkce=ms?random():null,issuedAt=now(),expiresAt=new Date(issuedAt.getTime()+TTL_MS)
   try{const r=await collection.insertOne({_id:digest(state),provider,clientId,redirectUri,...(ms?{authority:tenant}:{}),...bound,nonce,pkce,issuedAt,expiresAt},write);if(!r.acknowledged)throw unavailable()}catch{throw unavailable()}
   const url=new URL(issuer+'/authorize')
   // No profile/email scope or refresh token requested. Identity-only pilot.
   const params={client_id:clientId,redirect_uri:redirectUri,response_type:'code',response_mode:ms?'query':'form_post',state,nonce,...(ms?{scope:'openid',code_challenge_method:'S256',code_challenge:createHash('sha256').update(pkce).digest('base64url')}:{})}
   for(const [k,v] of Object.entries(params))url.searchParams.set(k,v)
   return Object.freeze({authorizationUrl:url.href,expiresAt:expiresAt.toISOString()})
 }
 async function complete(input){
   if(!own(input,['state','code','context'])||!valid(input.state)||typeof input.code!=='string'||! /^[\x21-\x7e]{1,4096}(?![\s\S])/.test(input.code))throw invalid()
   const bound=scope(input.context);await ready()
   const selector={_id:digest(input.state),provider,clientId,redirectUri,...(ms?{authority:tenant}:{}),...bound}
   let row
   try{row=await collection.findOne({...selector,expiresAt:{$gt:now()}},{readPreference:'primary',maxTimeMS:5000,collation:{locale:'simple'}})}catch{throw unavailable()}
   if(!row||!valid(row.nonce)||(ms?!valid(row.pkce):row.pkce!==null)||
     !(row.issuedAt instanceof Date)||!(row.expiresAt instanceof Date)||row.expiresAt-row.issuedAt!==TTL_MS||
     row.issuedAt>now()||Object.entries(selector).some(([k,v])=>row[k]!==v))throw invalid()
   // Consume before contacting provider. Even ambiguous exchange or deletion
   // results cannot retry the same authorization code through this challenge.
   let deleted
   try{deleted=await collection.deleteOne({...selector,nonce:row.nonce,pkce:row.pkce,issuedAt:row.issuedAt,expiresAt:{$eq:row.expiresAt,$gt:now()}},{...write,collation:{locale:'simple'}})}catch{throw unavailable()}
   if(!deleted.acknowledged)throw unavailable()
   if(deleted.deletedCount!==1)throw invalid()
   const iat=Math.floor(now().getTime()/1000)
   const secret=brokerCredentials?undefined:ms?microsoftSecret:jwt.sign({iss:appleTeamId,sub:clientId,aud:'https://appleid.apple.com',iat,exp:iat+300},appleKey,{algorithm:'ES256',keyid:appleKeyId})
   const body=new URLSearchParams({client_id:clientId,...(brokerCredentials?{}:{client_secret:secret}),grant_type:'authorization_code',code:input.code,redirect_uri:redirectUri,...(ms?{code_verifier:row.pkce}:{})}).toString()
   let response
   // Transport MUST be the reviewed isolated broker; no default network path.
   // Contract: exact fixed URL, POST form, no retry/redirect, bounded deadline.
   try{response=await exchange({url:issuer+'/token',body,timeoutMs:5000,maxBytes:65536})}catch{throw unavailable()}
   if(!own(response,['status','idToken'])||response.status!==200||typeof response.idToken!=='string'||response.idToken.length>16384)throw unavailable()
   if(row.expiresAt<=now()||row.issuedAt>now())throw invalid()
   const proof=await verify(response.idToken,row.nonce)
   if(row.expiresAt<=now()||row.issuedAt>now())throw invalid()
   return proof
 }
 return Object.freeze({begin,complete})
}
module.exports={COLLECTION,TTL_INDEX,TTL_MS,createOidcAuthorizationFlow}
