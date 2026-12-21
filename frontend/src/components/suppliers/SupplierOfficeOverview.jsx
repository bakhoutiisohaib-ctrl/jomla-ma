import { categoryLabel } from '../../i18n/categoryLabel';
import {useLabels,statusLabel} from '../../i18n/useLabels';
import {useTranslation} from '../../i18n/LanguageContext';
import {MarketIcon} from '../common/MarketLayout';
import SupplierSetupGuide from './SupplierSetupGuide';
import PendingReplies from './PendingReplies';

export default function SupplierOfficeOverview({signals,profile,can,metric,total,storeTotal,rfqs,analytics,failedJobs,onTab,onRequest}){
  const l=useLabels(),{lang}=useTranslation();
  const productAccess=can('manage_products'),rfqAccess=can('manage_rfq'),directAccess=profile.role==='supplier';
  const storeAccess=can('manage_store');
  const pending=rfqs.filter(r=>r.status==='pending').sort((a,b)=>(Date.parse(a.createdAt)||Infinity)-(Date.parse(b.createdAt)||Infinity));
  const awaiting=rfqAccess && metric('rfq',0)!=='—' && pending.length>0;
  const tile=(key,icon,label,hint,count,extra='')=><button type="button" className={'office-tile '+extra} onClick={()=>onTab(key)}><span className="office-icon"><MarketIcon name={icon}/></span><span><strong>{label}</strong><small>{hint}</small></span>{count!=null&&<b>{count}</b>}</button>;
  const verification=directAccess&&<section className="office-verify"><strong>{l('توثيق المتجر (اختياري)','Vérification facultative','Optional verification')}</strong><p>{l('تقديم طلب التوثيق لا يعني اعتماده. يمكن البيع دون شارة توثيق، بعد اعتماد المتجر للنشر.','Une demande ne vaut pas certification. La publication nécessite une boutique approuvée.','A request is not certification. Publication requires store approval.')}</p><p>{statusLabel(profile.verificationStatus,lang)}</p><button type="button" onClick={()=>onTab('verification')}>{l('طلب أو متابعة التحقق','Demander ou suivre la vérification','Request or track verification')}</button></section>;
  const metrics = (productAccess||storeAccess)&&<div className="office-metrics">
    {productAccess&&tile('products','package',l('المنتجات','Produits','Products'),l('الكتالوج الخاص','Catalogue privé','Private catalogue'),metric('products',total))}
    {storeAccess&&tile('stores','store',l('المتاجر','Boutiques','Stores'),l('إدارة المتاجر','Manage stores','Manage stores'),metric('stores',storeTotal))}
    {productAccess&&tile('jobs','camera',l('مهام الصور الفاشلة','Images en échec','Failed image jobs'),l('تحتاج مراجعة','À vérifier','Need review'),metric('jobs',failedJobs))}
  </div>;
  return <div className="office-unified">
    <div className="office-greeting"><h2>{l('مرحبا بيك في متجرك','Bienvenue dans votre boutique','Welcome to your store')}</h2>
      {awaiting
        ? <PendingReplies detail pending={pending} onRequest={onRequest}/>
        : <p>{profile.name} · {l('مكتبك التجاري اليومي','Votre bureau au quotidien','Your daily commercial office')}</p>}</div>
        {productAccess&&<button type="button" aria-label={l('إضافة منتج','Ajouter un produit','Add product')} className="office-start" onClick={()=>onTab('add')}><span className="office-icon"><MarketIcon name="camera"/></span><span><strong>{l('صوّر وأضف سلعتك','Photographier et ajouter','Snap & add a product')}</strong><small>{l('صوّرها وحدّد الثمن والكمية.','Ajoutez une photo, un prix et une quantité.','Add a photo, price and quantity.')}</small></span><b aria-hidden="true">‹</b></button>}

      {rfqAccess && (signals || !awaiting || pending.length>1) && <section className="office-tasks">{(!awaiting || pending.length>1) && <><h2>{l('شنو خاصك تدير اليوم؟','Que faire aujourd’hui ?','What needs your attention today?')}</h2>
        <div className="office-task-body">
          {rfqAccess&&metric('rfq',0)!=='—'&&pending.slice(1,3).map(r=><button key={r._id} type="button" className="office-task" onClick={()=>onRequest(r)}><span className="office-icon"><MarketIcon name="message"/></span><span><strong>{r.buyerName||l('طلب ثمن جديد','Nouvelle demande','New quote request')}</strong><small>{r.quantity} · {r.productId?.name||l('طلب عرض سعر','Demande de devis','Quote request')}</small></span><span className="office-task-cta">{l('أرسل الثمن','Envoyer le prix','Send quote')} ‹</span></button>)}
          {rfqAccess&&metric('rfq',0)!=='—'&&!pending.length&&<p className="office-empty">{l('لا توجد طلبات جديدة بانتظار الرد','Aucune nouvelle demande à traiter','No new requests waiting for reply')}</p>}
          {rfqAccess&&metric('rfq',0)==='—'&&<p role="status">{l('الطلبات غير مؤكدة. حدّث المكتب.','Demandes non confirmées. Actualisez.','Requests unconfirmed. Refresh the office.')}</p>}
        </div></>}
        {signals}
      </section>}

    {storeAccess&&<section className="office-unified-summary">
      <div className="office-unified-summary-heading">
        <div><strong>{l('متجري على Jomla.ma','Ma boutique sur Jomla.ma','My store on Jomla.ma')}</strong><p>{productAccess
          ? l('إدارة المتاجر والمنتجات من مكان واحد','Gérez boutiques et produits au même endroit','Manage stores and products in one place')
          : l('تابع متاجرك وبياناتها.','Suivez vos boutiques et leurs informations.','Manage your stores and their details.')}</p></div>
        <button type="button" onClick={()=>onTab('stores')}><MarketIcon name="store"/>{l('إدارة متاجري','Gérer mes boutiques','Manage my stores')}</button>
      </div>
      {metrics}
    </section>}
    {!storeAccess&&metrics}
    {verification}
      {productAccess&&<details className="panel office-analysis"><summary>{l('إحصاءات الكتالوج حسب الفئة','Statistiques du catalogue par catégorie','Catalogue by category')}</summary>{Array.isArray(analytics?.categoryStats)?analytics.categoryStats.length?analytics.categoryStats.map((row,index)=><div className="office-analysis-row" key={row._id||index}><strong>{categoryLabel(row._id,lang)||l('بدون فئة','Sans catégorie','Uncategorized')}</strong><span>{row.count}</span><span>{l('متوسط السعر','Prix moyen','Average price')}: {row.avgPrice==null?'—':Number(row.avgPrice).toFixed(2)}</span></div>):<p>{l('لا توجد إحصاءات بعد','Aucune statistique','No statistics yet')}</p>:<p role="status">{l('الإحصاءات غير مؤكدة','Statistiques non confirmées','Statistics unconfirmed')}</p>}</details>}
    {!profile.organizationId&&<details className="office-setup"><summary>{l('إعداد النشاط','Configurer votre activité','Set up your business')}</summary><SupplierSetupGuide can={can} onTab={onTab}/></details>}
  </div>;
}
