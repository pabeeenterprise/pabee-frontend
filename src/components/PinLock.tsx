// finalX (UX-18, UX-32): one name ("Owner PIN"), the same keypad as everywhere else, says what is locked,
// and a way back in if the owner forgets the PIN (re-check through the login account, then set a new PIN).
import { useCallback, useState } from 'react';
import { useAuth, useUser } from '@clerk/react';
import toast from 'react-hot-toast';
import { PinPad } from './YlistShell';
import { rememberOwnerPin } from '../utils/ylistCore';

interface PinLockProps {
  vendorId: string;
  what?: string;
  onUnlocked: () => void;
  onCancel: () => void;
}

type Mode = 'enter' | 'create' | 'create2' | 'forgot' | 'reset' | 'reset2';

export default function PinLock({ vendorId, what, onUnlocked, onCancel }: PinLockProps) {
  const [mode, setMode] = useState<Mode>('enter');
  const [firstPin, setFirstPin] = useState('');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const { getToken } = useAuth();
  const { user } = useUser();
  const email = user?.primaryEmailAddress?.emailAddress || 'your login email';
  const API_URL = import.meta.env.VITE_API_URL || 'https://pabee-backend-asia.onrender.com';

  const post = useCallback(async (path: string, body: unknown) => {
    const token = await getToken();
    const res = await fetch(`${API_URL}/api/vendors/${vendorId}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    return res;
  }, [API_URL, getToken, vendorId]);

  const weak = (p: string) => /^(\d)\1{3}$/.test(p) || p === '1234';

  const onPin = useCallback(async (pin: string) => {
    if (mode === 'enter') {
      setLoading(true);
      try {
        const data = await (await post('/pin/verify', { pin })).json();
        if (data.isSetupRequired) { setMode('create'); toast('First time: create your 4-digit owner PIN.'); }
        else if (data.success) { void rememberOwnerPin(vendorId, pin); onUnlocked(); }
        else toast.error('Wrong PIN');
      } catch { toast.error('Network error — try again'); } finally { setLoading(false); }
      return;
    }
    if (mode === 'create' || mode === 'reset') {
      if (weak(pin)) { toast.error('Choose a less obvious PIN'); return; }
      setFirstPin(pin); setMode(mode === 'create' ? 'create2' : 'reset2'); return;
    }
    if (mode === 'create2' || mode === 'reset2') {
      if (pin !== firstPin) { toast.error('The two PINs did not match — start again'); setMode(mode === 'create2' ? 'create' : 'reset'); return; }
      setLoading(true);
      try {
        const res = mode === 'create2' ? await post('/pin', { pin }) : await post('/pin/reset', { code, pin });
        const ok = res.ok && (await res.json().catch(() => ({ success: true }))).success !== false;
        if (!ok) { toast.error(mode === 'reset2' ? 'That code is wrong or expired' : 'Could not save the PIN'); if (mode === 'reset2') setMode('forgot'); return; }
        void rememberOwnerPin(vendorId, pin);
        window.dispatchEvent(new CustomEvent('ou:pin-changed'));
        toast.success('Owner PIN saved');
        onUnlocked();
      } catch { toast.error('Network error — try again'); } finally { setLoading(false); }
    }
  }, [mode, firstPin, code, post, onUnlocked, vendorId]);

  const startForgot = async () => {
    setLoading(true);
    try {
      const res = await post('/pin/reset-request', {});
      if (!res.ok) throw new Error();
      setCode(''); setMode('forgot');
      toast.success(`Code sent to ${email}`);
    } catch { toast.error('Could not send the code — check internet'); } finally { setLoading(false); }
  };

  const titles: Record<Mode, [string, string]> = {
    enter: ['Owner PIN', what ? `${what} is owner-only. Enter your 4-digit owner PIN.` : 'This is owner-only. Enter your 4-digit owner PIN.'],
    create: ['Create owner PIN', 'Staff can still bill. Cash and settings will need this PIN.'],
    create2: ['Repeat owner PIN', 'Enter the same 4 digits again.'],
    forgot: ['Reset owner PIN', `We sent a 6-digit code to ${email}.`],
    reset: ['New owner PIN', 'Choose a new 4-digit PIN.'],
    reset2: ['Repeat new PIN', 'Enter the same 4 digits again.'],
  };

  return (
    <div className="fixed inset-0 z-[9999] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-label="Owner PIN" data-testid="pin-lock">
      <div className="w-full max-w-sm bg-[#1A1816] border border-[#3A352E] rounded-2xl p-4 space-y-3">
        {mode === 'forgot' ? (
          <div className="space-y-3">
            <h3 className="text-base font-extrabold text-[#F5F0E8]">{titles.forgot[0]}</h3>
            <p className="text-xs text-[#9A9184]">{titles.forgot[1]}</p>
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" aria-label="6-digit code"
              data-testid="pin-reset-code" className="w-full h-12 rounded-xl bg-[#121110] border border-[#3A352E] text-center text-xl tracking-[0.4em] text-[#F5F0E8]" />
            <button type="button" disabled={code.length !== 6} onClick={() => setMode('reset')} className="w-full min-h-[48px] rounded-xl bg-[#E5B35C] text-[#1A1206] font-bold disabled:opacity-40">Next</button>
            <button type="button" onClick={() => setMode('enter')} className="w-full min-h-[44px] text-xs text-[#9A9184]">Back</button>
          </div>
        ) : (
          <PinPad title={titles[mode][0]} subtitle={titles[mode][1]} busy={loading} onSubmit={onPin} onCancel={onCancel} />
        )}
        {mode === 'enter' && (
          <button type="button" data-testid="pin-forgot" onClick={startForgot} disabled={loading} className="w-full min-h-[44px] text-xs font-semibold text-[#E5B35C]">Forgot PIN?</button>
        )}
      </div>
    </div>
  );
}
