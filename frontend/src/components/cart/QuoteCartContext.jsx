import { createContext, useContext, useEffect, useMemo, useSyncExternalStore } from 'react';
import { useSessionToken } from '../../api/session';

const CartContext = createContext(null);
const EVENT = 'jomla:quote-cart';
export const CART_LIMIT = 24;
const prefix = 'jomla:quote-selection:v1:';
const validId = id => typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id);
function owner(token) {
  if (!token) return 'guest';
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return /^[a-z0-9_-]{1,80}$/i.test(payload.id) ? payload.id : 'unavailable';
  } catch { return 'unavailable'; }
}
function read(key) { try { return sessionStorage.getItem(key) || '[]'; } catch { return '[]'; } }
// Keep legacy ID-only rows readable. An explicit quantity travels with its ID
// in one storage write, including during guest transfer and product removal.
function parse(raw) {
  const rows = new Map();
  try {
    const data = JSON.parse(raw);
    if (Array.isArray(data)) for (const entry of data) {
      const id = typeof entry === 'string' ? entry : entry?.id;
      if (!validId(id) || rows.has(id)) continue;
      const quantity = entry.quantity;
      rows.set(id, Number.isSafeInteger(quantity) && quantity > 0 ? quantity : undefined);
      if (rows.size === CART_LIMIT) break;
    }
  } catch { /* Ignore a malformed session record. */ }
  return rows;
}
function write(key, rows) {
  const items = Array.from(rows, ([id, quantity]) => quantity == null ? id : { id, quantity });
  try { sessionStorage.setItem(key, JSON.stringify(items)); window.dispatchEvent(new Event(EVENT)); return true; } catch { return false; }
}
function subscribe(listener) { window.addEventListener(EVENT, listener); window.addEventListener('storage', listener); return () => { window.removeEventListener(EVENT, listener); window.removeEventListener('storage', listener); }; }

export function QuoteCartProvider({ children }) {
  const token = useSessionToken(), account = owner(token), key = prefix + account;
  const raw = useSyncExternalStore(subscribe, () => read(key), () => '[]');
  const rows = useMemo(() => parse(raw), [raw]);
  useEffect(() => {
    if (account === 'guest' || account === 'unavailable') return;
    const guestKey = prefix + 'guest', guestItems = parse(read(guestKey));
    if (!guestItems.size) return;
    const mine = parse(read(key));
    for (const [id, quantity] of guestItems) {
      if (!mine.has(id) && mine.size >= CART_LIMIT) continue;
      if (!mine.has(id) || quantity != null) mine.set(id, quantity);
      guestItems.delete(id);
    }
    if (write(key, mine)) write(guestKey, guestItems);
  }, [account, key]);
  const cart = {
    items: Array.from(rows.keys()),
    quantity: id => rows.get(id),
    add(id, quantity) {
      if (!validId(id) || (quantity !== undefined && (!Number.isSafeInteger(quantity) || quantity <= 0))) return 'invalid';
      const current = parse(read(key));
      if (current.has(id) && (quantity == null || current.get(id) === quantity)) return 'exists';
      if (!current.has(id) && current.size >= CART_LIMIT) return 'full';
      current.set(id, quantity);
      return write(key, current) ? 'added' : 'unavailable';
    },
    remove(id) {
      const current = parse(read(key));
      current.delete(id);
      return write(key, current);
    }
  };
  return <CartContext.Provider value={cart}>{children}</CartContext.Provider>;
}
export function useQuoteCart() { return useContext(CartContext); }
