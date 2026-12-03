import {getSessionToken,OIDC_ATTEMPT_KEY} from '../../api/session';
import {safeReturnTo} from '../../navigation';
const KEY='jomla:oidc-pending-v1';
const providerOk=p=>p==='apple'||p==='microsoft';
const id=/^[a-f0-9]{24}(?![\s\S])/;
const digest=/^[a-f0-9]{64}(?![\s\S])/;
export function validateOidcAuthorization(value,provider,origin,now=Date.now()){
 if(!providerOk(provider)||typeof value?.authorizationUrl!=='string'||value.authorizationUrl.length>8192)throw Error('OIDC_INVALID');
 const u=new URL(value.authorizationUrl),expiry=Date.parse(value.expiresAt);
 const path=provider==='apple'?u.pathname==='/auth/authorize':/^\/(?:common|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\/oauth2\/v2\.0\/authorize$/.test(u.pathname);
 const target=provider==='apple'?'https://appleid.apple.com':'https://login.microsoftonline.com';
 const one=k=>u.searchParams.getAll(k).length===1?u.searchParams.get(k):'';
 if(u.origin!==target||!path||u.username||u.password||u.hash||one('redirect_uri')!==origin+'/api/auth/oidc/'+provider+'/callback'||one('response_type')!=='code'||one('response_mode')!==(provider==='apple'?'form_post':'query')||!/^[A-Za-z0-9_-]{43}$/.test(one('state'))||!/^[A-Za-z0-9_-]{43}$/.test(one('nonce'))||!Number.isFinite(expiry)||expiry<=now||expiry>now+300000)throw Error('OIDC_INVALID');
 if(provider==='microsoft'&&(one('scope')!=='openid'||one('code_challenge_method')!=='S256'||!/^[A-Za-z0-9_-]{43}$/.test(one('code_challenge'))))throw Error('OIDC_INVALID');
 return {url:u.href,expiry};
}
export async function sessionDigest(token=getSessionToken()){
 const bytes=await window.crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
 return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
}
const attemptPattern=/^[a-f0-9]{32}$/;
export function beginOidcAttempt(){
 const attempt=Array.from(window.crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
 localStorage.setItem(OIDC_ATTEMPT_KEY,attempt);
 sessionStorage.removeItem(KEY);
 return attempt;
}
export function currentOidcAttempt(attempt){
 try{return attemptPattern.test(attempt||'')&&localStorage.getItem(OIDC_ATTEMPT_KEY)===attempt}catch{return false}
}
export function clearOidcPending(attempt,{invalidate=false}={}){
 // Never let a late response erase a newer attempt in this tab.
 try{
  const p=JSON.parse(sessionStorage.getItem(KEY));
  if(p?.attempt===attempt)sessionStorage.removeItem(KEY);
  if(invalidate&&currentOidcAttempt(attempt))localStorage.removeItem(OIDC_ATTEMPT_KEY);
 }catch{}
}
export function readOidcPending(now=Date.now()){
 try{
  const p=JSON.parse(sessionStorage.getItem(KEY));
  if(!p||Object.keys(p).sort().join(',')!=='accountId,attempt,expiry,intent,provider,returnTo,sessionDigest'||!currentOidcAttempt(p.attempt)||!providerOk(p.provider)||!['login','link'].includes(p.intent)||!digest.test(p.sessionDigest||'')||!Number.isSafeInteger(p.expiry)||p.expiry<=now||p.expiry>now+300000||typeof p.returnTo!=='string'||p.returnTo.length>2048||(p.intent==='link'?!id.test(p.accountId||''):p.accountId!==''))return null;
  return p;
 }catch{return null;}
}
export async function rememberOidcPending({provider,intent,accountId='',expiry,token,search='',attempt=beginOidcAttempt(),current=()=>true}){
 const fingerprint=await sessionDigest(token);
 if(!current()||!currentOidcAttempt(attempt)||getSessionToken()!==token)throw Error('OIDC_SESSION_CHANGED');
 const returnTo=intent==='login'?['buyer','supplier'].map(role=>safeReturnTo(search,role)).find(Boolean)||'':'';
 const p={provider,intent,accountId,expiry,sessionDigest:fingerprint,returnTo,attempt};
 sessionStorage.setItem(KEY,JSON.stringify(p));
 if(!readOidcPending()){clearOidcPending(attempt,{invalidate:true});throw Error('OIDC_INVALID')}
 return p;
}
