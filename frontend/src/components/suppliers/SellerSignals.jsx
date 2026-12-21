import { useEffect, useRef, useState } from 'react';
import { apiRequest } from '../../api/config';
import { getSessionToken } from '../../api/session';
import { useLabels,formatMoney } from '../../i18n/useLabels';
import { useTranslation } from '../../i18n/LanguageContext';
import AtlasDialog from '../common/AtlasDialog';
import { demandRows, marketComparison } from './marketSignals';
import { matchText } from './office/opportunities';
import useOfficeClock from './office/useOfficeClock';

function Benchmark({product,owner}) {
  const l=useLabels(), {lang}=useTranslation();
  const [qty,setQty]=useState(product.moq || 1);
  const [state,setState]=useState(null);
  const request=useRef(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  const money=n=>formatMoney(n,product.currency,lang);
  async function compare(){
    const ctrl=new AbortController(), token=getSessionToken(), quantity=Number(qty);
    if(!Number.isSafeInteger(quantity) || quantity<(product.moq||1))return;
    request.current?.abort();request.current=ctrl;setState('loading');
    try {
      const path='/products/'+product._id+'/comparable?quantity='+quantity+'&limit=50';
      const read=page=>apiRequest(path+'&page='+page,{token:'',cache:'no-store',signal:ctrl.signal});
      const data=await read(1);
      if(!Number.isSafeInteger(data.total)||data.total>500)throw Error();
      const offers=[...data.offers];
      for(let i=2;i<=Math.ceil(data.total/50);i++){
        const next=await read(i);
        if(next.total!==data.total || next.quantity!==quantity || next.anchorId!==product._id)throw Error();
        offers.push(...next.offers);
      }
      if(new Set(offers.map(p=>p._id)).size!==offers.length)throw Error();
      if(!ctrl.signal.aborted && getSessionToken()===token)
        setState(marketComparison({...data,offers},product,owner,quantity)||'empty');
    }catch{if(!ctrl.signal.aborted)setState('failed');}
  }
  return <div className="seller-benchmark">
    <div className="seller-flex">
      <label>{l('الكمية','Quantité','Quantity')} · {product.unit}
        <input type="number" min={product.moq||1} value={qty} onChange={e=>{request.current?.abort();setQty(e.target.value);setState(null);}}/></label>
      <button onClick={compare} disabled={state==='loading'|| !Number.isSafeInteger(+qty) || +qty<(product.moq||1)}>
        {l('قارن الثمن','Comparer les prix','Compare prices')}</button>
    </div>
    <div role="status">
      {state==='loading' && l('مقارنة…','Comparaison…','Comparing…')}
      {state==='failed' && l('تعذّرت المقارنة الكاملة. أعد المحاولة.','Comparaison indisponible. Réessayez.','Full comparison unavailable. Retry.')}
      {state==='empty' && l('ما كايناش أثمنة كافية للمقارنة بهاد الكمية.','Pas assez de prix comparables.','Not enough comparable prices at this quantity.')}
      {state?.count && <>
        <p>{l('ثمنك','Votre prix','Your price')} <bdi>{money(state.ours)}</bdi> · {l('وسيط الأثمنة','Prix médian','Median price')} <bdi>{money(state.median)}</bdi></p>
        <small>{l('عدد المورّدين الآخرين','Autres fournisseurs','Other suppliers')} · {state.count}. {l('أقل ثمن منشور لكل مورّد لنفس الكمية، بلا توصيل. السلع متشابهة وقد تختلف الجودة.',
          'Minimum public par fournisseur, même quantité, hors livraison. Qualité variable.',
          'Lowest public price per supplier for this quantity, excluding freight. Quality may differ.')}</small>
      </>}
    </div>
  </div>;
}

function Demand({catalogue,requests,owner}) {
  const now=useOfficeClock(), l=useLabels();
  const [search,setSearch]=useState(''), [limit,setLimit]=useState(10);
  const rows=demandRows(catalogue,requests,now.getTime()).filter(r=>r.product.name.toLowerCase().includes(search.trim().toLowerCase()));
  return <div className="seller-report">
    <p>{l('طلبات الثمن على منتجاتك المنشورة فآخر 7 أيام مقارنة بالـ7 اللي قبلها. قبول العرض ما كيعنيش البيع.',
      'Demandes sur vos articles publiés, sur deux périodes consécutives de 7 jours. Un devis accepté ne vaut pas vente.',
      'Quote requests for listed products in the last 7 days versus the previous 7. Acceptance is not a sale.')}</p>
    <input type="search" aria-label={l('بحث في الطلب','Rechercher','Search demand')} placeholder={l('اسم المنتج','Nom du produit','Product name')} value={search} onChange={e=>{setSearch(e.target.value);setLimit(10);}}/>
    {!rows.length && <p>{l('ما كاين حتى منتج مطابق.','Aucun produit.','No matching products.')}</p>}
    {rows.slice(0,limit).map(({product,current,previous,accepted,estimate})=>
      <article key={product._id} className="seller-line">
        <div className="seller-flex"><strong>{product.name}</strong>
          <b>{l('طلبات الثمن','Demandes','Requests')} · {current}</b></div>
        <small>{l('الأسبوع السابق','Semaine précédente','Previous week')} · {previous??'—'}　{l('مقبولة من الطلبات الجديدة','Acceptées sur la période','Accepted from new requests')} · {accepted}</small>
        {previous!==null && current!==previous && <span>
          {current>previous ? l('الطلب طالع. تأكد من الكمية المتاحة.','Demande en hausse. Vérifiez le stock.','Demand rose. Check stock.') :
           l('الطلب نقص. راجع الثمن والحد الأدنى.','Baisse. Vérifiez le prix et le minimum.','Demand fell. Check price and minimum.')}</span>}
        {estimate!==null && <span>{l('تقدير الطلبات للأسبوع الجاي','Estimation semaine prochaine','Next week’s estimated requests')} · {estimate}</span>}
        <Benchmark product={product} owner={owner}/>
      </article>)}
    {rows.length>limit && <button onClick={()=>setLimit(limit+20)}>{l('عرض المزيد','Voir plus','Show more')}</button>}
    <small>{l('التقدير كيستعمل 10 أسابيع من طلباتك وكيختفي إلا كانت البيانات قليلة أو الخطأ كبير.',
      'Estimation sur 10 semaines, masquée si les données sont insuffisantes ou les erreurs trop élevées.',
      'Estimates use 10 weeks of requests and are hidden for sparse data or large errors.')}</small>
  </div>;
}

export default function SellerSignals({catalogue,requests,owner,matches,onOpportunity,onTab,refresh,compact}) {
  const l=useLabels();
  const [view,setView]=useState('');
  const title=l('الطلب والمنافسة','Demande et concurrence','Demand and competition');
  const leads=l('فرص مناسبة','Opportunités ciblées','Matching leads');
  const best=matches?.values().next().value;
  const count=requests && requests.filter(r=>{const t=Date.now()-Date.parse(r.createdAt);return t>=0 && t<7*86400000;}).length;
  return <>{compact ?
    <button type="button" disabled={!catalogue||!requests} onClick={()=>setView('demand')}>
      <strong>{count===false || count==null?'—':count}</strong>
      <small>{l('طلبات 7 أيام','Demandes 7 j','7-day requests')} · {title}</small>
    </button> : <section className="seller-signals">
    <div className="seller-flex">
      <button className="seller-action" type="button" disabled={!catalogue||!requests} onClick={()=>setView('demand')}>{title}</button>
      <button type="button" onClick={()=>best?setView('leads'):onTab('sourcing')}>
        {best ? leads+' ('+matches.size+')' : l('فرص التوريد','Demandes d’achat','Buying requests')}</button>
    </div>
    {best && <button type="button" className="seller-lead" onClick={()=>onOpportunity(best.request)}>
      <strong>{best.request.productName} · {best.request.quantity} {best.request.unit}</strong>
      <small>{best.request.buyerCity} · {l('راجع الطلب','Voir la demande','Review request')}</small></button>}
    {(catalogue===false||requests===false) && <button onClick={refresh}>{l('إعادة تحميل البيانات','Recharger les données','Reload data')}</button>}
    </section>}
    {view && <AtlasDialog title={view==='demand'?title:leads} subtitle={l('متجري','Ma boutique','My store')} onClose={()=>setView('')}>
      {view==='demand' && catalogue && requests && <Demand catalogue={catalogue} requests={requests} owner={owner}/>}
      {view==='leads' && <div className="seller-report">
        <small>{l('من الطلبات المفتوحة المحمّلة. راجع المواصفات قبل العرض.','Demandes ouvertes chargées. Vérifiez les détails.','From loaded open requests. Review specifications before quoting.')}</small>
        {Array.from(matches.values(),m=><article key={m.request._id} className="seller-line">
          <strong>{m.request.productName} · {m.request.quantity} {m.request.unit}</strong>
          <small>{m.request.buyerCity} · {matchText(l,m)}</small>
          {m.nearby && <span>{l('نفس مدينة المنتج','Même ville','Same city')}</span>}
          <button onClick={()=>{setView('');onOpportunity(m.request);}}>{l('راجع الطلب','Voir la demande','Review request')}</button>
        </article>)}
      </div>}
    </AtlasDialog>}
  </>;
}
