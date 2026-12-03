import { categoryLabel } from '../../i18n/categoryLabel';
import {useLabels,statusLabel} from '../../i18n/useLabels';
import {useTranslation} from '../../i18n/LanguageContext';
import {MarketIcon} from '../common/MarketLayout';
import {isDirectNotice} from '../common/DirectConversation';
import SupplierSetupGuide from './SupplierSetupGuide';

export default function SupplierOfficeOverview({advanced,profile,can,metric,total,storeTotal,rfqs,notifications,analytics,failedJobs,products,onTab,onRequest}){
  const l=useLabels(),{lang}=useTranslation();
  const productAccess=can('manage_products'),rfqAccess=can('manage_rfq'),directAccess=profile.role==='supplier';
  const pending=rfqs.filter(r=>r.status==='pending');
  const direct=notifications.filter(n=>!n.readAt&&isDirectNotice(n));
  const visibleDraft=metric('products',total)!=='—'&&products.find(p=>p.isDraft);
  const tile=(key,icon,label,hint,count,extra='')=><button type="button" className={'office-tile '+extra} onClick={()=>onTab(key)}><span className="office-icon"><MarketIcon name={icon}/></span><span><strong>{label}</strong><small>{hint}</small></span>{count!=null&&<b>{count}</b>}</button>;
  const verification=directAccess&&<section className="office-verify"><strong>{l('توثيق المتجر (اختياري)','Vérification facultative','Optional verification')}</strong><p>{l('تقديم طلب التوثيق لا يعني اعتماده. يمكن البيع دون شارة توثيق، بعد اعتماد المتجر للنشر.','Une demande ne vaut pas certification. La publication nécessite une boutique approuvée.','A request is not certification. Publication requires store approval.')}</p><p>{statusLabel(profile.verificationStatus,lang)}</p><button type="button" onClick={()=>onTab('verification')}>{l('طلب أو متابعة التحقق','Demander ou suivre la vérification','Request or track verification')}</button></section>;
  return <>
    <div className="office-greeting"><h2>{l('مرحباً','Bonjour','Hello')}، {profile.name}</h2><p>{advanced?l('مؤشرات تجارتك الفعلية','Indicateurs réels de votre activité','Your actual business metrics'):l('مكتبك التجاري اليومي','Votre bureau au quotidien','Your daily commercial office')}</p></div>
    {advanced?<section className="office-advanced">
      {verification}
      {rfqAccess&&metric('rfq',pending.length)!=='\u2014'&&pending.length>0&&<button type="button" className="office-task office-advanced-priority" onClick={()=>onRequest(pending[0])}><span className="office-icon"><MarketIcon name="message"/></span><span><strong>{l('\u0644\u062f\u064a\u0643 \u0637\u0644\u0628 \u062b\u0645\u0646 \u062c\u062f\u064a\u062f','Une nouvelle demande attend votre r\u00e9ponse','You have a new quote request waiting')}</strong><small>{pending[0].quantity} {'\u00b7'} {pending[0].productId?.name||l('\u0637\u0644\u0628 \u0639\u0631\u0636 \u0633\u0639\u0631','Demande de devis','Quote request')}</small></span><span className="office-task-cta">{l('\u0639\u0631\u0636 \u0627\u0644\u0637\u0644\u0628','Voir la demande','View request')}</span></button>}
      <div className="office-metrics">
        {productAccess&&tile('products','package',l('المنتجات','Produits','Products'),l('الكتالوج الخاص','Catalogue privé','Private catalogue'),metric('products',total))}
        {rfqAccess&&tile('rfq','message',l('الطلبات الجديدة','Nouvelles demandes','New requests'),l('بانتظار الرد','À traiter','Awaiting reply'),metric('rfq',pending.length))}
        {can('manage_store')&&tile('stores','store',l('المتاجر','Boutiques','Stores'),l('إدارة المتاجر','Manage stores','Manage stores'),metric('stores',storeTotal))}
        {productAccess&&tile('jobs','camera',l('مهام الصور الفاشلة','Images en échec','Failed image jobs'),l('تحتاج مراجعة','À vérifier','Need review'),metric('jobs',failedJobs))}
      </div>
      {productAccess&&<section className="panel office-analysis"><h2>{l('إحصاءات الكتالوج حسب الفئة','Statistiques du catalogue par catégorie','Catalogue by category')}</h2>{Array.isArray(analytics?.categoryStats)?analytics.categoryStats.length?analytics.categoryStats.map((row,index)=><div className="office-analysis-row" key={row._id||index}><strong>{categoryLabel(row._id,lang)||l('بدون فئة','Sans catégorie','Uncategorized')}</strong><span>{row.count}</span><span>{l('متوسط السعر','Prix moyen','Average price')}: {row.avgPrice==null?'—':Number(row.avgPrice).toFixed(2)}</span></div>):<p>{l('لا توجد إحصاءات بعد','Aucune statistique','No statistics yet')}</p>:<p role="status">{l('الإحصاءات غير مؤكدة','Statistiques non confirmées','Statistics unconfirmed')}</p>}</section>}
    </section>:<div className="office-daily">
      <section className="office-tasks"><h2>{l('شنو خاصك تدير اليوم؟','Que faire aujourd’hui ?','What needs your attention today?')}</h2>
        <div className="office-priority">
          {rfqAccess&&tile('rfq','message',l('طلبات الثمن','Demandes de prix','Quote requests'),l('بانتظار ردك','À traiter','Waiting for reply'),metric('rfq',pending.length),'office-orders')}
          {directAccess&&tile('direct','message',l('رسائل الزبناء','Messages clients','Buyer messages'),l('تنبيهات غير مقروءة (آخر 50)','Alertes non lues (50 dernières)','Unread alerts (latest 50)'),metric('notifications',direct.length),'office-inbox')}
        </div>
        <div className="office-task-body">
          {rfqAccess&&metric('rfq',0)!=='—'&&pending.slice(0,3).map(r=><button key={r._id} type="button" className="office-task" onClick={()=>onRequest(r)}><span className="office-icon"><MarketIcon name="message"/></span><span><strong>{r.buyerName||l('طلب ثمن جديد','Nouvelle demande','New quote request')}</strong><small>{r.quantity} · {r.productId?.name||l('طلب عرض سعر','Demande de devis','Quote request')}</small></span><span className="office-task-cta">{l('أرسل الثمن','Envoyer le prix','Send quote')} ‹</span></button>)}
          {rfqAccess&&metric('rfq',0)!=='—'&&!pending.length&&<p className="office-empty">{l('لا توجد طلبات جديدة بانتظار الرد','Aucune nouvelle demande à traiter','No new requests waiting for reply')}</p>}
          {productAccess&&metric('jobs',failedJobs)!=='—'&&failedJobs>0&&tile('jobs','camera',l('راجع مهام الصور','Vérifier les images','Review image jobs'),l('مهام تحتاج إلى مراجعة','Tâches à vérifier','Jobs requiring review'),failedJobs)}
        </div>
      </section>
      <div className="office-work">
        {productAccess&&<button type="button" aria-label={l('إضافة منتج','Ajouter un produit','Add product')} className="office-start" onClick={()=>onTab('add')}><span className="office-icon"><MarketIcon name="camera"/></span><span><strong>{l('صوّر وأضف سلعتك','Photographier et ajouter','Snap & add a product')}</strong><small>{l('صوّرها وحدّد الثمن والكمية.','Ajoutez une photo, un prix et une quantité.','Add a photo, price and quantity.')}</small></span><b aria-hidden="true">‹</b></button>}
        {productAccess&&tile('products','package',l('سلعتي','Mes produits','My products'),l('منتجاتك ومسوداتك','Produits et brouillons','Products and drafts'),metric('products',total))}
        {productAccess&&<button type="button" className="office-draft" onClick={()=>onTab('drafts')}>{visibleDraft?l('مسودة محفوظة','Brouillon enregistré','Saved draft')+': '+(visibleDraft.name||l('بدون اسم','Sans nom','Untitled')):l('مسوداتك الخاصة','Vos brouillons privés','Private drafts')} <span>‹</span></button>}
        {verification}
      </div>
    </div>}
    {!profile.organizationId&&<details className="office-setup"><summary>{l('إعداد تجارتك','Configurer votre activité','Set up your business')}</summary><SupplierSetupGuide can={can} onTab={onTab}/></details>}
  </>;
}
