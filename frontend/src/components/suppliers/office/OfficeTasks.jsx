import { useEffect, useMemo, useRef, useState } from 'react';
import { useLabels, notificationLabel } from '../../../i18n/useLabels';
import { useTranslation } from '../../../i18n/LanguageContext';
import { isDirectNotice } from '../../common/DirectConversation';
import { low, useAmounts } from './useOfficeBook';
import { nowLocal, ready, dueAt, remaining, finished, forOrder, prioritise, age, productActivity } from './officeInsights';
import { matchText, nextCustomer } from './opportunities';
import { quoteStock, stockMessage } from './quoteCheck';
import Icon from './OfficeIcon';

export function useTasks({ book, requests, notices, onRequest, onNotice, opportunities, onOpportunity, open, scope }) {
  const l = useLabels();
  const { lang } = useTranslation();
  const { money } = useAmounts();
  const [now,setNow] = useState(() => nowLocal());
  const storageKey = 'jomla:task-order:' + scope;
  const [preference,setPreference] = useState(() => {
    try { return localStorage.getItem(storageKey) || 'all'; } catch { return 'all'; }
  });
  const [filter,setFilter] = useState('all');
  const [expanded,setExpanded] = useState(false);
  const section = useRef();
  useEffect(() => {
    const tick = () => setNow(nowLocal());
    const id = setInterval(tick, 30000);
    window.addEventListener('focus',tick);
    return () => { clearInterval(id); window.removeEventListener('focus',tick); };
  }, []);
  const options = [
    ['all',l('الكل','Tout','All')], ['orders',l('طلبات','Demandes','Requests')],
    ['messages',l('رسائل','Messages','Messages')], ['stock',l('مخزون','Stock','Stock')],
    ['credit',l('كريدي','Crédit','Credit')], ['follow',l('متابعة','Suivi','Follow-up')]
  ];
  const rows = [];
  const catalogue = new Map((book?.products || []).map(p => [p._id,p]));
  const add = (type,id,rank,when,icon,title,info,run,edit,summary,shortfall = false) =>
    rows.push({ type,id:type + ':' + id,rank,when:when || '',icon,title,info,run,edit,summary,shortfall });
  const requestTasks = new Map();
  for (const r of book?.reminders || []) {
    const isCredit = r.target === 'credit';
    const doc = book.documents.find(d => d.id === r.targetId);
    const request = r.target === 'request' && requests.find(q => q._id === r.targetId);
    const alert = () => open('reminder',r);
    if (request && ['pending','accepted'].includes(request.status)) {
      requestTasks.set(request._id,r);
      continue;
    }
    const due = ready(r,now);
    const title = (isCredit ? l('تحصيل','Encaisser','Collect') + ' ' + money(doc?.credit) :
      l('متابعة','Suivi','Follow up')) + ' · ' + r.name;
    const info = [r.due < now.day ? l('فات الموعد','En retard','Overdue') : '', r.due, r.time, r.note].filter(Boolean).join(' · ');
    const run = isCredit && doc?.credit ? () => open('payment',doc) : request ? () => onRequest(request) :
      doc ? () => open('receipt',doc) : alert;
    add(isCredit ? 'credit' : 'follow',r.id,due ? 0 : 4,dueAt(r),isCredit ? 'credit-card' : 'bell',
      title,info,run,run === alert ? null : alert);
  }
  for (const r of requests) {
    const task = requestTasks.get(r._id);
    const urgent = task && ready(task,now);
    const schedule = task ? ' · ' + [task.due,task.time,task.note].filter(Boolean).join(' ') : '';
    const edit = () => open('reminder',task || { target:'request',targetId:r._id,name:r.buyerName });
    const elapsed = age(r.createdAt,now.day);
    if (r.status === 'pending') {
      const waited = elapsed > 0 ? ' · ' + l('أيام الانتظار','Jours d’attente','Days waiting') + ': ' + elapsed : '';
      const check = quoteStock(r,catalogue.get(r.productId?._id));
      const gap = check?.missing ? stockMessage(l,check,true) : '';
      const details = gap ? [r.productId.name,stockMessage(l,check)].filter(Boolean).join(' · ') :
        [r.productId?.name,r.quantity,r.productId?.unit].filter(Boolean).join(' ');
      add('orders',r._id,urgent ? 0 : elapsed > 0 ? 1 : 2,urgent ? dueAt(task) : r.createdAt,'clipboard-list',
        l('جاوب على طلب الثمن','Proposer un prix','Reply to request') + ' · ' + r.buyerName,
        details + waited + schedule,() => onRequest(r),edit,gap,Boolean(gap));
    }
    if (book && r.status === 'accepted' && !finished(book,r._id)) {
      const shipment = forOrder(book,r._id);
      const title = shipment?.stage === 'delivered' ? l('سجّل البيع','Enregistrer la vente','Record sale') :
        shipment?.stage === 'shipped' ? l('تتبّع التسليم','Suivre la livraison','Check delivery') :
        shipment ? l('جهّز الإرسال','Expédier','Dispatch') : l('عرض مقبول','Devis accepté','Accepted quote');
      add('orders',r._id,urgent ? 0 : 2,urgent ? dueAt(task) : r.createdAt,'box',title + ' · ' + r.buyerName,
        (r.decision?.agreement?.product?.name || '') + schedule,() => open('order',r),edit);
    }
  }
  for (const n of notices) {
    if (n.readAt || !(isDirectNotice(n) || (n.resourceType === 'rfq' && n.resourceId && n.type === 'message_received'))) continue;
    add('messages',n._id,age(n.createdAt,now.day) > 0 ? 1 : 2,n.createdAt,'message-square-text',
      notificationLabel(n.type,lang), n['title' + (lang === 'ar' ? 'Ar' : lang === 'fr' ? 'Fr' : 'En')] || n.title,() => onNotice(n));
  }
  const activity = useMemo(() => book ? productActivity(book,[],now.day) : [],[book,now.day]);
  const soon = new Map(activity.filter(i => i.cover > 0 && i.cover <= 3 && i.product.currency === 'MAD')
    .map(i => [i.product._id,i]));
  for (const p of book?.products || []) {
    const forecast = soon.get(p._id);
    if (!low(p) && !forecast) continue;
    const qty = remaining(p);
    const stock = l('المتاح','Disponible','Available') + ': ' + qty + ' ' + p.unit;
    const days = forecast?.cover;
    const summary = forecast && l(['','يكفي نهار تقريباً','يكفي يومين تقريباً','يكفي 3 أيام تقريباً'][days],
      'Stock ≈ ' + days + ' j', 'About ' + days + (days === 1 ? ' day left' : ' days left'));
    const hint = forecast ? [summary,stock,l('مبيعات آخر 7 أيام','Ventes sur 7 jours','Sold in 7 days') +
      ' · ' + forecast.week + ' ' + p.unit].join(' · ') : stock;
    add('stock',p._id,qty ? 3 : 1,'','alert-triangle',p.name,hint,() => open('count',p),null,summary);
  }
  if (opportunities && onOpportunity) {
    const shortage = m => m.free !== null && m.free < m.request.quantity;
    const best = [...opportunities.values()].sort((a,b) => Number(shortage(a))-Number(shortage(b)) || b.score-a.score).slice(0,3);
    for (const match of best) {
      const r = match.request;
      add('orders','source-'+r._id,shortage(match) ? 5 : 3,r.createdAt,'shopping-bag',
        l('فرصة توريد','Demande d’achat','Buying request') + ' · ' + r.productName,
        [r.quantity + ' ' + r.unit,r.buyerCity,matchText(l,match)].filter(Boolean).join(' · '),
        () => onOpportunity(r),null,matchText(l,match,true),shortage(match));
    }
  }
  const follow = useMemo(() => book && nextCustomer(book,now.day),[book,now.day]);
  if (follow) {
    const { client, days, item } = follow;
    const summary = l('آخر شراء قبل ' + days + ' يوم','Dernier achat il y a ' + days + ' j','Last order ' + days + ' days ago');
    const note = [l('سول الزبون واش محتاج يعاود الطلب','Vérifier si le client souhaite recommander',
      'Check whether the customer needs to reorder'),item].filter(Boolean).join(' · ').slice(0,200);
    add('follow','inactive-'+client.id,5,client.lastPurchase,'users',
      l('اقتراح متابعة','Suivi suggéré','Suggested follow-up') + ' · ' + client.name,
      [summary,item].filter(Boolean).join(' · '),
      () => open('reminder',{target:'client',targetId:client.id,name:client.name,note}),null,summary);
  }
  const ordered = prioritise(rows,preference);
  const showAll = () => {
    setFilter('all'); setExpanded(true);
    section.current?.focus({preventScroll:true});
    section.current?.scrollIntoView?.({block:'start'});
  };
  const prefer = value => {
    setPreference(value);
    try { localStorage.setItem(storageKey,value); } catch { /* Session only. */ }
  };
  return { ordered,filter,setFilter,expanded,setExpanded,options,preference,prefer,section,showAll };
}

export function FirstTask({ tasks }) {
  const l = useLabels();
  const { ordered, showAll } = tasks;
  const first = ordered[0];
  if (!first) return null;
  return <div className="mo-focus">
    <button type="button" onClick={first.run}>
      <i><Icon name={first.icon}/></i>
      <span><strong>{first.title}</strong><small className={first.shortfall ? 'mo-shortfall' : undefined}>{first.summary || first.info}</small></span>
    </button>
    <button type="button" onClick={showAll}>{l('المهام','Tâches','Tasks')} ({ordered.length})</button>
  </div>;
}

export function TaskList({ tasks, complete }) {
  const l = useLabels();
  const { ordered, options, filter, setFilter, expanded, setExpanded, section, preference, prefer } = tasks;
  const items = ordered.filter(row => filter === 'all' || row.type === filter);
  return <section ref={section} tabIndex="-1" className="mo-card mo-attention">
    <div className="mo-flex"><h2>{l('ما يحتاج انتباهك اليوم','À traiter aujourd’hui','Needs your attention today')}</h2>
      <div className="mo-tabs">{options.map(([id,name]) => <button key={id} type="button" aria-pressed={filter === id}
        onClick={() => { setFilter(id); setExpanded(false); }}>{name}</button>)}</div></div>
    {!complete && <p role="status">{l('بعض التنبيهات غير متاحة.','Alertes incomplètes.','Some alerts are unavailable.')}</p>}
    {(expanded ? items : items.slice(0,6)).map(row => <div className="mo-task-row" key={row.id}>
      <button type="button" className="mo-line" onClick={row.run}><i><Icon name={row.icon}/></i>
        <span>{row.title}<small>{row.info}</small></span><Icon name="chevron-left"/></button>
      {row.edit && <button type="button" onClick={row.edit} aria-label={l('موعد المتابعة','Rappel','Reminder') + ' · ' + row.title}><Icon name="bell"/></button>}
    </div>)}
    {!items.length && complete && <p>{l('ما كاين حتى تنبيه هنا.','Aucune alerte ici.','No alerts here.')}</p>}
    {items.length > 6 && <button type="button" onClick={() => setExpanded(!expanded)}>{expanded ?
      l('عرض أقل','Réduire','Show less') : l('عرض الكل','Voir tout','Show all') + ' (' + items.length + ')'}</button>}
    <details className="mo-pref">
      <summary>{l('ترتيب المهام','Ordre des tâches','Prioritize tasks')}</summary>
      <label>{l('عند نفس الاستعجال، قدّم','À urgence égale, privilégier','When equally urgent, prioritize')}
        <select value={preference} onChange={event => prefer(event.target.value)}>
          {options.map(([id,name]) => <option key={id} value={id}>{id === 'all' ? l('الأقدم','Les plus anciennes','Oldest') : name}</option>)}
        </select></label>
    </details>
  </section>;
}
