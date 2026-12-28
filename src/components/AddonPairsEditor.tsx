// finalX — owner sets "with this, suggest that" pairs (Ylist #5). Owner pairs always win over learned ones.
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import type { AddonPair, LearnedPair } from '../utils/addon';
import { apiFetch } from '../utils/ylistCore';

interface Item { id: string; name: string; price: number; available?: boolean }

export default function AddonPairsEditor({ vendorId }: { vendorId: string }) {
  const [menu, setMenu] = useState<Item[]>([]);
  const [pairs, setPairs] = useState<AddonPair[]>([]);
  const [learned, setLearned] = useState<LearnedPair[]>([]);
  const [trigger, setTrigger] = useState('');
  const [suggest, setSuggest] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    apiFetch(`/api/vendors/${vendorId}/menu-editor`).then((r) => r.json()).then((j) => setMenu(j.items || [])).catch(() => {});
    apiFetch(`/api/vendors/${vendorId}/addon-pairs`).then((r) => r.json()).then((j) => setPairs(j.pairs || [])).catch(() => {});
    apiFetch(`/api/vendors/${vendorId}/addon-suggestions`).then((r) => r.json()).then((j) => setLearned(j.suggestions || [])).catch(() => {});
  }, [vendorId]);
  const name = (id: string) => menu.find((m) => m.id === id)?.name || id;
  const save = async (next: AddonPair[]) => {
    setPairs(next);
    try { const r = await apiFetch(`/api/vendors/${vendorId}/addon-pairs`, { method: 'PUT', body: { pairs: next }, vendorId }); if (!r.ok) throw new Error(); toast.success('Saved'); }
    catch { toast.error('Could not save — check internet'); }
  };
  const add = () => {
    if (!trigger || !suggest || trigger === suggest) { toast.error('Pick two different dishes'); return; }
    if (pairs.some((p) => p.triggerItemId === trigger && p.suggestItemId === suggest)) { toast.error('That pair already exists'); return; }
    void save([...pairs, { triggerItemId: trigger, suggestItemId: suggest, message: msg.trim() || undefined, active: true }]);
    setTrigger(''); setSuggest(''); setMsg('');
  };
  return (
    <div className="bg-[#1C1A18] border border-[#3A352E] rounded-xl p-4 space-y-3 text-[#F5F0E8]" data-testid="addon-pairs">
      <div>
        <div className="text-sm font-bold">💡 Add-on suggestions</div>
        <p className="text-xs text-[#9A9184]">One suggestion per order on the QR menu and the counter. Your pairs come first; sold-out dishes are never suggested.</p>
      </div>
      {pairs.map((p, i) => (
        <div key={i} className="flex items-center gap-2 text-sm rounded-lg bg-[#26231F] px-3 min-h-[44px]">
          <span className="flex-1 min-w-0 truncate">{name(p.triggerItemId)} → <b>{name(p.suggestItemId)}</b>{p.message ? <span className="text-xs text-[#9A9184]"> · “{p.message}”</span> : null}</span>
          <button type="button" onClick={() => save(pairs.map((x, k) => (k === i ? { ...x, active: x.active === false } : x)))} className="text-xs font-bold text-[#E5B35C] min-h-[36px] px-2">{p.active === false ? 'Off' : 'On'}</button>
          <button type="button" onClick={() => save(pairs.filter((_, k) => k !== i))} aria-label="Remove pair" className="text-red-400 min-h-[36px] px-2">✕</button>
        </div>
      ))}
      <div className="grid grid-cols-2 gap-2">
        <select data-testid="pair-trigger" value={trigger} onChange={(e) => setTrigger(e.target.value)} className="h-11 rounded-lg bg-[#26231F] border border-[#3A352E] px-2 text-sm">
          <option value="">When they order…</option>{menu.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <select data-testid="pair-suggest" value={suggest} onChange={(e) => setSuggest(e.target.value)} className="h-11 rounded-lg bg-[#26231F] border border-[#3A352E] px-2 text-sm">
          <option value="">…suggest</option>{menu.map((m) => <option key={m.id} value={m.id}>{m.name} (₹{m.price})</option>)}
        </select>
      </div>
      <input value={msg} maxLength={60} onChange={(e) => setMsg(e.target.value)} placeholder="Message (optional), e.g. Vada pav ke saath cutting?" className="w-full h-11 rounded-lg bg-[#26231F] border border-[#3A352E] px-3 text-sm" />
      <button type="button" data-testid="pair-add" onClick={add} className="w-full min-h-[44px] rounded-xl bg-[#E5B35C] text-[#1A1206] font-bold text-sm">Add pair</button>
      {learned.length > 0 && (
        <div className="text-xs text-[#9A9184]">
          <div className="font-semibold text-[#C7BFB2] mb-1">Your customers often buy together (last 28 days):</div>
          {learned.slice(0, 4).map((l, i) => (
            <button key={i} type="button" onClick={() => { setTrigger(l.triggerItemId); setSuggest(l.suggestItemId); }} className="block text-left min-h-[32px] underline-offset-2 hover:underline">
              {name(l.triggerItemId)} + {name(l.suggestItemId)} · {l.support} orders
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
