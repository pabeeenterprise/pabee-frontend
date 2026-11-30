import { useEffect, useRef, useState, type FormEvent } from 'react';
import { BUSINESS_INFO } from './LegalPages';

interface LandingPageProps {
  onNavigate: (path: string) => void;
}

const SALES_CONTACT = {
  name: 'Gaurav Karmenge',
  initials: 'GK',
  role: `${BUSINESS_INFO.brandName} · Sales & Onboarding`,
  phoneDisplay: '+91 7499 117 133',
  phoneHref: '+917499117133',
  whatsappNumber: '917499117133',
};

const LANDING_CSS = `
.ou-lp{color-scheme:dark;--bg:#14291d;--bg2:#1a3326;--ink:#f6f1e4;--mut:#a9b8ac;--accent:#eba93a;--accent2:#f5c660;--card:#1f3a2b;--line:#2e4d3b;--dark:#0d1c13;min-height:100vh;background:var(--bg);color:var(--ink);font-family:'Plus Jakarta Sans',system-ui,-apple-system,'Segoe UI',sans-serif;line-height:1.55;overflow-x:clip;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}
.ou-lp *,.ou-lp *::before,.ou-lp *::after{box-sizing:border-box}
.ou-lp h1,.ou-lp h2,.ou-lp h3,.ou-lp p,.ou-lp ul{margin:0}
.ou-lp a{color:inherit;text-decoration:none}
.ou-lp .wrap{max-width:1120px;margin:0 auto;padding:0 20px}
.ou-lp nav{position:sticky;top:env(safe-area-inset-top,0px);z-index:20;background:color-mix(in srgb,var(--bg) 85%,transparent);backdrop-filter:blur(12px);border-bottom:1px solid var(--line)}
.ou-lp nav .wrap{display:flex;align-items:center;justify-content:space-between;height:64px;gap:12px}
.ou-lp .logo{font-weight:800;font-size:22px;letter-spacing:-.5px;background:none;border:0;color:var(--ink);cursor:pointer;padding:0;font-family:inherit}.ou-lp .logo b{color:var(--accent)}
.ou-lp .links{display:flex;gap:24px;font-size:14px;font-weight:500;color:var(--mut)}
.ou-lp .links a:hover,.ou-lp .links button:hover{color:var(--accent)}
.ou-lp .links button{background:none;border:0;color:inherit;font:inherit;cursor:pointer;padding:0}
.ou-lp .btn{display:inline-flex;align-items:center;gap:8px;background:var(--accent);color:#14291d;padding:12px 22px;border-radius:999px;font-weight:700;font-size:15px;border:0;cursor:pointer;box-shadow:0 8px 24px -8px var(--accent);transition:.2s;font-family:inherit}
.ou-lp .btn:hover{transform:translateY(-2px);background:#d4912a}
.ou-lp .btn.ghost{background:transparent;color:var(--ink);border:1.5px solid var(--line);box-shadow:none}
.ou-lp .btn.ghost:hover{border-color:var(--accent);color:var(--accent);background:transparent}
.ou-lp .hero{position:relative;padding:72px 0 56px;background:radial-gradient(60% 50% at 80% 0%,color-mix(in srgb,var(--accent) 18%,transparent),transparent),var(--bg)}
.ou-lp .grid2{display:grid;grid-template-columns:1.05fr .95fr;gap:44px;align-items:center}
.ou-lp .pill{display:inline-flex;align-items:center;gap:8px;background:color-mix(in srgb,var(--accent) 12%,transparent);color:var(--accent);font-weight:700;font-size:13px;padding:6px 14px;border-radius:999px;margin-bottom:18px}
.ou-lp h1{font-size:clamp(34px,5.4vw,58px);line-height:1.05;letter-spacing:-1.8px;font-weight:800}
.ou-lp h1 em{font-style:normal;background:linear-gradient(90deg,var(--accent),var(--accent2));-webkit-background-clip:text;background-clip:text;color:transparent}
.ou-lp .lead{color:var(--mut);font-size:18px;margin:20px 0 28px;max-width:520px}
.ou-lp .cta{display:flex;gap:12px;flex-wrap:wrap}
.ou-lp .trust{display:flex;gap:22px;margin-top:30px;color:var(--mut);font-size:13px;font-weight:500;flex-wrap:wrap}
.ou-lp .trust span::before{content:"✓ ";color:var(--accent);font-weight:800}
.ou-lp .mock{position:relative;background:var(--card);border:1px solid var(--line);border-radius:22px;padding:16px;box-shadow:0 40px 80px -30px rgba(235,169,58,.35)}
.ou-lp .bar{display:flex;gap:6px;margin-bottom:12px}.ou-lp .bar i{width:10px;height:10px;border-radius:50%;background:var(--line);display:block}.ou-lp .bar i:first-child{background:var(--accent)}
.ou-lp .kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.ou-lp .kpi{background:var(--bg2);border-radius:14px;padding:12px}.ou-lp .kpi small{color:var(--mut);font-size:11px}.ou-lp .kpi b{display:block;font-size:20px}
.ou-lp .kpi b.up{color:#16a34a}
.ou-lp .chart{margin:12px 0;background:var(--bg2);border-radius:14px;padding:10px}
.ou-lp .tickets{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.ou-lp .tk{border-radius:12px;padding:10px;font-size:12px;border:1px dashed var(--line)}
.ou-lp .tk b{display:block;font-size:13px}.ou-lp .tk.n{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 8%,transparent)}
.ou-lp .chip{position:absolute;background:#1f3a2b;border:1px solid var(--line);color:#fff;font-size:12px;font-weight:700;padding:9px 14px;border-radius:12px;box-shadow:0 12px 30px -8px rgba(0,0,0,.5);display:flex;align-items:center;gap:8px}
.ou-lp .c1{left:-22px;top:46%}.ou-lp .c2{right:-14px;bottom:-16px;background:var(--accent);color:#14291d}
.ou-lp section{padding:80px 0}
.ou-lp .alt{background:var(--bg2)}
.ou-lp .eyebrow{color:var(--accent);font-weight:800;font-size:13px;letter-spacing:.14em;text-transform:uppercase;display:block}
.ou-lp h2{font-size:clamp(28px,4vw,42px);letter-spacing:-1.2px;line-height:1.1;margin:10px 0 14px;font-weight:800}
.ou-lp .sub{color:var(--mut);max-width:600px}
.ou-lp .feats{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;margin-top:40px}
.ou-lp .f{background:var(--card);border:1px solid var(--line);border-radius:20px;padding:26px;transition:.25s}
.ou-lp .f:hover{transform:translateY(-6px);border-color:var(--accent);box-shadow:0 24px 40px -24px rgba(235,169,58,.45)}
.ou-lp .ic{width:48px;height:48px;border-radius:12px;border:1px solid color-mix(in srgb,var(--accent) 25%,transparent);background:color-mix(in srgb,var(--accent) 12%,transparent);display:grid;place-items:center;margin-bottom:16px}
.ou-lp .f h3{font-size:18px;margin-bottom:6px;font-weight:700}.ou-lp .f p{color:var(--mut);font-size:15px}
.ou-lp .steps{display:grid;grid-template-columns:repeat(4,1fr);gap:18px;margin-top:40px;counter-reset:s}
.ou-lp .st{position:relative;padding:24px;border-radius:20px;background:var(--card);border:1px solid var(--line)}
.ou-lp .st::before{counter-increment:s;content:"0" counter(s);font-size:38px;font-weight:800;color:var(--accent);opacity:.9;display:block;margin-bottom:6px}
.ou-lp .st h3{font-size:18px;margin-bottom:6px;font-weight:700}
.ou-lp .st p{color:var(--mut);font-size:14px}
.ou-lp .stats{border:1px solid var(--line);background:var(--dark);color:#fff;border-radius:28px;padding:44px;display:grid;grid-template-columns:repeat(4,1fr);gap:20px;text-align:center;background-image:radial-gradient(60% 120% at 100% 0,rgba(235,169,58,.45),transparent);margin-top:44px}
.ou-lp .stats b{font-size:40px;display:block;letter-spacing:-1px}.ou-lp .stats span{color:#d3ddd2;font-size:14px}
.ou-lp .seg{display:flex;gap:10px;flex-wrap:wrap;margin-top:28px}
.ou-lp .seg span{display:inline-flex;align-items:center;gap:8px;padding:10px 18px;border-radius:999px;border:1.5px solid var(--line);font-weight:600;font-size:14px;background:var(--card);transition:.2s}
.ou-lp .seg span:hover{border-color:var(--accent);color:var(--accent)}
.ou-lp .plans{display:grid;grid-template-columns:repeat(2,1fr);gap:22px;margin-top:40px;max-width:860px}
.ou-lp .plan{background:var(--card);border:1px solid var(--line);border-radius:24px;padding:30px;display:flex;flex-direction:column;justify-content:space-between;transition:.25s}
.ou-lp .plan.pop{border:2px solid var(--accent);box-shadow:0 28px 60px -30px rgba(235,169,58,.4)}
.ou-lp .plan-tag{font-size:12px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--mut)}
.ou-lp .plan.pop .plan-tag{color:var(--accent)}
.ou-lp .price{font-size:40px;font-weight:800;letter-spacing:-1.2px;margin:10px 0 4px}
.ou-lp .price span{font-size:15px;font-weight:500;color:var(--mut)}
.ou-lp .plan-list{list-style:none;padding:0;margin:20px 0 26px;display:grid;gap:10px;font-size:14px;color:var(--ink)}
.ou-lp .plan-list li::before{content:"✓ ";color:var(--accent);font-weight:800}
.ou-lp .contact{display:grid;grid-template-columns:1fr 1fr;gap:34px;align-items:start}
.ou-lp .card{background:var(--card);border:1px solid var(--line);border-radius:24px;padding:30px}
.ou-lp .person{display:flex;gap:14px;align-items:center;margin:0 0 22px}
.ou-lp .av{width:56px;height:56px;border-radius:50%;background:linear-gradient(135deg,var(--accent),var(--accent2));color:#14291d;display:grid;place-items:center;font-weight:800;font-size:20px;flex:none}
.ou-lp .phone{font-size:26px;font-weight:800;letter-spacing:-.5px;display:inline-block}
.ou-lp form{display:grid;gap:12px}
.ou-lp input,.ou-lp select,.ou-lp textarea{width:100%;padding:14px 16px;border-radius:14px;border:1.5px solid var(--line);background:var(--bg);color:var(--ink);font:inherit;font-size:15px}
.ou-lp input:focus,.ou-lp select:focus,.ou-lp textarea:focus{outline:0;border-color:var(--accent);box-shadow:0 0 0 4px color-mix(in srgb,var(--accent) 15%,transparent)}
.ou-lp .note{font-size:12px;color:var(--mut)}
.ou-lp footer{border-top:1px solid var(--line);padding:38px 0 44px;color:var(--mut);font-size:14px;background:var(--dark)}
.ou-lp .foot-grid{display:grid;grid-template-columns:1.2fr 1fr;gap:24px;align-items:start}
.ou-lp .foot-links{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:14px 20px}
.ou-lp .foot-links button{background:none;border:0;color:var(--ink);font:inherit;font-size:13px;font-weight:600;cursor:pointer;padding:0;transition:.15s}
.ou-lp .foot-links button:hover{color:var(--accent)}
.ou-lp .foot-meta{margin-top:8px;font-size:12px;color:var(--mut);line-height:1.6}
.ou-lp .wa{position:fixed;right:18px;bottom:calc(18px + env(safe-area-inset-bottom,0px));z-index:30;background:#25d366;color:#fff;width:56px;height:56px;border-radius:50%;display:grid;place-items:center;box-shadow:0 10px 30px -6px rgba(37,211,102,.7)}
.ou-lp .i{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;flex:none}
.ou-lp .ic .i{width:24px;height:24px;stroke:var(--accent)}
.ou-lp .pill .i{width:15px;height:15px}
.ou-lp .seg .i{width:17px;height:17px;stroke:var(--accent)}
.ou-lp .chip .i{width:15px;height:15px}
.ou-lp .wa .i{width:26px;height:26px}
.ou-lp .rv{opacity:0;transform:translateY(24px);transition:.7s}.ou-lp .rv.in{opacity:1;transform:none}
.ou-lp .navbtns{display:flex;gap:10px;align-items:center}
@media(max-width:900px){.ou-lp .grid2,.ou-lp .contact,.ou-lp .foot-grid{grid-template-columns:1fr}.ou-lp .feats{grid-template-columns:1fr 1fr}.ou-lp .steps{grid-template-columns:1fr 1fr}.ou-lp .stats{grid-template-columns:1fr 1fr}.ou-lp .links{display:none}.ou-lp .c1{left:-6px}.ou-lp .c2{right:-6px}.ou-lp .foot-links{justify-content:flex-start}}
@media(max-width:680px){.ou-lp .plans{grid-template-columns:1fr}}
@media(max-width:560px){.ou-lp .feats,.ou-lp .steps{grid-template-columns:1fr}.ou-lp section{padding:56px 0}.ou-lp .stats{padding:30px 20px}.ou-lp .navbtns .btn{padding:9px 14px;font-size:13px}.ou-lp .navbtns .btn .i{display:none}}
@media(prefers-reduced-motion:reduce){.ou-lp *{animation:none!important;transition:none!important}.ou-lp .rv{opacity:1;transform:none}}
`;

export default function LandingPage({ onNavigate }: LandingPageProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [formStatus, setFormStatus] = useState(
    `Submitting opens WhatsApp with your details for ${SALES_CONTACT.name.split(' ')[0]}.`
  );

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const elements = Array.from(root.querySelectorAll('.rv'));
    if (typeof IntersectionObserver === 'undefined') {
      elements.forEach((el) => el.classList.add('in'));
      return;
    }

    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('in');
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12 }
    );

    elements.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  const handleLeadSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const text =
      `Hi ${SALES_CONTACT.name.split(' ')[0]}, I\u2019d like an ${BUSINESS_INFO.brandName} demo.\n` +
      `Name: ${String(d.get('name') || '')}\n` +
      `Phone: ${String(d.get('phone') || '')}\n` +
      `Business: ${String(d.get('biz') || '-')} (${String(d.get('type') || '')})\n` +
      String(d.get('msg') || '');

    window.open(
      `https://wa.me/${SALES_CONTACT.whatsappNumber}?text=${encodeURIComponent(text)}`,
      '_blank',
      'noopener,noreferrer'
    );
    setFormStatus('Thanks! We\u2019ll call you shortly.');
  };

  return (
    <div ref={rootRef} className="ou-lp">
      <style>{LANDING_CSS}</style>

      {/* SVG Icon Sprite */}
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
        <defs>
          <symbol id="i-user" viewBox="0 0 24 24">
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
            <circle cx="12" cy="7" r="4" />
          </symbol>
          <symbol id="i-phone" viewBox="0 0 24 24">
            <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" />
          </symbol>
          <symbol id="i-chat" viewBox="0 0 24 24">
            <path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 20.5l1.6-5.4A8.5 8.5 0 1 1 21 11.5z" />
          </symbol>
          <symbol id="i-qr" viewBox="0 0 24 24">
            <rect x="3" y="3" width="7" height="7" rx="1" />
            <rect x="14" y="3" width="7" height="7" rx="1" />
            <rect x="3" y="14" width="7" height="7" rx="1" />
            <path d="M14 14h3v3h-3zM20 14v.01M14 20h3M20 17v4" />
          </symbol>
          <symbol id="i-chef" viewBox="0 0 24 24">
            <path d="M6 14A4 4 0 1 1 8 6.2a4 4 0 0 1 8 0A4 4 0 1 1 18 14v6H6zM6 17h12" />
          </symbol>
          <symbol id="i-bill" viewBox="0 0 24 24">
            <path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6" />
          </symbol>
          <symbol id="i-card" viewBox="0 0 24 24">
            <rect x="2" y="5" width="20" height="14" rx="2" />
            <path d="M2 10h20M6 15h4" />
          </symbol>
          <symbol id="i-box" viewBox="0 0 24 24">
            <path d="M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8" />
          </symbol>
          <symbol id="i-chart" viewBox="0 0 24 24">
            <path d="M3 3v18h18M7 15l4-4 3 3 5-6" />
          </symbol>
          <symbol id="i-bell" viewBox="0 0 24 24">
            <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10 21a2 2 0 0 0 4 0" />
          </symbol>
          <symbol id="i-check" viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="9" />
            <path d="M8 12l3 3 5-6" />
          </symbol>
          <symbol id="i-utensils" viewBox="0 0 24 24">
            <path d="M7 3v8a2 2 0 0 0 4 0V3M9 3v18M17 3c-2 2-3 5-3 8h3v10" />
          </symbol>
          <symbol id="i-cup" viewBox="0 0 24 24">
            <path d="M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10h2a2 2 0 0 1 0 4h-2M7 3v2M11 3v2" />
          </symbol>
          <symbol id="i-wine" viewBox="0 0 24 24">
            <path d="M8 3h8l-1 7a3 3 0 0 1-6 0zM12 13v8M8 21h8" />
          </symbol>
          <symbol id="i-music" viewBox="0 0 24 24">
            <path d="M9 18V5l11-2v13" />
            <circle cx="6" cy="18" r="3" />
            <circle cx="17" cy="16" r="3" />
          </symbol>
          <symbol id="i-cloud" viewBox="0 0 24 24">
            <path d="M7 18a4 4 0 0 1-.5-8A6 6 0 0 1 18 9a4.5 4.5 0 0 1 0 9z" />
          </symbol>
          <symbol id="i-hotel" viewBox="0 0 24 24">
            <rect x="4" y="3" width="16" height="18" rx="1" />
            <path d="M9 7h2M13 7h2M9 11h2M13 11h2M10 21v-4h4v4" />
          </symbol>
        </defs>
      </svg>

      {/* Top Navigation */}
      <nav>
        <div className="wrap">
          <button type="button" className="logo" onClick={() => onNavigate('/')}>
            {BUSINESS_INFO.brandName}
            <b>.</b>
          </button>

          <div className="links">
            <a href="#features">Features</a>
            <a href="#how">How it works</a>
            <a href="#pricing">Pricing</a>
            <a href="#for">Who it's for</a>
            <a href="#contact">Contact</a>
          </div>

          <div className="navbtns">
            <button type="button" className="btn ghost" onClick={() => onNavigate('/login')}>
              <svg className="i">
                <use href="#i-user" />
              </svg>
              Vendor Login
            </button>
            <a className="btn" href="#contact">
              Book a demo
            </a>
          </div>
        </div>
      </nav>

      {/* Hero */}
      <header className="hero" id="top">
        <div className="wrap grid2">
          <div>
            <span className="pill">
              <svg className="i">
                <use href="#i-utensils" />
              </svg>
              Built for restaurants, cafés & bars
            </span>
            <h1>
              Run your entire restaurant from <em>one smart screen.</em>
            </h1>
            <p className="lead">
              Orders, kitchen, billing, inventory and payments — all in sync.{' '}
              {BUSINESS_INFO.brandName} helps you serve faster, waste less and grow sales.
            </p>
            <div className="cta">
              <a className="btn" href="#contact">
                Get a free demo →
              </a>
              <button type="button" className="btn ghost" onClick={() => onNavigate('/login')}>
                <svg className="i">
                  <use href="#i-user" />
                </svg>
                Login as Vendor
              </button>
              <button type="button" className="btn ghost" onClick={() => onNavigate('/scan')}>
                <svg className="i">
                  <use href="#i-qr" />
                </svg>
                Scan Table QR
              </button>
            </div>
            <div className="trust">
              <span>Setup in days</span>
              <span>UPI & card payments</span>
              <span>Works on any device</span>
            </div>
          </div>

          <div style={{ position: 'relative' }}>
            <div className="mock" aria-hidden="true">
              <div className="bar">
                <i />
                <i />
                <i />
              </div>
              <div className="kpis">
                <div className="kpi">
                  <small>Today's sales</small>
                  <b>₹48,250</b>
                </div>
                <div className="kpi">
                  <small>Live orders</small>
                  <b>23</b>
                </div>
                <div className="kpi">
                  <small>vs yesterday</small>
                  <b className="up">+18%</b>
                </div>
              </div>
              <div className="chart">
                <svg viewBox="0 0 300 90" width="100%" role="img" aria-label="Sales trend">
                  <defs>
                    <linearGradient id="ou-sales-grad" x1="0" x2="0" y1="0" y2="1">
                      <stop offset="0" stopColor="#eba93a" stopOpacity=".35" />
                      <stop offset="1" stopColor="#eba93a" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <path
                    d="M0 70 C30 60 50 75 80 50 S130 55 160 35 S220 45 250 20 L300 12 V90 H0Z"
                    fill="url(#ou-sales-grad)"
                  />
                  <path
                    d="M0 70 C30 60 50 75 80 50 S130 55 160 35 S220 45 250 20 L300 12"
                    fill="none"
                    stroke="#eba93a"
                    strokeWidth="3"
                    strokeLinecap="round"
                  />
                </svg>
              </div>
              <div className="tickets">
                <div className="tk n">
                  <b>Table 5 · New</b>2× Paneer Tikka
                </div>
                <div className="tk">
                  <b>Table 2 · Cooking</b>Veg Biryani
                </div>
                <div className="tk">
                  <b>Bar · Ready</b>Mojito ×3
                </div>
              </div>
            </div>
            <div className="chip c1">
              <svg className="i">
                <use href="#i-bell" />
              </svg>
              Order sent to kitchen
            </div>
            <div className="chip c2">
              <svg className="i">
                <use href="#i-check" />
              </svg>
              Paid via UPI
            </div>
          </div>
        </div>
      </header>

      {/* Features */}
      <section id="features">
        <div className="wrap">
          <div className="rv">
            <span className="eyebrow">Features</span>
            <h2>
              Everything your floor needs.
              <br />
              Nothing it doesn't.
            </h2>
            <p className="sub">
              One platform that replaces notebooks, scattered apps and guesswork.
            </p>
          </div>
          <div className="feats">
            <div className="f rv">
              <div className="ic">
                <svg className="i">
                  <use href="#i-qr" />
                </svg>
              </div>
              <h3>QR & table ordering</h3>
              <p>Guests scan, browse the menu and order. Fewer errors, faster turns.</p>
            </div>
            <div className="f rv">
              <div className="ic">
                <svg className="i">
                  <use href="#i-chef" />
                </svg>
              </div>
              <h3>Kitchen display</h3>
              <p>Orders land instantly on the kitchen and bar screens with live status.</p>
            </div>
            <div className="f rv">
              <div className="ic">
                <svg className="i">
                  <use href="#i-bill" />
                </svg>
              </div>
              <h3>Smart billing</h3>
              <p>Fast counter POS, discounts, packing charges and daily Galla reconciliation.</p>
            </div>
            <div className="f rv">
              <div className="ic">
                <svg className="i">
                  <use href="#i-card" />
                </svg>
              </div>
              <h3>Online payments</h3>
              <p>UPI, cards and wallets at the table, with automatic reconciliation.</p>
            </div>
            <div className="f rv">
              <div className="ic">
                <svg className="i">
                  <use href="#i-box" />
                </svg>
              </div>
              <h3>Inventory control</h3>
              <p>Track stock and low-stock alerts for kitchen and bar, so nothing runs out.</p>
            </div>
            <div className="f rv">
              <div className="ic">
                <svg className="i">
                  <use href="#i-chart" />
                </svg>
              </div>
              <h3>Reports & insights</h3>
              <p>Best sellers, peak hours and outlet-wise sales in one clean dashboard.</p>
            </div>
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section className="alt" id="how">
        <div className="wrap">
          <div className="rv">
            <span className="eyebrow">How it works</span>
            <h2>Live in four simple steps</h2>
          </div>
          <div className="steps">
            <div className="st rv">
              <h3>Share your menu</h3>
              <p>We set up your items, prices and tables.</p>
            </div>
            <div className="st rv">
              <h3>Guests order</h3>
              <p>Via QR code or your staff's counter POS.</p>
            </div>
            <div className="st rv">
              <h3>Kitchen delivers</h3>
              <p>Real-time tickets for kitchen and bar.</p>
            </div>
            <div className="st rv">
              <h3>Bill & grow</h3>
              <p>Instant billing and reports to guide decisions.</p>
            </div>
          </div>
          <div className="stats rv">
            <div>
              <b>2×</b>
              <span>faster order flow</span>
            </div>
            <div>
              <b>0</b>
              <span>missed orders</span>
            </div>
            <div>
              <b>1</b>
              <span>dashboard for all outlets</span>
            </div>
            <div>
              <b>24/7</b>
              <span>support on call</span>
            </div>
          </div>
        </div>
      </section>

      {/* Transparent INR Pricing (Added for Razorpay KYC) */}
      <section id="pricing">
        <div className="wrap">
          <div className="rv">
            <span className="eyebrow">Pricing</span>
            <h2>Simple monthly plans. Zero order commissions.</h2>
            <p className="sub">
              Direct settlements to your own merchant account. Start small and upgrade anytime.
            </p>
          </div>
          <div className="plans">
            <div className="plan rv">
              <div>
                <span className="plan-tag">Starter</span>
                <div className="price">
                  ₹499 <span>/ month</span>
                </div>
                <p className="note">Best for food stalls, tea bars & small cafés</p>
                <ul className="plan-list">
                  <li>Unlimited QR menu scans & printable table standees</li>
                  <li>Live kitchen queue with instant audio order alerts</li>
                  <li>Counter POS & daily Cash vs. UPI Galla summary</li>
                  <li>Walk-in UPI & cash checkout</li>
                </ul>
              </div>
              <button
                type="button"
                className="btn ghost"
                style={{ justifyContent: 'center' }}
                onClick={() => onNavigate('/login')}
              >
                Start with Starter
              </button>
            </div>

            <div className="plan pop rv">
              <div>
                <span className="plan-tag">Growth Café · Most Popular</span>
                <div className="price">
                  ₹999 <span>/ month</span>
                </div>
                <p className="note">Best for busy cafés, restaurants & multi-table outlets</p>
                <ul className="plan-list">
                  <li>Everything in Starter</li>
                  <li>Razorpay online UPI, card & wallet checkout</li>
                  <li>Recipe-linked pantry inventory & restock alerts</li>
                  <li>Promo codes, custom branding studio & sales analytics</li>
                </ul>
              </div>
              <button
                type="button"
                className="btn"
                style={{ justifyContent: 'center' }}
                onClick={() => onNavigate('/login')}
              >
                Start with Growth Café →
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Who It's For */}
      <section className="alt" id="for">
        <div className="wrap">
          <div className="rv">
            <span className="eyebrow">Who it's for</span>
            <h2>Made for every kind of hospitality business</h2>
          </div>
          <div className="seg rv">
            <span>
              <svg className="i">
                <use href="#i-utensils" />
              </svg>
              Restaurants
            </span>
            <span>
              <svg className="i">
                <use href="#i-cup" />
              </svg>
              Cafés
            </span>
            <span>
              <svg className="i">
                <use href="#i-wine" />
              </svg>
              Bars & lounges
            </span>
            <span>
              <svg className="i">
                <use href="#i-music" />
              </svg>
              Clubs
            </span>
            <span>
              <svg className="i">
                <use href="#i-cloud" />
              </svg>
              Cloud kitchens
            </span>
            <span>
              <svg className="i">
                <use href="#i-hotel" />
              </svg>
              Hotels
            </span>
          </div>
        </div>
      </section>

      {/* Contact */}
      <section id="contact">
        <div className="wrap contact">
          <div className="rv">
            <span className="eyebrow">Contact us</span>
            <h2>Let's get your outlet on {BUSINESS_INFO.brandName}</h2>
            <p className="sub">
              Tell us about your business and we'll call you back with a free demo.
            </p>
            <div className="card" style={{ marginTop: 26 }}>
              <div className="person">
                <div className="av">{SALES_CONTACT.initials}</div>
                <div>
                  <b style={{ fontSize: 18 }}>{SALES_CONTACT.name}</b>
                  <br />
                  <span className="note">{SALES_CONTACT.role}</span>
                </div>
              </div>
              <a className="phone" href={`tel:${SALES_CONTACT.phoneHref}`}>
                {SALES_CONTACT.phoneDisplay}
              </a>
              <div className="cta" style={{ marginTop: 20 }}>
                <a className="btn" href={`tel:${SALES_CONTACT.phoneHref}`}>
                  <svg className="i">
                    <use href="#i-phone" />
                  </svg>
                  Call now
                </a>
                <a
                  className="btn ghost"
                  href={`https://wa.me/${SALES_CONTACT.whatsappNumber}?text=${encodeURIComponent(
                    `Hi ${SALES_CONTACT.name.split(' ')[0]}, I'd like an ${BUSINESS_INFO.brandName} demo`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <svg className="i">
                    <use href="#i-chat" />
                  </svg>
                  WhatsApp
                </a>
              </div>
            </div>
          </div>

          <div className="card rv">
            <form onSubmit={handleLeadSubmit}>
              <input name="name" placeholder="Your name" required autoComplete="name" />
              <input name="phone" type="tel" placeholder="Phone number" required autoComplete="tel" />
              <input name="biz" placeholder="Café / restaurant / business name" />
              <select name="type" defaultValue="Café">
                <option>Café</option>
                <option>Restaurant</option>
                <option>Bar / Lounge</option>
                <option>Club</option>
                <option>Cloud kitchen</option>
                <option>Other</option>
              </select>
              <textarea
                name="msg"
                rows={3}
                placeholder="Anything you'd like us to know? (optional)"
              />
              <button className="btn" type="submit" style={{ justifyContent: 'center' }}>
                Request free demo →
              </button>
              <p className="note">{formStatus}</p>
            </form>
          </div>
        </div>
      </section>

      {/* Footer with Mandatory Razorpay Policy & Business Details */}
      <footer>
        <div className="wrap foot-grid">
          <div>
            <div>
              <b style={{ color: 'var(--ink)' }}>{BUSINESS_INFO.brandName}</b> — QR Ordering &
              POS Management
            </div>
            <div className="foot-meta">
              {BUSINESS_INFO.legalEntity} · {BUSINESS_INFO.registeredAddress}
              <br />
              Support: {BUSINESS_INFO.supportEmail} · {BUSINESS_INFO.supportPhone} · Sales:{' '}
              {SALES_CONTACT.name} ({SALES_CONTACT.phoneDisplay})
            </div>
          </div>

          <div className="foot-links">
            <button type="button" onClick={() => onNavigate('/privacy')}>
              Privacy Policy
            </button>
            <button type="button" onClick={() => onNavigate('/terms')}>
              Terms & Conditions
            </button>
            <button type="button" onClick={() => onNavigate('/refund')}>
              Cancellation & Refunds
            </button>
            <button type="button" onClick={() => onNavigate('/shipping')}>
              Delivery Policy
            </button>
            <button type="button" onClick={() => onNavigate('/contact')}>
              Contact Us
            </button>
          </div>
        </div>
      </footer>

      {/* Floating WhatsApp Button */}
      <a
        className="wa"
        href={`https://wa.me/${SALES_CONTACT.whatsappNumber}`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Chat on WhatsApp"
      >
        <svg className="i">
          <use href="#i-chat" />
        </svg>
      </a>
    </div>
  );
}