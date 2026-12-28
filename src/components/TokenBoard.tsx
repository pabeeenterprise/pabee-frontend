// finalX: full-screen token display for a TV / tablet near the counter (replaces the unused PickupScreen).
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@clerk/react';
import { playOrderAlert, unlockAudio } from '../utils/soundAlerts';

interface O { id: string; token: number | string; kitchenStatus: string; createdAt: string; updatedAt?: string; servedAt?: string }

export default function TokenBoard({ vendorId, vendorName, onClose }: { vendorId: string; vendorName: string; onClose: () => void }) {
  const { getToken } = useAuth();
  const API_URL = import.meta.env.VITE_API_URL || 'https://pabee-backend-asia.onrender.com';
  const [preparing, setPreparing] = useState<O[]>([]);
  const [ready, setReady] = useState<O[]>([]);
  const seenReady = useRef<Set<string>>(new Set());
  const first = useRef(true);

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const token = await getToken();
        const res = await fetch(`${API_URL}/api/vendors/${vendorId}/sales?days=1`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
        if (!res.ok || !alive) return;
        const orders: O[] = (await res.json()).orders || [];
        const now = Date.now();
        const when = (o: O) => new Date(o.servedAt || o.updatedAt || o.createdAt).getTime();
        const prep = orders.filter((o) => ['pending', 'preparing'].includes(String(o.kitchenStatus).toLowerCase()))
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        const rdy = orders.filter((o) => String(o.kitchenStatus).toLowerCase() === 'completed' && now - when(o) < 20 * 60 * 1000)
          .sort((a, b) => when(b) - when(a)).slice(0, 8);
        const fresh = rdy.filter((o) => !seenReady.current.has(o.id));
        fresh.forEach((o) => seenReady.current.add(o.id));
        if (!first.current && fresh.length) playOrderAlert('digital_chime');
        first.current = false;
        setPreparing(prep);
        setReady(rdy);
      } catch { /* keep last board */ }
    };
    tick();
    const t = setInterval(tick, 5000);
    return () => { alive = false; clearInterval(t); };
  }, [API_URL, getToken, vendorId]);

  return (
    <div className="fixed inset-0 z-[9998] bg-[#0B0A09] text-white flex flex-col" onClick={() => unlockAudio()}>
      <header className="flex items-center justify-between px-6 py-4 border-b border-white/10">
        <h1 className="text-2xl md:text-4xl font-black">{vendorName}</h1>
        <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl bg-white/10 text-sm font-semibold">Exit display</button>
      </header>
      <div className="flex-1 grid grid-cols-1 md:grid-cols-2">
        <section className="p-6 border-b md:border-b-0 md:border-r border-white/10">
          <h2 className="text-xl md:text-3xl font-bold text-[#F2B33D] mb-4">Preparing</h2>
          <div className="flex flex-wrap gap-3">
            {preparing.length === 0 && <p className="text-white/50 text-lg">No orders cooking</p>}
            {preparing.map((o) => <span key={o.id} className="text-3xl md:text-5xl font-black tabular-nums px-4 py-2 rounded-xl bg-white/5">{o.token}</span>)}
          </div>
        </section>
        <section className="p-6">
          <h2 className="text-xl md:text-3xl font-bold text-[#5CC97B] mb-4">Ready — please collect</h2>
          <div className="flex flex-wrap gap-3">
            {ready.length === 0 && <p className="text-white/50 text-lg">—</p>}
            {ready.map((o) => <span key={o.id} className="text-4xl md:text-7xl font-black tabular-nums px-5 py-3 rounded-2xl bg-[#5CC97B] text-[#0E1A12]">{o.token}</span>)}
          </div>
        </section>
      </div>
    </div>
  );
}
