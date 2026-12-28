// finalX — the one optional ask on the order tracker (Ylist #9) + "My data" sheet.
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  deleteMyData, getCustomerState, identify, inAppBrowser, linkGoogle, markAsked, nextAsk, saveProfile, sendWhatsappOtp,
  setConsent, verifyWhatsappOtp, type AskKind, type CustomerState,
} from '../utils/customerProfile';

const GOOGLE_CLIENT_ID = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_GOOGLE_CLIENT_ID) || '';

/** Prototype stand-in for Google's account chooser. Production: Google Identity Services with VITE_GOOGLE_CLIENT_ID. */
function DemoGoogleChooser({ onPick, onCancel }: { onPick: (email: string, name: string) => void; onCancel: () => void }) {
  return (
    <div className="fixed inset-0 z-[90] bg-black/50 grid place-items-center p-4" role="dialog" aria-label="Choose a Google account">
      <div className="w-full max-w-xs bg-white rounded-2xl p-4 text-[#1F1F1F] space-y-3 shadow-xl">
        <div className="text-center"><div className="text-2xl font-bold"><span className="text-[#4285F4]">G</span>oogle</div><div className="text-sm mt-1">Choose an account to continue</div><div className="text-[11px] text-[#5F6368]">Demo — no real Google sign-in in this prototype</div></div>
        <button type="button" data-testid="google-demo-account" onClick={() => onPick('ravi.demo@gmail.com', 'Ravi Patil')} className="w-full flex items-center gap-3 p-3 rounded-xl border border-[#DADCE0] text-left">
          <span className="w-8 h-8 rounded-full bg-[#7E57C2] text-white grid place-items-center font-bold">R</span>
          <span><span className="block text-sm font-semibold">Ravi Patil</span><span className="block text-xs text-[#5F6368]">ravi.demo@gmail.com</span></span>
        </button>
        <button type="button" onClick={onCancel} className="w-full min-h-[40px] text-sm text-[#1A73E8] font-semibold">Cancel</button>
      </div>
    </div>
  );
}

export function ProfilingCard({ vendorId, orderId, isReady, shopName }: { vendorId: string; orderId: string; isReady: boolean; shopName: string }) {
  const [state, setState] = useState<CustomerState | null>(() => getCustomerState(vendorId));
  const [ask, setAsk] = useState<AskKind | null>(null);
  const [phone, setPhone] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [alertsOk, setAlertsOk] = useState(false);
  const [name, setName] = useState('');
  const [vegOnly, setVegOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [chooser, setChooser] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (!vendorId) return;
    identify(vendorId).then(setState).catch(() => {});
  }, [vendorId, orderId]);
  useEffect(() => { if (state && isReady) setAsk(nextAsk(state, orderId)); }, [state, isReady, orderId]);

  if (!isReady || !ask || done === 'hidden') {
    return done && done !== 'hidden' ? <div className="mb-4 rounded-2xl bg-[#ECFDF3] text-[#166534] p-3 text-sm font-semibold" data-testid="profiling-done">{done}</div> : null;
  }

  const notNow = () => { markAsked(vendorId, orderId, true); setDone('hidden'); };
  const finish = (msg: string) => { markAsked(vendorId, orderId, false); setDone(msg); };

  const google = async (email: string, nm: string) => {
    setChooser(false); setBusy(true);
    try { const s = await linkGoogle(vendorId, `demo-id-token-${Date.now()}`, email, nm); setState(s); finish(`Saved ✓ Next time at ${shopName}, your usual is one tap away.`); }
    catch (e) { toast.error((e as Error).message || 'Google sign-in failed'); } finally { setBusy(false); }
  };

  return (
    <section className="mb-4 rounded-2xl border border-[#E5E7EB] bg-white p-4 space-y-3 text-[#111827]" data-testid={`profiling-${ask}`}>
      {ask === 'google' && (
        <>
          <div className="font-bold">Save your orders at {shopName}?</div>
          <p className="text-sm text-[#4B5563]">Reorder your usual in one tap next time. Optional — your order is already placed.</p>
          <button type="button" data-testid="google-continue" disabled={busy}
            onClick={() => { if (GOOGLE_CLIENT_ID && (window as unknown as { google?: unknown }).google) { toast('Google sign-in'); } else setChooser(true); }}
            className="w-full min-h-[48px] rounded-xl border border-[#DADCE0] bg-white font-semibold text-sm flex items-center justify-center gap-2">
            <span className="font-bold"><span className="text-[#4285F4]">G</span></span> Continue with Google
          </button>
          {chooser && <DemoGoogleChooser onPick={google} onCancel={() => setChooser(false)} />}
        </>
      )}
      {ask === 'whatsapp' && (
        <>
          <div className="font-bold">{state && state.orderCount >= 2 ? `Welcome back${state.profile.name ? `, ${state.profile.name}` : ''}! 👋` : 'Get your “order ready” on WhatsApp?'}</div>
          <p className="text-sm text-[#4B5563]">{inAppBrowser() && state && state.orderCount < 2 ? 'Google sign-in doesn’t work inside this app’s browser. Your WhatsApp number works instead.' : 'We’ll message you when your order is ready, even if this page is closed.'}</p>
          {!otpSent ? (
            <div className="space-y-2">
              <input data-testid="wa-phone" type="tel" inputMode="numeric" maxLength={14} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit mobile"
                className="w-full h-12 rounded-xl border border-[#D1D5DB] px-3 text-base" />
              <label className="flex items-start gap-2 text-xs text-[#4B5563]"><input type="checkbox" data-testid="wa-consent" checked={alertsOk} onChange={(e) => setAlertsOk(e.target.checked)} className="mt-0.5" />
                Send me order updates on WhatsApp from {shopName}. (Offers are a separate choice.)</label>
              <button type="button" data-testid="wa-send" disabled={busy || !alertsOk}
                onClick={async () => { setBusy(true); try { await sendWhatsappOtp(vendorId, phone); await setConsent(vendorId, 'order_updates', true); setOtpSent(true); toast('Code sent on WhatsApp (demo code: 123456)'); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } }}
                className="w-full min-h-[48px] rounded-xl bg-[#25D366] text-white font-bold text-sm disabled:opacity-40">Send code on WhatsApp</button>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-[#4B5563]">Enter the 6-digit code. Your earlier orders join your number only after this check.</p>
              <input data-testid="wa-otp" inputMode="numeric" maxLength={6} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} placeholder="123456"
                className="w-full h-12 rounded-xl border border-[#D1D5DB] px-3 text-base tracking-[0.3em]" />
              <button type="button" data-testid="wa-verify" disabled={busy || otp.length !== 6}
                onClick={async () => { setBusy(true); try { const s = await verifyWhatsappOtp(vendorId, phone, otp); setState(s); finish('Number saved ✓ We’ll WhatsApp you when orders are ready.'); } catch (e) { toast.error((e as Error).message || 'Wrong code'); } finally { setBusy(false); } }}
                className="w-full min-h-[48px] rounded-xl bg-[#111827] text-white font-bold text-sm disabled:opacity-40">Verify</button>
            </div>
          )}
        </>
      )}
      {ask === 'name_veg' && (
        <>
          <div className="font-bold">Want your name called at pickup?</div>
          <input data-testid="profile-name" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} placeholder="First name"
            className="w-full h-12 rounded-xl border border-[#D1D5DB] px-3 text-base" />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={vegOnly} onChange={(e) => setVegOnly(e.target.checked)} /> Show me veg dishes only</label>
          <button type="button" data-testid="profile-save" disabled={busy || !name.trim()}
            onClick={async () => { setBusy(true); try { const s = await saveProfile(vendorId, { name: name.trim(), vegOnly }); setState(s); finish(`Thanks ${name.trim()} ✓`); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } }}
            className="w-full min-h-[48px] rounded-xl bg-[#111827] text-white font-bold text-sm disabled:opacity-40">Save</button>
        </>
      )}
      {ask === 'offers' && (
        <>
          <div className="font-bold">You’re a regular here 🙌</div>
          <p className="text-sm text-[#4B5563]">Want {shopName}’s regular-only offers on WhatsApp? A few a month, stop anytime.</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" data-testid="offers-yes" onClick={async () => { await setConsent(vendorId, 'offers', true).then(setState).catch(() => {}); finish('Offers on ✓ Reply STOP anytime.'); }} className="min-h-[48px] rounded-xl bg-[#25D366] text-white font-bold text-sm">Yes, send offers</button>
            <button type="button" onClick={async () => { await setConsent(vendorId, 'offers', false).then(setState).catch(() => {}); finish('No offers — got it.'); }} className="min-h-[48px] rounded-xl border border-[#D1D5DB] font-semibold text-sm">No thanks</button>
          </div>
        </>
      )}
      <button type="button" data-testid="profiling-notnow" onClick={notNow} className="w-full min-h-[40px] text-sm text-[#6B7280]">Not now</button>
    </section>
  );
}

export function MyDataSheet({ vendorId, shopName, onClose }: { vendorId: string; shopName: string; onClose: () => void }) {
  const [s, setS] = useState<CustomerState | null>(() => getCustomerState(vendorId));
  const [confirmDel, setConfirmDel] = useState(false);
  useEffect(() => { identify(vendorId).then(setS).catch(() => {}); }, [vendorId]);
  return (
    <div className="fixed inset-0 z-[80] bg-black/50 flex items-end sm:items-center justify-center" role="dialog" aria-label="My data">
      <div className="w-full sm:max-w-sm bg-white text-[#111827] rounded-t-2xl sm:rounded-2xl p-4 space-y-3" data-testid="my-data">
        <h3 className="text-base font-extrabold">What {shopName} keeps about you</h3>
        <ul className="text-sm space-y-1 text-[#374151]">
          <li>Orders from this phone: <b data-testid="my-data-count">{s?.orderCount ?? 0}</b></li>
          <li>Google: <b>{s?.profile.google?.email || '—'}</b></li>
          <li>WhatsApp: <b>{s?.profile.phone ? `${s.profile.phone}${s.profile.phoneVerified ? ' ✓' : ''}` : '—'}</b></li>
          <li>Name: <b>{s?.profile.name || '—'}</b></li>
        </ul>
        {s && (['order_updates', 'offers'] as const).map((p) => (
          <label key={p} className="flex items-center justify-between text-sm min-h-[40px]">
            <span>{p === 'order_updates' ? 'Order updates on WhatsApp' : 'Offers on WhatsApp'}</span>
            <input type="checkbox" checked={!!s.consents[p]?.granted} onChange={async (e) => setS(await setConsent(vendorId, p, e.target.checked))} />
          </label>
        ))}
        {!confirmDel ? (
          <button type="button" data-testid="delete-my-data" onClick={() => setConfirmDel(true)} className="w-full min-h-[44px] rounded-xl border border-red-300 text-red-600 font-semibold text-sm">Delete my data</button>
        ) : (
          <button type="button" data-testid="delete-my-data-confirm" onClick={async () => { await deleteMyData(vendorId); toast.success('Your data is deleted'); onClose(); }} className="w-full min-h-[44px] rounded-xl bg-red-600 text-white font-bold text-sm">Yes, delete everything</button>
        )}
        <p className="text-[11px] text-[#6B7280]">Bills stay for GST records without your name or number.</p>
        <button type="button" onClick={onClose} className="w-full min-h-[44px] rounded-xl border border-[#D1D5DB] text-sm">Close</button>
      </div>
    </div>
  );
}
