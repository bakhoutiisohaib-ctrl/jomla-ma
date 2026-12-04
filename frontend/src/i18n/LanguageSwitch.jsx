import { useTranslation } from './LanguageContext';
export default function LanguageSwitch({ compact = false } = {}) {
  const { lang, setLang } = useTranslation();
  const select = <select className="atlas-language-select" aria-label={lang === 'ar' ? 'لغة الواجهة' : lang === 'fr' ? 'Langue de l’interface' : 'Interface language'} value={lang} onChange={event => setLang(event.target.value)}>
    <option value="ar" lang="ar">العربية</option>
    <option value="fr" lang="fr">Français</option>
    <option value="en" lang="en">English</option>
  </select>;
  if (!compact) return select;
  return <label className="atlas-lang-selector">
    <span className="atlas-lang-globe" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><circle cx="16" cy="16" r="13.1"/><path d="M2.9 16h26.2M16 2.9c-4 3.4-6.2 7.8-6.2 13.1S12 25.7 16 29.1M16 2.9c4 3.4 6.2 7.8 6.2 13.1S20 25.7 16 29.1"/></svg><span className="atlas-lang-code" dir="ltr">{lang.toUpperCase()}</span></span>
    <span className="atlas-lang-chevron" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m4 6 4 4 4-4"/></svg></span>
    {select}
  </label>;
}
