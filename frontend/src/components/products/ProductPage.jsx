import { categoryLabel } from '../../i18n/categoryLabel';
import { useEffect, useState } from 'react';
import { useSessionToken } from '../../api/session';
import { DirectProductDialog } from '../common/DirectConversation';
import { useLabels } from '../../i18n/useLabels';
import { useTranslation } from '../../i18n/LanguageContext';
import { Link, productPath, storePath, supplierPath, navigate } from '../../navigation';
import { Notice } from '../common/WorkspaceUI';
import { usePublicMeta, usePublicResource } from '../common/usePublicPage';
import ShareLink from '../common/ShareLink';
import ProtectedImage from '../common/ProtectedImage';
import { mediaUrl } from '../../api/media';
import ProductGallery from './ProductGallery';
import ProductPreview from './ProductPreview';
import ReportModal from '../common/ReportModal';
import ProductSectionNav from './ProductSectionNav';
import ProductQuantityPricing from './ProductQuantityPricing';
import ComparableOffersDialog from './ComparableOffersDialog';
import { parseQuantity, validOrderQuantity } from './detailPricing';
import ProductSupplierReviews from './ProductSupplierReviews';
import RelatedProducts from './RelatedProducts';
import SupplierRating from './SupplierRating';
import RFQModal from './RFQModal';
import AddToQuoteCart from '../cart/AddToQuoteCart';
import '../../styles/atlas-product-detail.css';

export default function ProductPage({ id, search, user, sessionLoading, onBack, onRequireLogin, onRfqCreated }) {
  const {lang}=useTranslation();
  const l = useLabels(),chatToken=useSessionToken();
  const [chat,setChat]=useState(null);
  const { data, error, loading } = usePublicResource('/products/' + id);
  const [rfqIntent, setRfqIntent] = useState(null), [enteredQuantity, setEnteredQuantity] = useState(null);
  // Only the display budget survives visibility revalidation; cards never do.
  const [recommendationLimit, setRecommendationLimit] = useState(4);
  const [comparison,setComparison]=useState(null);
  const [previewId,setPreviewId]=useState(null), [reportId,setReportId]=useState(null);
  const product = data?.product, store = data?.store, supplier = product?.supplierId;
  usePublicMeta(product?.name, product?.description, product ? productPath(id) : '');
  useEffect(()=>{if(!product){setPreviewId(null);setReportId(null);}},[product]);
  const supplierId = supplier?._id || supplier;
  const available = product?.availability === 'in_stock' || product?.inStock === true;
  const rawQuantity = enteredQuantity ?? String(product?.moq ?? '');
  const quantity = validOrderQuantity(product, rawQuantity);
  function rfqPath(value) {
    return productPath(id) + '?rfq=1' + (value !== null && (enteredQuantity !== null || value !== product.moq) ? '&qty=' + value : '');
  }
  useEffect(() => {
    const params = new URLSearchParams(search);
    if (!product || sessionLoading || user?.role !== 'buyer' || params.get('rfq') !== '1') return;
    const values = params.getAll('qty');
    const requested = values.length === 0 ? parseQuantity(product.moq) : values.length === 1 ? parseQuantity(values[0]) : null;
    const valid = validOrderQuantity(product, requested);
    if (values.length) setEnteredQuantity(requested === null ? '' : String(requested));
    if (available && valid !== null && params.getAll('rfq').length === 1) setRfqIntent({ id, quantity: valid });
    navigate(productPath(id), { replace: true });
  }, [product, user?.role, sessionLoading, search, id, available]);
  return <>
    <main className="container atlas-product-page atlas-detail-page" id="market-main" tabIndex="-1">
      {loading && <p role="status">{l('جاري تحميل المنتج…', 'Chargement du produit…')}</p>}
      {error && <section className="panel"><h1>{l('المنتج غير متاح', 'Produit indisponible')}</h1><Notice error>{error.status === 404 ? l('هذا المنتج غير موجود أو غير متاح للعرض العام.', 'Ce produit n’existe pas ou n’est pas disponible publiquement.') : error.message}</Notice><Link to="/">{l('العودة للسوق', 'Retour au catalogue')}</Link></section>}
      {product && <>
        <div className="atlas-detail-sticky">
          <nav className="atlas-detail-top" aria-label={l('التنقل في المنتج', 'Navigation du produit', 'Product navigation')}>
            <Link to="/" className="atlas-detail-back"><span aria-hidden="true">{lang==='ar'?'\u203a':'\u2039'}</span>{' '}{l('رجوع', 'Retour', 'Back')}</Link>
            <span>{categoryLabel(product.category,lang)}</span>
            <a href="#product-share"><span aria-hidden="true">{'\u2197'}</span>{' '}{l('مشاركة', 'Partager', 'Share')}</a>
          </nav>
          <ProductSectionNav />
        </div>
        <div className="atlas-detail-layout" id="product-overview" tabIndex="-1">
          <ProductGallery key={id} quantity={quantity} product={product} user={user} sessionLoading={sessionLoading} onCompare={()=>setComparison({id,quantity:parseQuantity(rawQuantity)})} onShare={()=>{window.location.hash="product-share";requestAnimationFrame(()=>document.querySelector("#product-share input")?.focus({preventScroll:true}));}}/>
          <section className="atlas-detail-summary"><span className="atlas-eyebrow">{categoryLabel(product.category,lang)}</span><h1>{product.name}</h1>
            <div className="atlas-detail-stock"><span className={'badge ' + (available ? 'green' : 'amber')}>{available ? l('متوفر بحسب المورد', 'Disponible selon le fournisseur') : l('غير متوفر', 'Indisponible')}</span><span>{product.city || supplier?.city}</span></div>
            <ProductQuantityPricing product={product} quantity={rawQuantity} onQuantityChange={setEnteredQuantity} />
            <div className="atlas-detail-request" role="region" aria-label={l('إجراءات المنتج', 'Actions du produit', 'Product actions')}>
              <div className="atlas-detail-action-dock">
                <button className="atlas-detail-chat" type="button" disabled={sessionLoading||!available||Boolean(user&&user.role!=='buyer')} onClick={()=>!user?onRequireLogin(productPath(id)):setChat({id,token:chatToken,actor:user._id||user.id})}>{l('بدء المحادثة','Discussion','Start chat')}</button>
                <button className="primary atlas-detail-quote" disabled={sessionLoading || !available || quantity === null || Boolean(user && user.role !== 'buyer')} onClick={() => !user ? onRequireLogin(rfqPath(quantity)) : setRfqIntent({ id, quantity })}>{l('إرسال استفسار', 'Demande de devis', 'Send inquiry')}</button>
                {store?._id && <Link className="atlas-detail-store-action button-link" to={storePath(store._id)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9 5 4h14l2 5v3a3 3 0 0 1-5 2 3 3 0 0 1-4 0 3 3 0 0 1-4 0 3 3 0 0 1-5-2zM5 15v6h14v-6M10 21v-6h4v6"/></svg><span>{l('المتجر', 'Boutique', 'Store')}</span></Link>}
              </div>
              <div className="atlas-detail-extra-actions">
                {!sessionLoading && <AddToQuoteCart product={product} quantity={quantity} user={user} />}
                <button type="button" onClick={()=>setComparison({id,quantity:parseQuantity(rawQuantity)})}>{l('مقارنة','Comparer','Compare')}</button>
              </div>
            </div>
            {!user && <p className="muted atlas-rfq-note">{l('تصفح دون حساب. إرسال الطلب يتطلب دخول المشتري.', 'Consultation libre. Un compte acheteur est requis pour envoyer la demande.')}</p>}
            {user && user.role !== 'buyer' && <p>{l('إرسال طلب عرض السعر متاح لحساب المشتري.', 'L’envoi d’une demande de devis est réservé au compte acheteur.')}</p>}
            {supplierId && <aside className="atlas-detail-supplier" aria-label={l('معلومات المورد', 'Informations du fournisseur')}><div className="atlas-detail-supplier-identity"><h2><Link to={supplierPath(supplierId)}>{supplier?.name || l('المورد', 'Fournisseur')}</Link></h2><p>{supplier?.city || product.city}{product.country ? ' · ' + product.country : ''}</p></div>
              {supplier?.isVerified && supplier.verificationStatus === 'verified' && <p className="badge green">{l('راجعته إدارة المنصة', 'Vérifié par la plateforme')}</p>}
              <SupplierRating supplierId={supplierId} />
              {store?._id && <Link className="button-link" to={storePath(store._id)}>{store.name}</Link>}
            </aside>}
          </section>
        </div>
        <div id="product-details" className="atlas-detail-content" tabIndex="-1">
        <section className="atlas-detail-section" id="product-description">
          <h2>{l('المواصفات والتفاصيل', 'Caractéristiques et détails', 'Specifications and details')}</h2>
          <dl className="atlas-detail-specs"><dt>{l('اسم المنتج', 'Nom du produit', 'Product name')}</dt><dd>{product.name}</dd><dt>{l('الفئة', 'Catégorie')}</dt><dd>{categoryLabel(product.category,lang)}</dd><dt>{l('وحدة البيع', 'Unité de vente')}</dt><dd>{product.unit}</dd><dt>{l('الحد الأدنى للطلب', 'Commande minimum')}</dt><dd>{product.moq} {product.unit}</dd><dt>{l('العملة', 'Devise')}</dt><dd>{product.currency}</dd><dt>{l('موقع العرض', 'Localisation de l’offre')}</dt><dd>{product.city}{product.country ? ' · ' + product.country : ''}</dd><dt>{l('المورد', 'Fournisseur', 'Supplier')}</dt><dd>{supplier?.name || l('غير متاح', 'Indisponible', 'Unavailable')}</dd></dl>
          <h3>{l('وصف المنتج والصور', 'Description et photos', 'Description and photos')}</h3><p className="atlas-detail-description">{product.description || l('لم يضف المورد وصفاً بعد.', 'Le fournisseur n’a pas encore ajouté de description.')}</p>
          {mediaUrl(product.imageUrl) && <ProtectedImage className="atlas-detail-description-photo" value={product.imageUrl} alt={product.name + " · " + l('صورة الوصف', 'Photo descriptive', 'Description photo')} loading="lazy" />}
          <div id="product-share"><ShareLink path={productPath(id)} /></div>
          <button type="button" className="atlas-detail-mobile-preview" onClick={()=>setPreviewId(id)}>{l('معاينة سريعة','Aperçu rapide','Quick preview')}</button>
        </section>
        {supplierId && <ProductSupplierReviews key={supplierId + ':' + (user?._id || 'guest')} supplierId={supplierId} user={user} />}
        </div>
        <RelatedProducts key={id} product={product} visible={recommendationLimit} setVisible={setRecommendationLimit} user={user} onRequireLogin={onRequireLogin} onRfqCreated={onRfqCreated} />
      </>}
      {product&&available&&chat?.id===id&&chat.token===chatToken&&chat.actor===(user?._id||user?.id)&&user?.role==='buyer'&&<DirectProductDialog user={user} productId={id} onClose={()=>setChat(null)}/>}
      {product&&previewId===id&&<ProductPreview id={id} user={user}
        onRequestQuote={sessionLoading?undefined:fresh=>{
          if(sessionLoading || (user&&user.role!=='buyer') || !(fresh.availability==='in_stock'||fresh.inStock===true))return;
          setPreviewId(null);
          if(!user)onRequireLogin(productPath(id)+'?rfq=1');
          else navigate(productPath(id)+'?rfq=1');
        }}
        onCompare={fresh=>{setPreviewId(null);setComparison({id,quantity:parseQuantity(fresh.moq)});}}
        onReport={()=>{setPreviewId(null);setReportId(id);}}
        onClose={()=>setPreviewId(null)}/>}
      {product&&reportId===id&&<ReportModal targetType="product" targetId={id} targetName={product.name} onClose={()=>setReportId(null)}/>}
      {product&&comparison?.id===id&&<ComparableOffersDialog productId={id} initialQuantity={comparison.quantity} onClose={()=>setComparison(null)}/>}
      {product && available && rfqIntent?.id === id && <RFQModal key={id + ':' + (user?._id || 'visitor')} product={product} user={user} initialQuantity={rfqIntent.quantity} onClose={() => setRfqIntent(null)} onRequireLogin={() => onRequireLogin(rfqPath(rfqIntent.quantity))} onSuccess={onRfqCreated} />}
    </main></>;
}
