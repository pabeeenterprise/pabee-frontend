import { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '@clerk/react';
import toast from 'react-hot-toast';
import {
  toDateKey,
  diffDays,
  isIsoDate,
  fullShortDate,
  fmtInr,
  fmtNum,
  fmtSigned,
  fmtUnit,
  resolveDateRange,
  exportAnalyticsExcel,
} from './analytics/formatters';
import {
  normalizeOrder,
  normalizeCheckin,
  normalizeExpense,
  computeAnalyticsReport,
} from './analytics/analyticsEngine';
import {
  CARD_CLASS,
  TD_CLASS,
  TD_RIGHT,
  DeltaBadge,
  KpiCard,
  SectionCard,
  ActionCard,
  BarList,
  DataTable,
  EmptyNote,
  DailyRevenueChart,
  RushHourHeatmap,
} from './analytics/Charts';
import type {
  CompareKey,
  DishVerdict,
  FilterState,
  NormalizedCheckin,
  NormalizedExpense,
  NormalizedOrder,
  PresetKey,
  RawInventoryItem,
  RawMenuItem,
  RawRecipeEntry,
  StockStatus,
} from './analytics/types';

const INITIAL_DAYS = 60;
const MAX_DAYS = 365;

const VERDICT_CLASS: Record<DishVerdict, string> = {
  Star: 'ou-tag-star',
  'Crowd-puller': 'ou-tag-crowd',
  'Hidden gem': 'ou-tag-gem',
  Weak: 'ou-tag-weak',
};

const STOCK_CLASS: Record<StockStatus, string> = {
  'Low now': 'ou-tag-weak',
  'Restock now': 'ou-tag-weak',
  'Restock soon': 'ou-tag-gem',
  OK: 'ou-tag-star',
  'Not in a recipe': 'ou-tag-muted',
};

const SERIES_COLORS = ['var(--ou-accent)', 'var(--ou-blue)', 'var(--ou-good)'];

const INPUT_CLASS =
  'min-h-[38px] px-3 rounded-xl bg-[#26231F] border border-[#3A352E] text-[#F5F0E8] text-xs font-semibold outline-none focus:border-[#E5B35C]';

const ANALYTICS_CSS = `
.ou-a {
  --ou-accent: #E5B35C; --ou-accent-soft: rgba(229,179,92,.16); --ou-on-accent: #1A1206;
  --ou-good: #5CC97B; --ou-bad: #F0857A; --ou-warn: #E5B35C; --ou-blue: #7FB0F0;
  --ou-grid: #2C2823; --ou-muted: #6E665A; --ou-axis: #9A9184; --ou-ink: #F5F0E8;
  --ou-tip-bg: #26231F; --ou-tip-line: #3A352E;
}
[data-vendor-theme="light"] .ou-a {
  --ou-accent: #C48A1E; --ou-accent-soft: rgba(196,138,30,.14); --ou-on-accent: #FFFFFF;
  --ou-good: #146C31; --ou-bad: #B42318; --ou-warn: #8A5A00; --ou-blue: #1D4ED8;
  --ou-grid: #EFE7DA; --ou-muted: #B9AF9F; --ou-axis: #7A7266; --ou-ink: #1C1A17;
  --ou-tip-bg: #FFFFFF; --ou-tip-line: #E7DED0;
}
.ou-a .ou-good { color: var(--ou-good); }
.ou-a .ou-bad { color: var(--ou-bad); }
.ou-a .ou-warn { color: var(--ou-warn); }
.ou-a .ou-act b { font-weight: 700; }
.ou-a .ou-act b:not(.ou-good):not(.ou-bad) { color: var(--ou-ink); }
.ou-a .ou-axis { fill: var(--ou-axis); font-size: 11px; font-family: inherit; }
.ou-a .ou-tip {
  background: var(--ou-tip-bg); border: 1px solid var(--ou-tip-line); border-radius: 10px;
  padding: 8px 10px; font-size: 11px; line-height: 1.45; white-space: nowrap;
  box-shadow: 0 6px 20px rgba(0,0,0,.25); z-index: 5; color: var(--ou-ink);
}
.ou-a .ou-tip-sub { color: var(--ou-axis); }
.ou-a .ou-tag { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 10.5px; font-weight: 700; border: 1px solid currentColor; }
.ou-a .ou-tag-star { color: var(--ou-good); }
.ou-a .ou-tag-crowd { color: var(--ou-blue); }
.ou-a .ou-tag-gem { color: var(--ou-warn); }
.ou-a .ou-tag-weak { color: var(--ou-bad); }
.ou-a .ou-tag-muted { color: var(--ou-axis); }
.ou-a input[type="date"] { color-scheme: dark; }
[data-vendor-theme="light"] .ou-a input[type="date"] { color-scheme: light; }
`;

export default function Analytics({ vendorId }: { vendorId: string }) {
  const { getToken } = useAuth();
  const API_URL = import.meta.env.VITE_API_URL || 'https://pabee-backend-asia.onrender.com';
  const todayIso = useMemo(() => toDateKey(new Date()), []);

  const [filters, setFilters] = useState<FilterState>({
    preset: '7',
    start: '',
    end: '',
    compare: 'prev',
    cstart: '',
  });

  const [orders, setOrders] = useState<NormalizedOrder[]>([]);
  const [checkins, setCheckins] = useState<NormalizedCheckin[]>([]);
  const [expenses, setExpenses] = useState<NormalizedExpense[]>([]);
  const [checkinOk, setCheckinOk] = useState(true);
  const [expensesOk, setExpensesOk] = useState(true);

  const [loadedDays, setLoadedDays] = useState(0);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [isExporting, setIsExporting] = useState(false);

  const [menuItems, setMenuItems] = useState<RawMenuItem[]>([]);
  const [inventory, setInventory] = useState<RawInventoryItem[]>([]);
  const [recipesByMenuId, setRecipesByMenuId] = useState<Record<string, RawRecipeEntry[]>>({});
  const [costsOk, setCostsOk] = useState(true);

  const dataMinIso = useMemo(() => {
    let min = todayIso;
    for (const o of orders) {
      if (o.date < min) min = o.date;
    }
    return min;
  }, [orders, todayIso]);

  const win = useMemo(
    () => resolveDateRange(filters, todayIso, dataMinIso),
    [filters, todayIso, dataMinIso]
  );

  const neededDays = useMemo(() => {
    if (filters.preset === 'all') return MAX_DAYS;
    const earliest = win.prevStart < win.curStart ? win.prevStart : win.curStart;
    return Math.min(MAX_DAYS, Math.max(INITIAL_DAYS, diffDays(earliest, todayIso) + 1));
  }, [filters.preset, win.prevStart, win.curStart, todayIso]);

  // 1. Fetch sales, check-ins, and galla expenses in parallel
  const loadTimeSeries = useCallback(
    async (daysToLoad: number, signal: AbortSignal) => {
      setIsRefreshing(true);
      setLoadFailed(false);
      try {
        const token = await getToken();
        const opts: RequestInit = {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
          signal,
        };

        const [salesRes, checkinRes, expRes] = await Promise.allSettled([
          fetch(`${API_URL}/api/vendors/${vendorId}/sales?days=${daysToLoad}`, opts),
          fetch(`${API_URL}/api/vendors/${vendorId}/checkin-history?days=${daysToLoad}`, opts),
          fetch(`${API_URL}/api/vendors/${vendorId}/expenses?days=${daysToLoad}`, opts),
        ]);

        if (signal.aborted) return;

        if (salesRes.status !== 'fulfilled' || !salesRes.value.ok) {
          throw new Error('Sales request failed');
        }
        const salesJson = await salesRes.value.json();
        const rawOrders = Array.isArray(salesJson) ? salesJson : salesJson.orders || [];
        setOrders(rawOrders.map(normalizeOrder).filter((x: NormalizedOrder | null): x is NormalizedOrder => x !== null));

        if (checkinRes.status === 'fulfilled' && checkinRes.value.ok) {
          const ckJson = await checkinRes.value.json();
          const rawCk = Array.isArray(ckJson) ? ckJson : ckJson.orders || [];
          setCheckins(rawCk.map(normalizeCheckin).filter((x: NormalizedCheckin | null): x is NormalizedCheckin => x !== null));
          setCheckinOk(true);
        } else {
          setCheckins([]);
          setCheckinOk(false);
        }

        if (expRes.status === 'fulfilled' && expRes.value.ok) {
          const expJson = await expRes.value.json();
          const rawExp = Array.isArray(expJson) ? expJson : expJson.expenses || expJson.expensesList || [];
          setExpenses(rawExp.map(normalizeExpense).filter((x: NormalizedExpense | null): x is NormalizedExpense => x !== null));
          setExpensesOk(true);
        } else {
          setExpenses([]);
          setExpensesOk(false);
        }

        setLoadedDays(daysToLoad);
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError' && !signal.aborted) {
          console.error('Failed to load sales analytics', err);
          setLoadFailed(true);
        }
      } finally {
        if (!signal.aborted) {
          setIsInitialLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [API_URL, vendorId, getToken]
  );

  useEffect(() => {
    if (!vendorId) return;
    if (neededDays <= loadedDays && reloadTick === 0) return;
    const controller = new AbortController();
    loadTimeSeries(Math.max(neededDays, loadedDays), controller.signal);
    return () => controller.abort();
  }, [vendorId, neededDays, loadedDays, reloadTick, loadTimeSeries]);

  // 2. Fetch Menu (with embedded recipes) + Inventory in just 2 requests
  useEffect(() => {
    if (!vendorId) return;
    let cancelled = false;

    const loadCosts = async () => {
      try {
        const token = await getToken();
        const opts: RequestInit = {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        };
        const [menuRes, invRes] = await Promise.all([
          fetch(`${API_URL}/api/vendors/${vendorId}/menu-editor`, opts),
          fetch(`${API_URL}/api/vendors/${vendorId}/inventory`, opts),
        ]);
        if (!menuRes.ok || !invRes.ok) throw new Error('Menu or inventory request failed');

        const items: RawMenuItem[] = (await menuRes.json()).items || [];
        const inv: RawInventoryItem[] = (await invRes.json()).items || [];

        const recMap: Record<string, RawRecipeEntry[]> = {};
        for (const dish of items) {
          if (Array.isArray(dish.recipes) && dish.recipes.length > 0) {
            const valid = dish.recipes
              .map((r) => ({
                inventoryItemId: r.inventoryItemId,
                quantityUsed: Number(r.quantityUsed) || 0,
              }))
              .filter((r) => r.inventoryItemId && r.quantityUsed > 0);
            if (valid.length > 0) recMap[dish.id] = valid;
          }
        }

        if (cancelled) return;
        setMenuItems(items);
        setInventory(inv);
        setRecipesByMenuId(recMap);
        setCostsOk(true);
      } catch (err) {
        console.error('Failed to load ingredient costs', err);
        if (!cancelled) setCostsOk(false);
      }
    };

    loadCosts();
    return () => {
      cancelled = true;
    };
  }, [vendorId, API_URL, getToken, reloadTick]);

  const report = useMemo(
    () =>
      computeAnalyticsReport({
        orders,
        checkins,
        expenses,
        menuItems,
        inventory,
        recipesByMenuId,
        win,
        todayIso,
      }),
    [orders, checkins, expenses, menuItems, inventory, recipesByMenuId, win, todayIso]
  );

  const handleExport = async () => {
    if (report.kpis.orders === 0) {
      toast.error('No completed orders to export for these dates');
      return;
    }
    setIsExporting(true);
    try {
      await exportAnalyticsExcel(report, win);
      toast.success('Excel report downloaded');
    } catch (err) {
      console.error('Excel export failed', err);
      toast.error('Failed to generate Excel report');
    } finally {
      setIsExporting(false);
    }
  };

  if (isInitialLoading) {
    return (
      <div className="p-8 text-center text-[#9A9184] font-semibold text-sm">
        Calculating business intelligence…
      </div>
    );
  }

  if (loadFailed && orders.length === 0) {
    return (
      <div className="p-8 text-center space-y-3">
        <p className="text-sm text-[#9A9184]">
          Sales couldn&apos;t load. Check your connection and try again.
        </p>
        <button
          type="button"
          onClick={() => setReloadTick((n) => n + 1)}
          className="min-h-[42px] px-4 rounded-full bg-[#E5B35C] text-[#1A1206] text-xs font-bold"
        >
          Try again
        </button>
      </div>
    );
  }

  const k = report.kpis;
  const ck = report.checkin;
  const vsLabel = <span>vs {win.prevLabel}</span>;
  const hasOrders = k.orders > 0;
  const setPreset = (preset: PresetKey) =>
    setFilters((f) => ({ ...f, preset, start: '', end: '' }));

  return (
    <div className="ou-a space-y-5 text-[#F5F0E8] font-sans pb-12">
      <style>{ANALYTICS_CSS}</style>

      {/* Header + Export */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#3A352E]">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold">Sales &amp; Analytics Report</h2>
            {isRefreshing && (
              <span className="text-[11px] font-semibold text-[#E5B35C] animate-pulse">
                Updating…
              </span>
            )}
          </div>
          <p className="text-xs text-[#9A9184] mt-1 leading-relaxed ou-act">
            From <b>{win.curLabel}</b> you made <b>{fmtInr(k.revenue)}</b> from{' '}
            <b>{fmtNum(k.orders)}</b> orders
            {k.direction ? (
              <>
                , <b>{k.direction}</b> <b>{fmtNum(k.absChg || 0, 1)}%</b> on{' '}
                <b>{win.prevLabel}</b>.
              </>
            ) : (
              '.'
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={handleExport}
          disabled={isExporting || isRefreshing || !hasOrders}
          className="self-start sm:self-auto min-h-[40px] px-4 rounded-full bg-[#E5B35C] text-[#1A1206] text-xs font-bold flex items-center gap-1.5 hover:opacity-90 active:scale-95 transition-all disabled:opacity-40 disabled:pointer-events-none"
        >
          <span>📥</span>
          <span>{isExporting ? 'Exporting…' : 'Export Excel'}</span>
        </button>
      </div>

      {/* Date & Comparison Filter Bar */}
      <section
        id="filters"
        aria-label="Report dates"
        className={`${CARD_CLASS} flex flex-wrap gap-x-5 gap-y-3 items-end`}
      >
        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-semibold text-[#9A9184]">Dates</span>
          <div
            className="inline-flex bg-[#26231F] border border-[#3A352E] rounded-full p-1"
            role="group"
            aria-label="Quick date ranges"
          >
            {(['7', '14', '28', 'all'] as const).map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={filters.preset === p}
                onClick={() => setPreset(p)}
                className={`min-h-[30px] px-3 rounded-full text-xs font-semibold transition-colors ${
                  filters.preset === p
                    ? 'bg-[#F5F0E8] text-[#121110]'
                    : 'text-[#9A9184] hover:text-[#F5F0E8]'
                }`}
              >
                {p === 'all' ? 'All' : `${p} days`}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold text-[#9A9184]">From</span>
            <input
              type="date"
              className={INPUT_CLASS}
              min={win.dataMin}
              max={todayIso}
              value={win.curStart}
              onChange={(e) =>
                isIsoDate(e.target.value) &&
                setFilters((f) => ({ ...f, preset: 'custom', start: e.target.value, end: win.curEnd }))
              }
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold text-[#9A9184]">To</span>
            <input
              type="date"
              className={INPUT_CLASS}
              min={win.dataMin}
              max={todayIso}
              value={win.curEnd}
              onChange={(e) =>
                isIsoDate(e.target.value) &&
                setFilters((f) => ({ ...f, preset: 'custom', start: win.curStart, end: e.target.value }))
              }
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-2 min-w-0">
          <label className="flex flex-col gap-1.5 min-w-0">
            <span className="text-[11px] font-semibold text-[#9A9184]">Compare with</span>
            <select
              className={`${INPUT_CLASS} max-w-full`}
              value={filters.compare}
              onChange={(e) => {
                const next = e.target.value as CompareKey;
                setFilters((f) => ({
                  ...f,
                  compare: next,
                  cstart: next === 'custom' ? win.prevStart : f.cstart,
                }));
              }}
            >
              <option value="prev">Previous period (same length)</option>
              <option value="week">Same dates, one week earlier</option>
              <option value="month">Same dates, four weeks earlier</option>
              <option value="custom">Pick a start date</option>
            </select>
          </label>

          {filters.compare === 'custom' && (
            <label className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold text-[#9A9184]">Compare from</span>
              <input
                type="date"
                className={INPUT_CLASS}
                max={todayIso}
                value={win.prevStart}
                onChange={(e) =>
                  isIsoDate(e.target.value) &&
                  setFilters((f) => ({ ...f, compare: 'custom', cstart: e.target.value }))
                }
              />
            </label>
          )}
        </div>

        <p className="basis-full text-xs text-[#9A9184] leading-relaxed ou-act">
          Comparing <b>{win.curLabel}</b> (<b>{win.days}</b> days) with <b>{win.prevLabel}</b>.
        </p>

        {win.prevPartial && (
          <p className="basis-full text-xs ou-warn leading-relaxed">
            Your comparison dates start before your first order on {fullShortDate(win.dataMin, false)}, so changes may look larger than usual.
          </p>
        )}
        {win.overlap && (
          <p className="basis-full text-xs ou-warn leading-relaxed">
            Your comparison dates overlap the selected period, so the same days are counted on both sides.
          </p>
        )}
      </section>

      {!hasOrders ? (
        <div className={`${CARD_CLASS} text-center py-8`}>
          <p className="text-sm font-semibold">No orders between {win.curLabel}.</p>
          <p className="text-xs text-[#9A9184] mt-1">Pick other dates above to see your report.</p>
        </div>
      ) : (
        <div className={`space-y-5 transition-opacity ${isRefreshing ? 'opacity-60' : 'opacity-100'}`}>
          {/* 9 Headline KPIs */}
          <div id="headline" className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <KpiCard label="Revenue" value={fmtInr(k.revenue)}>
              <DeltaBadge value={k.revenueChg} /> {vsLabel}
            </KpiCard>
            <KpiCard label="Orders served" value={fmtNum(k.orders)}>
              <DeltaBadge value={k.ordersChg} /> {vsLabel}
            </KpiCard>
            <KpiCard label="Average bill" value={fmtInr(k.avgBill)}>
              <DeltaBadge value={k.avgBillChg} /> {vsLabel}
            </KpiCard>
            <KpiCard label="Repeat customers" value={`${k.repeatPct.toFixed(1)}%`}>
              <b>{fmtNum(k.repeatCustomers)}</b> of <b>{fmtNum(k.customers)}</b> known customers came back ·{' '}
              <DeltaBadge value={k.repeatChgPts} unit="pts" />
            </KpiCard>
            <KpiCard label="Cancelled orders" value={fmtNum(k.cancelled)}>
              <b>{k.cancelledPct.toFixed(1)}%</b> of orders ·{' '}
              <b className="ou-bad">{fmtInr(k.cancelledValue)}</b> in lost sales
            </KpiCard>
            <KpiCard label="Discounts given" value={fmtInr(k.discount)}>
              Packing fees collected: <b>{fmtInr(k.packing)}</b>
            </KpiCard>
            <KpiCard label="Sales after expenses" value={expensesOk ? fmtInr(report.profit.after) : '—'}>
              {expensesOk ? (
                <>
                  <DeltaBadge value={report.profit.afterChg} /> · <b>{fmtInr(report.profit.expenses)}</b> spent from the galla
                </>
              ) : (
                'Galla expenses unavailable'
              )}
            </KpiCard>
            <KpiCard
              label="Food cost"
              value={costsOk && report.food.coverage > 0 ? `${report.food.pct.toFixed(1)}%` : '—'}
            >
              {costsOk && report.food.coverage > 0 ? (
                <>
                  <b>{fmtInr(report.food.cost)}</b> on ingredients ·{' '}
                  <DeltaBadge value={report.food.chgPts} goodWhen="down" unit="pts" />
                  <br />
                  <b>{fmtInr(report.food.profit)}</b> left after ingredients
                </>
              ) : costsOk ? (
                'Add recipes in Menu & Stock to see this'
              ) : (
                'Ingredient costs unavailable'
              )}
            </KpiCard>
            <KpiCard label="Extra sales from check-ins" value={checkinOk ? fmtInr(ck.extra) : '—'}>
              {checkinOk ? (
                <>
                  <DeltaBadge value={ck.extraChg} /> {vsLabel}
                </>
              ) : (
                'Check-in history unavailable'
              )}
            </KpiCard>
          </div>

          {/* What To Do This Week */}
          <section id="actions">
            <h3 className="text-base font-bold">What to do this week</h3>
            <p className="text-xs text-[#9A9184] mt-0.5 mb-3">
              Worked out from your own sales. Each one is a small change you can make today.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {report.peaks && (
                <>
                  <ActionCard icon="🔥" title="Get ready for the rush">
                    Your busiest hour is <b>{report.peaks.peakDay}</b> <b>{report.peaks.peakHour}</b>, at about{' '}
                    <b>{fmtNum(report.peaks.peakAvg, 1)}</b> orders. Put extra hands on and finish prep before it starts.
                  </ActionCard>
                  <ActionCard icon="🕒" title="Fill the quiet hour">
                    <b>{report.peaks.slowHour}</b> is your slowest hour, about{' '}
                    <b>{fmtNum(report.peaks.slowAvg, 1)}</b> orders a day. A quick combo offer for just this hour costs you little.
                  </ActionCard>
                  <ActionCard icon="📅" title="Lift your weakest day">
                    <b>{report.peaks.bestDay}</b> bring in about <b>{fmtInr(report.peaks.bestRev)}</b>, but{' '}
                    <b>{report.peaks.worstDay}</b> only <b>{fmtInr(report.peaks.worstRev)}</b>. Try a deal that runs only on that day.
                  </ActionCard>
                </>
              )}

              {report.gem && (
                <ActionCard icon="💎" title="Promote a hidden gem">
                  <b>{report.gem.dish}</b>{' '}
                  {report.gem.profitPerPlate !== null ? (
                    <>earns <b>{fmtInr(report.gem.profitPerPlate)}</b> a plate</>
                  ) : (
                    <>sells at <b>{fmtInr(report.gem.price)}</b></>
                  )}{' '}
                  but only about <b>{fmtNum(report.gem.perDay, 1)}</b> plates a day. Feature it in your offer strip or Table Check-in offer.
                </ActionCard>
              )}

              {report.weak && (
                <ActionCard icon="✂️" title="Rethink your weakest dish">
                  <b>{report.weak.dish}</b> sold just <b>{fmtNum(report.weak.qty)}</b> plates
                  {report.weak.profit !== null ? (
                    <> and earned <b>{fmtInr(report.weak.profit)}</b> after ingredients</>
                  ) : (
                    <> (<b>{fmtInr(report.weak.revenue)}</b>)</>
                  )}
                  . Change it, bundle it, or drop it to simplify prep.
                </ActionCard>
              )}

              {report.restock.length > 0 && (
                <ActionCard icon="🧺" title="Restock these first">
                  {report.restock.map((item, idx) => (
                    <span key={item.id}>
                      {idx > 0 && (idx === report.restock.length - 1 ? ' and ' : ', ')}
                      <b>{item.name}</b>{' '}
                      {item.status === 'Low now' ? (
                        'is already below its alert level'
                      ) : (
                        <>runs out in about <b>{fmtNum(item.daysLeft || 0, 1)}</b> days</>
                      )}
                    </span>
                  ))}
                  . Top them up in Menu &amp; Stock before your next rush.
                </ActionCard>
              )}

              {report.costly && (
                <ActionCard icon="🧮" title="Watch your costliest dish">
                  <b>{report.costly.dish}</b> costs <b>{fmtInr(report.costly.cost || 0)}</b> to make,{' '}
                  <b>{(report.costly.foodCostPct || 0).toFixed(1)}%</b> of its{' '}
                  <b>{fmtInr(report.costly.price)}</b> price. Check portion sizes or menu pricing.
                </ActionCard>
              )}

              {report.up && report.down && (
                <ActionCard icon="📈" title="Stock for what's trending">
                  <b>{report.up.dish}</b> is up <DeltaBadge value={report.up.qtyChg} /> in plates sold, while{' '}
                  <b>{report.down.dish}</b> is <DeltaBadge value={report.down.qtyChg} />. Adjust tomorrow&apos;s raw-material order.
                </ActionCard>
              )}

              {checkinOk && ck.served > 0 && (
                <ActionCard icon="🛎️" title="Check on more tables">
                  <b>{fmtNum(ck.missed)}</b> served orders got no check-in. At your{' '}
                  <b>{ck.reorderPct.toFixed(1)}%</b> reorder rate, that&apos;s about{' '}
                  <b>{fmtInr(ck.missedValue)}</b> in extra sales left on the table.
                </ActionCard>
              )}

              {checkinOk && report.tip && (
                <ActionCard icon="⏱️" title="Time your check-ins">
                  Orders checked on <b>{report.tip.bucket}</b> after serving reordered most often (
                  <b>{report.tip.rate.toFixed(1)}%</b>). Set the highlight timer to <b>{report.tip.setting}</b> minutes in Table Check-in settings.
                </ActionCard>
              )}

              {report.winback.length > 0 && (
                <ActionCard icon="👋" title="Win back lost regulars">
                  <b>{fmtNum(report.winback.length)}</b> regulars haven&apos;t ordered in over two weeks. Reach out from the win-back list below.
                </ActionCard>
              )}

              <ActionCard icon="💵" title="Check the galla">
                <b>{fmtInr(k.cash)}</b> came in as cash this period. Match it against your day-close counts in Cash / Galla so nothing goes missing.
              </ActionCard>

              <ActionCard icon="⚠️" title="Cut cancellations">
                <b>{fmtNum(k.cancelled)}</b> orders were cancelled. Check whether dishes ran out or wait times spiked, and mark items out of stock sooner.
              </ActionCard>
            </div>
          </section>

          {/* Daily Sales Line Chart */}
          <SectionCard
            id="trend"
            title="Daily sales"
            sub="Revenue each day, laid over the matching day of your comparison dates."
          >
            <div className="flex flex-wrap gap-4 text-[11px] text-[#9A9184] mb-2">
              <span className="flex items-center gap-1.5">
                <i className="inline-block w-3.5 h-[3px] rounded" style={{ background: 'var(--ou-accent)' }} />
                This period
              </span>
              <span className="flex items-center gap-1.5">
                <i className="inline-block w-3.5 border-t-2 border-dashed" style={{ borderColor: 'var(--ou-muted)' }} />
                Comparison dates
              </span>
            </div>
            <DailyRevenueChart rows={report.daily} />
          </SectionCard>

          {/* Rush-Hour Heatmap */}
          <SectionCard
            id="rush"
            title="When customers come"
            sub="Average orders in each hour, by day of the week. Darker means busier. Use it to plan staff shifts and prep times."
          >
            <RushHourHeatmap rows={report.heat} hours={report.hours} />
          </SectionCard>

          {/* Menu Performance */}
          <SectionCard
            id="menu"
            title="Menu performance"
            sub={
              <>
                Every dish, ranked by the money it brought in. Cost per plate comes from each dish&apos;s recipe and your ingredient costs in Menu &amp; Stock.
                {report.uncosted > 0 && (
                  <>
                    {' '}
                    {fmtNum(report.uncosted)} {report.uncosted === 1 ? 'dish has' : 'dishes have'} no recipe or cost price, so profit isn&apos;t shown and the verdict uses price.
                  </>
                )}
              </>
            }
          >
            {report.menu.length === 0 ? (
              <EmptyNote>No dishes sold between {win.curLabel}.</EmptyNote>
            ) : (
              <DataTable
                minWidth={900}
                head={[
                  { label: 'Dish' },
                  { label: 'Plates sold', right: true },
                  { label: 'Per day', right: true },
                  { label: 'Revenue', right: true },
                  { label: 'Cost / plate', right: true },
                  { label: 'Profit / plate', right: true },
                  { label: 'Profit', right: true },
                  { label: 'Food cost', right: true },
                  { label: 'Plates vs before', right: true },
                  { label: 'Verdict' },
                ]}
              >
                {report.menu.map((d) => (
                  <tr key={d.dish}>
                    <td className={TD_CLASS}>{d.dish}</td>
                    <td className={TD_RIGHT}>{fmtNum(d.qty)}</td>
                    <td className={TD_RIGHT}>{fmtNum(d.perDay, 1)}</td>
                    <td
                      className={TD_RIGHT}
                      style={{
                        background: `linear-gradient(to left, var(--ou-accent-soft) ${(d.revenue / (report.menu[0].revenue || 1)) * 100}%, transparent 0)`,
                      }}
                    >
                      {fmtInr(d.revenue)}
                    </td>
                    <td className={TD_RIGHT} title={d.costSource ? `From ${d.costSource.toLowerCase()}` : undefined}>
                      {d.cost !== null ? fmtInr(d.cost) : <span className="text-[#9A9184]">No recipe</span>}
                    </td>
                    <td className={TD_RIGHT}>{d.profitPerPlate !== null ? fmtInr(d.profitPerPlate) : '—'}</td>
                    <td className={TD_RIGHT}>{d.profit !== null ? fmtInr(d.profit) : '—'}</td>
                    <td className={TD_RIGHT}>{d.foodCostPct !== null ? `${d.foodCostPct.toFixed(1)}%` : '—'}</td>
                    <td className={TD_RIGHT}>{d.qtyChg === null ? 'New' : <DeltaBadge value={d.qtyChg} />}</td>
                    <td className={TD_CLASS}>
                      <span className={`ou-tag ${VERDICT_CLASS[d.verdict]}`}>{d.verdict}</span>
                    </td>
                  </tr>
                ))}
              </DataTable>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 mt-4 text-[11px] text-[#9A9184] leading-relaxed">
              <p><span className="ou-tag ou-tag-star">Star</span> Sells a lot and earns well per plate. Keep it consistent and never let it run out.</p>
              <p><span className="ou-tag ou-tag-crowd">Crowd-puller</span> Popular but earns little per plate. Pair it in a combo, or try a small price rise.</p>
              <p><span className="ou-tag ou-tag-gem">Hidden gem</span> Earns well per plate but gets few orders. Feature it more prominently.</p>
              <p><span className="ou-tag ou-tag-weak">Weak</span> Earns little and is rarely ordered. Rework it or remove it to simplify prep.</p>
            </div>
          </SectionCard>

          {/* Ingredients */}
          <SectionCard
            id="ingredients"
            title="Ingredients"
            sub={
              <span className="ou-act">
                How much of each ingredient your sales used, what it cost, and how long current stock will last at the pace of the last 14 days.
                {report.ingredientCost > 0 && (
                  <> Ingredients used between {win.curLabel} cost <b>{fmtInr(report.ingredientCost)}</b>.</>
                )}
              </span>
            }
          >
            {!costsOk ? (
              <EmptyNote>Ingredient stock couldn&apos;t load. Open Menu &amp; Stock to check it.</EmptyNote>
            ) : report.ingredients.length === 0 ? (
              <EmptyNote>No ingredients yet. Add them in Menu &amp; Stock, then add a recipe to each dish.</EmptyNote>
            ) : (
              <>
                <DataTable
                  minWidth={720}
                  head={[
                    { label: 'Ingredient' },
                    { label: 'Used', right: true },
                    { label: 'Per day', right: true },
                    { label: 'Used vs before', right: true },
                    { label: 'Cost', right: true },
                    { label: 'In stock', right: true },
                    { label: 'Days left', right: true },
                    { label: 'Status' },
                  ]}
                >
                  {report.ingredients.map((i) => (
                    <tr key={i.id}>
                      <td className={TD_CLASS}>{i.name}</td>
                      <td className={TD_RIGHT}>{i.used ? fmtUnit(i.used, i.unit) : '—'}</td>
                      <td className={TD_RIGHT}>{i.used ? fmtUnit(i.perDay, i.unit) : '—'}</td>
                      <td className={TD_RIGHT}>{fmtSigned(i.usedChg)}</td>
                      <td className={TD_RIGHT}>{i.cost ? fmtInr(i.cost) : '—'}</td>
                      <td className={TD_RIGHT}>{fmtUnit(i.stock, i.unit)}</td>
                      <td className={`${TD_RIGHT} ${i.daysLeft !== null && i.daysLeft < 4 ? 'ou-bad' : ''}`}>
                        {i.daysLeft !== null ? fmtNum(i.daysLeft, 1) : '—'}
                      </td>
                      <td className={TD_CLASS}>
                        <span className={`ou-tag ${STOCK_CLASS[i.status]}`}>{i.status}</span>
                      </td>
                    </tr>
                  ))}
                </DataTable>
                <p className="text-[11px] text-[#9A9184] mt-3 leading-relaxed">
                  Usage is plates sold × each recipe, so wastage, spills, staff meals, and larger scoops aren&apos;t counted. Real usage is usually slightly higher.
                </p>
              </>
            )}
          </SectionCard>

          {/* Table Check-in Results (Honest labels matching real push & visit tracking) */}
          <SectionCard
            id="checkin"
            title="Table check-in results"
            sub={
              checkinOk && ck.served > 0 ? (
                <span className="ou-act">
                  What happened after your staff sent served guests a reminder or offer. Check-ins added{' '}
                  <b>{ck.lift.toFixed(1)}%</b> on top of served sales this period.
                </span>
              ) : (
                'What happened after your staff sent served guests a reminder or offer.'
              )
            }
          >
            {!checkinOk ? (
              <EmptyNote>Check-in history couldn&apos;t load for these dates.</EmptyNote>
            ) : ck.served === 0 ? (
              <EmptyNote>No orders were served between {win.curLabel}.</EmptyNote>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    {
                      label: 'Orders checked on',
                      val: fmtNum(ck.nudged),
                      sub: (
                        <>
                          <b>{ck.nudgedPct.toFixed(1)}%</b> of <b>{fmtNum(ck.served)}</b> served orders
                        </>
                      ),
                    },
                    {
                      label: 'Marked visited',
                      val: `${ck.visitedPct.toFixed(1)}%`,
                      sub: <><b>{fmtNum(ck.visited)}</b> orders</>,
                    },
                    {
                      label: 'Ordered again',
                      val: `${ck.reorderPct.toFixed(1)}%`,
                      sub: (
                        <>
                          <b>{fmtNum(ck.reordered)}</b> orders · <DeltaBadge value={ck.reorderPts} unit="pts" />
                        </>
                      ),
                    },
                    {
                      label: 'Extra per reorder',
                      val: fmtInr(ck.avgExtra),
                      sub: <><b>{fmtInr(ck.extra)}</b> in total</>,
                    },
                  ].map((item) => (
                    <div key={item.label} className="border-l-2 border-[#3A352E] pl-3 min-w-0">
                      <div className="text-xs font-semibold text-[#9A9184]">{item.label}</div>
                      <div className="text-xl font-black tabular-nums mt-0.5">{item.val}</div>
                      <div className="text-[11px] text-[#9A9184] mt-0.5 ou-act">{item.sub}</div>
                    </div>
                  ))}
                </div>

                <h4 className="text-sm font-bold mt-5 mb-2">From served to ordered again</h4>
                <BarList
                  rows={report.funnel.map((f) => ({
                    key: f.step,
                    width: f.share,
                    color: 'var(--ou-accent)',
                    value: (
                      <>
                        <b>{fmtNum(f.tables)}</b> orders · {f.share.toFixed(1)}% of served
                      </>
                    ),
                  }))}
                />

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mt-5">
                  <div>
                    <h4 className="text-sm font-bold mb-2">Reminder or offer?</h4>
                    <DataTable
                      head={[
                        { label: 'Sent' },
                        { label: 'Orders', right: true },
                        { label: 'Ordered again', right: true },
                        { label: 'Extra / reorder', right: true },
                        { label: 'Extra sales', right: true },
                      ]}
                    >
                      {report.types.map((t) => (
                        <tr key={t.nudge}>
                          <td className={TD_CLASS}>{t.nudge}</td>
                          <td className={TD_RIGHT}>{fmtNum(t.sent)}</td>
                          <td className={TD_RIGHT}>{t.reorderPct.toFixed(1)}%</td>
                          <td className={TD_RIGHT}>{fmtInr(t.avgExtra)}</td>
                          <td className={TD_RIGHT}>{fmtInr(t.extra)}</td>
                        </tr>
                      ))}
                    </DataTable>
                  </div>

                  <div>
                    <h4 className="text-sm font-bold mb-2">Push alerts vs live tracker only</h4>
                    <DataTable
                      head={[
                        { label: 'Channel' },
                        { label: 'Orders', right: true },
                        { label: 'Marked visited', right: true },
                        { label: 'Ordered again', right: true },
                      ]}
                    >
                      {report.via.map((v) => (
                        <tr key={v.via}>
                          <td className={TD_CLASS}>{v.via}</td>
                          <td className={TD_RIGHT}>{fmtNum(v.sent)}</td>
                          <td className={TD_RIGHT}>{v.visitedPct.toFixed(1)}%</td>
                          <td className={TD_RIGHT}>{v.reorderPct.toFixed(1)}%</td>
                        </tr>
                      ))}
                    </DataTable>
                  </div>
                </div>

                <h4 className="text-sm font-bold mt-5 mb-0.5">Best time to check on a table</h4>
                <p className="text-xs text-[#9A9184] mb-3">
                  Share of checked-on orders that reordered, by how long after serving the check-in went out.
                </p>
                <BarList
                  rows={(() => {
                    const maxRate = Math.max(1, ...report.timing.map((t) => t.reorderPct));
                    return report.timing.map((t) => ({
                      key: t.bucket,
                      width: (t.reorderPct / maxRate) * 100,
                      best: t.best,
                      color: t.best ? 'var(--ou-good)' : 'var(--ou-accent)',
                      value: (
                        <>
                          <b>{t.reorderPct.toFixed(1)}%</b> ordered again · {fmtNum(t.sent)} orders
                        </>
                      ),
                    }));
                  })()}
                />
              </>
            )}
          </SectionCard>

          {/* Payments & Channels */}
          <div id="money" className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <SectionCard id="payments" title="How customers paid" sub="Share of revenue by payment method.">
              <BarList
                rows={report.payments.map((p, idx) => ({
                  key: p.mode,
                  width: p.share,
                  color: SERIES_COLORS[idx % SERIES_COLORS.length],
                  value: (
                    <>
                      <b>{p.share.toFixed(1)}%</b> · {fmtInr(p.revenue)} from {fmtNum(p.orders)} orders
                    </>
                  ),
                }))}
              />
            </SectionCard>

            <SectionCard
              id="channels"
              title="Where orders came from"
              sub="Share of orders by channel, with the average bill for each."
            >
              <BarList
                rows={report.channels.map((c, idx) => ({
                  key: c.channel,
                  width: c.share,
                  color: SERIES_COLORS[idx % SERIES_COLORS.length],
                  value: (
                    <>
                      <b>{c.share.toFixed(1)}%</b> of orders · avg bill {fmtInr(c.avgBill)}
                    </>
                  ),
                }))}
              />
            </SectionCard>
          </div>

          {/* Promos & Regulars */}
          <div id="people" className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <SectionCard
              id="promos"
              title="Did your offers pay off?"
              sub="Orders using each promo code, against orders with none."
            >
              <DataTable
                head={[
                  { label: 'Code' },
                  { label: 'Orders', right: true },
                  { label: 'Avg bill', right: true },
                  { label: 'Discount given', right: true },
                ]}
              >
                {report.promos.map((p) => (
                  <tr key={p.code}>
                    <td className={TD_CLASS}>{p.code}</td>
                    <td className={TD_RIGHT}>{fmtNum(p.uses)}</td>
                    <td className={TD_RIGHT}>{fmtInr(p.avgBill)}</td>
                    <td className={TD_RIGHT}>{fmtInr(p.discount)}</td>
                  </tr>
                ))}
              </DataTable>
            </SectionCard>

            <SectionCard
              id="regulars"
              title="Your regulars"
              sub="Customers who ordered most often. A thank-you or a free chai keeps them coming."
            >
              {report.regulars.length === 0 ? (
                <EmptyNote>No customers with a phone number in these dates.</EmptyNote>
              ) : (
                <DataTable
                  head={[
                    { label: 'Customer' },
                    { label: 'Orders', right: true },
                    { label: 'Spent', right: true },
                    { label: 'Last order' },
                  ]}
                >
                  {report.regulars.map((r) => (
                    <tr key={r.id}>
                      <td className={TD_CLASS}>{r.name}</td>
                      <td className={TD_RIGHT}>{fmtNum(r.visits)}</td>
                      <td className={TD_RIGHT}>{fmtInr(r.spent)}</td>
                      <td className={TD_CLASS}>{fullShortDate(r.last)}</td>
                    </tr>
                  ))}
                </DataTable>
              )}
            </SectionCard>
          </div>

          {/* Galla Expenses & Win-back */}
          <div id="cash-people" className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <SectionCard
              id="spend"
              title="Where the galla cash went"
              sub="Cash taken from the galla for expenses this period, by category."
            >
              {!expensesOk ? (
                <EmptyNote>Galla expenses couldn&apos;t load for these dates.</EmptyNote>
              ) : report.expenseCats.length === 0 ? (
                <EmptyNote>No cash was taken from the galla between {win.curLabel}.</EmptyNote>
              ) : (
                <BarList
                  rows={(() => {
                    const maxAmt = Math.max(1, ...report.expenseCats.map((e) => e.amount));
                    return report.expenseCats.map((e) => ({
                      key: e.label,
                      width: (e.amount / maxAmt) * 100,
                      color: 'var(--ou-accent)',
                      value: (
                        <>
                          <b>{fmtInr(e.amount)}</b> · {e.share.toFixed(1)}%
                        </>
                      ),
                    }));
                  })()}
                />
              )}
            </SectionCard>

            <SectionCard
              id="winback"
              title="Win-back list"
              sub="Regulars with 4 or more orders who haven't ordered in at least two weeks and twice their usual gap. Always measured up to today."
            >
              {report.winback.length === 0 ? (
                <EmptyNote>All your regulars have ordered recently.</EmptyNote>
              ) : (
                <DataTable
                  head={[
                    { label: 'Customer' },
                    { label: 'Past orders', right: true },
                    { label: 'Usually every', right: true },
                    { label: 'Days away', right: true },
                  ]}
                >
                  {report.winback.map((w) => (
                    <tr key={w.id}>
                      <td className={TD_CLASS}>{w.name}</td>
                      <td className={TD_RIGHT}>{fmtNum(w.orders)}</td>
                      <td className={TD_RIGHT}>{fmtNum(w.gap, 1)} days</td>
                      <td className={`${TD_RIGHT} ou-bad`}>{fmtNum(w.away)}</td>
                    </tr>
                  ))}
                </DataTable>
              )}
            </SectionCard>
          </div>

          {/* Methodology disclosure */}
          <details className="text-xs text-[#9A9184] leading-relaxed">
            <summary className="cursor-pointer font-semibold">How these numbers are worked out</summary>
            <div className="space-y-2 mt-2 max-w-2xl">
              <p>Revenue is the total of all completed orders, after discounts and including packing fees. Cancelled orders are tracked separately.</p>
              <p>Pick any dates up to today. Every figure is compared against the same number of days in your chosen comparison window.</p>
              <p>Repeat customers are diners identified by mobile number who ordered two or more times in the period. Walk-up counter orders without a phone number are excluded.</p>
              <p>Check-in results track served orders in the period. &ldquo;Ordered again&rdquo; counts new orders placed through the reminder or offer handoff.</p>
              <p>Sales after expenses is revenue minus galla cash expenses. It excludes off-galla costs such as rent, salaries, or bank-paid stock.</p>
              <p>Cost per plate multiplies each dish&apos;s recipe by ingredient cost per unit from Menu &amp; Stock, falling back to Cost Price when no recipe is set.</p>
              <p>Ingredient days left divides current stock by the average daily usage over the last 14 days.</p>
            </div>
          </details>
        </div>
      )}
    </div>
  );
}