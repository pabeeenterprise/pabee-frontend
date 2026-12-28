import {
  amountInIndianWords,
  buildBillHtmlDocument,
  computeBillFigures,
  effectiveTaxMode,
  type BillTaxMode,
  type BillTheme,
} from './billRenderer';
import { isValidGstin, isValidFssai } from './validation';

export type { BillTaxMode, BillTheme };

export type PrintDriverMode = 'browser' | 'rawbt';
export type PaperWidth = '58mm' | '80mm';
export type SlipType = 'kot' | 'bill';

export interface PrinterSettings {
  driver: PrintDriverMode;
  paperWidth: PaperWidth;
  storeName: string;
  storeAddress: string;
  storePhone: string;
  gstin: string;
  fssai: string;
  footerText: string;
  showBrandFooter: boolean;
  autoPrintKot: boolean;
  autoPrintBill: boolean;
  billTheme: BillTheme;
  tagline: string;
  taxMode: BillTaxMode;
  billPrefix: string;
  cashierName: string;
  sacStateLine: string;
  showSawtooth: boolean;
  showTokenBox: boolean;
  showVegMarks: boolean;
  showAmountInWords: boolean;
  // finalX (Ylist #3): composition-scheme stalls issue a Bill of Supply and cannot charge GST
  gstScheme?: 'regular' | 'composition';
}

export interface PrintableOrderItem {
  name: string;
  qty: number;
  price: number;
  veg?: boolean;
  note?: string;
}

export interface PrintableOrder {
  id?: string;
  token: number | string;
  tableId?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  paymentMode?: string | null;
  total: number;
  createdAt?: string | Date;
  items: PrintableOrderItem[];
  storeNameFallback?: string;
  discountAmount?: number;
  packingFee?: number;
  billNo?: string;
  paymentStatus?: string | null;
  cashierName?: string;
  paymentRef?: string;
}

export interface PrintResult {
  ok: boolean;
  usedDriver: PrintDriverMode;
  warning?: string;
}

const STORAGE_KEY = 'orderustaad_printer_settings_v1';

export const DEFAULT_PRINTER_SETTINGS: PrinterSettings = {
  driver: 'browser',
  paperWidth: '58mm',
  storeName: '',
  storeAddress: '',
  storePhone: '',
  gstin: '',
  fssai: '',
  footerText: 'Thank you! Visit again.',
  showBrandFooter: true,
  autoPrintKot: false,
  autoPrintBill: false,
  billTheme: 'poster',
  tagline: '',
  taxMode: 'none',
  billPrefix: '',
  cashierName: '',
  sacStateLine: '',
  showSawtooth: true,
  showTokenBox: true,
  showVegMarks: true,
  showAmountInWords: true,
};

export function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent);
}

export function getPrinterSettings(): PrinterSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PRINTER_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<PrinterSettings>;
    const billTheme: BillTheme =
      parsed.billTheme === 'boxed' || parsed.billTheme === 'compact' || parsed.billTheme === 'poster'
        ? parsed.billTheme
        : DEFAULT_PRINTER_SETTINGS.billTheme;
    // finalX (OU-03): "exclusive" printed a total higher than the customer paid, because checkout never
    // adds GST on top. Until prices are charged ex-GST at checkout, old "exclusive" settings print as inclusive.
    const taxMode: BillTaxMode =
      parsed.taxMode === 'gst_5_excl' || parsed.taxMode === 'gst_5_incl'
        ? 'gst_5_incl'
        : DEFAULT_PRINTER_SETTINGS.taxMode;
    return {
      ...DEFAULT_PRINTER_SETTINGS,
      ...parsed,
      driver: parsed.driver === 'rawbt' ? 'rawbt' : 'browser',
      paperWidth: parsed.paperWidth === '80mm' ? '80mm' : '58mm',
      billTheme,
      tagline: typeof parsed.tagline === 'string' ? parsed.tagline : '',
      taxMode,
      billPrefix: typeof parsed.billPrefix === 'string' ? parsed.billPrefix : '',
      cashierName: typeof parsed.cashierName === 'string' ? parsed.cashierName : '',
      sacStateLine: typeof parsed.sacStateLine === 'string' ? parsed.sacStateLine : '',
      showSawtooth:
        typeof parsed.showSawtooth === 'boolean'
          ? parsed.showSawtooth
          : DEFAULT_PRINTER_SETTINGS.showSawtooth,
      showTokenBox:
        typeof parsed.showTokenBox === 'boolean'
          ? parsed.showTokenBox
          : DEFAULT_PRINTER_SETTINGS.showTokenBox,
      showVegMarks:
        typeof parsed.showVegMarks === 'boolean'
          ? parsed.showVegMarks
          : DEFAULT_PRINTER_SETTINGS.showVegMarks,
      showAmountInWords:
        typeof parsed.showAmountInWords === 'boolean'
          ? parsed.showAmountInWords
          : DEFAULT_PRINTER_SETTINGS.showAmountInWords,
    };
  } catch {
    return { ...DEFAULT_PRINTER_SETTINGS };
  }
}

export function savePrinterSettings(next: PrinterSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

// finalX (OU-48): bill and GST settings belong to the STALL, not to one phone. They are saved on the
// server and pulled on every device; localStorage stays as the offline copy.
// SERVER CHANGE NEEDED: GET/PUT /api/vendors/:id/printer-settings (JSON blob per vendor).
const SERVER_FIELDS: (keyof PrinterSettings)[] = [
  'paperWidth', 'storeName', 'storeAddress', 'storePhone', 'gstin', 'fssai', 'footerText',
  'showBrandFooter', 'billTheme', 'tagline', 'taxMode', 'billPrefix', 'sacStateLine',
  'showSawtooth', 'showTokenBox', 'showVegMarks', 'showAmountInWords', 'gstScheme',
];

export async function pushPrinterSettings(apiUrl: string, vendorId: string, token: string | null, s: PrinterSettings): Promise<boolean> {
  try {
    const body: Record<string, unknown> = {};
    SERVER_FIELDS.forEach((k) => { body[k] = s[k]; });
    const res = await fetch(`${apiUrl}/api/vendors/${vendorId}/printer-settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function pullPrinterSettings(apiUrl: string, vendorId: string, token: string | null): Promise<PrinterSettings | null> {
  try {
    const res = await fetch(`${apiUrl}/api/vendors/${vendorId}/printer-settings`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = await res.json();
    const remote = (data && (data.settings || data)) as Partial<PrinterSettings>;
    if (!remote || typeof remote !== 'object') return null;
    const local = getPrinterSettings();
    const merged: PrinterSettings = { ...local };
    SERVER_FIELDS.forEach((k) => { if (remote[k] !== undefined) (merged as unknown as Record<string, unknown>)[k] = remote[k]; });
    savePrinterSettings(merged);
    return getPrinterSettings(); // re-normalise (e.g. legacy exclusive → inclusive)
  } catch {
    return null;
  }
}

// Extracts cook notes formatted by Checkout.tsx: "Tejas [Note: less spicy]"
export function parseCustomerAndNote(rawName?: string | null): {
  customerName: string;
  cookNote: string;
} {
  const safe = String(rawName || '').trim();
  if (!safe) return { customerName: 'Walk-in', cookNote: '' };
  const match = safe.match(/^(.*?)\s*\[Note:\s*(.+?)\]\s*$/i);
  if (!match) return { customerName: safe, cookNote: '' };
  return {
    customerName: match[1].trim() || 'Walk-in',
    cookNote: match[2].trim(),
  };
}

function formatIstDateTime(input?: string | Date): string {
  const dt = input ? new Date(input) : new Date();
  if (Number.isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(dt);
}

function escapeHtml(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toAscii(val: string): string {
  return val
    .replace(/₹/g, 'Rs.')
    .replace(/[–—]/g, '-')
    .replace(/[·•]/g, '*')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatPaymentLabel(mode?: string | null): string {
  const m = String(mode || 'CASH').trim().toUpperCase();
  if (m === 'RAZORPAY' || m === 'ONLINE') return 'UPI / ONLINE (PAID)';
  if (m === 'UPI') return 'UPI';
  if (m === 'CARD') return 'CARD';
  return 'CASH';
}

// --- 1. BROWSER / WINDOWS USB / PDF HIDDEN IFRAME ENGINE ---

function buildThermalHtml(
  order: PrintableOrder,
  type: SlipType,
  settings: PrinterSettings
): string {
  if (type === 'bill') return buildBillHtmlDocument(order, settings);

  const is58 = settings.paperWidth === '58mm';
  const pageWidth = is58 ? '58mm' : '80mm';
  const contentWidth = is58 ? '50mm' : '72mm';
  const baseFont = is58 ? '11px' : '12.5px';

  const { customerName, cookNote } = parseCustomerAndNote(order.customerName);
  const tokenStr = escapeHtml(String(order.token));
  const tableStr = escapeHtml(String(order.tableId || 'Counter'));
  const timeStr = escapeHtml(formatIstDateTime(order.createdAt));

  let bodyHtml = '';

  if (type === 'kot') {
    const rows = order.items
      .map(
        (item) => `
        <tr>
          <td class="kot-qty">${Number(item.qty)}x</td>
          <td class="kot-item">${escapeHtml(item.name)}</td>
        </tr>`
      )
      .join('');

    bodyHtml = `
      <div class="center bold kot-title">*** KITCHEN TICKET ***</div>
      <div class="center token-big">#${tokenStr}</div>
      <div class="center bold meta-line">${tableStr}</div>
      <div class="center small">${timeStr}</div>
      ${
        customerName && customerName !== 'Walk-in' && customerName !== 'Counter Walk-up'
          ? `<div class="center small">Guest: ${escapeHtml(customerName)}</div>`
          : ''
      }
      <div class="dash"></div>
      <table class="kot-table">
        <tbody>${rows}</tbody>
      </table>
      ${
        cookNote
          ? `<div class="note-box"><div class="note-head">COOK NOTE</div><div class="note-body">${escapeHtml(cookNote)}</div></div>`
          : ''
      }
      <div class="dash"></div>
      <div class="center small">Total items: ${order.items.reduce((s, i) => s + Number(i.qty || 0), 0)}</div>
    `;
  }

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${type.toUpperCase()} #${tokenStr}</title>
  <style>
    @page { size: ${pageWidth} auto; margin: 0; }
    * { box-sizing: border-box; color: #000 !important; }
    html, body {
      margin: 0;
      padding: 0;
      width: ${pageWidth};
      background: #fff;
      font-family: 'Courier New', Courier, monospace;
      font-size: ${baseFont};
      line-height: 1.35;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .slip { width: ${contentWidth}; margin: 0 auto; padding: 3mm 0 8mm; }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .small { font-size: 0.9em; }
    .store-title { font-size: 1.35em; font-weight: 800; letter-spacing: 0.2px; margin-bottom: 2px; }
    .kot-title { font-size: 1.05em; letter-spacing: 0.5px; }
    .token-big { font-size: 2.4em; font-weight: 900; line-height: 1.05; margin: 4px 0; }
    .meta-line { font-size: 1.05em; margin-bottom: 2px; }
    .dash { border-top: 1px dashed #000; margin: 6px 0; }
    .row-between { display: flex; justify-content: space-between; gap: 6px; }
    table { width: 100%; border-collapse: collapse; }
    .bill-table th { text-align: left; border-bottom: 1px dashed #000; padding-bottom: 3px; font-size: 0.92em; }
    .bill-table td { padding: 3px 0; vertical-align: top; }
    .col-item { width: 62%; word-break: break-word; }
    .col-qty { width: 14%; text-align: center; }
    .col-amt { width: 24%; text-align: right; white-space: nowrap; }
    .kot-table td { padding: 4px 0; vertical-align: top; font-size: 1.25em; font-weight: 800; }
    .kot-qty { width: 24%; white-space: nowrap; }
    .kot-item { width: 76%; word-break: break-word; }
    .note-box { border: 2px solid #000; margin-top: 8px; }
    .note-head { background: #000; color: #fff !important; text-align: center; font-weight: 800; padding: 2px 4px; font-size: 0.95em; }
    .note-body { padding: 4px 6px; font-weight: 800; font-size: 1.15em; word-break: break-word; }
    .total-row { font-size: 1.35em; font-weight: 900; margin-top: 4px; padding-top: 4px; border-top: 1px solid #000; }
    .pay-pill { margin-top: 5px; font-size: 0.95em; }
    .brand-foot { margin-top: 7px; font-size: 0.82em; font-weight: 700; display: flex; align-items: center; justify-content: center; }
  </style>
</head>
<body>
  <div class="slip">${bodyHtml}</div>
</body>
</html>`;
}

function printHtmlViaIframe(html: string): boolean {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    return false;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 1000);
  };

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      cleanup();
    }
  }, 150);

  return true;
}

// --- 2. ANDROID RAWBT ESC/POS 58MM / 80MM BLUETOOTH ENGINE ---

class EscPosBuilder {
  private bytes: number[] = [];

  raw(...vals: number[]) {
    this.bytes.push(...vals);
    return this;
  }

  init() {
    return this.raw(0x1b, 0x40);
  }

  align(mode: 'left' | 'center' | 'right') {
    const code = mode === 'center' ? 1 : mode === 'right' ? 2 : 0;
    return this.raw(0x1b, 0x61, code);
  }

  bold(on: boolean) {
    return this.raw(0x1b, 0x45, on ? 1 : 0);
  }

  invert(on: boolean) {
    return this.raw(0x1d, 0x42, on ? 1 : 0);
  }

  size(mode: 'normal' | 'tall' | 'big') {
    const code = mode === 'big' ? 0x11 : mode === 'tall' ? 0x01 : 0x00;
    return this.raw(0x1d, 0x21, code);
  }

  line(text = '') {
    const clean = toAscii(text);
    for (let i = 0; i < clean.length; i += 1) {
      this.bytes.push(clean.charCodeAt(i));
    }
    this.bytes.push(0x0a);
    return this;
  }

  wrapped(text: string, width: number) {
    const words = toAscii(text).split(' ').filter(Boolean);
    let current = '';
    for (const word of words) {
      if (!current) {
        current = word;
      } else if (current.length + 1 + word.length <= width) {
        current += ` ${word}`;
      } else {
        this.line(current);
        current = word;
      }
    }
    if (current) this.line(current);
    return this;
  }

  pair(left: string, right: string, width: number) {
    const l = toAscii(left);
    const r = toAscii(right);
    const maxLeft = Math.max(1, width - r.length - 1);
    const trimmedLeft = l.length > maxLeft ? l.slice(0, maxLeft) : l;
    const spaces = Math.max(1, width - trimmedLeft.length - r.length);
    return this.line(`${trimmedLeft}${' '.repeat(spaces)}${r}`);
  }

  divider(width: number, char = '-') {
    return this.line(char.repeat(width));
  }

  feedAndCut(lines = 4) {
    for (let i = 0; i < lines; i += 1) this.bytes.push(0x0a);
    // Partial cut (safely ignored by 58mm tear-bar printers without cutters)
    return this.raw(0x1d, 0x56, 0x42, 0x03);
  }

  toBase64(): string {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < this.bytes.length; i += chunk) {
      binary += String.fromCharCode(...this.bytes.slice(i, i + chunk));
    }
    return btoa(binary);
  }
}

function buildEscPosBase64(
  order: PrintableOrder,
  type: SlipType,
  settings: PrinterSettings
): string {
  const cols = settings.paperWidth === '80mm' ? 48 : 32;
  const b = new EscPosBuilder().init();

  const storeTitle =
    settings.storeName.trim() || order.storeNameFallback?.trim() || 'OrderUstaad';
  const { customerName, cookNote } = parseCustomerAndNote(order.customerName);
  const tokenStr = String(order.token);
  const tableStr = String(order.tableId || 'Counter');
  const timeStr = formatIstDateTime(order.createdAt);

  if (type === 'kot') {
    b.align('center')
      .bold(true)
      .line('*** KITCHEN TICKET ***')
      .size('big')
      .line(`#${tokenStr}`)
      .size('normal')
      .line(tableStr)
      .bold(false)
      .line(timeStr);

    if (customerName && customerName !== 'Walk-in' && customerName !== 'Counter Walk-up') {
      b.line(`Guest: ${customerName}`);
    }

    b.align('left').divider(cols).bold(true).size('tall');
    for (const item of order.items) {
      b.wrapped(`${Number(item.qty)}x ${item.name}`, cols);
    }
    b.size('normal').bold(false);

    if (cookNote) {
      b.line('')
        .align('center')
        .invert(true)
        .bold(true)
        .line('  COOK NOTE  ')
        .invert(false)
        .align('left')
        .size('tall')
        .wrapped(cookNote, cols)
        .size('normal')
        .bold(false);
    }

    const totalQty = order.items.reduce((s, i) => s + Number(i.qty || 0), 0);
    b.divider(cols)
      .align('center')
      .line(`Total items: ${totalQty}`)
      .feedAndCut(4);
  } else {
    const figures = computeBillFigures(order, effectiveTaxMode(settings));
    const showAdjustments =
      figures.packingFee > 0 || figures.discountAmount > 0 || figures.taxEnabled;

    b.align('center')
      .bold(true)
      .size('tall')
      .wrapped(storeTitle, cols)
      .size('normal')
      .bold(false);

    if (settings.billTheme !== 'compact' && settings.tagline.trim()) {
      b.invert(true).bold(true).line(settings.tagline.trim()).invert(false).bold(false);
    }

    if (settings.storeAddress.trim()) b.wrapped(settings.storeAddress, cols);
    if (settings.storePhone.trim()) b.line(`Ph: ${settings.storePhone}`);
    if (isValidGstin(settings.gstin)) b.line(`GSTIN: ${settings.gstin.toUpperCase()}`);
    if (isValidFssai(settings.fssai)) b.line(`FSSAI: ${settings.fssai}`);

    b.align('left')
      .divider(cols)
      .bold(true)
      .pair(`Token #${tokenStr}`, tableStr, cols)
      .bold(false)
      .pair(customerName, timeStr, cols)
      .divider(cols)
      .bold(true)
      .pair('Item (Qty)', 'Amt', cols)
      .bold(false)
      .divider(cols);

    for (const item of order.items) {
      const lineAmt = Math.round(Number(item.price || 0) * Number(item.qty || 0));
      const amtStr = `Rs.${lineAmt}`;
      const label = `${Number(item.qty)}x ${toAscii(item.name)}`;
      const maxLabel = cols - amtStr.length - 1;
      if (label.length <= maxLabel) {
        b.pair(label, amtStr, cols);
      } else {
        b.wrapped(label, cols);
        b.pair('', amtStr, cols);
      }
    }

    b.divider(cols);
    if (showAdjustments) {
      b.pair('Subtotal', `Rs.${Math.round(figures.itemsSubtotal)}`, cols);
    }
    if (figures.packingFee > 0) {
      b.pair('Packing/Charges', `+Rs.${Math.round(figures.packingFee)}`, cols);
    }
    if (figures.discountAmount > 0) {
      b.pair('Discount', `-Rs.${Math.round(figures.discountAmount)}`, cols);
    }
    if (figures.taxEnabled) {
      const roundOff = Math.round(figures.roundOff * 100) / 100;
      const roundSign = roundOff < 0 ? '-' : roundOff > 0 ? '+' : '';
      b.pair('Taxable value', `Rs.${figures.taxableValue.toFixed(2)}`, cols);
      b.pair('CGST 2.5%', `Rs.${figures.cgst.toFixed(2)}`, cols);
      b.pair('SGST 2.5%', `Rs.${figures.sgst.toFixed(2)}`, cols);
      b.pair('Round off', `${roundSign}Rs.${Math.abs(roundOff).toFixed(2)}`, cols);
    }

    const totalAmt = Math.round(figures.grandTotal);
    b.bold(true)
      .size('tall')
      .pair('TOTAL', `Rs.${totalAmt}`, cols)
      .size('normal')
      .align('center')
      .line(`Payment: ${formatPaymentLabel(order.paymentMode)}${order.paymentStatus ? (String(order.paymentStatus).toUpperCase() === 'PAID' ? ' - PAID' : ' - UNPAID') : ''}`)
      .bold(false);

    if (order.paymentRef?.trim()) b.line(`Ref: ${order.paymentRef.trim()}`);
    if (settings.showAmountInWords && settings.billTheme !== 'compact') {
      b.wrapped(amountInIndianWords(totalAmt), cols);
    }
    if (settings.sacStateLine.trim()) b.wrapped(settings.sacStateLine, cols);

    b.divider(cols);

    if (settings.footerText.trim()) b.wrapped(settings.footerText, cols);
    if (settings.showBrandFooter) b.line('Powered by OrderUstaad');
    b.feedAndCut(4);
  }

  return b.toBase64();
}

export function buildSlipPreviewHtml(
  order: PrintableOrder,
  type: SlipType,
  settings: PrinterSettings
): string {
  return buildThermalHtml(order, type, settings);
}

export function printOrderSlip(
  order: PrintableOrder,
  type: SlipType,
  overrideSettings?: PrinterSettings
): PrintResult {
  const settings = overrideSettings || getPrinterSettings();

  if (settings.driver === 'rawbt') {
    if (!isAndroidDevice()) {
      const html = buildThermalHtml(order, type, settings);
      const ok = printHtmlViaIframe(html);
      return {
        ok,
        usedDriver: 'browser',
        warning:
          'RawBT only runs on Android — opened standard browser print preview instead.',
      };
    }

    const base64 = buildEscPosBase64(order, type, settings);
    window.location.href = `rawbt:base64,${base64}`;
    return { ok: true, usedDriver: 'rawbt' };
  }

  const html = buildThermalHtml(order, type, settings);
  const ok = printHtmlViaIframe(html);
  return { ok, usedDriver: 'browser' };
}

export function getSampleTestOrder(storeNameFallback?: string): PrintableOrder {
  return {
    token: 14,
    tableId: 'Table 4',
    customerName: 'Priya [Note: Less spicy, extra cheese]',
    paymentMode: 'RAZORPAY',
    total: 230,
    discountAmount: 20,
    packingFee: 10,
    createdAt: new Date(),
    storeNameFallback,
    paymentRef: 'UPI884211',
    items: [
      { name: 'Cold Coffee', qty: 2, price: 80, veg: true, note: 'Oat milk, less ice' },
      { name: 'Peri Peri Fries', qty: 1, price: 80, veg: false },
    ],
  };
}