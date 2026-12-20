import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../../../api/config';
import { getSessionToken } from '../../../api/session';
import { useTranslation } from '../../../i18n/LanguageContext';

import { officeZone } from './moroccoTime';
import { remaining } from './officeInsights';

const path = '/merchant-office';
function requestKey() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  const bytes = window.crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b,i) => ([4,6,8,10].includes(i) ? '-' : '') + b.toString(16).padStart(2,'0')).join('');
}
export const low = p => Boolean(p.stock && !p.unitChanged && remaining(p) <= p.stock.min);
export const availableStore = stores => stores.find(s => s.reviewStatus === 'approved' && s.isActive && !s.adminSuspended);
export const published = p => p.isDraft === false && p.moderationStatus !== 'hidden';
export const usable = p => Boolean(p.name && p.unit && p.currency === 'MAD' && !p.unitChanged);
export function cents(text) {
  const normalized = String(text).trim().replace(',', '.');
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(normalized)) return NaN;
  const [whole, fraction = ''] = normalized.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

export function useAmounts() {
  const { lang } = useTranslation();
  const locale = lang === 'ar' ? 'ar-MA' : lang === 'fr' ? 'fr-MA' : 'en-GB';
  const fmt = new Intl.NumberFormat(locale, { style: 'currency', currency: 'MAD', maximumFractionDigits: 2, minimumFractionDigits: 0 });
  return {
    money: n => Number.isSafeInteger(n) ? fmt.format(n / 100) : '—',
    date: d => new Date(d).toLocaleDateString(locale, { timeZone: officeZone(new Date(d)), day: 'numeric', month: 'short', year: 'numeric' })
  };
}

// The whole workspace remounts when its authenticated session changes.
// A retry always reuses the same body; an uncertain save cannot create a second sale.
export default function useOfficeBook(scope, revision, tab, quoteId = '') {
  const [snapshot, setSnapshot] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [failed, setFailed] = useState(false);
  const active = useRef(null);
  const load = useCallback(async (ctx, forQuote = '') => {
    ctx.read?.abort();
    const read = new AbortController();
    ctx.read = read;
    try {
      const data = await apiRequest(path, { token: ctx.token, signal: read.signal, cache: 'no-store' });
      if (!ctx.valid() || read.signal.aborted) return;
      if (!Array.isArray(data?.documents) || !Array.isArray(data.products) || !Array.isArray(data.clients) ||
          !Array.isArray(data.journal) || !data.totals || !Number.isSafeInteger(data.revision)) throw Error();
      setSnapshot({ scope, data, forQuote });
      setFailed(false);
      return data;
    } catch {
      if (ctx.valid() && !read.signal.aborted) setFailed(true);
    }
  }, [scope]);
  useEffect(() => {
    if (!scope) return;
    const ctx = { token: getSessionToken(), valid: () => active.current === ctx && ctx.token === getSessionToken() };
    active.current = ctx;
    return () => {
      active.current = null;
      ctx.read?.abort();
      ctx.write?.abort();
    };
  }, [scope]);
  useEffect(() => {
    const ctx = active.current;
    if (!scope || !ctx) return;
    const update = () => {
      if (!ctx.valid() || ctx.write) return;
      // An owner may sell at the counter in another tab while a quote is open.
      if (quoteId) setSnapshot(old => old?.forQuote ? { ...old, forQuote:'' } : old);
      load(ctx, quoteId);
    };
    update();
    if (!quoteId) return;
    window.addEventListener('focus',update);
    return () => window.removeEventListener('focus',update);
  }, [scope, revision, tab, load, quoteId]);

  const book = scope && snapshot?.scope === scope && !failed ? snapshot.data : null;
  const save = async payload => {
    const ctx = active.current;
    if (!ctx?.valid() || ctx.write || !book) return;
    if (!window.crypto?.getRandomValues && !window.crypto?.randomUUID) { setError('INVALID'); return; }
    ctx.read?.abort();
    ctx.write = new AbortController();
    setBusy(true);
    setError('');
    try {
      if (!ctx.pending) ctx.pending = { ...payload, revision: book.revision, key: requestKey() };
      const result = await apiRequest(path, { method: 'POST', body: ctx.pending, token: ctx.token, signal: ctx.write.signal });
      if (!ctx.valid()) return;
      if (result.id !== ctx.pending.key) throw Error();
      ctx.pending = null;
      const updated = await load(ctx);
      if (ctx.valid()) return { id: result.id, updated };
    } catch (e) {
      if (!ctx.valid()) return;
      if (e.status >= 400 && e.status < 500) {
        ctx.pending = null;
        setError(e.data?.code || 'INVALID');
        if (e.status === 409) await load(ctx);
      } else {
        setError('UNCERTAIN');
      }
    } finally {
      ctx.write = null;
      if (ctx.valid()) setBusy(false);
    }
  };
  const quoteBook = quoteId && snapshot?.forQuote === quoteId ? book : null;
  return { book, quoteBook, busy, save, error, failed, clear: () => setError(''), retry: () => load(active.current) };
}
