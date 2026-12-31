// finalX — dashboard-wide pieces for the Ylist features:
// staff chip (who is billing), step-up PIN pad, owner alert bell, offline banner + sync loop.
import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Bell, User } from 'lucide-react';
import {
  apiFetch, checkOwnerPinOffline, failedOrders, flushActionLog, getCurrentStaff, isNetworkError, logAction, outboxOrders, rememberOwnerPin,
  requireStepUp, setCurrentStaff, setTokenGetter, syncOutbox, type StaffRef, type StepUpRequest,
} from '../utils/ylistCore';

interface StaffRow { id: string; name: string; role: 'owner' | 'staff' }

export function PinPad({ title, subtitle, onSubmit, onCancel, busy }: { title: string; subtitle?: string; onSubmit: (pin: string) => void; onCancel: () => void; busy?: boolean }) {
  const [pin, setPin] = useState('');
  useEffect(() => { if (pin.length === 4) { onSubmit(pin); setPin(''); } }, [pin, onSubmit]);
  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-base font-extrabold text-[#F5F0E8]">{title}</h3>
        {subtitle && <p className="text-xs text-[#9A9184] mt-1">{subtitle}</p>}
      </div>
      <div className="flex justify-center gap-2" aria-label="PIN digits">
        {[0, 1, 2, 3].map((i) => <span key={i} className={`w-3.5 h-3.5 rounded-full ${i < pin.length ? 'bg-[#E5B35C]' : 'bg-[#3A352E]'}`} />)}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '✕'].map((k) => (
          <button
            key={k}
            type="button"
            disabled={busy}
            data-testid={`pin-${k === '⌫' ? 'back' : k === '✕' ? 'cancel' : k}`}
            onClick={() => {
              if (k === '✕') onCancel();
              else if (k === '⌫') setPin((p) => p.slice(0, -1));
              else setPin((p) => (p.length < 4 ? p + k : p));
            }}
            className="h-14 rounded-xl bg-[#26231F] border border-[#3A352E] text-lg font-bold text-[#F5F0E8] active:scale-95"
          >{k}</button>
        ))}
      </div>
    </div>
  );
}

/** Who is on the counter. Every logged money action carries this name. */
export function StaffChip({ vendorId }: { vendorId: string }) {
  const [me, setMe] = useState<StaffRef | null>(() => getCurrentStaff(vendorId));
  const [open, setOpen] = useState(false);
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [picked, setPicked] = useState<StaffRow | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const on = () => setMe(getCurrentStaff(vendorId));
    window.addEventListener('ou:staff-changed', on);
    return () => window.removeEventListener('ou:staff-changed', on);
  }, [vendorId]);

  const openSheet = async () => {
    setOpen(true); setPicked(null);
    try { const r = await apiFetch(`/api/vendors/${vendorId}/staff`); const j = await r.json(); setStaff(j.staff || []); } catch { setStaff([]); }
  };

  const verify = useCallback(async (pin: string) => {
    if (!picked) return;
    setBusy(true);
    try {
      const r = await apiFetch(`/api/vendors/${vendorId}/staff/verify`, { method: 'POST', body: { staffId: picked.id, pin } });
      const j = await r.json();
      if (!j.success) { toast.error('Wrong PIN'); return; }
      const ref: StaffRef = { staffId: picked.id, name: picked.name.replace(/\s*\(owner\)/i, ''), role: picked.role, since: Date.now() };
      setCurrentStaff(vendorId, ref);
      logAction(vendorId, 'STAFF_LOGIN', { text: `${ref.name} started billing` });
      toast.success(`${ref.name} is billing now`);
      setOpen(false);
    } catch { toast.error('Could not check PIN — check internet'); } finally { setBusy(false); }
  }, [picked, vendorId]);

  return (
    <>
      <button type="button" data-testid="staff-chip" onClick={openSheet} aria-label={me ? `${me.name} is billing. Change` : 'Who’s billing? Choose staff'} title={me ? me.name : 'Who’s billing'}
        className={`h-9 px-2.5 rounded-lg border text-xs font-bold flex items-center gap-1 whitespace-nowrap max-w-[136px] md:max-w-full ${me ? 'border-[#3A352E] text-[#F5F0E8]' : 'border-amber-500/50 text-[#F2B33D] bg-amber-500/10'}`}>
        <User className="w-4 h-4 shrink-0" aria-hidden="true" /><span className="truncate md:hidden lg:inline">{me ? me.name : 'Who’s billing'}</span> ▾
      </button>
      {open && (
        <div className="fixed inset-0 z-[80] bg-black/70 flex items-end sm:items-center justify-center" role="dialog" aria-label="Choose staff">
          <div className="w-full sm:max-w-sm bg-[#1A1816] border border-[#3A352E] rounded-t-2xl sm:rounded-2xl p-4 space-y-3">
            {!picked ? (
              <>
                <h3 className="text-base font-extrabold">Who is billing now?</h3>
                <p className="text-xs text-[#9A9184]">Cancels, discounts and reprints are saved with this name.</p>
                <div className="grid grid-cols-2 gap-2">
                  {staff.map((s) => (
                    <button key={s.id} type="button" data-testid={`staff-${s.id}`} onClick={() => setPicked(s)}
                      className="min-h-[52px] rounded-xl bg-[#26231F] border border-[#3A352E] font-bold text-sm">{s.name}</button>
                  ))}
                </div>
                {me && <button type="button" onClick={() => { setCurrentStaff(vendorId, null); setOpen(false); }} className="w-full min-h-[44px] text-xs text-[#9A9184]">Sign out {me.name}</button>}
                <button type="button" onClick={() => setOpen(false)} className="w-full min-h-[44px] rounded-xl border border-[#3A352E] text-sm">Close</button>
              </>
            ) : (
              <PinPad title={`${picked.name}: enter your PIN`} subtitle={picked.role === 'owner' ? 'Owner PIN' : 'Staff PIN (4 digits)'} busy={busy} onSubmit={verify} onCancel={() => setPicked(null)} />
            )}
          </div>
        </div>
      )}
    </>
  );
}

/** Renders the PIN pad whenever requireStepUp() is called anywhere in the app. */
export function StepUpHost() {
  const [req, setReq] = useState<StepUpRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'enter' | 'forgot' | 'reset' | 'reset2'>('enter');
  const [code, setCode] = useState('');
  const [firstPin, setFirstPin] = useState('');

  const close = useCallback((result: StaffRef | null) => {
    setReq((cur) => {
      cur?.resolve(result);
      return null;
    });
    setMode('enter');
    setCode('');
    setFirstPin('');
  }, []);

  useEffect(() => {
    const on = (e: Event) => {
      setReq((e as CustomEvent<StepUpRequest>).detail);
      setMode('enter');
      setCode('');
      setFirstPin('');
    };
    window.addEventListener('ou:stepup', on);
    return () => window.removeEventListener('ou:stepup', on);
  }, []);

  const ownerNeeded = req
    ? req.owner || !getCurrentStaff(req.vendorId) || getCurrentStaff(req.vendorId)?.role === 'owner'
    : false;

  const startForgot = useCallback(async () => {
    if (!req) return;
    setBusy(true);
    try {
      const r = await apiFetch(`/api/vendors/${req.vendorId}/pin/reset-request`, {
        method: 'POST',
        body: {},
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        throw new Error(j.error || 'Could not send reset code');
      }
      setCode('');
      setMode('forgot');
      toast.success('6-digit reset code sent to your login email');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not send the code — check internet');
    } finally {
      setBusy(false);
    }
  }, [req]);

  const submit = useCallback(async (pin: string) => {
    if (!req) return;
    const me = getCurrentStaff(req.vendorId);
    const needOwner = req.owner || !me || me.role === 'owner';
    const staffId = needOwner ? 'st_owner' : me!.staffId;
    const owner: StaffRef = { staffId: 'st_owner', name: 'Owner', role: 'owner', since: Date.now() };

    if (mode === 'reset') {
      if (/^(\d)\1{3}$/.test(pin) || pin === '1234') {
        toast.error('Choose a less obvious PIN');
        return;
      }
      setFirstPin(pin);
      setMode('reset2');
      return;
    }

    if (mode === 'reset2') {
      if (pin !== firstPin) {
        toast.error('Those two PINs did not match');
        setMode('reset');
        return;
      }
      setBusy(true);
      try {
        const r = await apiFetch(`/api/vendors/${req.vendorId}/pin/reset`, {
          method: 'POST',
          body: { code, pin },
        });
        const j = await r.json().catch(() => ({ success: true }));
        if (!r.ok || j.success === false) {
          toast.error('That code is wrong or expired');
          setMode('forgot');
          return;
        }
        void rememberOwnerPin(req.vendorId, pin);
        window.dispatchEvent(new CustomEvent('ou:pin-changed'));
        toast.success('New owner PIN saved');
        close(owner);
      } catch {
        toast.error('Network error — try again');
      } finally {
        setBusy(false);
      }
      return;
    }

    setBusy(true);
    try {
      const r = await apiFetch(`/api/vendors/${req.vendorId}/staff/verify`, {
        method: 'POST',
        body: { staffId, pin },
      });
      const j = await r.json();
      if (!j.success) {
        toast.error('Wrong PIN');
        return;
      }
      if (needOwner) void rememberOwnerPin(req.vendorId, pin);
      close(needOwner ? owner : me);
    } catch (err) {
      if (needOwner && isNetworkError(err)) {
        const ok = await checkOwnerPinOffline(req.vendorId, pin);
        if (ok) {
          close(owner);
          return;
        }
        toast.error(
          ok === false
            ? 'Wrong PIN'
            : 'Owner PIN not saved on this phone yet — connect once to use it offline',
        );
      } else {
        toast.error('Could not check PIN');
      }
    } finally {
      setBusy(false);
    }
  }, [req, mode, firstPin, code, close]);

  if (!req) return null;

  const title =
    mode === 'reset'
      ? 'New owner PIN'
      : mode === 'reset2'
        ? 'Repeat new PIN'
        : req.owner
          ? 'Owner PIN needed'
          : 'Confirm with your PIN';

  const subtitle =
    mode === 'reset'
      ? 'Choose a new 4-digit owner PIN.'
      : mode === 'reset2'
        ? 'Enter the same 4 digits again.'
        : req.owner
          ? `${req.reason}. Only the owner can approve this.`
          : `${req.reason}. This is saved with your name and the owner is told.`;

  return (
    <div className="fixed inset-0 z-[90] bg-black/75 flex items-center justify-center p-4" role="dialog" aria-label="Confirm with PIN" data-testid="stepup">
      <div className="w-full max-w-sm bg-[#1A1816] border border-[#3A352E] rounded-2xl p-4 space-y-3">
        {mode === 'forgot' ? (
          <div className="space-y-3">
            <h3 className="text-base font-extrabold text-[#F5F0E8]">Reset owner PIN</h3>
            <p className="text-xs text-[#9A9184]">Enter the 6-digit code sent to your login email.</p>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              aria-label="6-digit code"
              data-testid="stepup-reset-code"
              className="w-full h-12 rounded-xl bg-[#121110] border border-[#3A352E] text-center text-xl tracking-[0.4em] text-[#F5F0E8]"
            />
            <button
              type="button"
              disabled={code.length !== 6}
              onClick={() => setMode('reset')}
              className="w-full min-h-[48px] rounded-xl bg-[#E5B35C] text-[#1A1206] font-bold disabled:opacity-40"
            >
              Next
            </button>
            <button
              type="button"
              onClick={() => setMode('enter')}
              className="w-full min-h-[44px] text-xs text-[#9A9184]"
            >
              Back
            </button>
          </div>
        ) : (
          <>
            <PinPad
              title={title}
              subtitle={subtitle}
              busy={busy}
              onSubmit={submit}
              onCancel={() => close(null)}
            />
            {mode === 'enter' && ownerNeeded && (
              <button
                type="button"
                data-testid="stepup-forgot"
                onClick={startForgot}
                disabled={busy}
                className="w-full min-h-[44px] text-xs font-semibold text-[#E5B35C]"
              >
                Forgot PIN?
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

interface AlertRow { id: string; type: string; staffName?: string; orderToken?: string | number; amount?: number; text?: string; at: string; ack: boolean }
const ALERT_LABEL: Record<string, string> = {
  ORDER_CANCEL: 'cancelled an order', UNDO_PAID: 'undid a payment', BILL_REPRINT: 'reprinted a bill again', DISCOUNT: 'gave a big discount',
  EXPENSE_DELETE: 'deleted an expense', EXPENSE_ADD: 'added a big expense', DAY_CLOSE: 'closed the day with a cash difference',
};

/** Owner's live feed of risky actions (production: web push to Mahesh's phone). */
export function OwnerAlertsBell({ vendorId }: { vendorId: string }) {
  const [me, setMe] = useState<StaffRef | null>(() => getCurrentStaff(vendorId));
  useEffect(() => { const on = () => setMe(getCurrentStaff(vendorId)); window.addEventListener('ou:staff-changed', on); return () => window.removeEventListener('ou:staff-changed', on); }, [vendorId]);
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [open, setOpen] = useState(false);
  const seen = useRef<Set<string>>(new Set());
  const load = useCallback(async () => {
    try {
      await flushActionLog(vendorId);
      const r = await apiFetch(`/api/vendors/${vendorId}/owner-alerts`);
      const j = await r.json();
      const list: AlertRow[] = (j.alerts || []).slice().reverse();
      list.forEach((a) => {
        if (!seen.current.has(a.id)) {
          seen.current.add(a.id);
          if (!a.ack && seen.current.size > 0) toast(`🔔 ${a.staffName || 'Staff'} ${ALERT_LABEL[a.type] || a.type}${a.amount ? ` (₹${a.amount})` : ''}`, { id: a.id, duration: 4000 });
        }
      });
      setAlerts(list);
    } catch { /* offline */ }
  }, [vendorId]);
  useEffect(() => { void load(); const i = window.setInterval(load, 8000); const on = () => load(); window.addEventListener('ou:log-written', on); return () => { window.clearInterval(i); window.removeEventListener('ou:log-written', on); }; }, [load]);
  const unread = alerts.filter((a) => !a.ack).length;
  // staff never see (or clear) alerts about themselves; production sends these to the owner's phone
  if (me && me.role !== 'owner') return null;
  return (
    <>
      <button type="button" data-testid="owner-alerts" onClick={() => setOpen(true)} aria-label={`Owner alerts: ${unread} new`}
        className="relative h-9 w-9 rounded-lg border border-[#3A352E] text-sm grid place-items-center">
        <Bell className="w-4 h-4" aria-hidden="true" />{unread > 0 && <span data-testid="owner-alerts-count" className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold grid place-items-center">{unread}</span>}
      </button>
      {open && (
        <div className="fixed inset-0 z-[80] bg-black/70 flex items-end sm:items-center justify-center" role="dialog" aria-label="Owner alerts">
          <div className="w-full sm:max-w-md max-h-[80dvh] overflow-y-auto bg-[#1A1816] border border-[#3A352E] rounded-t-2xl sm:rounded-2xl p-4 space-y-2">
            <h3 className="text-base font-extrabold">Exceptions today</h3>
            <p className="text-xs text-[#9A9184]">Only risky actions alert you here. Everything else is in the night summary (Cash → Close the day).</p>
            {alerts.length === 0 && <p className="text-sm text-[#9A9184] py-6 text-center">Nothing risky so far ✅</p>}
            {alerts.map((a) => (
              <div key={a.id} className={`rounded-xl border p-3 text-sm ${a.ack ? 'border-[#3A352E] opacity-70' : 'border-red-500/40 bg-red-500/5'}`}>
                <div className="font-bold">{a.staffName || 'Staff'} {ALERT_LABEL[a.type] || a.type}{a.orderToken ? ` #${a.orderToken}` : ''}{a.amount ? ` · ₹${a.amount}` : ''}</div>
                {a.text && <div className="text-xs text-[#9A9184] mt-0.5">{a.text}</div>}
                <div className="flex items-center justify-between mt-1">
                  <span className="text-[11px] text-[#9A9184]">{new Date(a.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>
                  {!a.ack && <button type="button" className="text-xs font-bold text-[#E5B35C] min-h-[32px] px-2" onClick={async () => { if (getCurrentStaff(vendorId)?.role !== 'owner') { const who = await requireStepUp(vendorId, 'Mark this alert as seen', { owner: true }); if (!who) return; } await apiFetch(`/api/vendors/${vendorId}/owner-alerts/${a.id}/ack`, { method: 'POST' }); void load(); }}>Seen</button>}
                </div>
              </div>
            ))}
            <button type="button" onClick={() => setOpen(false)} className="w-full min-h-[44px] rounded-xl border border-[#3A352E] text-sm">Close</button>
          </div>
        </div>
      )}
    </>
  );
}

/** Banner + background sync for bills saved on this phone while offline. */
export function OfflineSync({ vendorId, getToken }: { vendorId: string; getToken: () => Promise<string | null> }) {
  const [pending, setPending] = useState(() => outboxOrders(vendorId).length);
  const [refused, setRefused] = useState(() => failedOrders(vendorId).length);
  const [offline, setOffline] = useState(typeof navigator !== 'undefined' && navigator.onLine === false);
  useEffect(() => { setTokenGetter(getToken); }, [getToken]);
  const run = useCallback(async () => {
    const n = await syncOutbox(vendorId);
    void flushActionLog(vendorId);
    if (n > 0) toast.success(`${n} bill${n === 1 ? '' : 's'} synced`);
    setPending(outboxOrders(vendorId).length);
    setRefused(failedOrders(vendorId).length);
  }, [vendorId]);
  useEffect(() => {
    const changed = () => setPending(outboxOrders(vendorId).length);
    const goOn = () => { setOffline(false); void run(); };
    const goOff = () => setOffline(true);
    const netState = (e: Event) => setOffline((e as CustomEvent<boolean>).detail);
    window.addEventListener('ou:outbox-changed', changed);
    window.addEventListener('online', goOn);
    window.addEventListener('offline', goOff);
    window.addEventListener('ou:net-state', netState);
    const i = window.setInterval(() => { if (outboxOrders(vendorId).length) void run(); }, 7000);
    return () => { window.removeEventListener('ou:outbox-changed', changed); window.removeEventListener('online', goOn); window.removeEventListener('offline', goOff); window.removeEventListener('ou:net-state', netState); window.clearInterval(i); };
  }, [vendorId, run]);
  if (!offline && pending === 0 && refused === 0) return null;
  if (!offline && pending === 0 && refused > 0) return (
    <div role="alert" data-testid="outbox-refused" className="shrink-0 z-30 px-4 py-2 text-sm font-semibold bg-[#2E1A10] border-b border-red-500/30 text-red-300">
      ⚠️ {refused} offline bill{refused === 1 ? ' was' : 's were'} refused by the server — owner please check (Cash → Close the day).
    </div>
  );
  return (
    <div role="status" data-testid="offline-banner" className={`shrink-0 z-30 px-4 py-2 text-sm font-semibold flex items-center justify-between gap-2 border-b ${offline ? 'bg-[#2E1A10] border-orange-500/30 text-orange-300' : 'bg-[#13261A] border-green-500/30 text-[#5CC97B]'}`}>
      <span>{offline ? '📴 Offline — bills are saved on this phone and will sync.' : '🔄 Back online — syncing bills…'} {pending > 0 && <b data-testid="outbox-count">{pending} not synced</b>}</span>
      {!offline && pending > 0 && <button type="button" onClick={run} className="px-3 py-1 rounded-lg bg-[#5CC97B] text-[#0E1A12] text-xs font-bold">Sync now</button>}
    </div>
  );
}
