import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useAuth } from '@clerk/react';
import toast from 'react-hot-toast';
import { playPickupReadyNotification } from '../utils/soundAlerts';
import { printOrderSlip, type SlipType } from '../utils/thermalPrint';
import CompletedHistoryCheckin from './CompletedHistoryCheckin';
import { splitNameAndNote } from '../utils/orderNote';
import { friendlyError } from '../utils/friendlyError';
import { flagOn, logAction, requireStepUp } from '../utils/ylistCore';
import StationBoard from './StationBoard';
import { buildForecast, keepReadyNow, DAYCLOSE_KEY, type FcComponent, type FcDayClose, type FcMenuItem } from '../utils/forecast';
import { apiFetch, readJSON } from '../utils/ylistCore';

const CANCEL_REASONS = ['Out of stock', 'Customer left', 'Duplicate order', 'Customer asked'] as const;

export interface OrderItem {
  id?: string;
  name: string;
  qty: number;
  price: number;
  menuItemId?: string;
  station?: string;
}

export interface Order {
  id: string;
  createdAt: string;
  paymentMode: string;
  paymentStatus?: string;
  kitchenStatus: string;
  total: number;
  token: number;
  tableId?: string;
  customerName: string;
  customerNote?: string | null;
  customerPhone?: string;
  items: OrderItem[];
  stationStatus?: Record<string, string>;
}

interface LiveOrdersProps {
  vendorId: string;
  orders: Order[];
  loading: boolean;
  onRefresh: () => void | Promise<void>;
  onOpenCheckinSettings?: () => void;
}

export default function LiveOrders({
  vendorId,
  orders,
  loading,
  onRefresh,
  onOpenCheckinSettings,
}: LiveOrdersProps) {
  const [queueTab, setQueueTab] = useState<'active' | 'history' | 'stations'>(() => { try { const saved = localStorage.getItem('ou_queue_tab') as 'active' | 'stations' | null; return saved === 'stations' && flagOn('stations') ? 'stations' : 'active'; } catch { return 'active'; } });
  useEffect(() => { try { if (queueTab !== 'history') localStorage.setItem('ou_queue_tab', queueTab); } catch { /* ignore */ } }, [queueTab]);
  const [initialHistoryCount, setInitialHistoryCount] = useState(0);
  const [checkinCount, setCheckinCount] = useState<number | null>(null);
  const [storeName, setStoreName] = useState('');
  const [busyOrders, setBusyOrders] = useState<Record<string, boolean>>({});
  const [localPaidIds, setLocalPaidIds] = useState<Record<string, boolean>>({});
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const cancelTimerRef = useRef<number | null>(null);
  // finalX (OU-39): unpaid hand-over warning, undo for "paid", cancel reasons.
  const [confirmReadyId, setConfirmReadyId] = useState<string | null>(null);
  const [undoPaid, setUndoPaid] = useState<{ id: string; token: number } | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  // finalX (OU-18, OU-19): find a token fast; compact cards for rush hour.
  const [tokenQuery, setTokenQuery] = useState('');
  const [compact, setCompact] = useState<boolean>(() => { try { return localStorage.getItem('ou_compact_orders') === '1'; } catch { return false; } });
  const toggleCompact = () => setCompact((c) => { try { localStorage.setItem('ou_compact_orders', c ? '0' : '1'); } catch { /* ignore */ } return !c; });

  const { getToken } = useAuth();
  const API_URL = import.meta.env.VITE_API_URL || 'https://pabee-backend-asia.onrender.com';

  useEffect(() => {
    return () => {
      if (cancelTimerRef.current) window.clearTimeout(cancelTimerRef.current);
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!vendorId) return;
    fetch(`${API_URL}/api/vendors/${vendorId}/profile`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.name) setStoreName(data.name);
      })
      .catch(() => {});
  }, [vendorId, API_URL]);

  // finalX (Ylist #6 → #7): keep-ready targets for the station board from the cook-right forecast
  const [keepTargets, setKeepTargets] = useState<Record<string, { name: string; qty: number; holdMin: number }>>({});
  useEffect(() => {
    if (!vendorId || queueTab !== 'stations' || !flagOn('stations')) return;
    let live = true;
    (async () => {
      try {
        const [salesR, menuR, compR] = await Promise.all([
          apiFetch(`/api/vendors/${vendorId}/sales?days=35`), apiFetch(`/api/vendors/${vendorId}/menu-editor`), apiFetch(`/api/vendors/${vendorId}/prep-components`),
        ]);
        const sales = await salesR.json(); const menu = await menuR.json(); const comps = await compR.json();
        const items: FcMenuItem[] = menu.items || [];
        const f = buildForecast(sales.orders || [], items, (comps.components || []) as FcComponent[], readJSON<FcDayClose[]>(DAYCLOSE_KEY(vendorId), []));
        const out: Record<string, { name: string; qty: number; holdMin: number }> = {};
        for (const c of f.components) {
          const comp = (comps.components || []).find((x: FcComponent) => x.id === c.componentId);
          const firstDish = items.find((m) => m.components?.some((k) => k.componentId === c.componentId));
          if (!firstDish || c.station !== 'fryer') continue;
          const q = keepReadyNow(c);
          if (q > 0) out[firstDish.name.toLowerCase()] = { name: c.name, qty: q, holdMin: comp?.holdMin || 120 };
        }
        if (live) setKeepTargets(out);
      } catch { /* offline: board works without targets */ }
    })();
    return () => { live = false; };
  }, [vendorId, queueTab]);

  // Load today's completed-only count so the History tab badge is accurate on initial open
  const fetchTodayCompletedCount = useCallback(async () => {
    if (!vendorId) return;
    try {
      const token = await getToken();
      const res = await fetch(`${API_URL}/api/vendors/${vendorId}/sales?days=1`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json();
      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);
      const count = (data.orders || []).filter((o: Order) => {
        if (String(o.kitchenStatus || '').toLowerCase() !== 'completed') return false;
        return new Date(o.createdAt).getTime() >= startOfToday.getTime();
      }).length;
      setInitialHistoryCount(count);
    } catch {
      // silent count sync
    }
  }, [vendorId, API_URL, getToken]);

  useEffect(() => {
    fetchTodayCompletedCount();
  }, [fetchTodayCompletedCount]);

  const handlePrint = async (order: Order, type: SlipType) => {
    // finalX (Ylist #4): bill reprints are counted; the 3rd print needs a PIN and alerts the owner
    if (type === 'bill') {
      const key = `ou_print_count_${order.id}`;
      const n = Number(localStorage.getItem(key) || 0) + 1;
      if (n >= 3) { const who = await requireStepUp(vendorId, `Reprint bill #${order.token} again (print ${n})`); if (!who) return; }
      localStorage.setItem(key, String(n));
      if (n >= 2) logAction(vendorId, 'BILL_REPRINT', { orderId: order.id, amount: order.total, meta: { n: n - 1, token: order.token } });
    } else if (type === 'kot') {
      logAction(vendorId, 'KOT_REPRINT', { orderId: order.id, meta: { token: order.token } });
    }
    const { name, note } = splitNameAndNote(order.customerName, order.customerNote);
    const isPaidNow = localPaidIds[order.id] || String(order.paymentStatus || '').toUpperCase() === 'PAID';
    const res = printOrderSlip(
      {
        ...order,
        // keep the legacy "[Note: …]" shape the slip renderer already separates
        customerName: note ? `${name} [Note: ${note}]` : name,
        paymentStatus: isPaidNow ? 'PAID' : order.paymentStatus || 'UNPAID',
        storeNameFallback: storeName,
      },
      type
    );
    if (res.warning) {
      toast(res.warning, { icon: 'ℹ️' });
    } else if (res.ok && res.usedDriver === 'rawbt') {
      toast.success(`Sent #${order.token} ${type.toUpperCase()} to Bluetooth printer`);
    }
  };

  // "To Make Now" Aggregation Across All Unfinished Orders
  const toMakeAggregation = useMemo((): [string, number][] => {
    const active = orders.filter(
      (o) => o.kitchenStatus === 'pending' || o.kitchenStatus === 'preparing'
    );
    const counts: Record<string, number> = {};
    active.forEach((order) => {
      order.items?.forEach((item) => {
        counts[item.name] = (counts[item.name] || 0) + item.qty;
      });
    });
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [orders]);

  const getAgeMinutes = (createdAt: string): number => {
    return Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 60000));
  };

  const setOrderBusy = (orderId: string, busy: boolean) => {
    setBusyOrders((prev) => ({ ...prev, [orderId]: busy }));
  };

  // Staff confirmation for static UPI or Cash payments (BUG-003)
  const confirmPayment = async (order: Order) => {
    if (busyOrders[order.id]) return;
    setOrderBusy(order.id, true);
    setLocalPaidIds((prev) => ({ ...prev, [order.id]: true }));

    try {
      const token = await getToken();
      const res = await fetch(`${API_URL}/api/orders/${order.id}/payment-status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ paymentStatus: 'PAID' }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.error || `Failed (${res.status})`);
      }

      toast.success(`#${order.token} payment confirmed ✅`);
      logAction(vendorId, 'MARK_PAID', { orderId: order.id, amount: order.total, meta: { token: order.token, mode: order.paymentMode } });
      setUndoPaid({ id: order.id, token: order.token });
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = window.setTimeout(() => setUndoPaid(null), 8000);
      await onRefresh();
    } catch (err: any) {
      setLocalPaidIds((prev) => {
        const next = { ...prev };
        delete next[order.id];
        return next;
      });
      toast.error(friendlyError(err, 'Could not confirm payment'));
    } finally {
      setOrderBusy(order.id, false);
    }
  };

  const undoPayment = async () => {
    if (!undoPaid) return;
    const { id, token: tok } = undoPaid;
    setUndoPaid(null);
    const who = await requireStepUp(vendorId, `Set #${tok} back to UNPAID`, { owner: true });
    if (!who) return;
    try {
      const token = await getToken();
      const res = await fetch(`${API_URL}/api/orders/${id}/payment-status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ paymentStatus: 'UNPAID', reason: 'undo' }),
      });
      if (!res.ok) throw new Error('Could not undo — the server refused.');
      logAction(vendorId, 'UNDO_PAID', { orderId: id, amount: orders.find((o) => o.id === id)?.total, meta: { token: tok } });
      setLocalPaidIds((prev) => { const n = { ...prev }; delete n[id]; return n; });
      toast(`#${tok} set back to unpaid`, { icon: '↩️' });
      await onRefresh();
    } catch (err) {
      toast.error(friendlyError(err));
    }
  };

  // Kitchen Lifecycle Status Updates
  const updateStatus = async (orderId: string, status: string, reason?: string): Promise<boolean> => {
    if (busyOrders[orderId]) return false;
    setOrderBusy(orderId, true);

    try {
      const token = await getToken();
      const targetOrder = orders.find((o) => o.id === orderId);
      const res = await fetch(`${API_URL}/api/orders/${orderId}/kitchen-status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(reason ? { status, reason } : { status }),
      });

      if (res.ok) {
        if (status === 'preparing') {
          toast.success('Cooking started 🔥');
        } else if (status === 'completed') {
          toast.success('Order marked ready ✅');
          if (targetOrder) {
            playPickupReadyNotification(targetOrder);
          }
          fetchTodayCompletedCount();
        } else if (status === 'cancelled') {
          toast.error('Order cancelled & stock restored');
        }
        await onRefresh();
        return true;
      } else {
        const errData = await res.json().catch(() => null);
        toast.error(errData?.error || `Failed to update status (${res.status})`);
      }
    } catch (err) {
      toast.error(friendlyError(err, 'Could not update the order. Try again.'));
    } finally {
      setOrderBusy(orderId, false);
    }
    return false;
  };

  // Two-tap cancel confirmation (prevents accidental single-tap cancellation)
  const handleCancelTap = (orderId: string) => {
    if (busyOrders[orderId]) return;
    if (confirmCancelId === orderId) {
      if (cancelTimerRef.current) window.clearTimeout(cancelTimerRef.current);
      setConfirmCancelId(null);
      return;
    }
    // first tap opens the reason chooser; it closes itself after 8 s
    setConfirmCancelId(orderId);
    if (cancelTimerRef.current) window.clearTimeout(cancelTimerRef.current);
    cancelTimerRef.current = window.setTimeout(() => {
      setConfirmCancelId((curr) => (curr === orderId ? null : curr));
    }, 8000);
  };

  const cancelWithReason = async (orderId: string, reason: string) => {
    if (cancelTimerRef.current) window.clearTimeout(cancelTimerRef.current);
    setConfirmCancelId(null);
    // finalX (Ylist #4): cancelling after payment or after cooking started needs a PIN; always logged
    const o = orders.find((x) => x.id === orderId);
    const paid = !!o && (localPaidIds[o.id] || String(o.paymentStatus || '').toUpperCase() === 'PAID');
    const stage = paid ? 'afterPaid' : o?.kitchenStatus === 'preparing' ? 'afterKot' : 'beforeKot';
    if (stage !== 'beforeKot') {
      // after payment only the OWNER can approve; after cooking started the staff member's own PIN
      const who = await requireStepUp(vendorId, `Cancel order #${o?.token} (${paid ? 'already paid' : 'cooking started'}) — ${reason}`, { owner: paid });
      if (!who) return;
    }
    const ok = await updateStatus(orderId, 'cancelled', reason);
    // logged only once the server has actually cancelled it
    if (ok) logAction(vendorId, 'ORDER_CANCEL', { orderId, amount: o?.total, text: reason, meta: { stage, token: o?.token, reason } });
  };

  // finalX (OU-39): marking an unpaid order ready needs a second, explicit tap.
  const handleReadyTap = (order: Order, isPaid: boolean) => {
    if (isPaid || confirmReadyId === order.id) {
      if (!isPaid) logAction(vendorId, 'HANDOVER_UNPAID', { orderId: order.id, amount: order.total, meta: { token: order.token } });
      setConfirmReadyId(null);
      updateStatus(order.id, 'completed');
      return;
    }
    setConfirmReadyId(order.id);
    window.setTimeout(() => setConfirmReadyId((c) => (c === order.id ? null : c)), 6000);
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-[#9A9184] font-semibold text-sm">
        Loading kitchen terminal…
      </div>
    );
  }

  const displayedHistoryCount = checkinCount ?? initialHistoryCount;
  const q = tokenQuery.trim().replace(/^#/, '').toLowerCase();
  const visibleOrders = q
    ? orders.filter((o) => String(o.token) === q || String(o.token).startsWith(q) || (o.customerName || '').toLowerCase().includes(q) || (o.tableId || '').toLowerCase().includes(q))
    : orders;

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#121110] text-[#F5F0E8] overflow-hidden">
      {/* 1. Aggregate "To Make Now" Top Bar */}
      <div className="bg-[#1C1A18] border-b border-[#3A352E] px-4 py-2.5 flex items-center gap-4 overflow-x-auto no-scrollbar shrink-0">
        <span className="text-xs font-bold uppercase tracking-wider text-[#9A9184] shrink-0">
          To make now
        </span>
        {toMakeAggregation.length === 0 ? (
          <span className="text-xs text-[#5C554B]">All caught up</span>
        ) : (
          toMakeAggregation.map(([dishName, totalQty]) => (
            <span
              key={dishName}
              className="shrink-0 px-2.5 py-1 rounded-md bg-[#26231F] border border-[#3A352E] text-xs font-semibold flex items-center gap-1.5"
            >
              <b className="text-[#E5B35C] font-extrabold text-sm">{totalQty}×</b>
              <span>{dishName}</span>
            </span>
          ))
        )}
      </div>

      {/* 2. Sub-Tabs: Active vs History */}
      <div className="flex gap-2 px-4 py-2 border-b border-[#3A352E] bg-[#121110] shrink-0">
        <button
          onClick={() => setQueueTab('active')}
          className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
            queueTab === 'active'
              ? 'bg-[#E5B35C] text-[#1A1206]'
              : 'bg-[#1C1A18] text-[#9A9184] hover:text-[#F5F0E8]'
          }`}
        >
          Active Orders ({orders.length})
        </button>
        {flagOn('stations') && (
        <button
          data-testid="tab-stations"
          onClick={() => setQueueTab('stations')}
          className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
            queueTab === 'stations'
              ? 'bg-[#E5B35C] text-[#1A1206]'
              : 'bg-[#1C1A18] text-[#9A9184] hover:text-[#F5F0E8]'
          }`}
        >
          🍳 Stations
        </button>
        )}
        <button
          onClick={() => setQueueTab('history')}
          className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
            queueTab === 'history'
              ? 'bg-[#E5B35C] text-[#1A1206]'
              : 'bg-[#1C1A18] text-[#9A9184] hover:text-[#F5F0E8]'
          }`}
        >
          Completed History ({displayedHistoryCount})
        </button>
        {queueTab === 'active' && (
          <button type="button" onClick={toggleCompact} aria-pressed={compact} className="ml-auto min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-bold bg-[#1C1A18] text-[#9A9184]">
            {compact ? 'Full cards' : 'Compact'}
          </button>
        )}
      </div>

      {undoPaid && (
        <div role="status" className="mx-4 mt-2 rounded-lg bg-[#15291B] border border-emerald-500/30 px-3 py-2 flex items-center justify-between text-sm">
          <span className="text-[#5CC97B] font-semibold">#{undoPaid.token} marked paid</span>
          <button type="button" onClick={undoPayment} className="px-3 h-8 rounded-md bg-[#26231F] text-white text-xs font-bold">Undo</button>
        </div>
      )}

      {queueTab === 'active' && orders.length > 3 && (
        <div className="px-4 pt-2">
          <input
            type="search"
            inputMode="search"
            value={tokenQuery}
            onChange={(e) => setTokenQuery(e.target.value)}
            placeholder="Find token, name or table (e.g. 63)"
            aria-label="Find an order by token, name or table"
            className="w-full h-10 rounded-lg bg-[#1C1A18] border border-[#3A352E] px-3 text-sm text-white outline-none focus:border-[#E5B35C]"
          />
        </div>
      )}

      {/* 3. Ticket Display Area */}
      <div className="flex-1 overflow-y-auto p-4">
        {queueTab === 'stations' && flagOn('stations') ? (
          <StationBoard
            vendorId={vendorId}
            orders={orders}
            paidIds={localPaidIds}
            keepTargets={keepTargets}
            onReady={(o, paid) => {
              if (!paid) logAction(vendorId, 'HANDOVER_UNPAID', { orderId: o.id, amount: o.total, meta: { token: o.token, via: 'station' } });
              updateStatus(o.id, 'completed');
            }}
          />
        ) : queueTab === 'active' ? (
          orders.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-8 text-[#9A9184]">
              <span className="text-4xl mb-2">🍽️</span>
              {/* finalX (UX-26): don't say "all completed" when nothing has come in yet */}
              <p className="font-semibold text-base">{displayedHistoryCount > 0 ? 'All orders completed' : 'No orders yet today'}</p>
              <p className="text-xs text-[#9A9184]">New orders will ring automatically</p>
            </div>
          ) : (
            <div className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 ${compact ? 'gap-2' : 'gap-3.5'}`}>
              {q && visibleOrders.length === 0 && (
                <p className="col-span-full text-sm text-[#9A9184] py-6 text-center">No active order matches “{tokenQuery}”.</p>
              )}
              {visibleOrders.map((order) => {
                const { name: custName, note: custNote } = splitNameAndNote(order.customerName, order.customerNote);
                const ageMins = getAgeMinutes(order.createdAt);
                const isLate = ageMins >= 10;
                const isSoon = ageMins >= 5 && ageMins < 10;
                const isBusy = Boolean(busyOrders[order.id]);
                const isConfirmingCancel = confirmCancelId === order.id;

                const payMode = String(order.paymentMode || 'CASH').toUpperCase();
                const isPaid =
                  localPaidIds[order.id] ||
                  String(order.paymentStatus || '').toUpperCase() === 'PAID';
                const isUnpaidUpi = !isPaid && payMode === 'UPI';
                const isUnpaidCash = !isPaid && payMode === 'CASH';

                return (
                  <article
                    key={order.id}
                    className={`rounded-xl border ${compact ? 'p-2' : 'p-3'} flex flex-col justify-between shadow-sm relative overflow-hidden transition-colors ${
                      isLate
                        ? 'bg-[#33171A] border-red-500/40'
                        : isSoon
                        ? 'bg-[#2E2410] border-amber-500/40'
                        : 'bg-[#1C1A18] border-[#3A352E]'
                    }`}
                  >
                    <div
                      className={`absolute left-0 top-0 bottom-0 w-1 ${
                        isLate ? 'bg-red-500' : isSoon ? 'bg-amber-500' : 'bg-transparent'
                      }`}
                    />

                    <div className="pl-1">
                      <div className="flex items-center justify-between pb-2 border-b border-[#3A352E]/60">
                        <div className="flex items-center gap-2">
                          <span className="text-2xl font-black text-[#E5B35C] tabular-nums">
                            #{order.token}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#26231F] text-[#C7BFB2]">
                            {order.tableId || 'Counter'}
                          </span>
                        </div>

                        <div className="text-right">
                          <span
                            className={`text-xs font-bold tabular-nums ${
                              isLate ? 'text-red-400' : isSoon ? 'text-amber-400' : 'text-[#9A9184]'
                            }`}
                          >
                            {ageMins === 0 ? 'Just now' : `${ageMins}m ago`}
                          </span>
                          <div
                            className={`text-[11px] font-bold tabular-nums ${
                              isPaid
                                ? 'text-[#5CC97B]'
                                : isUnpaidUpi
                                ? 'text-amber-400'
                                : 'text-[#C7BFB2]'
                            }`}
                          >
                            ₹{order.total} ·{' '}
                            {isPaid
                              ? `PAID (${payMode})`
                              : isUnpaidUpi
                              ? 'UNPAID UPI'
                              : `${payMode} (Unpaid)`}
                          </div>
                        </div>
                      </div>

                      <div className="py-1.5 text-xs text-[#C7BFB2] font-semibold truncate">
                        {custName}
                      </div>
                      {custNote && (
                        <div className="mb-1 rounded-md bg-[#2E2410] border border-amber-500/30 px-2 py-1 text-xs font-semibold text-[#F2B33D]">
                          📝 {custNote}
                        </div>
                      )}

                      <div className={compact ? 'my-1 text-sm font-semibold text-white leading-snug' : 'space-y-1 my-2'}>
                        {compact
                          ? order.items.map((item) => `${item.qty}× ${item.name}`).join(' · ')
                          : order.items.map((item, idx) => (
                              <div key={idx} className="flex justify-between items-start text-sm">
                                <span className="font-semibold text-white">
                                  <b className="text-[#E5B35C] mr-1.5">{item.qty}×</b>
                                  {item.name}
                                </span>
                                <span className="text-xs text-[#9A9184] tabular-nums">
                                  ₹{item.price * item.qty}
                                </span>
                              </div>
                            ))}
                      </div>
                    </div>

                    <div className="pt-2.5 border-t border-[#3A352E]/60 space-y-2">
                      {/* Payment Confirmation Bar for Unpaid Static UPI or Cash */}
                      {(isUnpaidUpi || isUnpaidCash) && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => confirmPayment(order)}
                          className={`w-full h-9 rounded-lg font-bold text-xs active:scale-[0.98] transition-all disabled:opacity-40 ${
                            isUnpaidUpi
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 hover:bg-amber-500/30'
                              : 'bg-[#26231F] text-[#5CC97B] border border-[#5CC97B]/40 hover:bg-[#15291B]'
                          }`}
                        >
                          {isBusy
                            ? 'Saving…'
                            : isUnpaidUpi
                            ? `✓ Confirm UPI Paid (₹${order.total})`
                            : `✓ Mark Cash Paid (₹${order.total})`}
                        </button>
                      )}

                      <div className={`grid grid-cols-2 gap-2 ${compact ? 'hidden' : ''}`}>
                        <button
                          type="button"
                          onClick={() => handlePrint(order, 'kot')}
                          className="h-8 rounded-lg border border-[#3A352E] bg-[#26231F] text-[#F5F0E8] hover:border-[#E5B35C] text-[11px] font-bold active:scale-[0.98] transition-all"
                        >
                          🖨 KOT
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePrint(order, 'bill')}
                          className="h-8 rounded-lg border border-[#3A352E] bg-[#26231F] text-[#E5B35C] hover:border-[#E5B35C] text-[11px] font-bold active:scale-[0.98] transition-all"
                        >
                          🧾 Bill
                        </button>
                      </div>

                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleCancelTap(order.id)}
                          className={`w-1/3 h-10 rounded-lg font-bold text-xs transition-colors disabled:opacity-40 ${
                            isConfirmingCancel
                              ? 'bg-red-600 text-white border border-red-500'
                              : 'bg-red-900/30 text-red-400 border border-red-500/30 hover:bg-red-900/50'
                          }`}
                        >
                          {isConfirmingCancel ? 'Keep' : 'Cancel'}
                        </button>

                        {order.kitchenStatus === 'pending' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => updateStatus(order.id, 'preparing')}
                            className="w-2/3 h-10 rounded-lg bg-[#E5B35C] text-[#1A1206] font-bold text-xs active:scale-[0.98] transition-transform disabled:opacity-40"
                          >
                            {isBusy ? 'Saving…' : 'Start Cooking 🔥'}
                          </button>
                        )}

                        {order.kitchenStatus === 'preparing' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleReadyTap(order, Boolean(isPaid))}
                            className={`w-2/3 h-10 rounded-lg font-extrabold text-xs active:scale-[0.98] transition-transform disabled:opacity-40 ${
                              confirmReadyId === order.id ? 'bg-amber-500 text-[#1A1206]' : 'bg-[#5CC97B] text-[#15291B]'
                            }`}
                          >
                            {isBusy ? 'Saving…' : confirmReadyId === order.id ? 'Unpaid — ready anyway?' : 'Mark Ready ✅'}
                          </button>
                        )}
                      </div>
                      {confirmReadyId === order.id && (
                        <p role="alert" className="text-[11px] text-amber-300 font-semibold">
                          ₹{order.total} not collected yet. Collect first, or tap again to hand over unpaid.
                        </p>
                      )}
                      {isConfirmingCancel && (
                        <div className="space-y-1">
                          <p className="text-[11px] text-red-300 font-semibold">Why cancel? (stock is restored)</p>
                          <div className="flex flex-wrap gap-1.5">
                            {CANCEL_REASONS.map((r) => (
                              <button key={r} type="button" disabled={isBusy} onClick={() => cancelWithReason(order.id, r)} className="min-h-[36px] px-2.5 rounded-lg bg-red-600 text-white text-[11px] font-bold">
                                {r}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )
        ) : (
          <CompletedHistoryCheckin
            vendorId={vendorId}
            storeName={storeName}
            onReprint={(hist) => handlePrint(hist, 'bill')}
            onOpenSettings={onOpenCheckinSettings}
            onCountChange={setCheckinCount}
          />
        )}
      </div>
    </div>
  );
}