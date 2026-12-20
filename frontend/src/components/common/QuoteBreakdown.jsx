import { useLabels, formatMoney } from '../../i18n/useLabels';
import { useTranslation } from '../../i18n/LanguageContext';

// The supplier's fee is per order. Legacy quotes can have delivery terms
// in free text, so a missing fee must never be rendered as free shipping.
export default function QuoteBreakdown({ offer, confirm = false }) {
  const l = useLabels(), { lang } = useTranslation();
  const money = value => formatMoney(value, offer.currency, lang);
  const priced = offer.shippingFee != null && offer.goodsTotal != null;
  return <>
    {priced && <p>{l('ثمن السلع', 'Marchandises', 'Goods')} <bdi>{money(offer.goodsTotal)}</bdi> · {l('التوصيل', 'Livraison', 'Shipping')} <bdi>{money(offer.shippingFee)}</bdi></p>}
    {confirm && <>
      {!priced && <p>{l('مصاريف التوصيل غير محددة. راجع الشروط مع المورد قبل القبول.', 'Frais de livraison non précisés. Vérifiez les conditions avant de confirmer.', 'Shipping is unspecified. Check the terms before accepting.')}</p>}
      <p><strong>{priced ? l('المجموع مع التوصيل', 'Total livraison incluse', 'Total including shipping') : l('مجموع السلع', 'Marchandises', 'Goods total')} <bdi>{money(offer.totalPrice)}</bdi></strong></p>
      <p>{l('التسليم بالأيام','Délai en jours','Delivery in days')} · {offer.deliveryDays ?? '—'}</p>
      <p>{l('شروط الدفع','Conditions de paiement','Payment terms')} · {offer.paymentTerms || l('غير محددة','Non précisées','Unspecified')}</p>
      {offer.notes && <p>{offer.notes}</p>}
    </>}
  </>;
}
