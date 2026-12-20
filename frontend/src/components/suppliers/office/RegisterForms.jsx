import { useState } from 'react';
import { useLabels } from '../../../i18n/useLabels';
import { cents, usable, useAmounts } from './useOfficeBook';
import Icon from './OfficeIcon';
import { forOrder, remaining } from './officeInsights';

export function formTitle(l, kind) {
  return ({
    order: l('متابعة الطلب','Suivi de commande','Order progress'),
    shipment: l('الشحن والتسليم','Expédition et livraison','Shipping and delivery'),
    reminder: l('موعد المتابعة','Rappel','Follow-up'),
    done: l('متابعة منتهية','Suivi terminé','Follow-up closed'),
    return: l('إرجاع سلعة','Retour produit','Return an item'),
    count: l('جرد المخزون','Inventaire','Count stock'),
    quote: l('عرض ثمن','Devis','Quotation'),
    sale: l('تسجيل البيع','Enregistrer la vente','Record sale'),
    pos: l('البيع السريع','Vente rapide','Quick sale'),
    expense: l('تسجيل مصروف','Ajouter une dépense','Record expense'),
    payment: l('تسديد الكريدي','Encaisser une créance','Collect payment'),
    client: l('إضافة زبون','Ajouter un client','New customer')
  })[kind];
}

function Failure({ error }) {
  const l = useLabels();
  if (!error) return null;
  const messages = {
    INVALID_STAGE: l('راجع حالة الطلب.','Vérifiez la commande.','Check the order status.'),
    INVALID_DATE: l('راجع التاريخ والوقت.','Vérifiez la date et l’heure.','Check date and time.'),
    INVALID_TARGET: l('راجع الموعد أو الوثيقة.','Vérifiez le rappel ou document.','Check the reminder or document.'),
    INVALID_RETURN: l('تأكد من الكمية المتبقية في البيع.','Vérifiez la quantité restante.','Check the remaining sold quantity.'),
    INVALID_REFUND: l('تبدّل المبلغ. راجع الوصل أولاً.','Montant modifié. Vérifiez le ticket.','Amount changed. Review receipt.'),
    COUNT_BELOW_RESERVED: l('الكمية أقل من المحجوز للطلبات.','Stock inférieur aux réservations.','Count below reserved quantity.'),
    CONFLICT: l('تبدّل السجل. راجع آخر الأرقام قبل إعادة المحاولة.','Registre modifié. Vérifiez les chiffres.','Register changed. Check the latest figures.'),
    INSUFFICIENT_AVAILABLE: l('المخزون غير كافٍ. راجع الجرد قبل البيع.','Stock insuffisant. Vérifiez l’inventaire.','Insufficient stock. Check your counts.'),
    INVALID_PAYMENT: l('راجع الدفعة واسم الزبون.','Vérifiez le paiement et le client.','Check payment and customer.'),
    INVALID_SOURCE: l('راجع الوثيقة. قد تكون تسجّلت من قبل.','Vérifiez si le document est déjà enregistré.','Check whether the document was already recorded.'),
    UNIT_CHANGED: l('تغيّرت وحدة المنتج. أوقِف البيع حتى مراجعتها.','Unité modifiée. Vérifiez le produit.','Unit changed. Check this product before selling.'),
    INVALID_PHONE: l('راجع رقم الهاتف.','Vérifiez le téléphone.','Check the phone number.'),
    BOOK_FULL: l('سجل المعاينة ممتلئ.','Registre de test plein.','Preview register full.'),
    UNCERTAIN: l('ما تأكدش الحفظ. عاود التحقق من نفس العملية قبل الخروج.','Enregistrement incertain. Vérifiez la même opération.','Save unconfirmed. Check the same operation before leaving.')
  };
  return <p role="alert" className="mo-error">{messages[error] || l('تعذّر التسجيل. راجع البيانات.','Vérifiez les données.','Could not save. Check the details.')}</p>;
}

function NumberField({ label, name, integer, min = 0, ...props }) {
  return <label>{label}<input type="number" name={name} inputMode={integer ? 'numeric' : 'decimal'} min={min}
    step={integer ? 1 : '0.01'} required {...props}/></label>;
}
function Contact({ required }) {
  const l = useLabels();
  return <div className="mo-fields">
    <label>{l('اسم الزبون','Nom du client','Customer name')}<input name="clientName" maxLength={100} required={required}/></label>
    <label>{l('الهاتف (اختياري)','Téléphone (facultatif)','Phone (optional)')}<input type="tel" name="phone" maxLength={30} dir="ltr"/></label>
  </div>;
}

function Fields({ kind, target }) {
  const l = useLabels();
  const { money } = useAmounts();
  if (kind === 'count') {
    const p = target;
    const stock = p.stock;
    return <>
      <h3>{p.name} · {p.unit}</h3>
      {stock?.reserved > 0 && <strong>{l('محجوز للطلبات','Réservé','Reserved')}: {stock.reserved} · {l('متاح','Disponible','Available')}: {remaining(p)}</strong>}
      <p>{l('دخل العدد الموجود دابا، ماشي الكمية المضافة. هاد الجرد خاص بالمحل ولا يغيّر التوفر فالموقع.',
        'Indiquez le stock total actuel, pas un ajout. Le stock public ne change pas.',
        'Enter the current total, not the amount received. This count does not change public availability.')}</p>
      <div className="mo-fields">
        <NumberField label={l('الكمية الحالية','Quantité actuelle','Current quantity')} name="quantity" integer defaultValue={stock?.quantity}/>
        <NumberField label={l('حد التنبيه','Seuil d’alerte','Low-stock threshold')} name="min" integer defaultValue={stock?.min ?? 0}/>
        <NumberField label={l('تكلفة الوحدة (درهم)','Coût unitaire (MAD)','Unit cost (MAD)')} name="cost" defaultValue={stock ? stock.cost / 100 : ''}/>
      </div>
    </>;
  }
  if (kind === 'client') return <Contact required/>;
  if (kind === 'payment') return <>
    <h3>{target.client.name} · #{target.number}</h3><p>{l('الباقي','Solde','Balance')}: {money(target.credit)}</p>
    <NumberField label={l('المبلغ المستلم (درهم)','Montant reçu (MAD)','Received (MAD)')} name="value" min={0.01}
      max={target.credit / 100} defaultValue={target.credit / 100}/>
  </>;
  return <>
    <label>{l('نوع المصروف','Motif','Expense description')}<input name="name" required maxLength={120}
      placeholder={l('مثلا: النقل','Exemple : livraison','Example: delivery')}/></label>
    <NumberField label={l('المبلغ (درهم)','Montant (MAD)','Amount (MAD)')} name="value" min={0.01}/>
  </>;
}

function collect(kind, target, data) {
  if (kind === 'client') return { kind, clientName: data.get('clientName'), phone: data.get('phone') };
  if (kind === 'count') return { kind, productId: target._id, quantity: Number(data.get('quantity')),
    min: Number(data.get('min')), cost: cents(data.get('cost')) };
  if (kind === 'expense') return { kind, name: data.get('name'), value: cents(data.get('value')) };
  return { kind, saleId: target.id, value: cents(data.get('value')) };
}

export function Save({ busy, error, disabled, text, retry }) {
  const l = useLabels();
  return <><Failure error={error}/>
    {error === 'UNCERTAIN' ? <button className="mo-primary" type="button" disabled={busy} onClick={retry}>
      {l('التحقق من العملية','Vérifier l’opération','Check operation')}</button> :
      <button className="mo-primary" type="submit" disabled={busy || disabled}>{busy ? '…' : text}</button>}
  </>;
}

export function RecordForm({ kind, target, save, busy, error }) {
  const l = useLabels();
  return <form className="mo mo-form" onSubmit={e => {
    e.preventDefault();
    save(collect(kind, target, new FormData(e.currentTarget)));
  }}>
    <fieldset disabled={busy || error === 'UNCERTAIN'}><Fields kind={kind} target={target}/></fieldset>
    <Save busy={busy} error={error} retry={() => save()} text={kind === 'count' ? l('حفظ الجرد','Enregistrer','Save count') : formTitle(l,kind)}/>
  </form>;
}

export function Checkout({ kind, target, book, save, busy, error, onCount }) {
  const l = useLabels();
  const { money } = useAmounts();
  const quote = kind === 'quote';
  const fixed = !!target;
  const [cart, setCart] = useState(() => target?.lines.map(p => ({ ...p, price: String(p.price / 100) })) || []);
  const [showProfit,setShowProfit] = useState(false);
  const [term, setTerm] = useState('');
  const [customer, setCustomer] = useState(target?.client?.id || '');
  const [method, setMethod] = useState('full');
  const [partial, setPartial] = useState('');
  const patch = (id, change) => setCart(rows => rows.map(r => r.productId === id ? { ...r, ...change } : r));
  const add = p => setCart(rows => [...rows, { productId: p._id, name: p.name, unit: p.unit, quantity: 1,
    price: p.pricingMode !== 'on_request' && p.price > 0 ? String(p.price) : '' }]);
  const lines = cart.map(r => ({ productId: r.productId, quantity: Number(r.quantity), price: cents(r.price) }));
  const shipping = target?.rfqId ? (target.shipping ?? 0) : 0;
  const total = lines.reduce((sum,r) => sum + r.quantity * r.price,shipping);
  const paid = method === 'full' ? total : method === 'credit' ? 0 : cents(partial);
  const available = id => {
    const p = book.products.find(item => item._id === id);
    const hold = target?.rfqId && forOrder(book,target.rfqId);
    return p && usable(p) ? hold ? hold.quantity : remaining(p) : 0;
  };
  const shortage = !quote && lines.some(r => r.quantity > available(r.productId));
  const incomplete = !lines.length || lines.length > 50 || shortage || !Number.isSafeInteger(total) || total <= 0 ||
    (!quote && (!Number.isSafeInteger(paid) || paid < 0 || paid > total || (paid < total && !customer)));
  const gross = lines.reduce((sum,r) => sum + r.quantity * (r.price - book.products.find(p => p._id === r.productId)?.stock?.cost),0);
  const matches = book.products.filter(p => usable(p) && (!p.isDraft || p.stock) && p.moderationStatus !== 'hidden' &&
    p.name.toLocaleLowerCase().includes(term.trim().toLocaleLowerCase()) && !cart.some(r => r.productId === p._id));
  function submit(event) {
    event.preventDefault();
    if (incomplete) return;
    const data = new FormData(event.currentTarget);
    const party = target?.client || !customer ? {} : customer === 'new' ?
      { clientName: data.get('clientName'), phone: data.get('phone') } : { clientId: customer };
    const source = !fixed ? { lines } : target.rfqId ? { rfqId: target.rfqId } : { quoteId: target.id };
    const due = data.get('due');
    save({ kind: quote ? 'quote' : 'sale', ...source, ...party, ...(quote ? {} : { paid }), ...(due ? { due } : {}) });
  }
  return <form className="mo mo-form" onSubmit={submit}>
    <fieldset disabled={busy || error === 'UNCERTAIN'}>
      {!fixed && <div className="mo-picker">
        {kind === 'pos' && <h2>{l('اختار السلع','Sélection des produits','Choose products')}</h2>}
        <input type="search" value={term} placeholder={l('بحث باسم المنتج…','Rechercher un produit…','Search products…')}
          aria-label={l('بحث باسم المنتج','Chercher un produit','Search products')} onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
          onChange={e => setTerm(e.target.value)}/>
        {matches.slice(0,12).map(p => {
          const needsCount = !quote && !remaining(p);
          return <button type="button" key={p._id} className="mo-line" disabled={needsCount && !onCount}
            onClick={() => needsCount ? onCount?.(p) : add(p)}>
            <Icon name={needsCount ? 'boxes' : 'plus'}/><span>{p.name}{p.isDraft && ' · ' + l('مسودة خاصة','Brouillon privé','Private draft')}
              <small>{needsCount ? l('جرد المخزون أولاً','Inventaire requis','Count stock first') :
                (p.stock ? remaining(p) + ' ' + p.unit : p.unit)}</small></span>{money(cents(p.price))}</button>;
        })}
        {!matches.length && !cart.length && <p>{l('ما كاين حتى منتج منشور مطابق.','Aucun produit publié correspondant.','No matching published products.')}</p>}
      </div>}
      <div className="mo-basket">
      {kind === 'pos' && <div className="mo-flex"><h2>{l('وصل البيع','Ticket de vente','Sales receipt')}</h2>
        {cart.length > 0 && <button type="button" onClick={() => { setCart([]); setCustomer(''); setMethod('full'); setPartial(''); }}>
          {l('تفريغ','Vider','Clear')}</button>}</div>}
      {cart.map(r => <div key={r.productId} className="mo-cart">
        <div className="mo-flex"><strong>{r.name}</strong>
          {!fixed && <button type="button" aria-label={l('حذف','Retirer','Remove') + ' ' + r.name}
            onClick={() => setCart(rows => rows.filter(p => p.productId !== r.productId))}><Icon name="trash-2"/></button>}</div>
        <div className="mo-fields">
          <NumberField name="qty" integer label={l('الكمية','Quantité','Quantity') + ' · ' + r.unit} min={1} readOnly={fixed} value={r.quantity}
            onChange={e => patch(r.productId, { quantity: e.target.value })}/>
          <NumberField name="price" label={l('ثمن الوحدة (درهم)','Prix unitaire (MAD)','Unit price (MAD)')} min={0.01} readOnly={fixed} value={r.price}
            onChange={e => patch(r.productId, { price: e.target.value })}/>
        </div>
        <small>{!quote && l('المتوفر','Disponible','Available') + ': ' + available(r.productId) + ' · '}{money(Number(r.quantity) * cents(r.price))}</small>
      </div>)}
      {shortage && <p className="mo-error">{l('الكمية غير كافية. راجع المخزون.','Stock insuffisant.','Insufficient stock.')}</p>}
      {target?.client ? <strong>{target.client.name}</strong> : <>
        <label>{l('الزبون','Client','Customer')}<select value={customer} onChange={e => setCustomer(e.target.value)}>
          <option value="">{l('بدون اسم','Anonyme','Walk-in')}</option>
          <option value="new">{l('زبون جديد','Nouveau client','New customer')}</option>
          {book.clients.map(c => <option value={c.id} key={c.id}>{c.name} {c.phone}</option>)}
        </select></label>
        {customer === 'new' && <Contact required/>}
      </>}
      {!quote && <>
        <div className="mo-tabs">{[['full',l('خلص كامل','Payé','Paid in full')], ['partial',l('جزء من الثمن','Partiel','Partial')],
          ['credit',l('كريدي','Crédit','Credit')]].map(([id, label]) => <button type="button" key={id} aria-pressed={method === id}
            onClick={() => setMethod(id)}>{label}</button>)}</div>
        {method === 'partial' && <NumberField name="paid" label={l('المبلغ المدفوع (درهم)','Montant payé (MAD)','Paid amount (MAD)')}
          value={partial} onChange={e => setPartial(e.target.value)} min={0.01} max={Math.max(0, (total - 1) / 100) || 0}/>}
        {method !== 'full' && <label>{l('أجل تسديد الباقي (اختياري)','Échéance (facultatif)','Balance due date (optional)')}
          <input type="date" name="due" min="2000-01-01" max="2099-12-31"/></label>}
        {method !== 'full' && !customer && <p className="mo-error">{l('اختار زبون باش يتسجّل الكريدي.','Choisissez un client pour le crédit.','Choose a customer for credit.')}</p>}
      </>}
      {shipping > 0 && <p>{l('التوصيل','Livraison','Shipping')} · {money(shipping)}</p>}
      <div className="mo-flex"><strong>{l('المجموع','Total','Total')}: {money(total)}</strong>
        {!quote && <strong>{l('الباقي','Solde','Balance')}: {money(total - paid)}</strong>}</div>
      {kind === 'pos' && cart.length > 0 && !shortage && <div className="mo-flex">
        <button type="button" aria-pressed={showProfit} onClick={() => setShowProfit(value => !value)}><Icon name="eye"/>
          {showProfit ? l('إخفاء الربح','Masquer la marge','Hide margin') : l('إظهار الربح الإجمالي','Afficher la marge','Show gross margin')}</button>
        {showProfit && <strong>{money(gross)}</strong>}
      </div>}
      </div>
    </fieldset>
    <Save busy={busy} error={error} disabled={incomplete} retry={() => save()}
      text={quote ? l('حفظ عرض الثمن','Enregistrer le devis','Save quotation') : l('تأكيد البيع','Confirmer la vente','Confirm sale')}/>
  </form>;
}
