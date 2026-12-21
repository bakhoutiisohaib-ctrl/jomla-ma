import { useEffect, useRef, useState } from 'react';
import { useLabels, formatMoney } from '../../i18n/useLabels';
import { useTranslation } from '../../i18n/LanguageContext';
import AtlasDialog from '../common/AtlasDialog';
import { getSessionToken } from '../../api/session';
import { priceChange, readCatalogue, commitPrices } from './sellerData';

export default function BulkPrices({refresh}) {
  const l = useLabels(), [open,setOpen] = useState(false);
  return <>
    <button type="button" className="seller-action" onClick={()=>setOpen(true)}>{l('تعديل الأثمنة دفعة واحدة','Modifier les prix en lot','Bulk edit prices')}</button>
    {open && <PriceDialog close={changed=>{setOpen(false); if (changed) refresh();}}/>}
  </>;
}

function PriceDialog({close}) {
  const l = useLabels(), {lang} = useTranslation();
  const [data,setData] = useState(null), [search,setSearch] = useState(''), [percent,setPercent] = useState('5');
  const [sign,setSign] = useState(1), [chosen,setChosen] = useState(new Set()), [plan,setPlan] = useState(null);
  const [saving,setSaving] = useState(false), [done,setDone] = useState(0), [result,setResult] = useState(null);
  const [limit,setLimit] = useState(20), [failed,setFailed] = useState(false);
  const control = useRef(null), lock = useRef(false), top = useRef(null);
  useEffect(()=>{
    const c = new AbortController();
    control.current = c;
    readCatalogue(c.signal).then(rows=>{if (!c.signal.aborted) setData(rows);})
      .catch(()=>{if (!c.signal.aborted) setFailed(true);});
    return ()=>c.abort();
  },[]);
  const points = /^\d{1,3}([.,]\d{1,2})?$/.test(percent) ? sign * Math.round(Number(percent.replace(',','.')) * 100) : 0;
  const rows = (data || []).map(p=>({p, change:priceChange(p,points)}));
  const matches = rows.filter(({p})=>[p.category,p.name].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  const selected = rows.filter(({p,change})=>change && chosen.has(p._id));
  const reset = ()=>{setChosen(new Set());setLimit(20);};
  const select = (subset,yes)=>{
    const next = new Set(chosen);
    for(const {p,change} of subset) if(change) yes ? next.add(p._id) : next.delete(p._id);
    setChosen(next);
  };
  const counts = {saved:0,changed:0,review:0,uncertain:0};
  if(result) for(const value of result.values()) counts[value]++;
  const visible = plan ? plan.rows.filter(({p})=>!result || result.get(p._id)!=='saved') : matches;
  const message = {
    saved:l('تم','Enregistré','Saved'),
    changed:l('تغيّر المنتج. راجعه من جديد.','Produit modifié. Vérifiez-le.','Product changed. Review again.'),
    review:l('راجع المنتج والمتجر والصور','Vérifiez produit, boutique et photos','Check listing, store and photos'),
    uncertain:l('الحفظ غير مؤكد','Enregistrement non confirmé','Save unconfirmed'),
    waiting:l('لم يُرسل','Non envoyé','Not sent')
  };
  const retryable = ({p})=>!result || !result.has(p._id) || result.get(p._id)==='uncertain';
  function review() {
    const bytes = window.crypto.getRandomValues(new Uint8Array(16));
    setPlan({rows:selected, key:Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')});
    setLimit(20); top.current?.focus();
  }
  async function submit() {
    if(lock.current) return;
    lock.current = true;
    const token = getSessionToken(), signal = control.current.signal;
    const items = plan.rows.filter(retryable).map(row=>row.change);
    setSaving(true); setDone(0);
    try {
      const updated = await commitPrices(items,plan.key,signal,setDone);
      if(!signal.aborted && token===getSessionToken()){
        setResult(new Map([...(result||[]),...updated]));
        setLimit(20); top.current?.focus();
      }
    } finally { lock.current=false; if(!signal.aborted) setSaving(false); }
  }
  const pricePair = (from,to) => <span>{l('قبل','Avant','Before')} <bdi>{from}</bdi> · {l('بعد','Après','After')} <bdi>{to}</bdi></span>;
  const step = result ? l('نتيجة التعديل','Résultat','Results') : plan ? l('مراجعة الأثمنة','Aperçu des prix','Review prices') :
    l('تعديل الأثمنة','Modifier les prix','Edit prices');
  return <AtlasDialog title={step} subtitle={l('منتجاتي','Mes produits','Products')} busy={saving}
    onClose={()=>{if(!lock.current)close(!!result);}}>
    <div className="price-batch" ref={top} tabIndex="-1">
      {failed ? <p role="alert">{l('تعذر تحميل اللائحة كاملة. أعد فتحها.','Liste incomplète. Rouvrez-la.','Incomplete catalogue. Reopen to retry.')}</p> :
       !data ? <p role="status">{l('تحميل المنتجات…','Chargement…','Loading…')}</p> : <>
      {!plan && <>
        <p>{l('المنتجات المنشورة بثمن محدد. التعديل كيشمل حتى أثمنة الكميات.','Articles publiés à prix fixe, paliers compris.','Published fixed prices, including all quantity tiers.')}</p>
        <div className="seller-flex">
          <select aria-label={l('نوع التعديل','Action','Action')} value={sign} onChange={e=>{setSign(Number(e.target.value));reset();}}>
            <option value={1}>{l('زيادة','Hausse','Increase')}</option><option value={-1}>{l('تخفيض','Baisse','Decrease')}</option>
          </select>
          <label>{l('النسبة','Taux','Rate')} % <input type="text" inputMode="decimal" value={percent} onChange={e=>{setPercent(e.target.value);reset();}}/></label>
        </div>
        {(!points || points<=-10000 || points>10000) && <p role="alert">{l('اختر نسبة موجبة حتى 100% مع إبقاء الثمن فوق الصفر.','Taux positif jusqu’à 100 %, prix final positif.','Use a positive rate up to 100%, keeping prices above zero.')}</p>}
        <input type="search" value={search} aria-label={l('تصفية المنتجات','Filtrer','Filter')} placeholder={l('الاسم أو الفئة','Nom ou catégorie','Name or category')} onChange={e=>{setSearch(e.target.value);setLimit(20);}}/>
        <div className="seller-flex">
          <button type="button" onClick={()=>select(matches,true)}>{l('اختيار كل النتائج','Tout sélectionner','Select all matches')} ({matches.filter(r=>r.change).length})</button>
          <button type="button" onClick={reset}>{l('إلغاء الاختيار','Effacer','Clear selection')}</button>
        </div>
        <button className="primary" disabled={!selected.length} onClick={review}>{l('مراجعة الاختيار','Vérifier la sélection','Review selection')} ({selected.length})</button>
      </>}
      {plan && !result && <p>{l('راجع كل الأثمنة قبل اعتمادها. كل منتج كيتحفظ بوحدو.','Chaque article est enregistré séparément. Vérifiez les prix.','Check all prices. Each listing saves separately.')} <bdi>{sign>0?'+':'−'}{percent}% · {plan.rows.length}</bdi></p>}
      {result && <p role="status">{l('تم الحفظ','Enregistrés','Saved')} {counts.saved} / {plan.rows.length} · {l('باقي للمراجعة','À vérifier','To review')} {visible.length}</p>}
      {plan && <div className="seller-flex">
        {!result && <button disabled={saving} onClick={()=>{setPlan(null);setLimit(20);}}>{l('رجوع','Retour','Back')}</button>}
        {visible.some(retryable) && <button className="primary" disabled={saving} onClick={submit}>
          {saving ? l('جارٍ الحفظ','Enregistrement','Saving')+' · '+done :
            result ? l('استكمال غير المؤكد','Reprendre','Resume unconfirmed') : l('تأكيد تعديل الأثمنة','Confirmer les prix','Confirm price changes')}</button>}
      </div>}
      {visible.slice(0,limit).map(row=>{
        const {p,change}=row;
        const format=n=>formatMoney(n,p.currency,lang);
        return <article key={p._id} className="seller-line">
          <label>{!plan && <input type="checkbox" disabled={!change} checked={chosen.has(p._id)} onChange={e=>select([row],e.target.checked)}/>} {p.name}</label>
          {change ? <>{pricePair(format(p.price),format(change.price))}
            {p.priceTiers?.map((t,i)=><small key={t.minQty}>{t.minQty} {p.unit} · {pricePair(format(t.price),format(change.tiers[i]))}</small>)}</> :
            <small>{l('خارج التعديل أو الثمن ما تبدّلش','Non applicable ou inchangé','Ineligible or unchanged')}</small>}
          {result && <strong>{message[result.get(p._id)||'waiting']}</strong>}
        </article>;
      })}
      {visible.length > limit && <button onClick={()=>setLimit(n=>n+40)}>{l('عرض المزيد','Voir plus','Show more')}</button>}
      {!visible.length && !plan && <p>{l('لا توجد نتائج','Aucun résultat','No results')}</p>}
      </>}
    </div>
  </AtlasDialog>;
}
