'use strict'
// Broker-side assembly only. API IPC requests must NOT contain a client secret.
// The reviewed transport still validates every upstream form field and endpoint.
const {createPrivateKey}=require('node:crypto')
const jwt=require('jsonwebtoken')
const {createOidcBrokerTransport}=require('./oidcBrokerTransport')
const fail=()=>Object.assign(Error('OIDC_CREDENTIAL_BROKER_UNAVAILABLE'),{status:503})
const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k))
function createOidcCredentialBrokerTransport({credential,wallClock=Date.now,...config}={}){
 const {provider,clientId,tenant,microsoftCommon}=config,ms=provider==='microsoft'
 if(typeof wallClock!=='function'||!['apple','microsoft'].includes(provider))throw fail()
 let getSecret
 if(ms){
  if(!exact(credential,['secret'])||typeof credential.secret!=='string'||!/^[\x21-\x7e]{1,4096}(?![\s\S])/.test(credential.secret))throw fail()
  const secret=credential.secret
  getSecret=()=>secret
 }else{
  if(!exact(credential,['teamId','keyId','privateKey'])||typeof credential.teamId!=='string'||typeof credential.keyId!=='string'||!/^[A-Z0-9]{10}$/.test(credential.teamId)||!/^[A-Z0-9]{10}$/.test(credential.keyId))throw fail()
  const {teamId,keyId}=credential
  let key
  try{key=createPrivateKey(credential.privateKey);if(key.asymmetricKeyType!=='ec'||key.asymmetricKeyDetails.namedCurve!=='prime256v1')throw fail()}catch{throw fail()}
  getSecret=()=>{
   const wall=wallClock(),iat=Math.floor(wall/1000)
   if(!Number.isSafeInteger(wall)||wall<=0||wall>8640000000000000-300000)throw fail()
   return jwt.sign({iss:teamId,sub:clientId,aud:'https://appleid.apple.com',iat,exp:iat+300},key,{algorithm:'ES256',keyid:keyId})
  }
 }
 const transport=createOidcBrokerTransport(config)
 const tokenUrl=ms?'https://login.microsoftonline.com/'+tenant+'/oauth2/v2.0/token':'https://appleid.apple.com/auth/token'
 async function exchange(input){
  try{
   if(!exact(input,['url','body','timeoutMs','maxBytes'])||input.url!==tokenUrl||input.timeoutMs!==5000||input.maxBytes!==65536||typeof input.body!=='string'||input.body.length>24000)throw fail()
   const p=new URLSearchParams(input.body),fields=['client_id','grant_type','code','redirect_uri',...(ms?['code_verifier']:[])]
   if([...p].length!==fields.length||fields.some(f=>p.getAll(f).length!==1)||p.get('client_id')!==clientId||p.get('redirect_uri')!==config.redirectUri||p.get('grant_type')!=='authorization_code'||!/^[\x21-\x7e]{1,4096}(?![\s\S])/.test(p.get('code')||'')||(ms&&!/^[A-Za-z0-9_-]{43}(?![\s\S])/.test(p.get('code_verifier')||'')))throw fail()
   p.set('client_secret',getSecret())
   return await transport.exchange({...input,body:p.toString()})
  }catch{throw fail()}
 }
 return Object.freeze({exchange,resolveKey:transport.resolveKey})
}
module.exports={createOidcCredentialBrokerTransport}
