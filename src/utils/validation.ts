// finalX: one place for every input rule, so the same check runs on every screen.
// The server must enforce the same rules; these only stop mistakes early.

/** UPI VPA: handle@psp, e.g. ustaadvadapav@okaxis (NPCI: 2–256 chars, one @). */
export function isValidUpiId(v: string): boolean {
  return /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z][a-zA-Z0-9.\-]{1,64}$/.test(v.trim());
}

/** Razorpay key id: rzp_test_… or rzp_live_… followed by 14+ alphanumerics. */
export function isValidRazorpayKeyId(v: string): boolean {
  return /^rzp_(test|live)_[A-Za-z0-9]{14,}$/.test(v.trim());
}

/**
 * GSTIN: 15 chars = 2-digit state code (01–38, 97) + PAN (5 letters, 4 digits, 1 letter)
 * + entity number + 'Z' + checksum. Checksum verified with the official mod-36 algorithm.
 */
export function isValidGstin(v: string): boolean {
  const g = v.trim().toUpperCase();
  if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g)) return false;
  const state = Number(g.slice(0, 2));
  if (!((state >= 1 && state <= 38) || state === 97)) return false;
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const val = chars.indexOf(g[i]);
    const prod = val * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(prod / 36) + (prod % 36);
  }
  const check = chars[(36 - (sum % 36)) % 36];
  return check === g[14];
}

/** FSSAI licence / registration number: exactly 14 digits. */
export function isValidFssai(v: string): boolean {
  return /^[0-9]{14}$/.test(v.trim());
}

/** #RGB or #RRGGBB */
export function isValidHexColor(v: string): boolean {
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v.trim());
}

/** Indian mobile after cleaning: 10 digits starting 6–9, not all the same digit. */
export function normalizeIndianMobile(raw: string): string | null {
  let d = raw.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (!/^[6-9][0-9]{9}$/.test(d)) return null;
  if (/^(\d)\1{9}$/.test(d)) return null;
  if (d === '9876543210') return null; // the classic placeholder number
  return d;
}

export const LIMITS = {
  customerNameMax: 40,
  qtyPerItemMax: 20,
  cashMoveMax: 50000, // ₹ — above this the app asks for confirmation
  tableNameMax: 24,
} as const;

/** Whole rupees only, > 0. */
export function parseWholeRupees(v: string | number): number | null {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0 || !Number.isInteger(n)) return null;
  return n;
}
