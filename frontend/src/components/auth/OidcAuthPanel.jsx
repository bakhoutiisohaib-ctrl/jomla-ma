import {useEffect,useRef,useState} from 'react';
import {getSessionToken,setSession} from '../../api/session';
import {useLabels} from '../../i18n/useLabels';
import {Field,Notice} from '../common/WorkspaceUI';
import {externalRequest,externalProfile,useExternalMethods} from './externalAuth';
import {validateOidcAuthorization,rememberOidcPending,readOidcPending,clearOidcPending,sessionDigest,beginOidcAttempt,currentOidcAttempt} from './oidcNavigation';
import AuthScene from './AuthScene';
import {dashboardPath,navigate} from '../../navigation';
const accountPattern=/^[a-f0-9]{24}(?![\s\S])/;
const jwtPattern=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+(?![\s\S])/;
const route=()=>window.location.pathname+window.location.search+window.location.hash;
const label=p=>p==='apple'?'Apple':'Microsoft';
const eligible=p=>accountPattern.test(String(p?._id||p?.id||''))&&['buyer','supplier'].includes(p?.role);
export function OidcStartPanel({method,intent='login',accountId='',redirect=url=>window.location.assign(url)}){
 const l=useLabels(),[busy,setBusy]=useState(false),[error,setError]=useState(false),active=useRef(null);
 useEffect(()=>()=>{const a=active.current;if(a){a.abort();if(!a.redirecting)clearOidcPending(a.attempt,{invalidate:true})}},[]);
 async function start(e){
  e.preventDefault();if(active.current)return;
  const controller=new AbortController(),token=getSessionToken(),location=route();
  if(intent==='link'&&(!token||!accountPattern.test(accountId)))return;
  active.current=controller;setBusy(true);setError(false);
  let attempt;
  const current=()=>active.current===controller&&!controller.signal.aborted&&getSessionToken()===token&&route()===location&&currentOidcAttempt(attempt);
  try{
   attempt=beginOidcAttempt();controller.attempt=attempt;
   const result=await externalRequest(method,intent,'begin',{},token,controller.signal);
   if(!current())return;
   const {url,expiry}=validateOidcAuthorization(result,method,window.location.origin);
   await rememberOidcPending({provider:method,intent,accountId,expiry,token,search:window.location.search,attempt,current});
   if(!current()){clearOidcPending(attempt,{invalidate:true});return}
   controller.redirecting=true;redirect(url);
  }catch{if(active.current===controller&&!controller.signal.aborted){clearOidcPending(attempt,{invalidate:true});setError(true)}}
  finally{if(active.current===controller){active.current=null;setBusy(false)}}
 }
 return <div className="external-auth-panel"><h2>{label(method)}</h2><p className="auth-method-help">{l('للحسابات المرتبطة مسبقاً.','Pour les comptes déjà liés.','For previously linked accounts.')}</p><form onSubmit={start}><button className="primary auth-submit" disabled={busy}>{l('متابعة إلى ','Continuer vers ','Continue to ')}{label(method)}</button></form><Notice error>{error?l('تعذر الاتصال. استخدم بريدك الإلكتروني.','Service indisponible. Utilisez votre e-mail.','Service unavailable. Use email instead.'):''}</Notice></div>;
}
export function OidcCompletePage({onLogin,onBack}){
 const l=useLabels(),methods=useExternalMethods(),[pending]=useState(()=>readOidcPending()),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(false),active=useRef(null);
 useEffect(()=>()=>active.current?.abort(),[]);
 const allowed=pending&&Date.now()<pending.expiry&&currentOidcAttempt(pending.attempt)&&methods[pending.provider]===true&&route()==='/auth/oidc/complete';
 useEffect(()=>{
  if(!pending)return;
  const invalidate=()=>{
   active.current?.abort();clearOidcPending(pending.attempt,{invalidate:true});setPassword('');setError(true);
  };
  const check=()=>{if(!currentOidcAttempt(pending.attempt)||Date.now()>=pending.expiry||route()!=='/auth/oidc/complete')invalidate()};
  const timer=setTimeout(check,Math.max(0,pending.expiry-Date.now()));
  const events=['storage','jomla:session-change','popstate','hashchange','jomla:navigate','pageshow'];
  for(const event of events)window.addEventListener(event,check);
  window.addEventListener('pagehide',invalidate);
  check();
  return ()=>{clearTimeout(timer);for(const event of events)window.removeEventListener(event,check);window.removeEventListener('pagehide',invalidate)};
 },[pending]);
 const link=pending?.intent==='link';
 function cancel(){active.current?.abort();clearOidcPending(pending?.attempt,{invalidate:true});setPassword('');onBack?.()}
 async function complete(e){
  e.preventDefault();if(active.current||!allowed||JSON.stringify(readOidcPending())!==JSON.stringify(pending))return;
  const controller=new AbortController(),token=getSessionToken(),entered=password;
  active.current=controller;setBusy(true);setPassword('');setError(false);
  const current=()=>active.current===controller&&!controller.signal.aborted&&getSessionToken()===token&&route()==='/auth/oidc/complete'&&currentOidcAttempt(pending.attempt)&&Date.now()<pending.expiry;
  try{
   const fingerprint=await sessionDigest(token);
   if(!current()||fingerprint!==pending.sessionDigest||Date.now()>=pending.expiry||JSON.stringify(readOidcPending())!==JSON.stringify(pending))throw Error('OIDC_SESSION_CHANGED');
   if(link){
    const profile=await externalProfile(token,controller.signal);
    if(!current()||!eligible(profile)||String(profile._id||profile.id)!==pending.accountId||JSON.stringify(readOidcPending())!==JSON.stringify(pending))throw Error('OIDC_SESSION_CHANGED');
    clearOidcPending(pending.attempt);
    const result=await externalRequest(pending.provider,'link','complete',{password:entered},token,controller.signal);
    if(!current())return;
    if(result?.linked!==true||result.provider!==pending.provider||result.id!==pending.accountId)throw Error('OIDC_INVALID');
    clearOidcPending(pending.attempt,{invalidate:true});navigate(dashboardPath(profile.role),{replace:true});return;
   }
   clearOidcPending(pending.attempt);
   const result=await externalRequest(pending.provider,'login','complete',{},undefined,controller.signal);
   if(!current())return;
   const a=result?.account,t=result?.token;
   if(!eligible(a)||typeof t!=='string'||t.length>8192||!jwtPattern.test(t))throw Error('OIDC_INVALID');
   const profile=await externalProfile(t,controller.signal);
   if(!current())return;
   if(!eligible(profile)||String(profile._id||profile.id)!==a.id||profile.role!==a.role)throw Error('OIDC_INVALID');
   setSession(t);onLogin?.({...profile,_id:a.id},{returnSearch:pending.returnTo?'?'+new URLSearchParams({returnTo:pending.returnTo}):''});
  }catch{if(active.current===controller&&!controller.signal.aborted){clearOidcPending(pending.attempt,{invalidate:true});setError(true)}}
  finally{if(active.current===controller){active.current=null;setBusy(false)}}
 }
 return <AuthScene login onBack={cancel}><h1>{l('استكمال تسجيل الدخول','Terminer la connexion','Complete sign-in')}</h1>{allowed&&!error?<form onSubmit={complete} aria-busy={busy}>{link&&<Field label={l('كلمة المرور الحالية','Mot de passe actuel','Current password')} type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required disabled={busy}/>}<button className="primary auth-submit" disabled={busy}>{l('متابعة','Continuer','Continue')} {label(pending.provider)}</button></form>:<Notice error>{l('تعذر استكمال العملية. عد إلى تسجيل الدخول.','Connexion indisponible. Revenez à la connexion.','Cannot complete sign-in. Return to sign-in.')}</Notice>}<button type="button" className="auth-forgot" onClick={cancel}>{l('إلغاء','Annuler','Cancel')}</button></AuthScene>;
}
