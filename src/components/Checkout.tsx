import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { FoodArt } from './FoodArt';
import toast from 'react-hot-toast';
import { upsertActiveOrder, removeActiveOrder } from '../utils/activeOrders';
import { normalizeIndianMobile, LIMITS } from '../utils/validation';
import { friendlyError } from '../utils/friendlyError';
import { buildCustomerFields } from '../utils/orderNote';
import { pickAddon, type AddonPair, type LearnedPair } from '../utils/addon';
import { flagOn, getDeviceId, istParts } from '../utils/ylistCore';
import { getCustomerState } from '../utils/customerProfile';
import { useCart } from '../context/CartContext';
import { unlockAudio } from '../utils/soundAlerts';

declare global {
  interface Window {
    Razorpay: any;
  }
}

interface MenuItem {
  id: string;
  name: string;
  price: number;
  category: string;
  veg: boolean;
  prep?: string;
  available?: boolean;
}

interface Promo {
  id: string;
  code: string;
  type: string;
  value: number;
  minOrderValue: number;
  isActive: boolean;
  expiresAt?: string | null;
}

interface VendorPaymentConfig {
  available: boolean;
  paymentType?: 'UPI' | 'RAZORPAY';
  upiId?: string;
  qrImagePath?: string;
  razorpayKeyId?: string;
  requireCustomerPhone?: boolean;
}

interface RazorpayProof {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}

// finalX (OU-15): default only — the stall's own packing fee comes from its profile (packingFee).
const DEFAULT_PACKING_FEE_INR = 10;
const TINTS = ['#F6E7D3', '#F3DCCB', '#EAE3C8', '#E3EBD5', '#F1D9D4', '#E8DFD0'];
const getTint = (id: string) => {
  const hash = [...(id || 'x')].reduce((acc, c) => acc + c.charCodeAt(0), 0);
  return TINTS[hash % TINTS.length];
};

// Cleans browser autofill like "+91 98765 43210" or "09876543210" into "9876543210" (display only;
// finalX OU-34: validity is decided by normalizeIndianMobile from utils/validation).
const normalizeIndianPhone = (raw: string): string => {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits.slice(0, 10);
};

export default function Checkout({
  vendorId,
  tableId,
  onBack,
  onOrderPlaced,
}: {
  vendorId: string;
  tableId: string;
  onBack: () => void;
  onOrderPlaced?: (orderId: string, vendorName?: string) => void;
}) {
  const { cart, updateQty, addToCart, clearCart, replaceCart } = useCart();
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [vendorName, setVendorName] = useState('OrderUstaad');
  const [showOrderDetails, setShowOrderDetails] = useState(false);

  // finalX (Ylist #9): no name box in the cart. A name is only sent if the customer gave it
  // earlier (3rd visit ask on the tracker); otherwise the token identifies the order.
  const [customerName] = useState(
    () => (localStorage.getItem('ou_customer_name') || '').slice(0, LIMITS.customerNameMax)
  );
  const [packingFeeInr, setPackingFeeInr] = useState(DEFAULT_PACKING_FEE_INR);
  const [phone, setPhone] = useState(
    () => normalizeIndianPhone(localStorage.getItem('ou_customer_phone') || '')
  );
  const [cookNote, setCookNote] = useState('');
  const [packIt, setPackIt] = useState(false);

  // Promo Engine States
  const [promoCode, setPromoCode] = useState('');
  const [showCodeInput, setShowCodeInput] = useState(false);
  const [availablePromos, setAvailablePromos] = useState<Promo[]>([]);
  const [discountAmount, setDiscountAmount] = useState(0);
  const [appliedPromoCode, setAppliedPromoCode] = useState<string | null>(null);

  // Payment, Submission Guard & Inline Field Validation
  const [paymentMode, setPaymentMode] = useState<'RAZORPAY' | 'UPI' | 'CASH'>('CASH');
  const [vendorPayment, setVendorPayment] = useState<VendorPaymentConfig | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; phone?: string }>({});

  const selectPaymentMode = (mode: 'RAZORPAY' | 'UPI' | 'CASH') => {
    setPaymentMode(mode);
    localStorage.setItem('ou_last_payment_mode', mode);
  };

  // Check-in Reorder Context (Reminder or Offer)
  const [checkinContext, setCheckinContext] = useState<{
    vendorId: string;
    parentOrderId: string;
    source: 'rem' | 'off';
    offerItemId?: string | null;
    offerItemName?: string;
    offerPrice?: number;
    regularPrice?: number;
  } | null>(() => {
    try {
      const raw = sessionStorage.getItem('ou_checkin_reorder');
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed?.vendorId === vendorId ? parsed : null;
    } catch {
      return null;
    }
  });
  const autoAddedOfferRef = useRef<string | null>(null);

  // finalX (Ylist #9): no forced phone — the token identifies the order; the number is asked later, with a reason
  const requirePhone = vendorPayment?.requireCustomerPhone ?? false;
  const API_URL = import.meta.env.VITE_API_URL || 'https://pabee-backend-asia.onrender.com';

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  // 1. Parallel Bootstrap: Menu, Promos, Public Payment Config & Outlet Name
  useEffect(() => {
    if (!vendorId) return;
    const controller = new AbortController();

    const loadCheckoutData = async () => {
      try {
        const [menuRes, promoRes, payRes, profileRes] = await Promise.all([
          fetch(`${API_URL}/api/vendors/${vendorId}/menu`, { signal: controller.signal }),
          fetch(`${API_URL}/api/vendors/${vendorId}/promos`, { signal: controller.signal }),
          fetch(`${API_URL}/api/vendors/${vendorId}/payment/public`, { signal: controller.signal }),
          fetch(`${API_URL}/api/vendors/${vendorId}/profile`, { signal: controller.signal }),
        ]);

        if (controller.signal.aborted) return;

        if (menuRes.ok) {
          const data = await menuRes.json();
          setMenu(data.items || []);
        }

        if (promoRes.ok) {
          const data = await promoRes.json();
          const valid = (data.promos || []).filter((p: Promo) => {
            const isNotExpired =
              !p.expiresAt ||
              new Date(new Date(p.expiresAt).setHours(23, 59, 59, 999)) >= new Date();
            return p.isActive && isNotExpired;
          });
          setAvailablePromos(valid);
        }

        if (payRes.ok) {
          const data: VendorPaymentConfig = await payRes.json();
          setVendorPayment(data);
          const savedMode = localStorage.getItem('ou_last_payment_mode');
          if (savedMode === 'CASH') {
            setPaymentMode('CASH');
          } else if (savedMode === 'RAZORPAY' && data.available && data.paymentType === 'RAZORPAY') {
            setPaymentMode('RAZORPAY');
          } else if (savedMode === 'UPI' && data.available && data.paymentType === 'UPI') {
            setPaymentMode('UPI');
          } else if (!data.available) {
            setPaymentMode('CASH');
          } else if (data.paymentType === 'RAZORPAY') {
            setPaymentMode('RAZORPAY');
          } else if (data.paymentType === 'UPI') {
            setPaymentMode('UPI');
          }
        }

        if (profileRes.ok) {
          const data = await profileRes.json();
          if (data?.name) setVendorName(data.name);
          if (typeof data?.packingFee === 'number' && data.packingFee >= 0) setPackingFeeInr(data.packingFee);
        }
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          console.error('Failed to load checkout data', err);
        }
      }
    };

    loadCheckoutData();
    return () => controller.abort();
  }, [vendorId, API_URL]);

  // Auto-add the offered dish once when opening Checkout from a Table Check-in Offer
  useEffect(() => {
    if (
      checkinContext?.source !== 'off' ||
      !checkinContext.offerItemId ||
      menu.length === 0
    ) {
      return;
    }
    const key = `${checkinContext.parentOrderId}:${checkinContext.offerItemId}`;
    if (autoAddedOfferRef.current === key) return;
    autoAddedOfferRef.current = key;

    const alreadyInCart = cart.some((c) => c.id === checkinContext.offerItemId);
    if (!alreadyInCart) {
      const dish = menu.find(
        (m) => m.id === checkinContext.offerItemId && m.available !== false
      );
      if (dish) {
        addToCart(dish);
        toast.success(`Added ${dish.name} at ₹${checkinContext.offerPrice}`);
      }
    }
  }, [checkinContext, menu, cart, addToCart]);

  // Computations (Display only — backend recomputes authoritatively)
  const itemTotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.price * item.qty, 0),
    [cart]
  );
  const totalItemsCount = useMemo(
    () => cart.reduce((sum, item) => sum + item.qty, 0),
    [cart]
  );
  const packingFee = packIt ? packingFeeInr : 0;

  const checkinOfferDiscount = useMemo(() => {
    if (
      checkinContext?.source !== 'off' ||
      !checkinContext.offerItemId ||
      typeof checkinContext.offerPrice !== 'number'
    ) {
      return 0;
    }
    const offeredLine = cart.find((c) => c.id === checkinContext.offerItemId);
    if (!offeredLine || checkinContext.offerPrice >= offeredLine.price) return 0;
    return Math.round(offeredLine.price - checkinContext.offerPrice);
  }, [checkinContext, cart]);

  const totalDiscount = discountAmount + checkinOfferDiscount;
  const finalTotal = Math.max(0, itemTotal - totalDiscount + packingFee);

  // finalX (UX-66): the menu banner advertises the stall's offers, so checkout applies the best one the cart
  // qualifies for by itself (the server's /promos/verify decides the amount), and re-checks it when the cart
  // changes instead of dropping it. FinalX's manual box stays for codes the customer types; if the customer
  // removes an offer, we don't put it back.
  const [promoOptOut, setPromoOptOut] = useState(false);
  const [promoAuto, setPromoAuto] = useState(false);
  const promoSeq = useRef(0);
  const verifyCode = useCallback(async (code: string): Promise<{ ok: boolean; amount: number; error?: string }> => {
    const res = await fetch(`${API_URL}/api/vendors/${vendorId}/promos/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, cartItems: cart.map((c) => ({ menuItemId: c.id, name: c.name, qty: c.qty })) }),
    });
    const data = await res.json().catch(() => ({}));
    return res.ok && data.success ? { ok: true, amount: Number(data.discountAmount) || 0 } : { ok: false, amount: 0, error: data.error };
  }, [API_URL, vendorId, cart]);
  useEffect(() => {
    if (!cart.length || !availablePromos.length) return;
    const seq = ++promoSeq.current;
    const estimate = (p: Promo) => (p.type === 'FLAT' ? p.value : Math.round((itemTotal * p.value) / 100));
    (async () => {
      try {
        // a code the customer chose: keep it if it still works for the new cart
        if (appliedPromoCode && !promoAuto) {
          const r = await verifyCode(appliedPromoCode);
          if (seq !== promoSeq.current) return;
          if (r.ok) { setDiscountAmount(r.amount); return; }
          setDiscountAmount(0); setAppliedPromoCode(null);
          toast(`${appliedPromoCode} no longer applies${r.error ? ` — ${r.error}` : ''}`, { icon: 'ℹ️' });
          return;
        }
        if (promoOptOut) return;
        const candidates = availablePromos
          .filter((p) => itemTotal >= (Number(p.minOrderValue) || 0))
          .sort((a, b) => estimate(b) - estimate(a));
        for (const p of candidates) {
          const r = await verifyCode(p.code);
          if (seq !== promoSeq.current) return;
          if (r.ok && r.amount > 0) { setAppliedPromoCode(p.code); setDiscountAmount(r.amount); setPromoAuto(true); return; }
        }
        if (seq !== promoSeq.current) return;
        if (promoAuto) { setAppliedPromoCode(null); setDiscountAmount(0); setPromoAuto(false); }
      } catch { /* offline: the server still checks the code when the order is placed */ }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemTotal, availablePromos, promoOptOut]);

  // finalX (Ylist #5): ONE smart add-on instead of "first 3 dishes"
  const [addonPairs, setAddonPairs] = useState<AddonPair[]>([]);
  const [addonLearned, setAddonLearned] = useState<LearnedPair[]>([]);
  const [addonDismissed, setAddonDismissed] = useState<Set<string>>(new Set());
  const [addonAccepted, setAddonAccepted] = useState<Record<string, 'pair' | 'learned'>>({});
  useEffect(() => {
    if (!vendorId || !flagOn('addon')) return;
    fetch(`${API_URL}/api/vendors/${vendorId}/addon-pairs`).then((r) => r.json()).then((j) => setAddonPairs(j.pairs || [])).catch(() => {});
    fetch(`${API_URL}/api/vendors/${vendorId}/addon-suggestions`).then((r) => r.json()).then((j) => setAddonLearned(j.suggestions || [])).catch(() => {});
  }, [vendorId, API_URL]);
  const [addonDone, setAddonDone] = useState(false); // one prompt per order
  const addonPick = useMemo(() => addonDone ? null : pickAddon(
    cart.map((c) => ({ id: c.id, qty: c.qty })),
    menu.map((m) => ({ id: m.id, name: m.name, price: m.price, category: m.category, veg: m.veg, available: m.available })),
    addonPairs, addonLearned,
    { hourIst: istParts().h, vegOnly: (() => { try { return localStorage.getItem('ou_veg_only') === '1'; } catch { return false; } })(), dismissed: addonDismissed },
  ), [cart, menu, addonPairs, addonLearned, addonDismissed, addonDone]);

  const prepEstimate = useMemo(() => {
    const maxPrep = cart.length
      ? Math.max(
          ...cart.map((c) => {
            const menuItem = menu.find((m) => m.id === c.id);
            return parseInt(menuItem?.prep || '5', 10) || 5;
          })
        )
      : 5;
    const lo = Math.max(3, Math.round(maxPrep * 0.8));
    const hi = Math.max(lo + 2, Math.round(maxPrep * 1.25));
    return `${lo}–${hi}`;
  }, [cart, menu]);

  const buildOrderItemsPayload = () =>
    cart.map((c) => ({
      menuItemId: c.id,
      name: c.name,
      qty: c.qty,
      ...(addonAccepted[c.id] ? { addonSource: addonAccepted[c.id] } : {}),
    }));

  const handleListenOrder = () => {
    if (!('speechSynthesis' in window)) {
      toast('Speech is not supported on this browser', { icon: '🔇' });
      return;
    }
    const orderSummary = cart.map((c) => `${c.qty} ${c.name}`).join(', ');
    const text = `${orderSummary}. Total ${finalTotal} rupees.`;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-IN';
    window.speechSynthesis.speak(utterance);
  };

  const handleApplyPromo = async (codeToUse?: string) => {
    const code = (codeToUse || promoCode).trim().toUpperCase();
    if (!code) return;

    try {
      const res = await fetch(`${API_URL}/api/vendors/${vendorId}/promos/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, cartItems: buildOrderItemsPayload() }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setDiscountAmount(data.discountAmount);
        setAppliedPromoCode(code);
        setPromoAuto(false);
        toast.success(`Promo applied! Saved ₹${data.discountAmount}`);
      } else {
        toast.error(data.error || 'Invalid promo code');
      }
    } catch {
      toast.error("Couldn't check this code right now. Please try again.");
    }
  };

  const handleRemovePromo = () => {
    setDiscountAmount(0);
    setAppliedPromoCode(null);
    setPromoCode('');
    setPromoAuto(false);
    setPromoOptOut(true);
  };

  const loadRazorpayScript = () => {
    return new Promise((resolve) => {
      if (window.Razorpay) return resolve(true);
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });
  };

  const checkLiveStock = async (): Promise<boolean> => {
    try {
      const res = await fetch(`${API_URL}/api/vendors/${vendorId}/menu`, {
        cache: 'no-store',
      });
      if (!res.ok) return true;
      const data = await res.json();
      const liveItems: MenuItem[] = data.items || [];

      for (const cartItem of cart) {
        const dish =
          liveItems.find((m) => m.id === cartItem.id) ||
          liveItems.find((m) => m.name.toLowerCase() === cartItem.name.toLowerCase());
        if (dish && dish.available === false) {
          toast.error(`"${cartItem.name}" just ran out of stock. Please remove it.`, {
            duration: 6000,
          });
          return false;
        }
      }
      // finalX (OU-35): if the stall changed a price, update the cart and let the customer see the new total first.
      const changed = cart
        .map((c) => {
          const dish = liveItems.find((m) => m.id === c.id) || liveItems.find((m) => m.name.toLowerCase() === c.name.toLowerCase());
          return dish && Number(dish.price) !== Number(c.price) ? { item: c, newPrice: Number(dish.price) } : null;
        })
        .filter(Boolean) as { item: (typeof cart)[number]; newPrice: number }[];
      if (changed.length > 0) {
        replaceCart(cart.map((c) => {
          const ch = changed.find((x) => x.item.id === c.id);
          return { dish: ch ? { ...c, price: ch.newPrice } : c, qty: c.qty };
        }));
        toast.error(
          `Price updated: ${changed.map((x) => `${x.item.name} ₹${x.item.price} → ₹${x.newPrice}`).join(', ')}. Check your new total and tap Place order again.`,
          { duration: 8000, id: 'price-changed' }
        );
        return false;
      }
      return true;
    } catch {
      return true;
    }
  };

  const saveFinalOrderToDatabase = async (
    finalMode: string,
    razorpayProof?: RazorpayProof
  ): Promise<boolean> => {
    try {
      const cleanPhone = normalizeIndianPhone(phone);
      const validMobile = normalizeIndianMobile(phone);
      const customerFields = buildCustomerFields(customerName, cookNote);

      const orderPayload = {
        vendorId,
        tableId: packIt
          ? `${tableId && tableId !== 'Counter' && tableId !== 'Table-Unknown' ? `${tableId} · ` : ''}Parcel`
          : tableId || 'Counter',
        ...customerFields,
        customerPhone: requirePhone ? (validMobile || cleanPhone) : (validMobile || '0000000000'),
        paymentMode: finalMode,
        packIt,
        promoCode: appliedPromoCode || undefined,
        items: buildOrderItemsPayload(),
        deviceId: getDeviceId(),
        customerId: getCustomerState(vendorId)?.customerId,
        ...(razorpayProof || {}),
        ...(checkinContext
          ? {
              checkinParentOrderId: checkinContext.parentOrderId,
              checkinSource: checkinContext.source,
            }
          : {}),
      };

      const res = await fetch(`${API_URL}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(orderPayload),
      });

      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || 'Order failed. Check payment or ingredient availability.', {
          duration: 7000,
        });
        submittingRef.current = false;
        setIsSubmitting(false);
        return false;
      }

      if (customerName.trim()) {
        localStorage.setItem('ou_customer_name', customerName.trim());
      }
      if (validMobile) {
        localStorage.setItem('ou_customer_phone', validMobile);
      }

      const verifiedTotal = typeof data.total === 'number' ? data.total : finalTotal;
      const completedOrder = {
        id: data.id,
        vendorId,
        date: new Date().toISOString(),
        summary: cart.map((c) => `${c.qty}x ${c.name}`).join(' • '),
        total: verifiedTotal,
        rawItems: cart,
      };
      const existingHistory = JSON.parse(localStorage.getItem('pabee_order_history') || '[]');
      localStorage.setItem(
        'pabee_order_history',
        JSON.stringify([completedOrder, ...existingHistory].slice(0, 5))
      );

      upsertActiveOrder({ id: data.id, vendorId, token: String(data.tokenNumber), status: 'pending', vendorName });

      clearCart();
      sessionStorage.removeItem('ou_checkin_reorder');
      sessionStorage.removeItem('ou_checkout_name_draft');
      setCheckinContext(null);

      toast.success(
        razorpayProof
          ? `Payment verified! Order #${data.tokenNumber} sent to kitchen`
          : finalMode === 'UPI'
          ? `Order #${data.tokenNumber} placed — complete UPI payment & show staff`
          : `Order #${data.tokenNumber} placed! Pay at counter`
      );

      submittingRef.current = false;
      setIsSubmitting(false);

      if (onOrderPlaced) {
        onOrderPlaced(data.id, vendorName);
      } else {
        onBack();
      }
      return true;
    } catch (err: any) {
      toast.error(friendlyError(err, 'Could not place the order. Please try again.'));
      submittingRef.current = false;
      setIsSubmitting(false);
      return false;
    }
  };

  const handlePlaceOrder = async () => {
    unlockAudio(); // Must run synchronously inside the button tap
    if (submittingRef.current) return;

    if (cart.length === 0) {
      toast.error('Your cart is empty');
      return;
    }

    const cleanPhone = normalizeIndianPhone(phone);

    // finalX (Ylist #9): no name box — the token identifies the order (name is asked later, optionally)

    const validMobile = normalizeIndianMobile(phone);
  if (requirePhone && !validMobile) {
  const msg = 'Enter a real 10-digit mobile number (starts with 6, 7, 8 or 9)';
  setFieldErrors({ phone: msg });
  toast.error(msg);
  phoneInputRef.current?.focus();
  phoneInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  return;
}

    setFieldErrors({});
    submittingRef.current = true;
    setIsSubmitting(true);

    const hasStock = await checkLiveStock();
    if (!hasStock) {
      submittingRef.current = false;
      setIsSubmitting(false);
      return;
    }

    if (paymentMode === 'RAZORPAY') {
      try {
        const isLoaded = await loadRazorpayScript();
        if (!isLoaded) throw new Error('Razorpay failed to load');

        const customerFields = buildCustomerFields(customerName, cookNote);

        const initRes = await fetch(`${API_URL}/api/checkout/razorpay/init`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            vendorId,
            tableId: packIt
              ? `${tableId && tableId !== 'Counter' && tableId !== 'Table-Unknown' ? `${tableId} · ` : ''}Parcel`
              : tableId || 'Counter',
            ...customerFields,
            customerPhone: requirePhone ? (validMobile || cleanPhone) : (validMobile || '0000000000'),
            items: buildOrderItemsPayload(),
            promoCode: appliedPromoCode || undefined,
            packIt,
            ...(checkinContext
              ? {
                  checkinParentOrderId: checkinContext.parentOrderId,
                  checkinSource: checkinContext.source,
                }
              : {}),
          }),
        });

        const initData = await initRes.json();
        if (!initRes.ok || initData.error) {
          throw new Error(initData.error || 'Failed to start payment');
        }

        // Persist draft immediately so a killed mobile tab recovers the paid token on reopen
        // finalX (OU-01): the draft is added NEXT TO earlier orders, and removing it touches only the draft.
        upsertActiveOrder({ id: initData.orderId, vendorId, token: null, status: 'awaiting_payment', vendorName });

        const clearDraftTracking = () => removeActiveOrder(initData.orderId);

        const finalizeToTracker = (
          orderId: string,
          tokenNumber: string,
          verifiedTotal: number,
          confirmedNow: boolean
        ) => {
          if (customerName.trim()) {
            localStorage.setItem('ou_customer_name', customerName.trim());
          }
          if (validMobile) {
            localStorage.setItem('ou_customer_phone', validMobile);
          }

          const completedOrder = {
            id: orderId,
            vendorId,
            date: new Date().toISOString(),
            summary: cart.map((c) => `${c.qty}x ${c.name}`).join(' • '),
            total: verifiedTotal,
            rawItems: cart,
          };
          const existingHistory = JSON.parse(localStorage.getItem('pabee_order_history') || '[]');
          localStorage.setItem(
            'pabee_order_history',
            JSON.stringify([completedOrder, ...existingHistory].slice(0, 5))
          );

          upsertActiveOrder({
            id: orderId,
            vendorId,
            token: tokenNumber && tokenNumber !== '0' ? tokenNumber : null,
            status: confirmedNow ? 'pending' : 'awaiting_payment',
            vendorName,
          });

          clearCart();
          sessionStorage.removeItem('ou_checkin_reorder');
          setCheckinContext(null);
          submittingRef.current = false;
          setIsSubmitting(false);

          toast.success(
            confirmedNow
              ? `Payment verified! Order #${tokenNumber} sent to kitchen`
              : 'Payment submitted — confirming with Razorpay…'
          );

          if (onOrderPlaced) {
            onOrderPlaced(orderId, vendorName);
          } else {
            onBack();
          }
        };

        const options = {
          key: initData.keyId || vendorPayment?.razorpayKeyId,
          amount: initData.amount,
          currency: initData.currency || 'INR',
          name: vendorName || 'OrderUstaad',
          description: `Order for ${customerName.trim()}`,
          order_id: initData.razorpayOrderId,
          handler: async function (response: {
            razorpay_order_id: string;
            razorpay_payment_id: string;
            razorpay_signature: string;
          }) {
            try {
              const verifyRes = await fetch(`${API_URL}/api/orders/${initData.orderId}/verify-razorpay`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  razorpayOrderId: response.razorpay_order_id,
                  razorpayPaymentId: response.razorpay_payment_id,
                  razorpaySignature: response.razorpay_signature,
                }),
              });
              const verifyData = await verifyRes.json();
              if (verifyRes.ok && verifyData.paymentStatus === 'PAID') {
                finalizeToTracker(
                  initData.orderId,
                  String(verifyData.tokenNumber || ''),
                  typeof verifyData.total === 'number' ? verifyData.total : initData.verifiedTotal,
                  true
                );
                return;
              }
            } catch {
              // Fall through to tracker: webhook + server reconcile will confirm automatically
            }
            finalizeToTracker(initData.orderId, '', initData.verifiedTotal, false);
          },
          modal: {
            ondismiss: () => {
              clearDraftTracking();
              submittingRef.current = false;
              setIsSubmitting(false);
            },
          },
          prefill: {
            name: customerName.trim(),
            ...(requirePhone && cleanPhone.length === 10
              ? { contact: `+91${cleanPhone}` }
              : {}),
          },
          theme: { color: '#E5B35C' },
          config: { display: { preferences: { show_default_blocks: true } } },
        };

        const rzp = new window.Razorpay(options);
        rzp.on('payment.failed', () => {
          clearDraftTracking();
          toast.error('Payment cancelled or rejected');
          submittingRef.current = false;
          setIsSubmitting(false);
        });
        rzp.open();
      } catch (err: any) {
        toast.error(friendlyError(err, 'Could not start the payment. Please try again.'));
        submittingRef.current = false;
        setIsSubmitting(false);
      }
    } else {
      await saveFinalOrderToDatabase(paymentMode);
    }
  };

  return (
    <div className="min-h-screen bg-[#FFFBF5] dark:bg-[#121110] text-[#1C1A17] dark:text-[#F5F0E8] pb-40 font-sans">
      <div className="max-w-xl mx-auto">
        {/* Top Navigation Bar */}
        <div className="sticky top-0 z-20 bg-[#FFFBF5] dark:bg-[#121110] border-b border-[#E7DED0] dark:border-[#3A352E] px-4 py-2 flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="w-11 h-11 rounded-xl flex items-center justify-center font-bold text-xl text-[#8A5A00] dark:text-[#E5B35C] active:scale-90 transition-transform"
            aria-label="Back to menu"
          >
            ←
          </button>

          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold">Your order</h1>
            <span className="text-xs px-2.5 py-0.5 rounded-full font-bold bg-[#E7DED0] dark:bg-[#26231F] text-[#5C554B] dark:text-[#C7BFB2]">
              {tableId && tableId !== 'Table-Unknown' ? tableId : 'Counter'}
            </span>
          </div>

          <button
            type="button"
            onClick={handleListenOrder}
            className="ml-auto min-h-[36px] px-3.5 rounded-full border border-[#E7DED0] dark:border-[#3A352E] bg-white dark:bg-[#1C1A18] text-sm font-semibold flex items-center gap-1.5 active:scale-95 transition-transform"
          >
            <span>🔊</span>
            <span>Listen</span>
          </button>
        </div>

        {appliedPromoCode && discountAmount > 0 && (
          <div data-testid="offer-applied" className="mx-4 mt-3 rounded-xl border border-[#B7E1C4] dark:border-[#5CC97B]/40 bg-[#EAF7EE] dark:bg-[#13261A] px-4 py-2.5 flex items-center justify-between gap-2 text-sm">
            <span className="font-semibold text-[#146C31] dark:text-[#5CC97B]">✓ {appliedPromoCode} applied — you save ₹{discountAmount}</span>
            <button type="button" onClick={() => { setShowOrderDetails(true); setShowCodeInput(true); handleRemovePromo(); }} className="shrink-0 min-h-[36px] px-2 text-xs font-semibold text-[#8A5A00] dark:text-[#E5B35C] underline">Change</button>
          </div>
        )}

        {/* Compact Collapsible Summary Bar */}
        <div className="mx-4 mt-3 rounded-xl bg-white dark:bg-[#1C1A18] border border-[#E7DED0] dark:border-[#3A352E] shadow-sm overflow-hidden">
          <button
            type="button"
            onClick={() => setShowOrderDetails((v) => !v)}
            className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left"
          >
            <div className="min-w-0">
              <div className="text-sm font-bold tabular-nums flex items-center gap-2 flex-wrap">
                <span>
                  {totalItemsCount === 1 ? '1 item' : `${totalItemsCount} items`} · ₹{finalTotal}
                </span>
                {totalDiscount > 0 && (
                  <span className="text-xs font-semibold text-[#146C31] dark:text-[#5CC97B]">
                    (−₹{totalDiscount})
                  </span>
                )}
              </div>
              <div className="text-xs text-[#7A7266] dark:text-[#9A9184] truncate">
                {cart.length > 0
                  ? `${cart.map((c) => `${c.qty}× ${c.name}`).join(', ')} · ~${prepEstimate} min`
                  : 'Your cart is empty'}
              </div>
            </div>

            <span className="shrink-0 text-xs font-bold text-[#8A5A00] dark:text-[#E5B35C]">
              {showOrderDetails ? 'Hide ▲' : 'Edit / Promo ▼'}
            </span>
          </button>

          {showOrderDetails && (
            <div className="border-t border-[#E7DED0] dark:border-[#3A352E]">
              <div className="divide-y divide-[#E7DED0] dark:divide-[#3A352E]">
                {cart.length === 0 ? (
                  <div className="p-6 text-center text-sm text-[#7A7266] dark:text-[#9A9184]">
                    Your cart is empty.
                  </div>
                ) : (
                  cart.map((item) => (
                    <div
                      key={item.id}
                      className="grid grid-cols-[16px_1fr_auto] gap-3 p-3.5 items-start"
                    >
                      <span
                        role="img"
                        aria-label={item.veg ? 'Veg' : 'Non-veg'}
                        className={`w-4 h-4 mt-1 border-[1.5px] rounded-[2px] inline-grid place-items-center shrink-0 ${
                          item.veg ? 'border-[#0F8A3C]' : 'border-[#7A3E12]'
                        }`}
                      >
                        <span
                          className={`w-[7px] h-[7px] ${
                            item.veg
                              ? 'rounded-full bg-[#0F8A3C]'
                              : 'bg-[#7A3E12] [clip-path:polygon(50%_0,100%_100%,0_100%)]'
                          }`}
                        />
                      </span>

                      <div className="min-w-0">
                        <div className="text-sm font-semibold leading-tight truncate">
                          {item.name}
                        </div>
                        <div className="text-xs font-bold tabular-nums mt-0.5 text-[#7A7266] dark:text-[#9A9184]">
                          ₹{item.price * item.qty}
                        </div>
                      </div>

                      <div className="w-24 h-8 rounded-lg bg-[#E5B35C] text-[#1A1206] flex items-center justify-between font-bold shadow-sm tabular-nums shrink-0">
                        <button
                          type="button"
                          onClick={() => updateQty(item.id, -1)}
                          className="w-8 h-8 text-lg text-center active:scale-90"
                          aria-label="Decrease quantity"
                        >
                          −
                        </button>
                        <span className="text-xs">{item.qty}</span>
                        <button
                          type="button"
                          onClick={() => updateQty(item.id, 1)}
                          className="w-8 h-8 text-lg text-center active:scale-90"
                          aria-label="Increase quantity"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="p-3.5 border-t border-[#E7DED0] dark:border-[#3A352E] space-y-1.5 text-sm">
                <div className="flex justify-between tabular-nums">
                  <span>Item total</span>
                  <span>₹{itemTotal}</span>
                </div>

                {checkinOfferDiscount > 0 && (
                  <div className="flex justify-between font-semibold text-[#146C31] dark:text-[#5CC97B] tabular-nums">
                    <span>✓ Special table offer</span>
                    <span>−₹{checkinOfferDiscount}</span>
                  </div>
                )}

                {appliedPromoCode && (
                  <div className="flex justify-between font-semibold text-[#146C31] dark:text-[#5CC97B] tabular-nums">
                    <span className="flex items-center gap-1.5">
                      ✓ Offer: {appliedPromoCode}
                      <button
                        type="button"
                        onClick={handleRemovePromo}
                        className="text-xs text-red-500 underline ml-1 font-normal"
                      >
                        Remove
                      </button>
                    </span>
                    <span>−₹{discountAmount}</span>
                  </div>
                )}

                {packIt && (
                  <div className="flex justify-between tabular-nums">
                    <span>Packing</span>
                    <span>+₹{packingFeeInr}</span>
                  </div>
                )}

                <div className="flex justify-between items-center text-base font-bold tabular-nums pt-2 border-t border-[#E7DED0] dark:border-[#3A352E]">
                  <span>To pay (taxes incl.)</span>
                  <span className="text-[#8A5A00] dark:text-[#E5B35C]">₹{finalTotal}</span>
                </div>

                <div className="pt-1.5">
                  {!showCodeInput && !appliedPromoCode ? (
                    <button
                      type="button"
                      onClick={() => setShowCodeInput(true)}
                      className="text-xs font-semibold text-[#8A5A00] dark:text-[#E5B35C] hover:underline"
                    >
                      Have a promo code?
                    </button>
                  ) : !appliedPromoCode ? (
                    <div className="space-y-2 mt-1.5">
                      {availablePromos.length > 0 && (
                        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                          {availablePromos.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => {
                                setPromoCode(p.code);
                                handleApplyPromo(p.code);
                              }}
                              className="shrink-0 px-3 py-1 rounded-full border border-[#E7DED0] dark:border-[#3A352E] text-xs font-semibold bg-[#F6F0E6] dark:bg-[#26231F]"
                            >
                              ⚡ {p.code} ({p.type === 'FLAT' ? `₹${p.value}` : `${p.value}%`} off)
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="flex gap-2">
                        <input
                          type="text"
                          placeholder="Enter code"
                          value={promoCode}
                          onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                          className="flex-1 h-10 rounded-lg border border-[#E7DED0] dark:border-[#3A352E] bg-[#F6F0E6] dark:bg-[#26231F] px-3 text-sm uppercase outline-none focus:border-[#E5B35C]"
                        />
                        <button
                          type="button"
                          onClick={() => handleApplyPromo()}
                          disabled={!promoCode.trim()}
                          className="px-4 h-10 rounded-lg bg-[#1C1A17] dark:bg-[#F5F0E8] text-[#FFFBF5] dark:text-[#121110] font-semibold text-sm disabled:opacity-40"
                        >
                          Apply
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>

            </div>
          )}
        </div>

        {/* finalX (Ylist #5): one add-on, always visible (not hidden under Edit) */}
              {addonPick && (
                <div className="mx-4 mt-3" data-testid="addon-card">
                  <div className="flex items-center gap-3 rounded-xl border border-[#E5B35C]/60 bg-[#FFF7E8] dark:bg-[#26231F] p-3">
                    <div style={{ backgroundColor: getTint(addonPick.item.id) }} className="w-11 h-11 rounded-lg overflow-hidden shrink-0 [&_svg]:w-6 [&_svg]:h-6">
                      <FoodArt name={addonPick.item.name} category={addonPick.item.category} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold leading-tight" data-testid="addon-text">{addonPick.message}</div>
                      <div className="text-xs text-[#5C554B] dark:text-[#C7BFB2]">{addonPick.item.name} · ₹{addonPick.item.price}</div>
                    </div>
                    <div className="flex flex-col gap-1 shrink-0">
                      <button type="button" data-testid="addon-accept"
                        onClick={() => { addToCart(addonPick.item as unknown as Parameters<typeof addToCart>[0]); setAddonAccepted((m) => ({ ...m, [addonPick.item.id]: addonPick.source })); setAddonDone(true); }}
                        className="h-9 px-3 rounded-lg bg-[#1C1A17] dark:bg-[#F5F0E8] text-[#FFFBF5] dark:text-[#121110] font-semibold text-xs">+ Add</button>
                      <button type="button" data-testid="addon-dismiss" onClick={() => { setAddonDismissed((d) => new Set(d).add(addonPick.item.id)); setAddonDone(true); }} className="min-h-[36px] px-2 text-xs text-[#5C554B] dark:text-[#9A9184]">No thanks</button>
                    </div>
                  </div>
                </div>
              )}
        {/* Diner Details Box */}
        <form
          autoComplete="on"
          onSubmit={(e) => e.preventDefault()}
          className="mx-4 mt-3 p-4 rounded-xl bg-white dark:bg-[#1C1A18] border border-[#E7DED0] dark:border-[#3A352E] shadow-sm space-y-3.5"
        >
          {requirePhone && (
            <div>
              <label className="block text-sm font-semibold mb-1">
                Mobile number (for order status) *
              </label>
              <input
                ref={phoneInputRef}
                type="tel"
                name="tel"
                autoComplete="tel"
                inputMode="numeric"
                enterKeyHint="done"
                aria-invalid={Boolean(fieldErrors.phone)}
                required
                placeholder="10-digit mobile number"
                value={phone}
                onChange={(e) => {
                  setPhone(normalizeIndianPhone(e.target.value));
                  if (fieldErrors.phone) setFieldErrors((prev) => ({ ...prev, phone: undefined }));
                }}
                className={`w-full h-12 rounded-lg border bg-[#F6F0E6] dark:bg-[#26231F] px-3.5 text-base outline-none focus:border-[#E5B35C] ${
                  fieldErrors.phone
                    ? 'border-red-500'
                    : 'border-[#E7DED0] dark:border-[#3A352E]'
                }`}
              />
              {fieldErrors.phone && (
                <p role="alert" className="text-xs font-semibold text-red-500 mt-1">
                  {fieldErrors.phone}
                </p>
              )}
            </div>
          )}

          <div>
            <label className="block text-sm font-semibold mb-1">Note for the cook</label>
            <input
              type="text"
              placeholder="e.g. less spicy, no onion, less oil"
              value={cookNote}
              onChange={(e) => setCookNote(e.target.value)}
              className="w-full h-12 rounded-lg border border-[#E7DED0] dark:border-[#3A352E] bg-[#F6F0E6] dark:bg-[#26231F] px-3.5 text-base outline-none focus:border-[#E5B35C]"
            />
            <div className="flex gap-2 flex-wrap mt-2">
              {['Less spicy', 'No onion', 'Less oil', 'Jain'].map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() =>
                    setCookNote((prev) =>
                      prev.includes(tag) ? prev : prev ? `${prev}, ${tag}` : tag
                    )
                  }
                  className="min-h-[36px] px-3 py-1 rounded-full text-xs font-semibold border border-[#E7DED0] dark:border-[#3A352E] bg-[#F6F0E6] dark:bg-[#26231F] active:scale-95 transition-transform"
                >
                  + {tag}
                </button>
              ))}
            </div>
            <p className="text-xs text-[#7A7266] dark:text-[#9A9184] mt-1.5">
              We'll pass this directly to the cook.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setPackIt(!packIt)}
            className="flex items-center gap-3 w-full text-left text-[15px] font-semibold pt-2 border-t border-[#E7DED0] dark:border-[#3A352E]"
          >
            <span
              className={`w-[22px] h-[22px] rounded-md border-2 border-[#7A7266] flex items-center justify-center font-bold text-xs shrink-0 ${
                packIt
                  ? 'bg-[#1C1A17] dark:bg-[#F5F0E8] border-transparent text-[#FFFBF5] dark:text-[#121110]'
                  : 'text-transparent'
              }`}
            >
              ✓
            </span>
            <span>Pack it to take away (+₹{packingFeeInr} packing)</span>
          </button>
        </form>

        {/* Payment Method Radios */}
        <div className="mx-4 mt-3 p-4 rounded-xl bg-white dark:bg-[#1C1A18] border border-[#E7DED0] dark:border-[#3A352E] shadow-sm space-y-2.5">
          <div className="text-[15px] font-semibold text-[#5C554B] dark:text-[#C7BFB2] mb-1">
            Pay by
          </div>

          {vendorPayment?.available && vendorPayment?.paymentType === 'RAZORPAY' && (
            <button
              type="button"
              onClick={() => selectPaymentMode('RAZORPAY')}
              className={`w-full min-h-[64px] rounded-xl p-3.5 flex items-center gap-3.5 text-left border transition-all ${
                paymentMode === 'RAZORPAY'
                  ? 'border-2 border-[#1C1A17] dark:border-[#F5F0E8] bg-[#F6F0E6] dark:bg-[#26231F]'
                  : 'border border-[#E7DED0] dark:border-[#3A352E]'
              }`}
            >
              <span
                className={`w-[22px] h-[22px] rounded-full border-2 border-[#7A7266] shrink-0 transition-all ${
                  paymentMode === 'RAZORPAY'
                    ? 'border-[7px] border-[#1C1A17] dark:border-[#F5F0E8]'
                    : ''
                }`}
              />
              <div>
                <b className="text-base block">UPI</b>
                <span className="text-xs text-[#7A7266] dark:text-[#9A9184] block">
                  GPay, PhonePe, Paytm or any UPI app
                </span>
              </div>
            </button>
          )}

          {vendorPayment?.available && vendorPayment?.paymentType === 'UPI' && (
            <button
              type="button"
              onClick={() => selectPaymentMode('UPI')}
              className={`w-full min-h-[64px] rounded-xl p-3.5 flex items-center gap-3.5 text-left border transition-all ${
                paymentMode === 'UPI'
                  ? 'border-2 border-[#1C1A17] dark:border-[#F5F0E8] bg-[#F6F0E6] dark:bg-[#26231F]'
                  : 'border border-[#E7DED0] dark:border-[#3A352E]'
              }`}
            >
              <span
                className={`w-[22px] h-[22px] rounded-full border-2 border-[#7A7266] shrink-0 transition-all ${
                  paymentMode === 'UPI'
                    ? 'border-[7px] border-[#1C1A17] dark:border-[#F5F0E8]'
                    : ''
                }`}
              />
              <div>
                <b className="text-base block">UPI</b>
                <span className="text-xs text-[#7A7266] dark:text-[#9A9184] block">
                  Scan QR or pay {vendorPayment.upiId}
                </span>
              </div>
            </button>
          )}

          <button
            type="button"
            onClick={() => selectPaymentMode('CASH')}
            className={`w-full min-h-[64px] rounded-xl p-3.5 flex items-center gap-3.5 text-left border transition-all ${
              paymentMode === 'CASH'
                ? 'border-2 border-[#1C1A17] dark:border-[#F5F0E8] bg-[#F6F0E6] dark:bg-[#26231F]'
                : 'border border-[#E7DED0] dark:border-[#3A352E]'
            }`}
          >
            <span
              className={`w-[22px] h-[22px] rounded-full border-2 border-[#7A7266] shrink-0 transition-all ${
                paymentMode === 'CASH'
                  ? 'border-[7px] border-[#1C1A17] dark:border-[#F5F0E8]'
                  : ''
              }`}
            />
            <div>
              <b className="text-base block">Cash at counter</b>
              <span className="text-xs text-[#7A7266] dark:text-[#9A9184] block">
                Pay when you collect
              </span>
            </div>
          </button>
        </div>

        {/* Sticky Bottom Action Bar */}
        <div className="fixed left-0 right-0 bottom-0 bg-[#FFFBF5] dark:bg-[#121110] border-t border-[#E7DED0] dark:border-[#3A352E] px-4 pt-2.5 pb-5 z-30 max-w-xl mx-auto">
          {totalDiscount > 0 && (
            <div className="h-9 rounded-lg bg-[#E7F4EA] dark:bg-[#15291B] text-[#146C31] dark:text-[#5CC97B] font-semibold text-xs flex items-center justify-center gap-1.5 mb-2">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
              <span>You save ₹{totalDiscount} on this order</span>
            </div>
          )}

          <button
            type="button"
            onClick={handlePlaceOrder}
            disabled={isSubmitting || cart.length === 0}
            className="w-full h-[52px] rounded-xl bg-[#E5B35C] text-[#1A1206] font-semibold text-[17px] text-center active:scale-[0.97] transition-transform disabled:opacity-40 disabled:pointer-events-none tabular-nums shadow-sm"
          >
            {isSubmitting
              ? 'Checking with kitchen…'
              : paymentMode === 'RAZORPAY'
              ? `Pay ₹${finalTotal} by UPI`
              : paymentMode === 'UPI'
              ? `Place order · pay ₹${finalTotal} via UPI`
              : `Place order · pay ₹${finalTotal} at counter`}
          </button>
        </div>
      </div>
    </div>
  );
}