// finalX (UX-17, UX-19): one place for the owner PIN and the staff who bill.
// Every change here needs the owner's PIN (requireStepUp owner) — staff can't add themselves or reset PINs.
import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '@clerk/react';
import { isStaffLockOn, setStaffLock, lockNow } from '../utils/staffLock';
import { apiFetch, logAction, rememberOwnerPin, requireStepUp } from '../utils/ylistCore';
import { friendlyError } from '../utils/friendlyError';

interface StaffRow { id: string; name: string; role: 'owner' | 'staff' }
const weak = (p: string) => /^(\d)\1{3}$/.test(p) || p === '1234';
const pinInput = 'w-full min-w-0 h-12 bg-[#121110] border border-[#3A352E] text-white rounded-xl px-3 text-center tracking-[0.4em] text-lg';

export default function SecuritySettings({ vendorId }: { vendorId: string }) {
  const { getToken } = useAuth();
  const [lockOn, setLockOn] = useState(() => isStaffLockOn(vendorId));
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [saving, setSaving] = useState(false);
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [adding, setAdding] = useState(false);
  const [nName, setNName] = useState('');
  const [nPin, setNPin] = useState('');
  const [nPin2, setNPin2] = useState('');
  const [editing, setEditing] = useState<{ id: string; kind: 'rename' | 'pin'; value: string; value2: string } | null>(null);

  const load = useCallback(async () => {
    try { const r = await apiFetch(`/api/vendors/${vendorId}/staff`); const j = await r.json(); setStaff(j.staff || []); } catch { /* offline */ }
  }, [vendorId]);
  useEffect(() => { void load(); }, [load]);

  const owner = async (reason: string) => {
    // first-time setup (no PIN yet) is the owner on their own phone — no PIN to ask for
    if (!isStaffLockOn(vendorId)) return true;
    return !!(await requireStepUp(vendorId, reason, { owner: true }));
  };

  const saveOwnerPin = async () => {
    if (!/^\d{4}$/.test(p1)) { toast.error('PIN must be 4 digits'); return; }
    if (p1 !== p2) { toast.error('The two PINs do not match'); return; }
    if (weak(p1)) { toast.error('Choose a less obvious PIN than ' + p1); return; }
    if (!(await owner('Change the owner PIN'))) return;
    setSaving(true);
    try {
      const token = await getToken();
      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/vendors/${vendorId}/pin`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ pin: p1 }),
      });
      if (!res.ok) throw new Error('Could not save the PIN.');
      void rememberOwnerPin(vendorId, p1);
      setP1(''); setP2('');
      setStaffLock(vendorId, true); setLockOn(true);
      window.dispatchEvent(new CustomEvent('ou:pin-changed'));
      toast.success('Owner PIN saved. Cash and settings are now locked.');
    } catch (err) { toast.error(friendlyError(err)); } finally { setSaving(false); }
  };

  const addStaff = async () => {
    const name = nName.trim();
    if (!name) { toast.error('Enter a name'); return; }
    if (!/^\d{4}$/.test(nPin) || nPin !== nPin2) { toast.error('Enter the same 4-digit PIN twice'); return; }
    if (weak(nPin)) { toast.error('Choose a less obvious PIN'); return; }
    if (staff.some((s) => s.name.toLowerCase() === name.toLowerCase())) { toast.error(`${name} is already on the list`); return; }
    if (!(await owner(`Add ${name} as staff`))) return;
    try {
      const r = await apiFetch(`/api/vendors/${vendorId}/staff`, { method: 'POST', body: { name, pin: nPin } });
      if (!r.ok) throw new Error();
      logAction(vendorId, 'STAFF_CHANGE', { text: `Added ${name}` });
      toast.success(`${name} added. They pick their name in “Who’s billing?”`);
      setNName(''); setNPin(''); setNPin2(''); setAdding(false); void load();
    } catch { toast.error('Could not add — check internet'); }
  };

  const saveEdit = async () => {
    if (!editing) return;
    const row = staff.find((s) => s.id === editing.id);
    if (!row) return;
    if (editing.kind === 'rename' && !editing.value.trim()) { toast.error('Enter a name'); return; }
    if (editing.kind === 'pin' && (!/^\d{4}$/.test(editing.value) || editing.value !== editing.value2 || weak(editing.value))) { toast.error('Enter the same 4-digit PIN twice (not 1111 / 1234)'); return; }
    if (!(await owner(editing.kind === 'pin' ? `Reset ${row.name}'s PIN` : `Rename ${row.name}`))) return;
    try {
      const r = await apiFetch(`/api/vendors/${vendorId}/staff/${row.id}`, { method: 'PATCH', body: editing.kind === 'pin' ? { pin: editing.value } : { name: editing.value.trim() } });
      if (!r.ok) throw new Error();
      logAction(vendorId, 'STAFF_CHANGE', { text: editing.kind === 'pin' ? `Reset PIN for ${row.name}` : `Renamed ${row.name} to ${editing.value.trim()}` });
      toast.success('Saved'); setEditing(null); void load();
    } catch { toast.error('Could not save — check internet'); }
  };

  const remove = async (row: StaffRow) => {
    if (!(await owner(`Remove ${row.name}`))) return;
    try {
      const r = await apiFetch(`/api/vendors/${vendorId}/staff/${row.id}`, { method: 'DELETE' });
      if (!r.ok) throw new Error();
      logAction(vendorId, 'STAFF_CHANGE', { text: `Removed ${row.name}` });
      toast.success(`${row.name} removed. Their past actions stay in the log.`); void load();
    } catch { toast.error('Could not remove — check internet'); }
  };

  const people = staff.filter((s) => s.role !== 'owner');

  return (
    <div className="space-y-5" data-testid="security-settings">
      <section className="rounded-2xl border border-[#3A352E] bg-[#1C1A18] p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#F5F0E8]">Owner PIN</h2>
            <p className="text-xs text-[#9A9184] mt-0.5 leading-relaxed">Staff can take orders and bill. Cash, payments, offers, analytics and settings ask for your PIN (stays unlocked for 10 minutes). Cancels after payment, big discounts and reprints also need it.</p>
          </div>
          <button type="button" role="switch" aria-checked={lockOn} aria-label="Lock cash and settings with owner PIN" data-testid="lock-switch"
            onClick={async () => { const next = !lockOn; if (!next && !(await owner('Turn off the owner PIN lock'))) return; setStaffLock(vendorId, next); setLockOn(next); window.dispatchEvent(new CustomEvent('ou:pin-changed')); toast.success(next ? 'Lock on — PIN needed for Cash & settings' : 'Lock off'); }}
            className={`shrink-0 w-14 h-8 rounded-full p-1 transition-colors ${lockOn ? 'bg-[#5CC97B]' : 'bg-[#3A352E]'}`}>
            <span className={`block w-6 h-6 rounded-full bg-white transition-transform ${lockOn ? 'translate-x-6' : ''}`} />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs font-semibold text-[#C7BFB2] grid gap-1">New PIN
            <input type="password" inputMode="numeric" maxLength={4} autoComplete="new-password" value={p1} onChange={(e) => setP1(e.target.value.replace(/\D/g, '').slice(0, 4))} data-testid="owner-pin-1" className={pinInput} />
          </label>
          <label className="text-xs font-semibold text-[#C7BFB2] grid gap-1">Repeat PIN
            <input type="password" inputMode="numeric" maxLength={4} autoComplete="new-password" value={p2} onChange={(e) => setP2(e.target.value.replace(/\D/g, '').slice(0, 4))} data-testid="owner-pin-2" className={pinInput} />
          </label>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={saveOwnerPin} disabled={saving || p1.length < 4} data-testid="owner-pin-save" className="flex-1 min-h-[48px] rounded-xl bg-[#E5B35C] text-[#1A1206] font-bold text-sm disabled:opacity-40">{saving ? 'Saving…' : lockOn ? 'Change owner PIN' : 'Set owner PIN'}</button>
          {lockOn && <button type="button" onClick={() => { lockNow(vendorId); toast.success('Locked'); }} className="min-h-[48px] px-4 rounded-xl border border-[#3A352E] text-[#C7BFB2] text-sm">Lock now</button>}
        </div>
      </section>

      <section className="rounded-2xl border border-[#3A352E] bg-[#1C1A18] p-4 space-y-3">
        <div>
          <h2 className="text-base font-bold text-[#F5F0E8]">Staff ({people.length})</h2>
          <p className="text-xs text-[#9A9184] mt-0.5">Each person picks their name in “Who’s billing?” and types their own PIN, so cancels, discounts and reprints are saved with the right name.</p>
        </div>
        {people.length === 0 && <p className="text-sm text-[#9A9184]">No staff yet. If only you bill, you can skip this.</p>}
        <ul className="divide-y divide-[#3A352E]">
          {people.map((s) => (
            <li key={s.id} className="py-2" data-testid={`staff-row-${s.id}`}>
              {editing?.id === s.id ? (
                <div className="space-y-2">
                  {editing.kind === 'rename' ? (
                    <input value={editing.value} onChange={(e) => setEditing({ ...editing, value: e.target.value })} aria-label="New name" className="w-full h-12 rounded-xl bg-[#121110] border border-[#3A352E] px-3 text-white" />
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      <input type="password" inputMode="numeric" maxLength={4} aria-label="New PIN" value={editing.value} onChange={(e) => setEditing({ ...editing, value: e.target.value.replace(/\D/g, '').slice(0, 4) })} className={pinInput} />
                      <input type="password" inputMode="numeric" maxLength={4} aria-label="Repeat PIN" value={editing.value2} onChange={(e) => setEditing({ ...editing, value2: e.target.value.replace(/\D/g, '').slice(0, 4) })} className={pinInput} />
                    </div>
                  )}
                  <div className="flex gap-2">
                    <button type="button" onClick={saveEdit} className="flex-1 min-h-[44px] rounded-xl bg-[#E5B35C] text-[#1A1206] font-bold text-sm">Save</button>
                    <button type="button" onClick={() => setEditing(null)} className="min-h-[44px] px-4 rounded-xl border border-[#3A352E] text-sm">Cancel</button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#F5F0E8] truncate">{s.name}</span>
                  <div className="flex gap-1.5 shrink-0">
                    <button type="button" onClick={() => setEditing({ id: s.id, kind: 'rename', value: s.name, value2: '' })} className="min-h-[44px] px-3 rounded-lg border border-[#3A352E] text-xs font-semibold">Rename</button>
                    <button type="button" onClick={() => setEditing({ id: s.id, kind: 'pin', value: '', value2: '' })} className="min-h-[44px] px-3 rounded-lg border border-[#3A352E] text-xs font-semibold">Reset PIN</button>
                    <button type="button" onClick={() => remove(s)} aria-label={`Remove ${s.name}`} className="min-h-[44px] px-3 rounded-lg border border-red-500/40 text-red-300 text-xs font-semibold">Remove</button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
        {adding ? (
          <div className="space-y-2 rounded-xl border border-[#3A352E] p-3" data-testid="add-staff-form">
            <label className="text-xs font-semibold text-[#C7BFB2] grid gap-1">Name
              <input value={nName} onChange={(e) => setNName(e.target.value)} data-testid="staff-name" className="h-12 rounded-xl bg-[#121110] border border-[#3A352E] px-3 text-white text-base" />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs font-semibold text-[#C7BFB2] grid gap-1">Their PIN
                <input type="password" inputMode="numeric" maxLength={4} value={nPin} onChange={(e) => setNPin(e.target.value.replace(/\D/g, '').slice(0, 4))} data-testid="staff-pin-1" className={pinInput} />
              </label>
              <label className="text-xs font-semibold text-[#C7BFB2] grid gap-1">Repeat
                <input type="password" inputMode="numeric" maxLength={4} value={nPin2} onChange={(e) => setNPin2(e.target.value.replace(/\D/g, '').slice(0, 4))} data-testid="staff-pin-2" className={pinInput} />
              </label>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={addStaff} data-testid="staff-add-save" className="flex-1 min-h-[48px] rounded-xl bg-[#E5B35C] text-[#1A1206] font-bold text-sm">Add</button>
              <button type="button" onClick={() => setAdding(false)} className="min-h-[48px] px-4 rounded-xl border border-[#3A352E] text-sm">Cancel</button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setAdding(true)} data-testid="staff-add" className="w-full min-h-[48px] rounded-xl border border-[#E5B35C] text-[#E5B35C] font-bold text-sm">+ Add staff</button>
        )}
      </section>
    </div>
  );
}
