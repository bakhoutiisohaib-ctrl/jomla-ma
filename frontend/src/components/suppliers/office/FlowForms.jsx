import { useState } from 'react';
import { useLabels } from '../../../i18n/useLabels';
import { cents, useAmounts } from './useOfficeBook';
import { forOrder, nowLocal, remaining, taskFor } from './officeInsights';
import { Save } from './RegisterForms';
import Icon from './OfficeIcon';

export function FollowButton({ book, open, target, id, name }) {
  const l = useLabels();
  const saved = taskFor(book,target,id);
  return <button type="button" onClick={() => open('reminder',saved || {target,targetId:id,name})}>
    <Icon name="bell" size={16}/>{saved ? [saved.due,saved.time].filter(Boolean).join(' ') :
      target === 'credit' ? l('أجل الأداء','Échéance','Due date') : l('متابعة','Suivi','Follow up')}</button>;
}

export function ReminderForm({ target: row, save, busy, error }) {
  const l = useLabels();
  const { target,targetId } = row;
  const credit = target === 'credit';
  return <form className="mo mo-form" onSubmit={event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    save({ kind:'reminder', target, targetId, due:data.get('due'), time:data.get('time'), note:data.get('note').trim() });
  }}>
    <fieldset disabled={busy || error === 'UNCERTAIN'}>
      <h3>{row.name}</h3>
      <div className="mo-fields">
        <label>{credit ? l('أجل التسديد','Échéance','Due date') : l('تاريخ المتابعة','Date de suivi','Follow-up date')}
          <input name="due" type="date" min="2000-01-01" max="2099-12-31" required defaultValue={row.due || nowLocal().day}/></label>
        <label>{l('الوقت بتوقيت المغرب','Heure du Maroc','Morocco time')}
          <input name="time" type="time" defaultValue={row.time || ''}/></label>
      </div>
      <label>{l('ملاحظة خاصة','Note privée','Private note')}<input name="note" maxLength={200} defaultValue={row.note || ''}/></label>
      <small>{l('التذكير كيبان غير فمكتبك. ما كيتصيفط والو للزبون.',
        'Ce rappel reste privé. Aucun envoi au client.','Only visible in your office. Nothing is sent to the customer.')}</small>
      {row.id && <button type="button" onClick={() => save({ kind:'done',target,targetId,reminderId:row.id })}>
        {credit ? l('حذف التذكير فقط','Retirer le rappel','Remove reminder only') : l('انتهت المتابعة','Clôturer le suivi','Complete follow-up')}</button>}
    </fieldset>
    <Save error={error} busy={busy} text={l('حفظ الموعد','Enregistrer le rappel','Save reminder')} retry={() => save()}/>
  </form>;
}

export function stageName(l,stage) {
  return ({
    prepared:l('تم التجهيز والحجز','Préparé et réservé','Prepared and reserved'),
    shipped:l('تم الإرسال','Expédié','Shipped'),
    delivered:l('تم التسليم','Livré','Delivered'),
    released:l('رجع للمخزون','Libéré','Released')
  })[stage] || l('بانتظار التجهيز','À préparer','Awaiting preparation');
}

export function OrderForm({ target:r, book, open, save, busy, error }) {
  const l = useLabels();
  const { money } = useAmounts();
  const a = r.decision?.agreement;
  const hold = forOrder(book,r._id);
  const stage = hold?.stage;
  const [tracking,setTracking] = useState('');
  const [action,setAction] = useState('');
  const product = book.products.find(p => p._id === a?.product?.id);
  if (!a || !product || a.currency !== 'MAD' || product.unitChanged || product.unit !== a.unit)
    return <p className="mo mo-error">{l('راجع المنتج ووحدة البيع والعملة في الاتفاق.','Vérifiez le produit, l’unité et la devise.','Check product, unit and agreed currency.')}</p>;
  const enough = Boolean(hold) || remaining(product) >= a.quantity;
  const options = !stage ? ['prepared'] : stage === 'prepared' ? ['shipped','delivered','released'] :
    stage === 'shipped' ? ['delivered','released'] : [];
  const labels = {
    prepared:l('تجهيز وحجز الكمية','Préparer et réserver','Prepare and reserve'),
    shipped:l('تسجيل الإرسال','Noter l’expédition','Record shipment'),
    delivered:l('تأكيد التسليم','Confirmer la livraison','Confirm delivery'),
    released:stage === 'shipped' ? l('استرجعت السلعة للمحل','Colis revenu en stock','Goods received back') :
      l('إلغاء الحجز','Libérer le stock','Release hold')
  };
  const checkout = () => open('sale',{rfqId:r._id, shipping:cents(a.shippingFee ?? 0), client:a.buyer, lines:[{
    productId:a.product.id, name:a.product.name, unit:a.unit, quantity:a.quantity, price:cents(a.unitPrice)
  }]});
  return <form className="mo mo-form" onSubmit={e => {
    e.preventDefault();
    if (options.includes(action)) save({ kind:'shipment', rfqId:r._id, stage:action, tracking:tracking.trim() });
  }}>
    <fieldset disabled={busy || error === 'UNCERTAIN'}>
      <div className="mo-flex"><strong>{r.buyerName}</strong><span>{stageName(l,stage)}</span></div>
      <p>{a.product.name} · {a.quantity} {a.unit} · {money(cents(a.totalPrice))}</p>
      {hold?.tracking && <strong>{l('رقم التتبع','Suivi','Tracking')}: <bdi>{hold.tracking}</bdi></strong>}
      <small>{l('تتبّع يدوي داخل مكتبك. ما كنرسلوا لا طلب للناقل ولا إشعار للزبون.',
        'Suivi interne, sans contact du transporteur ni du client.','Manual tracking only. No carrier or customer is contacted.')}</small>
      {!enough && <>
        <p className="mo-error">{l('المتاح أقل من المطلوب','Stock insuffisant','Insufficient stock')}: {remaining(product)} / {a.quantity}</p>
        <button type="button" onClick={() => open('count',product)}>{l('جرد المخزون','Inventaire','Count stock')}</button>
      </>}
      {enough && options.length > 0 && <div className="mo-tabs">{options.map(id =>
        <button type="button" key={id} aria-pressed={action === id} onClick={() => setAction(id)}>{labels[id]}</button>)}</div>}
      {action === 'shipped' && <label>{l('رقم التتبع (اختياري)','N° de suivi (facultatif)','Tracking code (optional)')}
        <input maxLength={80} value={tracking} onChange={e => setTracking(e.target.value)}/></label>}
      {enough && (!stage || stage === 'delivered') && !action && <button type="button" className="mo-primary" onClick={checkout}>
        {stage ? l('تسجيل البيع','Enregistrer la vente','Record sale') :
          l('تسليم مباشر وتسجيل البيع','Remise directe et vente','Direct handoff and sale')}</button>}
      {!action && <FollowButton book={book} open={open} target="request" id={r._id} name={r.buyerName}/>}
    </fieldset>
    {action && <Save error={error} busy={busy} retry={() => save()} text={l('تأكيد','Confirmer','Confirm') + ' · ' + labels[action]}/>}
  </form>;
}

export function ReturnForm({ target:doc, save, busy, error }) {
  const l = useLabels();
  const { money } = useAmounts();
  const lines = doc.lines.filter(line => line.quantity > (line.returned || 0));
  const [productId,setProduct] = useState(lines[0]?.productId);
  const [amount,setAmount] = useState('1');
  const [restock,setRestock] = useState(true);
  const [acknowledged,setAcknowledged] = useState(false);
  const item = lines.find(line => line.productId === productId);
  if (!item) return null;
  const max = item.quantity - (item.returned || 0);
  const quantity = Number(amount);
  const valid = Number.isSafeInteger(quantity) && quantity > 0 && quantity <= max;
  const value = valid ? quantity * item.price : 0;
  const offset = Math.min(value,doc.credit);
  const refund = value - offset;
  return <form className="mo mo-form" onSubmit={e => {
    e.preventDefault();
    if (valid && (!refund || acknowledged)) save({kind:'return', saleId:doc.id, productId, quantity, restock, confirmRefund:refund,
      reason:new FormData(e.currentTarget).get('reason').trim()});
  }}>
    <fieldset disabled={busy || error === 'UNCERTAIN'}>
      <h3>#{doc.number} · {doc.client?.name}</h3>
      <label>{l('السلعة','Produit','Product')}
        <select value={productId} onChange={e => { setProduct(e.target.value); setAmount('1'); setAcknowledged(false); }}>
          {lines.map(r => <option key={r.productId} value={r.productId}>{r.name}</option>)}</select></label>
      <label>{l('الكمية الراجعة','Quantité retournée','Returned quantity')} · {item.unit} / {max}
        <input type="number" required min={1} step={1} max={max} value={amount} onChange={e => { setAmount(e.target.value); setAcknowledged(false); }}/></label>
      <label>{l('السبب','Motif','Reason')}<input required maxLength={140} name="reason"/></label>
      <label>{l('حالة السلعة','État du produit','Item condition')}<select value={restock ? 'yes' : 'no'} onChange={e => setRestock(e.target.value === 'yes')}>
        <option value="yes">{l('صالحة للبيع، رجّعها للمخزون','Remettre en stock','Return to stock')}</option>
        <option value="no">{l('تالفة، ما ترجعش للمخزون','Endommagé, ne pas remettre en stock','Damaged, do not restock')}</option>
      </select></label>
      <div className="mo-flex"><strong>{l('ينقص من الكريدي','Crédit déduit','Credit reduction')}: {money(offset)}</strong>
        <strong>{l('المبلغ للزبون','Remboursement','Refund')}: {money(refund)}</strong></div>
      <small>{l('التسجيل ما كيحوّل حتى فلوس.','Aucun paiement automatique.','No money is transferred.')}</small>
      {refund > 0 && <label className="mo-confirm" key={productId + ':' + quantity}><input type="checkbox" required checked={acknowledged} onChange={e => setAcknowledged(e.target.checked)}/>
        {l('رجّعت المبلغ للزبون','Client remboursé','I already refunded the customer')}</label>}
    </fieldset>
    <Save error={error} busy={busy} disabled={!valid || (refund > 0 && !acknowledged)} retry={() => save()} text={l('تأكيد الإرجاع','Confirmer le retour','Confirm return')}/>
  </form>;
}
