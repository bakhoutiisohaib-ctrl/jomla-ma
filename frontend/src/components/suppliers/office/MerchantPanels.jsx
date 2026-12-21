import { useState } from 'react';
import AtlasDialog from '../../common/AtlasDialog';

import { useLabels } from '../../../i18n/useLabels';
import { low, usable, useAmounts, cents } from './useOfficeBook';
import OfficeHome, { CatalogueImage, OfficeMetrics } from './OfficeHome';
import { formTitle, Checkout, RecordForm } from './RegisterForms';
import Icon from './OfficeIcon';
import BulkPrices from '../BulkPrices';
import ActivityReport from './ActivityReport';
import { age, forOrder, nowLocal, remaining } from './officeInsights';
import { FollowButton, ReminderForm, OrderForm, ReturnForm, stageName } from './FlowForms';

function Stock({ refresh, book, open, onTab, search, onSearch }) {
  const l = useLabels();
  const { money } = useAmounts();
  const [filter,setFilter] = useState('all');
  const rows = book.products.filter(p => (p.name || '').toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()) &&
    (filter === 'all' || (filter === 'low' ? low(p) : !p.stock || p.unitChanged)));
  return <section className="mo-card mo-list">
    <BulkPrices refresh={refresh}/>
    <input type="search" value={search} onChange={e => onSearch(e.target.value)} aria-label={l('البحث في المخزون','Rechercher en stock','Search stock')}
      placeholder={l('بحث باسم المنتج…','Nom du produit…','Product name…')}/>
    <div className="mo-tabs">{[['all',l('الكل','Tout','All')],['low',l('مخزون ناقص','Stock faible','Low stock')],
      ['missing',l('بلا جرد','Non inventoriés','Not counted')]].map(([id,label]) =>
        <button type="button" aria-pressed={filter === id} key={id} onClick={() => setFilter(id)}>{label}</button>)}</div>
    {rows.map(p => <article className="mo-line" key={p._id}>
      <CatalogueImage key={p.imageUrl} value={p.imageUrl}/>
      <span>{p.name || '—'}{p.isDraft && ' · ' + l('مسودة','Brouillon','Draft')}
        <small>{p.pricingMode === 'on_request' ? l('حسب الطلب','Sur demande','On request') : p.currency === 'MAD' ? money(cents(p.price)) : p.currency}
          {p.stock && !p.unitChanged && ' · ' + l('التكلفة','Coût','Cost') + ' ' + money(p.stock.cost)}</small>
        <small className={low(p) ? 'mo-error' : ''}>{p.unitChanged ? l('تغيّرت الوحدة','Unité modifiée','Unit changed') : p.stock ?
          l('متاح','Disponible','Available') + ' ' + remaining(p) + ' ' + p.unit +
          (p.stock.reserved ? ' · ' + l('محجوز','Réservé','Reserved') + ' ' + p.stock.reserved : '') + ' · ' + l('الحد','Seuil','Minimum') + ' ' + p.stock.min : l('بلا جرد','Non inventorié','Not counted')}</small></span>
      {usable(p) && p.moderationStatus !== 'hidden' ?
        <button type="button" onClick={() => open('count',p)}>{l('جرد المخزون','Inventaire','Count stock')}</button> :
        <button type="button" onClick={() => onTab(p.isDraft ? 'drafts' : 'products')}>{l('مراجعة','Vérifier','Review')}</button>}
    </article>)}
    {!rows.length && <p>{l('لا توجد منتجات مطابقة.','Aucun produit correspondant.','No matching products.')}</p>}
  </section>;
}
function documentName(l, d) {
  return (d.kind === 'quote' ? l('عرض ثمن','Devis','Quotation') : d.source === 'site' ?
    l('بيع الموقع','Vente en ligne','Website sale') : l('بيع المحل','Vente au comptoir','Counter sale')) + ' #' + d.number;
}
function Receipt({ doc, profile, open, book }) {
  const l = useLabels();
  const { money, date } = useAmounts();
  return <article className="mo mo-receipt">
    <div className="mo-flex"><strong>{profile.name}</strong><span>{date(doc.date)}</span></div>
    <h2 className="mo-print-only">{documentName(l,doc)}</h2>
    <p>{doc.client?.name || l('زبون عابر','Client de passage','Walk-in')} <bdi>{doc.client?.phone}</bdi></p>
    {doc.lines.map(r => <div className="mo-line" key={r.productId}>
      <span>{r.name}<small>{r.quantity} {r.unit} × {money(r.price)}</small></span><strong>{money(r.price*r.quantity)}</strong></div>)}
    {doc.shipping > 0 && <p>{l('التوصيل','Livraison','Shipping')} · {money(doc.shipping)}</p>}
    <h3>{l('المجموع','Total','Total')}: {money(doc.total)}</h3>
    {book.journal.filter(r => r.kind === 'return' && r.saleId === doc.id).map(r =>
      <div className="mo-flex" key={r.id}><span>{l('إرجاع','Retour','Return')} · {r.name} × {r.quantity} · {date(r.date)}</span>
        <strong>− {money(r.value)}</strong></div>)}
    {doc.net < doc.total && <strong>{l('الصافي بعد الإرجاع','Net après retour','Net after returns')}: {money(doc.net)}</strong>}
    {doc.kind === 'sale' && <div className="mo-flex"><span>{l('المدفوع','Payé','Paid')}: {money((doc.net ?? doc.total) - doc.credit)}</span>
      <strong>{l('الباقي','Solde','Balance')}: {money(doc.credit)}</strong></div>}
    <small>{l('وثيقة تجريبية محلية، ليست فاتورة ضريبية.','Document de test, pas une facture fiscale.','Local test document, not a tax invoice.')}</small>
    <div className="mo-tabs">
      <button type="button" onClick={() => window.print()}><Icon name="printer"/>{l('طباعة','Imprimer','Print')}</button>
      {doc.kind === 'quote' && !doc.converted && <button type="button" onClick={() => open('sale',doc)}>{l('تحويل إلى بيع','Convertir en vente','Convert to sale')}</button>}
      {doc.kind === 'quote' && !doc.converted && <FollowButton book={book} open={open} target="quote" id={doc.id} name={doc.client?.name || '#' + doc.number}/>}
      {doc.kind === 'sale' && (doc.net ?? doc.total) > 0 && <button type="button" onClick={() => open('return',doc)}>{formTitle(l,'return')}</button>}
      {doc.credit > 0 && <FollowButton book={book} open={open} target="credit" id={doc.id} name={doc.client.name}/>}
      {doc.credit > 0 && <button type="button" onClick={() => open('payment',doc)}>{formTitle(l,'payment')}</button>}
    </div>
  </article>;
}
function Documents({ book, requests, onRequest, open, onTab }) {
  const l = useLabels();
  const { money, date } = useAmounts();
  const [filter,setFilter] = useState('all');
  const displayed = book.documents.filter(d => filter === 'all' || (filter === 'quote' ? d.kind === 'quote' : d.kind === 'sale' && d.source === filter));
  const enquiries = requests.filter(r => ['pending','responded'].includes(r.status));
  const site = requests.filter(r => r.status === 'accepted' && !book.documents.some(d => d.rfqId === r._id));
  return <>
    <section className="mo-card mo-list">
      <div className="mo-flex"><h2>{l('طلبات الموقع','Demandes du site','Website requests')}</h2>
        <button type="button" onClick={() => onTab('rfq')}>{l('جميع الطلبات','Toutes les demandes','All requests')}</button></div>
      {site.map(r => {
        const a = r.decision?.agreement;
        const stage = forOrder(book,r._id);
        return <article className="mo-line" key={r._id}>
          <span>{r.buyerName}<small>{a?.product?.name} · {a?.quantity} {a?.unit} · {stageName(l,stage?.stage)}</small>
            {stage?.tracking && <small>{stage.tracking}</small>}</span>
          <button type="button" onClick={() => onRequest(r)}>{l('التفاصيل','Détails','Details')}</button>
          <button type="button" onClick={() => open('order',r)}>{formTitle(l,'shipment')}</button>
        </article>;
      })}
      {enquiries.length > 0 && <details className="mo-pref">
        <summary>{l('طلبات الثمن قيد التفاوض','Demandes en négociation','Active inquiries')} ({enquiries.length})</summary>
        {enquiries.map(r => <div className="mo-line" key={r._id}>
          <span>{r.buyerName}<small>{r.productId?.name} · {r.status === 'pending' ?
            l('ينتظر ردك','À traiter','Awaiting your reply') : l('ينتظر المشتري','En attente du client','Awaiting buyer')}</small></span>
          <button type="button" onClick={() => onRequest(r)}>{l('المحادثة','Discussion','Conversation')}</button>
          <FollowButton book={book} open={open} target="request" id={r._id} name={r.buyerName}/>
        </div>)}
      </details>}
      <small>{l('قبول العرض بوحدو ما كيتحسبش بيع. سجّل البيع بعد التسليم.','Un devis accepté n’est pas une vente. Enregistrez la livraison.',
        'An accepted quote is not a sale. Record the sale after delivery.')}</small>
    </section>
    <section className="mo-card mo-list">
      <div className="mo-flex">
        <div className="mo-tabs">{[['all',l('الكل','Tout','All')],['site',l('الموقع','Site','Website')],['counter',l('المحل','Comptoir','Counter')],
          ['quote',l('عروض الثمن','Devis','Quotes')]].map(([id,label]) => <button key={id} type="button" aria-pressed={filter===id} onClick={() => setFilter(id)}>{label}</button>)}</div>
        <button type="button" onClick={() => open('quote')}>+ {formTitle(l,'quote')}</button>
      </div>
      {displayed.map(d => <button key={d.id} type="button" className="mo-line" onClick={() => open('receipt',d)}>
        <span>{documentName(l,d)} · {d.client?.name || l('زبون عابر','Client de passage','Walk-in')}
          <small>{date(d.date)} {d.converted && l('· تحوّل لبيع','· Converti','· Converted')}
            {d.credit > 0 && ' · ' + l('الباقي','Solde','Balance') + ' ' + money(d.credit)}</small></span>
        <strong>{money(d.net ?? d.total)}{d.net < d.total && <small>{l('بعد إرجاع','Après retour','After returns')}</small>}</strong><Icon name="chevron-left"/></button>)}
      {!displayed.length && <p>{l('لا توجد وثائق هنا بعد.','Aucun document.','No documents here yet.')}</p>}
    </section>
  </>;
}
function Clients({ book, open }) {
  const l = useLabels();
  const { money } = useAmounts();
  const [term, setTerm] = useState('');
  const [segment,setSegment] = useState('all');
  const now = nowLocal();
  const { date } = useAmounts();
  const clients = book.clients.filter(c => (c.name + ' ' + c.phone).toLocaleLowerCase().includes(term.trim().toLocaleLowerCase()) &&
    (segment === 'all' || (segment === 'credit' && c.credit > 0) ||
      (segment === 'inactive' && c.lastPurchase && age(c.lastPurchase,now.day) >= 30) ||
      (segment === 'new' && !c.lastPurchase)));
  return <section className="mo-card mo-list">
    <div className="mo-flex"><h2>{l('الباقي عند الزبائن','Solde clients','Total due')}: {money(book.totals.credit)}</h2>
      <button type="button" onClick={() => open('client')}><Icon name="user-plus"/>{formTitle(l,'client')}</button></div>
    <input type="search" value={term} onChange={e => setTerm(e.target.value)} aria-label={l('بحث عن زبون','Chercher un client','Search customers')}
      placeholder={l('الاسم أو الهاتف','Nom ou téléphone','Name or phone')}/>
    <div className="mo-tabs">{[['all',l('الكل','Tous','All')],['credit',l('عندهم كريدي','Débiteurs','With credit')],
      ['inactive',l('بلا شراء منذ 30 يوم','Inactifs depuis 30 j','Inactive 30 days')],['new',l('ما شراوش بعد','Sans achat','No purchases')]]
      .map(([id,title]) => <button type="button" key={id} aria-pressed={segment === id} onClick={() => setSegment(id)}>{title}</button>)}</div>
    {clients.map(c => <article className="mo-cart" key={c.id}>
      <div className="mo-flex"><strong>{c.name} <bdi>{c.phone}</bdi></strong>
        <span>{l('الباقي','Solde','Balance')}: {money(c.credit)}</span></div>
      <div className="mo-flex">
        <span><small>{l('مجموع المشتريات','Achats','Purchases')}: {money(c.spent)} · {c.orders || 0} {l('عمليات','ventes','sales')}</small>
          {c.lastPurchase && <small>{l('آخر شراء','Dernier achat','Last purchase')}: {date(c.lastPurchase)}</small>}</span>
        <FollowButton book={book} open={open} target="client" id={c.id} name={c.name}/>
      </div>
      {book.documents.filter(d => d.client?.id === c.id && d.credit > 0).map(d =>
        <div className="mo-line" key={d.id}><button type="button" onClick={() => open('receipt',d)}>#{d.number}</button>
          <span>{money(d.credit)}</span><FollowButton book={book} open={open} target="credit" id={d.id} name={c.name}/>
          <button type="button" onClick={() => open('payment',d)}>{formTitle(l,'payment')}</button></div>)}
    </article>)}
    {!clients.length && <p>{l('لا يوجد زبائن مطابقون.','Aucun client trouvé.','No matching customers.')}</p>}
  </section>;
}
function Accounts({ book, open, onTab, requests, loaded }) {
  const l = useLabels();
  const { money, date } = useAmounts();
  const t = book.totals;
  return <>
    <ActivityReport book={book} requests={requests} loaded={loaded} open={open}/>
    <OfficeMetrics book={book} onTab={onTab}/>
    <section className="mo-card mo-list">
      <div className="mo-flex"><h2>{l('الحسابات','Comptes','Accounts')}</h2>
        <button type="button" onClick={() => open('expense')}>+ {formTitle(l,'expense')}</button></div>
      {[[l('المبالغ المستلمة','Encaissements','Payments received'),t.sales-t.credit],
        [l('تكلفة السلع المبيعة','Coût des ventes','Cost of goods sold'),t.cost],
        [l('المصاريف','Dépenses','Expenses'),t.expenses]].map(([title,value]) =>
          <div key={title} className="mo-line"><span>{title}</span><strong>{money(value)}</strong></div>)}
    </section>
    <section className="mo-card mo-list"><h2>{l('سجل العمليات','Journal','Activity log')}</h2>
      {book.journal.map(r => <div className="mo-line" key={r.id}>
        <span>{formTitle(l,r.kind)} · {r.name || r.client?.name}<small>{date(r.date)} · #{r.number}</small></span>
        {r.kind === 'count' ? r.quantity + ' ' + r.unit : r.kind === 'shipment' ? stageName(l,r.stage) :
          r.kind === 'reminder' ? r.due : r.kind === 'return' ? <span>− {money(r.value)}
            <small>{r.reason} · {l('المسترجع نقداً','Remboursé','Refunded')}: {money(r.refund)}</small></span> :
          Number.isSafeInteger(r.value) && money(r.value)}</div>)}
      {!book.journal.length && <p>{l('لا توجد عمليات بعد.','Aucune opération.','No activity yet.')}</p>}
    </section>
  </>;
}

export default function MerchantPanels({ tab, tabs, office, profile, onTab, search, onSearch, ...props }) {
  const l = useLabels();
  const { book, save, busy, failed, error, clear, retry } = office;
  const [panel, setPanel] = useState(null);
  const [done, setDone] = useState('');
  const [cartKey, setCartKey] = useState(0);
  const open = (kind,target) => { clear(); setDone(''); setPanel({ kind,target }); };
  const close = () => { if (!busy && error !== 'UNCERTAIN') { clear(); setPanel(null); } };
  const submit = async data => {
    const response = await save(data);
    if (!response) return;
    const doc = response.updated?.documents.find(d => d.id === response.id);
    if (doc) {
      setCartKey(n => n + 1);
      open('receipt',doc);
    } else {
      setPanel(null);
      setDone(response.updated ? l('تسجّلت العملية','Opération enregistrée','Saved') :
        l('تسجّلت العملية. حدّث السجل.','Enregistré. Actualisez.','Saved. Refresh the register.'));
    }
  };
  const shared = { ...props, book, onTab, open, scope:profile._id || profile.id };
  const controls = { busy, error, save:submit };
  return <>
    {done && <p role="status" className="mo-feedback">{done}</p>}
    {failed && <p className="mo mo-error" role="alert">{l('تعذّر تحميل السجل.','Registre indisponible.','Register unavailable.')}
      <button type="button" onClick={retry}>{l('إعادة المحاولة','Réessayer','Retry')}</button></p>}
    {!book && !failed && <p role="status">{l('تحميل السجل…','Chargement…','Loading register…')}</p>}
    {tab === 'overview' ? <OfficeHome {...shared} sourcingLabel={tabs.find(([id,,allowed]) => id === 'sourcing' && allowed)?.[1]}/> : book && <div className="mo mo-page">
      <div className="mo-flex"><h1>{tabs.find(row => row[0] === tab)?.[1]}</h1>
        {tab === 'pos' && <button type="button" onClick={() => onTab('stock')}>{l('المخزون','Stock','Stock')}</button>}</div>
      {tab === 'stock' && <Stock {...shared} search={search} onSearch={onSearch}/>}
      {tab === 'documents' && <Documents {...shared}/>}
      {tab === 'clients' && <Clients {...shared}/>}
      {tab === 'accounts' && <Accounts {...shared}/>}
      {tab === 'pos' && <div className="mo-checkout"><Checkout key={cartKey} kind="pos" book={book} {...controls} error={panel ? '' : error} onCount={p => open('count',p)}/></div>}
    </div>}
    {panel && book && <AtlasDialog busy={busy || error === 'UNCERTAIN'} onClose={close} closeIcon
      title={panel.kind === 'receipt' ? documentName(l,panel.target) : formTitle(l,panel.kind)} subtitle={profile.name}>
      {panel.kind === 'receipt' ? <Receipt doc={panel.target} open={open} profile={profile} book={book}/> :
        panel.kind === 'reminder' ? <ReminderForm {...panel} {...controls}/> :
        panel.kind === 'order' ? <OrderForm {...panel} {...controls} book={book} open={open}/> :
        panel.kind === 'return' ? <ReturnForm {...panel} {...controls}/> :
        ['quote','sale'].includes(panel.kind) ? <Checkout key={panel.kind} {...panel} book={book} {...controls}/> :
        <RecordForm key={panel.kind} {...panel} {...controls}/>}
    </AtlasDialog>}
  </>;
}
