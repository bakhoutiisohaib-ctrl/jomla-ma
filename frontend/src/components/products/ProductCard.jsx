import { useState } from 'react';
import RFQModal from './RFQModal';
import ReportModal from '../common/ReportModal';
import ProtectedImage from '../common/ProtectedImage';
import ProductPreview from './ProductPreview';
import ComparableOffersDialog from './ComparableOffersDialog';
import {parseQuantity} from './detailPricing';
import { MarketIcon } from '../common/MarketLayout';
import AddToQuoteCart from '../cart/AddToQuoteCart';
import SupplierRating from './SupplierRating';
import FavoriteButton from '../favorites/FavoriteButton';
import { cardPrice } from './cardPrice';
import { localCatalogUnit } from './localCatalogUnit';
import '../../styles/atlas-cards.css';
import { Link, productPath, storePath, supplierPath, navigate } from '../../navigation';
import { useTranslation } from '../../i18n/LanguageContext';
import { useLabels, formatMoney, localeFor } from '../../i18n/useLabels';
function RangePrice({ min, max, currency, lang, compact = false }) {
  const formatter = new Intl.NumberFormat(localeFor(lang), { style: 'currency', currency, currencyDisplay: 'code', minimumFractionDigits: 0 });
  const amount = value => formatter.formatToParts(value)
    .filter(part => ['integer','group','decimal','fraction'].includes(part.type))
    .map(part => part.value).join('');
  return <><bdi dir="ltr">{amount(min)}{min!==max && <>{compact?'–':' – '}{amount(max)}</>}</bdi> <bdi>{currency === 'MAD' && lang === 'ar' ? 'د.م.' : currency}</bdi></>;
}
export default function ProductCard({
  product,
  user,
  onRfqCreated,
  onView,
  onRequireLogin,
  referenceCompact = false, priceContext
}) {
  const l = useLabels(),
    {
      lang
    } = useTranslation();
  const [showRFQ, setShowRFQ] = useState(false),
    [showReport, setShowReport] = useState(false);
  const [showPreview, setShowPreview] = useState(false),[comparison,setComparison]=useState(null);
  const supplier = product.supplierId,
    supplierId = supplier?._id || supplier;
  const storeId = product.storeId?._id || product.storeId;
  const available = product.availability === 'in_stock' || product.inStock === true;
  const price = cardPrice(product, priceContext);
  // Ordinary available offers, including base-price filters/sorts, use the reference card.
  // Search-specific estimates, matches and unavailable offers keep explicit context.
  const minimal = referenceCompact && available && !priceContext?.structured &&
    !['exact','similar'].includes(product.matchType) && ['single','range','base'].includes(price.kind);
  const unitLabel = minimal ? localCatalogUnit(product.unit, lang) : product.unit;
  function requestQuote(fresh) {
    if (!(fresh.availability === 'in_stock' || fresh.inStock === true) || (user && user.role !== 'buyer')) return;
    onView?.(fresh._id);
    setShowPreview(false);
    if (!localStorage.getItem('supplierToken')) onRequireLogin?.(productPath(fresh._id) + '?rfq=1');
    else if (minimal) navigate(productPath(fresh._id) + '?rfq=1');
    else setShowRFQ(true);
  }
  return <article className={'product-card atlas-compact-card atlas-density-card' + (minimal?' atlas-reference-card':'')}>
    <div className="atlas-card-media">
      <Link to={productPath(product._id)} aria-label={l('صورة المنتج: ', 'Image du produit : ', 'Product image: ') + product.name}><ProtectedImage value={product.imageUrl} alt={product.name} loading="lazy" /></Link>
      {!minimal && <button type="button" className="atlas-quick-view" aria-label={l('معاينة سريعة: ', 'Aperçu rapide : ', 'Quick preview: ') + product.name} onClick={() => setShowPreview(true)}><MarketIcon name="eye" /><span>{l('معاينة', 'Aperçu', 'Preview')}</span></button>}
      <FavoriteButton product={product} />
      <div className="atlas-card-image-badges">
        <SupplierRating supplierId={supplierId} compact referenceBadge={minimal} />
        {supplier?.isVerified === true && supplier.verificationStatus === 'verified' && <span className="atlas-supplier-verified atlas-card-trust" aria-label={l('راجعته المنصة', 'Vérifié par la plateforme')} title={l('راجعته المنصة', 'Vérifié par la plateforme')}>{minimal ? <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2 22 6v7c0 5-5 8-10 10C7 21 2 18 2 13V6z"/><path d="m7 12 3 3 7-7" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></svg> : <span aria-hidden="true">✓</span>} {l('مورد موثق', 'Vérifié', 'Verified')}</span>}
      </div>
    </div>
    <div className="product-body">
      {!priceContext?.structured&&['exact', 'similar'].includes(product.matchType) && <span className="badge">{product.matchBasis === 'exact_image' ? l('الصورة نفسها', 'Même fichier image') : product.matchType === 'exact' ? l('تطابق نصي', 'Correspondance textuelle') : product.matchBasis==='similar_image'?l('تشابه بصري','Similarité visuelle','Visual similarity'):l('مرشح مشابه', 'Résultat similaire')}</span>}
    <h3><Link to={productPath(product._id)} title={product.name}>{product.name}</Link></h3>
    <p className="price atlas-card-price" data-price-kind={price.kind} title={minimal ? l('السعر للوحدة: ','Prix par unité : ','Price per unit: ')+unitLabel : undefined}><strong className={minimal?"atlas-reference-amount":undefined}>
      {price.kind === 'request' ? l('السعر عند الطلب', 'Prix sur demande', 'Price on request')
        : price.kind === 'unknown' ? l('السعر غير متاح', 'Prix indisponible', 'Price unavailable')
        : price.kind === 'range' ? <RangePrice min={price.min} max={price.max} currency={product.currency} lang={lang} compact={minimal} />
        : minimal ? <RangePrice min={price.value} max={price.value} currency={product.currency} lang={lang} compact /> : <bdi>{formatMoney(price.value, product.currency, lang)}</bdi>}</strong>
      {!['request','unknown'].includes(price.kind) && <small className="atlas-card-unit" title={product.unit}> / {unitLabel}</small>}
    </p>
    {['range','quantity','base','moq'].includes(price.kind) && <p className="atlas-card-price-context">
      {price.kind === 'range' ? l('حسب الكمية', 'Selon quantité', 'By quantity')
        : price.kind === 'base' ? l('السعر الأساسي للبحث', 'Prix de base du filtre', 'Search base price')
        : (price.kind==='moq'?l('عند الحد الأدنى: ','Au minimum : ','At MOQ: '):l('للكمية المطلوبة: ', 'Pour la quantité : ', 'For quantity: ')) + price.quantity + ' ' + unitLabel}
    </p>}
    {!minimal && <div className="atlas-card-origin">
    {supplier?.name && <Link className="atlas-card-supplier" title={supplier.name} to={storeId ? storePath(storeId) : supplierPath(supplierId)}><MarketIcon name="store" /><span>{supplier.name}</span></Link>}
    {(product.city || supplier?.city) && <span className="atlas-card-city" title={product.city || supplier?.city}>{product.city || supplier?.city}</span>}</div>}{!available && <p className="atlas-card-unavailable">{l('غير متوفر', 'Indisponible', 'Unavailable')}</p>}
    </div><div className="product-footer"><div className="actions"><p className="atlas-card-moq">{l('أقل طلب', 'Min.', 'MOQ')}: <strong>{product.moq} <span className="atlas-card-unit" title={product.unit}>{unitLabel}</span></strong></p>
      {!minimal && <button className="primary" aria-label={l('طلب عرض سعر', 'Demander un devis')} disabled={!available || Boolean(user && user.role !== 'buyer')} title={user && user.role !== 'buyer' ? l('طلب العرض متاح لحساب المشتري', 'Demande réservée aux acheteurs') : undefined} onClick={() => requestQuote(product)}>{l('طلب عرض', 'Devis')}</button>}
      <AddToQuoteCart product={product} quantity={price.kind === 'quantity' ? price.quantity : undefined} user={user} compact />
    </div></div>
    {showRFQ && <RFQModal product={product} user={user} onSuccess={onRfqCreated} onClose={() => setShowRFQ(false)} onRequireLogin={onRequireLogin} />}
    {showReport && <ReportModal targetType="product" targetId={product._id} targetName={product.name} onClose={() => setShowReport(false)} />}
    {comparison&&<ComparableOffersDialog productId={comparison.id} initialQuantity={comparison.quantity} onClose={()=>setComparison(null)}/>}
    {showPreview && <ProductPreview id={product._id} priceContext={priceContext} user={user} onRequestQuote={minimal?requestQuote:undefined} onCompare={fresh=>{setShowPreview(false);setComparison({id:fresh._id,quantity:parseQuantity(priceContext?.quantity)??parseQuantity(fresh.moq)});}} onReport={() => { setShowPreview(false); setShowReport(true); }} onClose={() => setShowPreview(false)} />}
  </article>;
}
