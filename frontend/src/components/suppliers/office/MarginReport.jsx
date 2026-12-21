import {useState} from 'react';
import {useLabels} from '../../../i18n/useLabels';
import {useAmounts} from './useOfficeBook';
import {profitability,idleStock} from './profitability';

export default function MarginReport({book,days,instant,open}){
  const l=useLabels(), {money}=useAmounts();
  const [view,setView]=useState('products'),[limit,setLimit]=useState(5);
  const stalled=view==='stock';
  const list=stalled?idleStock(book,instant):profitability(book,days,instant)?.[view];
  return <section className="mo-card mo-list seller-margin">
    <h2>{stalled?l('مخزون بلا مبيعات مسجلة منذ 30 يوم','Stock sans ventes depuis 30 jours','Stock with no sales in 30 days'):
      l('المردودية حسب الربح الإجمالي','Classement par marge brute','Ranked by gross profit')+' · '+days+' '+l('يوم','j','d')}</h2>
    <div className="mo-tabs">{[['products',l('السلع','Articles','Items')],['customers',l('الزبناء','Clients','Customers')],['stock',l('السلع الراكدة','Stock dormant','Idle stock')]]
      .map(([id,name])=><button type="button" key={id} aria-pressed={view===id} onClick={()=>{setLimit(5);setView(id);}}>{name}</button>)}</div>
    <small>{stalled ? l('القيمة بالتكلفة للمتاح فقط. كنشترط جرد من 30 يوم على الأقل.',
        'Coût du disponible. Dernier inventaire il y a 30 jours ou plus.',
        'Available units at cost. Last counted at least 30 days ago.') :
        l('بعد تكلفة السلعة والمرتجعات، بلا شحن ولا مصاريف عامة. الكريدي محسوب حتى قبل التحصيل.',
        'Après coût des articles et retours, hors livraison et frais généraux. Crédit inclus.',
        'After goods costs and returns, excluding freight and overhead. Includes unpaid credit.')}</small>
    {view==='customers' && <small>{l('البيوع المرتبطة بزبون فقط.','Ventes associées à un client uniquement.','Named customer sales only.')}</small>}
    {!list && <p role="alert">{l('تفاصيل البيع ناقصة. تعذر حساب الترتيب.','Détails de vente incomplets. Classement indisponible.','Incomplete sale details. Ranking unavailable.')}</p>}
    {list?.length===0 && <p>{l('ما كايناش بيانات كافية لهاد الترتيب.','Données insuffisantes.','Insufficient data for this ranking.')}</p>}
    {list?.slice(0,limit).map(r=>stalled ?
      <article key={r.product._id} className="mo-line">
        <span>{r.product.name}<small>{r.free} {r.product.unit} · {money(r.capital)}</small></span>
        <button type="button" onClick={()=>open('count',r.product)}>{l('مراجعة الجرد','Contrôler le stock','Review stock')}</button>
      </article> :
      <article key={r.id} className="seller-line">
        <div className="mo-flex"><strong>{r.name}</strong>
          <bdi className={r.profit<0?'mo-shortfall':''}>{money(r.profit)} · {r.margin===null?'—':r.margin.toFixed(1)+'%'}</bdi>
        </div>
        <small>{l('المبيعات','Ventes','Sales')} {money(r.revenue)} · {l('التكلفة','Coût','Cost')} {money(r.cost)} · {view==='products'?r.units+' '+r.unit:l('عدد الطلبات','Commandes','Orders')+' '+r.orders}</small>
      </article>)}
    {list?.length>limit && <button type="button" onClick={()=>setLimit(limit+20)}>{l('عرض المزيد','Voir plus','Show more')}</button>}
  </section>;
}
