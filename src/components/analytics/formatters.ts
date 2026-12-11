import type { AnalyticsReport, DateRangeWindow, FilterState, Weekday } from './types';

export const WEEKDAYS: readonly Weekday[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const FULL_WEEKDAYS: Record<Weekday, string> = {
  Mon: 'Monday',
  Tue: 'Tuesday',
  Wed: 'Wednesday',
  Thu: 'Thursday',
  Fri: 'Friday',
  Sat: 'Saturday',
  Sun: 'Sunday',
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(iso: string, delta: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function diffDays(startIso: string, endIso: string): number {
  return Math.round(
    (Date.parse(`${endIso}T00:00:00Z`) - Date.parse(`${startIso}T00:00:00Z`)) / 86400000
  );
}

export function weekdayOf(iso: string): Weekday {
  const idx = (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
  return WEEKDAYS[idx];
}

export function shortDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

export function fullShortDate(iso: string, withDay = true): string {
  return withDay ? `${weekdayOf(iso)} ${shortDate(iso)}` : shortDate(iso);
}

export function rangeLabel(startIso: string, endIso: string): string {
  return startIso === endIso ? shortDate(startIso) : `${shortDate(startIso)} – ${shortDate(endIso)}`;
}

export function isIsoDate(val: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(val);
}

export function fmtInr(val: number): string {
  return `₹${Math.round(val).toLocaleString('en-IN')}`;
}

export function fmtNum(val: number, decimals = 0): string {
  return Number(val).toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function pctOf(part: number, whole: number): number {
  return whole ? (part / whole) * 100 : 0;
}

export function pctChange(current: number, previous: number): number | null {
  return previous ? round1(((current - previous) / previous) * 100) : null;
}

export function fmtSigned(val: number | null, unit = '%'): string {
  if (val === null) return '—';
  const sign = val > 0 ? '+' : '';
  return unit === '%' ? `${sign}${val.toFixed(1)}%` : `${sign}${val.toFixed(1)} ${unit}`;
}

export function fmtHourShort(hour: number): string {
  return `${hour % 12 || 12}${hour % 24 < 12 ? 'a' : 'p'}`;
}

export function fmtHourRange(hour: number): string {
  const h12 = (h: number) => h % 12 || 12;
  const ampm = (h: number) => (h % 24 < 12 ? 'AM' : 'PM');
  return ampm(hour) === ampm(hour + 1)
    ? `${h12(hour)}–${h12(hour + 1)} ${ampm(hour)}`
    : `${h12(hour)} ${ampm(hour)}–${h12(hour + 1)} ${ampm(hour + 1)}`;
}

export function fmtUnit(amount: number, unit: string): string {
  const u = (unit || '').toLowerCase();
  if (u === 'g' && amount >= 1000) return `${fmtNum(amount / 1000, 1)} kg`;
  if (u === 'ml' && amount >= 1000) return `${fmtNum(amount / 1000, 1)} L`;
  if (u === 'g' || u === 'ml') return `${fmtNum(Math.round(amount))} ${u}`;
  return `${fmtNum(amount, amount < 10 && amount % 1 !== 0 ? 1 : 0)} ${u}`.trim();
}

export function normKey(text?: string | null): string {
  return (text || '').trim().toLowerCase();
}

export function parseCustomerAndNote(raw?: string | null): { cleanName: string; note: string } {
  const text = (raw || '').trim();
  const match = text.match(/^(.*?)\s*\[Note:\s*(.*?)\]$/i);
  if (match) {
    return {
      cleanName: match[1].trim() || 'Walk-in Diner',
      note: match[2].trim(),
    };
  }
  return { cleanName: text || 'Walk-in Diner', note: '' };
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  if (!n) return 0;
  return n % 2 === 1 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
}

export function resolveDateRange(
  filters: FilterState,
  todayIso: string,
  dataMinIso: string
): DateRangeWindow {
  let curStart: string;
  let curEnd: string;

  if (filters.preset === 'custom' && isIsoDate(filters.start) && isIsoDate(filters.end)) {
    curStart = filters.start;
    curEnd = filters.end;
    if (curStart > curEnd) [curStart, curEnd] = [curEnd, curStart];
  } else if (filters.preset === 'all') {
    curStart = dataMinIso;
    curEnd = todayIso;
  } else {
    const n = Number(filters.preset) || 7;
    curEnd = todayIso;
    curStart = addDays(todayIso, -(n - 1));
  }

  if (curEnd > todayIso) curEnd = todayIso;
  if (curStart > curEnd) curStart = curEnd;

  const days = diffDays(curStart, curEnd) + 1;
  const prevStart =
    filters.compare === 'week'
      ? addDays(curStart, -7)
      : filters.compare === 'month'
      ? addDays(curStart, -28)
      : filters.compare === 'custom' && isIsoDate(filters.cstart)
      ? filters.cstart
      : addDays(curStart, -days);
  const prevEnd = addDays(prevStart, days - 1);

  return {
    days,
    curStart,
    curEnd,
    prevStart,
    prevEnd,
    curLabel: rangeLabel(curStart, curEnd),
    prevLabel: rangeLabel(prevStart, prevEnd),
    dataMin: dataMinIso,
    today: todayIso,
    prevPartial: prevStart < dataMinIso,
    overlap: prevEnd >= curStart && prevStart <= curEnd,
  };
}

function safeCell(val: string | number): string | number {
  if (typeof val === 'number') return val;
  return /^[=+\-@\t\r]/.test(val) ? `'${val}` : val;
}

export async function exportAnalyticsExcel(
  report: AnalyticsReport,
  win: DateRangeWindow
): Promise<void> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  const generatedAt = new Date().toLocaleString('en-IN');

  // Sheet 1: Executive Summary
  const summaryRows: Array<Array<string | number>> = [
    ['OrderUstaad Sales & Analytics Report', ''],
    ['Date Range', `${win.curLabel} (${win.days} days)`],
    ['Compared With', win.prevLabel],
    ['Generated At', generatedAt],
    ['', ''],
    ['Metric', 'Value'],
    ['Revenue (INR)', report.kpis.revenue],
    ['Orders Served', report.kpis.orders],
    ['Average Bill (INR)', report.kpis.avgBill],
    ['Repeat Customers (%)', `${report.kpis.repeatPct.toFixed(1)}%`],
    ['Cancelled Orders', report.kpis.cancelled],
    ['Cancelled Value (INR)', report.kpis.cancelledValue],
    ['Discounts Given (INR)', report.kpis.discount],
    ['Packing Fees Collected (INR)', report.kpis.packing],
    ['Galla Expenses (INR)', report.profit.expenses],
    ['Sales After Expenses (INR)', report.profit.after],
    ['Food Cost (%)', report.food.coverage > 0 ? `${report.food.pct.toFixed(1)}%` : 'N/A'],
    ['Check-in Extra Sales (INR)', report.checkin.extra],
  ];
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
  summarySheet['!cols'] = [{ wch: 30 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Summary');

  // Sheet 2: Menu Performance
  const dishRows: Array<Array<string | number>> = [
    ['Dish', 'Plates Sold', 'Per Day', 'Revenue (INR)', 'Cost / Plate', 'Profit / Plate', 'Total Profit', 'Food Cost %', 'Verdict'],
    ...report.menu.map((d) => [
      safeCell(d.dish),
      d.qty,
      d.perDay,
      d.revenue,
      d.cost ?? 'No recipe',
      d.profitPerPlate ?? '—',
      d.profit ?? '—',
      d.foodCostPct !== null ? `${d.foodCostPct.toFixed(1)}%` : '—',
      d.verdict,
    ]),
  ];
  const dishSheet = XLSX.utils.aoa_to_sheet(dishRows);
  dishSheet['!cols'] = [
    { wch: 28 }, { wch: 12 }, { wch: 10 }, { wch: 14 },
    { wch: 13 }, { wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, dishSheet, 'Menu Performance');

  // Sheet 3: Order Ledger
  const ledgerRows: Array<Array<string | number>> = [
    ['Date & Time', 'Token #', 'Channel', 'Table / Mode', 'Customer', 'Phone', 'Payment', 'Promo', 'Discount (INR)', 'Packing (INR)', 'Items', 'Note', 'Total (INR)'],
    ...report.currentOrders.map((o) => [
      new Date(o.createdAt).toLocaleString('en-IN'),
      o.token ? `#${o.token}` : o.id.slice(-4).toUpperCase(),
      o.channel,
      safeCell(o.tableId),
      safeCell(o.custName),
      safeCell(o.custId || 'Walk-in'),
      o.pay,
      safeCell(o.promo || ''),
      o.discount,
      o.packing,
      safeCell(o.items.map((i) => `${i.qty}x ${i.name}`).join(', ')),
      safeCell(o.cookNote),
      o.total,
    ]),
  ];
  const ledgerSheet = XLSX.utils.aoa_to_sheet(ledgerRows);
  ledgerSheet['!cols'] = [
    { wch: 20 }, { wch: 10 }, { wch: 13 }, { wch: 15 }, { wch: 20 },
    { wch: 14 }, { wch: 10 }, { wch: 12 }, { wch: 14 }, { wch: 12 },
    { wch: 36 }, { wch: 20 }, { wch: 12 },
  ];
  XLSX.utils.book_append_sheet(wb, ledgerSheet, 'Order Ledger');

  XLSX.writeFile(wb, `orderustaad-analytics-${win.curStart}-to-${win.curEnd}.xlsx`);
}