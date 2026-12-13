import { useState } from 'react';
import { useLabels, notificationLabel } from '../../../i18n/useLabels';
import { useTranslation } from '../../../i18n/LanguageContext';
import ProtectedImage from '../../common/ProtectedImage';
import { isDirectNotice } from '../../common/DirectConversation';
import { low, published, useAmounts, cents } from './useOfficeBook';
import { StoreLink } from './OfficeFrame';
import Icon from './OfficeIcon';

export function QuickActions({ onTab, open, ready }) {
  const l = useLabels();
  return <div className="mo-quick">{[
    ['pos', 'scan-line', l('البيع السريع','Vente rapide','Quick sale'), 'POS'],
    ['quote', 'file-text', l('عرض ثمن','Devis','Quotation'), 'Devis'],
    ['expense', 'wallet', l('تسجيل مصروف','Ajouter une dépense','Record expense'), '']
  ].map(([key,icon,label,sub]) => <button type="button" key={key} className="mo-card" disabled={!ready}
    onClick={() => key === 'pos' ? onTab('pos') : open(key)}>
    <i><Icon name={icon} size={21}/></i><span>{label}{sub && sub !== label && <small>{sub}</small>}</span>
  </button>)}</div>;
}

export function OfficeMetrics({ book, onTab }) {
  const l = useLabels();
  const { money } = useAmounts();
  const t = book?.totals;
  const counted = book?.products.filter(p => p.stock && !p.unitChanged);
  const shortage = counted?.filter(low);
  const cards = [
    ['documents','banknote',l('المبيعات المسجلة','Ventes enregistrées','Recorded sales'),money(t?.sales),
      l('المحل','Comptoir','Counter') + ' ' + money(t?.counter) + ' · ' + l('الموقع','Site','Online') + ' ' + money(t?.site)],
    ['accounts','receipt',l('صافي الربح التقديري','Bénéfice net estimé','Estimated net profit'),money(t?.profit),
      l('بعد تكلفة السلع والمصاريف','Après coûts et dépenses','After costs and expenses')],
    ['clients','credit-card',l('الكريدي والمستحقات','Créances clients','Outstanding credit'),money(t?.credit),
      l('زبائن عندهم كريدي','Clients débiteurs','Customers with credit') + ': ' + (book?.clients.filter(c => c.credit > 0).length ?? '—')],
    ['stock','boxes',l('حالة المخزون','État du stock','Stock status'),
      counted?.length ? shortage.length + ' ' + l('عند حد التنبيه أو أقل','au seuil ou moins','at or below minimum') : '—',
      l('بلا جرد','Non inventoriés','Not counted') + ': ' + (book ? book.products.length - counted.length : '—')]
  ];
  return <div className="mo-metrics">{cards.map(([id,icon,name,value,sub]) => <button key={id} type="button" className="mo-card" onClick={() => onTab(id)}>
    <span>{name}<i><Icon name={icon} size={16}/></i></span><strong>{value}</strong><small>{sub}</small></button>)}</div>;
}

export function CatalogueImage({ value }) {
  const [missing,setMissing] = useState(false);
  return <span className="mo-thumbnail">
    <Icon name="box" size={28}/>
    {value && !missing && <ProtectedImage value={value} alt="" onError={() => setMissing(true)}
      onLoad={e => { if (e.currentTarget.naturalWidth < 2) setMissing(true); }}/>}
  </span>;
}

export function ProductTile({ product: p, onClick }) {
  const l = useLabels();
  const { money } = useAmounts();
  return <button className="mo-product" onClick={onClick} type="button">
    <CatalogueImage key={p.imageUrl} value={p.imageUrl}/><strong>{p.name || l('دون اسم','Sans nom','Untitled')}</strong>
    <span>{p.pricingMode === 'on_request' ? l('الثمن عند الطلب','Sur demande','On request') :
      p.currency === 'MAD' ? money(cents(p.price)) : p.currency}</span>
    {p.stock && !p.unitChanged ? <>
      <meter min="0" max={Math.max(1, p.stock.min * 2, p.stock.quantity)} low={Math.min(p.stock.min + 0.1,Math.max(1,p.stock.min * 2,p.stock.quantity))} optimum={Math.max(1,p.stock.min * 2,p.stock.quantity)}
        value={p.stock.quantity} aria-label={l('الكمية','Quantité','Quantity')}/>
      <small>{p.stock.quantity} {p.unit} · {l('الحد','Seuil','Min')} {p.stock.min}</small>
    </> : <small>{l('لم يُحدّد المخزون','Stock non défini','Stock not set')}</small>}
    <small><Icon name="eye" size={13}/> {p.views ?? '—'}</small>
  </button>;
}

function Attention({ book, rfqs, notices, onNotice, onRequest, open, onTab, ready }) {
  const l = useLabels();
  const { lang } = useTranslation();
  const [filter, setFilter] = useState('all');
  const options = [
    ['all', l('الكل','Tout','All')], ['orders', l('طلبات','Demandes','Requests')],
    ['messages', l('رسائل','Messages','Messages')], ['stock',l('مخزون','Stock','Stock')]
  ];
  const items = [
    ...rfqs.map(row => ['orders',row._id,'clipboard-list',row.buyerName, (row.productId?.name || '') + ' · ' + row.quantity, () => onRequest(row)]),
    ...notices.filter(n => !n.readAt && (isDirectNotice(n) || (n.resourceType === 'rfq' && n.resourceId && n.type === 'message_received')))
      .map(n => ['messages',n._id,'message-square-text',notificationLabel(n.type,lang),n['title' + (lang === 'ar' ? 'Ar' : lang === 'fr' ? 'Fr' : 'En')] || n.title,() => onNotice(n)]),
    ...(book?.products || []).filter(low).map(p => ['stock',p._id,'alert-triangle',p.name,
      l('باقي','Reste','Remaining') + ': ' + p.stock.quantity + ' ' + p.unit, () => open('count',p)])
  ].filter(([type]) => filter === 'all' || filter === type);
  return <section className="mo-card mo-attention">
    <div className="mo-flex"><h2>{l('ما يحتاج انتباهك اليوم','À traiter aujourd’hui','Needs your attention today')}</h2>
      <div className="mo-tabs">{options.map(([id,name]) => <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>{name}</button>)}</div></div>
    {items.slice(0,6).map(([type,id,icon,title,sub,action]) => <button type="button" key={type+id} className="mo-line" onClick={action}>
      <i><Icon name={icon}/></i><span>{title}<small>{sub}</small></span><Icon name="chevron-left"/></button>)}
    {!items.length && <p>{ready && book ? l('ما كاين حتى تنبيه هنا.','Aucune alerte ici.','No alerts here.') : l('التنبيهات غير مكتملة.','Alertes incomplètes.','Alerts incomplete.')}</p>}
    {items.length > 6 && <button type="button" onClick={() => onTab(filter === 'stock' ? 'stock' : filter === 'orders' ? 'rfq' : 'notifications')}>{l('عرض المزيد','Voir plus','See more')}</button>}
  </section>;
}

export default function OfficeHome({ book, stores, loaded, requests, notices, onTab, open, ...actions }) {
  const l = useLabels();
  const products = book?.products.filter(published);
  const pending = requests.filter(r => r.status === 'pending');
  const stats = [
    ['products','eye',products?.reduce((n,p) => n + (p.views || 0),0),l('مشاهدات المنتجات','Vues des produits','Product views')],
    ['products','box',products?.length,l('منتجات منشورة','Produits publiés','Published products')],
    ['rfq','clipboard-list',loaded.rfq ? pending.length : null,l('طلبات جارية','En attente','Pending requests')]
  ];
  return <div className="mo mo-page">
    <div className="mo-flex mo-greeting"><div><h1>{l('مرحبا بيك في متجرك','Bienvenue dans votre boutique','Welcome to your store')}</h1>
      <small>{l('مكتبك التجاري اليومي','Votre bureau au quotidien','Your daily workspace')}</small></div>
      <small>{l('معاينة محلية مؤقتة','Aperçu local temporaire','Temporary local preview')}</small></div>
    <button className="mo-camera" type="button" onClick={() => onTab('add')}><i><Icon name="camera" size={30}/></i>
      <span><strong>{l('صوّر وأضف سلعتك','Photographier et ajouter','Take a photo and add a product')}</strong>
        <small>{l('إضافة منتج جديد','Ajouter un produit','New product')}</small></span><Icon name="chevron-left" size={20}/></button>
    <section className="mo-summary">
      <div className="mo-flex"><div><h2>{l('متجري على Jomla.ma','Ma boutique sur Jomla.ma','My store on Jomla.ma')}</h2>
        <small>{l('ملخص المتجر','Aperçu de la boutique','Store overview')}</small></div><StoreLink stores={stores} onTab={onTab}/></div>
      <div className="mo-stats">{stats.map(([id,icon,value,name]) => <button key={icon} type="button" onClick={() => onTab(id)}>
        <Icon name={icon} size={20}/><strong>{value ?? '—'}</strong><small>{name}</small></button>)}</div>
    </section>
    <QuickActions onTab={onTab} open={open} ready={!!book}/>
    <OfficeMetrics book={book} onTab={onTab}/>
    <div className="mo-split">
      <Attention book={book} rfqs={pending} notices={notices} onTab={onTab} open={open} ready={loaded.rfq && loaded.notifications} {...actions}/>
      <section className="mo-card">
        <div className="mo-flex"><h2>{l('أحدث منتجاتك على الموقع','Derniers produits en ligne','Latest products online')}</h2>
          <button type="button" onClick={() => onTab('stock')}>{l('عرض الكل','Voir tout','View all')}</button></div>
        <div className="mo-tiles">{products?.slice(0,4).map(p => <ProductTile key={p._id} product={p} onClick={() => open('count',p)}/>)}</div>
        {products?.length === 0 && <p>{l('لا توجد منتجات منشورة.','Aucun produit publié.','No published products.')}</p>}
      </section>
    </div>
  </div>;
}
