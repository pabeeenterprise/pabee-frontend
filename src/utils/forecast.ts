// finalX — Cook-right forecast (Ylist #6). Pure function; the prototype runs it in the browser
// on order history from /sales, production should run the same logic as a nightly server job.
// Expert rules used:
//  • forecast prep COMPONENTS (Vada Pav + Cheese Vada Pav both use 1 batata vada), by hour of day
//  • base = same weekday, last 4 weeks; small trend correction
//  • sold-out days hide real demand → hours after the sell-out are lifted (censored demand)
//  • choose the quantity with the newsvendor rule (margin/price), not the plain average
//  • leftovers only TEACH (reduce next week); cooked leftovers are never carried into tomorrow's plan
//  • batches respect hold time (fried food ≤ ~2 h at room temperature)
//  • under 14 days of history → "Learning…", no numbers

import { istDayKey, istParts } from './ylistCore';

export interface FcOrder { createdAt: string; kitchenStatus?: string; items: { name: string; qty: number; menuItemId?: string; id?: string }[] }
export interface FcMenuItem { id: string; name: string; price: number; costPrice?: number; components?: { componentId: string; qty: number }[] }
export interface FcComponent { id: string; name: string; unit: string; station: string; batchSize: number; holdMin: number }
export interface FcDayClose { date: string; leftovers?: Record<string, number>; soldOutAt?: Record<string, string> }
export interface FcBatch { at: string; qty: number; untilHour: number }
export interface FcResult {
  componentId: string; name: string; unit: string; station: string;
  total: number; batches: FcBatch[]; hourly: number[];
  basis: { weeks: number; censoredDays: number; leftoverAdj: number; quantile: number; trend: number };
}

const OPEN_H = 6, CLOSE_H = 23;

function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
const median = (xs: number[]) => quantile([...xs].sort((a, b) => a - b), 0.5);
const hhmm = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;

export function buildForecast(
  orders: FcOrder[], menu: FcMenuItem[], components: FcComponent[], closes: FcDayClose[],
  opts: { target?: Date; specialDay?: 'festival' | 'rain' | 'holiday' | null } = {},
): { learning: boolean; daysOfHistory: number; components: FcResult[] } {
  const target = opts.target || new Date();
  const targetDow = istParts(target).dow;
  const todayKey = istDayKey(target);
  const byId = new Map(menu.map((m) => [m.id, m]));
  const byName = new Map(menu.map((m) => [m.name.toLowerCase(), m]));

  // demand[dayKey][componentId][hour]
  const days = new Map<string, Map<string, number[]>>();
  const dowOf = new Map<string, number>();
  for (const o of orders) {
    if (o.kitchenStatus === 'cancelled') continue;
    const d = new Date(o.createdAt);
    const key = istDayKey(d);
    if (key >= todayKey) continue; // only complete past days
    const p = istParts(d);
    dowOf.set(key, p.dow);
    for (const it of o.items || []) {
      const m = byId.get(it.menuItemId || it.id || '') || byName.get(String(it.name).toLowerCase());
      if (!m?.components?.length) continue;
      for (const c of m.components) {
        let dm = days.get(key);
        if (!dm) { dm = new Map(); days.set(key, dm); }
        let arr = dm.get(c.componentId);
        if (!arr) { arr = new Array(24).fill(0); dm.set(c.componentId, arr); }
        arr[p.h] += (it.qty || 0) * c.qty;
      }
    }
  }
  const allDays = [...dowOf.keys()].sort();
  const daysOfHistory = allDays.length;
  if (daysOfHistory < 14) return { learning: true, daysOfHistory, components: [] };

  const sameDow = allDays.filter((k) => dowOf.get(k) === targetDow).slice(-4);
  const closeOf = new Map(closes.map((c) => [c.date, c]));
  const factor = opts.specialDay === 'festival' ? 1.4 : opts.specialDay === 'rain' ? 0.8 : opts.specialDay === 'holiday' ? 1.15 : 1;

  const results: FcResult[] = [];
  for (const comp of components) {
    const usedBy = menu.filter((m) => m.components?.some((c) => c.componentId === comp.id));
    if (!usedBy.length) continue;
    const weekly = sameDow.map((k) => (days.get(k)?.get(comp.id) || new Array(24).fill(0)).slice());
    if (!weekly.length || weekly.every((w) => w.every((x) => x === 0))) continue;

    // censored demand: after the item sold out, use the other weeks' median for those hours
    let censoredDays = 0;
    sameDow.forEach((k, wi) => {
      const so = closeOf.get(k)?.soldOutAt || {};
      const times = usedBy.map((m) => so[m.id]).filter(Boolean) as string[];
      if (!times.length) return;
      censoredDays++;
      const h0 = Math.min(...times.map((t) => Number(t.split(':')[0]) || 0));
      for (let h = h0; h < 24; h++) {
        const others = weekly.filter((_, j) => j !== wi).map((w) => w[h]);
        const lift = others.length ? median(others) : weekly[wi][h];
        weekly[wi][h] = Math.max(weekly[wi][h], lift, h === h0 ? weekly[wi][h] * 1.3 : 0);
      }
    });

    const hourly = new Array(24).fill(0).map((_, h) => median(weekly.map((w) => w[h])));
    const totals = weekly.map((w) => w.reduce((a, b) => a + b, 0)).sort((a, b) => a - b);

    // newsvendor quantile from the margin of the dishes that use this component
    const price = usedBy.reduce((s, m) => s + m.price, 0) / usedBy.length;
    const cost = usedBy.reduce((s, m) => s + (m.costPrice || price * 0.4), 0) / usedBy.length;
    const q = Math.min(0.85, Math.max(0.5, (price - cost) / price));

    // trend: last 2 same-weekdays vs the 2 before, clipped
    const t = weekly.map((w) => w.reduce((a, b) => a + b, 0));
    const trend = t.length >= 4 ? Math.min(1.2, Math.max(0.85, ((t[2] + t[3]) / 2) / Math.max(1, (t[0] + t[1]) / 2))) : 1;

    // leftovers teach: half of the average leftover on recent same weekdays comes off
    const lefts = sameDow.map((k) => closeOf.get(k)?.leftovers?.[comp.id]).filter((x): x is number => typeof x === 'number');
    const leftoverAdj = lefts.length ? Math.round((lefts.reduce((a, b) => a + b, 0) / lefts.length) * 0.5) : 0;

    const total = Math.max(0, Math.round(quantile(totals, q) * trend * factor - leftoverAdj));
    const curveSum = hourly.reduce((a, b) => a + b, 0) || 1;
    const scale = total / curveSum;

    // batches: busy sessions split by quiet hours, then by hold time
    const peak = Math.max(...hourly);
    const busy = (h: number) => hourly[h] >= Math.max(0.5, peak * 0.25);
    // fried 15 min before the window starts, so (lead + window) must stay within the safe hold time
    const holdH = Math.max(1, Math.floor((Math.min(comp.holdMin, 120) - 15) / 60));
    const batches: FcBatch[] = [];
    let h = OPEN_H;
    while (h <= CLOSE_H) {
      if (!busy(h)) { h++; continue; }
      const start = h;
      let end = h;
      while (end + 1 <= CLOSE_H && busy(end + 1) && end + 1 - start < holdH) end++;
      let qty = 0;
      for (let k = start; k <= end; k++) qty += hourly[k] * scale;
      const startMin = start * 60 - 15;
      if (qty >= 1) batches.push({ at: hhmm(Math.floor(startMin / 60), startMin % 60), qty: Math.ceil(qty), untilHour: end + 1 });
      h = end + 1;
    }
    // tiny batches merge into the one before (not worth heating oil for)
    const merged: FcBatch[] = [];
    for (const b of batches) {
      const prev = merged[merged.length - 1];
      if (prev && b.qty < comp.batchSize * 0.3) { prev.qty += b.qty; prev.untilHour = b.untilHour; } else merged.push({ ...b });
    }
    // quiet-hour demand is spread over the batches in proportion (not dumped on the last one)
    const sum = merged.reduce((a, b) => a + b.qty, 0);
    if (merged.length && sum > 0 && sum !== total) {
      merged.forEach((b) => { b.qty = Math.max(1, Math.round((b.qty * total) / sum)); });
      const diff = total - merged.reduce((a, b) => a + b.qty, 0);
      const big = merged.reduce((m, b) => (b.qty > m.qty ? b : m), merged[0]);
      big.qty = Math.max(1, big.qty + diff);
    }

    results.push({
      componentId: comp.id, name: comp.name, unit: comp.unit, station: comp.station, total, batches: merged,
      hourly: hourly.map((x) => Math.round(x * scale * 10) / 10),
      basis: { weeks: sameDow.length, censoredDays, leftoverAdj, quantile: Math.round(q * 100) / 100, trend: Math.round(trend * 100) / 100 },
    });
  }
  return { learning: false, daysOfHistory, components: results };
}

/** How many to keep ready right now for the next 15 minutes. */
export function keepReadyNow(f: FcResult, now: Date = new Date()): number {
  const p = istParts(now);
  return Math.ceil((f.hourly[p.h] || 0) / 4);
}

export const DAYCLOSE_KEY = (v: string) => `ou_dayclose_prep_${v}`;
