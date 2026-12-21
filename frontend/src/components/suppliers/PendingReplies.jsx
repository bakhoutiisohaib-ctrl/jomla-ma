import { useLabels } from '../../i18n/useLabels';

export default function PendingReplies({ pending, onRequest, detail=false }) {
  const l = useLabels();
  if (!pending.length) return null;
  const time = r => Date.parse(r.createdAt) || Infinity;
  const first = pending.reduce((a, b) => time(b) < time(a) ? b : a);
  const action = l('فتح أقدم طلب', 'Ouvrir la demande la plus ancienne', 'Open oldest request');
  return <button className="office-replies" type="button" title={action} onClick={() => onRequest(first)}>
    {l('طلبات خاصها جواب', 'Demandes à traiter', 'Awaiting reply')} ({pending.length})
    <span aria-hidden="true">{l('‹', '›', '›')}</span>
    {detail && <small className="seller-reply-detail">{[first.buyerName,first.productId?.name,[first.quantity,first.productId?.unit].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}</small>}
  </button>;
}
