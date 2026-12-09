import { useState, useEffect, lazy, Suspense, useCallback } from 'react';
import { Toaster } from 'react-hot-toast';
import { CartProvider } from './context/CartContext';
import CustomerMenu from './components/CustomerMenu';
import type { LegalPageKey } from './components/LegalPages';

// Lazy-load non-menu routes so QR diners only download CustomerMenu on scan
const Checkout = lazy(() => import('./components/Checkout'));
const OrderTracker = lazy(() => import('./components/OrderTracker'));
const QRScanner = lazy(() => import('./components/QRScanner'));
const VendorPortal = lazy(() => import('./components/VendorPortal'));
const LandingPage = lazy(() => import('./components/LandingPage'));
const LegalPages = lazy(() => import('./components/LegalPages'));

type ResolvedRoute =
  | {
      kind: 'customer';
      initialSubView: 'menu' | 'scanner';
      vendorId: string;
      tableId: string;
    }
  | {
      kind: 'vendor';
      vendorId: string;
      hadLegacyAdminParam: boolean;
    }
  | {
      kind: 'legal';
      page: LegalPageKey;
    }
  | {
      kind: 'landing';
    };

const LEGAL_ROUTES: Record<string, LegalPageKey> = {
  '/privacy': 'privacy',
  '/privacy-policy': 'privacy',
  '/terms': 'terms',
  '/terms-and-conditions': 'terms',
  '/refund': 'refund',
  '/refund-policy': 'refund',
  '/shipping': 'shipping',
  '/shipping-policy': 'shipping',
  '/contact': 'contact',
  '/contact-us': 'contact',
};

function resolveRoute(): ResolvedRoute {
  const pathname = window.location.pathname.replace(/\/+$/, '').toLowerCase() || '/';
  const params = new URLSearchParams(window.location.search);
  const scannedVendor = params.get('vendor');
  const scannedTable = params.get('table');
  const hadLegacyAdminParam = params.has('admin');

  // 1. Table QR scan (?vendor=<UUID>&table=Table-1) -> Customer Menu (Highest Priority)
  if (scannedVendor) {
    return {
      kind: 'customer',
      initialSubView: 'menu',
      vendorId: scannedVendor,
      tableId: scannedTable || 'Table-Unknown',
    };
  }

  // 2. Explicit /scan path -> In-browser QR Scanner
  if (pathname === '/scan') {
    return {
      kind: 'customer',
      initialSubView: 'scanner',
      vendorId: 'spice-street-kitchen',
      tableId: 'Table-Unknown',
    };
  }

  // 3. Vendor Portal (/login, /dashboard, /pos, Clerk subpaths, or legacy ?admin)
  const isVendorPath =
    hadLegacyAdminParam ||
    pathname === '/login' ||
    pathname.startsWith('/login/') ||
    pathname === '/sign-in' ||
    pathname.startsWith('/sign-in/') ||
    pathname === '/sign-up' ||
    pathname.startsWith('/sign-up/') ||
    pathname === '/dashboard' ||
    pathname.startsWith('/dashboard/') ||
    pathname === '/pos' ||
    pathname.startsWith('/pos/');

  if (isVendorPath) {
    return {
      kind: 'vendor',
      vendorId: 'spice-street-kitchen',
      hadLegacyAdminParam,
    };
  }

  // 4. Razorpay Mandatory Public Legal & Contact Pages
  const legalPage = LEGAL_ROUTES[pathname];
  if (legalPage) {
    return {
      kind: 'legal',
      page: legalPage,
    };
  }

  // 5. Public Root Domain (orderustaad.com) -> Landing Page
  return { kind: 'landing' };
}

function getSavedActiveOrderForVendor(vendorId: string): string | null {
  try {
    const savedVendor = localStorage.getItem('pabee_last_vendor');
    const savedOrderId = localStorage.getItem('activeOrderId');
    const savedStatus = localStorage.getItem('activeOrderStatus');
    if (
      savedOrderId &&
      savedVendor === vendorId &&
      savedStatus !== 'cancelled' &&
      savedStatus !== 'rejected'
    ) {
      return savedOrderId;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function CustomerFlow({
  initialSubView,
  initialVendorId,
  initialTableId,
}: {
  initialSubView: 'menu' | 'scanner';
  initialVendorId: string;
  initialTableId: string;
}) {
  const [vendorId, setVendorId] = useState(initialVendorId);
  const [tableId, setTableId] = useState(initialTableId);
  const [trackedOrderId, setTrackedOrderId] = useState<string | null>(() =>
    initialSubView === 'menu' ? getSavedActiveOrderForVendor(initialVendorId) : null
  );
  const [trackedVendorName, setTrackedVendorName] = useState<string>(
    () => localStorage.getItem('activeOrderVendorName') || 'OrderUstaad'
  );
  const [currentView, setCurrentView] = useState<'scanner' | 'menu' | 'checkout' | 'tracker'>(
    () => {
      if (initialSubView === 'menu' && getSavedActiveOrderForVendor(initialVendorId)) {
        return 'tracker';
      }
      return initialSubView;
    }
  );

  const handleScanSuccess = (scannedVendor: string, scannedTable: string) => {
    setVendorId(scannedVendor);
    setTableId(scannedTable);
    setCurrentView('menu');
  };

  const handleStartCheckinReorder = (payload: {
    parentOrderId: string;
    source: 'rem' | 'off';
    offerItemId?: string | null;
    offerItemName?: string;
    offerPrice?: number;
    regularPrice?: number;
  }) => {
    try {
      sessionStorage.setItem(
        'ou_checkin_reorder',
        JSON.stringify({ vendorId, ...payload })
      );
    } catch {
      // ignore storage errors
    }
    if (payload.source === 'off' && payload.offerItemId) {
      setCurrentView('checkout');
    } else {
      setCurrentView('menu');
    }
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const openOrderTracker = (orderId: string, vendorName?: string) => {
    setTrackedOrderId(orderId);
    if (vendorName) {
      setTrackedVendorName(vendorName);
      localStorage.setItem('activeOrderVendorName', vendorName);
    }
    setCurrentView('tracker');
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const fallbackLoader = (
    <div className="min-h-screen bg-[#121110] flex items-center justify-center text-[#E5B35C] font-semibold text-sm">
      Loading…
    </div>
  );

  return (
    <CartProvider>
      <Toaster position="top-center" toastOptions={{ duration: 3000 }} />
      <div className="min-h-screen bg-[#0a0a0a] relative">
        {currentView === 'menu' && (
          <CustomerMenu
            vendorId={vendorId}
            onGoToCheckout={() => setCurrentView('checkout')}
            onOpenTracker={openOrderTracker}
          />
        )}

        <Suspense fallback={fallbackLoader}>
          {currentView === 'scanner' && (
            <QRScanner onScanSuccess={handleScanSuccess} />
          )}

          {currentView === 'checkout' && (
            <Checkout
              vendorId={vendorId}
              tableId={tableId}
              onBack={() => setCurrentView('menu')}
              onOrderPlaced={openOrderTracker}
            />
          )}

          {currentView === 'tracker' && trackedOrderId && (
            <OrderTracker
              orderId={trackedOrderId}
              vendorNameFallback={trackedVendorName}
              onBackToMenu={() => setCurrentView('menu')}
              onStartCheckinReorder={handleStartCheckinReorder}
            />
          )}
        </Suspense>
      </div>
    </CartProvider>
  );
}

function App() {
  const [route, setRoute] = useState<ResolvedRoute>(resolveRoute);

  const navigate = useCallback((path: string) => {
    if (window.location.pathname !== path || window.location.search !== '') {
      window.history.pushState({}, '', path);
    }
    setRoute(resolveRoute());
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  // Sync browser Back / Forward buttons
  useEffect(() => {
    const onPopState = () => setRoute(resolveRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Clean up old ?admin=true bookmarks into /dashboard instead of /
  useEffect(() => {
    if (route.kind === 'vendor' && route.hadLegacyAdminParam) {
      window.history.replaceState({}, '', '/dashboard');
    }
  }, [route]);

  const fallbackLoader = (
    <div className="min-h-screen bg-[#121110] flex items-center justify-center text-[#E5B35C] font-semibold text-sm">
      Loading…
    </div>
  );

  if (route.kind === 'customer') {
    return (
      <CustomerFlow
        key={`${route.initialSubView}-${route.vendorId}-${route.tableId}`}
        initialSubView={route.initialSubView}
        initialVendorId={route.vendorId}
        initialTableId={route.tableId}
      />
    );
  }

  if (route.kind === 'vendor') {
    return (
      <>
        <Toaster position="top-center" toastOptions={{ duration: 3000 }} />
        <Suspense fallback={fallbackLoader}>
          <VendorPortal vendorId={route.vendorId} />
        </Suspense>
      </>
    );
  }

  if (route.kind === 'legal') {
    return (
      <Suspense fallback={fallbackLoader}>
        <LegalPages page={route.page} onNavigate={navigate} />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={fallbackLoader}>
      <LandingPage onNavigate={navigate} />
    </Suspense>
  );
}

export default App;