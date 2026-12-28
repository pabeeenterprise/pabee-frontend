import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@clerk/react';
import toast from 'react-hot-toast';
import {
  formatOfferMessage,
  OFFER_TEMPLATE_LABELS,
  type CheckinConfig,
  type CheckinMenuItem,
} from '../utils/checkinShared';

const API_URL = import.meta.env.VITE_API_URL || 'https://pabee-backend-asia.onrender.com';

export default function TableCheckinSettings({
  vendorId,
  storeName,
}: {
  vendorId: string;
  storeName?: string;
}) {
  const { getToken } = useAuth();
  const [config, setConfig] = useState<CheckinConfig | null>(null);
  const [menuItems, setMenuItems] = useState<CheckinMenuItem[]>([]);
  const [resolvedName, setResolvedName] = useState(storeName || 'Your Outlet');
  const [saving, setSaving] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const token = await getToken();
        const res = await fetch(`${API_URL}/api/vendors/${vendorId}/checkin-config`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok || !active) return;
        const data = await res.json();
        setConfig(data.config);
        setMenuItems(data.menuItems || []);
        if (data.storeName) setResolvedName(data.storeName);
      } catch {
        toast.error('Failed to load check-in settings');
      }
    })();
    return () => {
      active = false;
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [vendorId, getToken]);

  const updateConfig = (patch: Partial<CheckinConfig>) => {
    setConfig((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      if (saveTimer.current) clearTimeout(saveTimer.current);
      setSaving(true);
      saveTimer.current = setTimeout(async () => {
        try {
          const token = await getToken();
          const res = await fetch(`${API_URL}/api/vendors/${vendorId}/checkin-config`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify(next),
          });
          if (!res.ok) toast.error('Could not save settings');
        } catch {
          toast.error('Network error saving settings');
        } finally {
          setSaving(false);
        }
      }, 450);
      return next;
    });
  };

  if (!config) {
    return <div className="p-6 text-sm text-[#9A9184]">Loading Table Check-in settings…</div>;
  }

  const selectedItem = menuItems.find((m) => m.id === config.offerItemId) || menuItems[0] || null;
  const offerPreview = formatOfferMessage(
    config.offerTemplateIdx,
    selectedItem?.name || 'Special Combo',
    config.offerPrice
  );
  const initials = resolvedName
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || 'OU';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6 items-start">
      {/* Left: Settings Form */}
      <div className="rounded-2xl border border-[#3A352E] bg-[#1C1A18] p-5 space-y-5 text-[#F5F0E8]">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-extrabold">Reminder & Offer Settings</h3>
            <p className="text-xs text-[#9A9184]">
              Changes save automatically and sync across all staff devices.
            </p>
          </div>
          <span className="text-xs font-semibold text-[#E5B35C]">
            {saving ? 'Saving…' : 'Saved ✓'}
          </span>
        </div>

        {/* Master Toggle */}
        <button
          type="button"
          onClick={() => updateConfig({ enabled: !config.enabled })}
          className="w-full flex items-center justify-between p-3.5 rounded-xl border border-[#3A352E] bg-[#121110]"
        >
          <span className="text-sm font-bold">Table check-in for this outlet</span>
          <span
            className={`w-11 h-6 rounded-full relative transition-colors ${
              config.enabled ? 'bg-[#E5B35C]' : 'bg-[#3A352E]'
            }`}
          >
            <span
              className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-[#121110] transition-transform ${
                config.enabled ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </span>
        </button>

        {/* Reminder Message */}
        <div>
          <label className="block text-xs font-semibold text-[#9A9184] mb-1">
            Reminder message (max 80 chars)
          </label>
          <input
            type="text"
            maxLength={80}
            value={config.reminderMsg}
            onChange={(e) => updateConfig({ reminderMsg: e.target.value })}
            className="w-full h-10 rounded-lg border border-[#3A352E] bg-[#121110] px-3 text-sm outline-none focus:border-[#E5B35C]"
          />
          <div className="text-[11px] text-[#9A9184] text-right mt-1">
            {config.reminderMsg.length} / 80
          </div>
        </div>

        {/* Offer Style */}
        <div>
          <span className="block text-xs font-semibold text-[#9A9184] mb-1.5">Offer style</span>
          <div className="flex flex-wrap gap-2">
            {OFFER_TEMPLATE_LABELS.map((label, idx) => (
              <button
                key={label}
                type="button"
                onClick={() => updateConfig({ offerTemplateIdx: idx as 0 | 1 | 2 })}
                className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors ${
                  config.offerTemplateIdx === idx
                    ? 'border-[#E5B35C] bg-[#E5B35C]/15 text-[#E5B35C]'
                    : 'border-[#3A352E] bg-[#121110] text-[#9A9184]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Offer Item from Real Menu */}
        <div>
          <span className="block text-xs font-semibold text-[#9A9184] mb-1.5">
            Offer item (from your live menu)
          </span>
          <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto pr-1">
            {menuItems.map((item) => {
              const active = selectedItem?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() =>
                    updateConfig({
                      offerItemId: item.id,
                      offerPrice: Math.max(1, Math.round(item.price * 0.85)),
                    })
                  }
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                    active
                      ? 'border-[#E5B35C] bg-[#E5B35C]/15 text-[#E5B35C]'
                      : 'border-[#3A352E] bg-[#121110] text-[#F5F0E8]'
                  } ${item.available === false ? 'opacity-50 line-through' : ''}`}
                >
                  {item.name} · ₹{item.price}
                </button>
              );
            })}
          </div>
        </div>

        {/* Offer Price & Highlight Threshold */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#9A9184] mb-1">
              Offer price ₹ {selectedItem ? `(Menu ₹${selectedItem.price})` : ''}
            </label>
            <input
              type="number"
              min={1}
              value={config.offerPrice}
              max={selectedItem ? Math.max(1, selectedItem.price - 1) : undefined}
              onChange={(e) => {
                // finalX (OU-47): an "offer" must be cheaper than the menu price.
                const raw = Math.max(1, Math.floor(Number(e.target.value) || 1));
                const cap = selectedItem ? Math.max(1, selectedItem.price - 1) : raw;
                updateConfig({ offerPrice: Math.min(raw, cap) });
              }}
              className="w-full h-10 rounded-lg border border-[#3A352E] bg-[#121110] px-3 text-sm outline-none focus:border-[#E5B35C]"
            />
            {selectedItem && config.offerPrice >= selectedItem.price && (
              <p className="text-xs text-[#F2B33D] mt-1">Offer price must be below the menu price (₹{selectedItem.price}).</p>
            )}
          </div>

          <div>
            <span className="block text-xs font-semibold text-[#9A9184] mb-1.5">
              Highlight tables after
            </span>
            <div className="flex gap-2">
              {([15, 20, 30] as const).map((min) => (
                <button
                  key={min}
                  type="button"
                  onClick={() => updateConfig({ highlightAfterMin: min })}
                  className={`flex-1 h-10 rounded-lg text-xs font-bold border ${
                    config.highlightAfterMin === min
                      ? 'border-[#E5B35C] bg-[#E5B35C] text-[#1A1206]'
                      : 'border-[#3A352E] bg-[#121110] text-[#9A9184]'
                  }`}
                >
                  {min} min
                </button>
              ))}
            </div>
          </div>
        </div>

        <p className="text-[11px] text-[#9A9184] border-t border-[#3A352E] pt-3">
          Always enforced by server: max 1 Reminder + 1 Offer per order, quiet hours after 11:00 PM IST,
          and offers pause automatically whenever the chosen item is marked sold out.
        </p>
      </div>

      {/* Right: Sticky Customer Phone Lock-Screen Preview */}
      <div className="lg:sticky lg:top-4 flex flex-col items-center gap-2">
        <div className="text-xs font-semibold text-[#9A9184] self-start">
          Customer phone preview
        </div>
        <div className="w-[300px] rounded-[34px] bg-[#121316] p-3 border-2 border-[#3A352E] shadow-xl">
          <div className="rounded-[24px] bg-gradient-to-b from-[#23262C] to-[#131417] p-4 min-h-[430px] flex flex-col text-white">
            <div className="text-center text-4xl font-light tracking-tight mt-2">8:15</div>
            <div className="text-center text-[11px] text-neutral-400 mb-4">
              {config.enabled ? 'Reminder, then Offer' : 'Check-in is off'}
            </div>

            {config.enabled && (
              <div className="space-y-3">
                <div className="rounded-2xl bg-[#2D3035] p-3 text-left">
                  <div className="text-[10px] text-neutral-400">
                    Chrome · <b className="text-neutral-200">orderustaad.com</b> · now
                  </div>
                  <div className="flex items-start justify-between gap-2 mt-1">
                    <div className="min-w-0">
                      <div className="text-xs font-bold leading-snug">{config.reminderMsg}</div>
                      <div className="text-[11px] text-neutral-300 mt-0.5">
                        We're here if you need something.
                      </div>
                    </div>
                    <span className="w-8 h-8 rounded-full bg-white text-black text-[10px] font-black flex items-center justify-center shrink-0">
                      {initials}
                    </span>
                  </div>
                  <div className="text-[11px] font-bold text-[#E5B35C] mt-2">SEE MENU</div>
                </div>

                <div className="rounded-2xl bg-[#2D3035] p-3 text-left">
                  <div className="text-[10px] text-neutral-400">
                    Chrome · <b className="text-neutral-200">orderustaad.com</b> · now
                  </div>
                  <div className="flex items-start justify-between gap-2 mt-1">
                    <div className="min-w-0">
                      <div className="text-xs font-bold leading-snug">
                        Offer for you · ₹{config.offerPrice}
                      </div>
                      <div className="text-[11px] text-neutral-300 mt-0.5">
                        {selectedItem?.available === false
                          ? `${selectedItem.name} is sold out — offer paused`
                          : offerPreview}
                      </div>
                    </div>
                    <span className="w-8 h-8 rounded-full bg-white text-black text-[10px] font-black flex items-center justify-center shrink-0">
                      {initials}
                    </span>
                  </div>
                  <div className="text-[11px] font-bold text-[#E5B35C] mt-2">ADD TO ORDER</div>
                </div>
              </div>
            )}

            <div className="mt-auto text-center text-[10px] text-neutral-500 pt-4">
              Live preview · Android Chrome Web Push
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}