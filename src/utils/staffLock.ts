// finalX (OU-04): owner PIN for money and settings.
// The PIN itself lives on the server (/pin, /pin/verify). This file only remembers, on this device,
// whether the lock is switched on and when the owner last unlocked (10-minute window).
const LOCK_KEY = (v: string) => `ou_staff_lock_${v}`;
const UNLOCK_KEY = (v: string) => `ou_pin_unlocked_${v}`;
export const UNLOCK_WINDOW_MS = 10 * 60 * 1000;

const safe = <T,>(fn: () => T, fallback: T): T => { try { return fn(); } catch { return fallback; } };

export function isStaffLockOn(vendorId: string): boolean {
  return safe(() => localStorage.getItem(LOCK_KEY(vendorId)) === '1', false);
}
export function setStaffLock(vendorId: string, on: boolean): void {
  safe(() => (on ? localStorage.setItem(LOCK_KEY(vendorId), '1') : localStorage.removeItem(LOCK_KEY(vendorId))), undefined);
  if (!on) safe(() => sessionStorage.removeItem(UNLOCK_KEY(vendorId)), undefined);
}
export function isPinUnlocked(vendorId: string): boolean {
  const t = safe(() => Number(sessionStorage.getItem(UNLOCK_KEY(vendorId)) || 0), 0);
  return t > 0 && Date.now() - t < UNLOCK_WINDOW_MS;
}
export function markPinUnlocked(vendorId: string): void {
  safe(() => sessionStorage.setItem(UNLOCK_KEY(vendorId), String(Date.now())), undefined);
}
export function lockNow(vendorId: string): void {
  safe(() => sessionStorage.removeItem(UNLOCK_KEY(vendorId)), undefined);
}
