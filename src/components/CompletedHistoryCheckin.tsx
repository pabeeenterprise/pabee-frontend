import { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from '@clerk/react';
import toast from 'react-hot-toast';
import type { Order } from './LiveOrders';
import {
  cleanIndianPhone,
  formatOfferMessage,
  type CheckinConfig,
  type CheckinMenuItem,
} from '../utils/checkinShared';

export interface CheckinHistoryOrder extends Order {
  servedAt: string;
  hasPush: boolean;
  reminderSentAt?: string | null;
  offerSentAt?: string | null;
  visitedAt?: string | null;
  reorderedAmount: number;
}

interface Props {
  vendorId: string;
  storeName: string;
  onReprint: (order: Order) => void;
  onOpenSettings?: () => void;
  onCountChange?: (count: number) => void;
}

const API_URL = import.meta.env.VITE_API_URL || 'https://pabee-backend-asia.onrender.com';

function formatTimeShort(iso?: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

export default function CompletedHistoryCheckin({
  vendorId,
  storeName,
  onReprint,
  onOpenSettings,
  onCountChange,
}: Props) {
  const { getToken } = useAuth();
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'hr' | 'all'>('hr');
  const [nowTs, setNowTs] = useState(() => Date.now());
  const [orders, setOrders] = useState<CheckinHistoryOrder[]>([]);
  const [config, setConfig] = useState<CheckinConfig | null>(null);
  const [offerItem, setOfferItem] = useState<CheckinMenuItem | null>(null);
  const [weeklyStats, setWeeklyStats] = useState({ sent: 0, again: 0, extraSales: 0 });
  const [pendingAction, setPendingAction] = useState<Record<string, 'rem' | 'off'>>({});

  const timersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const fetchBoard = useCallback(async () => {
    try {
      const token = await getToken();
      const res = await fetch(`${API_URL}/api/vendors/${vendorId}/checkin-history`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json();
      setOrders(data.orders || []);
      setConfig(data.config || null);
      setOfferItem(data.offerItem || null);
      setWeeklyStats(data.weeklyStats || { sent: 0, again: 0, extraSales: 0 });
      onCountChange?.((data.orders || []).length);
    } catch (err) {
      console.error('Check-in history fetch failed:', err);
    } finally {
      setLoading(false);
    }
  }, [vendorId, getToken, onCountChange]);

  useEffect(() => {
    fetchBoard();
    const poll = setInterval(fetchBoard, 30000);
    const tick = setInterval(() => setNowTs(Date.now()), 30000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
      Object.values(timersRef.current).forEach(clearTimeout);
    };
  }, [fetchBoard]);

  const fireCheckinApi = async (order: CheckinHistoryOrder, action: 'rem' | 'off' | 'visit') => {
    try {
      const token = await getToken();
      const res = await fetch(`${API_URL}/api/vendors/${vendorId}/orders/${order.id}/checkin`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Could not send check-in');
        return;
      }

      if (action === 'visit') {
        toast.success(`Marked #${order.token} as visited`);
      } else if (data.pushDelivered) {
        toast.success(`${action === 'rem' ? 'Reminder' : 'Offer'} pushed to #${order.token}'s phone`);
      } else {
        toast.success(`${action === 'rem' ? 'Reminder' : 'Offer'} posted to live Order Tracker`);
      }
      fetchBoard();
    } catch {
      toast.error('Network error sending check-in');
    }
  };

  const queueWithUndo = (order: CheckinHistoryOrder, action: 'rem' | 'off') => {
    if (timersRef.current[order.id]) clearTimeout(timersRef.current[order.id]);
    setPendingAction((prev) => ({ ...prev, [order.id]: action }));

    timersRef.current[order.id] = setTimeout(() => {
      delete timersRef.current[order.id];
      setPendingAction((prev) => {
        const next = { ...prev };
        delete next[order.id];
        return next;
      });
      fireCheckinApi(order, action);
    }, 3000);
  };

  const cancelUndo = (orderId: string) => {
    if (timersRef.current[orderId]) {
      clearTimeout(timersRef.current[orderId]);
      delete timersRef.current[orderId];
    }
    setPendingAction((prev) => {
      const next = { ...prev };
      delete next[orderId];
      return next;
    });
    toast('Not sent');
  };

  const openWhatsAppFallback = (order: CheckinHistoryOrder, kind: 'rem' | 'off') => {
    const phone = cleanIndianPhone(order.customerPhone);
    if (!phone || !config) return;
    const trackUrl = `${window.location.origin}/track/${order.id}?checkin=${kind}`;
    const msg =
      kind === 'rem'
        ? `Hi from ${storeName || 'OrderUstaad'}! ${config.reminderMsg}\nOrder more to Token #${order.token}: ${trackUrl}`
        : `Hi from ${storeName || 'OrderUstaad'}! ${formatOfferMessage(
            config.offerTemplateIdx,
            offerItem?.name || 'Special',
            config.offerPrice
          )}\nAdd to Token #${order.token}: ${trackUrl}`;
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  const minsSinceServed = (servedAt: string) =>
    Math.max(0, Math.floor((nowTs - new Date(servedAt).getTime()) / 60000));

  const visibleOrders = orders.filter((o) => filter === 'all' || minsSinceServed(o.servedAt) <= 60);
  const isEnabled = config ? config.enabled : true;
  const offerSoldOut = Boolean(offerItem && offerItem.available === false);
  const highlightMin = config?.highlightAfterMin ?? 20;

  if (loading) {
    return <div className="p-8 text-center text-[#9A9184] text-sm">Loading check-in board…</div>;
  }

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-[#F5F0E8]">Check on tables</h2>
          <p className="text-xs text-[#9A9184] mt-0.5">
            Served orders, newest first. Tap Reminder or Offer to push to the customer's phone.
          </p>
        </div>
        {onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            className="h-9 px-3.5 rounded-lg border border-[#3A352E] bg-[#1C1A18] hover:border-[#E5B35C] text-xs font-bold text-[#F5F0E8] transition-colors"
          >
            ⚙ Check-in settings
          </button>
        )}
      </div>

      {/* Off Banner */}
      {!isEnabled && (
        <div className="rounded-xl border border-amber-500/40 bg-[#2E2410] px-4 py-3 text-xs font-semibold text-amber-300">
          Table check-in is off for this outlet. Turn it on in Check-in settings.
        </div>
      )}

      {/* Weekly KPI Strip */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-xl border border-[#3A352E] bg-[#1C1A18] p-3">
          <div className="text-[11px] text-[#9A9184]">Sent this week</div>
          <div className="text-2xl font-black text-[#F5F0E8] tabular-nums">{weeklyStats.sent}</div>
        </div>
        <div className="rounded-xl border border-[#3A352E] bg-[#1C1A18] p-3">
          <div className="text-[11px] text-[#9A9184]">Ordered again</div>
          <div className="text-2xl font-black text-[#5CC97B] tabular-nums">{weeklyStats.again}</div>
        </div>
        <div className="rounded-xl border border-[#3A352E] bg-[#1C1A18] p-3">
          <div className="text-[11px] text-[#9A9184]">Extra sales</div>
          <div className="text-2xl font-black text-[#5CC97B] tabular-nums">
            ₹{weeklyStats.extraSales.toLocaleString('en-IN')}
          </div>
        </div>
      </div>

      {/* Filter Pills */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setFilter('hr')}
          className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition-colors ${
            filter === 'hr'
              ? 'bg-[#E5B35C] text-[#1A1206] border-[#E5B35C]'
              : 'bg-[#1C1A18] text-[#9A9184] border-[#3A352E] hover:text-[#F5F0E8]'
          }`}
        >
          Served, last 1 hr
        </button>
        <button
          type="button"
          onClick={() => setFilter('all')}
          className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition-colors ${
            filter === 'all'
              ? 'bg-[#E5B35C] text-[#1A1206] border-[#E5B35C]'
              : 'bg-[#1C1A18] text-[#9A9184] border-[#3A352E] hover:text-[#F5F0E8]'
          }`}
        >
          All today ({orders.length})
        </button>
      </div>

      {/* Orders List */}
      <div className="rounded-2xl border border-[#3A352E] bg-[#1C1A18] divide-y divide-[#3A352E] overflow-hidden">
        {visibleOrders.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#9A9184]">
            {filter === 'hr' ? 'No orders served in the last hour.' : 'No completed orders yet today.'}
          </div>
        ) : (
          visibleOrders.map((row) => {
            const mins = minsSinceServed(row.servedAt);
            const isHot = mins >= highlightMin && row.reorderedAmount === 0;
            const phone = cleanIndianPhone(row.customerPhone);
            const canReachPhone = row.hasPush || Boolean(phone);
            const pending = pendingAction[row.id];
            const isTable = Boolean(row.tableId && !/^counter$/i.test(row.tableId));

            return (
              <div key={row.id} className="p-3.5 grid grid-cols-[60px_minmax(0,1fr)] gap-3.5 items-start">
                {/* Left Table / Takeaway Badge */}
                <div className="rounded-xl border-2 border-[#E5B35C]/70 bg-[#121110] py-1.5 px-1 text-center leading-tight">
                  <div className="text-lg font-black text-[#F5F0E8] truncate">
                    {isTable ? String(row.tableId).replace(/^Table\s*/i, '') : `#${row.token}`}
                  </div>
                  <div className="text-[9px] font-bold uppercase tracking-wider text-[#9A9184]">
                    {isTable ? 'TABLE' : 'COUNTER'}
                  </div>
                </div>

                {/* Right Content */}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="text-sm font-bold text-[#F5F0E8] truncate">
                      {row.customerName && row.customerName !== 'Counter Walk-up'
                        ? `${row.customerName} · `
                        : ''}
                      Token #{row.token}
                    </div>
                    <span
                      className={`text-xs font-semibold tabular-nums ${
                        isHot ? 'text-amber-400' : 'text-[#9A9184]'
                      }`}
                    >
                      ⏱ Served {mins} min ago
                    </span>
                  </div>

                  <div className="text-xs text-[#F5F0E8]/90 mt-1">
                    {row.items?.map((i) => `${i.qty}× ${i.name}`).join(' · ')}
                  </div>

                  <div className="text-[11px] text-[#9A9184] mt-1">
                    ₹{row.total} · {row.paymentMode} ·{' '}
                    {row.hasPush
                      ? 'Push alerts ready'
                      : phone
                      ? `Phone ••${phone.slice(-3)}`
                      : 'No phone alerts'}{' '}
                    · Ordered {formatTimeShort(row.createdAt)}
                  </div>

                  {/* Action Row */}
                  <div className="flex flex-wrap items-center gap-2 mt-2.5">
                    {isEnabled && (
                      <>
                        {!canReachPhone ? (
                          row.visitedAt ? (
                            <span className="px-3 py-1.5 rounded-full text-xs font-bold bg-[#15291B] text-[#5CC97B]">
                              ✓ Visited {formatTimeShort(row.visitedAt)}
                            </span>
                          ) : (
                            <>
                              <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-[#2E2410] text-amber-300">
                                No alerts · go to table
                              </span>
                              <button
                                type="button"
                                onClick={() => fireCheckinApi(row, 'visit')}
                                className="h-9 px-3 rounded-lg border border-[#3A352E] bg-[#26231F] hover:border-[#E5B35C] text-xs font-bold text-[#F5F0E8]"
                              >
                                Mark visited
                              </button>
                            </>
                          )
                        ) : pending ? (
                          <span className="h-9 px-3 rounded-lg bg-[#E5B35C] text-[#1A1206] text-xs font-bold inline-flex items-center gap-2.5">
                            Sending {pending === 'rem' ? 'Reminder' : 'Offer'}…
                            <button
                              type="button"
                              onClick={() => cancelUndo(row.id)}
                              className="px-2 py-0.5 rounded border border-[#1A1206] text-[11px] font-extrabold"
                            >
                              Undo
                            </button>
                          </span>
                        ) : (
                          <>
                            {row.reminderSentAt ? (
                              <span className="h-9 px-3 rounded-lg bg-[#26231F] text-[#9A9184] text-xs font-semibold inline-flex items-center">
                                ✓ Reminder {formatTimeShort(row.reminderSentAt)}
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => queueWithUndo(row, 'rem')}
                                className="h-9 px-3 rounded-lg border border-[#3A352E] bg-[#26231F] hover:border-[#F5F0E8] text-xs font-bold text-[#F5F0E8]"
                              >
                                🔔 Reminder
                              </button>
                            )}

                            {row.offerSentAt ? (
                              <span className="h-9 px-3 rounded-lg bg-[#26231F] text-[#9A9184] text-xs font-semibold inline-flex items-center">
                                ✓ Offer {formatTimeShort(row.offerSentAt)}
                              </span>
                            ) : offerSoldOut ? (
                              <span className="h-9 px-3 rounded-lg border border-dashed border-[#3A352E] text-[#9A9184] text-xs font-semibold inline-flex items-center">
                                🏷️ {offerItem?.name} sold out
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => queueWithUndo(row, 'off')}
                                className="h-9 px-3 rounded-lg border border-[#E5B35C] bg-[#E5B35C]/10 hover:bg-[#E5B35C]/20 text-xs font-bold text-[#E5B35C]"
                              >
                                🏷️ Offer
                              </button>
                            )}

                            {!row.hasPush && phone && (
                              <button
                                type="button"
                                onClick={() =>
                                  openWhatsAppFallback(row, row.offerSentAt ? 'off' : 'rem')
                                }
                                className="h-9 px-3 rounded-lg border border-[#5CC97B]/40 bg-[#15291B] text-[#5CC97B] text-xs font-bold"
                              >
                                WhatsApp ↗
                              </button>
                            )}
                          </>
                        )}
                      </>
                    )}

                    {row.reorderedAmount > 0 && (
                      <span className="px-3 py-1 rounded-full text-xs font-bold bg-[#15291B] text-[#5CC97B]">
                        🎉 Ordered again · ₹{row.reorderedAmount}
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => onReprint(row)}
                      className="h-9 px-3 rounded-lg border border-[#3A352E] bg-[#121110] text-[#E5B35C] hover:border-[#E5B35C] text-xs font-bold ml-auto"
                    >
                      🧾 Reprint
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}