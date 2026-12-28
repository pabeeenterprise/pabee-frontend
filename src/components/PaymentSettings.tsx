import { useState, useEffect } from 'react';
import { useAuth } from '@clerk/react';
import { supabase } from '../lib/supabase';
import toast from 'react-hot-toast';
import { isValidUpiId, isValidRazorpayKeyId } from '../utils/validation';
import { friendlyError } from '../utils/friendlyError';

export default function PaymentSettings({ vendorId }: { vendorId: string }) {
  const [paymentType, setPaymentType] = useState('UPI');
  const [isActive, setIsActive] = useState(true);
  const [hadPaymentBefore, setHadPaymentBefore] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  // UPI State
  const [upiId, setUpiId] = useState('');
  const [qrFile, setQrFile] = useState<File | null>(null);
  const [qrPreviewUrl, setQrPreviewUrl] = useState('');

  // Razorpay State
  const [razorpayKeyId, setRazorpayKeyId] = useState('');
  const [razorpayKeySecret, setRazorpayKeySecret] = useState('');
  const [hasSecret, setHasSecret] = useState(false);
  const [razorpayWebhookSecret, setRazorpayWebhookSecret] = useState('');
  const [hasWebhookSecret, setHasWebhookSecret] = useState(false);

  const { getToken } = useAuth();
  const API_URL = import.meta.env.VITE_API_URL || 'https://pabee-backend-asia.onrender.com';
  const webhookUrl = `${API_URL}/api/webhooks/razorpay/${vendorId}`;

  useEffect(() => {
    const fetchPaymentData = async () => {
      try {
        const token = await getToken();
        const res = await fetch(`${API_URL}/api/vendors/${vendorId}/payment`, {
          headers: { Authorization: `Bearer ${token}` },
        });

        if (res.ok) {
          const data = await res.json();
          setPaymentType(data.paymentType || 'UPI');
          setIsActive(data.isActive !== false);
          setHadPaymentBefore(!!(data.upiId || data.razorpayKeyId));
          setUpiId(data.upiId || '');
          setQrPreviewUrl(data.qrImagePath || '');
          setRazorpayKeyId(data.razorpayKeyId || '');
          setHasSecret(Boolean(data.hasRazorpaySecret));
          setHasWebhookSecret(Boolean(data.hasRazorpayWebhookSecret));
        }
      } catch {
        console.error('No existing payment data found.');
      } finally {
        setIsLoading(false);
      }
    };
    if (vendorId) fetchPaymentData();
  }, [vendorId, API_URL, getToken]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      toast.error('Image must be smaller than 2MB');
      e.target.value = '';
      return;
    }
    setQrFile(file);
    setQrPreviewUrl(URL.createObjectURL(file));
  };

  const handleCopyWebhookUrl = async () => {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      toast.success('Webhook URL copied');
    } catch {
      toast.error('Copy failed — select and copy manually');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    // finalX (OU-47): a wrong UPI ID or key means customers' money goes nowhere — check before saving.
    if (paymentType === 'UPI' && !isValidUpiId(upiId)) {
      toast.error('Enter a valid UPI ID, like yourname@okaxis');
      return;
    }
    if (paymentType === 'RAZORPAY') {
      if (!isValidRazorpayKeyId(razorpayKeyId)) {
        toast.error('Razorpay Key ID should start with rzp_test_ or rzp_live_');
        return;
      }
      if (!hasSecret && !razorpayKeySecret.trim()) {
        toast.error('Paste your Razorpay Key Secret');
        return;
      }
    }
    // finalX (UX-21): a new stall that saves its first UPI ID clearly wants to take UPI — switch it on.
    let activeToSave = isActive;
    if (!isActive && !hadPaymentBefore && paymentType === 'UPI') { activeToSave = true; setIsActive(true); }
    setIsSaving(true);
    let finalQrUrl = qrPreviewUrl;

    try {
      if (qrFile && paymentType === 'UPI') {
        const fileExt = qrFile.name.split('.').pop();
        const fileName = `${vendorId}-qr-${Date.now()}.${fileExt}`;

        const { error: uploadError } = await supabase.storage
          .from('qr-codes')
          .upload(fileName, qrFile, { upsert: true });

        if (uploadError) throw new Error('Failed to upload QR code to Supabase.');

        const { data } = supabase.storage.from('qr-codes').getPublicUrl(fileName);
        finalQrUrl = data.publicUrl;
      }

      const token = await getToken();
      const res = await fetch(`${API_URL}/api/vendors/${vendorId}/payment`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          paymentType,
          isActive: activeToSave,
          upiId: upiId.trim(),
          qrImagePath: finalQrUrl,
          razorpayKeyId: razorpayKeyId.trim(),
          razorpayKeySecret: razorpayKeySecret.trim(),
          razorpayWebhookSecret: razorpayWebhookSecret.trim(),
        }),
      });

      if (!res.ok) throw new Error('Failed to save to database.');

      toast.success(activeToSave ? 'Saved — customers can now pay you by UPI' : 'Saved. Online payments are off (cash only).');
      setHadPaymentBefore(true);
      setQrPreviewUrl(finalQrUrl);
      setQrFile(null);
      if (razorpayKeySecret.trim()) setHasSecret(true);
      if (razorpayWebhookSecret.trim()) setHasWebhookSecret(true);
      setRazorpayKeySecret('');
      setRazorpayWebhookSecret('');
    } catch (error: any) {
      toast.error(friendlyError(error, 'Could not save payment settings.'));
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) return <div className="p-8 text-[#9A9184] animate-pulse">Loading payment settings...</div>;

  return (
    <div className="p-8 max-w-2xl font-sans">
      <p className="text-sm text-[#9A9184] mb-5">Start with your UPI ID — customers pay you directly, money goes straight to your bank.</p>

      <form onSubmit={handleSave} className="bg-[#1C1A18] border border-[#3A352E] rounded-2xl p-6 shadow-xl">
        {/* Toggle Switch */}
        <div className="mb-6 flex items-center justify-between border-b border-[#3A352E] pb-6">
          <div>
            <label className="block text-sm font-bold text-white mb-1">Take online payments</label>
            <p className="text-xs text-[#9A9184]">Turn off to take cash only for now. Your details stay saved.</p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              className="sr-only peer"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            <div className="w-11 h-6 bg-[#3A352E] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#E5B35C]" />
          </label>
        </div>

        <div className={`transition-opacity ${!isActive ? 'opacity-70' : ''}`}>
          {/* Payment Type Selector */}
          <div className="mb-8 border-b border-[#3A352E] pb-6">
            <label className="block text-xs font-bold text-[#9A9184] uppercase tracking-wider mb-4">
              How customers pay you
            </label>
            <div className="grid grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => setPaymentType('UPI')}
                className={`py-3 px-4 rounded-xl border font-bold text-sm transition-all ${
                  paymentType === 'UPI'
                    ? 'bg-[#E5B35C]/10 border-[#E5B35C] text-[#E5B35C]'
                    : 'bg-[#121110] border-[#3A352E] text-[#9A9184] hover:border-[#5C554B]'
                }`}
              >
                UPI ID (free)
              </button>
              <button
                type="button"
                onClick={() => setPaymentType('RAZORPAY')}
                className={`py-3 px-4 rounded-xl border font-bold text-sm transition-all ${
                  paymentType === 'RAZORPAY'
                    ? 'bg-[#E5B35C]/10 border-[#E5B35C] text-[#E5B35C]'
                    : 'bg-[#121110] border-[#3A352E] text-[#9A9184] hover:border-[#5C554B]'
                }`}
              >
                Razorpay (cards + auto-confirm)
              </button>
            </div>
          </div>

          {/* UPI CONFIGURATION */}
          {paymentType === 'UPI' && (
            <div className="animate-fade-in">
              <div className="mb-6">
                <label className="block text-xs font-bold text-[#9A9184] uppercase tracking-wider mb-2">
                  Your UPI ID
                </label>
                <input
                  type="text"
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="e.g., yourname@okicici"
                  required={paymentType === 'UPI'}
                  className="w-full bg-[#121110] border border-[#3A352E] text-white rounded-lg p-3 text-sm focus:border-[#E5B35C] focus:outline-none"
                />
              </div>

              <div className="mb-8">
                <label className="block text-xs font-bold text-[#9A9184] uppercase tracking-wider mb-2">
                  Your UPI QR photo (optional)
                </label>
                <div className="flex items-center gap-6 mt-4">
                  <div className="w-32 h-32 rounded-xl border-2 border-dashed border-[#3A352E] bg-[#121110] flex items-center justify-center overflow-hidden shrink-0">
                    {qrPreviewUrl ? (
                      <img src={qrPreviewUrl} alt="QR Preview" className="w-full h-full object-contain" />
                    ) : (
                      <span className="text-[#9A9184] text-xs text-center p-2">No QR Uploaded</span>
                    )}
                  </div>
                  <div className="flex-1">
                    <input
                      type="file"
                      accept="image/jpeg, image/png, image/webp"
                      onChange={handleFileChange}
                      className="block w-full text-sm text-[#9A9184] file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-xs file:font-bold file:bg-[#26231F] file:text-[#E5B35C] hover:file:bg-[#3A352E] cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* RAZORPAY CONFIGURATION */}
          {paymentType === 'RAZORPAY' && (
            <div className="animate-fade-in space-y-6 mb-8">
              <div>
                <label className="block text-xs font-bold text-[#9A9184] uppercase tracking-wider mb-2">
                  Razorpay Key ID
                </label>
                <input
                  type="text"
                  value={razorpayKeyId}
                  onChange={(e) => setRazorpayKeyId(e.target.value)}
                  placeholder="rzp_live_... or rzp_test_..."
                  required={isActive && paymentType === 'RAZORPAY'}
                  className="w-full bg-[#121110] border border-[#3A352E] text-white rounded-lg p-3 text-sm focus:border-[#E5B35C] focus:outline-none font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#9A9184] uppercase tracking-wider mb-2">
                  Razorpay Key Secret
                </label>
                <input
                  type="password"
                  value={razorpayKeySecret}
                  onChange={(e) => setRazorpayKeySecret(e.target.value)}
                  placeholder={hasSecret ? '•••••••••••••••• (Key is securely saved)' : 'Enter Key Secret'}
                  required={isActive && paymentType === 'RAZORPAY' && !hasSecret}
                  className="w-full bg-[#121110] border border-[#3A352E] text-white rounded-lg p-3 text-sm focus:border-[#E5B35C] focus:outline-none font-mono"
                />
                <p className="text-[11px] text-[#9A9184] mt-1.5">
                  For security, your saved secret is never shown. Leave blank unless rotating keys.
                </p>
              </div>

              {/* Phase B1 Webhook Configuration */}
              <div className="rounded-xl border border-[#3A352E] bg-[#121110] p-4 space-y-3">
                <div>
                  <div className="text-xs font-bold text-[#E5B35C] uppercase tracking-wider">
                    Webhook Sync (Prevents Lost Orders on Flaky Networks)
                  </div>
                  <p className="text-xs text-[#9A9184] mt-1">
                    In Razorpay Dashboard → Settings → Webhooks, paste this URL and enable{' '}
                    <span className="text-white font-mono">payment.captured</span>,{' '}
                    <span className="text-white font-mono">order.paid</span>, and{' '}
                    <span className="text-white font-mono">payment.failed</span>.
                  </p>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    readOnly
                    value={webhookUrl}
                    className="flex-1 bg-[#1C1A18] border border-[#3A352E] text-[#C7BFB2] rounded-lg px-3 py-2 text-xs font-mono outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleCopyWebhookUrl}
                    className="px-3.5 py-2 rounded-lg bg-[#26231F] border border-[#3A352E] text-xs font-bold text-[#E5B35C] hover:border-[#E5B35C]"
                  >
                    Copy
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#9A9184] uppercase tracking-wider mb-1.5">
                    Razorpay Webhook Secret
                  </label>
                  <input
                    type="password"
                    value={razorpayWebhookSecret}
                    onChange={(e) => setRazorpayWebhookSecret(e.target.value)}
                    placeholder={
                      hasWebhookSecret
                        ? '•••••••••••••••• (Webhook secret saved)'
                        : 'Paste webhook secret from Razorpay (recommended)'
                    }
                    className="w-full bg-[#1C1A18] border border-[#3A352E] text-white rounded-lg p-2.5 text-sm focus:border-[#E5B35C] focus:outline-none font-mono"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-end pt-4 border-t border-[#3A352E]">
          <button
            type="submit"
            disabled={isSaving}
            className="bg-[#E5B35C] text-[#121110] font-bold py-2.5 px-6 rounded-lg text-sm hover:bg-[#D4A24B] transition-all disabled:opacity-50"
          >
            {isSaving ? 'Saving Profile...' : 'Save Payment Profile'}
          </button>
        </div>
      </form>
    </div>
  );
}