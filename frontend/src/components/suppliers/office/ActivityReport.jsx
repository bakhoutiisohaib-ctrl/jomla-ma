import MarginReport from './MarginReport';
import { useState } from 'react';
import useOfficeClock from './useOfficeClock';
import { useLabels } from '../../../i18n/useLabels';
import { useAmounts } from './useOfficeBook';
import { nowLocal, compare, productActivity, profitReview } from './officeInsights';

export default function ActivityReport({ book, requests, loaded, open }) {
  const l = useLabels();
  const { money } = useAmounts();
  const [days,setDays] = useState(7);
  const [showAll,setShowAll] = useState(false);
  const instant = useOfficeClock();
  const { day:today, time } = nowLocal(instant);
  const [current,previous] = compare(book,days,instant);
  const review = profitReview(current,previous);
  const advice = review && {
    sales:[l('نقصت المبيعات الصافية بـ','Baisse des ventes nettes de','Net sales fell by'),
      l('راجع المرتجعات وطلبات الثمن اللي كتسنى جوابك.','Vérifiez les retours et les demandes sans réponse.',
        'Check returns and unanswered quote requests.')],
    cost:[l('زادت تكلفة السلع المباعة بـ','Hausse du coût des ventes de','Cost of goods sold rose by'),
      l('قارن تكلفة القطعة بثمن البيع.','Comparez le coût unitaire au prix de vente.',
        'Compare unit cost to selling price.')],
    expenses:[l('زادت المصاريف بـ','Hausse des dépenses de','Expenses rose by'),
      l('راجع أكبر المصاريف المسجّلة فهاد الفترة.','Vérifiez les dépenses les plus élevées de la période.',
        'Review the largest expenses recorded this period.')]
  }[review.key];
  const products = productActivity(book,requests,today);
  const metrics = [
    ['sales',l('المبيعات بعد الإرجاع','Ventes nettes','Net sales')],
    ['expenses',l('المصاريف','Dépenses','Expenses')],
    ['profit',l('الربح التقديري','Résultat estimé','Estimated profit')]
  ];
  return <>
    <section className="mo-card mo-list">
      <div className="mo-flex"><h2>{l('مقارنة الفترات','Comparer les périodes','Compare periods')}</h2>
        <div className="mo-tabs">{[[1,l('اليوم','Aujourd’hui','Today')],[7,l('7 أيام','7 jours','7 days')],[30,l('30 يوم','30 jours','30 days')]]
          .map(([id,title]) => <button key={id} type="button" aria-pressed={days === id} onClick={() => setDays(id)}>{title}</button>)}</div></div>
      <small>{l('نفس عدد الأيام حتى','Même durée en jours jusqu’à','Equal periods through')} <bdi>{time}</bdi> {l('بتوقيت المغرب فآخر نهار من كل فترة. غير العمليات المسجلة.',
        'au Maroc le dernier jour de chaque période. Opérations enregistrées uniquement.',
        'Morocco time on the last day of each period. Recorded entries only.')}</small>
      <div className="mo-comparison">
        <div><span/><span>{l('الحالية','Actuelle','Current')}</span><span>{l('السابقة','Précédente','Prior')}</span><span>{l('الفرق','Écart','Change')}</span></div>
        {metrics.map(([key,label]) => {
          const diff = current[key]-previous[key];
          return <div key={key}><strong>{label}</strong><span>{money(current[key])}</span><span>{money(previous[key])}</span>
            <bdi>{diff > 0 ? '+' : ''}{money(diff)}</bdi></div>;
        })}
      </div>
      <small>{l('المحل','Comptoir','Counter')}: {money(current.counter)} · {l('الموقع','Site','Website')}: {money(current.site)}</small>
      {advice && <p><strong>{advice[0]} <bdi>{money(review.delta)}</bdi>.</strong> {advice[1]}</p>}
    </section>
    <MarginReport book={book} days={days} instant={instant} open={open}/>
    <section className="mo-card mo-list">
      <h2>{l('اهتمام الزبائن بالمنتجات','Intérêt par produit','Product interest')}</h2>
      <small>{l('الترتيب حسب طلبات الثمن ثم المشاهدات، لكل الفترات.',
        'Par demandes de devis puis vues, toutes périodes.','By quote requests, then views, all time.')}</small>
      {!products.length && <p>{l('ما كايناش منتجات منشورة.','Aucun produit publié.','No published products.')}</p>}
      {(showAll ? products : products.slice(0,5)).map(({product:p,inquiries,accepted,units,cover}) => <article key={p._id} className="mo-line">
        <span>{p.name}
          <small>{l('المشاهدات','Vues','Views')}: {p.views ?? '—'} · {l('طلبات الثمن','Demandes','Inquiries')}: {loaded.rfq ? inquiries : '—'}
            {' · '}{l('عروض مقبولة','Acceptés','Accepted')}: {loaded.rfq ? accepted : '—'} · {l('المبيع','Vendu','Sold')}: {units} {p.unit}</small>
          {loaded.rfq && !inquiries && p.views > 0 && <small>{l('مشاهدات بلا طلب ثمن. راجع الثمن والحد الأدنى للطلب.',
            'Vues sans demande. Vérifiez prix et minimum.','Views without inquiries. Check price and minimum quantity.')}</small>}
          {cover !== undefined && <small>{l('أيام المخزون المتوقعة بوتيرة آخر 7 أيام','Jours de stock estimés au rythme des 7 derniers jours',
            'Estimated days of stock at the last 7 days’ pace')}: {cover}</small>}
        </span>
        {p.currency === 'MAD' && !p.unitChanged && <button type="button" onClick={() => open('count',p)}>{l('الجرد','Inventaire','Count')}</button>}
      </article>)}
      {products.length > 5 && <button type="button" onClick={() => setShowAll(!showAll)}>
        {showAll ? l('عرض أقل','Réduire','Show less') : l('عرض الكل','Tout voir','Show all')}</button>}
    </section>
  </>;
}
