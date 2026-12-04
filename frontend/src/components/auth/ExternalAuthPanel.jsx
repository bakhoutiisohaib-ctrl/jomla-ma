import {useEffect,useRef,useState} from 'react';
import {getSessionToken,setSession,useSessionToken} from '../../api/session';
import {useLabels} from '../../i18n/useLabels';
import {Field,Notice} from '../common/WorkspaceUI';
import {externalRequest,externalProfile,loadGoogleIdentity,useExternalMethods} from './externalAuth';
import '../../styles/atlas-external-auth.css';
import {OidcStartPanel} from './OidcAuthPanel';

const idPattern=/^[A-Za-z0-9_-]{43}(?![\s\S])/;
const accountPattern=/^[a-f0-9]{24}(?![\s\S])/;
const jwtPattern=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const phonePattern=/^(?:0[67][0-9]{8}|\+212[67][0-9]{8})$/;
const route=()=>window.location.pathname+window.location.search;
const validChallenge=(value,method)=>typeof value?.id==='string'&&idPattern.test(value.id)&&Number.isFinite(Date.parse(value?.expiresAt))&&Date.parse(value.expiresAt)>Date.now()&&(method!=='google'||idPattern.test(value?.nonce||''));

export function reviewedGoogleWidth(width){ const available=width||280; const selected=[320,304,240,200].find(value=>value<=available); if(!selected)throw new Error('GOOGLE_BUTTON_TOO_NARROW'); return selected; }

export function ExternalMethodButtons({methods,selected='',onSelect,disabled=false,includeEmail=false}){
 const l=useLabels();
 if(!methods.phone&&!methods.google&&!methods.apple&&!methods.microsoft)return null;
 return <div className="auth-method-options" aria-label={l('\u0637\u0631\u0642 \u0627\u0644\u0645\u0635\u0627\u062f\u0642\u0629','Modes de connexion','Authentication methods')}>
   {includeEmail&&<button type="button" aria-pressed={!selected} disabled={disabled} onClick={()=>onSelect('')}>{l('\u0627\u0644\u0628\u0631\u064a\u062f \u0627\u0644\u0625\u0644\u0643\u062a\u0631\u0648\u0646\u064a','E-mail','Email')}</button>}
      {methods.apple===true&&<button type="button" aria-pressed={selected==='apple'} disabled={disabled} onClick={()=>onSelect('apple')}>Apple</button>}
   {methods.microsoft===true&&<button type="button" aria-pressed={selected==='microsoft'} disabled={disabled} onClick={()=>onSelect('microsoft')}>Microsoft</button>}
   {methods.google&&<button type="button" aria-pressed={selected==='google'} disabled={disabled} onClick={()=>onSelect('google')}>Google</button>}
   {methods.phone&&<button type="button" aria-pressed={selected==='phone'} disabled={disabled} onClick={()=>onSelect('phone')}>{l('\u0627\u0644\u0647\u0627\u062a\u0641','T\u00e9l\u00e9phone','Phone')}</button>}
 </div>;
}

export function ExternalAuthPanel({method,googleClientId,intent='login',accountId,onLogin,onLinked}){
 const l=useLabels(),link=intent==='link',liveSession=useSessionToken();
 const [phone,setPhone]=useState(''),[code,setCode]=useState(''),[password,setPassword]=useState(''),[stage,setStage]=useState('start'),[busy,setBusy]=useState(false),[error,setError]=useState(''),[done,setDone]=useState(false);
 const active=useRef(null),googleTarget=useRef(null);
 const current=a=>active.current===a&&!a.controller.signal.aborted&&getSessionToken()===a.token&&route()===a.route;
 function dispose(a){
   if(!a)return;
   a.controller.abort();clearTimeout(a.timer);a.password='';
   try{a.google?.cancel?.();}catch{}
   if(active.current===a)active.current=null;
 }
 useEffect(()=>()=>{const a=active.current;if(a){a.controller.abort();clearTimeout(a.timer);a.password='';try{a.google?.cancel?.();}catch{}active.current=null;}},[]);
 useEffect(()=>{
   const a=active.current;
   if(!a||a.token===liveSession)return;
   a.controller.abort();clearTimeout(a.timer);a.password='';
   try{a.google?.cancel?.();}catch{}
   active.current=null;if(googleTarget.current)googleTarget.current.replaceChildren();
   setCode('');setPassword('');setStage('start');setBusy(false);setError('');setDone(false);
 },[liveSession]);
 function reset(){
   dispose(active.current);if(googleTarget.current)googleTarget.current.replaceChildren();
   setCode('');setPassword('');setStage('start');setBusy(false);setError('');setDone(false);
 }
 function message(e){
   if(e?.status===429)return l('\u0645\u062d\u0627\u0648\u0644\u0627\u062a \u0643\u062b\u064a\u0631\u0629. \u062d\u0627\u0648\u0644 \u0644\u0627\u062d\u0642\u0627\u064b.','Trop de tentatives. R\u00e9essayez plus tard.','Too many attempts. Try again later.');
   if(e?.status===401||e?.status===403)return l('\u062a\u0639\u0630\u0631 \u0627\u0644\u062a\u062d\u0642\u0642. \u062a\u0623\u0643\u062f \u0645\u0646 \u0627\u0644\u0631\u0645\u0632 \u0648\u0627\u0644\u062d\u0633\u0627\u0628 \u0627\u0644\u0645\u0631\u062a\u0628\u0637.','V\u00e9rification refus\u00e9e. V\u00e9rifiez le code et le compte li\u00e9.','Verification failed. Check the code and linked account.');
   return l('\u0627\u0644\u062e\u062f\u0645\u0629 \u063a\u064a\u0631 \u0645\u062a\u0627\u062d\u0629 \u0627\u0644\u0622\u0646. \u064a\u0645\u0643\u0646\u0643 \u0627\u0633\u062a\u062e\u062f\u0627\u0645 \u0627\u0644\u0628\u0631\u064a\u062f \u0627\u0644\u0625\u0644\u0643\u062a\u0631\u0648\u0646\u064a.','Service indisponible. Utilisez votre e-mail.','Service unavailable. Use email instead.');
 }
 async function finish(a,proof,enteredPassword){
   if(!current(a)||a.completing||Date.now()>=Date.parse(a.challenge.expiresAt))return;
   a.completing=true;setBusy(true);setError('');setCode('');setPassword('');
   try{
     const body={id:a.challenge.id,...(method==='phone'?{phone:a.phone,code:proof}:{token:proof}),...(link?{password:enteredPassword}: {})};
     const result=await externalRequest(method,intent,'complete',body,a.token,a.controller.signal);
     if(!current(a))return;
     if(link){
       if(result?.linked!==true||result.provider!==method||result.id!==accountId||!accountPattern.test(accountId||''))throw new Error('INVALID_LINK_RESULT');
       dispose(a);setBusy(false);setDone(true);setStage('start');onLinked?.(method);return;
     }
     const account=result?.account,token=result?.token;
     if(!accountPattern.test(account?.id||'')||!['buyer','supplier'].includes(account?.role)||typeof token!=='string'||token.length>8192||!jwtPattern.test(token))throw new Error('INVALID_AUTH_RESULT');
     const profile=await externalProfile(token,a.controller.signal);
     if(!current(a))return;
     if(String(profile?._id||profile?.id)!==account.id||profile.role!==account.role)throw new Error('INVALID_ACCOUNT_PROFILE');
     dispose(a);setBusy(false);setSession(token);onLogin?.({...profile,_id:account.id});
   }catch(e){
     if(!current(a))return;
     setError(message(e));setBusy(false);
     if(method==='phone'&&e?.status===401){a.completing=false;return;}
     dispose(a);setStage('start');if(googleTarget.current)googleTarget.current.replaceChildren();
   }finally{a.password='';}
 }
 async function start(event){
   event.preventDefault();if(active.current||busy)return;
   const normalized=phone.replace(/[ -]/g,'');
   if(method==='phone'&&!phonePattern.test(normalized)){setError(l('\u0623\u062f\u062e\u0644 \u0631\u0642\u0645 \u0647\u0627\u062a\u0641 \u0645\u063a\u0631\u0628\u064a \u0645\u062d\u0645\u0648\u0644 \u0635\u062d\u064a\u062d\u0627\u064b.','Saisissez un num\u00e9ro mobile marocain valide.','Enter a valid Moroccan mobile number.'));return;}
   if(link&&!getSessionToken())return;
   const a={controller:new AbortController(),token:getSessionToken(),route:route(),phone:normalized,password:method==='google'&&link?password:'',completing:false};
   active.current=a;setError('');setDone(false);setBusy(true);
   if(method==='google')setPassword('');
   try{
     a.challenge=await externalRequest(method,intent,'challenge',method==='phone'?{phone:normalized}:{},a.token,a.controller.signal);
     if(!current(a))return;
     if(!validChallenge(a.challenge,method))throw new Error('INVALID_CHALLENGE');
     a.timer=setTimeout(()=>{
       if(current(a)){reset();setError(l('\u0627\u0646\u062a\u0647\u062a \u0635\u0644\u0627\u062d\u064a\u0629 \u0627\u0644\u0645\u062d\u0627\u0648\u0644\u0629. \u0627\u0628\u062f\u0623 \u0645\u0646 \u062c\u062f\u064a\u062f.','Tentative expir\u00e9e. Recommencez.','Attempt expired. Start again.'));}
     },Math.min(300000,Date.parse(a.challenge.expiresAt)-Date.now()));
     if(method==='phone'){setStage('code');setBusy(false);return;}
     const google=await loadGoogleIdentity();
     if(!current(a))return;
     if(!googleTarget.current||!googleClientId)throw new Error('GOOGLE_UNAVAILABLE');
     a.google=google;
     google.initialize({client_id:googleClientId,nonce:a.challenge.nonce,auto_select:false,ux_mode:'popup',callback:r=>{
       if(current(a)&&typeof r?.credential==='string'&&r.credential.length<=16384&&jwtPattern.test(r.credential))void finish(a,r.credential,a.password);
     }});
     google.renderButton(googleTarget.current,{theme:'outline',size:'large',type:'standard',text:'continue_with',width:reviewedGoogleWidth(googleTarget.current.clientWidth)});
     setStage('google');if(!a.completing)setBusy(false);
   }catch(e){
     if(!current(a))return;
     dispose(a);setStage('start');setBusy(false);setError(message(e));
   }
 }
 const submitCode=e=>{e.preventDefault();if(active.current&&/^[0-9]{6}$/.test(code))void finish(active.current,code,password);};
 const passwordField=<Field label={l('\u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u0627\u0644\u062d\u0627\u0644\u064a\u0629','Mot de passe actuel','Current password')} type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} disabled={busy} required dir="ltr"/>;
 return <div className="external-auth-panel">
   <h2>{link?l('\u0631\u0628\u0637 \u0637\u0631\u064a\u0642\u0629 \u0627\u0644\u062f\u062e\u0648\u0644','Lier un mode de connexion','Link sign-in method'):method==='phone'?l('\u0627\u0644\u062f\u062e\u0648\u0644 \u0628\u0627\u0644\u0647\u0627\u062a\u0641','Connexion par t\u00e9l\u00e9phone','Phone sign-in'):l('\u0627\u0644\u062f\u062e\u0648\u0644 \u0639\u0628\u0631 Google','Connexion Google','Google sign-in')}</h2>
   {!link&&<p className="auth-method-help">{l('\u0644\u0644\u062d\u0633\u0627\u0628\u0627\u062a \u0627\u0644\u0645\u0631\u062a\u0628\u0637\u0629 \u0645\u0633\u0628\u0642\u0627\u064b \u0641\u0642\u0637. \u0644\u0625\u0646\u0634\u0627\u0621 \u062d\u0633\u0627\u0628 \u062c\u062f\u064a\u062f \u0627\u0633\u062a\u062e\u062f\u0645 \u0627\u0644\u0628\u0631\u064a\u062f \u0627\u0644\u0625\u0644\u0643\u062a\u0631\u0648\u0646\u064a.','Pour les comptes d\u00e9j\u00e0 li\u00e9s. Pour cr\u00e9er un compte, utilisez votre e-mail.','For previously linked accounts only. To create an account, use email.')}</p>}
   {done?<Notice>{l('\u062a\u0645 \u0627\u0644\u0631\u0628\u0637 \u0628\u0646\u062c\u0627\u062d.','Compte li\u00e9 avec succ\u00e8s.','Sign-in method linked.')}</Notice>:<>
     {stage==='start'&&<form onSubmit={start} aria-busy={busy}>
       {method==='phone'&&<Field label={l('\u0631\u0642\u0645 \u0627\u0644\u0647\u0627\u062a\u0641 \u0627\u0644\u0645\u062d\u0645\u0648\u0644','Num\u00e9ro mobile','Mobile number')} type="tel" autoComplete="tel" inputMode="tel" dir="ltr" placeholder="06 12 34 56 78" maxLength={32} value={phone} onChange={e=>setPhone(e.target.value)} disabled={busy} required/>}
       {method==='google'&&link&&passwordField}
       <button type="submit" className="primary auth-submit" disabled={busy}>{method==='phone'?l('\u0625\u0631\u0633\u0627\u0644 \u0631\u0645\u0632 \u0627\u0644\u062a\u062d\u0642\u0642','Envoyer le code','Send verification code'):l('\u0645\u062a\u0627\u0628\u0639\u0629 \u0625\u0644\u0649 Google','Continuer vers Google','Continue to Google')}</button>
     </form>}
     {stage==='code'&&<form onSubmit={submitCode} aria-busy={busy}>
       <p role="status">{l('\u0623\u064f\u0631\u0633\u0644 \u0637\u0644\u0628 \u0631\u0645\u0632 \u0627\u0644\u062a\u062d\u0642\u0642.','Demande de code envoy\u00e9e.','Verification code requested.')} <b dir="ltr">{active.current?.phone}</b></p>
       <Field label={l('\u0631\u0645\u0632 \u0627\u0644\u062a\u062d\u0642\u0642','Code de v\u00e9rification','Verification code')} type="text" inputMode="numeric" autoComplete="one-time-code" dir="ltr" maxLength={6} pattern="[0-9]{6}" value={code} onChange={e=>setCode(e.target.value.replace(/[^0-9]/g,''))} disabled={busy} required/>
       {link&&passwordField}<button className="primary auth-submit" disabled={busy||code.length!==6}>{l('\u062a\u062d\u0642\u0642','V\u00e9rifier','Verify')}</button>
     </form>}
     {method==='google'&&<div ref={googleTarget} className="google-official-target" aria-busy={busy}/>}
     {stage!=='start'&&<button type="button" onClick={reset} disabled={busy}>{l('\u0625\u0644\u063a\u0627\u0621 \u0627\u0644\u0645\u062d\u0627\u0648\u0644\u0629','Annuler la tentative','Cancel attempt')}</button>}
     {busy&&<p role="status">{l('\u062c\u0627\u0631\u064d \u0627\u0644\u062a\u062d\u0642\u0642...','V\u00e9rification...','Verifying...')}</p>}
   </>}
   <Notice error>{error}</Notice>
 </div>;
}

export function ExternalLinkPanel({account}){
 const methods=useExternalMethods(),[selected,setSelected]=useState(''),l=useLabels();
 const accountId=String(account?._id||account?.id||'');
 if(!['buyer','supplier'].includes(account?.role)||!accountPattern.test(accountId)||(!methods.phone&&!methods.google&&!methods.apple&&!methods.microsoft))return null;
 return <section className="panel external-link-panel"><h2>{l('\u0637\u0631\u0642 \u0627\u0644\u062f\u062e\u0648\u0644 \u0625\u0644\u0649 \u062d\u0633\u0627\u0628\u0643','Vos modes de connexion','Your sign-in methods')}</h2><p>{l('\u0627\u0631\u0628\u0637 \u0637\u0631\u064a\u0642\u0629 \u062f\u062e\u0648\u0644 \u0625\u0636\u0627\u0641\u064a\u0629 \u0628\u062d\u0633\u0627\u0628\u0643 \u0627\u0644\u062d\u0627\u0644\u064a.','Liez un mode de connexion suppl\u00e9mentaire \u00e0 votre compte actuel.','Link another sign-in method to your existing account.')}</p>
 <ExternalMethodButtons methods={methods} selected={selected} onSelect={m=>setSelected(old=>old===m?'':m)}/>
 {selected&&methods[selected]&&(['apple','microsoft'].includes(selected)?<OidcStartPanel key={selected+':'+accountId} method={selected} intent="link" accountId={accountId}/>:<ExternalAuthPanel key={selected+':'+accountId} method={selected} googleClientId={methods.googleClientId} intent="link" accountId={accountId}/>)}
 </section>;
}
