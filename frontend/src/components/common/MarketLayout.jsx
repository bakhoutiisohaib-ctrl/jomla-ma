import LanguageSwitch from '../../i18n/LanguageSwitch';
import AtlasDialog from './AtlasDialog';
import { useEffect, useRef, useState } from 'react';
import { Link, navigate } from '../../navigation';
import { apiRequest } from '../../api/config';
import { getSessionToken, useSessionToken } from '../../api/session';
import { useLabels } from '../../i18n/useLabels';
import { useQuoteCart } from '../cart/QuoteCartContext';
import { useFavorites } from '../favorites/FavoritesContext';
import '../../styles/atlas-favorites.css';
import '../../styles/atlas-cart.css';
import '../../styles/atlas-mobile-nav.css';
import '../../styles/atlas-market-shell.css';

export function MarketIcon({ name, ...props }) {
  const paths = { search: 'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
    mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11v1a7 7 0 0 0 14 0v-1M12 19v3M9 22h6',
    camera: 'M3 7h4l2-3h6l2 3h4v14H3zM16 14a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
    bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',
    grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    store: 'M3 10h18L19 3H5zM5 10v11h14V10M9 21v-7h6v7',
    user: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-2a8 8 0 0 1 16 0v2',
    heart: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l8.9 8.9 8.8-8.9a5.5 5.5 0 0 0 0-7.8', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
    farm: 'M12 22V9M12 15C5 15 3 11 3 6c6 0 9 3 9 9M12 11c0-6 3-9 9-9 0 6-3 9-9 9M5 22h14', pottery: 'M8 3h8M9 3v4c0 2-6 4-6 8 0 4 4 7 9 7s9-3 9-7c0-4-6-6-6-8V3M4 13h16M5 18h14',
    factory: 'M3 21V10l6 4V8l6 4V3h4l2 18zM6 18h2m3 0h2m4 0h2', ship: 'M3 14l9-4 9 4-3 6H6zM8 11V6h8v5M12 6V3M2 22h20', truck: 'M3 5h12v12H3zM15 9h4l3 4v4h-7M7 20a2 2 0 1 1 0-4 2 2 0 0 1 0 4M18 20a2 2 0 1 1 0-4 2 2 0 0 1 0 4', warehouse: 'M3 9l9-6 9 6v12H3zM7 21V11h10v10M7 15h10M7 18h10', package: 'm3 7 9-5 9 5v10l-9 5-9-5zm0 0 9 5 9-5M12 12v10M8 4l9 5v5',
    message: 'M4 3h16v14H9l-5 4zM8 7h8M8 11h6',
    menu: 'M4 6h16M4 12h16M4 18h16', logout: 'M10 4H4v16h6M10 12h11m-4-4 4 4-4 4', arrow: 'M5 12h14m-6-6 6 6-6 6', filter: 'M4 6h16M7 12h10M10 18h4' };
  return <svg {...props} className="atlas-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name] || paths.grid} /></svg>;
}

function ReferenceMenuIcon({name}) {
  return <svg className="atlas-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name==='menu'?2:name==='home'||name==='logout'?1.9:name==='cart'||name==='user'?1.8:1.85} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {name==='home'?<><path d="m3 10 9-7 9 7v10H3V10Z"/><path d="M9 20v-7h6v7"/></>:
    name==='cart'?<><path d="M2.5 4h2l2.1 11h12.9l2.1-8H5.3"/><circle cx="9" cy="20" r="1"/><circle cx="18" cy="20" r="1"/><path d="M10 10h7"/></>:
    name==='user'?<><circle cx="12" cy="8" r="3.8"/><path d="M4.5 21v-2.1a5.9 5.9 0 0 1 5.9-5.9h3.2a5.9 5.9 0 0 1 5.9 5.9V21"/></>:
    name==='logout'?<path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M14 16l4-4-4-4M18 12H8"/>:
    name==='menu'?<path d="M4 7h16M4 12h16M4 17h16"/>:
    <><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></>}
  </svg>;
}
export function NotificationBell({ user, onAccount }) {
  const token = useSessionToken(), l = useLabels();
  const owner = token && user ? token + ':' + (user._id || user.id) : '';
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!owner) return;
    let active = true, generation = 0, controller;
    async function load() {
      const request = ++generation;
      controller?.abort();
      if (document.visibilityState === 'hidden') return;
      controller = new AbortController();
      try {
        const data = await apiRequest('/notifications', { token, signal: controller.signal, cache: 'no-store' });
        if (active && request === generation && token === getSessionToken()) setResult({ owner,
          count: Number.isSafeInteger(data.unreadCount) && data.unreadCount >= 0 ? data.unreadCount : null });
      } catch (error) {
        if (active && request === generation && error.name !== 'AbortError') setResult({ owner, count: null });
      }
    }
    load();
    const timer = setInterval(load, 30000);
    document.addEventListener('visibilitychange', load); window.addEventListener('focus', load);
    return () => { active = false; generation++; controller?.abort(); clearInterval(timer);
      document.removeEventListener('visibilitychange', load); window.removeEventListener('focus', load); };
  }, [owner, token]);
  if (!owner) return null;
  const count = result?.owner === owner ? result.count : null;
  const description = count == null ? l('تعذر تأكيد العدد حالياً', 'Nombre non confirmé actuellement') : count === 0
    ? l('لا توجد إشعارات جديدة', 'Aucune nouvelle notification') : l(count + ' غير مقروءة', count + ' non lue(s)', count + ' unread');
  return <details className="atlas-notifications" key={owner}>
    <summary aria-label={l('الإشعارات', 'Notifications') + ': ' + description}><MarketIcon name="bell" />
      {count > 0 && <span className="atlas-unread" aria-hidden="true">{count > 99 ? '99+' : count}</span>}
    </summary>
    <div className="atlas-notification-panel"><strong>{l('الإشعارات', 'Notifications')}</strong><p>{description}</p>
      <p>{l('افتح قسم الإشعارات في مساحتك لقراءتها وإدارتها.', 'Ouvrez la rubrique Notifications dans votre espace pour les lire et les gérer.')}</p>
      <button type="button" onClick={onAccount}>{l('فتح مساحة الحساب', 'Ouvrir l’espace du compte')}</button>
    </div>
  </details>;
}

export default function MarketLayout({ children, page, user, query = '', onQueryChange, onSearch, loading,
  onAccount, onLogout, onLogin, onRegister, onSourcing, imageControl, voiceControl }) {
  const l = useLabels(), cart = useQuoteCart(), favorites = useFavorites();
  const more = useRef(null), mobileMore = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMore = () => setMenuOpen(false);
  const openMore = event => { event.currentTarget.focus(); setMenuOpen(true); };
  const menuText = (icon, title, hint) => <>
    <span className="atlas-more-icon"><ReferenceMenuIcon name={icon}/></span>
    <span className="atlas-more-text"><strong>{title}</strong><small aria-hidden="true">{hint}</small></span>
    <span className="atlas-more-chevron" aria-hidden="true">‹</span>
  </>;
  // Profile hydration is not a navigation or session change. Keep the menu
  // open while account details arrive, but close it on a real session change.
  const sessionToken = useSessionToken();
  useEffect(() => { setMenuOpen(false); }, [page, sessionToken]);
  useEffect(() => {
    if (!menuOpen) return;
    const outside = event => {
      const dialog=event.target.closest?.('.atlas-trade-dialog');
      if (!more.current?.contains(event.target) && !mobileMore.current?.contains(event.target) && !dialog?.querySelector('.atlas-more-links')) closeMore();
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [menuOpen]);
  return <div className="atlas-public" data-page={page}>
    <a className="atlas-skip" href="#market-main">{l('تجاوز إلى المحتوى', 'Aller au contenu')}</a>
    <header className="atlas-header"><div className="atlas-header-inner">
      <Link to="/" className="atlas-brand" aria-label="Jomla.ma"><span className="atlas-brand-mark">ج</span><strong dir="ltr">jomla<span>.</span><small>ma</small><span className="atlas-brand-subtitle" dir="rtl">{l('سوق الجملة المغربي','Marché de gros marocain','Moroccan wholesale')}</span></strong></Link>
      <form className="atlas-search" onSubmit={onSearch} role="search">{imageControl}
        <label className="atlas-sr" htmlFor="market-query">{l('البحث في الكتالوج', 'Rechercher dans le catalogue')}</label>
        <input id="market-query" maxLength={120} placeholder={l('ما الذي تبحث عنه بالجملة؟', 'Que cherchez-vous en gros ?')} value={query} onChange={event => onQueryChange?.(event.target.value)} />
        {voiceControl}<button className="primary atlas-search-submit" disabled={loading} aria-label={l('ابحث','Rechercher','Search')}><MarketIcon name="search"/><span>{l('ابحث','Rechercher','Search')}</span></button>
      </form>
      <nav className="atlas-account" aria-label={l('الحساب واللغة', 'Compte et langue')}>
        <div className="atlas-more" ref={more}>
          <button type="button" className="atlas-more-trigger" aria-expanded={menuOpen} aria-haspopup="dialog" aria-controls={menuOpen?"market-more-links":undefined} aria-label={l('المزيد', 'Plus', 'More')} onClick={openMore}>
            <ReferenceMenuIcon name="menu" /><span>{l('المزيد', 'Plus', 'More')}</span>
          </button>
        </div>
        {cart && <Link to="/cart" className="atlas-cart-link" aria-label={l('سلة طلبات العروض', 'Sélection de devis','Quote selection') + ' (' + cart.items.length + ')'}><ReferenceMenuIcon name="cart" /><span className="atlas-cart-count">{cart.items.length}</span><span className="atlas-cart-label">{l('سلة العروض', 'Sélection de devis','Quote selection')}</span></Link>}
        <LanguageSwitch compact />
        {user ? <><NotificationBell user={user} onAccount={onAccount} /><button className="atlas-account-action" onClick={onAccount} aria-label={l('حسابي', 'Mon compte','My account')}><ReferenceMenuIcon name="user" /><span>{l('حسابي', 'Mon compte','My account')}</span></button><button className="atlas-account-action atlas-account-logout" onClick={onLogout} aria-label={l('الخروج', 'Déconnexion','Sign out')}><ReferenceMenuIcon name="logout" /><span>{l('الخروج', 'Déconnexion','Sign out')}</span></button></> : <>
          <button className="atlas-account-action" onClick={onLogin} aria-label={l('تسجيل الدخول', 'Connexion','Sign in')}><MarketIcon name="user" /><span>{l('تسجيل الدخول', 'Connexion','Sign in')}</span></button><button className="atlas-register" aria-label={l('سجل كمورد','Devenir Fournisseur','Become a supplier')} onClick={onRegister}>{l('سجل كمورد','Devenir fournisseur','Become a supplier')}</button></>}
      </nav>
    </div></header>
    {menuOpen && <AtlasDialog title={l('المزيد','Plus','More')} subtitle={l('تصفح الأقسام الأخرى من هنا','Accédez aux autres sections','Find other sections here')} closeIcon onClose={closeMore}>
      <nav id="market-more-links" className="atlas-more-links" aria-label={l('التنقل العام','Navigation du marché','Market navigation')}>
        <Link to="/" aria-current={page === 'home' ? 'page' : undefined} onClick={closeMore}>{menuText('home',l('كل المنتجات','Tous les produits','All products'),l('عودة إلى عرض السلع والفئات','Catalogue et catégories','Browse catalog and categories'))}</Link>
        <Link to="/opportunities" aria-current={['opportunities','opportunity'].includes(page) ? 'page' : undefined} onClick={closeMore}>{menuText('cart',l('فرص الجملة','Opportunités','Wholesale deals'),l('عروض الجملة والأسعار حسب الكميات','Offres en gros et quantités','Wholesale deals and quantity offers'))}</Link>
        <Link to="/stores" aria-current={['stores','store'].includes(page) ? 'page' : undefined} onClick={closeMore}>{menuText('menu',l('المتاجر','Boutiques','Stores'),l('استكشاف متاجر الموردين','Découvrir les boutiques','Explore supplier storefronts'))}</Link>
        <button type="button" onClick={() => { closeMore(); onSourcing(); }}>{menuText('search',l('طلب توريد خاص','Demande spéciale','Sourcing request'),l('لم تجد المنتج؟ اطلب توريده','Produit introuvable ? Faites une demande','Cannot find a product? Request sourcing'))}</button>
      </nav>
    </AtlasDialog>}
    {favorites?.message && <div className="container atlas-favorite-notice" role="status"><p>{favorites.message === 'limit' ? l('بلغت الحد الأقصى للمفضلة. أزل منتجاً قبل إضافة آخر.', 'Limite des favoris atteinte.', 'Favorites limit reached.') : l('تعذر تأكيد الحفظ. أعد تحميل المفضلة للتحقق.', 'Enregistrement non confirmé. Rechargez vos favoris.', 'Save not confirmed. Reload favorites to verify.')}</p><button onClick={() => { favorites.dismiss(); favorites.refresh(); }}>{l('إعادة التحميل', 'Recharger', 'Reload')}</button></div>}
    {children}
    <footer className="atlas-footer atlas-reference-footer">
      <div className="atlas-footer-flex">
        <div className="atlas-footer-copy">
          <Link to="/" className="atlas-footer-brand"><strong dir="ltr">jomla.ma</strong></Link>
          <p>{l('سلة لجمع طلبات عروض الأسعار، وليست سلة أداء أو دفع.','Sélection de demandes de devis, sans paiement.','A selection for RFQs, not a payment cart.')}</p>
        </div>
        <div className="atlas-footer-utilities">
          <Link to="/favorites" aria-current={page === 'favorites' ? 'page' : undefined}><MarketIcon name="heart"/>{l('المفضلة','Favoris','Favorites')}</Link>
          {user ? <button type="button" className="atlas-footer-logout" onClick={() => {onLogout();}}><MarketIcon name="logout"/>{l('خروج','Déconnexion','Sign out')}</button> : <button type="button" className="atlas-footer-register" onClick={() => {onRegister();}}><MarketIcon name="store"/>{l('سجل كمورد','Devenir Fournisseur','Become a supplier')}</button>}
        </div>
        <button type="button" className="atlas-footer-moderation" onClick={() => navigate('/admin')}>{l('الإشراف', 'Modération','Moderation')}</button>
      </div>
    </footer>
    <nav className="atlas-mobile-nav" aria-label={l('تنقل الهاتف', 'Navigation mobile', 'Mobile navigation')}>
      <Link to="/" aria-current={page === 'home' ? 'page' : undefined}><ReferenceMenuIcon name="home"/><small>{l('كل المنتجات','Tous les produits','All products')}</small></Link>
      <Link to="/cart" aria-current={page === 'cart' ? 'page' : undefined}><ReferenceMenuIcon name="cart"/><small>{l('سلة العروض','Sélection de devis','Quote selection')} ({cart?.items.length || 0})</small></Link>
      <button type="button" onClick={user ? onAccount : onLogin}><ReferenceMenuIcon name="user"/><small>{l('حسابي','Mon compte','My account')}</small></button>
      <button type="button" ref={mobileMore} aria-expanded={menuOpen} aria-haspopup="dialog" aria-controls={menuOpen?"market-more-links":undefined} onClick={openMore}><ReferenceMenuIcon name="menu"/><small>{l('المزيد','Plus','More')}</small></button>
    </nav>
  </div>;
}
