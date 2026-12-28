// finalX — CA-ready GST export (Ylist #3).
// Builds, for one IST month: invoice register, B2CS summary, HSN/SAC summary, document summary
// (Table 13), cancelled and unpaid lists, plus a Tally XML (one Sales voucher per day per payment mode).
// Rules from the expert: GST is due when the invoice is issued (unpaid served orders still count),
// cancelled bills stay in the series and are reported as cancelled, never deleted or renumbered;
// money is computed in paise; composition stalls get a CMP-08 turnover sheet instead of CGST/SGST.

import { computeBillFigures, resolveBillNo } from './billRenderer';
import type { PrinterSettings, PrintableOrder } from './thermalPrint';
import { istDayKey, istMonthKey } from './ylistCore';

export interface GstOrder {
  id: string; token: number | string; createdAt: string; kitchenStatus?: string; paymentStatus?: string; paymentMode?: string;
  total: number; discountAmount?: number; packingFee?: number; billNo?: string; cancelReason?: string;
  items: { name: string; qty: number; price: number }[];
}
export interface GstRow {
  billNo: string; date: string; token: string; paymentMode: string; paymentStatus: string; status: 'issued' | 'cancelled' | 'not-invoiced';
  total: number; taxable: number; cgst: number; sgst: number; roundOff: number; cancelReason?: string;
}
export interface GstSeries { series: string; from: string; to: string; total: number; cancelled: number }
export interface GstSummary {
  month: string; scheme: 'unregistered' | 'composition' | 'regular';
  rows: GstRow[]; issued: number; cancelled: number; notInvoiced: number;
  taxable: number; cgst: number; sgst: number; roundOff: number; total: number; unpaidServed: number; firstBill: string; lastBill: string;
  series: GstSeries[];
}
// online bills and each offline device's X-series are separate consecutive series (GST Table 13 lists each)
export const seriesOf = (billNo: string) => { const m = /\/X([A-Z0-9]{2})/.exec(billNo); return m ? `Offline device ${m[1]}` : 'Main'; };
const NO_INVOICE = new Set(['expired', 'payment_failed', 'awaiting_payment', 'failed', 'abandoned']);

const paise = (x: number) => Math.round(x * 100);
const rupees = (p: number) => Math.round(p) / 100;

export function schemeOf(s: PrinterSettings, gstinValid: boolean): GstSummary['scheme'] {
  if (!gstinValid) return 'unregistered';
  if (s.gstScheme === 'composition') return 'composition';
  return s.taxMode !== 'none' ? 'regular' : 'unregistered';
}

export function buildGstSummary(orders: GstOrder[], month: string, settings: PrinterSettings, gstinValid: boolean, cancelReasons: Record<string, string> = {}): GstSummary {
  const scheme = schemeOf(settings, gstinValid);
  const rows: GstRow[] = [];
  const inMonth = orders.filter((o) => istMonthKey(new Date(o.createdAt)) === month).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  let tTax = 0, tC = 0, tS = 0, tR = 0, tTot = 0, unpaidServed = 0;
  for (const o of inMonth) {
    // online payments that never went through were never invoices — not even "cancelled" ones
    if (NO_INVOICE.has(String(o.kitchenStatus || '').toLowerCase())) continue;
    const cancelled = o.kitchenStatus === 'cancelled';
    const paid = String(o.paymentStatus || '').toUpperCase() === 'PAID';
    const printable = { ...o, token: String(o.token), createdAt: new Date(o.createdAt), items: o.items.map((i) => ({ name: i.name, qty: i.qty, price: i.price })) } as unknown as PrintableOrder;
    const fig = computeBillFigures(printable, scheme === 'regular' ? 'gst_5_incl' : 'none');
    // cancelled before payment → it never became an invoice (still counted in Docs)
    const status: GstRow['status'] = cancelled ? (paid ? 'cancelled' : 'not-invoiced') : 'issued';
    const row: GstRow = {
      billNo: resolveBillNo(printable, settings), date: istDayKey(new Date(o.createdAt)), token: String(o.token),
      paymentMode: String(o.paymentMode || 'CASH').toUpperCase(), paymentStatus: paid ? 'PAID' : 'UNPAID', status,
      total: fig.grandTotal, taxable: scheme === 'regular' ? fig.taxableValue : fig.grandTotal, cgst: fig.cgst, sgst: fig.sgst, roundOff: fig.roundOff,
      cancelReason: cancelled ? cancelReasons[o.id] || o.cancelReason || '' : undefined,
    };
    rows.push(row);
    if (status === 'issued') {
      tTax += paise(row.taxable); tC += paise(row.cgst); tS += paise(row.sgst); tR += paise(row.roundOff); tTot += paise(row.total);
      if (!paid) unpaidServed += paise(row.total);
    }
  }
  const numbered = rows.filter((r) => r.status !== 'not-invoiced');
  const bySeries = new Map<string, GstRow[]>();
  numbered.forEach((r) => bySeries.set(seriesOf(r.billNo), [...(bySeries.get(seriesOf(r.billNo)) || []), r]));
  const series: GstSeries[] = [...bySeries.entries()].map(([k, rs]) => {
    const sorted = [...rs].sort((a, b) => a.billNo.localeCompare(b.billNo, 'en', { numeric: true }));
    return { series: k, from: sorted[0].billNo, to: sorted[sorted.length - 1].billNo, total: rs.length, cancelled: rs.filter((r) => r.status === 'cancelled').length };
  });
  return {
    series,
    month, scheme, rows,
    issued: rows.filter((r) => r.status === 'issued').length,
    cancelled: rows.filter((r) => r.status === 'cancelled').length,
    notInvoiced: rows.filter((r) => r.status === 'not-invoiced').length,
    taxable: rupees(tTax), cgst: rupees(tC), sgst: rupees(tS), roundOff: rupees(tR), total: rupees(tTot), unpaidServed: rupees(unpaidServed),
    firstBill: numbered[0]?.billNo || '', lastBill: numbered[numbered.length - 1]?.billNo || '',
  };
}

/** Sheets as arrays of arrays (the caller turns them into an .xlsx with the existing `xlsx` package). */
export function buildSheets(g: GstSummary, shopName: string, gstin: string): Record<string, (string | number)[][]> {
  const comp = g.scheme === 'composition';
  const reg = g.scheme === 'regular';
  const invoiceHead = reg
    ? ['Bill no', 'Date', 'Token', 'Payment', 'Paid?', 'Status', 'Taxable ₹', 'CGST 2.5% ₹', 'SGST 2.5% ₹', 'Round off ₹', 'Bill total ₹', 'Cancel reason']
    : ['Bill no', 'Date', 'Token', 'Payment', 'Paid?', 'Status', 'Bill total ₹', 'Cancel reason'];
  const sheets: Record<string, (string | number)[][]> = {
    Summary: [
      ['OrderUstaad — sales export for your CA'], ['Shop', shopName], ['GSTIN', gstin || '—'], ['Month', g.month],
      ['Scheme', comp ? 'Composition (Bill of Supply, CMP-08)' : reg ? 'Regular — restaurant service 5% (no ITC)' : 'Not GST registered'],
      [], ['Bills issued', g.issued], ['Cancelled bills (kept in series)', g.cancelled], ['Cancelled before payment (not invoices)', g.notInvoiced],
      ...(reg ? [['Taxable value ₹', g.taxable], ['CGST ₹', g.cgst], ['SGST ₹', g.sgst], ['Round off ₹', g.roundOff]] : []),
      ['Total of issued bills ₹', g.total], ['Of which served but NOT yet paid ₹ (still taxable)', g.unpaidServed],
      [], ['Totals are worked out in paise and match the Analytics screen for paid + unpaid issued bills.'],
    ],
    Invoices: [invoiceHead, ...g.rows.filter((r) => r.status !== 'not-invoiced').map((r) => reg
      ? [r.billNo, r.date, r.token, r.paymentMode, r.paymentStatus, r.status, r.taxable, r.cgst, r.sgst, r.roundOff, r.total, r.cancelReason || '']
      : [r.billNo, r.date, r.token, r.paymentMode, r.paymentStatus, r.status, r.total, r.cancelReason || ''])],
    Cancelled: [['Bill no', 'Date', 'Token', 'Amount ₹', 'Reason', 'Status'], ...g.rows.filter((r) => r.status !== 'issued').map((r) => [r.billNo, r.date, r.token, r.total, r.cancelReason || '', r.status === 'cancelled' ? 'Cancelled invoice' : 'Cancelled before payment'])],
    Unpaid: [['Bill no', 'Date', 'Token', 'Amount ₹', 'Payment'], ...g.rows.filter((r) => r.status === 'issued' && r.paymentStatus !== 'PAID').map((r) => [r.billNo, r.date, r.token, r.total, r.paymentMode])],
  };
  if (reg) {
    sheets.B2CS = [['Type', 'Place of supply', 'Rate %', 'Taxable value ₹', 'Cess ₹'], ['OE', '27-Maharashtra', 5, g.taxable, 0]];
    // services: UQC "NA" with quantity 0
    sheets.HSN = [['SAC', 'Description', 'UQC', 'Total quantity', 'Total value ₹', 'Taxable value ₹', 'Integrated tax ₹', 'Central tax ₹', 'State tax ₹', 'Cess ₹'],
      ['996331', 'Restaurant / food service', 'NA', 0, g.total, g.taxable, 0, g.cgst, g.sgst, 0]];
    sheets.Docs = [['Nature of document', 'Series', 'Sr. no. from', 'Sr. no. to', 'Total number', 'Cancelled', 'Net issued'],
      ...g.series.map((x) => ['Invoices for outward supply', x.series, x.from, x.to, x.total, x.cancelled, x.total - x.cancelled])];
  }
  if (comp) {
    sheets['CMP-08'] = [['Quarter turnover helper'], ['Month', g.month], ['Turnover of issued bills ₹', g.total],
      ['Composition tax on restaurant service @5% ₹ (2.5% CGST + 2.5% SGST)', Math.round(g.total * 5) / 100],
      ['Note', 'Add the three months of the quarter and file CMP-08. Bills must not show GST.']];
  }
  return sheets;
}

const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const amt = (x: number) => x.toFixed(2);

/** One Sales voucher per day per payment mode (what most CAs prefer). */
export function buildTallyXml(g: GstSummary, companyName: string): string {
  const reg = g.scheme === 'regular';
  const groups = new Map<string, GstRow[]>();
  for (const r of g.rows) {
    if (r.status !== 'issued') continue;
    // unpaid bills are owed to the stall (udhaar), not cash in hand; Razorpay settles separately
    const ledger = r.paymentStatus !== 'PAID' ? 'Sundry Debtors (Udhaar)' : r.paymentMode === 'CASH' ? 'Cash' : r.paymentMode === 'RAZORPAY' ? 'Razorpay Collections' : 'UPI Collections';
    const k = `${r.date}|${ledger}`;
    groups.set(k, [...(groups.get(k) || []), r]);
  }
  const vouchers = [...groups.entries()].sort().map(([k, rs], i) => {
    const [date, ledger] = k.split('|');
    const sum = (f: (r: GstRow) => number) => rupees(rs.reduce((s, r) => s + paise(f(r)), 0));
    const total = sum((r) => r.total), taxable = sum((r) => r.taxable), cgst = sum((r) => r.cgst), sgst = sum((r) => r.sgst), ro = sum((r) => r.roundOff);
    const lines = [
      `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${ledger}</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-${amt(total)}</AMOUNT></ALLLEDGERENTRIES.LIST>`,
      `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${reg ? 'Sales @5%' : 'Sales'}</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>${amt(reg ? taxable : total)}</AMOUNT></ALLLEDGERENTRIES.LIST>`,
      ...(reg ? [
        `<ALLLEDGERENTRIES.LIST><LEDGERNAME>Output CGST 2.5%</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>${amt(cgst)}</AMOUNT></ALLLEDGERENTRIES.LIST>`,
        `<ALLLEDGERENTRIES.LIST><LEDGERNAME>Output SGST 2.5%</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>${amt(sgst)}</AMOUNT></ALLLEDGERENTRIES.LIST>`,
        ...(Math.abs(ro) > 0 ? [`<ALLLEDGERENTRIES.LIST><LEDGERNAME>Round Off</LEDGERNAME><ISDEEMEDPOSITIVE>${ro < 0 ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE><AMOUNT>${amt(ro)}</AMOUNT></ALLLEDGERENTRIES.LIST>`] : []),
      ] : []),
    ].join('');
    return `<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="Sales" ACTION="Create"><DATE>${date.replace(/-/g, '')}</DATE><VOUCHERTYPENAME>Sales</VOUCHERTYPENAME><VOUCHERNUMBER>OU-${date.replace(/-/g, '')}-${i + 1}</VOUCHERNUMBER><PARTYLEDGERNAME>${ledger}</PARTYLEDGERNAME><NARRATION>${xmlEsc(`${rs.length} bills ${rs[0].billNo} to ${rs[rs.length - 1].billNo} (${ledger})`)}</NARRATION>${lines}</VOUCHER></TALLYMESSAGE>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME><STATICVARIABLES><SVCURRENTCOMPANY>${xmlEsc(companyName)}</SVCURRENTCOMPANY></STATICVARIABLES></REQUESTDESC><REQUESTDATA>${vouchers.join('')}</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
}
