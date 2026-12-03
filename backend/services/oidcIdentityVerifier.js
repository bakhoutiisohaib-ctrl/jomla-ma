// Unwired identity-verification foundation for Apple and Microsoft.
// A trusted server-side code exchange and single-use, browser-bound nonce
// consumption are required BEFORE any account integration. No network,
// HTTP route, session issuance, account mutation or email-based linking here.
const jwt=require('jsonwebtoken')
const {createPublicKey,timingSafeEqual}=require('node:crypto')
const APPLE='https://appleid.apple.com'
const MS='https://login.microsoftonline.com/'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![\s\S])/
const nonce=/^[A-Za-z0-9_-]{43}(?![\s\S])/
const kid=/^[A-Za-z0-9_-]{1,128}(?![\s\S])/
const subject=/^[\x21-\x7e]{1,255}(?![\s\S])/
const reject=()=>Object.assign(Error('OIDC_PROOF_INVALID'),{code:'OIDC_PROOF_INVALID',status:401})
const unavailable=()=>Object.assign(Error('OIDC_PROOF_UNAVAILABLE'),{code:'OIDC_PROOF_UNAVAILABLE',status:503})

function createOidcIdentityVerifier({provider,clientId,allowedTenants,microsoftCommon=false,resolveKey,clock=()=>Math.floor(Date.now()/1000)}={}){
 const microsoft=provider==='microsoft'
 if(typeof microsoftCommon!=='boolean'||(microsoftCommon&&(!microsoft||allowedTenants!==undefined)))throw unavailable()
 if(!['apple','microsoft'].includes(provider)||typeof resolveKey!=='function'||typeof clock!=='function'||
   typeof clientId!=='string'||(microsoft?!uuid.test(clientId):! /^[A-Za-z0-9.-]{1,255}(?![\s\S])/.test(clientId)))throw unavailable()
 // Explicit common mode or a fixed tenant allowlist; never accept arbitrary authorities
 // or let untrusted claims choose a discovery URL.
 if(microsoft&&!microsoftCommon&&(!Array.isArray(allowedTenants)||!allowedTenants.length||
   allowedTenants.some(t=>typeof t!=='string'||!uuid.test(t))))throw unavailable()
 const tenants=new Set(microsoft&&!microsoftCommon?allowedTenants:[])
 const issuers=microsoft?[...tenants].map(t=>MS+t+'/v2.0'):[APPLE]
 function currentTime(){
   const now=clock()
   if(!Number.isSafeInteger(now)||now<=0)throw unavailable()
   return now
 }
 // Unverified claims are useful ONLY for early rejection. All checks run
 // again on the signature-verified claims before producing any proof.
 function checkClaims(c,expectedNonce,now){
   if(!c||typeof c!=='object'||Array.isArray(c)||(!microsoftCommon&&!issuers.includes(c.iss))||
     c.aud!==clientId||(c.azp!==undefined&&c.azp!==clientId)||
     !Number.isSafeInteger(c.exp)||!Number.isSafeInteger(c.iat)||c.iat>now+30||c.exp<=now||
     c.exp<=c.iat||now-c.iat>300||c.exp-c.iat>7200||
     (c.nbf!==undefined&&(typeof c.nbf!=='number'||!Number.isFinite(c.nbf)||c.nbf>now))||
     typeof c.sub!=='string'||!subject.test(c.sub)||
     typeof c.nonce!=='string'||!nonce.test(c.nonce)||
     !timingSafeEqual(Buffer.from(c.nonce),Buffer.from(expectedNonce)))throw reject()
   if(microsoft&&(c.ver!=='2.0'||typeof c.tid!=='string'||!uuid.test(c.tid)||(!microsoftCommon&&!tenants.has(c.tid))||c.iss!==MS+c.tid+'/v2.0'))throw reject()
 }
 return async function verify(token,expectedNonce){
   if(typeof token!=='string'||token.length>16384||! /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+(?![\s\S])/.test(token)||
     typeof expectedNonce!=='string'||!nonce.test(expectedNonce))throw reject()
   let decoded
   try{decoded=jwt.decode(token,{complete:true})}catch{throw reject()}
   const h=decoded?.header
   // Microsoft x5t is a thumbprint hint only; no embedded keys or key URLs.
   if(!h||h.alg!=='RS256'||typeof h.kid!=='string'||!kid.test(h.kid)||
     Object.keys(h).some(k=>!['alg','kid','typ',...(microsoft?['x5t']:[])].includes(k))||
     (h.typ!==undefined&&h.typ!=='JWT')||
     (h.x5t!==undefined&&(typeof h.x5t!=='string'||!kid.test(h.x5t))))throw reject()
   checkClaims(decoded.payload,expectedNonce,currentTime())
   let jwk
   try{jwk=await resolveKey(h.kid)}catch{throw unavailable()}
   if(!jwk)throw reject()
   if(jwk.kid!==h.kid||jwk.kty!=='RSA'||(jwk.alg!==undefined&&jwk.alg!=='RS256')||
     (jwk.use!==undefined&&jwk.use!=='sig')||
     (jwk.key_ops!==undefined&&(!Array.isArray(jwk.key_ops)||!jwk.key_ops.includes('verify')))||
     typeof jwk.n!=='string'||jwk.n.length>1024||typeof jwk.e!=='string'||jwk.e.length>16)throw unavailable()
   let key
   try{
     key=createPublicKey({key:{kty:'RSA',n:jwk.n,e:jwk.e},format:'jwk'})
     if(key.asymmetricKeyType!=='rsa'||key.asymmetricKeyDetails.modulusLength<2048)throw unavailable()
   }catch{throw unavailable()}
   const now=currentTime()
   let c
   try{c=jwt.verify(token,key,{algorithms:['RS256'],issuer:microsoftCommon?decoded.payload.iss:issuers,audience:clientId,clockTimestamp:now,clockTolerance:0})}catch{throw reject()}
   checkClaims(c,expectedNonce,now)
   if(microsoft){
     if(jwk.issuer!==c.iss&&jwk.issuer!==MS+'{tenantid}/v2.0')throw reject()
   }
   // Deliberately incompatible with existing Google/phone account binding.
   // Later integration must enforce uniqueness of (provider,issuer,subject).
   return Object.freeze({provider,issuer:c.iss,subject:c.sub})
 }
}
module.exports={createOidcIdentityVerifier}
