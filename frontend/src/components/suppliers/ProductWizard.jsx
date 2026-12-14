import { categoryLabel } from '../../i18n/categoryLabel';
import { useEffect, useRef, useState } from 'react';
import ProductPhotos from './ProductPhotos';
import { canPublishPhotos } from './useProductPhotos';
import PhotoChoice from './office/PhotoChoice';
import ProtectedImage from '../common/ProtectedImage';
import { Field, Notice } from '../common/WorkspaceUI';
import { mediaUrl } from '../../api/media';
import { useLabels, formatMoney } from '../../i18n/useLabels';
import { useTranslation } from '../../i18n/LanguageContext';
import { useTaxonomy, TaxonomyFields, taxonomyLabel } from '../common/ProductTaxonomy';

export default function ProductWizard({ officeChoice, product, form, update, stores, tiers, setTiers, photos,
  approved, setApproved, source, setSource, license, setLicense, selectFile, busy, saving, recoveryPending = false, onRecover, onCheckEdit, onReloadEdit, onFinishEdit, error, message, save, onCancel }) {
  const l = useLabels(), { lang } = useTranslation(), heading = useRef(null);
  const recoveryRef=useRef(null);
  const editingRecovery=Boolean(product&&recoveryPending);
  useEffect(()=>{if(editingRecovery){const panel=recoveryRef.current;panel?.focus({preventScroll:true});panel?.scrollIntoView?.({block:"center",behavior:"instant"});}},[editingRecovery]);
  const [showChoice, setShowChoice] = useState(Boolean(officeChoice));
  const [step, setStep] = useState(0);
  const [taxonomyOpen, setTaxonomyOpen] = useState(false);
  const taxonomy = useTaxonomy(taxonomyOpen || Boolean(form.taxonomyPath));
  const steps = [l('الصورة','Photo','Photo'),l('الاسم','Nom','Name'),l('الثمن والكمية','Prix et quantité','Price and quantity'),l('المراجعة','Vérifier','Review')];
  function go(next) { setStep(next); requestAnimationFrame(() => heading.current?.focus()); }
  const selectedStore = stores.find(s => s._id === form.storeId);
  const issues = [];
  if (!form.name?.trim() || !form.category?.trim() || !form.city?.trim() || (form.description?.trim().length || 0) < 10)
    issues.push([1,l('أكمل العنوان والفئة والمدينة ووصفاً من 10 أحرف على الأقل.', 'Complétez le titre, la catégorie, la ville et une description de 10 caractères minimum.')]);
  if (photos.pending) issues.push([0,l('أكد رفع الصور المختارة أو أزلها.', 'Importez ou retirez les photos sélectionnées.', 'Upload or remove the selected photos.')]);
  else if (!canPublishPhotos(photos.items))
    issues.push([0,l('للنشر، أضف من 3 إلى 10 صور مختلفة.', 'Ajoutez 3 à 10 photos différentes.', 'Add 3 to 10 different photos.')]);
  if (!selectedStore || selectedStore.reviewStatus !== 'approved' || selectedStore.isActive === false || selectedStore.adminSuspended)
    issues.push([1,l('اختر متجراً معتمداً ونشطاً وغير معلق من الإدارة.', 'Choisissez une boutique approuvée, active et non suspendue.')]);
  if (source === 'licensed' && !license.trim()) issues.push([0,l('أدخل مرجع الترخيص.', 'Renseignez la référence de la licence.')]);
  if (!Number.isInteger(Number(form.moq)) || Number(form.moq)<1 || !form.unit?.trim() || !/^[A-Za-z]{3}$/.test(form.currency) || form.availability==='unknown' || (form.pricingMode==='fixed' && (form.price==='' || !Number.isFinite(Number(form.price)) || Number(form.price)<0)))
    issues.push([2,l('راجع السعر والعملة والوحدة وMOQ وحدد التوفر.', 'Vérifiez le prix, la devise, l’unité, le MOQ et la disponibilité.')]);
  const sorted = [...tiers].sort((a,b)=>Number(a.minQty)-Number(b.minQty));
  if (form.pricingMode==='fixed' && sorted.some((t,i)=>!Number.isInteger(Number(t.minQty)) || Number(t.minQty)<Number(form.moq) || t.price==='' || !Number.isFinite(Number(t.price)) || Number(t.price)<0 || (t.maxQty!=='' && t.maxQty!=null && (!Number.isInteger(Number(t.maxQty)) || Number(t.maxQty)<Number(t.minQty))) || (i>0 && (sorted[i-1].maxQty==='' || sorted[i-1].maxQty==null || Number(t.minQty)<=Number(sorted[i-1].maxQty)))))
    issues.push([2,l('راجع الشرائح: كميات صحيحة، دون تداخل، وبداية لا تقل عن MOQ.', 'Vérifiez les paliers : quantités entières, sans chevauchement et à partir du MOQ.')]);
  if (product?.moderationStatus==='hidden') issues.push([0,l('المنتج محجوب إشرافياً؛ الحفظ كمسودة متاح.', 'Produit masqué par la modération ; le brouillon reste disponible.')]);
  const recoveryActions=recoveryPending && <div className="actions">{onCheckEdit&&<button type="button" disabled={saving||busy} onClick={onCheckEdit}>{l('التحقق من محاولة التعديل','Vérifier la tentative de modification','Check edit attempt')}</button>}{onReloadEdit&&<button type="button" disabled={saving||busy} onClick={onReloadEdit}>{l('مراجعة النسخة الحالية دون إعادة الإرسال','Vérifier la version actuelle sans renvoi','Review current version without resending')}</button>}{onFinishEdit&&<button type="button" disabled={saving||busy} onClick={onFinishEdit}>{l('العودة إلى المنتجات مع تنبيه الفهرسة','Retour aux produits avec avertissement d’indexation','Return to products with indexing warning')}</button>}{onRecover&&<button type="button" className="primary" disabled={busy || saving} onClick={onRecover}>{saving?l('جارٍ الاستكمال…','Reprise en cours…'):l('استكمال محاولة الحفظ','Reprendre l’enregistrement')}</button>}</div>;
  return <section className="panel supplier-editor">
    {showChoice && !recoveryPending && !product &&
      <PhotoChoice selectFile={selectFile} close={() => setShowChoice(false)} manual={() => go(1)}/>}

    <h2>{product ? l('تحرير المنتج', 'Modifier le produit','Edit product') : l('إضافة سلعة جديدة', 'Ajouter un produit','Add product')}</h2>
    {step!==0 && <p className="muted">{l('احفظ مسودة في أي خطوة. لا يُنشر شيء قبل مراجعتك واعتمادك الصريح.', 'Enregistrez un brouillon à chaque étape. Rien n’est publié sans votre vérification et votre accord explicite.')}</p>}
    {product?.isDraft===false && <Notice>{l('المنتج الحالي منشور. حفظه كمسودة خاصة يلغي نشره؛ لا يتغير قبل إجراء حفظ صريح منك.', 'Le produit actuel est publié. L’enregistrer en brouillon privé le dépublie ; rien ne change sans votre action explicite.')}</Notice>}
    {editingRecovery&&<div className="supplier-edit-recovery" role="region" aria-label={l("استرجاع محاولة التعديل","Récupération de la modification","Edit recovery")} ref={recoveryRef} tabIndex={-1}><Notice>{message}</Notice><Notice error>{error}</Notice>{recoveryActions}</div>}
    <ol className="supplier-steps" aria-label={l('خطوات إضافة المنتج','Étapes du produit')}>{steps.map((title,i)=><li key={title}><button type="button" disabled={saving} aria-current={step===i?'step':undefined} onClick={()=>go(i)}><span>{i+1}</span>{title}</button></li>)}</ol>
    <form onSubmit={e=>e.preventDefault()}>
      <fieldset className="supplier-editor-fields" disabled={saving || recoveryPending}><legend className="supplier-sr">{steps[step]}</legend>
      <h3 ref={heading} tabIndex="-1" className="supplier-step-title">{[l('صوّر السلعة ديالك','Photographiez votre produit','Photograph your product'),l('شنو هي السلعة؟','Quel produit ?','What is the product?'),l('بشحال غادي تبيع؟','À quel prix ?','What price?'),l('راجع السلعة قبل النشر','Vérifiez avant publication','Review before publishing')][step]}</h3>
      {step===0 && <ProductPhotos {...{ photos, source, setSource, license, setLicense }} />}
      {step===1 && <>
        {form.imageUrl&&mediaUrl(form.imageUrl)&&<ProtectedImage className="supplier-wizard-mini" value={form.imageUrl} alt={l('صورة السلعة','Photo du produit','Product photo')}/>}
        <div className="form-grid"><Field label={l('المتجر','Boutique')}><select value={form.storeId} onChange={e=>update('storeId',e.target.value)}><option value="">{l('اختر متجراً','Choisir une boutique')}</option>{stores.map(s=><option key={s._id} value={s._id}>{s.name} — {s.reviewStatus==='approved' && s.isActive!==false && !s.adminSuspended?l('معتمد ونشط','Approuvée et active'):l('غير جاهز للنشر','Publication indisponible')}</option>)}</select></Field>
        {[['name',l('عنوان المنتج','Titre du produit')],['category',l('الفئة','Catégorie')],['city',l('موقع التوريد / المدينة','Ville de fourniture')]].map(([key,label])=><Field key={key} label={label} value={form[key] || ''} onChange={e=>update(key,e.target.value)} />)}
        <div className="supplier-taxonomy">
          <button type="button" aria-expanded={taxonomyOpen} onClick={() => setTaxonomyOpen(open => !open)}>{l('اختيار القطاع والفئة الفرعية (اختياري)','Choisir secteur et sous-catégorie (facultatif)','Choose sector and subcategory (optional)')}</button>
          {form.taxonomyPath && <p>{taxonomyLabel(taxonomy.sectors, form.taxonomyPath, lang)}</p>}
          {taxonomyOpen && <><TaxonomyFields value={form.taxonomyPath || ''} onChange={value => update('taxonomyPath', value)} state={taxonomy}/>
          <p className="muted">{l('يبقى اسم الفئة الأصلي محفوظاً. التصنيف الهرمي اختياري.','Le nom de catégorie d’origine est conservé. La classification hiérarchique est facultative.','The original category name is preserved. Hierarchical classification is optional.')}</p></>}
        </div>
        <Field label={l('وصف كافٍ ودقيق','Description précise')}><textarea rows="4" value={form.description || ''} onChange={e=>update('description',e.target.value)} /></Field></div>
        <p className="supplier-help">{l('اعتماد المتجر من الإدارة مطلوب للنشر. توثيق المورد التجاري اختياري ولا يشترط لفتح متجر أو نشر منتج.', 'L’approbation administrative de la boutique est requise. La vérification commerciale du fournisseur est facultative : elle n’est pas nécessaire pour ouvrir une boutique ou publier.')}</p>
      </>}
      {step===2 && <><p className="muted">{l('حدد ثمن وحدة البيع والحد الأدنى للطلب، ثم حالة التوفر.', 'Précisez le prix à l’unité, le minimum de commande et la disponibilité.')}</p><div className="form-grid">
        <Field label={l('التسعير','Tarification')}><select value={form.pricingMode} onChange={e=>update('pricingMode',e.target.value)}><option value="fixed">{l('سعر محدد','Prix fixe')}</option><option value="on_request">{l('السعر عند الطلب','Prix sur demande')}</option></select></Field>
        {form.pricingMode==='fixed' && <Field label={l('سعر الوحدة','Prix unitaire')} type="number" step="0.01" min="0" value={form.price ?? ''} onChange={e=>update('price',e.target.value)} />}
        {[['currency',l('رمز العملة','Devise (code ISO)'),'text'],['unit',l('وحدة البيع','Unité de vente'),'text'],['moq',l('الحد الأدنى للطلب MOQ','Commande minimum MOQ'),'number']].map(([key,label,type])=><Field key={key} label={label} type={type} min={key==='moq'?1:undefined} value={form[key] ?? ''} onChange={e=>update(key,e.target.value)} />)}
        <Field label={l('التوفر بحسب معلوماتي الحالية','Disponibilité confirmée par mes soins')}><select value={form.availability} onChange={e=>update('availability',e.target.value)}><option value="unknown">{l('لم أحدد بعد','À renseigner')}</option><option value="in_stock">{l('متوفر','Disponible')}</option><option value="out_of_stock">{l('غير متوفر','Indisponible')}</option></select></Field></div>
        <p className="supplier-help">{l('MOQ هو أقل عدد من وحدات البيع تقبل طلبه. حالة التوفر لا تعني عدداً محدداً من المخزون.', 'Le MOQ est le minimum d’unités par demande. La disponibilité ne représente pas une quantité de stock chiffrée.')}</p>
        {form.pricingMode==='fixed' && <section className="supplier-tiers"><h4>{l('أسعار حسب الكمية','Tarifs par quantité')}</h4><p className="muted">{l('اختياري. ابدأ من MOQ دون تداخل بين الشرائح.', 'Facultatif. Commencez au MOQ, sans chevauchement des paliers.')}</p>{tiers.map((tier,i)=><div className="supplier-tier" key={i}>{['minQty','maxQty','price'].map((key,j)=><Field key={key} label={[l('من كمية','Quantité min.'),l('إلى (فارغ: بلا حد)','Max. (vide : illimité)'),l('سعر الوحدة في الشريحة','Prix du palier')][j]} type="number" min={key==='price'?0:1} step={key==='price'?'0.01':'1'} value={tier[key] ?? ''} onChange={e=>{setTiers(t=>t.map((v,n)=>n===i?{...v,[key]:e.target.value}:v));setApproved(false);}} />)}<button type="button" onClick={()=>{setTiers(t=>t.filter((_,n)=>n!==i));setApproved(false);}}>{l('إزالة','Retirer')} {i+1}</button></div>)}<button type="button" disabled={tiers.length>=30} onClick={()=>{setTiers(t=>[...t,{minQty:form.moq,maxQty:'',price:''}]);setApproved(false);}}>{l('إضافة شريحة','Ajouter un palier')}</button></section>}
      </>}
      {step===3 && <><div className="supplier-review"><div className="supplier-editor-images">{[form.imageUrl,...(form.images || [])].filter(Boolean).map((image,i)=><figure key={image}><ProtectedImage value={image} alt={l('معاينة المراجعة','Aperçu avant publication')+' '+(i+1)} /></figure>)}</div><div><p className="supplier-eyebrow">{l('معاينة قبل النشر','Aperçu avant publication')}</p><h4>{form.name || l('عنوان غير مكتمل','Titre à compléter')}</h4><p>{form.description}</p><strong className="supplier-review-price">{form.pricingMode==='on_request'?l('السعر عند الطلب','Prix sur demande'):form.price===''?'—':formatMoney(form.price,form.currency,lang)} / {form.unit}</strong><dl><dt>MOQ</dt><dd>{form.moq} {form.unit}</dd><dt>{l('المتجر','Boutique')}</dt><dd>{selectedStore?.name || '—'}</dd><dt>{l('المدينة','Ville')}</dt><dd>{form.city || '—'}</dd><dt>{l('الفئة','Catégorie')}</dt><dd>{categoryLabel(form.category,lang) || '—'}</dd><dt>{l('التصنيف الهرمي','Classification hiérarchique','Hierarchical classification')}</dt><dd>{taxonomyLabel(taxonomy.sectors, form.taxonomyPath, lang) || l('دون تصنيف هرمي','Sans classification hiérarchique','No hierarchical classification')}</dd><dt>{l('التوفر','Disponibilité')}</dt><dd>{form.availability==='in_stock'?l('متوفر','Disponible'):form.availability==='out_of_stock'?l('غير متوفر','Indisponible'):l('غير محدد','À renseigner')}</dd></dl></div></div>
        {form.pricingMode==='fixed' && tiers.length>0 && <div className="table-wrap"><table><caption>{l('أسعار حسب الكمية','Tarifs par quantité')}</caption><thead><tr><th>{l('من','Min.')}</th><th>{l('إلى','Max.')}</th><th>{l('سعر الوحدة','Prix unitaire')}</th></tr></thead><tbody>{tiers.map((t,i)=><tr key={i}><td>{t.minQty}</td><td>{t.maxQty || '∞'}</td><td>{t.price===''?'—':formatMoney(t.price,form.currency,lang)}</td></tr>)}</tbody></table></div>}
        {issues.length>0 && <div className="supplier-checklist"><h4>{l('قبل النشر، أكمل التالي','Avant de publier')}</h4><ul>{issues.map(([target,text])=><li key={text}>{text} <button type="button" onClick={()=>go(target)}>{l('مراجعة الخطوة','Revoir l’étape')} {target+1}</button></li>)}</ul></div>}
        <label className="check supplier-publish-consent"><input type="checkbox" disabled={busy || !!photos.pending} checked={approved} onChange={e=>setApproved(e.target.checked)} />{l('راجعت بيانات المنتج وأؤكد حق استعمال جميع الصور وأوافق على النشر.','J’ai vérifié le produit, je confirme mes droits sur toutes les photos et j’approuve la publication.','I reviewed the product, confirm my right to use all photos and approve publication.')}</label>
        <p className="muted">{l('أي تعديل يلغي إقرار النشر. النشر لا ينشئ طلباً أو اتفاقاً تجارياً.', 'Toute modification annule cet accord. Publier ne crée ni commande ni accord commercial.')}</p>
      </>}
      </fieldset>{!editingRecovery&&<><Notice>{message}</Notice><Notice error>{error}</Notice>{recoveryActions}</>}
      <div className="supplier-editor-actions">
        {step===0 && photos.pending>0 && !recoveryPending && <small className="pg-consent" id="pg-consent">{l('بالرفع، تؤكد حقك في استعمال الصور المختارة.','En important, vous confirmez vos droits sur ces photos.','Uploading confirms your right to use these photos.')}</small>}
        <div className="actions">{step>0 && <button type="button" disabled={saving} onClick={()=>go(step-1)}>{l('السابق','Précédent')}</button>}{step===0 && photos.pending>0 && !recoveryPending
          ? <button type="button" className="primary" aria-describedby="pg-consent" disabled={saving || busy} onClick={()=>photos.upload()}>
              {busy ? l('جارٍ الرفع','Import…','Uploading')+' '+photos.progress : l('تأكيد ورفع الصور','Confirmer et importer','Confirm and upload')}
            </button>
          : step<3?<button type="button" className="primary" disabled={saving} onClick={()=>go(step+1)}>{l('التالي','Suivant')}</button>:<button type="button" className="primary" disabled={recoveryPending || busy || saving || !approved || issues.length>0} onClick={()=>save(false)}>{l('اعتماد ونشر','Approuver et publier')}</button>}</div><div className="actions"><button type="button" disabled={recoveryPending || busy || saving || (step===0 && !!photos.pending)} onClick={()=>{if (photos.pending) go(0); else save(true);}}>{photos.pending && step!==0 ? l('مراجعة الصور','Revoir les photos','Review photos') : saving?l('جارٍ الحفظ…','Enregistrement…'):l('حفظ مسودة خاصة','Enregistrer un brouillon privé')}</button><button type="button" disabled={saving || recoveryPending} onClick={onCancel}>{l('إلغاء','Annuler')}</button></div></div>
      {step!==0 && <small className="muted">{l('احفظ قبل مغادرة الصفحة. المدخلات غير المحفوظة لا تُخزن على الجهاز ولا تستعاد بعد الإغلاق.', 'Enregistrez avant de quitter. Les saisies non enregistrées ne sont pas stockées sur l’appareil et ne sont pas récupérées après fermeture.')}</small>}
    </form>
  </section>;
}
