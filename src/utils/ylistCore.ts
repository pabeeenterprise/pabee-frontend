// finalX — shared pieces for the Ylist features:
// device ID, IST dates, staff session, append-only action log, offline outbox, owner step-up PIN.
// Everything here is small and framework-free so the components stay readable.

export const API_URL: string = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_URL) || 'https://pabee-backend-asia.onrender.com';

const safe = <T,>(fn: () => T, fallback: T): T => { try { return fn(); } catch { return fallback; } };
export const readJSON = <T,>(key: string, fallback: T): T => safe(() => { const v = localStorage.getItem(key); return v ? (JSON.parse(v) as T) : fallback; }, fallback);
export const writeJSON = (key: string, value: unknown) => safe(() => localStorage.setItem(key, JSON.stringify(value)), undefined);

export function uuid(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && 'randomUUID' in c) return (c as Crypto & { randomUUID(): string }).randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

// ---------- device ----------
export function getDeviceId(): string {
  let id = safe(() => localStorage.getItem('ou_device_id'), null as string | null);
  if (!id) { id = uuid(); safe(() => localStorage.setItem('ou_device_id', id as string), undefined); }
  return id;
}
/** Short, stable per-device code for the offline bill series, e.g. "K7". */
export function deviceCode(): string {
  const id = getDeviceId().replace(/-/g, '');
  const n = parseInt(id.slice(0, 6), 16) % 1296;
  return n.toString(36).toUpperCase().padStart(2, '0');
}

// ---------- IST dates (every day / month boundary is India time) ----------
const IST_OFFSET_MS = 330 * 60 * 1000;
export function istParts(d: Date = new Date()) {
  const t = new Date(d.getTime() + IST_OFFSET_MS);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), h: t.getUTCHours(), min: t.getUTCMinutes(), dow: t.getUTCDay() };
}
export function istDayKey(d: Date = new Date()): string {
  const p = istParts(d);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}
export function istMonthKey(d: Date = new Date()): string { return istDayKey(d).slice(0, 7); }
export function fyOf(d: Date = new Date()): string {
  const p = istParts(d);
  const start = p.m >= 4 ? p.y : p.y - 1;
  return `${String(start).slice(2)}${String(start + 1).slice(2)}`;
}

// ---------- feature flags ----------
export type YFlag = 'voice' | 'offline' | 'gst' | 'theft' | 'addon' | 'forecast' | 'stations' | 'menuImport' | 'profiling';
const DEFAULT_FLAGS: Record<YFlag, boolean> = {
  gst: true,        // BE-3, BE-24 live
  theft: true,      // BE-15, BE-16, BE-17, BE-25, BE-28 live
  offline: true,    // BE-14 live (test on real phone before merging to main)
  forecast: false,  // waits for BE-19 (/prep-components)
  stations: false,  // waits for BE-19, BE-21
  menuImport: false,// waits for BE-22 (/menu/bulk)
  addon: false,     // waits for BE-18 (/addon-pairs, /addon-suggestions)
  profiling: false, // waits for BE-23 (/api/customers/*)
  voice: false,     // keep off until tested in stall noise
};
export function flagOn(f: YFlag): boolean {
  const flags = readJSON<Partial<Record<YFlag, boolean>>>('ou_flags_v1', {});
  return typeof flags[f] === 'boolean' ? Boolean(flags[f]) : DEFAULT_FLAGS[f];
}

// ---------- staff session ----------
export interface StaffRef { staffId: string; name: string; role: 'owner' | 'staff'; since: number }
const STAFF_KEY = (v: string) => `ou_staff_current_${v}`;
const STAFF_IDLE_MS = 4 * 60 * 60 * 1000;
export function getCurrentStaff(vendorId: string): StaffRef | null {
  const s = readJSON<StaffRef | null>(STAFF_KEY(vendorId), null);
  if (!s) return null;
  if (Date.now() - s.since > STAFF_IDLE_MS) { safe(() => localStorage.removeItem(STAFF_KEY(vendorId)), undefined); return null; }
  return s;
}
export function setCurrentStaff(vendorId: string, s: StaffRef | null) {
  if (s) writeJSON(STAFF_KEY(vendorId), s); else safe(() => localStorage.removeItem(STAFF_KEY(vendorId)), undefined);
  window.dispatchEvent(new CustomEvent('ou:staff-changed'));
}
export function touchStaff(vendorId: string) {
  const s = getCurrentStaff(vendorId);
  if (s) writeJSON(STAFF_KEY(vendorId), { ...s, since: Date.now() });
}

// ---------- step-up PIN (asks again before risky actions) ----------
export interface StepUpRequest { vendorId: string; reason: string; owner: boolean; resolve: (who: StaffRef | null) => void }
/** owner:true → only the OWNER's PIN works (cancel after paid, undo paid, day-close override, menu publish,
 *  deleting a cash entry). Otherwise the signed-in person confirms with their own PIN (discounts, reprints). */
export function requireStepUp(vendorId: string, reason: string, opts: { owner?: boolean } = {}): Promise<StaffRef | null> {
  return new Promise((resolve) => {
    window.dispatchEvent(new CustomEvent<StepUpRequest>('ou:stepup', { detail: { vendorId, reason, owner: !!opts.owner, resolve } }));
  });
}

// Owner PIN works offline: after a successful online check we keep a salted hash on this device.
async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
const OWNER_HASH = (v: string) => `ou_owner_pin_hash_${v}`;
export async function rememberOwnerPin(vendorId: string, pin: string) {
  try { const salt = uuid(); writeJSON(OWNER_HASH(vendorId), { salt, hash: await sha256(`${salt}:${pin}`) }); } catch { /* no crypto: online only */ }
}
export async function checkOwnerPinOffline(vendorId: string, pin: string): Promise<boolean | null> {
  const h = readJSON<{ salt: string; hash: string } | null>(OWNER_HASH(vendorId), null);
  if (!h) return null;
  try { return (await sha256(`${h.salt}:${pin}`)) === h.hash; } catch { return null; }
}

// ---------- authenticated fetch with staff + device + idempotency headers ----------
type TokenGetter = () => Promise<string | null>;
let tokenGetter: TokenGetter = async () => null;
export function setTokenGetter(fn: TokenGetter) { tokenGetter = fn; }

export async function apiFetch(path: string, opts: { method?: string; body?: unknown; idempotencyKey?: string; vendorId?: string; timeoutMs?: number } = {}): Promise<Response> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-Device-Id': getDeviceId() };
  const tok = await tokenGetter().catch(() => null);
  if (tok) headers.Authorization = `Bearer ${tok}`;
  if (opts.vendorId) { const s = getCurrentStaff(opts.vendorId); if (s) headers['X-Staff-Id'] = s.staffId; }
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
  // expert review: weak 2G must not freeze the counter — give up after 8 s and let the caller go offline
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 8000);
  try {
    return await fetch(`${API_URL}${path}`, { method: opts.method || 'GET', headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body), signal: ctrl.signal });
  } finally { window.clearTimeout(timer); }
}

export function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if ((err as Error)?.name === 'AbortError') return true;
  return err instanceof TypeError || /failed to fetch|network|load failed|aborted/i.test(String((err as Error)?.message || err));
}

// ---------- append-only action log (goes through its own outbox) ----------
export type ActionType =
  | 'ORDER_CANCEL' | 'DISCOUNT' | 'BILL_REPRINT' | 'KOT_REPRINT' | 'MARK_PAID' | 'UNDO_PAID' | 'HANDOVER_UNPAID'
  | 'EXPENSE_ADD' | 'EXPENSE_DELETE' | 'PRICE_EDIT' | 'MENU_DELETE' | 'DAY_CLOSE' | 'VOICE_CMD' | 'STAFF_LOGIN' | 'MENU_IMPORT' | 'OFFLINE_ORDER' | 'WASTE' | 'STAFF_CHANGE';
export interface ActionEvent {
  id: string; type: ActionType; orderId?: string; staffId: string; staffName: string; deviceId: string;
  amount?: number; text?: string; meta?: Record<string, unknown>; occurredAt: string;
}
const LOG_OUTBOX = (v: string) => `ou_log_outbox_${v}`;
const LOG_LOCAL = (v: string) => `ou_log_local_${v}`;

export function logAction(vendorId: string, type: ActionType, data: { orderId?: string; amount?: number; text?: string; meta?: Record<string, unknown> } = {}) {
  const s = getCurrentStaff(vendorId);
  const ev: ActionEvent = {
    id: uuid(), type, staffId: s?.staffId || 'unknown', staffName: s?.name || 'Not signed in', deviceId: getDeviceId(),
    occurredAt: new Date().toISOString(), ...data,
  };
  const local = readJSON<ActionEvent[]>(LOG_LOCAL(vendorId), []);
  if (type === 'VOICE_CMD') { // debug only: kept on this phone, not in the audit trail
    local.push(ev); writeJSON(LOG_LOCAL(vendorId), local.slice(-1000)); return ev;
  }
  const q = readJSON<ActionEvent[]>(LOG_OUTBOX(vendorId), []);
  q.push(ev);
  writeJSON(LOG_OUTBOX(vendorId), q.slice(-5000)); // unsynced audit events are never trimmed early
  local.push(ev);
  writeJSON(LOG_LOCAL(vendorId), local.slice(-1000));
  void flushActionLog(vendorId);
  return ev;
}
let flushing = false;
export async function flushActionLog(vendorId: string) {
  if (flushing) return;
  const q = readJSON<ActionEvent[]>(LOG_OUTBOX(vendorId), []);
  if (!q.length) return;
  flushing = true;
  try {
    const res = await apiFetch(`/api/vendors/${vendorId}/action-log`, { method: 'POST', body: { events: q }, vendorId });
    if (res.ok) {
      const sent = new Set(q.map((e) => e.id));
      writeJSON(LOG_OUTBOX(vendorId), readJSON<ActionEvent[]>(LOG_OUTBOX(vendorId), []).filter((e) => !sent.has(e.id)));
      window.dispatchEvent(new CustomEvent('ou:log-written'));
    }
  } catch { /* offline: stays queued */ } finally { flushing = false; }
}
export function localActionLog(vendorId: string): ActionEvent[] { return readJSON<ActionEvent[]>(LOG_LOCAL(vendorId), []); }

// ---------- offline order outbox ----------
export interface OutboxOrder {
  clientOrderId: string; localToken: string; localBillNo: string; occurredAt: string; attempts: number;
  payload: Record<string, unknown>; total: number; label: string; lastError?: string;
}
const ORDER_OUTBOX = (v: string) => `ou_outbox_${v}`;
const LOCAL_SEQ = (v: string) => `ou_offline_seq_${v}_${istDayKey()}`;
const BILL_SEQ = (v: string) => `ou_offline_bill_seq_${v}_${fyOf()}`;

export function outboxOrders(vendorId: string): OutboxOrder[] { return readJSON<OutboxOrder[]>(ORDER_OUTBOX(vendorId), []); }
const FAILED_OUTBOX = (v: string) => `ou_outbox_failed_${v}`;
/** Offline bills the server refused (needs the owner to look at them). */
export function failedOrders(vendorId: string): OutboxOrder[] { return readJSON<OutboxOrder[]>(FAILED_OUTBOX(vendorId), []); }
export function nextOfflineToken(vendorId: string): string {
  const n = Number(safe(() => localStorage.getItem(LOCAL_SEQ(vendorId)), '0') || 0) + 1;
  safe(() => localStorage.setItem(LOCAL_SEQ(vendorId), String(n)), undefined);
  return `C${deviceCode()[0]}-${n}`; // device letter: two offline counters never clash
}
/** Separate consecutive invoice series for offline bills: <prefix><FY>/X<dev><seq>, max 16 chars (GST rule 46). */
export function nextOfflineBillNo(vendorId: string, prefix = ''): string {
  const n = Number(safe(() => localStorage.getItem(BILL_SEQ(vendorId)), '0') || 0) + 1;
  safe(() => localStorage.setItem(BILL_SEQ(vendorId), String(n)), undefined);
  const p = prefix.slice(0, 3).toUpperCase();
  return `${p}${fyOf()}/X${deviceCode()}${n}`.slice(0, 16);
}
export function enqueueOrder(vendorId: string, o: OutboxOrder) {
  const q = outboxOrders(vendorId);
  if (!q.some((x) => x.clientOrderId === o.clientOrderId)) q.push(o);
  writeJSON(ORDER_OUTBOX(vendorId), q);
  window.dispatchEvent(new CustomEvent('ou:outbox-changed'));
}

let syncing = false;
/** Sends queued orders oldest first with the same Idempotency-Key every time. Returns how many synced. */
export async function syncOutbox(vendorId: string): Promise<number> {
  if (syncing) return 0;
  syncing = true;
  let done = 0;
  try {
    for (const item of outboxOrders(vendorId)) {
      try {
        const res = await apiFetch(`/api/vendors/${vendorId}/counter-orders`, {
          method: 'POST', vendorId, idempotencyKey: item.clientOrderId,
          body: { ...item.payload, clientOrderId: item.clientOrderId, offline: true, occurredAt: item.occurredAt, localToken: item.localToken, localBillNo: item.localBillNo },
        });
        if (!res.ok) {
          const retryable = res.status >= 500 || res.status === 401 || res.status === 408 || res.status === 429;
          if (retryable) {
            const q = outboxOrders(vendorId).map((x) => (x.clientOrderId === item.clientOrderId ? { ...x, attempts: x.attempts + 1, lastError: `HTTP ${res.status}` } : x));
            writeJSON(ORDER_OUTBOX(vendorId), q);
            break; // server trouble: keep order, try again later
          }
          // the server refused this bill (4xx): park it for the owner, carry on with the rest
          writeJSON(FAILED_OUTBOX(vendorId), [...failedOrders(vendorId), { ...item, lastError: `HTTP ${res.status}` }]);
          writeJSON(ORDER_OUTBOX(vendorId), outboxOrders(vendorId).filter((x) => x.clientOrderId !== item.clientOrderId));
          continue;
        }
        writeJSON(ORDER_OUTBOX(vendorId), outboxOrders(vendorId).filter((x) => x.clientOrderId !== item.clientOrderId));
        done++;
      } catch {
        // still offline or reply lost: same key next time, never a new id
        const q = outboxOrders(vendorId).map((x) => (x.clientOrderId === item.clientOrderId ? { ...x, attempts: x.attempts + 1 } : x));
        writeJSON(ORDER_OUTBOX(vendorId), q);
        break;
      }
    }
  } finally {
    syncing = false;
    window.dispatchEvent(new CustomEvent('ou:outbox-changed'));
  }
  return done;
}

// ---------- menu cache so the counter can start offline ----------
export function cacheMenu(vendorId: string, data: unknown) { writeJSON(`ou_menu_cache_${vendorId}`, { at: Date.now(), data }); }
export function cachedMenu<T>(vendorId: string): T | null { return readJSON<{ at: number; data: T } | null>(`ou_menu_cache_${vendorId}`, null)?.data ?? null; }
