// finalX (OU-01, OU-02): a phone can track several orders at once.
// Before: one localStorage slot ('activeOrderId'), so a second order — or an abandoned online payment —
// silently replaced the first. Now: a small list, newest first, expiring after 8 hours.
// The legacy keys are still written (newest open order) so older screens keep working.

export interface ActiveOrder {
  id: string;
  vendorId: string;
  token?: string | null;
  status?: string; // pending | preparing | completed | cancelled | awaiting_payment | payment_failed
  vendorName?: string;
  placedAt: number;
}

const KEY = 'ou_active_orders_v1';
const MAX = 6;
const TTL_MS = 8 * 60 * 60 * 1000;

const read = (): ActiveOrder[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    const list: ActiveOrder[] = Array.isArray(raw) ? raw : [];
    const now = Date.now();
    return list.filter((o) => o && o.id && now - (o.placedAt || 0) < TTL_MS);
  } catch {
    return [];
  }
};

const syncLegacy = (list: ActiveOrder[]) => {
  try {
    const open = list.find((o) => !isTerminal(o.status));
    const newest = open || list[0];
    if (newest) {
      localStorage.setItem('activeOrderId', newest.id);
      if (newest.token) localStorage.setItem('activeOrderToken', String(newest.token));
      else localStorage.removeItem('activeOrderToken');
      localStorage.setItem('activeOrderStatus', newest.status || 'pending');
    } else {
      localStorage.removeItem('activeOrderId');
      localStorage.removeItem('activeOrderToken');
      localStorage.removeItem('activeOrderStatus');
    }
  } catch { /* ignore */ }
};

const write = (list: ActiveOrder[]) => {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX))); } catch { /* ignore */ }
  syncLegacy(list);
  try { window.dispatchEvent(new Event('ou-active-orders')); } catch { /* ignore */ }
};

export const isTerminal = (s?: string) =>
  s === 'cancelled' || s === 'rejected' || s === 'payment_failed';

/** One-time migration from the old single-slot keys. */
const migrate = () => {
  try {
    if (localStorage.getItem(KEY)) return;
    const id = localStorage.getItem('activeOrderId');
    if (!id) return;
    write([{
      id,
      vendorId: localStorage.getItem('pabee_last_vendor') || '',
      token: localStorage.getItem('activeOrderToken'),
      status: localStorage.getItem('activeOrderStatus') || 'pending',
      placedAt: Date.now(),
    }]);
  } catch { /* ignore */ }
};

export function getActiveOrders(vendorId?: string): ActiveOrder[] {
  migrate();
  const list = read();
  return vendorId ? list.filter((o) => !o.vendorId || o.vendorId === vendorId) : list;
}

export function getActiveOrder(id: string): ActiveOrder | undefined {
  return read().find((o) => o.id === id);
}

export function upsertActiveOrder(o: Omit<ActiveOrder, 'placedAt'> & { placedAt?: number }): void {
  const list = read();
  const i = list.findIndex((x) => x.id === o.id);
  if (i >= 0) {
    list[i] = { ...list[i], ...o, placedAt: list[i].placedAt };
    write(list);
  } else {
    write([{ ...o, placedAt: o.placedAt ?? Date.now() }, ...list]);
  }
}

export function updateActiveOrder(id: string, patch: Partial<ActiveOrder>): void {
  const list = read();
  const i = list.findIndex((x) => x.id === id);
  if (i < 0) return;
  list[i] = { ...list[i], ...patch };
  write(list);
}

export function removeActiveOrder(id: string): void {
  write(read().filter((o) => o.id !== id));
}

/** Newest order for this stall that is still worth showing on open (not cancelled/failed). */
export function getNewestOpenOrder(vendorId: string): ActiveOrder | undefined {
  return getActiveOrders(vendorId).find((o) => !isTerminal(o.status) && o.status !== 'completed');
}
