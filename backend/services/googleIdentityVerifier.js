// Internal Google ID-token verifier. Never accepts keys, audience or nonce from HTTP input.
// Public key transport and persistent nonce consumption are separate integration gates.
const jwt = require('jsonwebtoken')
const {createPublicKey,timingSafeEqual} = require('node:crypto')
const ISSUERS=['accounts.google.com','https://accounts.google.com']
const invalid=()=>Object.assign(new Error('GOOGLE_PROOF_INVALID'),{code:'GOOGLE_PROOF_INVALID',status:401})
const unavailable=()=>Object.assign(new Error('GOOGLE_PROOF_UNAVAILABLE'),{code:'GOOGLE_PROOF_UNAVAILABLE',status:503})
const noncePattern=/^[A-Za-z0-9_-]{43}(?![\s\S])/
const kidPattern=/^[A-Za-z0-9_-]{1,128}(?![\s\S])/
const subjectPattern=/^[\x21-\x7e]{1,255}(?![\s\S])/
function createGoogleVerifier({clientId,resolveKey,clock=()=>Math.floor(Date.now()/1000)}={}){
  if(typeof clientId!=='string'||! /^[A-Za-z0-9_-]{1,200}\.apps\.googleusercontent\.com(?![\s\S])/.test(clientId)||typeof resolveKey!=='function'||typeof clock!=='function')throw unavailable()
  return async function verify(token,expectedNonce){
    if(typeof token!=='string'||token.length>16384||! /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+(?![\s\S])/.test(token)||
       typeof expectedNonce!=='string'||!noncePattern.test(expectedNonce))throw invalid()
    let decoded
    try{decoded=jwt.decode(token,{complete:true})}catch{throw invalid()}
    const h=decoded?.header
    if(!h||h.alg!=='RS256'||typeof h.kid!=='string'||!kidPattern.test(h.kid)||
       Object.keys(h).some(k=>!['alg','kid','typ'].includes(k))||(h.typ!==undefined&&h.typ!=='JWT'))throw invalid()
    let jwk,key
    try{jwk=await resolveKey(h.kid)}catch{throw unavailable()}
    if(!jwk)throw invalid()
    if(jwk.kid!==h.kid||jwk.kty!=='RSA'||(jwk.alg!==undefined&&jwk.alg!=='RS256')||
       (jwk.use!==undefined&&jwk.use!=='sig')||(jwk.key_ops!==undefined&&(!Array.isArray(jwk.key_ops)||!jwk.key_ops.includes('verify')))||
       typeof jwk.n!=='string'||jwk.n.length>1024||typeof jwk.e!=='string'||jwk.e.length>16)throw unavailable()
    try{
      key=createPublicKey({key:{kty:'RSA',n:jwk.n,e:jwk.e},format:'jwk'})
      if(key.asymmetricKeyType!=='rsa'||key.asymmetricKeyDetails.modulusLength<2048)throw unavailable()
    }catch{throw unavailable()}
    const now=clock()
    if(!Number.isSafeInteger(now)||now<=0)throw unavailable()
    let c
    try{c=jwt.verify(token,key,{algorithms:['RS256'],issuer:ISSUERS,audience:clientId,clockTimestamp:now,clockTolerance:0})}catch{throw invalid()}
    if(!c||typeof c!=='object'||c.aud!==clientId||(c.azp!==undefined&&c.azp!==clientId)||
       !Number.isSafeInteger(c.exp)||!Number.isSafeInteger(c.iat)||c.iat>now+30||c.exp<=now||
       c.exp<=c.iat||now-c.iat>300||c.exp-c.iat>7200||
       typeof c.sub!=='string'||!subjectPattern.test(c.sub)||
       typeof c.nonce!=='string'||!noncePattern.test(c.nonce)||
       !timingSafeEqual(Buffer.from(c.nonce),Buffer.from(expectedNonce)))throw invalid()
    // Only the stable subject is returned. Email/name/roles cannot create or link accounts.
    return Object.freeze({provider:'google',subject:c.sub})
  }
}
module.exports={createGoogleVerifier}
