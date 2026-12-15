import { useRef, useState } from 'react';
import { useLabels } from '../../../i18n/useLabels';
import LanguageSwitch from '../../../i18n/LanguageSwitch';
import { Link, storePath } from '../../../navigation';
import { low, availableStore } from './useOfficeBook';
import Icon from './OfficeIcon';
import '../../../styles/merchant-office.css';

export function officeTabs(l) {
  return [
    ['pos', l('البيع السريع', 'Vente rapide', 'Quick sale'), true],
    ['stock', l('المنتجات والمخزون', 'Produits et stock', 'Products and stock'), true],
    ['documents', l('الطلبات والوثائق', 'Commandes et documents', 'Orders and documents'), true],
    ['clients', l('الزبائن والكريدي', 'Clients et créances', 'Customers and credit'), true],
    ['accounts', l('الأرباح والإحصائيات', 'Résultats et statistiques', 'Profit and statistics'), true]
  ];
}
const sections = [
  ['overview', 'layout-grid'], ['pos', 'scan-line'],
  ['stock', 'boxes', 'products', 'drafts', 'add', 'jobs', 'wholesale'],
  ['documents', 'box', 'trades'],
  ['direct', 'message-square-text', 'rfq', 'sourcing', 'notifications'],
  ['clients', 'users'], ['accounts', 'receipt'],
  ['organization', 'settings', 'stores', 'verification', 'reviews']
];
function sectionKeys([key, , ...rest]) { return [key, ...rest]; }
export function OfficeSubnav({ tab, tabs, onTab }) {
  const group = sections.find(row => sectionKeys(row).includes(tab));
  if (!group || group.length < 3) return null;
  return <nav className="mo mo-tabs">{sectionKeys(group).map(id => {
    const row = tabs.find(([key,,allowed]) => id === key && allowed);
    return row && <button type="button" key={id} aria-pressed={tab === id} onClick={() => onTab(id)}>{row[1]}</button>;
  })}</nav>;
}

export function StoreLink({ stores, onTab, compact = false }) {
  const l = useLabels();
  const store = availableStore(stores);
  const label = store ? l('زيارة متجري','Voir ma boutique','View my store') : l('إدارة متجري','Gérer ma boutique','Manage my store');
  const inside = <><Icon name={compact ? 'globe' : 'eye'} size={16}/><span>{label}{compact && store && <small>{store.name}</small>}</span><Icon name="arrow-up-left" size={14}/></>;
  return store ? <Link className="mo-visit" to={storePath(store._id)}>{inside}</Link>
    : <button type="button" className="mo-visit" onClick={() => onTab('stores')}>{inside}</button>;
}

export default function OfficeFrame({ profile, tab, tabs, onTab, onLogout, unread, requestCount, messageCount,
  stores, book, onSearch, dark, setDark, children, locked }) {
  const l = useLabels();
  const drawer = useRef();
  const [account, setAccount] = useState(false);
  const [query, setQuery] = useState('');
  const term = query.trim().toLocaleLowerCase();
  const go = id => {
    if (drawer.current?.open) drawer.current.close();
    setQuery('');
    setAccount(false);
    onTab(id);
  };
  const labels = Object.fromEntries(tabs.filter(row => row[2]));
  const navLabels = { ...labels, overview: l('الرئيسية','Accueil','Home'), organization: l('الإعدادات','Paramètres','Settings'),
    direct: l('الرسائل وطلبات الثمن','Messages et demandes de prix','Messages and quote requests') };
  const aliases = { pos: 'POS', rfq: 'RFQ', sourcing: l('طلبات الشراء','Opportunités de sourcing','Sourcing opportunities') };
  const matches = term ? [
    ...Object.keys(labels).filter(id => [labels[id], navLabels[id], aliases[id]].join(' ').toLocaleLowerCase().includes(term))
      .map(id => [id, labels[id], () => go(id)]),
    ...(book?.products || []).filter(p => p.name?.toLocaleLowerCase().includes(term))
      .map(p => [p._id, p.name, () => { onSearch(p.name); go('stock'); }])
  ].slice(0, 7) : [];
  const alerts = book?.products.filter(low).length;
  const menu = l('أقسام المكتب','Menu du bureau','Office menu');
  const nav = <>
    <div className="mo-brand"><i><Icon name="cart" size={21}/></i><div><strong dir="ltr">Jomla<span>.ma</span></strong>
      <small>{l('المكتب التجاري الموحد','Bureau commercial','Merchant office')}</small></div></div>
    <nav aria-label={menu}>{sections.map(row => {
      const [id, icon] = row;
      if (!labels[id]) return null;
      const selected = sectionKeys(row).includes(tab);
      return <button type="button" key={id} onClick={() => go(id)} aria-pressed={selected}>
        <Icon name={icon}/><span>{navLabels[id]}</span>
        {id === 'stock' && alerts > 0 ? <em className="mo-warn">{alerts}</em> : selected ? <i/> : null}
      </button>;
    })}</nav>
    <footer><StoreLink compact stores={stores} onTab={go}/></footer>
  </>;
  const shortcut = (id, icon, title, count, action) =>
    <button className="mo-short" type="button" onClick={action || (() => go(id))} aria-label={title + (count > 0 ? ': ' + count : '')} title={title}>
      <Icon name={icon} size={16}/>{count > 0 && <b>{count > 99 ? '99+' : count}</b>}
    </button>;
  return <>
    <a className="supplier-skip" href="#supplier-main">{l('تجاوز إلى المحتوى','Aller au contenu','Skip to content')}</a>
    <aside className="mo mo-side">{nav}</aside>
    <dialog className="mo mo-side mo-drawer" aria-label={menu} ref={drawer}>
      <button className="mo-close" type="button" aria-label={l('إغلاق','Fermer','Close')} onClick={() => drawer.current.close()}><Icon name="x"/></button>{nav}
    </dialog>
    <header className="mo mo-header">
      <div className="mo-search-area">
        <button className="mo-short mo-menu" type="button" aria-label={menu} onClick={() => drawer.current.showModal()}><Icon name="menu"/></button>
        <div className="mo-find" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setQuery(''); }}>
          <Icon name="search" size={16}/>
          <input type="search" value={query} placeholder={l('بحث سريع…','Recherche rapide…','Quick search…')}
            aria-label={l('بحث عن منتج أو قسم','Rechercher un produit ou une rubrique','Find a product or section')}
            onChange={e => setQuery(e.target.value)} onKeyDown={e => {
              if (e.key === 'Escape') setQuery('');
              if (e.key === 'Enter' && matches.length) matches[0][2]();
            }}/>
          {term && <div className="mo-popup">{matches.length ? matches.map(([id, label, run]) =>
            <button type="button" key={id} onClick={run}>{label}</button>) : <small>{l('لا توجد نتائج','Aucun résultat','No results')}</small>}</div>}
        </div>
      </div>
      <div className="mo-tools">
        {shortcut('rfq', 'clipboard-list', l('طلبات جديدة','Nouvelles demandes','New requests'), requestCount)}
        {shortcut(messageCount > 0 ? 'notifications' : 'direct', 'message-square-text', l('الرسائل','Messages','Messages'), messageCount)}
        {shortcut(null, dark ? 'sun' : 'moon', dark ? l('الوضع الفاتح','Mode clair','Light mode') : l('الوضع الداكن','Mode sombre','Dark mode'), 0, () => setDark(!dark))}
        {shortcut('notifications','bell', l('الإشعارات','Notifications','Notifications'), unread)}
        <div className="mo-account" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setAccount(false); }}
          onKeyDown={e => { if (e.key === 'Escape') setAccount(false); }}>
          <button type="button" aria-expanded={account} onClick={() => setAccount(!account)} aria-label={l('الحساب واللغة','Compte et langue','Account and language')}>
            <span><strong>{profile.name}</strong><small>{l('مورد جملة','Grossiste','Wholesaler')} · {profile.city}</small></span>
            <i>{profile.name?.[0]}</i></button>
          {account && <div className="mo-popup"><LanguageSwitch/>{children}
            <button type="button" onClick={() => go('market')}>{l('السوق','Marché','Market')}</button>
            <button type="button" disabled={locked} onClick={onLogout}>{l('خروج','Déconnexion','Sign out')}</button>
          </div>}
        </div>
      </div>
    </header>
  </>;
}
