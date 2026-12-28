import { useState, useEffect, useMemo, useCallback } from 'react';
import { ProfilingCard } from './ProfilingCard';
import { flagOn } from '../utils/ylistCore';
import { getActiveOrder, updateActiveOrder, removeActiveOrder } from '../utils/activeOrders';
import toast from 'react-hot-toast';
import { playCustomerReadyAlert, unlockAudio } from '../utils/soundAlerts';
import { isWebPushSupported, subscribeForOrderPush } from '../utils/webPush';
import { parseCustomerLink, type ParsedCustomerLink } from '../utils/customerLinks';
import LinkPlatformIcon from './LinkPlatformIcon';

interface TrackedItem {
  name: string;
  qty: number;
  price: number;
}

interface CheckinPayload {
  reminderMsg?: string;
  offerTitle?: string;
  offerBody?: string;
  offerItemId?: string | null;
  offerItemName?: string;
  offerPrice?: number;
  regularPrice?: number;
  offerAvailable?: boolean;
}

interface OrderStatusPayload {
  id: string;
  token: number | string;
  status?: string;
  kitchenStatus?: string;
  paymentMode?: string;
  paymentStatus?: 'PENDING' | 'PAID' | 'FAILED' | string;
  pendingUpi?: { upiId?: string; qrImagePath?: string } | null;
  total?: number;
  vendorName?: string;
  customerLinks?: string[];
  items?: TrackedItem[];
  nowMakingToken?: number | string | null;
  queueTokens?: Array<number | string>;
  aheadCount?: number;
  etaMinutes?: number;
  servedAt?: string | null;
  reminderSentAt?: string | null;
  offerSentAt?: string | null;
  checkinPayload?: CheckinPayload | null;
}

export interface CheckinReorderPayload {
  parentOrderId: string;
  source: 'rem' | 'off';
  offerItemId?: string | null;
  offerItemName?: string;
  offerPrice?: number;
  regularPrice?: number;
}

type AlertCardState = 'off' | 'on' | 'blocked' | 'unsupported';

interface OrderTrackerProps {
  orderId: string;
  vendorNameFallback?: string;
  onBackToMenu: () => void;
  onStartCheckinReorder?: (payload: CheckinReorderPayload) => void;
}

export default function OrderTracker({
  orderId,
  vendorNameFallback = 'OrderUstaad',
  onBackToMenu,
  onStartCheckinReorder,
}: OrderTrackerProps) {
  const API_URL =
    import.meta.env.VITE_API_URL || 'https://pabee-backend-asia.onrender.com';

  const [data, setData] = useState<OrderStatusPayload>(() => ({
    id: orderId,
    token: getActiveOrder(orderId)?.token || '—',
    kitchenStatus: getActiveOrder(orderId)?.status || 'pending',
    vendorName: vendorNameFallback,
  }));
  const [itemsOpen, setItemsOpen] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);

  const pushSupported = useMemo(() => isWebPushSupported(), []);

  const getInitialAlertState = useCallback((): AlertCardState => {
    if (!pushSupported) return 'unsupported';
    if (typeof Notification !== 'undefined' && Notification.permission === 'denied') {
      return 'blocked';
    }
    if (localStorage.getItem(`pabee_push_${orderId}`) === '1') {
      return 'on';
    }
    return 'off';
  }, [orderId, pushSupported]);

  const [alertState, setAlertState] = useState<AlertCardState>(getInitialAlertState);

  useEffect(() => {
    const syncPermission = () => {
      if (!pushSupported) {
        setAlertState('unsupported');
        return;
      }
      if (typeof Notification !== 'undefined' && Notification.permission === 'denied') {
        setAlertState('blocked');
      } else if (localStorage.getItem(`pabee_push_${orderId}`) === '1') {
        setAlertState('on');
      }
    };

    const onVisible = () => {
      if (document.visibilityState === 'visible') syncPermission();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [orderId, pushSupported]);

  useEffect(() => {
    if (!orderId) return;
    let active = true;

    const poll = async () => {
      try {
        const res = await fetch(`${API_URL}/api/orders/${orderId}/status`, {
          cache: 'no-store',
        });
        if (!res.ok || !active) return;
        const json: OrderStatusPayload = await res.json();
        const nextStatus =
          json.status === 'cancelled' ||
          json.kitchenStatus === 'cancelled' ||
          json.status === 'rejected'
            ? 'cancelled'
            : json.kitchenStatus || json.status || 'pending';

        setData({ ...json, kitchenStatus: nextStatus });
        updateActiveOrder(orderId, {
          status: nextStatus,
          ...(json.token !== undefined && json.token !== null && Number(json.token) > 0 ? { token: String(json.token) } : {}),
        });
      } catch {
        // silent retry on next tick
      }
    };

    poll();
    const timer = window.setInterval(poll, 5000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') poll();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [orderId, API_URL]);

  const status = data.kitchenStatus || 'pending';
  const isReady = status === 'ready' || status === 'completed';
  const isMaking = status === 'preparing' || isReady;
  const isCancelled = status === 'cancelled' || status === 'rejected';
  const parsedLinks = useMemo<ParsedCustomerLink[]>(
    () =>
      (data.customerLinks ?? [])
        .map((url: string) => parseCustomerLink(url))
        .filter((item): item is ParsedCustomerLink => item !== null)
        .slice(0, 3),
    [data.customerLinks]
  );

  useEffect(() => {
    if (!orderId || !isReady) return;
    const ringKey = `pabee_rung_${orderId}`;
    if (localStorage.getItem(ringKey)) return;

    localStorage.setItem(ringKey, 'true');
    const savedName = localStorage.getItem('ou_customer_name') || undefined;
    playCustomerReadyAlert(data.token, savedName);
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate([400, 150, 400, 150, 400]);
    }
  }, [orderId, isReady, data.token]);

  const handleEnableAlerts = async () => {
    if (pushBusy) return;
    unlockAudio();

    if (!pushSupported) {
      setAlertState('unsupported');
      return;
    }

    if (typeof Notification !== 'undefined' && Notification.permission === 'denied') {
      setAlertState('blocked');
      return;
    }

    setPushBusy(true);
    try {
      const subscription = await subscribeForOrderPush();
      if (!subscription) {
        const denied =
          typeof Notification !== 'undefined' && Notification.permission === 'denied';
        setAlertState(denied ? 'blocked' : 'off');
        if (!denied) {
          toast.error('Please allow notifications when prompted');
        }
        return;
      }

      const res = await fetch(`${API_URL}/api/orders/${orderId}/push-subscription`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription }),
      });

      if (!res.ok) throw new Error('Push save failed');

      localStorage.setItem(`pabee_push_${orderId}`, '1');
      setAlertState('on');
      toast.success(`Alerts enabled for #${data.token}`);
    } catch {
      toast.error('Could not enable phone alerts right now');
    } finally {
      setPushBusy(false);
    }
  };

  const handleToggleAlerts = () => {
    if (pushBusy) return;
    if (alertState === 'on') {
      localStorage.removeItem(`pabee_push_${orderId}`);
      setAlertState('off');
      return;
    }
    handleEnableAlerts();
  };

  const aheadCount = typeof data.aheadCount === 'number' ? data.aheadCount : 0;
  const etaMinutes = typeof data.etaMinutes === 'number' ? data.etaMinutes : 5;
  const progress = isReady
    ? 1
    : status === 'preparing'
    ? 0.72
    : Math.max(0.28, Math.min(0.62, 0.62 - aheadCount * 0.1));

  const radius = 96;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - progress);

  const queueTokens =
    data.queueTokens && data.queueTokens.length > 0 ? data.queueTokens : [data.token];

  const normalizedMode = String(data.paymentMode || '').toUpperCase();
  const isPaid = String(data.paymentStatus || '').toUpperCase() === 'PAID';
  const isStaticUpiUnpaid = normalizedMode === 'UPI' && !isPaid;
  const normalizedPayStatus = String(data.paymentStatus || '').toUpperCase();
  const isPaymentFailed = normalizedPayStatus === 'FAILED' || status === 'expired';
  const isRazorpayPending =
  (normalizedMode === 'RAZORPAY' || normalizedMode === 'ONLINE') &&
  !isPaid &&
  !isPaymentFailed &&
  !isCancelled;

  const step1Label = isPaid ? 'Paid' : isStaticUpiUnpaid ? 'Unpaid' : 'Placed';

  const paymentLabel = isPaid
    ? normalizedMode === 'CASH'
      ? 'Paid in cash'
      : 'Paid by UPI'
    : normalizedMode === 'CASH'
    ? 'Pay at counter'
    : isStaticUpiUnpaid
    ? 'Awaiting UPI payment'
    : 'Awaiting payment';

  return (
    <div className="min-h-screen bg-[#FFFFFF] text-[#111827] font-sans flex flex-col">
      <div className="w-full max-w-md mx-auto px-5 pt-4 pb-8 flex-1 flex flex-col">
        {/* Top Bar */}
        <header className="flex items-center justify-between mb-6">
          <button
            type="button"
            onClick={onBackToMenu}
            className="h-9 px-3.5 rounded-full border border-[#E5E7EB] bg-white text-sm font-semibold text-[#111827] inline-flex items-center gap-1.5 hover:bg-[#F9FAFB] active:scale-95 transition-all"
          >
            <span aria-hidden="true">‹</span>
            <span>Menu</span>
          </button>

          <span className="text-sm font-semibold text-[#6B7280] truncate max-w-[60%]">
            {data.vendorName || vendorNameFallback}
          </span>
        </header>

        {/* HERO AREA: Ready Green Card OR Cancelled Card OR Circular Token Progress Ring */}
        {isPaymentFailed ? (
       <section className="rounded-2xl bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] px-6 py-8 text-center mb-6 space-y-3">
         <h2 className="text-2xl font-extrabold">Payment failed</h2>
         <p className="text-sm text-[#B91C1C]">
           Nothing was sent to the kitchen. If money was debited, Razorpay auto-refunds it within 5–7 days.
         </p>
         <button
              type="button"
              onClick={() => {
                removeActiveOrder(orderId);
                onBackToMenu();
              }}
              className="mt-2 inline-block text-xs font-semibold text-[#92400E] underline"
            >
              Didn't complete payment? Back to menu
            </button>
       </section>
     ) : isRazorpayPending ? (
       <section className="rounded-2xl border-[1.5px] border-[#E5A93B] bg-[#FFFBEB] px-6 py-10 text-center mb-6 space-y-3">
         <div className="w-10 h-10 border-4 border-[#FDE68A] border-t-[#D97706] rounded-full animate-spin mx-auto" />
         <h2 className="text-xl font-extrabold text-[#111827]">Confirming your payment…</h2>
         <p className="text-xs text-[#78591E] leading-relaxed">
           Waiting for confirmation from Razorpay. Keep this screen open — your kitchen token will appear automatically.
         </p>
       </section>
     ) : isReady ? (
          <section className="rounded-2xl bg-[#108A48] text-white px-6 py-10 text-center shadow-sm mb-6">
            <div className="w-10 h-10 mx-auto mb-3 grid place-items-center">
              <svg
                width="34"
                height="34"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
            </div>
            <p className="text-base font-medium opacity-95">Your food is ready</p>
            <div className="text-7xl font-black tracking-tight my-2 tabular-nums">
              #{data.token}
            </div>
            <p className="text-sm font-medium opacity-95">Collect it at the counter</p>
          </section>
        ) : isCancelled ? (
          <section className="rounded-2xl bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] px-6 py-8 text-center mb-6">
            <p className="text-xs font-bold uppercase tracking-wider mb-1">
              Token #{data.token}
            </p>
            <h2 className="text-2xl font-extrabold">Order Cancelled</h2>
            <p className="text-sm mt-2 text-[#B91C1C]">
              This order was cancelled by the shop. Please check at the counter.
            </p>
          </section>
        ) : (
          <section className="flex flex-col items-center mb-6">
            <div className="relative w-56 h-56 grid place-items-center">
              <svg
                viewBox="0 0 220 220"
                className="w-full h-full -rotate-90"
                aria-hidden="true"
              >
                <circle
                  cx="110"
                  cy="110"
                  r={radius}
                  fill="none"
                  stroke="#EEF0F3"
                  strokeWidth="10"
                />
                <circle
                  cx="110"
                  cy="110"
                  r={radius}
                  fill="none"
                  stroke="#1A73E8"
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeDashoffset}
                  className="transition-all duration-700 ease-out"
                />
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-4">
                <span className="text-xs font-medium text-[#6B7280]">Your token</span>
                <span className="text-6xl font-black tracking-tight text-[#111827] leading-none my-1.5 tabular-nums">
                  {data.token}
                </span>
                <span className="text-xs font-medium text-[#6B7280]">
                  {data.nowMakingToken
                    ? `Now making #${data.nowMakingToken}`
                    : status === 'preparing'
                    ? 'Preparing now'
                    : 'Sent to kitchen'}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-center gap-2 mt-4 flex-wrap">
              {queueTokens.map((tok, idx) => {
                const isMine =
                  String(tok) === String(data.token) && idx === queueTokens.length - 1;
                return (
                  <span
                    key={`${tok}-${idx}`}
                    className={`min-w-[34px] h-7 px-2 rounded-md text-xs font-bold grid place-items-center tabular-nums ${
                      isMine
                        ? 'bg-[#18181B] text-white'
                        : 'bg-[#F3F4F6] text-[#4B5563] border border-[#E5E7EB]'
                    }`}
                  >
                    {tok}
                  </span>
                );
              })}
            </div>

            <div className="flex items-center justify-center gap-4 mt-3 text-sm font-semibold text-[#1F2937]">
              <span className="inline-flex items-center gap-1.5">
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#6B7280"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                  <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
                {aheadCount === 0 ? "You're up next" : `${aheadCount} ahead`}
              </span>

              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#6B7280"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 7v5l3 2" />
                </svg>
                ~{etaMinutes} min
              </span>
            </div>
          </section>
        )}

        {/* 3-Step Horizontal Stepper (Paid/Placed/Unpaid -> Making -> Ready) */}
        {!isCancelled && !isRazorpayPending && !isPaymentFailed && (
          <section className="border-t border-[#E5E7EB] pt-5 pb-4">
            <div className="relative flex items-start justify-between px-4">
              <div className="absolute left-12 right-12 top-5 h-[2px] bg-[#E5E7EB]" />
              <div
                className="absolute left-12 top-5 h-[2px] bg-[#108A48] transition-all duration-500"
                style={{
                  width: isReady ? 'calc(100% - 6rem)' : isMaking ? 'calc(50% - 3rem)' : '0%',
                }}
              />

              {/* Step 1 */}
              <div className="relative z-10 flex flex-col items-center gap-1.5">
                <div
                  className={`w-10 h-10 rounded-full text-white grid place-items-center ${
                    isStaticUpiUnpaid ? 'bg-[#E59819]' : 'bg-[#108A48]'
                  }`}
                >
                  {isStaticUpiUnpaid ? (
                    <span className="text-base font-black">!</span>
                  ) : (
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M5 13l4 4L19 7" />
                    </svg>
                  )}
                </div>
                <span className="text-xs font-bold text-[#111827]">{step1Label}</span>
              </div>

              {/* Step 2: Making */}
              <div className="relative z-10 flex flex-col items-center gap-1.5">
                <div
                  className={`w-10 h-10 rounded-full grid place-items-center border transition-colors ${
                    isMaking
                      ? 'bg-[#108A48] border-[#108A48] text-white'
                      : 'bg-white border-[#E5E7EB] text-[#9CA3AF]'
                  }`}
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M12 2c.5 3.5-2.5 5.5-2.5 9a4.5 4.5 0 0 0 9 0c0-3.5-2.5-6-3.5-7 0 2-1 3-2 3 0-2 0-3.5-1-5z" />
                  </svg>
                </div>
                <span
                  className={`text-xs ${
                    isMaking ? 'font-bold text-[#111827]' : 'font-medium text-[#9CA3AF]'
                  }`}
                >
                  Making
                </span>
              </div>

              {/* Step 3: Ready */}
              <div className="relative z-10 flex flex-col items-center gap-1.5">
                <div
                  className={`w-10 h-10 rounded-full grid place-items-center border transition-colors ${
                    isReady
                      ? 'bg-[#108A48] border-[#108A48] text-white'
                      : 'bg-white border-[#E5E7EB] text-[#9CA3AF]'
                  }`}
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                    <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                  </svg>
                </div>
                <span
                  className={`text-xs ${
                    isReady ? 'font-bold text-[#111827]' : 'font-medium text-[#9CA3AF]'
                  }`}
                >
                  Ready
                </span>
              </div>
            </div>
          </section>
        )}

        {/* Unpaid Static UPI Payment Prompt */}
        {isStaticUpiUnpaid && !isCancelled && (
          <section className="rounded-2xl border-[1.5px] border-[#E5A93B] bg-[#FFFBEB] p-4 mb-4 space-y-2.5 text-center">
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#9A5B00]">
              Payment pending · not yet verified
            </p>
            <p className="text-sm font-bold text-[#111827]">
              Pay {typeof data.total === 'number' ? `₹${Math.round(data.total)}` : 'now'} via UPI & show receipt at counter
            </p>
            {data.pendingUpi?.qrImagePath && (
              <img
                src={data.pendingUpi.qrImagePath}
                alt="Shop UPI QR"
                className="w-40 h-40 mx-auto rounded-xl border border-[#E5E7EB] bg-white object-contain p-1"
              />
            )}
            {data.pendingUpi?.upiId && (
              <a
                href={`upi://pay?pa=${encodeURIComponent(data.pendingUpi.upiId)}&pn=${encodeURIComponent(
                  data.vendorName || vendorNameFallback
                )}&am=${encodeURIComponent(String(Math.round(data.total || 0)))}&cu=INR&tn=${encodeURIComponent(
                  `Order #${data.token}`
                )}`}
                className="inline-flex items-center justify-center w-full h-11 rounded-xl bg-[#111827] text-white text-sm font-bold active:scale-[0.98] transition-transform"
              >
                Open UPI App ({data.pendingUpi.upiId})
              </a>
            )}
          </section>
        )}

        {/* Expandable Payment & Items Summary */}
        <section className="border-t border-[#F3F4F6] py-3 mb-4">
          <button
            type="button"
            onClick={() => setItemsOpen((v) => !v)}
            className="w-full flex items-center gap-2 text-left text-sm text-[#4B5563] font-medium"
          >
            <span className="text-[10px] text-[#6B7280]">{itemsOpen ? '▼' : '▶'}</span>
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#6B7280"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z" />
            </svg>
            <span>
              {paymentLabel}
              {typeof data.total === 'number' ? `, ₹${Math.round(data.total)}` : ''}.{' '}
              <span className="underline">See items</span>
            </span>
          </button>

          {itemsOpen && (
            <div className="mt-2.5 ml-5 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] p-3 space-y-1.5 text-sm">
              {data.items && data.items.length > 0 ? (
                data.items.map((item, idx) => (
                  <div key={idx} className="flex items-center justify-between">
                    <span className="text-[#1F2937] font-medium">
                      {item.qty}× {item.name}
                    </span>
                    <span className="text-[#6B7280] tabular-nums">
                      ₹{Math.round(item.price * item.qty)}
                    </span>
                  </div>
                ))
              ) : (
                <p className="text-xs text-[#6B7280]">Loading ordered items…</p>
              )}
            </div>
          )}
        </section>

        {/* BIG ALERT CARD (States 1, 2, 3 + iOS/Unsupported Fallback) */}
        {!isReady && !isCancelled && !isRazorpayPending && !isPaymentFailed && (
          <section className="mb-4">
            {alertState === 'off' && (
              <div className="rounded-2xl border-[1.5px] border-[#E5A93B] bg-[#FFFBEB] p-4 flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-full bg-[#E59819] text-white grid place-items-center shrink-0">
                  <svg
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                    <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                  </svg>
                </div>

                <div className="flex-1 min-w-0">
                  <h3 className="text-[15px] font-bold text-[#111827] leading-snug">
                    Get an alert when it's ready
                  </h3>
                  <p className="text-xs text-[#78591E] mt-1 leading-relaxed">
                    Works even if your screen is off. No need to keep watching.
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={false}
                  aria-label="Enable order ready alerts"
                  disabled={pushBusy}
                  onClick={handleToggleAlerts}
                  className="w-14 h-8 rounded-full bg-[#C9B694] p-1 flex items-center transition-colors shrink-0 disabled:opacity-50"
                >
                  <span className="w-6 h-6 rounded-full bg-white shadow" />
                </button>
              </div>
            )}

            {alertState === 'on' && (
              <div className="rounded-2xl border-[1.5px] border-[#3FA36C] bg-[#EDF9F2] p-4 flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-full bg-[#108A48] text-white grid place-items-center shrink-0">
                  <svg
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                    <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                  </svg>
                </div>

                <div className="flex-1 min-w-0">
                  <h3 className="text-[15px] font-bold text-[#111827] leading-snug">
                    Alerts are on
                  </h3>
                  <p className="text-xs text-[#1E6B42] mt-1 leading-relaxed">
                    We'll ping you when #{data.token} is ready, even if your screen is off.
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={true}
                  aria-label="Disable order ready alerts"
                  disabled={pushBusy}
                  onClick={handleToggleAlerts}
                  className="w-14 h-8 rounded-full bg-[#108A48] p-1 flex items-center justify-end transition-colors shrink-0 disabled:opacity-50"
                >
                  <span className="w-6 h-6 rounded-full bg-white shadow" />
                </button>
              </div>
            )}

            {alertState === 'blocked' && (
              <div className="rounded-2xl border-[1.5px] border-[#E5928A] bg-[#FEF4F3] p-4 space-y-3.5">
                <div className="flex items-start gap-3.5">
                  <div className="w-12 h-12 rounded-full bg-[#C93B2B] text-white grid place-items-center shrink-0">
                    <svg
                      width="24"
                      height="24"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                      <path d="M18.63 13A17.89 17.89 0 0 1 18 8" />
                      <path d="M6.26 6.26A5.86 5.86 0 0 0 6 8c0 7-3 9-3 9h14" />
                      <path d="M18 8a6 6 0 0 0-9.33-5" />
                      <line x1="1" y1="1" x2="23" y2="23" />
                    </svg>
                  </div>

                  <div className="flex-1 min-w-0">
                    <h3 className="text-[15px] font-bold text-[#111827] leading-snug">
                      Alerts are blocked on this phone
                    </h3>
                    <p className="text-xs text-[#8F352B] mt-1 leading-relaxed">
                      Open your browser's site settings, allow notifications for
                      OrderUstaad, then tap Try again. Until then, keep this screen open.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={pushBusy}
                  onClick={handleEnableAlerts}
                  className="w-full h-11 rounded-xl border border-[#E5D5D3] bg-white text-sm font-bold text-[#111827] flex items-center justify-center gap-2 hover:bg-[#FFFDFD] active:scale-[0.98] transition-all"
                >
                  <span aria-hidden="true">↻</span>
                  <span>{pushBusy ? 'Checking…' : 'Try again'}</span>
                </button>
              </div>
            )}

            {alertState === 'unsupported' && (
              <div className="rounded-2xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-full bg-[#E5E7EB] text-[#374151] grid place-items-center shrink-0">
                  🔔
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-sm font-bold text-[#111827]">
                    Keep this tab open for ready alerts
                  </h3>
                  <p className="text-xs text-[#6B7280] mt-0.5 leading-relaxed">
                    Your browser doesn't support background notifications, so we'll
                    ring right here when #{data.token} is ready.
                  </p>
                </div>
              </div>
            )}
          </section>
        )}

        {/* finalX (Ylist #9): one optional ask, only after the food is ready */}
        {flagOn('profiling') && (
        <ProfilingCard
          vendorId={getActiveOrder(orderId)?.vendorId || (() => { try { return localStorage.getItem('pabee_last_vendor') || ''; } catch { return ''; } })()}
          orderId={orderId}
          isReady={isReady}
          shopName={data.vendorName || vendorNameFallback}
        />
        )}

        {/* Live Table Check-in Offer & Reminder Cards */}
        {isReady && data.checkinPayload && (
          <section className="mb-4 space-y-2.5">
            {data.checkinPayload.offerTitle &&
              data.checkinPayload.offerAvailable !== false && (
                <div className="rounded-2xl bg-[#17181A] text-white p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#E5B35C]">
                      Special offer for Token #{data.token}
                    </div>
                    <div className="text-base font-extrabold leading-snug mt-0.5">
                      {data.checkinPayload.offerItemName}
                    </div>
                    <p className="text-xs text-neutral-300 mt-0.5">
                      {data.checkinPayload.offerBody}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (onStartCheckinReorder) {
                        onStartCheckinReorder({
                          parentOrderId: orderId,
                          source: 'off',
                          offerItemId: data.checkinPayload?.offerItemId,
                          offerItemName: data.checkinPayload?.offerItemName,
                          offerPrice: data.checkinPayload?.offerPrice,
                          regularPrice: data.checkinPayload?.regularPrice,
                        });
                      } else {
                        onBackToMenu();
                      }
                    }}
                    className="shrink-0 px-3.5 py-2 rounded-xl bg-[#E5B35C] text-[#1A1206] text-sm font-extrabold active:scale-95 transition-transform"
                  >
                    ₹{data.checkinPayload.offerPrice}
                  </button>
                </div>
              )}

            {data.checkinPayload.reminderMsg && (
              <div className="rounded-2xl border border-[#E5E7EB] bg-[#F9FAFB] p-4">
                <div className="text-xs font-medium text-[#6B7280]">
                  Message from {data.vendorName || vendorNameFallback}
                </div>
                <p className="text-base font-extrabold text-[#111827] mt-1">
                  {data.checkinPayload.reminderMsg}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    if (onStartCheckinReorder) {
                      onStartCheckinReorder({ parentOrderId: orderId, source: 'rem' });
                    } else {
                      onBackToMenu();
                    }
                  }}
                  className="mt-3 w-full h-10 rounded-xl bg-[#111827] text-white text-xs font-bold active:scale-[0.98] transition-transform"
                >
                  Order more to Token #{data.token}
                </button>
              </div>
            )}
          </section>
        )}

        {isReady && parsedLinks.length > 0 && (
          <section className="mb-4 space-y-2.5">
            <h3 className="text-[15px] font-bold text-[#111827] px-0.5">
              Liked it? Stay in touch
            </h3>

            <div className="space-y-2.5">
              {parsedLinks.map((link, idx) => (
                <a
                  key={`${link.url}-${idx}`}
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full rounded-2xl border border-[#E5E7EB] bg-white px-3.5 py-3 flex items-center gap-3.5 hover:bg-[#F9FAFB] active:scale-[0.99] transition-all"
                >
                  <LinkPlatformIcon
                    platform={link.platform}
                    bgColor={link.bgColor}
                    textColor={link.textColor}
                    borderColor={link.borderColor}
                    size={42}
                  />

                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold text-[#111827] truncate">
                      {link.title}
                    </div>
                    <div className="text-xs text-[#6B7280] truncate mt-0.5">
                      {link.subtitle}
                    </div>
                  </div>

                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#9CA3AF"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="shrink-0"
                    aria-hidden="true"
                  >
                    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                    <polyline points="15 3 21 3 21 9" />
                    <line x1="10" y1="14" x2="21" y2="3" />
                  </svg>
                </a>
              ))}
            </div>
          </section>
        )}

        {/* Bottom Action */}
        <button
          type="button"
          onClick={onBackToMenu}
          className="w-full h-12 rounded-xl border border-[#E5E7EB] bg-white text-sm font-bold text-[#111827] flex items-center justify-center gap-1.5 hover:bg-[#F9FAFB] active:scale-[0.99] transition-all"
        >
          {isReady ? (
            <span>See the full menu</span>
          ) : (
            <>
              <span>+</span>
              <span>Order something more</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}