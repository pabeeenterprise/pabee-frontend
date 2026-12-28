import type { PrintableOrder, PrinterSettings } from './thermalPrint';
import { isValidGstin, isValidFssai } from './validation';

export type BillTheme = 'poster' | 'boxed' | 'compact';
export type BillTaxMode = 'none' | 'gst_5_excl' | 'gst_5_incl';

const ONES = [
  'Zero',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

function underHundred(n: number): string {
  if (n < 20) return ONES[n];
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  return ones ? `${TENS[tens]} ${ONES[ones]}` : TENS[tens];
}

function underThousand(n: number): string {
  if (n < 100) return underHundred(n);
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  return rest
    ? `${ONES[hundreds]} Hundred ${underHundred(rest)}`
    : `${ONES[hundreds]} Hundred`;
}

/** Whole rupees in the Indian numbering system (thousand / lakh / crore). */
export function integerToIndianWords(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return 'Zero';
  let remaining = Math.floor(value);
  const crore = Math.floor(remaining / 10000000);
  remaining %= 10000000;
  const lakh = Math.floor(remaining / 100000);
  remaining %= 100000;
  const thousand = Math.floor(remaining / 1000);
  remaining %= 1000;

  const parts: string[] = [];
  if (crore) {
    const croreWords = crore < 1000 ? underThousand(crore) : integerToIndianWords(crore);
    parts.push(`${croreWords} Crore`);
  }
  if (lakh) parts.push(`${underHundred(lakh)} Lakh`);
  if (thousand) parts.push(`${underHundred(thousand)} Thousand`);
  if (remaining) parts.push(underThousand(remaining));
  return parts.join(' ');
}

/** "Two Hundred Thirty Rupees and Fifty Paise Only" */
export function amountInIndianWords(amount: number): string {
  if (!Number.isFinite(amount)) return 'Zero Rupees Only';
  const negative = amount < 0;
  const paiseTotal = Math.round(Math.abs(amount) * 100);
  const rupees = Math.floor(paiseTotal / 100);
  const paise = paiseTotal % 100;

  const chunks: string[] = [];
  if (rupees > 0) {
    chunks.push(`${integerToIndianWords(rupees)} Rupee${rupees === 1 ? '' : 's'}`);
  }
  if (paise > 0) {
    chunks.push(`${integerToIndianWords(paise)} ${paise === 1 ? 'Paisa' : 'Paise'}`);
  }
  if (chunks.length === 0) chunks.push('Zero Rupees');
  return `${negative ? 'Minus ' : ''}${chunks.join(' and ')} Only`;
}

export interface BillFigures {
  itemsSubtotal: number;
  discountAmount: number;
  packingFee: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  roundOff: number;
  grandTotal: number;
  taxEnabled: boolean;
}

function toPaise(amount: number): number {
  return Math.round((Number(amount) || 0) * 100);
}

function resolveAdjustments(order: PrintableOrder, itemsSubtotal: number) {
  const declaredTotal = Number(order.total ?? itemsSubtotal);
  const finalTotal = Number.isFinite(declaredTotal) ? declaredTotal : itemsSubtotal;
  const hasExplicit =
    typeof order.discountAmount === 'number' || typeof order.packingFee === 'number';

  if (hasExplicit) {
    return {
      packingFee: Math.max(0, Number(order.packingFee || 0)),
      discountAmount: Math.max(0, Number(order.discountAmount || 0)),
      finalTotal,
    };
  }

  const delta = Math.round(finalTotal - itemsSubtotal);
  return {
    packingFee: delta > 0 ? delta : 0,
    discountAmount: delta < 0 ? Math.abs(delta) : 0,
    finalTotal,
  };
}

function gstHalves(taxablePaise: number): { cgstPaise: number; sgstPaise: number } {
  const half = Math.round(taxablePaise * 0.025);
  return { cgstPaise: half, sgstPaise: half };
}

export function computeBillFigures(order: PrintableOrder, taxMode: BillTaxMode): BillFigures {
  const itemsSubtotal = order.items.reduce(
    (sum, item) => sum + Number(item.price || 0) * Number(item.qty || 0),
    0
  );
  const { packingFee, discountAmount, finalTotal } = resolveAdjustments(order, itemsSubtotal);
  const net = Math.max(0, itemsSubtotal - discountAmount + packingFee);
  const mode: BillTaxMode =
    taxMode === 'gst_5_excl' || taxMode === 'gst_5_incl' ? taxMode : 'none';

  if (mode === 'none') {
    const safeTotal = Number.isFinite(finalTotal) ? finalTotal : net;
    return {
      itemsSubtotal,
      discountAmount,
      packingFee,
      taxableValue: 0,
      cgst: 0,
      sgst: 0,
      roundOff: 0,
      grandTotal: Math.round(safeTotal),
      taxEnabled: false,
    };
  }

  const netPaise = toPaise(net);

  if (mode === 'gst_5_incl') {
    let taxablePaise = Math.round(netPaise / 1.05);
    const halves = gstHalves(taxablePaise);
    taxablePaise += netPaise - (taxablePaise + halves.cgstPaise + halves.sgstPaise);
    const grandPaise = Math.round(netPaise / 100) * 100;
    return {
      itemsSubtotal,
      discountAmount,
      packingFee,
      taxableValue: taxablePaise / 100,
      cgst: halves.cgstPaise / 100,
      sgst: halves.sgstPaise / 100,
      roundOff: (grandPaise - netPaise) / 100,
      grandTotal: grandPaise / 100,
      taxEnabled: true,
    };
  }

  const taxablePaise = toPaise(net);
  const halves = gstHalves(taxablePaise);
  const grossPaise = taxablePaise + halves.cgstPaise + halves.sgstPaise;
  const grandPaise = Math.round(grossPaise / 100) * 100;
  return {
    itemsSubtotal,
    discountAmount,
    packingFee,
    taxableValue: taxablePaise / 100,
    cgst: halves.cgstPaise / 100,
    sgst: halves.sgstPaise / 100,
    roundOff: (grandPaise - grossPaise) / 100,
    grandTotal: grandPaise / 100,
    taxEnabled: true,
  };
}

function escapeHtml(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatRupee(amount: number): string {
  const rounded = Math.round((Number(amount) || 0) * 100) / 100;
  const sign = rounded < 0 ? '-' : '';
  const abs = Math.abs(rounded);
  const body = Number.isInteger(abs) ? String(abs) : abs.toFixed(2);
  return `${sign}₹${body}`;
}

function formatRupeeFixed(amount: number): string {
  const rounded = Math.round((Number(amount) || 0) * 100) / 100;
  const sign = rounded < 0 ? '-' : '';
  return `${sign}₹${Math.abs(rounded).toFixed(2)}`;
}

function formatRoundOff(amount: number): string {
  const rounded = Math.round((Number(amount) || 0) * 100) / 100;
  if (Math.abs(rounded) < 0.005) return '₹0.00';
  const sign = rounded > 0 ? '+' : '-';
  return `${sign}₹${Math.abs(rounded).toFixed(2)}`;
}

function formatIstDateTime(input?: string | Date): string {
  const dt = input ? new Date(input) : new Date();
  if (Number.isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(dt);
}

function orderPlace(tableId?: string | null): { type: string; detail: string } {
  const raw = String(tableId || '').trim();
  if (!raw || /^counter$/i.test(raw)) return { type: 'Counter', detail: 'Counter' };
  if (/parcel|take\s*away|take-away|pickup|pick-up/i.test(raw)) {
    return { type: 'Parcel', detail: raw };
  }
  if (/^table\b/i.test(raw)) return { type: 'Dine-in', detail: raw };
  return { type: raw, detail: raw };
}

function formatPaymentLabel(mode?: string | null): string {
  const m = String(mode || 'CASH').trim().toUpperCase();
  if (m === 'RAZORPAY' || m === 'ONLINE') return 'UPI / ONLINE (PAID)';
  if (m === 'UPI') return 'UPI';
  if (m === 'CARD') return 'CARD';
  return 'CASH';
}

// finalX (OU-03): tokens restart every day, so "prefix + token" repeated. Until the server issues a
// running invoice number (billNo), the fallback is unique within the financial year:
// <prefix><FY>/<MMDD>-<token>, e.g. UVP/2627/1217-012.
export function resolveBillNo(order: PrintableOrder, settings: PrinterSettings): string {
  if (order.billNo && order.billNo.trim()) return order.billNo.trim();
  const prefix = (settings.billPrefix || '').trim();
  const d = order.createdAt ? new Date(order.createdAt) : new Date();
  const ist = new Date(d.getTime() + (330 + d.getTimezoneOffset()) * 60000);
  const y = ist.getFullYear();
  const fyStart = ist.getMonth() >= 3 ? y : y - 1;
  const fy = `${String(fyStart).slice(2)}${String(fyStart + 1).slice(2)}`;
  const mmdd = `${String(ist.getMonth() + 1).padStart(2, '0')}${String(ist.getDate()).padStart(2, '0')}`;
  const tok = String(order.token ?? '').padStart(3, '0');
  return `${prefix}${fy}/${mmdd}-${tok}`;
}

// finalX (OU-48): GST lines and "TAX INVOICE" only with a valid GSTIN.
export function effectiveTaxMode(settings: PrinterSettings): BillTaxMode {
  if (settings.gstScheme === 'composition') return 'none';
  return settings.taxMode !== 'none' && isValidGstin(settings.gstin || '') ? 'gst_5_incl' : 'none';
}

function resolveTheme(theme: BillTheme | undefined): BillTheme {
  return theme === 'boxed' || theme === 'compact' ? theme : 'poster';
}

const SAW_TOP =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpolygon points='0,0 6,8 12,0' fill='%23000'/%3E%3C/svg%3E\")";
const SAW_BOT =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpolygon points='0,8 6,0 12,8' fill='%23000'/%3E%3C/svg%3E\")";

const BRAND_MARK = `
<svg width="14" height="16" viewBox="0 0 100 116" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <path d="M12 8H88V108L78.5 98.5L69 108L59.5 98.5L50 108L40.5 98.5L31 108L21.5 98.5L12 108Z" fill="none" stroke="#000" stroke-width="7"/>
  <line x1="34" y1="30" x2="66" y2="30" stroke="#000" stroke-width="9" stroke-linecap="round"/>
  <path d="M31 46V63C31 73.5 39.5 82 50 82C60.5 82 69 73.5 69 63V46" fill="none" stroke="#000" stroke-width="10" stroke-linecap="round"/>
</svg>`;

export function buildBillHtmlDocument(order: PrintableOrder, settings: PrinterSettings): string {
  const theme = resolveTheme(settings.billTheme);
  const is58 = settings.paperWidth !== '80mm';
  const pageWidth = is58 ? '58mm' : '80mm';
  const taxMode = effectiveTaxMode(settings);
  const figures = computeBillFigures(order, taxMode);
  const place = orderPlace(order.tableId);
  const orderLabel = place.type === place.detail ? place.type : `${place.type} · ${place.detail}`;
  const storeTitle = escapeHtml(
    (settings.storeName || '').trim() || order.storeNameFallback?.trim() || 'OrderUstaad'
  );
  const tagline = (settings.tagline || '').trim();
  const showTagline = theme !== 'compact' && tagline.length > 0;
  const showSaw = theme !== 'compact' && settings.showSawtooth !== false;
  const showToken = settings.showTokenBox !== false;
  const showVeg = settings.showVegMarks !== false;
  const showWords = theme !== 'compact' && settings.showAmountInWords !== false;
  const gstinRaw = (settings.gstin || '').trim();
  const gstin = isValidGstin(gstinRaw) ? gstinRaw : '';
  const fssai = isValidFssai(settings.fssai || '') ? (settings.fssai || '').trim() : '';
  const isTaxInvoice = taxMode !== 'none';
  const isBillOfSupply = settings.gstScheme === 'composition' && !!gstin;
  const docTitle = isTaxInvoice ? 'TAX INVOICE' : isBillOfSupply ? 'BILL OF SUPPLY' : 'ORDER RECEIPT';
  const billNo = escapeHtml(resolveBillNo(order, settings));
  const when = escapeHtml(formatIstDateTime(order.createdAt));
  const cashier = ((order.cashierName || settings.cashierName || '') as string).trim();
  const paymentRef = (order.paymentRef || '').trim();
  const sac = (settings.sacStateLine || '').trim();
  const footer = (settings.footerText || '').trim();

  const contact = [
    (settings.storeAddress || '').trim(),
    (settings.storePhone || '').trim() ? `Ph: ${(settings.storePhone || '').trim()}` : '',
    gstin ? `GSTIN: ${gstin.toUpperCase()}` : '',
    fssai ? `FSSAI: ${fssai}` : '',
  ].filter(Boolean);

  const itemRows = order.items
    .map((item) => {
      const qty = Number(item.qty || 0);
      const rate = Number(item.price || 0);
      const line = rate * qty;
      const mark =
        showVeg && typeof item.veg === 'boolean'
          ? `<span class="diet ${item.veg ? 'diet-veg' : 'diet-non'}" aria-hidden="true"><i></i></span>`
          : '';
      const note = (item.note || '').trim();
      return `
        <tr>
          <td class="col-item">
            <div class="item-line">
              ${mark}
              <span class="item-name">${escapeHtml(item.name)}</span>
              <span class="qty">[${qty}x]</span>
            </div>
            ${note ? `<div class="item-note">${escapeHtml(note)}</div>` : ''}
          </td>
          <td class="col-rate">${formatRupee(rate)}</td>
          <td class="col-amt">${formatRupee(line)}</td>
        </tr>`;
    })
    .join('');

  const summary: string[] = [
    `<div class="sum-row"><span>Subtotal</span><span>${formatRupee(figures.itemsSubtotal)}</span></div>`,
  ];
  if (figures.discountAmount > 0) {
    summary.push(
      `<div class="sum-row"><span>Discount</span><span>-${formatRupee(figures.discountAmount)}</span></div>`
    );
  }
  if (figures.packingFee > 0) {
    summary.push(
      `<div class="sum-row"><span>Packing</span><span>+${formatRupee(figures.packingFee)}</span></div>`
    );
  }
  if (figures.taxEnabled) {
    summary.push(
      `<div class="sum-row"><span>Taxable value</span><span>${formatRupeeFixed(figures.taxableValue)}</span></div>`,
      `<div class="sum-row"><span>CGST 2.5%</span><span>${formatRupeeFixed(figures.cgst)}</span></div>`,
      `<div class="sum-row"><span>SGST 2.5%</span><span>${formatRupeeFixed(figures.sgst)}</span></div>`,
      `<div class="sum-row"><span>Round off</span><span>${formatRoundOff(figures.roundOff)}</span></div>`
    );
  }

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(docTitle)} #${escapeHtml(String(order.token ?? ''))}</title>
  <style>
    @page { size: ${pageWidth} auto; margin: 0; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0 auto;
      padding: 0;
      width: ${pageWidth};
      background: #fff;
      color: #000;
      color-scheme: only light;
      font-family: Arial, Helvetica, sans-serif;
      font-size: ${theme === 'compact' ? (is58 ? '10px' : '11px') : is58 ? '11px' : '12.5px'};
      line-height: ${theme === 'compact' ? '1.25' : '1.35'};
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .slip { padding: ${theme === 'compact' ? '1mm 2.5mm 3mm' : '1mm 3mm 5mm'}; }
    .saw {
      height: 8px;
      width: 100%;
      background-repeat: repeat-x;
      background-size: 12px 8px;
    }
    .saw-top { background-image: ${SAW_TOP}; margin-bottom: 2px; }
    .saw-bot { background-image: ${SAW_BOT}; margin-top: 6px; }
    .center { text-align: center; }
    .store {
      text-align: center;
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: ${is58 ? '0.3px' : '0.6px'};
      font-size: ${theme === 'compact' ? '1.2em' : is58 ? '1.45em' : '1.7em'};
      line-height: 1.12;
      margin: ${theme === 'compact' ? '0 0 2px' : '2px 0 3px'};
    }
    .fine { font-size: 0.84em; line-height: 1.3; }
    .tagline {
      text-align: center;
      font-weight: 800;
      letter-spacing: 0.8px;
      text-transform: uppercase;
      font-size: 0.78em;
      padding: 3px 6px;
      margin: 4px 0;
    }
    .token-box {
      display: flex;
      border: 2px solid #000;
      margin: ${theme === 'compact' ? '4px 0' : '6px 0'};
      background: #fff;
      color: #000;
      overflow: hidden;
    }
    .token-num {
      flex: 1.05;
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 900;
      line-height: 1;
      letter-spacing: -0.4px;
      font-size: ${theme === 'compact' ? (is58 ? '20px' : '24px') : is58 ? '26px' : '32px'};
      padding: ${theme === 'compact' ? '4px' : '7px 4px'};
      background: #fff;
      color: #000;
      word-break: break-all;
    }
    .theme-poster .token-num,
    .theme-compact .token-num { background: #000; color: #fff; }
    .theme-boxed .token-num { border-right: 2px solid #000; }
    .token-meta {
      flex: 1;
      padding: ${theme === 'compact' ? '3px 6px' : '6px 8px'};
      display: flex;
      flex-direction: column;
      justify-content: center;
      background: #fff;
      color: #000;
      min-width: 0;
    }
    .token-kicker {
      font-size: 9px;
      font-weight: 800;
      letter-spacing: 1.5px;
      color: #000;
    }
    .token-type {
      font-weight: 700;
      font-size: 0.92em;
      margin-top: 1px;
      word-break: break-word;
      color: #000;
    }
    .doc-title {
      text-align: center;
      font-weight: 900;
      letter-spacing: ${theme === 'compact' ? '0.8px' : '1.3px'};
      font-size: 0.92em;
      border-top: 1.5px solid #000;
      border-bottom: 1.5px solid #000;
      padding: ${theme === 'compact' ? '2px 0' : '3px 0'};
      margin: ${theme === 'compact' ? '4px 0 3px' : '6px 0 4px'};
    }
    .kv, .sum-row {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      font-size: 0.92em;
      line-height: ${theme === 'compact' ? '1.28' : '1.4'};
    }
    .kv span:last-child, .sum-row span:last-child {
      font-weight: 700;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    table.items { width: 100%; border-collapse: collapse; margin-top: 4px; }
    table.items th {
      font-size: 0.72em;
      letter-spacing: 0.4px;
      text-transform: uppercase;
      font-weight: 800;
      border-bottom: 1px solid #000;
      padding: 2px 0 3px;
      color: #000;
    }
    table.items td { padding: ${theme === 'compact' ? '1px 0' : '3px 0'}; vertical-align: top; color: #000; }
    .col-item { text-align: left; }
    .col-rate, .col-amt { text-align: right; width: 24%; white-space: nowrap; font-variant-numeric: tabular-nums; }
    th.col-rate, th.col-amt { text-align: right; }
    .item-line { display: flex; align-items: flex-start; gap: 4px; }
    .item-name { flex: 1; min-width: 0; font-weight: 700; word-break: break-word; }
    .qty {
      flex: 0 0 auto;
      border: 1.5px solid #000;
      padding: 0 3px;
      font-weight: 800;
      font-size: 0.72em;
      line-height: 1.45;
      margin-top: 1px;
      color: #000;
      background: #fff;
    }
    .item-note {
      font-style: italic;
      font-size: 0.78em;
      margin-top: 1px;
      padding-left: 2px;
    }
    .diet {
      width: 8px;
      height: 8px;
      margin-top: 2px;
      border: 1.5px solid #111;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: 0 0 auto;
      background: #fff;
    }
    .diet i { width: 4px; height: 4px; display: block; background: #111; }
    .diet-veg { border-color: #146C36; }
    .diet-veg i { background: #146C36; border-radius: 50%; }
    .diet-non { border-color: #9F1D1D; }
    .diet-non i { background: #9F1D1D; }
    .sum { margin-top: 2px; border-top: 1px solid #000; padding-top: 3px; }
    .total-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      font-weight: 900;
      letter-spacing: 0.4px;
      font-size: ${theme === 'compact' ? '1.05em' : '1.22em'};
      padding: ${theme === 'compact' ? '3px 6px' : '5px 8px'};
      margin-top: ${theme === 'compact' ? '4px' : '6px'};
      background: #fff;
      color: #000;
    }
    .theme-poster .fill-invert,
    .theme-compact .fill-invert { background: #000; color: #fff; }
    .theme-poster .fill-invert span,
    .theme-compact .fill-invert span { color: #fff; background: transparent; }
    .theme-boxed .fill-invert { background: #fff; color: #000; border: 2px solid #000; }
    .theme-boxed .fill-invert span { color: #000; background: transparent; }
    .pay { text-align: center; font-weight: 800; margin-top: 6px; font-size: 0.92em; }
    .pay-ref { text-align: center; font-size: 0.8em; }
    .words {
      font-style: italic;
      text-align: center;
      font-size: 0.84em;
      margin-top: 4px;
      line-height: 1.3;
    }
    .footer-line { text-align: center; font-size: 0.84em; margin-top: 4px; }
    .brand {
      margin-top: ${theme === 'compact' ? '4px' : '6px'};
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      font-size: 0.75em;
      font-weight: 700;
      color: #000;
    }
    .brand span { color: #000; }
  </style>
</head>
<body class="theme-${theme} ${is58 ? 'w58' : 'w80'}">
  ${showSaw ? `<div class="saw saw-top"></div>` : ''}
  <div class="slip">
    <div class="store">${storeTitle}</div>
    ${showTagline ? `<div class="tagline fill-invert">${escapeHtml(tagline)}</div>` : ''}
    ${contact.map((line) => `<div class="center fine">${escapeHtml(line)}</div>`).join('')}
    ${
      showToken
        ? `<div class="token-box">
            <div class="token-num">#${escapeHtml(String(order.token ?? ''))}</div>
            <div class="token-meta">
              <div class="token-kicker">TOKEN</div>
              <div class="token-type">${escapeHtml(orderLabel)}</div>
            </div>
          </div>`
        : ''
    }
    <div class="doc-title">${docTitle}</div>
    ${isBillOfSupply ? `<div style="text-align:center;font-size:10px;margin:2px 0 4px">Composition taxable person, not eligible to collect tax on supplies</div>` : ''}
    <div class="kv"><span>Bill No</span><span>${billNo}</span></div>
    <div class="kv"><span>Date</span><span>${when}</span></div>
    <div class="kv"><span>Order</span><span>${escapeHtml(orderLabel)}</span></div>
    ${cashier ? `<div class="kv"><span>Cashier</span><span>${escapeHtml(cashier)}</span></div>` : ''}
    <table class="items">
      <thead>
        <tr>
          <th class="col-item">Item</th>
          <th class="col-rate">Rate</th>
          <th class="col-amt">Amt</th>
        </tr>
      </thead>
      <tbody>${itemRows}</tbody>
    </table>
    <div class="sum">${summary.join('')}</div>
    <div class="total-bar fill-invert"><span>TOTAL</span><span>${formatRupee(figures.grandTotal)}</span></div>
    <div class="pay">Payment: ${escapeHtml(formatPaymentLabel(order.paymentMode))}${
      order.paymentStatus
        ? String(order.paymentStatus).toUpperCase() === 'PAID'
          ? ' · PAID'
          : ` · UNPAID — collect ₹${escapeHtml(String(Math.round(Number(order.total) || 0)))}`
        : ''
    }</div>
    ${paymentRef ? `<div class="pay-ref">Ref: ${escapeHtml(paymentRef)}</div>` : ''}
    ${showWords ? `<div class="words">${escapeHtml(amountInIndianWords(figures.grandTotal))}</div>` : ''}
    ${sac ? `<div class="footer-line">${escapeHtml(sac)}</div>` : ''}
    ${footer ? `<div class="footer-line">${escapeHtml(footer)}</div>` : ''}
    ${
      settings.showBrandFooter
        ? `<div class="brand">${BRAND_MARK}<span>Powered by OrderUstaad</span></div>`
        : ''
    }
  </div>
  ${showSaw ? `<div class="saw saw-bot"></div>` : ''}
</body>
</html>`;
}
