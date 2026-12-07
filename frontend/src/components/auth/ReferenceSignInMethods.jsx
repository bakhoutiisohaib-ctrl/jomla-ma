import {useLabels} from '../../i18n/useLabels';

// Login uses only explicitly enabled, reviewed HTTPS adapters; registration does not invoke them.
// Unsupported providers are visible, explicitly unavailable and never invoked.
export default function ReferenceSignInMethods({methods,selected,onSelect,disabled=false,registration=false}){
 const l=useLabels();
 const unavailable=l('غير متاح حالياً','Indisponible actuellement','Currently unavailable');
 const enabled={google:!registration&&methods.google===true,apple:!registration&&methods.apple===true,microsoft:!registration&&methods.microsoft===true,phone:!registration&&methods.phone===true};
 const choose=method=>{if(!registration&&!disabled&&(method===''||enabled[method]))onSelect(method)};
 const unavailableMethods=[!enabled.google&&'Google',!enabled.apple&&'Apple',!enabled.microsoft&&'Microsoft',!enabled.phone&&l('\u0627\u0644\u0647\u0627\u062a\u0641','T\u00e9l\u00e9phone','Phone')].filter(Boolean);
  const availability=registration
  ? l('\u0627\u0644\u062a\u0633\u062c\u064a\u0644 \u0627\u0644\u062e\u0627\u0631\u062c\u064a \u063a\u064a\u0631 \u0645\u062a\u0627\u062d. \u0623\u0646\u0634\u0626 \u062d\u0633\u0627\u0628\u0643 \u0628\u0627\u0644\u0628\u0631\u064a\u062f.','Inscription externe indisponible. Utilisez votre e-mail.','External sign-up unavailable. Use your email.')
  : unavailableMethods.length===4
  ? l('\u0627\u0644\u062f\u062e\u0648\u0644 \u0627\u0644\u062e\u0627\u0631\u062c\u064a \u0648\u0628\u0627\u0644\u0647\u0627\u062a\u0641 \u063a\u064a\u0631 \u0645\u062a\u0627\u062d \u062d\u0627\u0644\u064a\u0627\u064b. \u0627\u0633\u062a\u062e\u062f\u0645 \u0628\u0631\u064a\u062f\u0643 \u0627\u0644\u0625\u0644\u0643\u062a\u0631\u0648\u0646\u064a.','Connexion externe et téléphone indisponibles. Utilisez votre e-mail.','External sign-in and phone unavailable. Use your email.')
  : unavailableMethods.length
   ? l('\u063a\u064a\u0631 \u0645\u062a\u0627\u062d \u062d\u0627\u0644\u064a\u0627\u064b: ','Indisponibles : ','Unavailable: ')+unavailableMethods.join(' \u00b7 ')
   : l('\u0627\u0644\u062f\u062e\u0648\u0644 \u0627\u0644\u062e\u0627\u0631\u062c\u064a \u0644\u0644\u062d\u0633\u0627\u0628\u0627\u062a \u0627\u0644\u0645\u0631\u062a\u0628\u0637\u0629 \u0645\u0633\u0628\u0642\u0627\u064b.','Connexion externe pour les comptes d\u00e9j\u00e0 li\u00e9s.','External sign-in is for previously linked accounts.');
 return <>
  <div className="auth-method-divider">{registration?l('\u0623\u0648 \u0627\u0644\u062a\u0633\u062c\u064a\u0644 \u0628\u0648\u0627\u0633\u0637\u0629',"Ou s'inscrire avec",'Or sign up with'):l('أو المتابعة عبر','Ou continuer avec','Or continue with')}</div>
  <div className="auth-reference-sso" role="group" aria-label={l('طرق الدخول الخارجية','Connexions externes','External sign-in methods')}>
   <button type="button" disabled={disabled||!enabled.google} aria-pressed={selected==='google'} title={!enabled.google?unavailable:undefined} onClick={()=>choose('google')}><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#EA4335" d="M12 10.2v3.9h5.5c-.24 1.26-.96 2.33-2.05 3.04l3.31 2.57c1.93-1.78 3.04-4.4 3.04-7.51 0-.72-.06-1.41-.19-2.08H12z"/><path fill="#4285F4" d="M12 22c2.75 0 5.06-.91 6.75-2.47l-3.31-2.57c-.91.61-2.08.98-3.44.98-2.64 0-4.88-1.78-5.68-4.18H2.9v2.65A10.19 10.19 0 0 0 12 22z"/><path fill="#FBBC05" d="M6.32 13.76A6.12 6.12 0 0 1 6 12c0-.61.11-1.2.32-1.76V7.59H2.9A10.19 10.19 0 0 0 1.8 12c0 1.64.39 3.19 1.1 4.41l3.42-2.65z"/><path fill="#34A853" d="M12 6.06c1.5 0 2.84.52 3.9 1.53l2.92-2.92C17.05 3.02 14.75 2 12 2A10.19 10.19 0 0 0 2.9 7.59l3.42 2.65c.8-2.4 3.04-4.18 5.68-4.18z"/></svg><span>Google</span></button>
   <button type="button" disabled={disabled||!enabled.apple} aria-pressed={selected==='apple'} title={!enabled.apple?unavailable:undefined} onClick={()=>choose('apple')}><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.37 12.66c-.02-2.05 1.67-3.04 1.75-3.09-.96-1.4-2.45-1.59-2.97-1.61-1.26-.13-2.47.74-3.11.74-.65 0-1.63-.72-2.69-.7-1.38.02-2.66.81-3.37 2.05-1.44 2.5-.37 6.2 1.03 8.23.69.99 1.51 2.11 2.59 2.07 1.04-.04 1.43-.67 2.69-.67 1.25 0 1.61.67 2.7.65 1.12-.02 1.82-1.01 2.5-2.01.79-1.15 1.12-2.27 1.14-2.33-.02-.01-2.24-.86-2.26-3.33zM14.32 6.62c.57-.7.96-1.66.85-2.62-.82.03-1.83.55-2.42 1.24-.53.61-.99 1.59-.87 2.53.92.07 1.87-.46 2.44-1.15z"/></svg><span>Apple</span></button>
   <button type="button" disabled={disabled||!enabled.microsoft} aria-pressed={selected==='microsoft'} title={!enabled.microsoft?unavailable:undefined} onClick={()=>choose('microsoft')}><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="2" width="9.5" height="9.5" fill="#F25022"/><rect x="12.5" y="2" width="9.5" height="9.5" fill="#7FBA00"/><rect x="2" y="12.5" width="9.5" height="9.5" fill="#00A4EF"/><rect x="12.5" y="12.5" width="9.5" height="9.5" fill="#FFB900"/></svg><span>Microsoft</span></button>
  </div>
  {(enabled.phone||Boolean(selected))&&<div className="auth-reference-secondary">
   <button type="button" disabled={disabled||!enabled.phone} title={!enabled.phone?unavailable:undefined} aria-pressed={selected==='phone'} onClick={()=>choose('phone')}>{l('الهاتف','Téléphone','Phone')}</button>
   <button type="button" disabled={disabled} aria-pressed={!selected} onClick={()=>choose('')}>{l('البريد الإلكتروني','E-mail','Email')}</button>
  </div>}
  <p className="auth-method-availability" role="status">{availability}{!registration&&unavailableMethods.length>0&&unavailableMethods.length<4&&' '}{!registration&&unavailableMethods.length>0&&unavailableMethods.length<4&&l('\u0627\u0644\u0637\u0631\u0642 \u0627\u0644\u062e\u0627\u0631\u062c\u064a\u0629 \u0627\u0644\u0645\u062a\u0627\u062d\u0629 \u0644\u0644\u062d\u0633\u0627\u0628\u0627\u062a \u0627\u0644\u0645\u0631\u062a\u0628\u0637\u0629 \u0645\u0633\u0628\u0642\u0627\u064b.','Les connexions externes disponibles sont r\u00e9serv\u00e9es aux comptes d\u00e9j\u00e0 li\u00e9s.','Available external methods are for previously linked accounts.')}</p>
 </>;
}
