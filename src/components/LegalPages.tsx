import OrderUstaadLogo from './OrderUstaadLogo';

export type LegalPageKey = 'privacy' | 'terms' | 'refund' | 'shipping' | 'contact';

// UPDATE THESE DETAILS TO MATCH YOUR EXACT RAZORPAY KYC DOCUMENTS BEFORE SUBMITTING
export const BUSINESS_INFO = {
  brandName: 'OrderUstaad',
  legalEntity: 'Orderustaad (Sole Proprietorship)', // Replace with exact PAN/GST legal name
  domain: 'https://orderustaad.com',
  supportEmail: 'support@orderustaad.com', // Replace with active monitored email
  // finalX (OU-21): real number (same one the website already uses for sales calls / WhatsApp).
  supportPhone: '+91 74991 17133',
  // finalX (OU-21): MUST be filled with the exact KYC/GST address before launch. While empty,
  // the address line is hidden instead of showing a fake placeholder.
  registeredAddress: '',
  supportHours: 'Monday to Saturday, 10:00 AM – 7:00 PM IST',
  lastUpdated: 'November 30, 2026',
};

interface LegalPagesProps {
  page: LegalPageKey;
  onNavigate: (path: string) => void;
}

const NAV_ITEMS: Array<{ key: LegalPageKey; path: string; label: string }> = [
  { key: 'privacy', path: '/privacy', label: 'Privacy Policy' },
  { key: 'terms', path: '/terms', label: 'Terms & Conditions' },
  { key: 'refund', path: '/refund', label: 'Cancellation & Refunds' },
  { key: 'shipping', path: '/shipping', label: 'Delivery Policy' },
  { key: 'contact', path: '/contact', label: 'Contact Us' },
];

export default function LegalPages({ page, onNavigate }: LegalPagesProps) {
  return (
    <div className="min-h-screen bg-[#121110] text-[#F5F0E8] font-sans flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-[#3A352E] bg-[#121110]/95 sticky top-0 z-20 backdrop-blur">
        <div className="max-w-4xl mx-auto px-4 h-16 flex items-center justify-between">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="flex items-center min-h-[44px] text-left"
            aria-label={`${BUSINESS_INFO.brandName} home`}
          >
            <OrderUstaadLogo variant="dark" size={26} />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/login')}
            className="px-4 h-11 rounded-lg bg-[#E5B35C] text-[#1A1206] font-semibold text-sm hover:opacity-90 transition-opacity"
          >
            Vendor Login
          </button>
        </div>
      </header>

      {/* Policy Navigation Tabs */}
      <div className="border-b border-[#3A352E] bg-[#1C1A18]">
        <div className="max-w-4xl mx-auto px-4 py-2.5 flex gap-2 overflow-x-auto no-scrollbar">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => onNavigate(item.path)}
              className={`shrink-0 px-3.5 min-h-[44px] rounded-lg text-sm font-semibold transition-colors ${
                page === item.key
                  ? 'bg-[#E5B35C] text-[#1A1206]'
                  : 'text-[#C7BFB2] hover:bg-[#26231F]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-10 space-y-6 text-[#D8D0C3] leading-relaxed text-[15px]">
        {page === 'privacy' && (
          <>
            <div>
              <h1 className="text-3xl font-bold text-[#F5F0E8]">Privacy Policy</h1>
              <p className="text-xs text-[#9A9184] mt-1">Last updated: {BUSINESS_INFO.lastUpdated}</p>
            </div>
            <p>
              {BUSINESS_INFO.legalEntity} ("{BUSINESS_INFO.brandName}", "we", "our") operates the
              QR ordering and POS web platform at {BUSINESS_INFO.domain}. This policy explains how
              we collect, use, and protect personal information for café/restaurant partners and
              walk-in diners.
            </p>
            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-[#F5F0E8]">1. Information We Collect</h2>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong>Diners:</strong> Name, mobile number, order items, cooking notes, and
                  payment reference IDs required to prepare and track your order.
                </li>
                <li>
                  <strong>Merchants / Vendors:</strong> Business name, email address, menu data,
                  pantry stock logs, and payment gateway configuration details.
                </li>
                <li>
                  <strong>Payments:</strong> Online UPI/card payments are processed securely by
                  Razorpay. We never store raw card numbers, CVVs, or UPI PINs on our servers.
                </li>
              </ul>
            </section>
            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-[#F5F0E8]">2. How We Use Information</h2>
              <p>
                We use collected data strictly to transmit orders to the merchant's kitchen queue,
                verify payment status, prevent fraud, provide merchant analytics, and respond to
                support requests. We do not sell personal data to third-party advertisers.
              </p>
            </section>
            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-[#F5F0E8]">3. Data Security & Deletion</h2>
              <p>
                Data is transmitted over HTTPS and stored on access-controlled cloud databases. To
                request access to or deletion of your account or order data, email{' '}
                <a href={`mailto:${BUSINESS_INFO.supportEmail}`} className="text-[#E5B35C] underline">
                  {BUSINESS_INFO.supportEmail}
                </a>
                .
              </p>
            </section>
          </>
        )}

        {page === 'terms' && (
          <>
            <div>
              <h1 className="text-3xl font-bold text-[#F5F0E8]">Terms & Conditions</h1>
              <p className="text-xs text-[#9A9184] mt-1">Last updated: {BUSINESS_INFO.lastUpdated}</p>
            </div>
            <p>
              By accessing or using {BUSINESS_INFO.domain}, you agree to be bound by these Terms &
              Conditions governed by the laws of India.
            </p>
            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-[#F5F0E8]">1. Platform Role</h2>
              <p>
                {BUSINESS_INFO.brandName} provides QR digital menu, order management, kitchen
                display, and counter POS software to independent cafés, restaurants, and food
                stalls. Food preparation, pricing, FSSAI compliance, and fulfillment are solely the
                responsibility of the respective merchant.
              </p>
            </section>
            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-[#F5F0E8]">2. Orders & Pricing</h2>
              <p>
                All menu prices displayed on {BUSINESS_INFO.brandName} are in Indian Rupees (INR)
                and set directly by the merchant. Applicable packing charges or discounts are
                clearly itemized before payment confirmation.
              </p>
            </section>
            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-[#F5F0E8]">3. Acceptable Use</h2>
              <p>
                Users agree not to submit fraudulent orders, manipulate payment callbacks, or
                attempt unauthorized access to vendor dashboards. Accounts violating these terms may
                be suspended without prior notice.
              </p>
            </section>
            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-[#F5F0E8]">4. Governing Law</h2>
              <p>
                Any disputes arising out of the use of this platform shall be subject to the
                exclusive jurisdiction of competent courts in India.
              </p>
            </section>
          </>
        )}

        {page === 'refund' && (
          <>
            <div>
              <h1 className="text-3xl font-bold text-[#F5F0E8]">Cancellation & Refund Policy</h1>
              <p className="text-xs text-[#9A9184] mt-1">Last updated: {BUSINESS_INFO.lastUpdated}</p>
            </div>
            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-[#F5F0E8]">1. Food & Beverage Orders</h2>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  Orders may be cancelled directly at the outlet counter before kitchen preparation
                  begins. Once an order enters preparation, cancellations are at the merchant's
                  discretion.
                </li>
                <li>
                  If an online payment is debited but the order is cancelled by the merchant or
                  fails to register due to a technical error, a full refund is initiated within 24–48
                  hours.
                </li>
                <li>
                  Approved refunds are credited back to the original payment method (UPI / bank
                  account / card) within <strong>5–7 business days</strong>, subject to bank
                  processing timelines.
                </li>
              </ul>
            </section>
            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-[#F5F0E8]">2. Merchant SaaS Subscriptions</h2>
              <p>
                Merchants may cancel their monthly software subscription at any time prior to the
                next billing cycle by emailing {BUSINESS_INFO.supportEmail}. Duplicate or erroneous
                subscription charges are refunded in full within 5–7 business days upon verification.
              </p>
            </section>
          </>
        )}

        {page === 'shipping' && (
          <>
            <div>
              <h1 className="text-3xl font-bold text-[#F5F0E8]">Shipping & Delivery Policy</h1>
              <p className="text-xs text-[#9A9184] mt-1">Last updated: {BUSINESS_INFO.lastUpdated}</p>
            </div>
            <p>
              {BUSINESS_INFO.brandName} is a digital QR ordering and cloud POS platform. No
              physical goods are shipped via courier by {BUSINESS_INFO.brandName}.
            </p>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <strong>Merchant Software Access:</strong> Activated digitally and instantaneously
                upon account signup and verification at {BUSINESS_INFO.domain}/login.
              </li>
              <li>
                <strong>Diner Food Orders:</strong> Fulfilled on-premise for dine-in table service
                or counter takeaway directly by the outlet where the QR code was scanned, typically
                within the preparation estimate displayed at checkout.
              </li>
            </ul>
          </>
        )}

        {page === 'contact' && (
          <>
            <div>
              <h1 className="text-3xl font-bold text-[#F5F0E8]">Contact Us</h1>
              <p className="text-xs text-[#9A9184] mt-1">
                Reach our team for merchant onboarding, billing, or order payment support.
              </p>
            </div>
            <div className="p-6 rounded-2xl bg-[#1C1A18] border border-[#3A352E] space-y-4">
              <div>
                <div className="text-xs uppercase tracking-wider text-[#9A9184]">Legal Entity</div>
                <div className="text-base font-semibold text-[#F5F0E8] mt-0.5">
                  {BUSINESS_INFO.legalEntity}
                </div>
              </div>
              <div>
                <div className="text-xs uppercase tracking-wider text-[#9A9184]">Support Email</div>
                <a
                  href={`mailto:${BUSINESS_INFO.supportEmail}`}
                  className="text-base font-semibold text-[#E5B35C] hover:underline flex items-center min-h-[44px]"
                >
                  {BUSINESS_INFO.supportEmail}
                </a>
              </div>
              <div>
                <div className="text-xs uppercase tracking-wider text-[#9A9184]">Phone</div>
                <a href={`tel:${BUSINESS_INFO.supportPhone.replace(/\s/g, '')}`} className="text-base font-semibold text-[#E5B35C] hover:underline flex items-center min-h-[44px]">
                  {BUSINESS_INFO.supportPhone}
                </a>
              </div>
              {BUSINESS_INFO.registeredAddress && (
                <div>
                  <div className="text-xs uppercase tracking-wider text-[#9A9184]">
                    Operating Address
                  </div>
                  <div className="text-base text-[#F5F0E8] mt-0.5">
                    {BUSINESS_INFO.registeredAddress}
                  </div>
                </div>
              )}
              <div>
                <div className="text-xs uppercase tracking-wider text-[#9A9184]">WhatsApp</div>
                <a href={`https://wa.me/${BUSINESS_INFO.supportPhone.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center min-h-[44px] text-base font-semibold text-[#E5B35C] hover:underline">
                  Chat on WhatsApp ({BUSINESS_INFO.supportPhone})
                </a>
              </div>
              <div>
                <div className="text-xs uppercase tracking-wider text-[#9A9184]">Support Hours</div>
                <div className="text-base text-[#F5F0E8] mt-0.5">{BUSINESS_INFO.supportHours}</div>
              </div>
            </div>
          </>
        )}
      </main>

      <footer className="border-t border-[#3A352E] py-6 text-center text-xs text-[#9A9184]">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="text-[#E5B35C] font-semibold hover:underline min-h-[44px] px-3"
        >
          ← Back to {BUSINESS_INFO.brandName} Home
        </button>
      </footer>
    </div>
  );
}