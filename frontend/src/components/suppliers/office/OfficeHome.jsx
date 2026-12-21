import { useState } from 'react';
import { useLabels } from '../../../i18n/useLabels';
import { FirstTask, TaskList, useTasks } from './OfficeTasks';
import ProtectedImage from '../../common/ProtectedImage';
import { remaining } from './officeInsights';
import { low, published, useAmounts, cents } from './useOfficeBook';
import { StoreLink } from './OfficeFrame';
import Icon from './OfficeIcon';
import PendingReplies from '../PendingReplies';

export function QuickActions({ onTab, open, ready, sourcingLabel, sourcingTotal }) {
  const l = useLabels();
  const requests = l('طلبات شراء مفتوحة','Ouvertes','Open');
  const actions = [
    ['pos', 'scan-line', l('البيع السريع','Vente rapide','Quick sale'), () => onTab('pos')],
    ['quote', 'file-text', l('عرض ثمن','Devis','Quotation'), () => open('quote')],
    ['expense', 'wallet', l('تسجيل مصروف','Ajouter une dépense','Record expense'), () => open('expense')]
  ];
  if (sourcingLabel) actions.splice(2, 0, ['sourcing', 'shopping-bag', sourcingLabel, () => onTab('sourcing')]);
  return <div className="mo-quick">{actions.map(([key,icon,label,run]) =>
    <button type="button" key={key} data-action={key} className="mo-card" onClick={run}
      disabled={key !== 'sourcing' && !ready}>
      <i><Icon name={icon} size={21}/></i>
      <span>{label}{key === 'sourcing' && <small>{requests}{sourcingTotal != null && <> · <bdi>{sourcingTotal}</bdi></>}</small>}</span>
    </button>
  )}</div>;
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
      <meter min="0" max={Math.max(1, p.stock.min * 2, remaining(p))} low={Math.min(p.stock.min + 0.1,Math.max(1,p.stock.min * 2,remaining(p)))} optimum={Math.max(1,p.stock.min * 2,remaining(p))}
        value={remaining(p)} aria-label={l('الكمية','Quantité','Quantity')}/>
      <small>{remaining(p)} {p.unit} · {l('الحد','Seuil','Min')} {p.stock.min}</small>
    </> : <small>{l('لم يُحدّد المخزون','Stock non défini','Stock not set')}</small>}
    <small><Icon name="eye" size={13}/> {p.views ?? '—'}</small>
  </button>;
}

export default function OfficeHome({ signals, book, stores, loaded, requests, notices, onTab, open, sourcingLabel, sourcingTotal, ...actions }) {
  const l = useLabels();
  const tasks = useTasks({ book, requests, notices, open, ...actions });
  const products = book?.products.filter(published);
  const pending = requests.filter(r => r.status === 'pending');
  const stats = [
    ['products','eye',products?.reduce((n,p) => n + (p.views || 0),0),l('مشاهدات المنتجات','Vues des produits','Product views')],
    ['products','box',products?.length,l('منتجات منشورة','Produits publiés','Published products')],
    ['rfq','clipboard-list',loaded.rfq ? pending.length : null,l('في انتظار ردك','À traiter','Awaiting reply')]
  ];
  return <div className="mo mo-page mo-home">
    <div className="mo-flex mo-greeting"><div><h1>{l('مرحبا بيك في متجرك','Bienvenue dans votre boutique','Welcome to your store')}</h1>
      {loaded.rfq && pending.length > 0
        ? <PendingReplies pending={pending} onRequest={actions.onRequest}/>
        : <small>{l('مكتبك التجاري اليومي','Votre bureau au quotidien','Your daily workspace')}</small>}</div>
      <small>{l('معاينة محلية مؤقتة','Aperçu local temporaire','Temporary local preview')}</small></div>
    <button className="mo-camera" type="button" onClick={() => onTab('add')}><i><Icon name="camera" size={30}/></i>
      <span><strong>{l('صوّر وأضف سلعتك','Photographier et ajouter','Take a photo and add a product')}</strong>
        <small>{l('إضافة منتج جديد','Ajouter un produit','New product')}</small></span><Icon name="chevron-left" size={20}/></button>
    <FirstTask tasks={tasks}/>
    <section className="mo-summary">
      <div className="mo-flex"><div><h2>{l('متجري على Jomla.ma','Ma boutique sur Jomla.ma','My store on Jomla.ma')}</h2>
        <small>{l('ملخص المتجر','Aperçu de la boutique','Store overview')}</small></div><StoreLink stores={stores} onTab={onTab}/></div>
      <div className="mo-stats">{stats.slice(0,signals ? 2 : 3).map(([id,icon,value,name]) => <button key={icon} type="button" onClick={() => onTab(id)}>
        <span><Icon name={icon} size={20}/><strong>{value ?? '—'}</strong></span><small>{name}</small></button>)}{signals}</div>
    </section>
    <QuickActions onTab={onTab} open={open} ready={!!book} sourcingLabel={sourcingLabel} sourcingTotal={sourcingTotal}/>
    <OfficeMetrics book={book} onTab={onTab}/>
    <div className="mo-split">
      <TaskList tasks={tasks} complete={book && loaded.rfq && loaded.notifications && (!sourcingLabel || sourcingTotal != null)}/>
      <section className="mo-card">
        <div className="mo-flex"><h2>{l('أحدث منتجاتك على الموقع','Derniers produits en ligne','Latest products online')}</h2>
          <button type="button" onClick={() => onTab('stock')}>{l('عرض الكل','Voir tout','View all')}</button></div>
        <div className="mo-tiles">{products?.slice(0,4).map(p => <ProductTile key={p._id} product={p} onClick={() => open('count',p)}/>)}</div>
        {products?.length === 0 && <p>{l('لا توجد منتجات منشورة.','Aucun produit publié.','No published products.')}</p>}
      </section>
    </div>
  </div>;
}
