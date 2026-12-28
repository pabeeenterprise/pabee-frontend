// finalX — Smart kitchen batch screen (Ylist #7).
// One screen with station tabs (Fryer / Tawa / Chai). Cooks see TOTALS to make, not tickets.
// "Batch done" hands pieces to the oldest tokens first (FIFO); extra pieces go to "ready stock".
// A token is ready only when every station in it is done. Notes stay visible as chips.
// Hold alerts warn the cook — they never throw food away by themselves.
import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import type { Order } from './LiveOrders';
import { apiFetch, istDayKey, logAction, readJSON, writeJSON } from '../utils/ylistCore';
import { splitNameAndNote } from '../utils/orderNote';

type Station = 'fryer' | 'tawa' | 'chai';
const STATIONS: { id: Station; label: string; icon: string }[] = [
  { id: 'fryer', label: 'Fryer', icon: '🍳' },
  { id: 'tawa', label: 'Tawa', icon: '🥘' },
  { id: 'chai', label: 'Chai', icon: '☕' },
];

export function stationOfItem(name: string, station?: string): Station | 'none' {
  if (station === 'fryer' || station === 'tawa' || station === 'chai' || station === 'none') return station as Station | 'none';
  if (/chai|tea|coffee|lassi|juice|shake|milk/i.test(name)) return 'chai';
  if (/vada|samosa|bhaji|bhajji|pakoda|pakora|fries/i.test(name) && !/pav bhaji/i.test(name)) return 'fryer';
  return 'tawa';
}

interface StockLot { qty: number; at: number }
type Alloc = Record<string, Record<string, number>>; // orderId → itemName → qty handed

interface Props {
  vendorId: string;
  orders: Order[];
  paidIds: Record<string, boolean>;
  onReady: (order: Order, isPaid: boolean) => void;
  keepTargets?: Record<string, { name: string; qty: number; holdMin: number }>; // by dish name (lower)
}

const ALLOC_KEY = (v: string) => `ou_station_alloc_${v}`;
// ready stock belongs to ONE day: yesterday's fried vada is never offered again
const STOCK_KEY = (v: string) => `ou_ready_stock_${v}_${istDayKey()}`;

// an order note only pulls items out of the batch at the station it is about
const NOTE_FOR: Record<Station, RegExp> = {
  chai: /sugar|cheeni|shakkar|sakhar|kadak|strong|milk|doodh|light|less tea|no tea|cold|ice|hot/i,
  fryer: /oil|crisp|spicy|teekha|tikha|chutney|garlic|lasun|jain|onion|kanda|pyaaz|no pav|extra|less/i,
  tawa: /oil|butter|spicy|teekha|tikha|jain|onion|kanda|pyaaz|garlic|lasun|cheese|extra|less|no /i,
};
const noteApplies = (note: string, st: Station) => NOTE_FOR[st].test(note);

export default function StationBoard({ vendorId, orders, paidIds, onReady, keepTargets = {} }: Props) {
  const [station, setStation] = useState<Station>(() => {
    const q = new URLSearchParams(window.location.search).get('station');
    return (q === 'tawa' || q === 'chai' || q === 'fryer') ? q : 'fryer';
  });
  const [alloc, setAllocRaw] = useState<Alloc>(() => readJSON<Alloc>(ALLOC_KEY(vendorId), {}));
  const [stock, setStockRaw] = useState<Record<string, StockLot[]>>(() => readJSON(STOCK_KEY(vendorId), {}));
  const [batchQty, setBatchQty] = useState<Record<string, number>>({});
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const i = window.setInterval(() => setNow(Date.now()), 30000); return () => window.clearInterval(i); }, []);
  const setAlloc = (a: Alloc) => { setAllocRaw(a); writeJSON(ALLOC_KEY(vendorId), a); };
  const setStock = (s: Record<string, StockLot[]>) => { setStockRaw(s); writeJSON(STOCK_KEY(vendorId), s); };

  const isPaid = (o: Order) => !!paidIds[o.id] || String(o.paymentStatus || '').toUpperCase() === 'PAID';
  // expert: unpaid online-UPI orders older than 3 min are not cooked yet (greyed)
  const onHold = (o: Order) => !isPaid(o) && /UPI|RAZORPAY/i.test(o.paymentMode) && String(o.tableId || '') !== 'Counter' && now - new Date(o.createdAt).getTime() > 3 * 60000;

  const active = useMemo(() => orders
    .filter((o) => o.kitchenStatus === 'pending' || o.kitchenStatus === 'preparing')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [orders]);

  const remaining = (o: Order, itemName: string, qty: number) => Math.max(0, qty - (alloc[o.id]?.[itemName] || 0));
  const stationDone = (o: Order, st: Station | 'none') => {
    if (st === 'none') return true;
    if (o.stationStatus?.[st] === 'done') return true;
    const lines = o.items.filter((i) => stationOfItem(i.name, i.station) === st);
    return lines.length === 0 || lines.every((i) => remaining(o, i.name, i.qty) === 0);
  };
  const allDone = (o: Order) => STATIONS.every((s) => stationDone(o, s.id));

  // what to make now at this station
  const board = useMemo(() => {
    const plain = new Map<string, { qty: number; tokens: number[]; held: number }>();
    const special: { orderId: string; token: number; name: string; qty: number; note: string }[] = [];
    for (const o of active) {
      const { note } = splitNameAndNote(o.customerName, o.customerNote);
      for (const it of o.items) {
        if (stationOfItem(it.name, it.station) !== station) continue;
        const left = remaining(o, it.name, it.qty);
        if (!left) continue;
        if (note && noteApplies(note, station)) { special.push({ orderId: o.id, token: o.token, name: it.name, qty: left, note }); continue; }
        const row = plain.get(it.name) || { qty: 0, tokens: [], held: 0 };
        if (onHold(o)) row.held += left; else { row.qty += left; row.tokens.push(o.token); }
        plain.set(it.name, row);
      }
    }
    return { plain: [...plain.entries()].sort((a, b) => b[1].qty - a[1].qty), special };
  }, [active, station, alloc, now]); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useMemo(() => Object.fromEntries(STATIONS.map((s) => [s.id, active.reduce((n, o) => n + o.items.filter((i) => stationOfItem(i.name, i.station) === s.id).reduce((k, i) => k + remaining(o, i.name, i.qty), 0), 0)])), [active, alloc]); // eslint-disable-line react-hooks/exhaustive-deps

  const markStationDoneOnServer = (o: Order) => {
    void apiFetch(`/api/orders/${o.id}/station-status`, { method: 'PATCH', body: { station, status: 'done' }, vendorId }).catch(() => {});
  };

  const finishOrdersIfReady = (next: Alloc, touched: Order[]) => {
    for (const o of touched) {
      const done = STATIONS.every((s) => {
        const lines = o.items.filter((i) => stationOfItem(i.name, i.station) === s.id);
        return lines.length === 0 || o.stationStatus?.[s.id] === 'done' || lines.every((i) => (next[o.id]?.[i.name] || 0) >= i.qty);
      });
      if (o.items.some((i) => stationOfItem(i.name, i.station) === station) && o.items.filter((i) => stationOfItem(i.name, i.station) === station).every((i) => (next[o.id]?.[i.name] || 0) >= i.qty)) markStationDoneOnServer(o);
      if (done) {
        if (isPaid(o)) { onReady(o, true); toast.success(`#${o.token} complete → called`); }
        else toast(`#${o.token} cooked — NOT paid. Collect before handing over.`, { icon: '⚠️', duration: 5000 });
      }
    }
  };

  // FIFO: hand `qty` pieces of `dish` to the oldest waiting tokens; extra → ready stock
  const batchDone = (dish: string, qty: number, fromStock = false) => {
    if (qty <= 0) return;
    const next: Alloc = JSON.parse(JSON.stringify(alloc));
    let left = qty;
    const touched: Order[] = [];
    const handed: string[] = [];
    for (const o of active) {
      if (left <= 0) break;
      if (onHold(o)) continue;
      const { note } = splitNameAndNote(o.customerName, o.customerNote);
      if (note && noteApplies(note, station)) continue; // special requests are done one by one
      for (const it of o.items) {
        if (it.name !== dish || stationOfItem(it.name, it.station) !== station) continue;
        const need = Math.max(0, it.qty - (next[o.id]?.[it.name] || 0));
        if (!need) continue;
        const give = Math.min(need, left);
        next[o.id] = { ...(next[o.id] || {}), [it.name]: (next[o.id]?.[it.name] || 0) + give };
        left -= give;
        touched.push(o);
        handed.push(`#${o.token}×${give}`);
      }
    }
    const s = { ...stock };
    const key = dish.toLowerCase();
    if (fromStock) {
      // take the oldest pieces from stock first
      let take = qty - left;
      const lots = [...(s[key] || [])].filter((l) => ageMin(l) < holdOf(dish)).sort((a, b) => a.at - b.at);
      for (const lot of lots) { const t = Math.min(lot.qty, take); lot.qty -= t; take -= t; }
      s[key] = [...lots.filter((l) => l.qty > 0), ...(s[key] || []).filter((l) => ageMin(l) >= holdOf(dish))];
    } else if (left > 0) {
      s[key] = [...(s[key] || []), { qty: left, at: Date.now() }];
    }
    setStock(s);
    setAlloc(next);
    setBatchQty((b) => ({ ...b, [dish]: 0 }));
    toast.success(`${qty - (fromStock ? 0 : left)} ${dish} → ${handed.join(', ') || 'stock'}${!fromStock && left > 0 ? ` · ${left} to ready stock` : ''}`);
    finishOrdersIfReady(next, touched);
  };

  const specialDone = (orderId: string, dish: string) => {
    const o = active.find((x) => x.id === orderId);
    if (!o) return;
    const it = o.items.find((i) => i.name === dish);
    const next: Alloc = { ...alloc, [orderId]: { ...(alloc[orderId] || {}), [dish]: it?.qty || 0 } };
    setAlloc(next);
    finishOrdersIfReady(next, [o]);
  };

  const holdOf = (dish: string) => keepTargets[dish.toLowerCase()]?.holdMin || 120;
  const ageMin = (l: StockLot) => Math.floor((now - l.at) / 60000);
  // only pieces still inside their safe holding time can be used; older ones can only be discarded
  const stockQty = (dish: string) => (stock[dish.toLowerCase()] || []).filter((l) => ageMin(l) < holdOf(dish)).reduce((s, l) => s + l.qty, 0);
  const staleQty = (dish: string) => (stock[dish.toLowerCase()] || []).filter((l) => ageMin(l) >= holdOf(dish)).reduce((s, l) => s + l.qty, 0);
  const oldestMin = (dish: string) => { const lots = (stock[dish.toLowerCase()] || []).filter((l) => ageMin(l) < holdOf(dish)); if (!lots.length) return 0; return Math.max(...lots.map(ageMin)); };
  const discardStale = (dish: string) => {
    const key = dish.toLowerCase();
    const n = staleQty(dish);
    setStock({ ...stock, [key]: (stock[key] || []).filter((l) => ageMin(l) < holdOf(dish)) });
    logAction(vendorId, 'WASTE', { text: `${n} ${dish} discarded (past ${holdOf(dish)} min)`, meta: { dish, qty: n } });
    toast(`${n} ${dish} discarded and noted as waste`, { icon: '🗑️' });
  };

  const readyUnpaid = active.filter((o) => allDone(o) && !isPaid(o));
  const keepForStation = Object.entries(keepTargets).filter(([dish]) => stationOfItem(dish) === station);

  return (
    <div className="space-y-3" data-testid="station-board">
      <div className="grid grid-cols-3 gap-2">
        {STATIONS.map((s) => (
          <button key={s.id} type="button" data-testid={`station-${s.id}`} onClick={() => setStation(s.id)}
            className={`min-h-[56px] rounded-xl font-extrabold text-sm flex flex-col items-center justify-center ${station === s.id ? 'bg-[#E5B35C] text-[#1A1206]' : 'bg-[#1C1A18] border border-[#3A352E] text-[#F5F0E8]'}`}>
            <span>{s.icon} {s.label}</span>
            <span className="text-xs font-bold opacity-80" data-testid={`station-count-${s.id}`}>{counts[s.id] || 0} to make</span>
          </button>
        ))}
      </div>

      {keepForStation.length > 0 && (
        <div className="rounded-xl border border-[#7FB0F0]/30 bg-[#14223A] p-3 space-y-1" data-testid="keep-ready">
          {keepForStation.map(([dish, k]) => {
            const have = stockQty(dish);
            const age = oldestMin(dish);
            return (
              <div key={dish} className="text-sm text-[#CFE2FA]">
                🔵 Keep ready: <b>{k.qty} {k.name}</b> for the next 15 min · Ready now: <b>{have}</b>
                {have > 0 && age >= k.holdMin * 0.8 && <span className="ml-1 text-[#F2B33D] font-bold" data-testid="hold-alert">⚠ oldest fried {age} min ago — serve first or discard</span>}
              </div>
            );
          })}
        </div>
      )}

      {/* ready stock at this station — stale pieces can always be discarded, even with no orders waiting */}
      {Object.keys(stock).filter((d) => stationOfItem(d) === station && (stock[d] || []).length > 0).map((d) => {
        const label = d.replace(/\b\w/g, (c) => c.toUpperCase());
        const fresh = stockQty(label), stale = staleQty(label);
        if (!fresh && !stale) return null;
        return (
          <div key={d} className="rounded-xl border border-[#3A352E] bg-[#171513] p-3 flex items-center justify-between gap-2" data-testid={`stock-${label}`}>
            <div className="text-sm"><b>{label}</b> ready: {fresh}{stale ? <span className="text-red-300"> · {stale} too old</span> : null}</div>
            {stale > 0 && (
              <button type="button" data-testid={`discard-${label}`} onClick={() => discardStale(label)}
                className="min-h-[44px] px-3 rounded-xl bg-red-500/10 border border-red-500/40 text-red-300 font-bold text-xs">🗑️ Discard {stale}</button>
            )}
          </div>
        );
      })}

      {board.plain.length === 0 && board.special.length === 0 && (
        <div className="text-center py-10 text-[#9A9184]"><div className="text-4xl">✅</div><div className="font-semibold">Nothing to make at {STATIONS.find((s) => s.id === station)?.label}</div></div>
      )}

      {board.plain.map(([dish, row]) => {
        const have = stockQty(dish);
        const age = oldestMin(dish);
        const holdMin = keepTargets[dish.toLowerCase()]?.holdMin || 120;
        const q = batchQty[dish] ?? 0;
        const batch = q > 0 ? q : row.qty;
        return (
          <div key={dish} className="rounded-2xl bg-[#1C1A18] border border-[#3A352E] p-3 space-y-2" data-testid={`make-${dish}`}>
            <div className="flex items-baseline justify-between gap-2">
              <div className="min-w-0">
                <div className="text-lg font-extrabold text-[#F5F0E8] truncate">{dish}</div>
                <div className="text-[11px] text-[#9A9184] truncate">For #{row.tokens.join(', #')}{row.held > 0 ? ` · ${row.held} waiting for UPI` : ''}</div>
              </div>
              <div className="text-5xl font-black text-[#E5B35C] tabular-nums leading-none" data-testid={`make-qty-${dish}`}>{row.qty}</div>
            </div>
            {have > 0 && (
              <button type="button" data-testid={`use-stock-${dish}`} onClick={() => batchDone(dish, Math.min(have, row.qty), true)}
                className="w-full min-h-[44px] rounded-xl bg-[#14223A] text-[#7FB0F0] font-bold text-sm">
                Use {Math.min(have, row.qty)} from ready stock{age >= holdMin * 0.8 ? ` (⚠ ${age} min old)` : ''}
              </button>
            )}
            <div className="flex items-center gap-2">
              <div className="flex items-center rounded-xl bg-[#26231F] border border-[#3A352E] h-14">
                <button type="button" aria-label="Fewer" className="w-12 h-14 text-xl font-bold" onClick={() => setBatchQty((b) => ({ ...b, [dish]: Math.max(1, batch - 1) }))}>−</button>
                <span className="w-10 text-center font-extrabold text-lg tabular-nums" data-testid={`batch-qty-${dish}`}>{batch}</span>
                <button type="button" aria-label="More" className="w-12 h-14 text-xl font-bold" onClick={() => setBatchQty((b) => ({ ...b, [dish]: batch + 1 }))}>+</button>
              </div>
              <button type="button" data-testid={`batch-done-${dish}`} onClick={() => batchDone(dish, batch)}
                className="flex-1 h-14 rounded-xl bg-[#34B866] text-white font-extrabold text-base active:scale-95">Batch done ✓</button>
            </div>
          </div>
        );
      })}

      {board.special.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-bold text-[#F2B33D] uppercase tracking-wide">Special requests (make separately)</div>
          {board.special.map((s) => (
            <div key={s.orderId + s.name} className="rounded-xl border border-[#F2B33D]/40 bg-[#2E2410] p-3 flex items-center justify-between gap-2" data-testid="special-line">
              <div className="min-w-0"><div className="font-bold">{s.name} ×{s.qty} · #{s.token}</div><div className="text-xs text-[#F2B33D] font-semibold" data-testid="note-chip">📝 {s.note}</div></div>
              <button type="button" onClick={() => specialDone(s.orderId, s.name)} className="h-12 px-4 rounded-xl bg-[#34B866] text-white font-bold text-sm shrink-0">Done</button>
            </div>
          ))}
        </div>
      )}

      {readyUnpaid.length > 0 && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/5 p-3 space-y-2" data-testid="ready-unpaid">
          <div className="text-xs font-bold text-red-300">Cooked but NOT paid — collect first</div>
          {readyUnpaid.map((o) => (
            <button key={o.id} type="button" onClick={() => onReady(o, false)} className="w-full min-h-[44px] rounded-lg border border-red-500/40 text-sm font-bold text-red-200">
              #{o.token} · ₹{o.total} — hand over anyway (logged)
            </button>
          ))}
        </div>
      )}
      <p className="text-[11px] text-[#7A7266]">Works on one kitchen tablet. The Active Orders tab is still there as the ticket view.</p>
    </div>
  );
}
