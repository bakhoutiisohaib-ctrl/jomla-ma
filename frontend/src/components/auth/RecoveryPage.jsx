import { useEffect, useState } from 'react';
import { apiRequest, clearSession } from '../../api/config';
import useAccountAttempt from './useAccountAttempt';
import { useLabels } from '../../i18n/useLabels';
import { useTranslation } from '../../i18n/LanguageContext';
import { Field, Notice } from '../common/WorkspaceUI';
import AuthScene from './AuthScene';

export default function RecoveryPage({ reset = false, onBack, onLogin, onRequest, onBecomeSupplier }) {
  const l = useLabels(), { lang } = useTranslation();
  const [token] = useState(() => reset ? new URLSearchParams(window.location.hash.slice(1)).get('token') || '' : '');
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false), [done, setDone] = useState(false), [error, setError] = useState('');
  useEffect(() => {
    // Fragments are not sent to servers; remove the bearer secret from browser history too.
    if (reset && window.location.hash) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  }, [reset]);
  const attempt = useAccountAttempt();
  const badLink = reset && !/^[a-f0-9]{64}$/.test(token);
  const messages = {
    RECOVERY_MISMATCH: l('\u0643\u0644\u0645\u062a\u0627 \u0627\u0644\u0645\u0631\u0648\u0631 \u063a\u064a\u0631 \u0645\u062a\u0637\u0627\u0628\u0642\u062a\u064a\u0646.', 'Les mots de passe ne correspondent pas.', 'The passwords do not match.'),
    RECOVERY_EMAIL_INVALID: l('\u0623\u062f\u062e\u0644 \u0628\u0631\u064a\u062f\u0627\u064b \u0625\u0644\u0643\u062a\u0631\u0648\u0646\u064a\u0627\u064b \u0635\u062d\u064a\u062d\u0627\u064b.', 'Saisissez une adresse e-mail valide.', 'Enter a valid email address.'),
    RECOVERY_FAILED: l('\u062a\u0639\u0630\u0631 \u0625\u062a\u0645\u0627\u0645 \u0627\u0644\u0637\u0644\u0628. \u062d\u0627\u0648\u0644 \u0645\u0631\u0629 \u0623\u062e\u0631\u0649.', 'Impossible de terminer la demande. R\u00e9essayez.', 'Unable to complete the request. Try again.'),
    RECOVERY_LINK_INVALID: l('رابط الاسترجاع غير صالح أو انتهت صلاحيته. اطلب رابطاً جديداً.', 'Lien invalide ou expiré. Demandez un nouveau lien.', 'This link is invalid or expired. Request a new link.'),
    RECOVERY_UNAVAILABLE: l('استرجاع الحساب غير متاح حالياً. أعد المحاولة لاحقاً.', 'La récupération est indisponible pour le moment. Réessayez plus tard.', 'Account recovery is currently unavailable. Try again later.'),
    RECOVERY_RATE_LIMITED: l('طلبات كثيرة. انتظر قليلاً قبل المحاولة.', 'Trop de demandes. Patientez avant de réessayer.', 'Too many requests. Please wait before trying again.'),
    RECOVERY_PASSWORD_INVALID: l('استعمل 8 أحرف على الأقل، وبحد أقصى 72 بايت.', 'Utilisez au moins 8 caractères et au maximum 72 octets.', 'Use at least 8 characters and at most 72 bytes.')
  };
  async function submit(event) {
    event.preventDefault(); if (done || badLink) return; setError('');
    if (reset && password !== confirmation) { setError('RECOVERY_MISMATCH'); return; }
    const active = attempt.begin(); if (!active) return; setBusy(true);
    try {
      await apiRequest('/account-recovery/' + (reset ? 'reset' : 'request'), { method: 'POST', token: '', signal: active.signal,
        body: reset ? { token, password, language: lang } : { email, language: lang } });
      if (!active.current()) return;
      if (reset) clearSession(active.token);
      setPassword(''); setConfirmation(''); setDone(true);
    } catch (e) { if (active.current() && e.name !== 'AbortError') setError(e.status === 429 ? 'RECOVERY_RATE_LIMITED' : Object.hasOwn(messages,e.data?.code) ? e.data.code : 'RECOVERY_FAILED'); }
    finally { if (active.finish()) setBusy(false); }
  }
  return <AuthScene recovery onBack={onBack} onSeller={onBecomeSupplier}>
    <h1>{reset ? l('كلمة مرور جديدة', 'Nouveau mot de passe', 'New password') : l('\u0627\u0633\u062a\u0639\u0627\u062f\u0629 \u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631', 'Mot de passe oubli\u00e9', 'Reset password')}</h1>
    {done ? <Notice>{reset
      ? l('تم تغيير كلمة المرور وإلغاء الجلسات السابقة. سجّل الدخول من جديد.', 'Mot de passe modifié et anciennes sessions révoquées. Reconnectez-vous.', 'Your password was changed and previous sessions were revoked. Sign in again.')
      : l('إذا كان الحساب مؤهلاً، ستصلك تعليمات الاسترجاع. تحقق من بريدك والرسائل غير المرغوب فيها.', 'Si le compte est éligible, vous recevrez les instructions. Vérifiez votre boîte mail et les indésirables.', 'If the account is eligible, recovery instructions will be sent. Check your inbox and spam folder.')}</Notice>
      : badLink ? <Notice error>{messages.RECOVERY_LINK_INVALID}</Notice> : <form onSubmit={submit} aria-busy={busy}>
        <p className="auth-intro">{reset ? l('اختر كلمة مرور جديدة لحسابك.', 'Choisissez un nouveau mot de passe.', 'Choose a new password for your account.') : l('\u0623\u062f\u062e\u0644 \u0628\u0631\u064a\u062f\u0643 \u0644\u0637\u0644\u0628 \u0631\u0627\u0628\u0637 \u0635\u0627\u0644\u062d \u0644\u0645\u062f\u0629 15 \u062f\u0642\u064a\u0642\u0629 \u0648\u064a\u0633\u062a\u0639\u0645\u0644 \u0645\u0631\u0629 \u0648\u0627\u062d\u062f\u0629.', 'Saisissez votre e-mail pour demander un lien valable 15 minutes et utilisable une seule fois.', 'Enter your email to request a single-use link valid for 15 minutes.')}</p>
        {reset ? <>
          <Field label={l('كلمة المرور الجديدة', 'Nouveau mot de passe', 'New password')} type="password" name="newPassword" autoComplete="new-password" dir="ltr" required minLength={8} value={password} onChange={e => setPassword(e.target.value)} />
          <Field label={l('تأكيد كلمة المرور', 'Confirmer le mot de passe', 'Confirm password')} type="password" name="confirmPassword" autoComplete="new-password" dir="ltr" required minLength={8} value={confirmation} onChange={e => setConfirmation(e.target.value)} />
        </> : <Field label={l('البريد الإلكتروني', 'Adresse e-mail', 'Email address')} type="email" name="email" placeholder="name@company.ma" autoComplete="email" autoCapitalize="none" spellCheck={false} dir="ltr" required maxLength={254} value={email} onChange={e => setEmail(e.target.value)} />}
        <Notice error>{error ? messages[error] : null}</Notice>
        <button className="primary auth-submit" disabled={busy}>{busy ? l('جاري المعالجة…', 'Traitement…', 'Working…') : reset ? l('حفظ كلمة المرور', 'Enregistrer le mot de passe', 'Save password') : l('طلب رابط الاسترجاع', 'Demander un lien', 'Request recovery link')}</button>
      </form>}
    {reset && !done && <button type="button" onClick={onRequest}>{l('طلب رابط جديد', 'Demander un nouveau lien', 'Request a new link')}</button>}
    <div className="auth-create"><button type="button" onClick={onLogin}>{l('العودة للدخول', 'Retour à la connexion', 'Back to sign in')}</button></div>
  </AuthScene>;
}
