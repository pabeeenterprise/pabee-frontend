// finalX (OU-29): first-run setup. Shows until the steps a stall needs before its first customer are done.
// finalX (UX-19/24/25/26): adds "Set your owner PIN" (after the 4 customer-facing steps — FinalX's order is kept,
// because those 4 decide whether customers can order), names the QR "Table QR", gives step 6 a "Try it"
// button, and tells the header how many must-do steps are left.
import { useEffect, useState, useCallback } from 'react';
import { useAuth } from '@clerk/react';
import { isStaffLockOn } from '../utils/staffLock';
import { tableOrderUrl } from './MyQRCode';

type Target = 'menu' | 'payment-settings' | 'qr-code' | 'settings' | 'security' | 'try';
interface Step { id: string; label: string; hint: string; done: boolean; target: Target | null; required: boolean; cta?: string }

const QR_KEY = (v: string) => `ou_qr_downloaded_${v}`;
const HIDE_KEY = (v: string) => `ou_setup_hidden_${v}`;
export const markQrDownloaded = (vendorId: string) => { try { localStorage.setItem(QR_KEY(vendorId), '1'); } catch { /* ignore */ } };

export default function SetupChecklist({ vendorId, onGo }: { vendorId: string; onGo: (t: Exclude<Target, 'try'>) => void }) {
  const { getToken } = useAuth();
  const API_URL = import.meta.env.VITE_API_URL || 'https://pabee-backend-asia.onrender.com';
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(HIDE_KEY(vendorId)) === '1'; } catch { return false; } });

  const load = useCallback(async () => {
    try {
      const token = await getToken();
      const h = { Authorization: `Bearer ${token}` };
      const [menuR, payR, salesR, profR] = await Promise.allSettled([
        fetch(`${API_URL}/api/vendors/${vendorId}/menu-editor`, { headers: h, cache: 'no-store' }),
        fetch(`${API_URL}/api/vendors/${vendorId}/payment`, { headers: h, cache: 'no-store' }),
        fetch(`${API_URL}/api/vendors/${vendorId}/sales?days=30`, { headers: h, cache: 'no-store' }),
        fetch(`${API_URL}/api/vendors/${vendorId}/profile`, { headers: h, cache: 'no-store' }),
      ]);
      const json = async (r: PromiseSettledResult<Response>) => (r.status === 'fulfilled' && r.value.ok ? r.value.json() : null);
      const [menu, pay, sales, prof] = await Promise.all([json(menuR), json(payR), json(salesR), json(profR)]);
      const dishCount = (menu?.items || []).length;
      const payReady = !!pay && pay.isActive !== false && (
        (pay.paymentType === 'UPI' && !!pay.upiId) || (pay.paymentType === 'RAZORPAY' && !!pay.razorpayKeyId && !!pay.hasRazorpaySecret)
      );
      const hasOrder = (sales?.orders || []).length > 0;
      const qrDone = (() => { try { return localStorage.getItem(QR_KEY(vendorId)) === '1'; } catch { return false; } })();
      const profileDone = !!prof?.name && prof.name !== 'Your Stall';
      const pinDone = isStaffLockOn(vendorId);
      setSteps([
        { id: 'profile', label: 'Name your stall', hint: 'Shown to customers on the menu, bill and Table QR', done: profileDone, target: 'settings', required: true },
        { id: 'menu', label: `Add your dishes${dishCount ? ` (${dishCount} added)` : ''}`, hint: 'At least 3 dishes with prices — or import a photo of your menu board', done: dishCount >= 3, target: 'menu', required: true },
        { id: 'pay', label: 'Add your UPI ID', hint: 'Customers pay you directly — money goes straight to your bank', done: payReady, target: 'payment-settings', required: true },
        { id: 'qr', label: 'Print your Table QR', hint: 'Download it and stick it on tables / the counter', done: qrDone, target: 'qr-code', required: true },
        { id: 'pin', label: 'Set your owner PIN', hint: 'Before staff start: they can bill, but cash and settings need your PIN', done: pinDone, target: 'security', required: false },
        { id: 'test', label: 'Place one test order', hint: 'Order a chai from your own menu, then mark it ready here', done: hasOrder, target: 'try', required: false, cta: 'Try it' },
      ]);
    } catch {
      setSteps(null);
    }
  }, [API_URL, getToken, vendorId]);

  useEffect(() => { load(); const t = setInterval(load, 30000); const on = () => load(); window.addEventListener('ou:pin-changed', on); return () => { clearInterval(t); window.removeEventListener('ou:pin-changed', on); }; }, [load]);

  const requiredLeft = steps ? steps.filter((s) => s.required && !s.done).length : 0;
  useEffect(() => { window.dispatchEvent(new CustomEvent('ou:setup-status', { detail: requiredLeft })); }, [requiredLeft]);

  if (!steps || hidden) return null;
  const doneCount = steps.filter((s) => s.done).length;
  if (doneCount === steps.length) return null;

  return (
    <section aria-label="Set up your stall" data-testid="setup-checklist" className="m-4 mb-0 rounded-2xl border border-[#E5B35C]/40 bg-[#1C1A18] p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-white">Set up your stall · {doneCount} of {steps.length} done</h2>
          <p className="text-xs text-[#9A9184] mt-0.5">
            {requiredLeft > 0 ? `About 10 minutes. Customers can order once steps 1–4 are done (${requiredLeft} left).` : 'Customers can order now. Two quick steps left.'}
          </p>
        </div>
        <button type="button" className="text-xs text-[#9A9184] underline shrink-0 min-h-[44px] px-1" onClick={() => { try { localStorage.setItem(HIDE_KEY(vendorId), '1'); } catch { /* ignore */ } setHidden(true); }}>Hide</button>
      </div>
      <div className="h-1.5 rounded-full bg-[#26231F] mt-3 overflow-hidden">
        <div className="h-full bg-[#E5B35C]" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
      </div>
      <ol className="mt-3 space-y-2">
        {steps.map((s, i) => (
          <li key={s.id} className="flex items-center gap-3" data-testid={`setup-${s.id}`}>
            <span className={`w-6 h-6 rounded-full grid place-items-center text-xs font-bold shrink-0 ${s.done ? 'bg-[#5CC97B] text-[#0E1A12]' : 'bg-[#26231F] text-[#C7BFB2]'}`}>{s.done ? '✓' : i + 1}</span>
            <div className="flex-1 min-w-0">
              <div className={`text-sm font-semibold ${s.done ? 'text-[#9A9184] line-through' : 'text-white'}`}>{s.label}</div>
              {!s.done && <div className="text-xs text-[#9A9184]">{s.hint}</div>}
            </div>
            {!s.done && s.target && (
              <button
                type="button"
                onClick={() => {
                  if (s.target === 'try') window.open(tableOrderUrl(vendorId, 'Test'), '_blank', 'noopener');
                  else onGo(s.target!);
                }}
                className="min-h-[44px] px-3 rounded-lg bg-[#E5B35C] text-[#1A1206] text-xs font-bold shrink-0"
              >{s.cta || 'Do it'}</button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
