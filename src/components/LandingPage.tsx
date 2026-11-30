import { BUSINESS_INFO } from './LegalPages';

interface LandingPageProps {
  onNavigate: (path: string) => void;
}

export default function LandingPage({ onNavigate }: LandingPageProps) {
  return (
    <div className="min-h-screen bg-[#121110] text-[#F5F0E8] font-sans flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-20 border-b border-[#3A352E] bg-[#121110]/95 backdrop-blur">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="flex items-center gap-2.5"
          >
            <span className="w-9 h-9 rounded-xl bg-[#E5B35C] text-[#1A1206] font-extrabold text-lg grid place-items-center">
              O
            </span>
            <span className="font-bold text-lg tracking-tight">{BUSINESS_INFO.brandName}</span>
          </button>

          <nav className="hidden sm:flex items-center gap-6 text-sm text-[#C7BFB2]">
            <a href="#features" className="hover:text-[#F5F0E8] transition-colors">
              Features
            </a>
            <a href="#pricing" className="hover:text-[#F5F0E8] transition-colors">
              Pricing
            </a>
            <button
              type="button"
              onClick={() => onNavigate('/contact')}
              className="hover:text-[#F5F0E8] transition-colors"
            >
              Contact
            </button>
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('/scan')}
              className="hidden sm:inline-flex items-center justify-center px-3.5 h-9 rounded-lg border border-[#3A352E] text-sm font-semibold text-[#F5F0E8] hover:bg-[#1C1A18] transition-colors"
            >
              Scan Menu QR
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/login')}
              className="px-4 h-9 rounded-lg bg-[#E5B35C] text-[#1A1206] font-semibold text-sm hover:opacity-90 active:scale-95 transition-all"
            >
              Vendor Login
            </button>
          </div>
        </div>
      </header>

      {/* Hero */}
      <main className="flex-1">
        <section className="max-w-5xl mx-auto px-4 pt-16 pb-14 text-center">
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#1C1A18] border border-[#3A352E] text-xs font-semibold text-[#E5B35C] mb-6">
            <span>Built for Indian Cafés, Restaurants & Food Stalls</span>
          </div>

          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight leading-tight max-w-3xl mx-auto">
            Fast QR Ordering & Counter POS Without App Downloads
          </h1>

          <p className="mt-5 text-base sm:text-lg text-[#C7BFB2] max-w-2xl mx-auto leading-relaxed">
            Walk-in customers scan a table QR, order in seconds, and pay by UPI or cash. Your team
            gets an instant live kitchen queue, daily token numbers, pantry stock alerts, and
            end-of-day cash reconciliation.
          </p>

          <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('/login')}
              className="w-full sm:w-auto px-7 h-12 rounded-xl bg-[#E5B35C] text-[#1A1206] font-bold text-base hover:opacity-90 active:scale-[0.98] transition-all"
            >
              Open Vendor Dashboard →
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/scan')}
              className="w-full sm:w-auto px-6 h-12 rounded-xl border border-[#3A352E] bg-[#1C1A18] text-[#F5F0E8] font-semibold text-base hover:bg-[#26231F] transition-colors"
            >
              Scan a Table QR
            </button>
          </div>
        </section>

        {/* Core Features */}
        <section id="features" className="max-w-5xl mx-auto px-4 py-12 border-t border-[#3A352E]">
          <h2 className="text-2xl font-bold text-center mb-8">
            Everything Your Counter Needs in One Browser Tab
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              {
                title: '1-Tap QR Menu & UPI Checkout',
                desc: 'Guests browse live veg/non-veg menus, add cooking notes, and pay directly via GPay, PhonePe, Paytm, or Cash at counter.',
              },
              {
                title: 'Live Kitchen Queue & Counter POS',
                desc: 'Auto-resetting daily token numbers, sound alerts on every incoming order, and fast walk-up counter billing on any phone or tablet.',
              },
              {
                title: 'Pantry Stock & Sales Analytics',
                desc: 'Link dish recipes to pantry stock for real-time restock alerts, track daily Galla cash vs. UPI totals, and run promo codes.',
              },
            ].map((feat) => (
              <div
                key={feat.title}
                className="p-6 rounded-2xl bg-[#1C1A18] border border-[#3A352E] space-y-2"
              >
                <h3 className="text-lg font-bold text-[#E5B35C]">{feat.title}</h3>
                <p className="text-sm text-[#C7BFB2] leading-relaxed">{feat.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Transparent INR Pricing (Important for Razorpay Verification) */}
        <section id="pricing" className="max-w-5xl mx-auto px-4 py-12 border-t border-[#3A352E]">
          <div className="text-center mb-8">
            <h2 className="text-2xl font-bold">Simple Monthly Pricing</h2>
            <p className="text-sm text-[#9A9184] mt-1">
              Zero per-order commission. Direct settlements to your own merchant account.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 max-w-3xl mx-auto">
            <div className="p-6 rounded-2xl bg-[#1C1A18] border border-[#3A352E] flex flex-col justify-between">
              <div>
                <div className="text-sm font-semibold text-[#9A9184]">Starter</div>
                <div className="mt-2 flex items-baseline gap-1">
                  <span className="text-3xl font-extrabold">₹499</span>
                  <span className="text-sm text-[#9A9184]">/ month</span>
                </div>
                <ul className="mt-5 space-y-2 text-sm text-[#D8D0C3]">
                  <li>✓ Unlimited QR menu scans & table standees</li>
                  <li>✓ Live kitchen queue with audio order alerts</li>
                  <li>✓ Counter POS & daily Cash/UPI Galla summary</li>
                  <li>✓ Direct UPI & Cash checkout</li>
                </ul>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="mt-6 w-full h-11 rounded-xl border border-[#3A352E] bg-[#26231F] font-semibold text-sm hover:border-[#E5B35C] transition-colors"
              >
                Get Started
              </button>
            </div>

            <div className="p-6 rounded-2xl bg-[#1C1A18] border-2 border-[#E5B35C] flex flex-col justify-between">
              <div>
                <div className="text-sm font-semibold text-[#E5B35C]">Growth Café</div>
                <div className="mt-2 flex items-baseline gap-1">
                  <span className="text-3xl font-extrabold">₹999</span>
                  <span className="text-sm text-[#9A9184]">/ month</span>
                </div>
                <ul className="mt-5 space-y-2 text-sm text-[#D8D0C3]">
                  <li>✓ Everything in Starter</li>
                  <li>✓ Razorpay integrated online UPI checkout</li>
                  <li>✓ Recipe-level pantry stock & restock alerts</li>
                  <li>✓ Promo codes, custom branding & sales analytics</li>
                </ul>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="mt-6 w-full h-11 rounded-xl bg-[#E5B35C] text-[#1A1206] font-bold text-sm hover:opacity-90 transition-opacity"
              >
                Start With Growth Café
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Footer with Mandatory Razorpay Policy Links */}
      <footer className="border-t border-[#3A352E] bg-[#161513]">
        <div className="max-w-5xl mx-auto px-4 py-10 grid grid-cols-1 sm:grid-cols-2 gap-6 text-sm">
          <div className="space-y-1.5">
            <div className="font-bold text-[#F5F0E8]">{BUSINESS_INFO.brandName}</div>
            <p className="text-xs text-[#9A9184]">{BUSINESS_INFO.legalEntity}</p>
            <p className="text-xs text-[#9A9184]">{BUSINESS_INFO.registeredAddress}</p>
            <p className="text-xs text-[#9A9184]">
              {BUSINESS_INFO.supportEmail} · {BUSINESS_INFO.supportPhone}
            </p>
          </div>

          <div className="flex flex-wrap sm:justify-end items-start gap-x-5 gap-y-2 text-xs font-semibold text-[#C7BFB2]">
            <button type="button" onClick={() => onNavigate('/privacy')} className="hover:text-[#E5B35C]">
              Privacy Policy
            </button>
            <button type="button" onClick={() => onNavigate('/terms')} className="hover:text-[#E5B35C]">
              Terms & Conditions
            </button>
            <button type="button" onClick={() => onNavigate('/refund')} className="hover:text-[#E5B35C]">
              Cancellation & Refunds
            </button>
            <button type="button" onClick={() => onNavigate('/shipping')} className="hover:text-[#E5B35C]">
              Delivery Policy
            </button>
            <button type="button" onClick={() => onNavigate('/contact')} className="hover:text-[#E5B35C]">
              Contact Us
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}