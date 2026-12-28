import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import { useUser, useAuth } from "@clerk/react";
import { parseCustomerLink, normalizeLinkUrl } from '../utils/customerLinks';
import LinkPlatformIcon from './LinkPlatformIcon';

const LINK_PLACEHOLDERS = [
  'https://g.page/r/your-shop/review',
  'https://instagram.com/yourhandle',
  'https://youtube.com/@yourchannel',
];

export default function Settings({ vendorId }: { vendorId: string }) {
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const { getToken } = useAuth();
  const { user } = useUser();
  const accountEmail = user?.primaryEmailAddress?.emailAddress || '';

  const [name, setName] = useState('');
  const [businessType, setBusinessType] = useState('Street Stall');
  const [address, setAddress] = useState('');
  const [links, setLinks] = useState<[string, string, string]>(['', '', '']);
  useEffect(() => {
    const fetchProfile = async () => {
      try {
        const token = await getToken();
        const response = await fetch(`${import.meta.env.VITE_API_URL}/api/vendor/me`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
        if (response.ok) {
          const data = await response.json();
          setName(data.name || '');
          setBusinessType(data.businessType || 'Street Stall');
          setAddress(data.address || '');
          const saved = Array.isArray(data.customerLinks) ? data.customerLinks : [];
          setLinks([saved[0] || '', saved[1] || '', saved[2] || '']);
        }
      } catch (error) {
        console.error("Failed to load profile", error);
        toast.error("Failed to load profile data");
      } finally {
        setIsLoading(false);
      }
    };

    fetchProfile();
  }, [vendorId, getToken]);

  const updateLinkSlot = (idx: number, value: string) => {
    setLinks((prev) => {
      const next = [...prev] as [string, string, string];
      next[idx] = value;
      return next;
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);

    const cleanedLinks = links
      .map((raw) => normalizeLinkUrl(raw))
      .filter(Boolean)
      .slice(0, 3);

    try {
      const token = await getToken();
      const response = await fetch(`${import.meta.env.VITE_API_URL}/api/vendors/${vendorId}/profile`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({
          name,
          businessType,
          address,
          customerLinks: cleanedLinks,
        }),
      });

      if (response.ok) {
        setLinks([cleanedLinks[0] || '', cleanedLinks[1] || '', cleanedLinks[2] || '']);
        toast.success("Stall details & customer links saved!");
      } else {
        throw new Error("Failed to update");
      }
    } catch {
      toast.error("Error saving profile");
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return <div className="p-8 text-[#9A9184]">Loading profile...</div>;
  }

  return (
    <div className="p-2 sm:p-4 max-w-2xl font-sans">
      <div className="mb-6">
        <p className="text-xs text-[#9A9184]">
          Manage your business profile and links shown on the customer's order-ready screen.
        </p>
      </div>

      <form
        onSubmit={handleSave}
        className="bg-[#1C1A18] border border-[#3A352E] rounded-2xl p-5 shadow-xl space-y-5"
      >
        <div>
          <label className="block text-xs font-bold text-[#9A9184] uppercase tracking-wider mb-1.5">
            Account Email
          </label>
          <input
            type="text"
            value={accountEmail}
            disabled
            className="w-full bg-[#121110] border border-[#3A352E] text-[#7A7266] rounded-lg p-3 text-sm cursor-not-allowed"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-[#9A9184] uppercase tracking-wider mb-1.5">
            Store Name
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="w-full bg-[#121110] border border-[#3A352E] text-white rounded-lg p-3 text-sm focus:border-[#E5B35C] focus:outline-none transition-colors"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-[#9A9184] uppercase tracking-wider mb-1.5">
            Location / Address
          </label>
          <input
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="e.g. Lohegao, Pune"
            className="w-full bg-[#121110] border border-[#3A352E] text-white rounded-lg p-3 text-sm focus:border-[#E5B35C] focus:outline-none transition-colors"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-[#9A9184] uppercase tracking-wider mb-1.5">
            Business Type
          </label>
          <select
            value={businessType}
            onChange={(e) => setBusinessType(e.target.value)}
            className="w-full bg-[#121110] border border-[#3A352E] text-white rounded-lg p-3 text-sm focus:border-[#E5B35C] focus:outline-none transition-colors cursor-pointer"
          >
            <option value="QSR">Quick Service Restaurant (QSR)</option>
            <option value="Street Stall">Street Food Stall</option>
            <option value="Food Truck">Food Truck</option>
            <option value="Cloud Kitchen">Cloud Kitchen</option>
            <option value="Cafe">Cafe / QSR</option>
          </select>
        </div>

        {/* Links for your customers (up to 3 links with auto-detected platform logos) */}
        <div className="pt-5 border-t border-[#3A352E] space-y-3">
          <div>
            <h3 className="text-base font-bold text-[#F5F0E8]">Links for your customers</h3>
            <p className="text-xs text-[#9A9184] mt-0.5 leading-relaxed">
              Shown on the customer's ready screen. Paste up to 3 links: Google reviews,
              Instagram, Facebook, YouTube, Telegram or WhatsApp. The logo is picked from the link.
            </p>
          </div>

          <div className="space-y-2.5">
            {links.map((rawUrl, idx) => {
              const parsed = parseCustomerLink(rawUrl);
              return (
                <div key={idx} className="flex items-center gap-2.5">
                  <LinkPlatformIcon
                    platform={parsed?.platform}
                    bgColor={parsed?.bgColor}
                    textColor={parsed?.textColor}
                    borderColor={parsed?.borderColor}
                    size={42}
                  />

                  <input
                    type="text"
                    value={rawUrl}
                    onChange={(e) => updateLinkSlot(idx, e.target.value)}
                    placeholder={LINK_PLACEHOLDERS[idx]}
                    className="flex-1 min-w-0 h-[42px] bg-[#121110] border border-[#3A352E] text-white rounded-xl px-3 text-sm focus:border-[#E5B35C] focus:outline-none transition-colors"
                  />

                  <button
                    type="button"
                    onClick={() => updateLinkSlot(idx, '')}
                    disabled={!rawUrl}
                    aria-label={`Clear link ${idx + 1}`}
                    className="w-10 h-[42px] rounded-xl border border-[#3A352E] bg-[#121110] text-[#9A9184] hover:text-white hover:border-[#5C554B] disabled:opacity-30 shrink-0 grid place-items-center text-base"
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* finalX (UX-19): the owner PIN and staff now live in More → Security & PINs (one place for both). */}
        <div className="pt-5 border-t border-[#3A352E] flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#F5F0E8]">Owner PIN & staff</h3>
            <p className="text-xs text-[#9A9184] mt-0.5">Moved to More → Security & PINs.</p>
          </div>
          <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('ou:go', { detail: { tab: 'more', sub: 'security' } }))} className="min-h-[44px] px-4 rounded-xl border border-[#E5B35C] text-[#E5B35C] font-semibold text-sm shrink-0">Open</button>
        </div>

        <div className="flex justify-end pt-4 border-t border-[#3A352E]">
          <button
            type="submit"
            disabled={isSaving}
            className="bg-[#E5B35C] text-[#1A1206] font-bold py-2.5 px-6 rounded-xl text-sm hover:opacity-90 transition-all disabled:opacity-50 active:scale-95"
          >
            {isSaving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </form>
    </div>
  );
}