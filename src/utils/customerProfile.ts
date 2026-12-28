// finalX — Remember customers step by step (Ylist #9, progressive profiling).
// No login before ordering. A device ID keeps history from the first visit.
// One optional ask per order, shown only after the food is ready, and we stop after 2 "Not now"s.
// Order of asks (owner's choice): 1st order → Continue with Google · 2nd → WhatsApp number
// · 3rd → name + veg only · 4th+ → separate tick for offers on WhatsApp.
// Expert safety rules: history only joins on a VERIFIED identity (Google token / WhatsApp OTP),
// each purpose has its own unticked consent, delete-my-data always available, customers are per stall.

import { API_URL, getDeviceId, readJSON, writeJSON } from './ylistCore';

export type AskKind = 'google' | 'whatsapp' | 'name_veg' | 'offers';
export interface CustomerState {
  customerId: string; orderCount: number; declines: number; askedOrders: string[];
  profile: { name?: string; vegOnly?: boolean; google?: { email: string } | null; phone?: string | null; phoneVerified?: boolean };
  consents: Record<string, { granted: boolean }>;
}
const KEY = (v: string) => `ou_cust_${v}`;

export function inAppBrowser(ua: string = typeof navigator !== 'undefined' ? navigator.userAgent : ''): boolean {
  // Google blocks sign-in inside these (disallowed_useragent)
  return /FBAN|FBAV|FB_IAB|Instagram|Line\/|WhatsApp|Snapchat|; wv\)|\bwv\b.*Chrome/i.test(ua);
}

export function getCustomerState(vendorId: string): CustomerState | null { return readJSON<CustomerState | null>(KEY(vendorId), null); }

async function post(path: string, body: unknown, method = 'POST') {
  const res = await fetch(`${API_URL}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`);
  return j;
}

export async function identify(vendorId: string): Promise<CustomerState> {
  const j = await post('/api/customers/identify', { vendorId, deviceId: getDeviceId() });
  const prev = getCustomerState(vendorId);
  const s: CustomerState = {
    customerId: j.customerId, orderCount: j.orderCount || 0, declines: prev && prev.customerId === j.customerId ? prev.declines : 0,
    askedOrders: prev && prev.customerId === j.customerId ? prev.askedOrders : [], profile: j.profile || {}, consents: j.consents || {},
  };
  writeJSON(KEY(vendorId), s);
  return s;
}

/** What to ask on the tracker for this order, or null. */
export function nextAsk(s: CustomerState, orderId: string, ua?: string): AskKind | null {
  if (s.declines >= 2) return null;
  if (s.askedOrders.includes(orderId)) return null; // one ask per order (shown again only on the same order's page)
  const visit = Math.max(1, s.orderCount);
  const google = !!s.profile.google, phone = !!s.profile.phone, named = !!s.profile.name, offersDecided = s.consents.offers !== undefined;
  if (!google && !phone && visit === 1) return inAppBrowser(ua) ? 'whatsapp' : 'google';
  if (!phone && visit >= 2) return 'whatsapp';
  if (!named && visit >= 3) return 'name_veg';
  if (!offersDecided && visit >= 4 && (phone || google)) return 'offers';
  return null;
}

export function markAsked(vendorId: string, orderId: string, declined: boolean) {
  const s = getCustomerState(vendorId);
  if (!s) return;
  if (!s.askedOrders.includes(orderId)) s.askedOrders = [...s.askedOrders, orderId].slice(-50);
  if (declined) s.declines += 1;
  writeJSON(KEY(vendorId), s);
}

export async function linkGoogle(vendorId: string, idToken: string, email: string, name: string) {
  const s = getCustomerState(vendorId) || await identify(vendorId);
  await post(`/api/customers/${s.customerId}/link`, { method: 'google', idToken, email, name });
  return identify(vendorId);
}
export async function sendWhatsappOtp(vendorId: string, phone: string) {
  const s = getCustomerState(vendorId) || await identify(vendorId);
  return post(`/api/customers/${s.customerId}/link`, { method: 'whatsapp', phone });
}
export async function verifyWhatsappOtp(vendorId: string, phone: string, otp: string) {
  const s = getCustomerState(vendorId)!;
  await post(`/api/customers/${s.customerId}/link`, { method: 'whatsapp', phone, otp });
  return identify(vendorId);
}
export async function saveProfile(vendorId: string, patch: { name?: string; vegOnly?: boolean }) {
  const s = getCustomerState(vendorId)!;
  await post(`/api/customers/${s.customerId}/profile`, patch, 'PUT');
  if (patch.name) { try { localStorage.setItem('ou_customer_name', patch.name); } catch { /* ignore */ } }
  if (typeof patch.vegOnly === 'boolean') { try { localStorage.setItem('ou_veg_only', patch.vegOnly ? '1' : '0'); } catch { /* ignore */ } }
  return identify(vendorId);
}
export async function setConsent(vendorId: string, purpose: 'order_updates' | 'offers' | 'personalisation', granted: boolean) {
  const s = getCustomerState(vendorId)!;
  await post(`/api/customers/${s.customerId}/consents`, { purpose, granted, noticeVersion: 'v1' }, 'PUT');
  return identify(vendorId);
}
export async function deleteMyData(vendorId: string) {
  const s = getCustomerState(vendorId);
  if (s) await post(`/api/customers/${s.customerId}`, undefined, 'DELETE');
  try {
    ['ou_customer_name', 'ou_device_id', 'ou_veg_only', 'pabee_order_history', 'ou_active_orders_v1', 'ou_checkout_name_draft', KEY(vendorId)]
      .forEach((k) => { localStorage.removeItem(k); sessionStorage.removeItem(k); });
  } catch { /* ignore */ }
}
