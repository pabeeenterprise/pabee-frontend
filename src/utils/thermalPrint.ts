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
}

export interface PrintableOrderItem {
  name: string;
  qty: number;
  price: number;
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
    return {
      ...DEFAULT_PRINTER_SETTINGS,
      ...parsed,
      driver: parsed.driver === 'rawbt' ? 'rawbt' : 'browser',
      paperWidth: parsed.paperWidth === '80mm' ? '80mm' : '58mm',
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
    .replace(/&/g, '&')
    .replace(/</g, '<')
    .replace(/>/g, '>')
    .replace(/"/g, '"')
    .replace(/'/g, "'");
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

function computeBillBreakdown(order: PrintableOrder) {
  const itemsSubtotal = order.items.reduce(
    (sum, item) => sum + Number(item.price || 0) * Number(item.qty || 0),
    0
  );
  const finalTotal = Number(order.total ?? itemsSubtotal);

  const hasExplicit =
    typeof order.discountAmount === 'number' || typeof order.packingFee === 'number';

  if (hasExplicit) {
    return {
      itemsSubtotal,
      packingFee: Math.max(0, Number(order.packingFee || 0)),
      discountAmount: Math.max(0, Number(order.discountAmount || 0)),
      otherAdjustment: 0,
      finalTotal,
    };
  }

  const delta = Math.round(finalTotal - itemsSubtotal);
  return {
    itemsSubtotal,
    packingFee: delta > 0 ? delta : 0,
    discountAmount: delta < 0 ? Math.abs(delta) : 0,
    otherAdjustment: 0,
    finalTotal,
  };
}

function formatPaymentLabel(mode?: string | null): string {
  const m = String(mode || 'CASH').trim().toUpperCase();
  if (m === 'RAZORPAY' || m === 'ONLINE') return 'UPI / ONLINE (PAID)';
  if (m === 'UPI') return 'UPI';
  if (m === 'CARD') return 'CARD';
  return 'CASH';
}

// --- 1. BROWSER / WINDOWS USB / PDF HIDDEN IFRAME ENGINE ---

const THERMAL_BRAND_SVG = `
<svg width="20" height="23" viewBox="0 0 100 116" xmlns="http://www.w3.org/2000/svg" style="vertical-align:middle;margin-right:5px;">
  <path d="M12 8H88V108L78.5 98.5L69 108L59.5 98.5L50 108L40.5 98.5L31 108L21.5 98.5L12 108Z" fill="none" stroke="#000" stroke-width="7"/>
  <line x1="34" y1="30" x2="66" y2="30" stroke="#000" stroke-width="9" stroke-linecap="round"/>
  <path d="M31 46V63C31 73.5 39.5 82 50 82C60.5 82 69 73.5 69 63V46" fill="none" stroke="#000" stroke-width="10" stroke-linecap="round"/>
</svg>
`;

function buildThermalHtml(
  order: PrintableOrder,
  type: SlipType,
  settings: PrinterSettings
): string {
  const is58 = settings.paperWidth === '58mm';
  const pageWidth = is58 ? '58mm' : '80mm';
  const contentWidth = is58 ? '50mm' : '72mm';
  const baseFont = is58 ? '11px' : '12.5px';

  const storeTitle = escapeHtml(
    settings.storeName.trim() || order.storeNameFallback?.trim() || 'OrderUstaad'
  );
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
  } else {
    const { itemsSubtotal, packingFee, discountAmount, finalTotal } =
      computeBillBreakdown(order);
    const hasAdjustments = packingFee > 0 || discountAmount > 0;

    const rows = order.items
      .map((item) => {
        const lineAmt = Math.round(Number(item.price || 0) * Number(item.qty || 0));
        return `
        <tr>
          <td class="col-item">${escapeHtml(item.name)}</td>
          <td class="col-qty">${Number(item.qty)}</td>
          <td class="col-amt">₹${lineAmt}</td>
        </tr>`;
      })
      .join('');

    bodyHtml = `
      <div class="center store-title">${storeTitle}</div>
      ${settings.storeAddress.trim() ? `<div class="center small">${escapeHtml(settings.storeAddress.trim())}</div>` : ''}
      ${settings.storePhone.trim() ? `<div class="center small">Ph: ${escapeHtml(settings.storePhone.trim())}</div>` : ''}
      ${settings.gstin.trim() ? `<div class="center small">GSTIN: ${escapeHtml(settings.gstin.trim().toUpperCase())}</div>` : ''}
      ${settings.fssai.trim() ? `<div class="center small">FSSAI: ${escapeHtml(settings.fssai.trim())}</div>` : ''}
      <div class="dash"></div>
      <div class="row-between bold">
        <span>Token #${tokenStr}</span>
        <span>${tableStr}</span>
      </div>
      <div class="row-between small">
        <span>${escapeHtml(customerName)}</span>
        <span>${timeStr}</span>
      </div>
      <div class="dash"></div>
      <table class="bill-table">
        <thead>
          <tr>
            <th class="col-item">Item</th>
            <th class="col-qty">Qty</th>
            <th class="col-amt">Amt</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      <div class="dash"></div>
      ${
        hasAdjustments
          ? `<div class="row-between"><span>Subtotal</span><span>₹${Math.round(itemsSubtotal)}</span></div>`
          : ''
      }
      ${
        packingFee > 0
          ? `<div class="row-between"><span>Packing / Charges</span><span>+₹${Math.round(packingFee)}</span></div>`
          : ''
      }
      ${
        discountAmount > 0
          ? `<div class="row-between"><span>Discount</span><span>-₹${Math.round(discountAmount)}</span></div>`
          : ''
      }
      <div class="row-between total-row">
        <span>TOTAL</span>
        <span>₹${Math.round(finalTotal)}</span>
      </div>
      <div class="center bold pay-pill">Payment: ${escapeHtml(formatPaymentLabel(order.paymentMode))}</div>
      <div class="dash"></div>
      ${settings.footerText.trim() ? `<div class="center small">${escapeHtml(settings.footerText.trim())}</div>` : ''}
      ${
        settings.showBrandFooter
          ? `<div class="center brand-foot">${THERMAL_BRAND_SVG}<span>Powered by OrderUstaad</span></div>`
          : ''
      }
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
    const { itemsSubtotal, packingFee, discountAmount, finalTotal } =
      computeBillBreakdown(order);
    const hasAdjustments = packingFee > 0 || discountAmount > 0;

    b.align('center')
      .bold(true)
      .size('tall')
      .wrapped(storeTitle, cols)
      .size('normal')
      .bold(false);

    if (settings.storeAddress.trim()) b.wrapped(settings.storeAddress, cols);
    if (settings.storePhone.trim()) b.line(`Ph: ${settings.storePhone}`);
    if (settings.gstin.trim()) b.line(`GSTIN: ${settings.gstin.toUpperCase()}`);
    if (settings.fssai.trim()) b.line(`FSSAI: ${settings.fssai}`);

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
    if (hasAdjustments) {
      b.pair('Subtotal', `Rs.${Math.round(itemsSubtotal)}`, cols);
    }
    if (packingFee > 0) {
      b.pair('Packing/Charges', `+Rs.${Math.round(packingFee)}`, cols);
    }
    if (discountAmount > 0) {
      b.pair('Discount', `-Rs.${Math.round(discountAmount)}`, cols);
    }

    b.bold(true)
      .size('tall')
      .pair('TOTAL', `Rs.${Math.round(finalTotal)}`, cols)
      .size('normal')
      .align('center')
      .line(`Payment: ${formatPaymentLabel(order.paymentMode)}`)
      .bold(false)
      .divider(cols);

    if (settings.footerText.trim()) b.wrapped(settings.footerText, cols);
    if (settings.showBrandFooter) b.line('Powered by OrderUstaad');
    b.feedAndCut(4);
  }

  return b.toBase64();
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
    items: [
      { name: 'Cold Coffee', qty: 2, price: 80 },
      { name: 'Peri Peri Fries', qty: 1, price: 80 },
    ],
  };
}