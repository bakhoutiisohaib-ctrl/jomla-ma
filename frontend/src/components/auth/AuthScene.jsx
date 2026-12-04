import BrandHomeLink from '../common/BrandHomeLink';
import LanguageSwitch from '../../i18n/LanguageSwitch';
import { useLabels } from '../../i18n/useLabels';
import '../../styles/atlas-auth.css';

export default function AuthScene({ children, onBack, seller, onSeller, registration = false, login = false, recovery = false }) {
  const l = useLabels();
  return <div className={'atlas-auth' + (registration ? ' auth-registration' : '') + (login ? ' atlas-auth-login' : '') + (recovery ? ' atlas-auth-recovery' : '')}>
    <main className="auth-stage" id="auth-main">
      <header className="auth-header">
        <BrandHomeLink className="auth-brand" aria-label={l('Jomla.ma — العودة إلى الموقع', 'Jomla.ma — Retour au site')}><span className="auth-brand-mark">ج</span><strong dir="ltr">jomla<span>.</span><small>ma</small></strong></BrandHomeLink>
        <nav aria-label={l('اللغة والعودة للموقع', 'Langue et retour au site')}><LanguageSwitch compact /><button type="button" onClick={onBack}>{login?l('العودة للمتجر','Retour à la boutique','Back to store'):l('العودة إلى الموقع', 'Retour au site','Back to store')}</button></nav>
      </header>
      <section className="auth-card">{children}</section>
            {(seller||onSeller) && <aside className="auth-seller">{seller||<>
        <div><strong>{l('\u0628\u0648\u0627\u0628\u0629 \u0627\u0644\u0645\u0648\u0631\u062f\u064a\u0646 \u0648\u0623\u0635\u062d\u0627\u0628 \u0627\u0644\u0645\u062a\u0627\u062c\u0631','Portail Fournisseurs & Boutiques','Supplier & Store Portal')}</strong><span>{l('\u0641\u0636\u0627\u0621 \u0645\u062e\u0635\u0635 \u0644\u0625\u062f\u0627\u0631\u0629 \u0645\u062a\u062c\u0631\u0643','Espace d\u00e9di\u00e9 pour g\u00e9rer votre boutique','Dedicated studio to manage your store')}</span></div>
        <button type="button" className="auth-seller-cta" onClick={onSeller}>{l('\u0641\u0636\u0627\u0621 \u0627\u0644\u0628\u0627\u0626\u0639','Espace vendeur','Seller Portal')}</button>
      </>}</aside>}
    </main>
  </div>;
}
