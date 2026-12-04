import { useId } from 'react';
import { useTranslation } from '../../i18n/LanguageContext';
import { useLabels, formatMoney, localeFor } from '../../i18n/useLabels';
import { cardPrice } from './cardPrice';
import { detailPricing, parseQuantity, validOrderQuantity } from './detailPricing';

export default function ProductQuantityPricing({ product, quantity, onQuantityChange }) {
  const l = useLabels(), { lang } = useTranslation(), tierId = useId();
  const result = detailPricing(product, quantity);
  const valid = validOrderQuantity(product, quantity), minimum = parseQuantity(product.moq);
  const tiers = cardPrice(product).kind !== 'unknown' && product.pricingMode !== 'on_request'
    ? [...(product.priceTiers || [])].sort((a, b) => a.minQty - b.minQty) : [];
  const money = value => formatMoney(value, product.currency, lang);
  function tierMoney(value) {
    const parts = new Intl.NumberFormat(localeFor(lang), { style: 'currency', currency: product.currency, minimumFractionDigits: 0 }).formatToParts(value);
    return { amount: parts.filter(part => !['currency','literal'].includes(part.type)).map(part => part.value).join(''), currency: parts.find(part => part.type === 'currency')?.value };
  }
  const unavailable = l('السعر غير متاح', 'Prix indisponible', 'Price unavailable');
  const fixed = result.kind === 'fixed';
  function adjust(delta) {
    const next = valid === null ? minimum : valid + delta;
    if (validOrderQuantity(product, next) !== null) onQuantityChange(String(next));
  }
  return <div className="atlas-detail-pricing">
    <div className="atlas-tier-box">
    {!!tiers.length && <div className="atlas-detail-tiers"><div className="atlas-tier-heading"><strong>{l('شرائح السعر حسب الكمية', 'Tarifs par quantité', 'Price tiers by quantity')}</strong><small>{l('لكل وحدة', 'par unité', 'per unit')}</small></div>
      <div className="atlas-tier-list" role="group" aria-label={l('شرائح السعر حسب الكمية', 'Tarifs par quantité', 'Price tiers by quantity')}>
        {tiers.map(tier => {
          const display = tierMoney(tier.price);
          const range = tier.maxQty == null ? l('ابتداءً من ', 'À partir de ', 'From ') + tier.minQty : tier.minQty + '–' + tier.maxQty;
          return <button type="button" key={tier.minQty} className="atlas-tier-choice" aria-label={range + ' ' + product.unit} aria-describedby={tierId + '-' + tier.minQty} aria-pressed={fixed && result.tierMin === tier.minQty} onClick={() => onQuantityChange(String(tier.minQty))}>
            <strong id={tierId + '-' + tier.minQty}><bdi dir="ltr">{display.amount} <small>{display.currency}</small></bdi></strong>
            <span><bdi dir="ltr">{tier.maxQty == null ? tier.minQty + '+' : tier.minQty + '–' + tier.maxQty}</bdi> {product.unit}</span>
          </button>;
        })}
      </div></div>}
    <p className="atlas-detail-moq">{l('الحد الأدنى للطلب', 'Commande minimum')}: <strong>{minimum ?? '—'} {product.unit}</strong></p>
    </div>
    <div className="atlas-quantity-panel">
      <label htmlFor="atlas-detail-quantity">{l('اختر الكمية', 'Choisir la quantité', 'Choose quantity')}</label>
      <div className="atlas-quantity-stepper">
        <button type="button" aria-label={l('تقليل الكمية', 'Diminuer la quantité', 'Decrease quantity')} disabled={valid === null || valid <= minimum} onClick={() => adjust(-1)}>−</button>
        <input id="atlas-detail-quantity" type="text" inputMode="numeric" dir="ltr" maxLength={16} value={quantity} aria-invalid={valid === null} aria-describedby="atlas-detail-estimate" onChange={event => onQuantityChange(event.target.value)} />
        <button type="button" aria-label={l('زيادة الكمية', 'Augmenter la quantité', 'Increase quantity')} disabled={minimum === null || valid === Number.MAX_SAFE_INTEGER} onClick={() => adjust(1)}>+</button>
      </div>
      <div id="atlas-detail-estimate" aria-live="polite">
    <p className="atlas-detail-muted">{l('سعر الوحدة للكمية المختارة', 'Prix unitaire pour la quantité choisie', 'Unit price for selected quantity')}</p>
    <p className="atlas-detail-price" data-price-kind={result.kind}>{fixed ? <>{money(result.unitPrice)} <small>/ {product.unit}</small></> : product.pricingMode === 'on_request' ? l('السعر عند الطلب', 'Prix sur demande', 'Price on request') : unavailable}</p>
        {valid === null ? <p className="atlas-quantity-error">{l('أدخل كمية صحيحة لا تقل عن الحد الأدنى.', 'Saisissez une quantité entière valide au moins égale au minimum.', 'Enter a valid whole quantity at least equal to the minimum.')}</p>
          : fixed ? <><p className="atlas-detail-muted">{result.tierMin === null && !!tiers.length ? l('السعر الأساسي ينطبق على هذه الكمية.', 'Le prix de base s’applique à cette quantité.', 'Base price applies to this quantity.') : null}</p>
            <p className="atlas-quantity-total">{l('الإجمالي التقديري', 'Total estimatif', 'Estimated total')}: <strong>{result.total === null ? '—' : money(result.total)}</strong></p></>
          : <p>{result.kind === 'request' ? l('يحدد المورد السعر في عرضه.', 'Le fournisseur fixe le prix dans son offre.', 'The supplier sets the price in their quote.') : unavailable}</p>}
        <p className="atlas-detail-muted">{l('تقدير غير ملزم، دون الشحن والرسوم. السعر النهائي وفق عرض المورد.', 'Estimation non contractuelle, hors livraison et frais. Prix final selon le devis du fournisseur.', 'Non-binding estimate, excluding delivery and fees. Final price follows the supplier quote.')}</p>
      </div>
    </div>
  </div>;
}
