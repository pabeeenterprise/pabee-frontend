import { useState, useEffect, useMemo, useRef } from 'react';
import { Search } from 'lucide-react';
import { useAuth } from "@clerk/react";
import { QRCodeSVG } from 'qrcode.react';
import toast from 'react-hot-toast';
import { friendlyError } from '../utils/friendlyError';
import {
  getPrinterSettings,
  printOrderSlip,
  type PrintableOrder,
  type SlipType,
} from '../utils/thermalPrint';
import VoiceBilling from './VoiceBilling';
import { pickAddon, type AddonPair, type LearnedPair } from '../utils/addon';
import { suggestCodes } from '../utils/menuImport';
import {
  apiFetch, cacheMenu, cachedMenu, enqueueOrder, flagOn, getCurrentStaff, getDeviceId, isNetworkError, istParts, logAction,
  nextOfflineBillNo, nextOfflineToken, outboxOrders, requireStepUp, setTokenGetter, uuid,
} from '../utils/ylistCore';

interface MenuItem {
  id: string;
  name: string;
  price: number;
  category: string;
  veg?: boolean;
  available?: boolean;
  code?: string;
  station?: string;
  voiceAliases?: string[];
}

interface CartItem {
  id: string;
  name: string;
  price: number;
  qty: number;
  veg?: boolean;
}

interface RecentOrder {
  label: string;
  items: CartItem[];
  total: number;
  unsynced?: boolean;
}

export default function CounterPOS({ vendorId }: { vendorId: string }) {
  const { getToken } = useAuth();
  const API_URL = import.meta.env.VITE_API_URL || 'https://pabee-backend-asia.onrender.com';

  // Menu & Settings
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [upiId, setUpiId] = useState('');
  const [shopName, setShopName] = useState('Your Stall');
  const [isLoading, setIsLoading] = useState(true);

  // POS State Machine: 'build' | 'upi' | 'done'
  const [step, setStep] = useState<'build' | 'upi' | 'done'>('build');
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [lastOrder, setLastOrder] = useState<PrintableOrder | null>(null);

  const handlePrintLast = async (type: SlipType, orderOverride?: PrintableOrder, manual = false) => {
    const target = orderOverride || lastOrder;
    if (!target) return;
    // finalX (Ylist #4): count bill prints; a 2nd reprint needs a PIN and alerts the owner.
    if (type === 'bill' && manual) {
      const key = `ou_print_count_${target.id}`;
      const n = Number(localStorage.getItem(key) || 0) + 1;
      if (n >= 3) {
        const who = await requireStepUp(vendorId, `Reprint bill #${target.token} again (print ${n})`);
        if (!who) return;
      }
      localStorage.setItem(key, String(n));
      if (n >= 2) logAction(vendorId, 'BILL_REPRINT', { orderId: target.id, amount: target.total, meta: { n: n - 1, token: target.token } });
    } else if (type === 'bill') {
      localStorage.setItem(`ou_print_count_${target.id}`, String(Number(localStorage.getItem(`ou_print_count_${target.id}`) || 0) + 1));
    } else if (type === 'kot' && manual) {
      logAction(vendorId, 'KOT_REPRINT', { orderId: target.id, meta: { token: target.token } });
    }
    const res = printOrderSlip(target, type);
    if (res.warning) {
      toast(res.warning, { icon: 'ℹ️' });
    } else if (res.ok && res.usedDriver === 'rawbt') {
      toast.success(`Sent #${target.token} ${type.toUpperCase()} to Bluetooth printer`);
    }
  };

  // Cart & Modifiers
  const [cart, setCart] = useState<CartItem[]>([]);
  const [searchCode, setSearchCode] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('top');
  const [isParcel, setIsParcel] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [showNameInput, setShowNameInput] = useState(false);
  const [discountAmount, setDiscountAmount] = useState(0);
  const [showDiscountSheet, setShowDiscountSheet] = useState(false);
  const [isPanelOpen, setIsPanelOpen] = useState(false);

  // Submission lock (ref prevents double-taps before React re-renders)
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  // finalX (Ylist #2): one id per checkout, made when Cash/UPI is tapped, reused on every retry.
  const clientOrderIdRef = useRef<string | null>(null);
  const [savedOffline, setSavedOffline] = useState(false);
  const [unsyncedCount, setUnsyncedCount] = useState(() => outboxOrders(vendorId).length);
  useEffect(() => {
    const on = () => setUnsyncedCount(outboxOrders(vendorId).length);
    window.addEventListener('ou:outbox-changed', on);
    return () => window.removeEventListener('ou:outbox-changed', on);
  }, [vendorId]);
  useEffect(() => { setTokenGetter(getToken); }, [getToken]);
  // finalX (Ylist #5): one add-on suggestion
  const [addonPairs, setAddonPairs] = useState<AddonPair[]>([]);
  const [addonLearned, setAddonLearned] = useState<LearnedPair[]>([]);
  const [addonDismissed, setAddonDismissed] = useState<Set<string>>(new Set());
  const [addonDone, setAddonDone] = useState(false); // one prompt per order: once added or dismissed, no more
  const [queueSize, setQueueSize] = useState(0);
  const voiceReadyConfirm = useRef<{ token: number; at: number } | null>(null);

  // finalX (OU-40): today's recent orders survive a refresh (kept on this device for today only).
  const recentKey = `ou_pos_recent_${vendorId}_${new Date().toDateString()}`;
  const [recentOrders, setRecentOrdersRaw] = useState<RecentOrder[]>(() => {
    try { return JSON.parse(localStorage.getItem(recentKey) || '[]'); } catch { return []; }
  });
  const setRecentOrders = (fn: (prev: RecentOrder[]) => RecentOrder[]) =>
    setRecentOrdersRaw((prev) => {
      const next = fn(prev);
      try { localStorage.setItem(recentKey, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  const [customDiscount, setCustomDiscount] = useState('');
  const [customDiscountType, setCustomDiscountType] = useState<'INR' | 'PCT'>('INR');
  const [packingFeeInr, setPackingFeeInr] = useState(10);

  const searchInputRef = useRef<HTMLInputElement>(null);

  // 1. Fetch Menu, UPI Payment Settings & Stall Name
  useEffect(() => {
    const initPOS = async () => {
      try {
        const token = await getToken();
        const headers = { Authorization: `Bearer ${token}` };

        const [menuRes, paymentRes, profileRes] = await Promise.all([
          fetch(`${API_URL}/api/vendors/${vendorId}/menu-editor`, { headers }),
          fetch(`${API_URL}/api/vendors/${vendorId}/payment`, { headers }),
          fetch(`${API_URL}/api/vendors/${vendorId}/profile`),
        ]);

        const cache: { menu?: MenuItem[]; upiId?: string; name?: string; packingFee?: number } = {};
        if (menuRes.ok) {
          const menuData = await menuRes.json();
          const items: MenuItem[] = menuData.items || [];
          // finalX (Ylist #8 / expert): short codes are unique (no two dishes both "VP")
          const given = items.map((m) => m.code).filter(Boolean) as string[];
          const auto = suggestCodes(items.filter((m) => !m.code).map((m) => m.name), given);
          let k = 0;
          const processedMenu = items.map((m) => ({ ...m, code: m.code || auto[k++] }));
          setMenu(processedMenu);
          cache.menu = processedMenu;
        }

        if (paymentRes.ok) {
          const paymentData = await paymentRes.json();
          if (paymentData.upiId) setUpiId(paymentData.upiId);
          cache.upiId = paymentData.upiId;
        }

        if (profileRes.ok) {
          const profileData = await profileRes.json();
          if (profileData.name) setShopName(profileData.name);
          if (typeof profileData.packingFee === 'number' && profileData.packingFee >= 0) setPackingFeeInr(profileData.packingFee);
          cache.name = profileData.name;
          cache.packingFee = profileData.packingFee;
        }
        if (cache.menu) cacheMenu(vendorId, cache);
        if (flagOn('addon')) {
          apiFetch(`/api/vendors/${vendorId}/addon-pairs`).then((r) => r.json()).then((j) => setAddonPairs(j.pairs || [])).catch(() => {});
          apiFetch(`/api/vendors/${vendorId}/addon-suggestions`).then((r) => r.json()).then((j) => setAddonLearned(j.suggestions || [])).catch(() => {});
        }
      } catch (err) {
        // finalX (Ylist #2): no internet when opening the counter → start from the last saved menu
        const c = cachedMenu<{ menu?: MenuItem[]; upiId?: string; name?: string; packingFee?: number }>(vendorId);
        if (c?.menu) {
          setMenu(c.menu);
          if (c.upiId) setUpiId(c.upiId);
          if (c.name) setShopName(c.name);
          if (typeof c.packingFee === 'number') setPackingFeeInr(c.packingFee);
          toast('Offline — using the menu saved on this phone', { icon: '📴' });
        }
        console.error('Failed to initialize POS', err);
      } finally {
        setIsLoading(false);
      }
    };

    if (vendorId) initPOS();
  }, [vendorId, API_URL, getToken]);

  // Calculations
  const rawSubtotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.price * item.qty, 0),
    [cart]
  );
  const totalItemsCount = useMemo(
    () => cart.reduce((sum, item) => sum + item.qty, 0),
    [cart]
  );
  const packingFee = isParcel ? packingFeeInr : 0;
  const safeDiscount = Math.min(discountAmount, rawSubtotal);
  const finalTotal = Math.max(0, rawSubtotal - safeDiscount + packingFee);

  // finalX: when a dish is marked sold out (or the menu changes) elsewhere, refresh the counter's menu
  useEffect(() => {
    const reload = async () => {
      try {
        const r = await apiFetch(`/api/vendors/${vendorId}/menu-editor`);
        if (!r.ok) return;
        const j = await r.json();
        const items: MenuItem[] = j.items || [];
        setMenu((prev) => {
          const prevCode = new Map(prev.map((m) => [m.id, m.code]));
          const given = items.map((m) => m.code || prevCode.get(m.id)).filter(Boolean) as string[];
          const auto = suggestCodes(items.filter((m) => !m.code && !prevCode.get(m.id)).map((m) => m.name), given);
          let k = 0;
          return items.map((m) => ({ ...m, code: m.code || prevCode.get(m.id) || auto[k++] }));
        });
        // a sold-out dish already in the cart is flagged, not silently billed
        const soldOut = new Set(items.filter((m) => m.available === false).map((m) => m.id));
        const hit = cartRef.current.filter((c) => soldOut.has(c.id));
        if (hit.length) toast(`${hit.map((c) => c.name).join(', ')} just went sold out — check the cart`, { icon: '⚠️' });
      } catch { /* offline: keep what we have */ }
    };
    window.addEventListener('ou:menu-changed', reload);
    const i = window.setInterval(reload, 60000);
    return () => { window.removeEventListener('ou:menu-changed', reload); window.clearInterval(i); };
  }, [vendorId]);

  // finalX: refs so voice commands always see the latest cart
  const cartRef = useRef<CartItem[]>([]);
  cartRef.current = cart;
  const parcelRef = useRef(false);
  parcelRef.current = isParcel;
  const finalTotalRef = useRef(0);
  finalTotalRef.current = finalTotal;

  const addonPick = useMemo(
    () => (addonDone ? null : pickAddon(cart, menu.map((m) => ({ id: m.id, name: m.name, price: m.price, category: m.category, veg: m.veg, available: m.available })), addonPairs, addonLearned, { hourIst: istParts().h, dismissed: addonDismissed })),
    [cart, menu, addonPairs, addonLearned, addonDismissed, addonDone],
  );
  useEffect(() => {
    let live = true;
    const load = () => apiFetch(`/api/vendors/${vendorId}/kitchen-queue`).then((r) => r.json()).then((j) => { if (live) setQueueSize((j.orders || []).length); }).catch(() => {});
    load();
    const i = window.setInterval(load, 20000);
    return () => { live = false; window.clearInterval(i); };
  }, [vendorId]);

  // "Sunn Ustaad, token 12 ready" — same unpaid double-check as the Orders screen
  const voiceMarkReady = async (tokenNo: number): Promise<string> => {
    try {
      const r = await apiFetch(`/api/vendors/${vendorId}/kitchen-queue`);
      const j = await r.json();
      const order = (j.orders || []).find((o: { token: number | string }) => String(o.token) === String(tokenNo));
      if (!order) return `Token ${tokenNo} is not in today's kitchen list`;
      const unpaid = String(order.paymentStatus || '').toUpperCase() !== 'PAID';
      const pending = voiceReadyConfirm.current;
      if (unpaid && !(pending && pending.token === tokenNo && Date.now() - pending.at < 10000)) {
        voiceReadyConfirm.current = { token: tokenNo, at: Date.now() };
        return `Token ${tokenNo} is NOT paid — say it again to mark ready anyway`;
      }
      voiceReadyConfirm.current = null;
      const res = await apiFetch(`/api/orders/${order.id}/kitchen-status`, { method: 'PATCH', body: { status: 'completed' }, vendorId });
      if (!res.ok) return `Could not mark token ${tokenNo} ready`;
      if (unpaid) logAction(vendorId, 'HANDOVER_UNPAID', { orderId: order.id, amount: order.total, meta: { token: tokenNo, via: 'voice' } });
      return `Token ${tokenNo} ready ✅`;
    } catch {
      return 'No internet — mark ready on the screen';
    }
  };

  // Categories
  const categories = useMemo(() => {
    const rawCats = [...new Set(menu.map((m) => m.category).filter(Boolean))];
    return ['top', ...rawCats];
  }, [menu]);

  // Code Hit Detection (e.g. typing "VP" selects Vada Pav)
  const codeHit = useMemo(() => {
    const q = searchCode.trim().toUpperCase();
    if (!q) return null;
    return menu.find((m) => m.code === q && m.available !== false) || null;
  }, [searchCode, menu]);

  // Filtered Menu Items
  const displayedItems = useMemo(() => {
    if (searchCode.trim()) {
      const q = searchCode.trim().toLowerCase();
      return menu.filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          (m.code && m.code.toLowerCase().startsWith(q))
      );
    }
    if (selectedCategory === 'top') {
      return menu.filter((m) => m.available !== false).slice(0, 9);
    }
    return menu.filter((m) => m.category === selectedCategory);
  }, [menu, selectedCategory, searchCode]);

  // Cart Operations
  const addItemToCart = (item: MenuItem) => {
    setCart((prev) => {
      const existing = prev.find((c) => c.id === item.id);
      if (existing) {
        return prev.map((c) => (c.id === item.id ? { ...c, qty: c.qty + 1 } : c));
      }
      return [...prev, { id: item.id, name: item.name, price: item.price, qty: 1, veg: item.veg }];
    });
    setSearchCode('');
    if (searchInputRef.current) searchInputRef.current.focus();
  };

  const updateCartQty = (id: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.id === id ? { ...c, qty: Math.min(99, c.qty + delta) } : c))
        .filter((c) => c.qty > 0)
    );
  };

  // finalX (OU-40): custom discount in ₹ or %, capped at 50% of the bill so a typo can't give food away.
  const applyCustomDiscount = () => {
    const n = Number(customDiscount);
    if (!Number.isFinite(n) || n <= 0 || !Number.isInteger(n)) { toast.error('Enter a whole number'); return; }
    const amount = customDiscountType === 'PCT' ? Math.round((rawSubtotal * Math.min(n, 100)) / 100) : n;
    const cap = Math.floor(rawSubtotal * 0.5);
    if (amount > cap) { toast.error(`Max discount is 50% of the bill (₹${cap})`); return; }
    setDiscountAmount(amount);
    setCustomDiscount('');
    setShowDiscountSheet(false);
  };

  const clearPOS = () => {
    clientOrderIdRef.current = null;
    setAddonDone(false);
    setAddonDismissed(new Set());
    setSavedOffline(false);
    setCart([]);
    setCustomerName('');
    setShowNameInput(false);
    setIsParcel(false);
    setDiscountAmount(0);
    setSearchCode('');
    setLastOrder(null);
  };

  // Submit Counter Order to Authenticated Staff Endpoint
  const submitOrder = async (mode: 'CASH' | 'UPI') => {
    if (submittingRef.current || isSubmitting) return;
    if (cart.length === 0) {
      toast.error('Cart is empty');
      return;
    }

    // finalX (Ylist #4): big discounts need the PIN and are logged with the staff name
    const pct = rawSubtotal > 0 ? Math.round((safeDiscount / rawSubtotal) * 100) : 0;
    if (safeDiscount > 20 || pct > 15) {
      const who = await requireStepUp(vendorId, `Discount ₹${safeDiscount} (${pct}%) on this bill`);
      if (!who) return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    if (!clientOrderIdRef.current) clientOrderIdRef.current = uuid();
    const clientOrderId = clientOrderIdRef.current;
    const staff = getCurrentStaff(vendorId);
    const payload = {
      tableId: isParcel ? 'Parcel' : 'Counter',
      customerName: customerName.trim() || 'Counter Walk-up',
      customerPhone: '0000000000',
      paymentMode: mode,
      packIt: isParcel,
      manualDiscount: safeDiscount,
      items: cart.map((c) => ({ menuItemId: c.id, name: c.name, qty: c.qty, price: c.price })),
      clientOrderId,
      clientTotal: finalTotal,
      paymentStatus: 'PAID',
      staffId: staff?.staffId,
      deviceId: getDeviceId(),
    };
    const afterPlaced = (orderId: string, tokenNum: string, serverTotal: number, offline: boolean, billNo?: string) => {
      setCreatedToken(tokenNum);
      setSavedOffline(offline);
      if (safeDiscount > 0) logAction(vendorId, 'DISCOUNT', { orderId, amount: safeDiscount, meta: { pct, token: tokenNum } });
      const printableOrder: PrintableOrder = {
        id: orderId,
        token: tokenNum,
        tableId: isParcel ? 'Parcel' : 'Counter',
        customerName: customerName.trim() || 'Counter Walk-up',
        paymentMode: mode,
        total: serverTotal,
        discountAmount: safeDiscount,
        packingFee,
        createdAt: new Date(),
        storeNameFallback: shopName,
        items: cart.map((c) => ({ name: c.name, qty: c.qty, price: c.price, veg: c.veg })),
        ...(billNo ? { billNo } : {}),
      } as PrintableOrder;
      setLastOrder(printableOrder);
      const printerCfg = getPrinterSettings();
      if (printerCfg.autoPrintKot) {
        void handlePrintLast('kot', printableOrder);
        if (printerCfg.autoPrintBill) toast('KOT printed — tap Print Bill for the customer slip', { icon: '🧾' });
      } else if (printerCfg.autoPrintBill) {
        void handlePrintLast('bill', printableOrder);
      }
      const newRecent: RecentOrder = {
        label: cart.map((c) => (c.qty > 1 ? `${c.qty}× ${c.name}` : c.name)).join(' + '),
        total: serverTotal,
        items: [...cart],
        unsynced: offline,
      };
      setRecentOrders((prev) => [newRecent, ...prev.slice(0, 4)]);
      clientOrderIdRef.current = null;
      setStep('done');
    };
    const saveOffline = () => {
      const localToken = nextOfflineToken(vendorId);
      const localBillNo = nextOfflineBillNo(vendorId, (getPrinterSettings() as { billPrefix?: string }).billPrefix || '');
      enqueueOrder(vendorId, {
        clientOrderId, localToken, localBillNo, occurredAt: new Date().toISOString(), attempts: 0,
        payload: { ...payload, meta: mode === 'UPI' ? { unverified: true } : undefined },
        total: finalTotal, label: cart.map((c) => `${c.qty}× ${c.name}`).join(', '),
      });
      window.dispatchEvent(new CustomEvent('ou:net-state', { detail: true }));
      logAction(vendorId, 'OFFLINE_ORDER', { orderId: clientOrderId, amount: finalTotal, meta: { token: localToken, mode } });
      if (mode === 'UPI') toast('Saved offline. Check the UPI amount on your soundbox/app — the owner will verify it.', { icon: '⚠️', duration: 5000 });
      afterPlaced(clientOrderId, localToken, finalTotal, true, localBillNo);
    };
    try {
      let res: Response;
      try {
        res = await apiFetch(`/api/vendors/${vendorId}/counter-orders`, { method: 'POST', body: payload, idempotencyKey: clientOrderId, vendorId });
      } catch (netErr) {
        if (isNetworkError(netErr)) { saveOffline(); return; }
        throw netErr;
      }
      // server down (Render 502/503) or an HTML error page: bill offline with the same id — the key makes it safe
      if (res.status >= 500) { saveOffline(); return; }
      let data: { error?: string; tokenNumber?: number | string; total?: number; id?: string };
      try { data = await res.json(); } catch { saveOffline(); return; }

      if (!res.ok) {
        toast.error(data.error || 'Failed to place order');
        return;
      }

      const tokenNum = String(data.tokenNumber || '1');
      const serverTotal = typeof data.total === 'number' ? data.total : finalTotal;
      afterPlaced(String(data.id), tokenNum, serverTotal, false);
    } catch (err) {
      toast.error(friendlyError(err, 'Could not save the sale — the cart is kept, try again.'));
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="p-8 text-center text-[#9A9184] font-semibold text-sm">
        Loading Counter Terminal…
      </div>
    );
  }

  // ==========================================
  // STEP 2: REAL SCANNABLE CUSTOMER UPI QR CODE
  // ==========================================
  if (step === 'upi') {
    const hasValidUpi = Boolean(upiId && upiId.includes('@'));
    const upiLink = hasValidUpi
      ? `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(shopName)}&am=${finalTotal}&cu=INR`
      : '';

    return (
      <div className="p-4 max-w-md mx-auto space-y-4 font-sans text-[#F5F0E8]">
        <button
          disabled={isSubmitting}
          onClick={() => setStep('build')}
          className="min-h-[40px] px-4 rounded-full border border-[#3A352E] bg-[#1C1A18] text-sm font-semibold disabled:opacity-40"
        >
          ← Back
        </button>

        <div className="bg-[#1C1A18] border border-[#3A352E] rounded-2xl p-6 text-center flex flex-col items-center space-y-3 shadow-lg">
          <div className="text-xs uppercase font-bold text-[#9A9184] tracking-wider">
            Show this to the customer
          </div>

          {hasValidUpi ? (
            <div className="bg-white p-3 rounded-xl">
              <QRCodeSVG value={upiLink} size={220} level="M" bgColor="#ffffff" fgColor="#1C1A17" />
            </div>
          ) : (
            <div className="w-[220px] h-[220px] rounded-xl bg-[#26231F] border border-amber-500/40 flex flex-col items-center justify-center p-4 text-center">
              <span className="text-sm font-bold text-amber-400">No UPI ID Saved</span>
              <span className="text-xs text-[#9A9184] mt-1">
                Add your Merchant UPI ID in More → Payment Settings, or use your physical counter QR.
              </span>
            </div>
          )}

          <div className="font-bold text-base">{shopName}</div>
          <div className="text-3xl font-extrabold text-[#E5B35C] tabular-nums">
            ₹{finalTotal}
          </div>
          <div className="text-xs text-[#9A9184]">
            {hasValidUpi ? `Paying ${upiId}` : 'Verify payment on your soundbox/phone before confirming'}
          </div>
        </div>

        <button
          disabled={isSubmitting}
          onClick={() => submitOrder('UPI')}
          className="w-full h-14 rounded-xl bg-[#5CC97B] text-[#15291B] font-extrabold text-base active:scale-95 transition-transform disabled:opacity-40"
        >
          {isSubmitting ? 'Confirming…' : 'Customer Paid by UPI ✓'}
        </button>
      </div>
    );
  }

  // ==========================================
  // STEP 3: TOKEN ISSUED SCREEN
  // ==========================================
  if (step === 'done') {
    return (
      <div className="min-h-[75vh] flex flex-col items-center justify-center p-6 text-center font-sans text-[#F5F0E8] space-y-2">
        <div className="text-sm font-semibold uppercase tracking-wider text-[#9A9184]">Token</div>
        <div className="text-9xl font-black text-[#E5B35C] tabular-nums leading-none">
          #{createdToken}
        </div>
        <div className="text-sm text-[#C7BFB2] pt-2">Order sent straight to kitchen grill 🔥</div>
        {savedOffline && (
          <div data-testid="saved-offline" className="mt-2 px-3 py-2 rounded-lg bg-[#2E1A10] border border-orange-500/30 text-orange-300 text-xs font-semibold max-w-xs">
            📴 Saved on this phone — will sync when internet is back. Kitchen gets it from the printed KOT.
          </div>
        )}

        <div className="w-full max-w-xs pt-6 space-y-2.5">
          {lastOrder && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void handlePrintLast('kot', undefined, true)}
                className="h-12 rounded-xl border border-[#3A352E] bg-[#1C1A18] text-[#F5F0E8] hover:border-[#E5B35C] font-bold text-sm active:scale-95 transition-all"
              >
                🖨 Print KOT
              </button>
              <button
                type="button"
                onClick={() => void handlePrintLast('bill', undefined, true)}
                className="h-12 rounded-xl border border-[#E5B35C]/50 bg-[#26231F] text-[#E5B35C] font-bold text-sm active:scale-95 transition-all"
              >
                🧾 Print Bill
              </button>
            </div>
          )}

          <button
            onClick={() => {
              clearPOS();
              setStep('build');
            }}
            className="w-full h-16 rounded-xl bg-[#E5B35C] text-[#1A1206] font-bold text-lg active:scale-95 transition-transform"
          >
            Next customer →
          </button>
        </div>
      </div>
    );
  }

  // ==========================================
  // STEP 1: RAPID ORDER BUILD TERMINAL
  // ==========================================
  return (
    <div className="flex flex-col md:flex-row flex-1 min-h-0 bg-[#121110] text-[#F5F0E8] font-sans overflow-hidden">
      {/* LEFT COLUMN: Search, Recents, Tabs & Tile Grid */}
      <div className="flex-1 flex flex-col p-3 overflow-hidden min-h-0">
        <div className="flex gap-2 shrink-0">
          <div className="flex-1 h-12 rounded-lg bg-[#26231F] border border-[#3A352E] flex items-center px-3 gap-2">
            <Search className="w-4 h-4 text-[#9A9184] shrink-0" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Code (e.g. VP) or dish name…"
              value={searchCode}
              onChange={(e) => setSearchCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && codeHit) {
                  addItemToCart(codeHit);
                }
              }}
              className="bg-transparent border-none outline-none text-sm text-white flex-1 min-w-0"
            />
            {searchCode && (
              <button onClick={() => setSearchCode('')} className="text-xs text-[#9A9184]">
                ✕
              </button>
            )}
          </div>
        </div>

        {codeHit && (
          <button
            onClick={() => addItemToCart(codeHit)}
            className="mt-2 min-h-[48px] rounded-lg bg-[#14223A] border border-[#7FB0F0]/30 text-[#7FB0F0] px-3 flex items-center justify-between text-sm font-semibold shrink-0"
          >
            <span>
              ⚡ <b>{codeHit.code}</b> → {codeHit.name}
            </span>
            <span className="text-xs">Tap or press Enter to add +</span>
          </button>
        )}

        {recentOrders.length > 0 && !searchCode && (
          <div className="flex gap-2 overflow-x-auto no-scrollbar py-2 shrink-0">
            {recentOrders.map((ro, idx) => (
              <button
                key={idx}
                onClick={() => {
                  ro.items.forEach((it) => {
                    setCart((prev) => {
                      const ex = prev.find((c) => c.id === it.id);
                      if (ex) {
                        return prev.map((c) =>
                          c.id === it.id ? { ...c, qty: c.qty + it.qty } : c
                        );
                      }
                      return [...prev, { ...it }];
                    });
                  });
                }}
                className="shrink-0 min-h-[40px] px-3 rounded-full border border-[#3A352E] bg-[#1C1A18] text-xs font-semibold hover:border-[#E5B35C] active:scale-95 transition-all text-[#C7BFB2]"
              >
                {ro.unsynced && unsyncedCount > 0 && <span title="Saved on this phone, not synced yet" data-testid="recent-unsynced">⏳ </span>}{ro.label} · <b className="text-[#E5B35C]">₹{ro.total}</b>
              </button>
            ))}
          </div>
        )}

        <div className="flex gap-1.5 overflow-x-auto no-scrollbar py-1 shrink-0">
          {categories.map((c) => (
            <button
              key={c}
              onClick={() => {
                setSelectedCategory(c);
                setSearchCode('');
              }}
              className={`min-h-[36px] px-3.5 rounded-lg border text-xs font-semibold shrink-0 transition-colors ${
                selectedCategory === c && !searchCode
                  ? 'bg-[#F5F0E8] text-[#121110] border-[#F5F0E8]'
                  : 'bg-[#1C1A18] border-[#3A352E] text-[#C7BFB2]'
              }`}
            >
              {c === 'top' ? 'Top sellers' : c}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 content-start auto-rows-max gap-2 py-2 pr-1 min-h-0">
          {/* finalX (UX-28): a new stall's counter points to the menu instead of a dead end */}
          {menu.length === 0 && (
            <div className="col-span-full rounded-xl border border-dashed border-[#3A352E] p-5 text-center space-y-3" data-testid="counter-empty">
              <p className="text-sm font-semibold text-[#F5F0E8]">No dishes yet</p>
              <p className="text-xs text-[#9A9184]">Add your dishes once — they show here as big buttons for billing.</p>
              <div className="flex gap-2 justify-center flex-wrap">
                {flagOn('menuImport') && <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('ou:go', { detail: { tab: 'menu', openImport: true } }))} className="min-h-[44px] px-4 rounded-xl bg-[#E5B35C] text-[#1A1206] text-sm font-bold">📷 Import a menu photo</button>}
                <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('ou:go', { detail: { tab: 'menu' } }))} className="min-h-[44px] px-4 rounded-xl border border-[#3A352E] text-sm font-semibold">+ Add dishes</button>
              </div>
            </div>
          )}
          {searchCode.trim() && displayedItems.length === 0 && (
            <p className="col-span-full text-sm text-[#9A9184] text-center py-6">
              No dish matches “{searchCode.trim()}”. Try the first letters of each word (e.g. VP for Vada Pav).
            </p>
          )}
          {displayedItems.map((item) => {
            const inCart = cart.find((c) => c.id === item.id);
            const qty = inCart?.qty || 0;
            const isSoldOut = item.available === false;

            return (
              <button
                key={item.id}
                disabled={isSoldOut}
                onClick={() => addItemToCart(item)}
                className={`relative h-[88px] rounded-xl border p-2 flex flex-col justify-between text-left active:scale-[0.97] transition-transform ${
                  isSoldOut
                    ? 'opacity-40 bg-[#1C1A18] border-[#3A352E]'
                    : 'bg-[#1C1A18] border-[#3A352E] hover:border-[#E5B35C]'
                }`}
              >
                <span
                  className={`w-3.5 h-3.5 border-[1.5px] rounded-[2px] inline-grid place-items-center absolute top-2 right-2 shrink-0 ${
                    item.veg ? 'border-[#34B866]' : 'border-[#C77A45]'
                  }`}
                >
                  <span
                    className={
                      item.veg
                        ? 'w-1.5 h-1.5 rounded-full bg-[#34B866]'
                        : 'w-1.5 h-1.5 bg-[#C77A45] [clip-path:polygon(50%_0,100%_100%,0_100%)]'
                    }
                  />
                </span>

                <div className="text-[15px] leading-[19px] font-semibold text-white line-clamp-2 pr-4">
                  {item.name}
                </div>

                <div className="text-[15px] font-bold tabular-nums text-[#E5B35C]">
                  ₹{item.price}
                </div>

                {qty > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[28px] h-7 rounded-full bg-[#E5B35C] text-[#1A1206] font-bold text-sm grid place-items-center px-1.5 tabular-nums shadow-md">
                    {qty}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* RIGHT REGISTER / BOTTOM DOCKED PANEL */}
      <div className="w-full md:w-80 lg:w-96 bg-[#1C1A18] border-t md:border-t-0 md:border-l border-[#3A352E] p-3 flex flex-col justify-between shrink-0 shadow-xl max-h-[50vh] md:max-h-none overflow-y-auto">
        <div>
          <button
            onClick={() => setIsPanelOpen(!isPanelOpen)}
            className="w-full flex items-center justify-between min-h-[44px] pb-2 border-b border-[#3A352E]"
          >
            <div className="text-left">
              <span className="text-xl font-bold tabular-nums">
                {totalItemsCount > 0 ? (
                  <>
                    {totalItemsCount} {totalItemsCount === 1 ? 'item' : 'items'} · ₹{finalTotal}
                  </>
                ) : (
                  <span className="text-sm font-semibold text-[#7A7266]">
                    Tap dishes to add them
                  </span>
                )}
              </span>
              {safeDiscount > 0 && (
                <span className="text-xs text-[#5CC97B] font-bold ml-2">−₹{safeDiscount}</span>
              )}
            </div>
            <span className="text-sm font-bold text-[#7A7266] lg:hidden">
              {isPanelOpen ? '▾' : '▴'}
            </span>
          </button>

          {flagOn('voice') && (
          <div className={`${!isPanelOpen ? 'hidden lg:block' : 'block'} mt-2`}>
            <VoiceBilling
              vendorId={vendorId}
              menu={menu}
              getCart={() => cartRef.current}
              setCartAll={(c) => setCart(c)}
              add={(id, qty) => { const it = menu.find((m) => m.id === id); if (!it || it.available === false) return; setCart((prev) => { const ex = prev.find((c) => c.id === id); return ex ? prev.map((c) => (c.id === id ? { ...c, qty: Math.min(99, c.qty + qty) } : c)) : [...prev, { id: it.id, name: it.name, price: it.price, qty, veg: it.veg }]; }); setIsPanelOpen(true); }}
              remove={(id, qty) => updateCartQty(id, -qty)}
              setParcel={(on) => setIsParcel(on)}
              getParcel={() => parcelRef.current}
              onBill={() => { setIsPanelOpen(true); toast(`Total ₹${finalTotalRef.current} — tap Cash or UPI`, { icon: '🧾', duration: 4000 }); }}
              onClear={clearPOS}
              onReady={voiceMarkReady}
              onRepeat={() => { const last = recentOrders[0]; if (!last) return false; last.items.forEach((it) => { for (let i = 0; i < it.qty; i++) { const m = menu.find((x) => x.id === it.id); if (m) addItemToCart(m); } }); return true; }}
            />
          </div>
          )}

          <div
            className={`divide-y divide-[#3A352E]/60 max-h-48 overflow-y-auto pr-1 my-2 ${
              !isPanelOpen ? 'hidden lg:block' : 'block'
            }`}
          >
            {cart.map((c) => (
              <div key={c.id} className="py-2 flex items-center justify-between text-xs">
                <div className="truncate pr-2">
                  <span className="font-semibold text-white block truncate">{c.name}</span>
                  <span className="text-[#9A9184]">₹{c.price * c.qty}</span>
                </div>

                <div className="w-24 h-8 rounded-lg bg-[#E5B35C] text-[#1A1206] flex items-center justify-between font-bold text-xs shrink-0">
                  <button
                    onClick={() => updateCartQty(c.id, -1)}
                    className="w-8 h-8 text-base text-center"
                  >
                    −
                  </button>
                  <span>{c.qty}</span>
                  <button
                    onClick={() => updateCartQty(c.id, 1)}
                    className="w-8 h-8 text-base text-center"
                  >
                    +
                  </button>
                </div>
              </div>
            ))}
          </div>

          {addonPick && queueSize < 5 && (
            <div data-testid="addon-chip" className="flex items-center gap-2 rounded-lg border border-[#E5B35C]/40 bg-[#26231F] px-2.5 py-1.5 text-xs">
              <span className="flex-1 min-w-0 truncate text-[#E5B35C] font-semibold">💡 {addonPick.message}</span>
              <button type="button" data-testid="addon-add" className="min-h-[32px] px-2.5 rounded-md bg-[#E5B35C] text-[#1A1206] font-bold"
                onClick={() => { addItemToCart(addonPick.item as MenuItem); setAddonDone(true); }}>+ Add</button>
              <button type="button" aria-label="No thanks" className="min-h-[32px] px-2 text-[#9A9184]"
                onClick={() => setAddonDone(true)}>✕</button>
            </div>
          )}

          <div className="flex gap-2 flex-wrap items-center py-2">
            <button
              onClick={() => setIsParcel(!isParcel)}
              className="flex items-center gap-1.5 text-xs font-semibold text-[#C7BFB2]"
            >
              <span
                className={`w-10 h-5 rounded-full relative transition-colors ${
                  isParcel ? 'bg-[#34B866]' : 'bg-[#3A352E]'
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                    isParcel ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </span>
              <span>Parcel (+₹{packingFeeInr})</span>
            </button>

            {showNameInput ? (
              <input
                type="text"
                placeholder="Name"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="h-8 px-2.5 rounded-lg bg-[#26231F] border border-[#3A352E] text-xs text-white outline-none w-28"
              />
            ) : (
              <button
                onClick={() => setShowNameInput(true)}
                className="min-h-[32px] px-3 rounded-full border border-[#3A352E] text-xs font-semibold"
              >
                + Name
              </button>
            )}

            <button
              onClick={() => setShowDiscountSheet(true)}
              className="min-h-[32px] px-3 rounded-full border border-[#3A352E] text-xs font-semibold"
            >
              {safeDiscount > 0 ? `−₹${safeDiscount}` : 'Discount'}
            </button>

            {cart.length > 0 && (
              <button onClick={clearPOS} className="text-xs text-red-400 underline ml-auto">
                Clear
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#3A352E]">
          <button
            disabled={cart.length === 0 || isSubmitting}
            onClick={() => submitOrder('CASH')}
            className="h-16 rounded-xl bg-[#E5B35C] text-[#1A1206] font-extrabold text-lg flex items-center justify-center tabular-nums active:scale-95 transition-transform disabled:opacity-40"
          >
            {isSubmitting ? 'Placing…' : `Cash ₹${finalTotal}`}
          </button>

          <button
            disabled={cart.length === 0 || isSubmitting}
            onClick={() => setStep('upi')}
            className="h-16 rounded-xl bg-[#E5B35C] text-[#1A1206] font-extrabold text-lg flex items-center justify-center tabular-nums active:scale-95 transition-transform disabled:opacity-40"
          >
            UPI ₹{finalTotal}
          </button>
        </div>
      </div>

      {/* Discount Bottom Sheet Modal */}
      {showDiscountSheet && (
        <div
          onClick={() => setShowDiscountSheet(false)}
          className="fixed inset-0 bg-black/60 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-[#1C1A18] rounded-t-2xl sm:rounded-2xl border border-[#3A352E] p-5 shadow-2xl space-y-3"
          >
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-base">Discount</h3>
              <button
                type="button"
                onClick={() => setShowDiscountSheet(false)}
                className="w-7 h-7 rounded-full bg-[#26231F] text-[#9A9184] flex items-center justify-center"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {[0, 5, 10, 20].map((disc) => (
                <button
                  key={disc}
                  onClick={() => {
                    setDiscountAmount(disc);
                    setShowDiscountSheet(false);
                  }}
                  className={`min-h-[52px] rounded-xl border text-sm font-bold tabular-nums ${
                    discountAmount === disc
                      ? 'border-[#E5B35C] bg-[#E5B35C]/20 text-[#E5B35C]'
                      : 'border-[#3A352E] bg-[#26231F] text-white'
                  }`}
                >
                  {disc === 0 ? 'No discount' : `−₹${disc}`}
                </button>
              ))}
            </div>
            <div className="pt-2 border-t border-[#3A352E] space-y-2">
              <div className="text-xs font-semibold text-[#9A9184]">Custom (max 50% of ₹{rawSubtotal})</div>
              <div className="flex gap-2">
                <div className="inline-flex rounded-lg border border-[#3A352E] overflow-hidden shrink-0">
                  {(['INR', 'PCT'] as const).map((t) => (
                    <button key={t} type="button" onClick={() => setCustomDiscountType(t)} className={`w-11 h-11 text-sm font-bold ${customDiscountType === t ? 'bg-[#E5B35C] text-[#1A1206]' : 'bg-[#26231F] text-white'}`}>{t === 'INR' ? '₹' : '%'}</button>
                  ))}
                </div>
                <input type="number" inputMode="numeric" min={1} step={1} value={customDiscount} onChange={(e) => setCustomDiscount(e.target.value)} placeholder={customDiscountType === 'INR' ? 'e.g. 15' : 'e.g. 10'} aria-label="Custom discount" className="flex-1 min-w-0 h-11 rounded-lg bg-[#26231F] border border-[#3A352E] px-3 text-white" />
                <button type="button" onClick={applyCustomDiscount} className="h-11 px-4 rounded-lg bg-[#E5B35C] text-[#1A1206] font-bold text-sm">Apply</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}