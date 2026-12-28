// finalX (OU-01, OU-02): one card per tracked order on the customer menu, each with its own
// status polling, ready alert and phone-notification opt-in. Logic moved here from CustomerMenu.
import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { playCustomerReadyAlert, unlockAudio } from '../utils/soundAlerts';
import { isWebPushSupported, subscribeForOrderPush } from '../utils/webPush';
import { type ActiveOrder, updateActiveOrder, removeActiveOrder } from '../utils/activeOrders';

interface Props {
  order: ActiveOrder;
  accent: string;
  themeVars: Record<string, string>;
  vendorName: string;
  onOpenTracker?: (orderId: string, vendorName?: string) => void;
}

const API_URL = import.meta.env.VITE_API_URL || 'https://pabee-backend-asia.onrender.com';

export default function ActiveOrderCard({ order, accent, themeVars, vendorName, onOpenTracker }: Props) {
  const [token, setToken] = useState<string | null>(order.token ?? null);
  const [status, setStatus] = useState<string>(order.status || 'pending');
  const pushSupported = useMemo(() => isWebPushSupported(), []);
  const [pushSubscribed, setPushSubscribed] = useState(() => localStorage.getItem(`pabee_push_${order.id}`) === '1');
  const [pushBusy, setPushBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    const check = async () => {
      try {
        const res = await fetch(`${API_URL}/api/orders/${order.id}/status`, { cache: 'no-store' });
        if (!res.ok || !alive) return;
        const data = await res.json();
        const next =
          data.status === 'cancelled' || data.kitchenStatus === 'cancelled' || data.status === 'rejected'
            ? 'cancelled'
            : data.kitchenStatus || data.status;
        const tok = data.token !== undefined && data.token !== null && Number(data.token) > 0 ? String(data.token) : null;
        if (tok) setToken(tok);
        if (next) setStatus(next);
        updateActiveOrder(order.id, { ...(tok ? { token: tok } : {}), ...(next ? { status: next } : {}) });
      } catch { /* retry next tick */ }
    };
    check();
    const t = setInterval(check, 5000);
    const onVis = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onVis);
    return () => { alive = false; clearInterval(t); document.removeEventListener('visibilitychange', onVis); };
  }, [order.id]);

  const isCancelled = status === 'cancelled' || status === 'rejected';
  const isDone = status === 'completed' || status === 'ready';
  const isAwaitingPayment = status === 'awaiting_payment';

  useEffect(() => {
    if (!isDone) return;
    const ringKey = `pabee_rung_${order.id}`;
    if (localStorage.getItem(ringKey)) return;
    localStorage.setItem(ringKey, 'true');
    const savedName = localStorage.getItem('ou_customer_name') || undefined;
    playCustomerReadyAlert(token || '', savedName);
    if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate([400, 150, 400, 150, 400]);
    toast.success(`Order #${token || ''} is ready! Please collect at the counter.`, { id: `order-ready-${order.id}`, duration: 10000, icon: '🔔' });
  }, [isDone, order.id, token]);

  const enablePush = async () => {
    if (pushBusy || pushSubscribed) return;
    unlockAudio();
    setPushBusy(true);
    try {
      const subscription = await subscribeForOrderPush();
      if (!subscription) { toast.error('Notifications blocked — allow them in browser settings to get alerts'); return; }
      const res = await fetch(`${API_URL}/api/orders/${order.id}/push-subscription`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subscription }),
      });
      if (!res.ok) throw new Error('save failed');
      localStorage.setItem(`pabee_push_${order.id}`, '1');
      setPushSubscribed(true);
      toast.success('We will alert this phone as soon as your order is ready');
    } catch {
      toast.error('Could not enable phone alert right now');
    } finally {
      setPushBusy(false);
    }
  };

  const dismiss = () => {
    removeActiveOrder(order.id);
    localStorage.removeItem(`pabee_push_${order.id}`);
  };

  return (
    <div className={`rounded-xl p-4 border ${themeVars.surface} ${themeVars.border} shadow-sm space-y-3`} data-order-id={order.id}>
      <div className="flex items-center justify-between">
        <div className="flex flex-col">
          <span className={`text-[11px] font-bold uppercase tracking-wider ${themeVars.text3}`}>Order Token</span>
          <span className="text-3xl font-extrabold leading-none mt-1" style={{ color: isCancelled ? '#EF4444' : accent }}>
            {token ? `#${token}` : '…'}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex flex-col items-end text-right">
            <span className={`text-[11px] font-bold uppercase tracking-wider ${themeVars.text3}`}>Status</span>
            <div className="flex items-center gap-2 mt-1">
              <span className={`w-2.5 h-2.5 rounded-full ${isCancelled ? 'bg-red-500' : isDone ? 'bg-green-500 animate-pulse' : 'bg-[#E5B35C] animate-pulse'}`} />
              <span className={`text-sm font-bold ${isCancelled ? 'text-red-500' : isDone ? 'text-green-500' : ''}`}>
                {(status === 'pending' || status === 'received') && 'Sent to Kitchen'}
                {status === 'preparing' && 'Preparing on stove 🔥'}
                {isAwaitingPayment && 'Confirming payment…'}
                {isDone && 'Ready! Collect at counter ✅'}
                {isCancelled && 'Order Cancelled by Shop'}
              </span>
            </div>
          </div>
          {(isDone || isCancelled) && (
            <button type="button" onClick={dismiss} aria-label={`Dismiss order ${token || ''}`} className={`w-10 h-10 rounded-full ${themeVars.surface2} flex items-center justify-center font-bold text-base`}>×</button>
          )}
        </div>
      </div>

      {onOpenTracker && !isCancelled && (
        <button type="button" onClick={() => onOpenTracker(order.id, vendorName)} className={`w-full pt-2.5 border-t ${themeVars.border} text-xs font-bold flex items-center justify-between min-h-[40px]`} style={{ color: accent }}>
          <span>Track live queue & alerts</span>
          <span>Open →</span>
        </button>
      )}

      {pushSupported && !isDone && !isCancelled && (
        <div className={`pt-2.5 border-t ${themeVars.border} flex items-center justify-between gap-2`}>
          {pushSubscribed ? (
            <span className={`text-xs font-semibold ${themeVars.successText}`}>🔔 Phone alert active — we'll ping you when ready</span>
          ) : (
            <>
              <span className={`text-xs ${themeVars.text2}`}>Want a ping if you lock your phone?</span>
              <button type="button" onClick={enablePush} disabled={pushBusy} style={{ backgroundColor: accent, color: '#1A1206' }} className="shrink-0 px-3 py-2 rounded-lg text-xs font-bold active:scale-95 transition-transform disabled:opacity-50">
                {pushBusy ? 'Enabling…' : '🔔 Notify me'}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
