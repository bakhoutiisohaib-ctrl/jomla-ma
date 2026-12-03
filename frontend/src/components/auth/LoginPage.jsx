import { useEffect, useRef, useState } from 'react';
import { apiRequest } from '../../api/config';
import { getSessionToken, setSession } from '../../api/session';
import { useLabels } from '../../i18n/useLabels';
import { Field, Notice } from '../common/WorkspaceUI';
import { MarketIcon } from '../common/MarketLayout';
import AuthScene from './AuthScene';
import {ExternalAuthPanel,ExternalMethodButtons} from './ExternalAuthPanel';
import {useExternalMethods} from './externalAuth';
export default function LoginPage({
  onLogin,
  onBack,
  onCreateAccount,
  onForgotPassword,
  onBecomeSupplier, supplierPortal = false
}) {
  const l = useLabels();
  const methods=useExternalMethods();
  const [external,setExternal]=useState('');
  const [form, setForm] = useState({
    email: '',
    password: ''
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const pending = useRef(null);
  useEffect(() => () => {
    pending.current?.abort();
    pending.current = null;
  }, []);
  async function submit(event) {
    event.preventDefault();
    if (pending.current) return;
    const controller = new AbortController();
    const previousToken = getSessionToken();
    const location = window.location.pathname + window.location.search;
    pending.current = controller;
    const current = () => pending.current === controller && !controller.signal.aborted &&
      getSessionToken() === previousToken && window.location.pathname + window.location.search === location;
    setError('');
    setBusy(true);
    try {
      const data = await apiRequest('/suppliers/login', {
        method: 'POST',
        body: form,
        token: '', signal: controller.signal
      });
      if (!current()) return;
      setSession(data.token);
      onLogin({
        ...data.supplier,
        _id: data.supplier._id || data.supplier.id
      });
    } catch (e) {
      if (current() && e.name !== 'AbortError') setError(e.message);
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }
  return <AuthScene login onBack={onBack} seller={!supplierPortal && onBecomeSupplier && <>
    <div><strong>{l('بوابة الموردين وأصحاب المتاجر','Portail Fournisseurs & Boutiques','Supplier & Store Portal')}</strong><span>{l('لوحة مستقلة لإدارة منتجاتك ورسائلك والترويج','Espace dédié pour gérer votre boutique','Dedicated studio to manage your store')}</span></div>
    <button type="button" className="auth-seller-cta" onClick={onBecomeSupplier}>{l('دخول المورد','Espace vendeur','Seller Portal')}</button>
  </>}>
    <h1>{supplierPortal?l('دخول المورد','Connexion fournisseur','Supplier sign in'):l('تسجيل الدخول','Connexion','Sign in')}</h1>
    <p className="auth-intro">{supplierPortal?l('لوحة مستقلة لإدارة منتجاتك ورسائلك','Espace dédié pour gérer vos produits et messages','Manage your products and messages in your dedicated office'):l('احفظ سلتك، رسائلك مع الموردين، وتوصياتك في مكان واحد','Retrouvez votre panier, vos messages et vos préférences','Keep your cart, supplier messages, and recommendations in sync')}</p>
    {external&&methods[external]?<ExternalAuthPanel key={external} method={external} googleClientId={methods.googleClientId} onLogin={onLogin}/>:<form onSubmit={submit} aria-busy={busy}>
      <Field label={l('البريد الإلكتروني', 'Adresse e-mail','Email')} type="email" name="email" dir="ltr" placeholder="name@company.ma" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={form.email} onChange={e => setForm({...form,email:e.target.value})}/>
      <div className="auth-label-row"><label htmlFor="auth-login-password">{l('كلمة المرور','Mot de passe','Password')}</label>{onForgotPassword && <button className="auth-forgot" type="button" onClick={onForgotPassword}>{l('نسيت كلمة المرور؟','Mot de passe oublié ?','Forgot password?')}</button>}</div>
      <div className="auth-password"><input id="auth-login-password" type={showPassword?'text':'password'} name="password" dir="ltr" placeholder="••••••••" autoComplete="current-password" autoCapitalize="none" spellCheck={false} required value={form.password} onChange={e=>setForm({...form,password:e.target.value})}/><button type="button" aria-pressed={showPassword} aria-label={showPassword?l('إخفاء كلمة المرور','Masquer le mot de passe','Hide password'):l('إظهار كلمة المرور','Afficher le mot de passe','Show password')} onClick={()=>setShowPassword(value=>!value)}><MarketIcon name="eye"/>{showPassword&&<svg className="auth-eye-slash" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 4 20 20"/></svg>}</button></div>
      <Notice error>{error}</Notice><button className="primary auth-submit" disabled={busy}>{busy?l('جاري الدخول…','Connexion…','Signing in…'):l('دخول','Se connecter','Sign in')}</button>
    </form>}
    {(methods.google||methods.phone)&&<><div className="auth-method-divider">{l('أو تابع عبر','Ou continuer avec','Or continue with')}</div><ExternalMethodButtons methods={methods} selected={external} onSelect={setExternal} disabled={busy} includeEmail/></>}
    {!methods.google&&!methods.phone&&<p className="auth-method-availability">{l('الدخول عبر Google والهاتف غير متاح حالياً. استخدم بريدك الإلكتروني.','Google et téléphone indisponibles actuellement. Utilisez votre e-mail.','Google and phone sign-in are currently unavailable. Use your email.')}</p>}
    {onCreateAccount&&<div className="auth-create"><span>{l('ليس لديك حساب بعد؟','Pas encore de compte ?','New to Jomla?')}</span><button type="button" onClick={onCreateAccount}>{l('إنشاء حساب','Créer un compte','Create account')}</button></div>}
  </AuthScene>;
}
