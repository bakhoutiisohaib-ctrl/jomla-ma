import { useLabels } from '../../i18n/useLabels';
import { MarketIcon } from './MarketLayout';
import AtlasDialog from './AtlasDialog';
import { useEffect, useState } from 'react';
import { apiRequest } from '../../api/config';

// Public category illustrations owned by this project, not cached supplier media.
const categoryIllustrations = {
  'المنزل': '/atlas-category-home.svg',
  'صناعة تقليدية': '/atlas-category-craft.svg',
  'نسيج': '/atlas-category-textile.svg'
};

export function HomeIntroduction({ user, onSupplier, onSourcing }) {
  const l = useLabels();
  const [appComing,setAppComing]=useState(false);
  const supplier = ['supplier', 'staff'].includes(user?.role);
  const appName=l('تطبيق Jomla','Appli Jomla','Jomla App');
  return <section className="atlas-home-intro" aria-labelledby="home-title">
    <div className="atlas-home-story">
      <div className="atlas-home-copy">
        <div className="atlas-eyebrow">{l('جملة مغربية. فرص أقرب.', 'LE GROS, PLUS PROCHE.','MOROCCAN WHOLESALE.')}</div>
        <h1 id="home-title">{l('منتجات لتجارتك،', 'Le gros,','Wholesale products,')} <em>{l('وموردون أقرب إليك.', 'plus proche.','closer suppliers.')}</em></h1>
        <p>{l('اكتشف المنتجات واطلب عرضاً يناسب احتياجك.', 'Découvrez les produits et demandez votre devis.','Discover products and ask suppliers for tailored quotes.')}</p>
        <div className="atlas-home-actions">
          <a className="button-link primary" href="#market-main">{l('تصفح المنتجات', 'Explorer les produits','Explore products')+' ↗'}</a>
          <button className="atlas-home-app" type="button" aria-label={appName+' · Android / iOS · '+l('قريباً','Bientôt','Coming soon')} onClick={()=>setAppComing(true)}>
            <svg className="atlas-home-download" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/></svg>
            <span>{appName}</span><span className="atlas-home-platforms" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5.5 5.3 3 4.4 3.6l1.7 2.6A8.5 8.5 0 0 1 12 5.3c2.1 0 4.1.5 5.9 1.5l1.7-2.6.9.6-1.7 2.5A7.2 7.2 0 0 1 21 13H3a7.2 7.2 0 0 1 4-7.5zM6.5 9a1 1 0 1 0 0 2 1 1 0 0 0 0-2zm11 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM4 14h16v3.5c0 1.5-1 2.5-2.5 2.5h-1v2h-2v-2h-5v2h-2v-2h-1C5 20 4 19 4 17.5z"/></svg>
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M17.3 12.5c0-2 1.6-3 1.7-3.1a4 4 0 0 0-3.1-1.7c-1.3-.1-2.6.8-3.3.8-.7 0-1.7-.8-2.8-.8-1.4 0-2.6.8-3.3 1.9-1.4 2.3-.4 5.6 1 7.6.7 1 1.4 2 2.4 2 .9 0 1.3-.6 2.6-.6 1.2 0 1.6.6 2.7.5 1.1 0 1.8-1 2.4-1.9.7-1 1-1.9 1.1-2a4 4 0 0 1-1.4-2.7zM15.1 6.6c.6-.8 1.1-1.8 1-2.9-1 .1-2.1.8-2.8 1.6-.6.7-1.1 1.7-1 2.6 1.1.1 2.1-.5 2.8-1.3z"/></svg>
            </span>
          </button>
          <button className="atlas-home-sourcing" type="button" onClick={onSourcing}>{l('طلب توريد خاص', 'Demande spéciale','Sourcing request')}</button>
        </div>
        <small className="atlas-home-note">{l('✓ تصفح دون حساب · توثيق الموردين اختياري · تفاوض مباشر مع الموردين','✓ Accès sans compte · Vérification facultative · Contact direct','✓ Browse freely · Optional verification · Direct negotiation')}</small>
      </div>
      <figure className="atlas-home-scene">
        <img src="/atlas-trade-home.webp" alt={l('صورة توضيحية للمغرب', 'Illustration du Maroc','Illustrative Moroccan scene')} />
        <figcaption>{l('صورة توضيحية للمغرب', 'Illustrative Moroccan scene','Illustrative Moroccan scene')}</figcaption>
      </figure>
    </div>
    <aside className="atlas-home-supplier" aria-labelledby="home-supplier-title">
      <span className="atlas-home-promo-icon" aria-hidden="true">⌂</span>
      <div><h2 id="home-supplier-title">{supplier ? l('مساحة المورد', 'Espace fournisseur','Supplier workspace') : user ? l('مساحتك التجارية', 'Votre espace', 'Your workspace') : l('أنت مورد؟', 'Fournisseur ?','Are you a supplier?')}</h2>
        <p>{user&&!supplier?l('تابع طلباتك وعروض الأسعار ومحادثاتك مع الموردين من مساحة واحدة.','Suivez vos demandes, devis et échanges avec les fournisseurs.','Track your requests, quotes and supplier conversations.'):l('ابدأ بعرض منتجاتك واحفظ مسوداتك، ثم تابع طلبات التجار من مساحة واحدة.', 'Présentez vos produits, sauvegardez vos brouillons et suivez les devis.','Show your products, save drafts and manage quote requests.')}</p>
        <small>{l('أسعار الكميات · تواصل مباشر · متاجر مورّدين', 'Tarifs dégressifs · Contact direct · Boutiques','Volume pricing · Direct enquiries · Supplier stores')}</small></div>
      <button type="button" className="primary" onClick={onSupplier}>{supplier ? l('فتح مساحتي', 'Mon espace','My workspace') : user ? l('فتح مساحتي', 'Mon espace','My workspace') : l('إنشاء حساب مورد', 'Créer un compte','Create supplier account')}{' ↗'}</button>
    </aside>
    {appComing&&<AtlasDialog variant="app-coming" title={l('تطبيق Jomla قريباً','L’application Jomla arrive bientôt','Jomla app — coming soon')} subtitle="" closeIcon onClose={()=>setAppComing(false)}>
      <p>{l('نخطط لتطبيق Android وiOS مستقبلاً. لا يوجد رابط تنزيل أو تطبيق منشور حالياً. يمكنك استعمال الموقع من المتصفح.','Les applications Android et iOS sont prévues. Aucun téléchargement disponible pour le moment. Utilisez le site dans le navigateur.','Android and iOS apps are planned. No app download is currently available. Browse the website instead.')}</p>
      <div className="app-coming-badges"><span>Android · {l('قريباً','Bientôt','Soon')}</span><span>iOS · {l('قريباً','Bientôt','Soon')}</span></div>
      <button type="button" className="primary" onClick={()=>setAppComing(false)}>{l('حسناً','D’accord','OK')}</button>
    </AtlasDialog>}
  </section>;
}

const CATEGORY_LIMIT = 12;
function parseDirectory(response, page) {
  const { data, pagination } = response || {};
  if (!Array.isArray(data) || data.length > CATEGORY_LIMIT ||
      !data.every(item => typeof item?.category === 'string' && item.category.trim() === item.category &&
        item.category.length > 0 && [...item.category].length <= 100 && Number.isSafeInteger(item.count) && item.count > 0) ||
      new Set(data.map(item => item.category)).size !== data.length ||
      pagination?.page !== page || pagination.limit !== CATEGORY_LIMIT ||
      !Number.isSafeInteger(pagination.total) || pagination.total < 0 ||
      pagination.pages !== Math.ceil(pagination.total / CATEGORY_LIMIT) ||
      pagination.hasNextPage !== (page < pagination.pages) || pagination.hasPrevPage !== (page > 1) ||
      data.length !== Math.min(CATEGORY_LIMIT, Math.max(0, pagination.total - (page - 1) * CATEGORY_LIMIT))) {
    throw new Error('Invalid category directory');
  }
  return { data, pagination };
}

// The parent keys this component by activity, so previous activity state is
// never displayed during a transition. Page navigation is independent of products.
export function HomeCategories({ businessType = '', taxonomyPath = '', supplierTrust = '', selected, exact, onSelect }) {
  const l = useLabels();
  const [page, setPage] = useState(1), [retry, setRetry] = useState(0);
  const [result, setResult] = useState(null), [failed, setFailed] = useState(false);
  const loading = !result && !failed;
  useEffect(() => {
    const controller = new AbortController();
    setResult(null); setFailed(false);
    const params = new URLSearchParams({ page: String(page), limit: String(CATEGORY_LIMIT) });
    if (businessType) params.set('businessType', businessType);
    if (taxonomyPath) params.set('taxonomyPath', taxonomyPath);
    if (supplierTrust) params.set('supplierTrust', supplierTrust);
    apiRequest('/products/categories?' + params.toString(), { token: '', cache: 'no-store', signal: controller.signal })
      .then(response => {
        if (controller.signal.aborted) return;
        const next = parseDirectory(response, page);
        // A page can disappear when the catalog changes between requests.
        if (page > 1 && page > next.pagination.pages) { setPage(1); return; }
        setResult(next);
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [businessType, taxonomyPath, supplierTrust, page, retry]);
  const changePage = value => { setResult(null); setFailed(false); setPage(value); };
  const categories = result?.data || [];
  const hasSelected = exact && categories.some(item => item.category === selected);
  return <section className="atlas-home-categories" aria-labelledby="home-categories-title" aria-busy={loading}>
    <h2 id="home-categories-title">{l('فئات الموردين المسجلة', 'Catégories déclarées par les fournisseurs', 'Supplier-entered categories')}</h2>
    <div className="atlas-home-category-list" aria-label={l('فئات الكتالوج', 'Catégories du catalogue', 'Catalog categories')}>
      <button type="button" aria-label={l('كل الفئات', 'Toutes les catégories', 'All categories')} aria-pressed={!selected} onClick={() => onSelect('')}>
        <span className="atlas-home-category-art atlas-home-category-all"><MarketIcon name="grid" /></span>
        <span>{l('الكل', 'Tout', 'All')}</span>
      </button>
      {categories.map(({category, count}) => <button type="button" key={category} aria-label={category} title={count + ' ' + l('منتج في الكتالوج', 'produit(s) au catalogue', 'catalog product(s)')} aria-pressed={Boolean(exact && selected === category)} onClick={() => onSelect(category)}>
        <span className="atlas-home-category-art"><MarketIcon name="package" />{Object.prototype.hasOwnProperty.call(categoryIllustrations, category)
          && <img src={categoryIllustrations[category]} alt="" width="70" height="64" />}</span>
        <span>{category}</span><small className="atlas-category-count">{count}</small>
      </button>)}
    </div>
    <div className="atlas-category-feedback" aria-live="polite">
      {loading && <span>{l('جاري تحميل الفئات…', 'Chargement des catégories…', 'Loading categories…')}</span>}
      {failed && <><span>{l('تعذر تحميل دليل الفئات.', 'Impossible de charger les catégories.', 'Unable to load categories.')}</span><button type="button" onClick={() => { setFailed(false); setRetry(n => n + 1); }}>{l('إعادة تحميل الفئات', 'Recharger les catégories', 'Reload categories')}</button></>}
      {result && !categories.length && <span>{l('لا توجد فئات منشورة لهذا الاختيار حالياً.', 'Aucune catégorie publiée pour ce choix actuellement.', 'No published categories for this selection currently.')}</span>}
      {result && categories.length > 0 && <span>{l('الأعداد من الكتالوج، وليس نتائج البحث الحالي.', 'Les nombres concernent le catalogue, pas la recherche en cours.', 'Counts are from the catalog, not current search results.')}</span>}
      {selected && !hasSelected && <span>{l('الفئة المفلترة', 'Catégorie filtrée', 'Filtered category')}: {selected}</span>}
    </div>
    {(page > 1 || result?.pagination.hasNextPage) && <nav className="atlas-category-pager" aria-label={l('صفحات الفئات', 'Pages de catégories', 'Category pages')}>
      <button type="button" disabled={loading || page <= 1} onClick={() => changePage(page - 1)}>{l('الفئات السابقة', 'Catégories précédentes', 'Previous categories')}</button>
      <span>{page} / {result?.pagination.pages || '…'}</span>
      <button type="button" disabled={loading || !result?.pagination.hasNextPage} onClick={() => changePage(page + 1)}>{l('فئات أخرى', 'Autres catégories', 'More categories')}</button>
    </nav>}
  </section>;
}
