import BrandHomeLink from '../common/BrandHomeLink';
import LanguageSwitch from '../../i18n/LanguageSwitch';
import { useLabels } from '../../i18n/useLabels';
import '../../styles/atlas-auth.css';

export default function AuthScene({ children, onBack, seller, registration = false, login = false, recovery = false }) {
  const l = useLabels();
  return <div className={'atlas-auth' + (registration ? ' auth-registration' : '') + (login ? ' atlas-auth-login' : '') + (recovery ? ' atlas-auth-recovery' : '')}>
    <main className="auth-stage" id="auth-main">
      <header className="auth-header">
        <BrandHomeLink className="auth-brand" aria-label={l('Jomla.ma — العودة إلى الموقع', 'Jomla.ma — Retour au site')}><span className="auth-brand-mark">ج</span><strong dir="ltr">jomla<span>.</span><small>ma</small></strong></BrandHomeLink>
        <nav aria-label={l('اللغة والعودة للموقع', 'Langue et retour au site')}><LanguageSwitch /><button type="button" onClick={onBack}>{login?l('العودة للمتجر','Retour à la boutique','Back to store'):l('العودة إلى الموقع', 'Retour au site','Back to store')}</button></nav>
      </header>
      <section className="auth-card">{children}</section>
      {seller && <aside className="auth-seller">{seller}</aside>}
    </main>
  </div>;
}
