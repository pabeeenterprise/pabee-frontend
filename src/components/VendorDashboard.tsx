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

import {
  getPrinterSettings,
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

  const switchTab = (tab: 'orders' | 'counter' | 'menu' | 'money' | 'more') => {
    setActiveTab(tab);
    setMoreSubTab(null);
    setVisitedTabs((prev) => (prev.has(tab) ? prev : new Set(prev).add(tab)));
  };

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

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
        if (!res.ok) throw new Error('Vendor session failed');
        const data = await res.json();
        if (!cancelled) {
          setRealVendorId(data.id);
          if (data.name) setVendorName(data.name);
        }
      } catch (err) {
        console.error('Database sync error:', err);
        if (!cancelled) setRealVendorId(defaultVendorId);
      }
    };

    syncVendorSession();
    return () => {
      cancelled = true;
    };
  }, [userId, defaultVendorId, API_URL, getToken]);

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

      if (!res.ok) return;

      const data = await res.json();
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

  if (!isLoaded || !realVendorId || !userId) {
    return (
      <div
        data-vendor-theme={dashboardTheme}
        className="min-h-screen bg-[#121110] flex items-center justify-center text-[#E5B35C] font-semibold text-lg"
      >
        Loading terminal…
      </div>
    );
  }

  return (
    <div
      data-vendor-theme={dashboardTheme}
      className="min-h-screen bg-[#121110] text-[#F5F0E8] font-sans flex flex-col md:flex-row overflow-hidden"
    >
      {/* 1. DESKTOP / TABLET SLIM ICON RAIL (5 Core Tabs Only) */}
      <nav aria-label="Sections" className="hidden md:flex flex-col w-20 lg:w-48 border-r border-[#3A352E] bg-[#121110] p-3 gap-2 shrink-0">
        <div className="flex items-center gap-3 px-2 py-3 mb-2 border-b border-[#3A352E]/60">
          <div className="w-10 h-10 rounded-xl bg-[#E5B35C] text-[#1A1206] font-extrabold text-xl grid place-items-center shrink-0">
            {vendorName[0]?.toUpperCase()}
          </div>
          <div className="hidden lg:block truncate">
            <div className="font-bold text-sm truncate">{vendorName}</div>
            <div className="text-[11px] text-[#5CC97B] font-semibold flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-[#5CC97B]" /> Live
            </div>
          </div>
        </div>

        <button
          onClick={() => switchTab('orders')}
          className={`h-12 lg:h-11 rounded-xl flex items-center justify-center lg:justify-between lg:px-3 gap-3 text-sm font-semibold transition-colors relative ${
            activeTab === 'orders' ? 'bg-[#26231F] text-[#F5F0E8]' : 'text-[#9A9184] hover:text-[#F5F0E8]'
          }`}
        >
          <span className="flex items-center gap-3">
            <span className="text-lg">📋</span>
            <span className="hidden lg:inline">Orders</span>
          </span>
          {liveOrders.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-[#E5B35C] text-[#1A1206] text-[10px] font-black tabular-nums">
              {liveOrders.length}
            </span>
          )}
        </button>

        <button
          onClick={() => switchTab('counter')}
          className={`h-12 lg:h-11 rounded-xl flex items-center justify-center lg:justify-start lg:px-3 gap-3 text-sm font-semibold transition-colors ${
            activeTab === 'counter' ? 'bg-[#26231F] text-[#F5F0E8]' : 'text-[#9A9184] hover:text-[#F5F0E8]'
          }`}
        >
          <span className="text-lg">⚡</span>
          <span className="hidden lg:inline">Counter POS</span>
        </button>

        <button
          onClick={() => switchTab('menu')}
          className={`h-12 lg:h-11 rounded-xl flex items-center justify-center lg:justify-start lg:px-3 gap-3 text-sm font-semibold transition-colors ${
            activeTab === 'menu' ? 'bg-[#26231F] text-[#F5F0E8]' : 'text-[#9A9184] hover:text-[#F5F0E8]'
          }`}
        >
          <span className="text-lg">🍳</span>
          <span className="hidden lg:inline">Menu & Stock</span>
        </button>

        <button
          onClick={() => switchTab('money')}
          className={`h-12 lg:h-11 rounded-xl flex items-center justify-center lg:justify-start lg:px-3 gap-3 text-sm font-semibold transition-colors ${
            activeTab === 'money' ? 'bg-[#26231F] text-[#F5F0E8]' : 'text-[#9A9184] hover:text-[#F5F0E8]'
          }`}
        >
          <span className="text-lg">💰</span>
          <span className="hidden lg:inline">Galla / Cash</span>
        </button>

        <button
          onClick={() => switchTab('more')}
          className={`h-12 lg:h-11 rounded-xl flex items-center justify-center lg:justify-start lg:px-3 gap-3 text-sm font-semibold transition-colors ${
            activeTab === 'more' ? 'bg-[#26231F] text-[#F5F0E8]' : 'text-[#9A9184] hover:text-[#F5F0E8]'
          }`}
        >
          <span className="text-lg">⚙️</span>
          <span className="hidden lg:inline">More</span>
        </button>

        <div className="mt-auto pt-3 border-t border-[#3A352E]/60 flex items-center justify-center lg:justify-start lg:px-2 gap-2">
          <UserButton />
          <span className="hidden lg:inline text-xs text-[#9A9184]">Account</span>
        </div>
      </nav>

      {/* 2. MAIN ACTIVE VIEWPORT */}
      <div className="flex-1 flex flex-col h-screen overflow-hidden relative">

        {/* Mobile Header (Direct 1-Tap Persisted Mute Toggle) */}
        <header className="md:hidden flex items-center justify-between px-4 py-2.5 border-b border-[#3A352E] bg-[#121110] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#E5B35C] text-[#1A1206] font-extrabold text-base grid place-items-center shrink-0">
              {vendorName[0]?.toUpperCase()}
            </div>
            <div className="truncate">
              <span className="font-bold text-sm block truncate">{vendorName}</span>
              <span className="text-[10px] text-[#5CC97B] font-semibold flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-[#5CC97B]" /> Shop Open
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                unlockAudio();
                setSoundSettings(saveSoundSettings({ enabled: !soundSettings.enabled }, false));
              }}
              className={`w-9 h-9 rounded-lg border text-sm flex items-center justify-center ${
                soundEnabled ? 'border-[#3A352E] text-[#F5F0E8]' : 'border-red-500/40 text-red-400 bg-red-500/10'
              }`}
              aria-label="Toggle notification sounds"
            >
              {soundEnabled ? '🔔' : '🔕'}
            </button>
            <UserButton />
          </div>
        </header>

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
        <main className="flex-1 overflow-y-auto w-full pb-20 md:pb-0">
          <div className={activeTab === 'orders' ? 'h-full' : 'hidden'}>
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
            <div className={activeTab === 'counter' ? 'h-full' : 'hidden'}>
              <CounterPOS vendorId={realVendorId} />
            </div>
          )}

          {(activeTab === 'menu' || visitedTabs.has('menu')) && (
            <div className={activeTab === 'menu' ? 'p-4 max-w-5xl mx-auto' : 'hidden'}>
              <MenuEditor vendorId={realVendorId} />
            </div>
          )}

          {activeTab === 'money' && (
            <div className="p-4 max-w-5xl mx-auto">
              <Overview vendorId={realVendorId} />
            </div>
          )}

         {/* TAB 5: MORE OPTIONS */}
         {activeTab === 'more' && (
            <div
              className={`${moreSubTab === 'printer' ? 'max-w-5xl' : 'max-w-xl'} mx-auto p-4 space-y-4 font-sans text-[#F5F0E8]`}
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
                    <h1 className="text-xl font-bold capitalize">
                      {moreSubTab === 'sounds'
                        ? 'Order Sound Alerts'
                        : moreSubTab === 'printer'
                        ? 'Thermal Printer & KOT'
                        : moreSubTab.replace('-', ' ')}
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
                  </Suspense>

                  {moreSubTab === 'sounds' && (
                    <SoundSettings onSettingsChange={setSoundSettings} />
                  )}

                  {moreSubTab === 'printer' && (
                    <PrinterSettings defaultStoreName={vendorName} />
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
                        icon: '📊',
                        title: 'Sales Analytics',
                        desc: 'Revenue trends, top dishes & customer visits',
                      },
                      {
                        id: 'offers',
                        icon: '🎟️',
                        title: 'Offers & Promos',
                        desc: 'Public deal marquee and discount codes',
                      },
                      {
                        id: 'branding',
                        icon: '🎨',
                        title: 'Branding Studio',
                        desc: 'Logo, banner, colors & theme modes',
                      },
                      {
                        id: 'payment-settings',
                        icon: '💳',
                        title: 'Payment Gateway',
                        desc: 'Razorpay API keys and counter UPI ID',
                      },
                      {
                        id: 'qr-code',
                        icon: '📱',
                        title: 'Store QR Standee',
                        desc: 'Download and print table ordering QRs',
                      },
                      {
                        id: 'settings',
                        icon: '🏪',
                        title: 'Stall Details',
                        desc: 'Store name, address and master PIN',
                      },
                      {
                        id: 'sounds',
                        icon: '🔔',
                        title: 'Order Sound Alerts',
                        desc: soundEnabled
                          ? `${activeSoundLabel} · ${soundSettings.volume}%`
                          : 'Muted',
                      },
                      {
                        id: 'printer',
                        icon: '🖨️',
                        title: 'Thermal Printer & KOT',
                        desc: `${printerSettings.paperWidth} · ${
                          printerSettings.driver === 'rawbt' ? 'RawBT Bluetooth' : 'Browser / USB'
                        }`,
                      },
                      {
                        id: 'table-checkin',
                        icon: '💬',
                        title: 'Table Check-in',
                        desc: 'Served-table reminders, offers & phone preview',
                      }
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setMoreSubTab(opt.id)}
                        className="w-full min-h-[68px] px-4 py-3 flex items-center justify-between text-left hover:bg-[#26231F] active:bg-[#26231F] transition-colors"
                      >
                        <div className="flex items-center gap-3.5 min-w-0 pr-2">
                          <span className="text-2xl shrink-0">{opt.icon}</span>
                          <div className="truncate">
                            <div className="text-[15px] font-semibold text-white leading-snug truncate">
                              {opt.title}
                            </div>
                            <div className="text-xs text-[#9A9184] truncate mt-0.5">
                              {opt.desc}
                            </div>
                          </div>
                        </div>
                        <span className="text-lg text-[#9A9184] font-bold shrink-0">›</span>
                      </button>
                    ))}
                  </div>

                  {/* Standalone Dashboard Theme Card */}
                  <div className="bg-[#1C1A18] border border-[#3A352E] rounded-2xl px-4 py-3.5 flex items-center justify-between shadow-sm">
                    <div className="flex items-center gap-3.5 min-w-0 pr-2">
                      <span className="text-2xl shrink-0">
                        {dashboardTheme === 'light' ? '☀️' : '🌙'}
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
          className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-16 bg-[#1C1A18] border-t border-[#3A352E] grid grid-cols-5 px-1"
        >
          {[
            { id: 'orders' as const, icon: '📋', label: 'Orders', badge: liveOrders.length },
            { id: 'counter' as const, icon: '⚡', label: 'Counter', badge: 0 },
            { id: 'menu' as const, icon: '🍳', label: 'Menu', badge: 0 },
            { id: 'money' as const, icon: '💰', label: 'Cash', badge: 0 },
            { id: 'more' as const, icon: '⚙️', label: 'More', badge: 0 },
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
                <span className="text-lg leading-none">{tab.icon}</span>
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