import { useEffect, useRef, useState } from 'react';
import { apiRequest } from '../../api/config';
import { getSessionToken, setSession, useSessionToken } from '../../api/session';
import useAccountAttempt from './useAccountAttempt';
import { useLabels } from '../../i18n/useLabels';
import { Field, Notice } from '../common/WorkspaceUI';
import { MarketIcon } from '../common/MarketLayout';
import { BuyerContactForm } from './BuyerContactGate';
import AuthScene from './AuthScene';
import ReferenceSignInMethods from './ReferenceSignInMethods';
import { BusinessTypeChoices } from '../common/BusinessTypes';
export default function RegisterPage({ onBack, onRegister, onGoLogin, onBecomeSupplier, initialRole = 'buyer' }) {
  const l = useLabels();
  const [form, setForm] = useState({ name: '', email: '', password: '', confirmPassword: '', phone: '', city: '', organization: '', gender: 'undisclosed', role: ['buyer', 'supplier', 'staff'].includes(initialRole) ? initialRole : 'buyer' });
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [created, setCreated] = useState(null), [details, setDetails] = useState(false);
  const [businessTypes, setBusinessTypes] = useState([]);
  const [showPassword,setShowPassword]=useState(false);
  const buyer = form.role === 'buyer';
  const staff = form.role === 'staff';
  const [supplierStep,setSupplierStep]=useState(1);
  const supplier=form.role==='supplier';
  const heading=useRef(null), previousStep=useRef(supplierStep);
  useEffect(()=>{
    if(previousStep.current!==supplierStep){previousStep.current=supplierStep;heading.current?.focus();}
  },[supplierStep]);
  const attempt = useAccountAttempt(), sessionToken = useSessionToken();
  function proceed(account, token = created?.token) {
    if (!token || getSessionToken() !== token) return;
    if (onRegister) onRegister(account, { browse: account.role === 'buyer' }); else onBack();
  }
  async function submit(e) {
    e.preventDefault(); if (created) return; setError('');setShowPassword(false);
    if (form.password !== form.confirmPassword) { setError(l('كلمتا المرور غير متطابقتين', 'Les mots de passe ne correspondent pas', 'Passwords do not match')); return; }
    if(supplier&&supplierStep===1){setSupplierStep(2);return;}
    const active = attempt.begin(); if (!active) return; setBusy(true);
    try {
      const body = buyer ? { role: 'buyer', email: form.email, password: form.password, confirmPassword: form.confirmPassword } : form.role === 'supplier' ? { ...form, businessTypes } : form;
      const data = await apiRequest('/suppliers/register', { method: 'POST', body, token: '', signal: active.signal });
      if (!active.current()) return;
      setSession(data.token); setForm(previous => ({ ...previous, password: '', confirmPassword: '' }));
      const account = { ...data.supplier, _id: data.supplier._id || data.supplier.id };
      if (buyer) setCreated({ account, token: data.token }); else proceed(account, data.token);
    } catch (e) { if (active.current() && e.name !== 'AbortError') setError(e.message); } finally { if (active.finish()) setBusy(false); }
  }
  if (created && created.token !== sessionToken) return <AuthScene onBack={onBack} registration onSeller={onBecomeSupplier}>
    <h1>{l('تغيرت الجلسة', 'La session a changé', 'Session changed')}</h1>
    <p role="status">{l('تابع من حسابك الحالي أو سجّل الدخول مجدداً.', 'Continuez avec votre compte actuel ou reconnectez-vous.', 'Continue with your current account or sign in again.')}</p>
    {onGoLogin && <button type="button" onClick={onGoLogin}>{l('دخول الحساب', 'Se connecter', 'Sign in')}</button>}
  </AuthScene>;
  if (created) return <AuthScene onBack={() => proceed(created.account)} registration>
    <h1>{l('حسابك واجد', 'Votre compte est prêt', 'Your account is ready')}</h1>
    <p>{l('تصفح الآن، وأكمل معلومات التواصل عند أول طلب عرض سعر.', 'Explorez maintenant. Complétez vos coordonnées lors de votre première demande de devis.', 'Browse now and complete your contact details when requesting your first quote.')}</p>
    <div className="auth-onboarding-actions"><button className="primary auth-submit" onClick={() => proceed(created.account)}>{l('استمر للتصفح', 'Continuer à découvrir', 'Continue browsing')}<MarketIcon name="arrow" /></button><button type="button" onClick={() => setDetails(value => !value)}>{l('أكمل معلوماتك (اختياري)', 'Compléter mon profil (facultatif)', 'Complete my details (optional)')}</button></div>
    {details && <BuyerContactForm user={created.account} token={created.token} onDone={proceed} />}
  </AuthScene>;
  const fields = [['email', l('البريد الإلكتروني', 'Adresse e-mail', 'Email'), 'email', 'email'], ['password', l('كلمة المرور (8 أحرف على الأقل)', 'Mot de passe (8 caractères minimum)', 'Password (at least 8 characters)'), 'password', 'new-password'], ['confirmPassword', l('تأكيد كلمة المرور', 'Confirmer le mot de passe', 'Confirm password'), 'password', 'new-password']];
  if (!buyer) fields.unshift(['name', supplier?l('\u0627\u0633\u0645 \u0635\u0627\u062d\u0628 \u0627\u0644\u062d\u0633\u0627\u0628','Nom du titulaire','Account holder name'):l('\u0627\u0644\u0627\u0633\u0645','Nom','Name'), 'text', 'name'], ['organization', supplier?l('\u0627\u0633\u0645 \u0627\u0644\u0645\u062a\u062c\u0631 \u0623\u0648 \u0627\u0644\u0645\u0635\u0646\u0639 (\u0627\u062e\u062a\u064a\u0627\u0631\u064a)','Nom de la boutique ou usine (facultatif)','Store or factory name (optional)'):l('\u0627\u0633\u0645 \u0627\u0644\u0634\u0631\u0643\u0629','Entreprise','Company'), 'text', 'organization']);
  if (!buyer) fields.push(['phone', supplier?l('\u0631\u0642\u0645 \u0627\u0644\u0647\u0627\u062a\u0641 \u0627\u0644\u0645\u0647\u0646\u064a','T\u00e9l\u00e9phone professionnel','Business phone'):l('\u0627\u0644\u0647\u0627\u062a\u0641','T\u00e9l\u00e9phone','Phone'), 'tel', 'tel'], ['city', l('\u0627\u0644\u0645\u062f\u064a\u0646\u0629','Ville','City'), 'text', 'address-level2']);
  if(supplier&&supplierStep===2) fields.push(fields.splice(fields.findIndex(([key])=>key==='phone'),1)[0]);
  return <AuthScene onBack={onBack} registration onSeller={onBecomeSupplier}>
    <form className="auth-registration-form" onSubmit={submit} aria-busy={busy}><h1 ref={heading} tabIndex={-1}>{staff?l('\u0625\u0646\u0634\u0627\u0621 \u062d\u0633\u0627\u0628 \u0645\u0648\u0638\u0641','Cr\u00e9er un compte collaborateur','Create team member account'):supplier?(supplierStep===1?l('فتح متجر مورّد','Ouvrir une boutique','Open a supplier store'):l('تفاصيل نشاطك التجاري','Détails de votre activité','Business details')):l('إنشاء حساب جديد','Créer un compte','Create account')}</h1>
    <p className="auth-intro">{staff?l('\u0623\u0646\u0634\u0626 \u062d\u0633\u0627\u0628\u0643 \u0628\u0646\u0641\u0633 \u0627\u0644\u0628\u0631\u064a\u062f \u0627\u0644\u0645\u062f\u0639\u0648. \u062b\u0645 \u0623\u062f\u062e\u0644 \u0631\u0645\u0632 \u0627\u0644\u062f\u0639\u0648\u0629 \u0641\u064a \u0641\u0636\u0627\u0621 \u0627\u0644\u0634\u0631\u0643\u0629. \u0644\u0627 \u0635\u0644\u0627\u062d\u064a\u0627\u062a \u0642\u0628\u0644 \u0642\u0628\u0648\u0644\u0647\u0627.','Cr\u00e9ez un compte avec votre e-mail invit\u00e9, puis saisissez le code dans votre espace entreprise. Aucun droit avant acceptation.','Use your invited email, then enter the invitation code in the company workspace. No company access before acceptance.'):buyer ? l('سجّل ببريدك وابدأ التصفح. يمكنك إضافة معلوماتك لاحقاً.', 'Inscrivez-vous avec votre e-mail et commencez à explorer. Ajoutez vos coordonnées plus tard.', 'Sign up with your email and start browsing. Add your details later.') : supplier&&supplierStep===2 ? l('\u0623\u0643\u0645\u0644 \u0628\u064a\u0627\u0646\u0627\u062a \u0627\u0644\u0627\u062a\u0635\u0627\u0644 \u0648\u0646\u0634\u0627\u0637\u0643 \u0627\u0644\u062a\u062c\u0627\u0631\u064a.','Compl\u00e9tez vos coordonn\u00e9es et votre activit\u00e9.','Complete your contact and business details.') : l('أنشئ حسابك، ثم جهز شركتك ومتجرك من مساحة المورد.', 'Créez votre compte, puis préparez votre entreprise et votre boutique dans votre espace.', 'Create your account, then set up your company and store.')}</p>
    <div className="form-grid">
      {!staff&&(!supplier||supplierStep===1)&&<fieldset className="auth-role-picker"><legend>{l('نوع الحساب','Type de compte','Account type')}</legend>
        {[
          ['buyer',l('مشتري بالجملة','Acheteur B2B','Wholesale buyer'),l('حفظ السلة والرسائل والتوصيات','Panier, messages et suivi','Save cart, messages and feed')],
          ['supplier',l('صاحب متجر / مورّد','Fournisseur','Supplier / Store'),l('بوابة مستقلة لإدارة متجرك ومنتجاتك','Portail dédié pour votre boutique','Dedicated store portal')]
        ].map(([role,title,hint])=><label key={role} className={'auth-role-option'+(form.role===role?' selected':'')}><input type="radio" aria-label={title} name="accountRole" value={role} checked={form.role===role} disabled={busy} onChange={()=>{setSupplierStep(1);setShowPassword(false);setError('');setForm(previous=>({...previous,role}));}}/><span><strong>{title}</strong>{hint&&<small>{hint}</small>}</span></label>)}
      </fieldset>}
      {buyer&&<div className="auth-registration-providers"><ReferenceSignInMethods registration methods={{}}/></div>}
    {supplier&&<div className="auth-registration-steps" aria-label={l('\u0645\u0631\u0627\u062d\u0644 \u0627\u0644\u062a\u0633\u062c\u064a\u0644','\u00c9tapes','Registration steps')}><span aria-current={supplierStep===1?"step":undefined}><span aria-hidden="true">{supplierStep===2?'\u2713':'1 \u00b7'}</span> {l('\u0627\u0644\u062d\u0633\u0627\u0628','Compte','Account')}</span><span className="auth-step-arrow" aria-hidden="true">{'\u2192'}</span><span aria-current={supplierStep===2?"step":undefined}>2 {'\u00b7'} {l('\u0627\u0644\u0646\u0634\u0627\u0637','Activit\u00e9','Business')}</span></div>}
      {fields.filter(([key])=>!supplier||(supplierStep===1?!['phone','city'].includes(key):['phone','city'].includes(key))).map(([key, label, type, autoComplete]) => key==='password' ? <div key={key} className="field auth-registration-password"><label htmlFor="auth-register-password">{label}</label><div className="auth-password">
        <input id="auth-register-password" name="password" type={showPassword?'text':'password'} dir="ltr" disabled={busy} required minLength={8} autoComplete="new-password" autoCapitalize="none" spellCheck={false} value={form.password} onChange={e=>setForm(previous=>({...previous,password:e.target.value}))}/>
        <button type="button" disabled={busy} aria-controls="auth-register-password" aria-pressed={showPassword} aria-label={showPassword?l('\u0625\u062e\u0641\u0627\u0621 \u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631','Masquer le mot de passe','Hide password'):l('\u0625\u0638\u0647\u0627\u0631 \u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631','Afficher le mot de passe','Show password')} onClick={()=>setShowPassword(value=>!value)}><MarketIcon name="eye"/>{showPassword&&<svg className="auth-eye-slash" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 4 20 20"/></svg>}</button>
      </div></div> : <Field key={key} label={label} name={key} disabled={busy} type={type} dir={['email', 'password', 'tel'].includes(type) ? 'ltr' : undefined} list={supplier&&key==="city"?"auth-registration-cities":undefined} autoCapitalize="none" required={key !== 'organization'} minLength={type === 'password' || key==='phone' ? 8 : supplier&&key==='name' ? 2 : undefined} maxLength={supplier&&key==='phone'?20:undefined} autoComplete={autoComplete} value={form[key]} onChange={e => setForm({ ...form, [key]: e.target.value })} />)}
      {supplier&&supplierStep===2&&<datalist id="auth-registration-cities">{['الدار البيضاء','طنجة','الرباط','فاس','مراكش','أكادير','مكناس','وجدة'].map(city=><option key={city} value={city}/>)}</datalist>}
    </div>{supplier && supplierStep===2 && <BusinessTypeChoices values={businessTypes} onChange={setBusinessTypes} disabled={busy}/>}{supplier&&supplierStep===2&&<p className="auth-registration-verification-note">{l('\u0627\u0644\u062a\u0648\u062b\u064a\u0642 \u062e\u0637\u0648\u0629 \u0645\u0646\u0641\u0635\u0644\u0629 \u0628\u0639\u062f \u0627\u0644\u062a\u0633\u062c\u064a\u0644. \u064a\u0645\u0643\u0646\u0643 \u062a\u0642\u062f\u064a\u0645 ICE \u0623\u0648 \u0627\u0644\u0633\u062c\u0644 \u0627\u0644\u062a\u062c\u0627\u0631\u064a \u0644\u0644\u0645\u0631\u0627\u062c\u0639\u0629 \u0645\u0646 \u0641\u0636\u0627\u0621 \u0627\u0644\u0645\u0648\u0631\u062f.','La v\u00e9rification est distincte de l\u2019inscription. Soumettez votre ICE ou registre de commerce pour examen depuis votre espace fournisseur.','Verification is separate from registration. Submit ICE or commercial register details for review in your supplier workspace.')}</p>}<Notice error>{error}</Notice><div className={supplier&&supplierStep===2?"auth-registration-actions":"auth-registration-action"}>{supplier&&supplierStep===2&&<button className="auth-registration-back" type="button" disabled={busy} onClick={()=>{setError("");setSupplierStep(1)}}>{l("رجوع","Retour","Back")}</button>}<button type="submit" className="primary auth-submit" disabled={busy}>{busy ? l('جاري إنشاء الحساب…', 'Création du compte…', 'Creating account…') : supplier&&supplierStep===1?l('المتابعة للخطوة 2','Continuer','Continue to step 2'):l('إنشاء الحساب', 'Créer mon compte', 'Create account')}</button></div>{supplier&&supplierStep===1&&<div className="auth-registration-providers"><ReferenceSignInMethods registration methods={{}}/></div>}</form>
    {onGoLogin && (!supplier||supplierStep===1) && <div className="auth-create"><span>{l('عندك حساب؟', 'Déjà inscrit ?', 'Already have an account?')}</span><button type="button" onClick={onGoLogin}>{l('دخول الحساب', 'Se connecter', 'Sign in')}</button></div>}
  </AuthScene>;
}
