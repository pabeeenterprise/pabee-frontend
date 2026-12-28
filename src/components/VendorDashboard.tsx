import { ClipboardList, ReceiptText, UtensilsCrossed, Wallet, LayoutGrid, ChartColumn, Ticket, Palette, CreditCard, QrCode, Store, ShieldCheck, BellRing, Printer, MessageSquare, Tv, Moon, Sun, Volume2, VolumeX, ChevronRight } from 'lucide-react';
import {
  getDashboardTheme,
  saveDashboardTheme,
  type DashboardTheme,
} from '../utils/dashboardTheme';
import { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { useAuth, UserButton } from "@clerk/react";
import toast from 'react-hot-toast';
import LiveOrders, { type Order } from './LiveOrders';
import Overview from './Overview';
import MenuEditor from './MenuEditor';
import CounterPOS from './CounterPOS';
import SoundSettings from './SoundSettings';
import PrinterSettings from './PrinterSettings';
import TableCheckinSettings from './TableCheckinSettings';
import PinLock from './PinLock';
import SetupChecklist from './SetupChecklist';
import TokenBoard from './TokenBoard';
import { StaffChip, StepUpHost, OwnerAlertsBell, OfflineSync } from './YlistShell';
import { isStaffLockOn, isPinUnlocked, markPinUnlocked } from '../utils/staffLock';

import {
  getPrinterSettings,
  pullPrinterSettings,
  type PrinterSettings as PrinterSettingsConfig,
} from '../utils/thermalPrint';

import {
  unlockAudio,
  getSoundSettings,
  saveSoundSettings,
  playNewOrderNotification,
  playMissedOrderReminder,
  playStockShortageAlert,
  SOUND_OPTIONS,
  type SoundSettingsConfig,
} from '../utils/soundAlerts';

const Analytics = lazy(() => import('./Analytics'));
const OffersPromos = lazy(() => import('./OffersPromos'));
const MyQRCode = lazy(() => import('./MyQRCode'));
const Settings = lazy(() => import('./Settings'));
const BrandingStudio = lazy(() => import('./BrandingStudio'));
const PaymentSettings = lazy(() => import('./PaymentSettings'));
const SecuritySettings = lazy(() => import('./SecuritySettings'));

interface OutOfStockItem {
  id: string;
  name: string;
  unit: string;
  currentStock: number;
  affectedDishes: string[];
}

export default function VendorDashboard({ vendorId: defaultVendorId }: { vendorId: string }) {
  const { userId, isLoaded, getToken } = useAuth();
  const API_URL = import.meta.env.VITE_API_URL || 'https://pabee-backend-asia.onrender.com';

  const [activeTab, setActiveTab] = useState<'orders' | 'counter' | 'menu' | 'money' | 'more'>('orders');
  const [moreSubTab, setMoreSubTab] = useState<string | null>(null);
  const [realVendorId, setRealVendorId] = useState<string | null>(null);
  // finalX (OU-30): never fall back to another store; show the error and let the owner retry.
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [sessionAttempt, setSessionAttempt] = useState(0);
  const [slowLoad, setSlowLoad] = useState(false);
  // finalX (OU-06): tell staff when the screen is not live.
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);
  const [failedPolls, setFailedPolls] = useState(0);
  // finalX (OU-04): owner PIN for money and settings.
  const [pinTarget, setPinTarget] = useState<{ tab: 'orders' | 'counter' | 'menu' | 'money' | 'more'; sub?: string | null } | null>(null);
  const [showTokenBoard, setShowTokenBoard] = useState(false);
  const [vendorName, setVendorName] = useState('Your Stall');
  const [soundSettings, setSoundSettings] = useState<SoundSettingsConfig>(() => getSoundSettings());
  const soundEnabled = soundSettings.enabled;
  const [printerSettings, setPrinterSettings] = useState<PrinterSettingsConfig>(() =>
    getPrinterSettings()
  );
  
  useEffect(() => {
    if (activeTab === 'more' && moreSubTab === null) {
      setPrinterSettings(getPrinterSettings());
    }
  }, [activeTab, moreSubTab]);

  const [dashboardTheme, setDashboardTheme] = useState<DashboardTheme>(() =>
    getDashboardTheme()
  );
  
  const toggleDashboardTheme = () => {
    setDashboardTheme((prev) => {
      const next: DashboardTheme = prev === 'dark' ? 'light' : 'dark';
      saveDashboardTheme(next);
      return next;
    });
  };

  // Global Kitchen Queue State (Stays alive across ALL tabs)
  const [liveOrders, setLiveOrders] = useState<Order[]>([]);
  const [liveOrdersLoading, setLiveOrdersLoading] = useState(true);
  const [outOfStockItems, setOutOfStockItems] = useState<OutOfStockItem[]>([]);
  const [ordersWhileOutOfStock, setOrdersWhileOutOfStock] = useState(0);

  // Refs to prevent stale closures and double-ringing
  const seenOrderIdsRef = useRef<Set<string>>(new Set());
  const hasLoadedInitialRef = useRef<boolean>(false);
  const activeTabRef = useRef<string>(activeTab);
  const liveOrdersRef = useRef<Order[]>([]);

  // Track which core tabs have been opened at least once
  const [visitedTabs, setVisitedTabs] = useState<Set<string>>(() => new Set(['orders']));

  const PROTECTED_SUBTABS = new Set(['analytics', 'offers', 'branding', 'payment-settings', 'settings', 'printer', 'security']);
  const needsPin = (tab: string, sub?: string | null) =>
    !!realVendorId && isStaffLockOn(realVendorId) && !isPinUnlocked(realVendorId) &&
    (tab === 'money' || (tab === 'more' && !!sub && PROTECTED_SUBTABS.has(sub)));

  const openMoreSub = (sub: string) => {
    if (needsPin('more', sub)) { setPinTarget({ tab: 'more', sub }); return; }
    setMoreSubTab(sub);
  };

  const switchTab = (tab: 'orders' | 'counter' | 'menu' | 'money' | 'more') => {
    if (needsPin(tab)) { setPinTarget({ tab }); return; }
    setActiveTab(tab);
    setMoreSubTab(null);
    setVisitedTabs((prev) => (prev.has(tab) ? prev : new Set(prev).add(tab)));
  };
  const switchTabRef = useRef(switchTab);
  switchTabRef.current = switchTab;
  const openMoreSubRef = useRef(openMoreSub);
  openMoreSubRef.current = openMoreSub;

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  // finalX (UX-26): "Live" stays the connection light (FinalX logic). Separately, the setup checklist
  // reports how many must-do steps are left, so a new stall isn't told it is open to customers.
  const [setupLeft, setSetupLeft] = useState(0);
  // finalX (UX-16): render who's-billing + alerts once — in the sidebar on laptops, in the header on phones
  // (two copies would poll twice and duplicate test ids).
  const [isDesktop, setIsDesktop] = useState(() => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(min-width: 768px)').matches);
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 768px)');
    const on = () => setIsDesktop(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  useEffect(() => {
    const on = (e: Event) => setSetupLeft(Number((e as CustomEvent<number>).detail) || 0);
    window.addEventListener('ou:setup-status', on);
    return () => window.removeEventListener('ou:setup-status', on);
  }, []);
  // finalX (UX-25, UX-28): other screens can send the owner to a tab ("Add dishes", "Set owner PIN").
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ tab: 'orders' | 'counter' | 'menu' | 'money' | 'more'; sub?: string; openImport?: boolean }>).detail;
      if (!d) return;
      if (d.tab === 'more' && d.sub) { setActiveTab('more'); openMoreSubRef.current?.(d.sub); }
      else switchTabRef.current?.(d.tab);
      if (d.openImport) window.setTimeout(() => window.dispatchEvent(new CustomEvent('ou:open-import')), 300);
    };
    window.addEventListener('ou:go', on);
    return () => window.removeEventListener('ou:go', on);
  }, []);

  useEffect(() => {
    liveOrdersRef.current = liveOrders;
  }, [liveOrders]);

  // Repeat reminder every 90s while any active-recipe ingredient stays out of stock
  useEffect(() => {
    if (outOfStockItems.length === 0) return;

    const intervalId = window.setInterval(() => {
      const missingList = outOfStockItems.map((i) => i.name);
      playStockShortageAlert(missingList);
      toast.error(`Still OUT OF STOCK: ${missingList.join(', ')}. Restock now!`, {
        id: 'recurring-stock-reminder',
        duration: 10000,
        icon: '🚨',
      });
    }, 90000);

    return () => window.clearInterval(intervalId);
  }, [outOfStockItems]);

  // Missed pending-order reminder loop (uses persisted user interval)
  useEffect(() => {
    if (!soundSettings.enabled || soundSettings.missedReminderSec <= 0) return;

    const intervalMs = soundSettings.missedReminderSec * 1000;
    const intervalId = window.setInterval(() => {
      const now = Date.now();
      const overduePending = liveOrdersRef.current.filter(
        (o) =>
          o.kitchenStatus === 'pending' &&
          now - new Date(o.createdAt).getTime() >= intervalMs
      );
      if (overduePending.length > 0) {
        playMissedOrderReminder(overduePending.map((o) => o.token));
      }
    }, intervalMs);

    return () => window.clearInterval(intervalId);
  }, [soundSettings.enabled, soundSettings.missedReminderSec]);

  // 1. Link Clerk Auth to Prisma Database via authenticated bootstrap
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;

    const syncVendorSession = async () => {
      try {
        const token = await getToken();
        const res = await fetch(`${API_URL}/api/vendor/me`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        if (res.status === 404) throw new Error('NO_STALL');
        if (!res.ok) throw new Error(`HTTP_${res.status}`);
        const data = await res.json();
        if (!data?.id) throw new Error('NO_STALL');
        if (!cancelled) {
          setSessionError(null);
          setRealVendorId(data.id);
          if (data.name) setVendorName(data.name);
        }
      } catch (err) {
        console.error('Vendor session error:', err);
        if (cancelled) return;
        const code = err instanceof Error ? err.message : '';
        setSessionError(
          code === 'NO_STALL'
            ? 'We could not find a stall linked to this login. Sign in with the account you registered, or contact OrderUstaad support.'
            : "We couldn't load your stall. Check your internet and try again."
        );
      }
    };

    setSlowLoad(false);
    const slowTimer = window.setTimeout(() => !cancelled && setSlowLoad(true), 12000);
    syncVendorSession();
    return () => {
      cancelled = true;
      window.clearTimeout(slowTimer);
    };
    // defaultVendorId is intentionally NOT used as a fallback (OU-30).
  }, [userId, API_URL, getToken, sessionAttempt]);
  void defaultVendorId;

  // finalX (OU-48): every device of the stall prints with the same bill/GST settings.
  useEffect(() => {
    if (!realVendorId) return;
    (async () => {
      const remote = await pullPrinterSettings(API_URL, realVendorId, await getToken());
      if (remote) setPrinterSettings(remote);
    })();
  }, [realVendorId, API_URL, getToken]);

  // 2. Unlock Browser Web Audio API on first user click/tap
  useEffect(() => {
    const handleFirstInteraction = () => {
      unlockAudio();
      window.removeEventListener('click', handleFirstInteraction);
      window.removeEventListener('keydown', handleFirstInteraction);
    };

    window.addEventListener('click', handleFirstInteraction);
    window.addEventListener('keydown', handleFirstInteraction);
    return () => {
      window.removeEventListener('click', handleFirstInteraction);
      window.removeEventListener('keydown', handleFirstInteraction);
    };
  }, []);

  // 3. Global Active Kitchen Queue Poller (Fixes 0->1 silent bug & cross-tab silence)
  const fetchActiveQueue = useCallback(async () => {
    if (!realVendorId) return;
    try {
      const token = await getToken();
      const res = await fetch(`${API_URL}/api/vendors/${realVendorId}/kitchen-queue`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });

      if (!res.ok) throw new Error(`HTTP_${res.status}`);

      const data = await res.json();
      setLastSyncAt(Date.now());
      setFailedPolls(0);
      const incomingOrders: Order[] = data.orders || [];
      const incomingOutOfStock: OutOfStockItem[] = data.outOfStockItems || [];
      setOutOfStockItems(incomingOutOfStock);

      if (incomingOutOfStock.length === 0) {
        setOrdersWhileOutOfStock(0);
      }

      if (!hasLoadedInitialRef.current) {
        // Initial sync: register existing IDs without ringing
        incomingOrders.forEach((o) => seenOrderIdsRef.current.add(o.id));
        hasLoadedInitialRef.current = true;

        if (incomingOutOfStock.length > 0) {
          const missingNames = incomingOutOfStock.map((i) => i.name).join(', ');
          toast.error(`OUT OF STOCK: ${missingNames}. Please restock.`, {
            id: 'initial-stock-warning',
            duration: 10000,
            icon: '🚨',
          });
        }
      } else {
        const brandNewOrders = incomingOrders.filter(
          (o) => !seenOrderIdsRef.current.has(o.id)
        );

        if (brandNewOrders.length > 0) {
          brandNewOrders.forEach((o) => seenOrderIdsRef.current.add(o.id));

          // Only flag orders that actually contain a dish using a depleted ingredient
          const ordersWithShortage = brandNewOrders
            .map((order) => {
              const orderedDishNames = new Set(
                (order.items || []).map((i) => i.name.trim().toLowerCase())
              );
              const missingForOrder = incomingOutOfStock.filter((stockItem) =>
                (stockItem.affectedDishes || []).some((dishName) =>
                  orderedDishNames.has(dishName.trim().toLowerCase())
                )
              );
              return { order, missingForOrder };
            })
            .filter((entry) => entry.missingForOrder.length > 0);

          const latestAudio = getSoundSettings();
          const newest = brandNewOrders[brandNewOrders.length - 1];

          if (ordersWithShortage.length > 0 && latestAudio.stockAlertMode !== 'off') {
            const first = ordersWithShortage[0];
            playStockShortageAlert(
              first.missingForOrder.map((i) => i.name),
              first.order.token
            );
          } else {
            playNewOrderNotification(newest);
          }

          if (ordersWithShortage.length > 0) {
            setOrdersWhileOutOfStock((prev) => prev + ordersWithShortage.length);
            ordersWithShortage.forEach(({ order, missingForOrder }) => {
              const missingNames = missingForOrder
                .map((i) => `${i.name} (${i.currentStock} ${i.unit})`)
                .join(', ');
              toast.error(
                `Order #${order.token} needs ${missingNames} — restock now!`,
                {
                  id: `stock-alert-${order.id}`,
                  duration: 12000,
                  icon: '🚨',
                }
              );
            });
          } else if (activeTabRef.current !== 'orders') {
            toast.success(
              `🔔 New Order #${newest.token} (${newest.customerName})`,
              { duration: 5000 }
            );
          }
        }
      }

      setLiveOrders(incomingOrders);
    } catch (err) {
      console.error('Global kitchen queue poll failed:', err);
      setFailedPolls((n) => n + 1);
    } finally {
      setLiveOrdersLoading(false);
    }
  }, [realVendorId, getToken, API_URL]);

  useEffect(() => {
    if (!realVendorId) return;
    hasLoadedInitialRef.current = false;
    seenOrderIdsRef.current.clear();

    fetchActiveQueue();
    const interval = setInterval(fetchActiveQueue, 5000);
    return () => clearInterval(interval);
  }, [realVendorId, fetchActiveQueue]);

  const activeSoundLabel =
    SOUND_OPTIONS.find((s) => s.id === soundSettings.tone)?.label || 'Classic Service Bell';

  if (sessionError || !isLoaded || !realVendorId || !userId) {
    const showRetry = !!sessionError || slowLoad;
    return (
      <div
        data-vendor-theme={dashboardTheme}
        className="min-h-screen bg-[#121110] flex items-center justify-center p-6"
      >
        <div className="max-w-sm w-full text-center space-y-4" role={sessionError ? 'alert' : 'status'}>
          <div className="text-[#E5B35C] font-semibold text-lg">
            {sessionError ? 'Could not open your stall' : slowLoad ? 'Still connecting…' : 'Loading your stall…'}
          </div>
          {(sessionError || slowLoad) && (
            <p className="text-sm text-[#C7BFB2]">
              {sessionError || 'This is taking longer than usual. Your internet may be slow.'}
            </p>
          )}
          {showRetry && (
            <button
              type="button"
              onClick={() => { setSessionError(null); setSessionAttempt((n) => n + 1); }}
              className="w-full h-12 rounded-xl bg-[#E5B35C] text-[#1A1206] font-semibold"
            >
              Try again
            </button>
          )}
        </div>
      </div>
    );
  }

  const isStale = failedPolls >= 2;
  // finalX (UX-22): 🔔 is now owner alerts; sound on/off uses a speaker icon with a clear label.
  const soundButton = (
    <button
      type="button"
      onClick={() => {
        unlockAudio();
        setSoundSettings(saveSoundSettings({ enabled: !soundSettings.enabled }, false));
      }}
      className={`w-9 h-9 rounded-lg border text-sm flex items-center justify-center shrink-0 ${
        soundEnabled ? 'border-[#3A352E] text-[#F5F0E8]' : 'border-red-500/40 text-red-400 bg-red-500/10'
      }`}
      aria-label={soundEnabled ? 'Order sounds on — tap to mute' : 'Order sounds muted — tap to turn on'}
      title={soundEnabled ? 'Order sounds on' : 'Order sounds muted'}
      data-testid="sound-toggle"
    >
      {soundEnabled ? <Volume2 className="w-4 h-4" aria-hidden="true" /> : <VolumeX className="w-4 h-4" aria-hidden="true" />}
    </button>
  );
  const staleLabel = lastSyncAt
    ? new Date(lastSyncAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
    : null;

  if (showTokenBoard) {
    return <TokenBoard vendorId={realVendorId} vendorName={vendorName} onClose={() => setShowTokenBoard(false)} />;
  }

  return (
    <div
      data-vendor-theme={dashboardTheme}
      className="min-h-screen bg-[#121110] text-[#F5F0E8] font-sans flex flex-col md:flex-row overflow-hidden"
    >
      {/* 1. DESKTOP / TABLET SLIM ICON RAIL (5 Core Tabs Only) */}
      <nav aria-label="Sections" className="hidden md:flex flex-col w-[88px] lg:w-52 border-r border-[#3A352E] bg-[#121110] p-3 gap-2 shrink-0">
        <div className="flex items-center gap-3 px-2 py-3 mb-2 border-b border-[#3A352E]/60">
          <div className="w-10 h-10 rounded-xl bg-[#E5B35C] text-[#1A1206] font-extrabold text-xl grid place-items-center shrink-0">
            {vendorName[0]?.toUpperCase()}
          </div>
          <div className="hidden lg:block truncate">
            <div className="font-bold text-sm truncate">{vendorName}</div>
            <div className={`text-[11px] font-semibold flex items-center gap-1 ${isStale || setupLeft > 0 ? 'text-[#F2B33D]' : 'text-[#5CC97B]'}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${isStale || setupLeft > 0 ? 'bg-[#F2B33D]' : 'bg-[#5CC97B]'}`} /> {isStale ? 'Reconnecting…' : setupLeft > 0 ? 'Not open yet' : 'Live'}
            </div>
          </div>
        </div>

        {/* finalX (UX-16): who is billing + owner alerts on laptops too */}
        <div className="flex flex-col items-center lg:items-start gap-2 px-0 lg:px-1 pb-2 mb-1 border-b border-[#3A352E]/60 w-full min-w-0" data-testid="desk-identity">
          {realVendorId && isDesktop && <StaffChip vendorId={realVendorId} />}
          <div className="flex items-center gap-2">
            {realVendorId && isDesktop && <OwnerAlertsBell vendorId={realVendorId} />}
            {isDesktop && soundButton}
          </div>
        </div>

        {/* finalX responsive: tablets (768-1023) show icon + short label, laptops icon + full label */}
        {([
          ['orders', ClipboardList, 'Orders', 'Orders'],
          ['counter', ReceiptText, 'Counter', 'Counter POS'],
          ['menu', UtensilsCrossed, 'Menu', 'Menu & Stock'],
          ['money', Wallet, 'Cash', 'Galla / Cash'],
          ['more', LayoutGrid, 'More', 'More'],
        ] as const).map(([id, Icon, short, full]) => (
          <button
            key={id}
            onClick={() => switchTab(id)}
            aria-label={full}
            aria-current={activeTab === id ? 'page' : undefined}
            className={`min-h-[56px] lg:min-h-0 lg:h-11 rounded-xl flex flex-col lg:flex-row items-center justify-center lg:justify-between lg:px-3 gap-0.5 lg:gap-3 font-semibold transition-colors relative ${
              activeTab === id ? 'bg-[#26231F] text-[#F5F0E8]' : 'text-[#9A9184] hover:text-[#F5F0E8]'
            }`}
          >
            <span className="flex flex-col lg:flex-row items-center gap-0.5 lg:gap-3">
              <Icon className="w-5 h-5 shrink-0" strokeWidth={2} aria-hidden="true" />
              <span className="text-[11px] lg:hidden leading-tight">{short}</span>
              <span className="hidden lg:inline text-sm">{full}</span>
            </span>
            {id === 'orders' && liveOrders.length > 0 && (
              <span className="absolute top-1 right-1 lg:static px-1.5 py-0.5 rounded-full bg-[#E5B35C] text-[#1A1206] text-[10px] font-black tabular-nums">
                {liveOrders.length}
              </span>
            )}
          </button>
        ))}

        <div className="mt-auto pt-3 border-t border-[#3A352E]/60 flex items-center justify-center lg:justify-start lg:px-2 gap-2">
          <UserButton />
          <span className="hidden lg:inline text-xs text-[#9A9184]">Account</span>
        </div>
      </nav>

      {pinTarget && (
        <PinLock
          vendorId={realVendorId}
          what={pinTarget.tab === 'money' ? 'Cash' : (pinTarget.sub ? ({ analytics: 'Sales Analytics', offers: 'Offers & Promos', branding: 'Branding Studio', 'payment-settings': 'Payments', settings: 'Stall Details', printer: 'Printer', security: 'Security & PINs' } as Record<string, string>)[pinTarget.sub] : undefined)}
          onCancel={() => setPinTarget(null)}
          onUnlocked={() => {
            markPinUnlocked(realVendorId);
            const t = pinTarget;
            setPinTarget(null);
            setActiveTab(t.tab);
            setMoreSubTab(t.tab === 'more' ? t.sub ?? null : null);
            setVisitedTabs((prev) => (prev.has(t.tab) ? prev : new Set(prev).add(t.tab)));
          }}
        />
      )}

      {/* 2. MAIN ACTIVE VIEWPORT */}
      {/* finalX (OU-12, OU-45): the column is exactly one screen tall (100dvh) and never grows with its
          content, so the inner <main> scrolls and fixed bars sit above the phone nav. Before, the column
          grew taller than the screen and the nav covered the bottom of every tab. */}
      <div className="flex-1 min-h-0 flex flex-col h-[100dvh] max-h-[100dvh] overflow-hidden relative">

        {/* Mobile Header (Direct 1-Tap Persisted Mute Toggle) */}
        <header className="md:hidden flex items-center justify-between px-4 py-2.5 border-b border-[#3A352E] bg-[#121110] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#E5B35C] text-[#1A1206] font-extrabold text-base grid place-items-center shrink-0">
              {vendorName[0]?.toUpperCase()}
            </div>
            <div className="truncate">
              <span className="font-bold text-sm block truncate">{vendorName}</span>
              <span className={`text-[10px] font-semibold flex items-center gap-1 ${isStale || setupLeft > 0 ? 'text-[#F2B33D]' : 'text-[#5CC97B]'}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${isStale || setupLeft > 0 ? 'bg-[#F2B33D]' : 'bg-[#5CC97B]'}`} /> {isStale ? 'Reconnecting…' : setupLeft > 0 ? 'Not open yet' : 'Live'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {realVendorId && !isDesktop && <StaffChip vendorId={realVendorId} />}
            {realVendorId && !isDesktop && <OwnerAlertsBell vendorId={realVendorId} />}
            {!isDesktop && soundButton}
            <UserButton />
          </div>
        </header>

        {realVendorId && <OfflineSync vendorId={realVendorId} getToken={getToken} />}
        <StepUpHost />

        {isStale && (
          <div role="alert" className="shrink-0 z-30 bg-[#2E2410] border-b border-amber-500/30 text-[#F2B33D] px-4 py-2 text-sm font-semibold flex items-center justify-between gap-2">
            <span>⚠️ Not live — can’t reach the server.{staleLabel ? ` Last updated ${staleLabel}.` : ''} New orders may not show.</span>
            <button type="button" onClick={fetchActiveQueue} className="px-3 py-1 rounded-lg bg-[#F2B33D] text-[#1A1206] text-xs font-bold">Retry</button>
          </div>
        )}

        {outOfStockItems.length > 0 && (
          <div className="shrink-0 z-30 bg-red-600 text-white px-4 py-2.5 shadow-md flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-semibold">
              🚨 OUT OF STOCK:{' '}
              {outOfStockItems.map((i) => `${i.name} (${i.currentStock} ${i.unit})`).join(', ')}
              {ordersWhileOutOfStock > 0 && (
                <span className="ml-2 px-2 py-0.5 rounded-full bg-red-800 text-xs font-bold">
                  {ordersWhileOutOfStock} new order{ordersWhileOutOfStock === 1 ? '' : 's'} since empty
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => switchTab('menu')}
              className="px-3 py-1 rounded-lg bg-white text-red-700 font-bold text-xs active:scale-95 transition-transform"
            >
              Restock now →
            </button>
          </div>
        )}

        {/* Content Canvas */}
        <main className="flex-1 min-h-0 overflow-y-auto w-full flex flex-col pb-16 md:pb-0">
          <div className={activeTab === 'orders' ? 'flex-1 min-h-0 flex flex-col' : 'hidden'}>
            <SetupChecklist
              vendorId={realVendorId}
              onGo={(target) => {
                if (target === 'menu') switchTab('menu');
                else { setActiveTab('more'); setMoreSubTab(target); }
              }}
            />
            <LiveOrders
              vendorId={realVendorId}
              orders={liveOrders}
              loading={liveOrdersLoading}
              onRefresh={fetchActiveQueue}
              onOpenCheckinSettings={() => {
                setActiveTab('more');
                setMoreSubTab('table-checkin');
              }}
            />
          </div>

          {(activeTab === 'counter' || visitedTabs.has('counter')) && (
            <div className={activeTab === 'counter' ? 'flex-1 min-h-0 flex flex-col' : 'hidden'}>
              <CounterPOS vendorId={realVendorId} />
            </div>
          )}

          {(activeTab === 'menu' || visitedTabs.has('menu')) && (
            <div className={activeTab === 'menu' ? 'p-4 max-w-5xl mx-auto w-full min-w-0' : 'hidden'}>
              <MenuEditor vendorId={realVendorId} />
            </div>
          )}

          {activeTab === 'money' && (
            <div className="p-4 max-w-5xl mx-auto w-full min-w-0">
              <Overview vendorId={realVendorId} />
            </div>
          )}

         {/* TAB 5: MORE OPTIONS */}
         {activeTab === 'more' && (
            <div
              className={`${moreSubTab === 'printer' || moreSubTab === 'branding' ? 'max-w-5xl' : 'max-w-xl'} w-full min-w-0 mx-auto p-4 space-y-4 font-sans text-[#F5F0E8]`}
            >
              {moreSubTab ? (
                <div>
                  <div className="flex items-center gap-2 pb-3 mb-4 border-b border-[#3A352E]">
                    <button
                      onClick={() => setMoreSubTab(null)}
                      className="w-10 h-10 rounded-xl flex items-center justify-center font-bold text-xl text-[#E5B35C] active:scale-90 transition-transform"
                      aria-label="Back to More Menu"
                    >
                      ←
                    </button>
                    <h1 className="text-xl font-bold">
                      {({
                        analytics: 'Sales Analytics', offers: 'Offers & Promos', branding: 'Branding Studio',
                        'payment-settings': 'Payments', 'qr-code': 'Table QR', settings: 'Stall Details',
                        'table-checkin': 'Table Check-in', sounds: 'Order Sound Alerts', printer: 'Thermal Printer & KOT',
                        security: 'Security & PINs',
                      } as Record<string, string>)[moreSubTab] || moreSubTab}
                    </h1>
                  </div>

                  <Suspense fallback={<div className="p-8 text-center text-xs text-[#9A9184]">Loading module…</div>}>
                    {moreSubTab === 'analytics' && <Analytics vendorId={realVendorId} />}
                    {moreSubTab === 'offers' && <OffersPromos vendorId={realVendorId} />}
                    {moreSubTab === 'branding' && <BrandingStudio vendorId={realVendorId} />}
                    {moreSubTab === 'payment-settings' && <PaymentSettings vendorId={realVendorId} />}
                    {moreSubTab === 'qr-code' && <MyQRCode vendorId={realVendorId} />}
                    {moreSubTab === 'settings' && <Settings vendorId={realVendorId} />}
                    {moreSubTab === 'table-checkin' && (<TableCheckinSettings vendorId={realVendorId}/>)}
                    {moreSubTab === 'security' && <SecuritySettings vendorId={realVendorId} />}
                  </Suspense>

                  {moreSubTab === 'sounds' && (
                    <SoundSettings onSettingsChange={setSoundSettings} />
                  )}

                  {moreSubTab === 'printer' && (
                    <PrinterSettings defaultStoreName={vendorName} vendorId={realVendorId} />
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="px-1">
                    <h2 className="text-xl font-bold">More Options</h2>
                    <p className="text-xs text-[#9A9184] mt-0.5">
                      Stall settings, promotions, branding & alerts
                    </p>
                  </div>

                  <div className="bg-[#1C1A18] border border-[#3A352E] rounded-2xl divide-y divide-[#3A352E] overflow-hidden shadow-sm">
                    {[
                      {
                        id: 'analytics',
                        icon: ChartColumn,
                        title: 'Sales Analytics',
                        desc: 'Revenue trends, top dishes & customer visits',
                      },
                      {
                        id: 'offers',
                        icon: Ticket,
                        title: 'Offers & Promos',
                        desc: 'Public deal marquee and discount codes',
                      },
                      {
                        id: 'branding',
                        icon: Palette,
                        title: 'Branding Studio',
                        desc: 'Logo, banner, colors & theme modes',
                      },
                      {
                        id: 'payment-settings',
                        icon: CreditCard,
                        title: 'Payments',
                        desc: 'Your UPI ID, or Razorpay for cards',
                      },
                      {
                        id: 'qr-code',
                        icon: QrCode,
                        title: 'Table QR',
                        desc: 'Download and print the QR for tables / counter',
                      },
                      {
                        id: 'settings',
                        icon: Store,
                        title: 'Stall Details',
                        desc: 'Stall name, address and customer links',
                      },
                      {
                        id: 'security',
                        icon: ShieldCheck,
                        title: 'Security & PINs',
                        desc: 'Owner PIN, staff and their PINs',
                      },
                      {
                        id: 'sounds',
                        icon: BellRing,
                        title: 'Order Sound Alerts',
                        desc: soundEnabled
                          ? `${activeSoundLabel} · ${soundSettings.volume}%`
                          : 'Muted',
                      },
                      {
                        id: 'printer',
                        icon: Printer,
                        title: 'Thermal Printer & KOT',
                        desc: `${printerSettings.paperWidth} · ${
                          printerSettings.driver === 'rawbt' ? 'RawBT Bluetooth' : 'Browser / USB'
                        }`,
                      },
                      {
                        id: 'table-checkin',
                        icon: MessageSquare,
                        title: 'Table Check-in',
                        desc: 'Served-table reminders, offers & phone preview',
                      },
                      {
                        id: 'token-board',
                        icon: Tv,
                        title: 'Token Display (TV)',
                        desc: 'Full-screen “Preparing / Ready” tokens for a TV or tablet',
                      }
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => (opt.id === 'token-board' ? setShowTokenBoard(true) : openMoreSub(opt.id))}
                        className="w-full min-h-[68px] px-4 py-3 flex items-center justify-between text-left hover:bg-[#26231F] active:bg-[#26231F] transition-colors"
                      >
                        <div className="flex items-center gap-3.5 min-w-0 pr-2">
                          <span className="w-10 h-10 rounded-xl bg-[#26231F] text-[#E5B35C] grid place-items-center shrink-0"><opt.icon className="w-5 h-5" aria-hidden="true" /></span>
                          <div className="truncate">
                            <div className="text-[15px] font-semibold text-white leading-snug truncate">
                              {opt.title}
                            </div>
                            <div className="text-xs text-[#9A9184] truncate mt-0.5">
                              {opt.desc}
                            </div>
                          </div>
                        </div>
                        <ChevronRight className="w-5 h-5 text-[#9A9184] shrink-0" aria-hidden="true" />
                      </button>
                    ))}
                  </div>

                  {/* Standalone Dashboard Theme Card */}
                  <div className="bg-[#1C1A18] border border-[#3A352E] rounded-2xl px-4 py-3.5 flex items-center justify-between shadow-sm">
                    <div className="flex items-center gap-3.5 min-w-0 pr-2">
                      <span className="w-10 h-10 rounded-xl bg-[#26231F] text-[#E5B35C] grid place-items-center shrink-0">
                        {dashboardTheme === 'light' ? <Sun className="w-5 h-5" aria-hidden="true" /> : <Moon className="w-5 h-5" aria-hidden="true" />}
                      </span>
                      <div className="truncate">
                        <div className="text-[15px] font-semibold text-white leading-snug">
                          Dashboard Theme
                        </div>
                        <div className="text-xs text-[#9A9184] mt-0.5">
                          {dashboardTheme === 'light'
                            ? 'Light mode (best in sunlight)'
                            : 'Dark mode (low glare)'}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={dashboardTheme === 'light'}
                      aria-label="Toggle dashboard light mode"
                      onClick={toggleDashboardTheme}
                      className="inline-flex rounded-xl border border-[#3A352E] bg-[#26231F] p-1 text-xs font-bold shrink-0"
                    >
                      <span
                        className={`px-2.5 py-1.5 rounded-lg transition-colors ${
                          dashboardTheme === 'dark'
                            ? 'bg-[#E5B35C] text-[#1A1206]'
                            : 'text-[#9A9184]'
                        }`}
                      >
                        Dark
                      </span>
                      <span
                        className={`px-2.5 py-1.5 rounded-lg transition-colors ${
                          dashboardTheme === 'light'
                            ? 'bg-[#E5B35C] text-[#1A1206]'
                            : 'text-[#9A9184]'
                        }`}
                      >
                        Light
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </main>

        {/* Mobile Bottom Navigation Bar */}
        <nav
          aria-label="Mobile navigation"
          className="ou-bottom-nav md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-[#1C1A18] border-t border-[#3A352E] grid grid-cols-5 px-1"
        >
          {[
            { id: 'orders' as const, icon: ClipboardList, label: 'Orders', badge: liveOrders.length },
            { id: 'counter' as const, icon: ReceiptText, label: 'Counter', badge: 0 },
            { id: 'menu' as const, icon: UtensilsCrossed, label: 'Menu', badge: 0 },
            { id: 'money' as const, icon: Wallet, label: 'Cash', badge: 0 },
            { id: 'more' as const, icon: LayoutGrid, label: 'More', badge: 0 },
          ].map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => switchTab(tab.id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
                  isActive ? 'text-[#E5B35C]' : 'text-[#9A9184]'
                }`}
              >
                <tab.icon className="w-5 h-5" strokeWidth={isActive ? 2.4 : 2} aria-hidden="true" />
                <span>{tab.label}</span>
                {tab.badge > 0 && (
                  <span className="absolute top-1.5 right-3 min-w-[18px] h-[18px] px-1 rounded-full bg-[#E5B35C] text-[#1A1206] text-[10px] font-black grid place-items-center tabular-nums">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}