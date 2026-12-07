import { useEffect, useState } from 'react';
import { apiRequest } from '../../api/config';
import { useLabels } from '../../i18n/useLabels';
import { validatedPublicReviews } from '../reviews/reviewPresentation';

// Share only pending public requests, never persist a supplier's rating snapshot.
const pending = new Map();
function readRating(id) {
  if (!pending.has(id)) {
    const request = apiRequest('/reviews/' + id + '?limit=1', { token: '', cache: 'no-store' })
      .then(data => validatedPublicReviews(data,id,1,1)?.stats || null)
      .catch(() => null)
      .finally(() => pending.delete(id));
    pending.set(id, request);
  }
  return pending.get(id);
}

export default function SupplierRating({ supplierId, compact = false, referenceBadge = false }) {
  const l = useLabels(), [state, setState] = useState(null);
  useEffect(() => {
    if (!/^[a-f\d]{24}$/i.test(supplierId || '')) return;
    let active = true, generation = 0;
    async function load() {
      if (document.visibilityState === 'hidden') return;
      const current = ++generation, stats = await readRating(supplierId);
      if (active && current === generation) setState({ id: supplierId, stats });
    }
    function changed() {
      if (document.visibilityState === 'hidden') { generation++; setState(null); }
      else load();
    }
    load();
    const timer = setInterval(load, 30000);
    document.addEventListener('visibilitychange', changed);
    return () => { active = false; clearInterval(timer); document.removeEventListener('visibilitychange', changed); };
  }, [supplierId]);
  const stats = state && state.id === supplierId ? state.stats : null;
  if (stats?.total === 0 && compact && referenceBadge) {
    const label=l('لا توجد تقييمات محتسبة من تعاملات أقرها الطرفان','Aucun avis issu de transactions confirmées','No ratings from mutually confirmed transactions');
    return <span className="atlas-supplier-rating atlas-card-rating atlas-card-unrated" role="img" aria-label={label} title={label}>{l('بلا تقييم','Sans avis','No ratings')}</span>;
  }
  if (!stats?.total) return null;
  if (compact) {
    const label = l('تقييم المورد من تعاملات أقرها الطرفان', 'Avis fournisseur issus de transactions confirmées', 'Supplier rating from mutually confirmed transactions') + ': ' + stats.avg.toFixed(1) + '/5 (' + stats.total + ')';
    return <span className="atlas-supplier-rating atlas-card-rating" role="img" aria-label={label} title={label}><span aria-hidden="true">★</span><bdi aria-hidden="true">{stats.avg.toFixed(1) + (referenceBadge ? '' : '/5') + ' (' + stats.total + ')'}</bdi></span>;
  }
  return <p className="atlas-supplier-rating"><span aria-hidden="true">★</span> <strong>{stats.avg.toFixed(1)}/5</strong> <span>{l('تقييم المورد من تعاملات أقرها الطرفان', 'Avis fournisseur issus de transactions confirmées','Supplier rating from mutually confirmed transactions')} ({stats.total})</span></p>;
}
