import { useEffect, useRef, useState, type FormEvent } from 'react';
import { BUSINESS_INFO } from './LegalPages';
import OrderUstaadLogo from './OrderUstaadLogo';
import { normalizeIndianMobile } from '../utils/validation';

// finalX (OU-24): PROPOSED plan split — Gaurav to confirm features before launch.
const PRICING = [
  { name: 'Starter', price: 299, features: ['QR menu & ordering', 'Counter POS & kitchen screen', 'Voice alerts for new & ready orders', 'Galla / cash book & day close', 'UPI direct to your bank'] },
  { name: 'Pro', price: 499, features: ['Everything in Starter', 'Sales analytics & Excel export', 'Offers & promo codes', 'Stock & recipe tracking', 'Table check-in reminders'] },
];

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
.ou-lp{color-scheme:dark;--bg:#121110;--bg2:#1C1A18;--ink:#F5F0E8;--mut:#B3AA9C;--accent:#E5B35C;--accent2:#F2C878;--card:#1C1A18;--line:#3A352E;--dark:#0C0B0A;min-height:100vh;background:var(--bg);color:var(--ink);font-family:'Plus Jakarta Sans',system-ui,-apple-system,'Segoe UI',sans-serif;line-height:1.55;overflow-x:clip;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}
.ou-lp *,.ou-lp *::before,.ou-lp *::after{box-sizing:border-box}
.ou-lp h1,.ou-lp h2,.ou-lp h3,.ou-lp p,.ou-lp ul{margin:0}
.ou-lp a{color:inherit;text-decoration:none}
.ou-lp .wrap{max-width:1120px;margin:0 auto;padding:0 20px}
.ou-lp nav{position:sticky;top:env(safe-area-inset-top,0px);z-index:20;background:color-mix(in srgb,var(--bg) 85%,transparent);backdrop-filter:blur(12px);border-bottom:1px solid var(--line)}
.ou-lp nav .wrap{display:flex;align-items:center;justify-content:space-between;height:64px;gap:12px}
.ou-lp .logo{font-weight:800;font-size:22px;letter-spacing:-.5px;background:none;border:0;color:var(--ink);cursor:pointer;padding:0;font-family:inherit}.ou-lp .logo b{color:var(--accent)}
.ou-lp .links{display:flex;align-items:center;gap:8px;font-size:14px;font-weight:500;color:var(--mut)}
.ou-lp .links a:hover,.ou-lp .links button:hover{color:var(--accent)}
.ou-lp .links button,.ou-lp .links a{background:none;border:0;color:inherit;font:inherit;cursor:pointer;padding:0 10px;min-height:44px;display:inline-flex;align-items:center;border-radius:10px}
.ou-lp .btn{display:inline-flex;align-items:center;gap:8px;background:var(--accent);color:#1A1206;padding:12px 22px;border-radius:999px;font-weight:700;font-size:15px;border:0;cursor:pointer;box-shadow:0 8px 24px -8px var(--accent);transition:.2s;font-family:inherit}
.ou-lp .btn:hover{transform:translateY(-2px);background:#D4A24B}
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
.ou-lp .mock{position:relative;background:var(--card);border:1px solid var(--line);border-radius:22px;padding:16px;box-shadow:0 40px 80px -30px rgba(229,179,92,.35)}
.ou-lp .bar{display:flex;gap:6px;margin-bottom:12px}.ou-lp .bar i{width:10px;height:10px;border-radius:50%;background:var(--line);display:block}.ou-lp .bar i:first-child{background:var(--accent)}
.ou-lp .kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.ou-lp .kpi{background:var(--bg2);border-radius:14px;padding:12px}.ou-lp .kpi small{color:var(--mut);font-size:11px}.ou-lp .kpi b{display:block;font-size:20px}
.ou-lp .kpi b.up{color:#5CC97B}
.ou-lp .chart{margin:12px 0;background:var(--bg2);border-radius:14px;padding:10px}
.ou-lp .tickets{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.ou-lp .tk{border-radius:12px;padding:10px;font-size:12px;border:1px dashed var(--line)}
.ou-lp .tk b{display:block;font-size:13px}.ou-lp .tk.n{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 8%,transparent)}
.ou-lp .chip{position:absolute;background:#26231F;border:1px solid var(--line);color:#fff;font-size:12px;font-weight:700;padding:9px 14px;border-radius:12px;box-shadow:0 12px 30px -8px rgba(0,0,0,.5);display:flex;align-items:center;gap:8px}
.ou-lp .c1{left:-22px;top:46%}.ou-lp .c2{right:-14px;bottom:-16px;background:var(--accent);color:#1A1206}
.ou-lp section{padding:80px 0}
.ou-lp .alt{background:var(--bg2)}
.ou-lp .eyebrow{color:var(--accent);font-weight:800;font-size:13px;letter-spacing:.14em;text-transform:uppercase;display:block}
.ou-lp h2{font-size:clamp(28px,4vw,42px);letter-spacing:-1.2px;line-height:1.1;margin:10px 0 14px;font-weight:800}
.ou-lp .sub{color:var(--mut);max-width:600px}
.ou-lp .feats{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;margin-top:40px}
.ou-lp .f{background:var(--card);border:1px solid var(--line);border-radius:20px;padding:26px;transition:.25s}
.ou-lp .f:hover{transform:translateY(-6px);border-color:var(--accent);box-shadow:0 24px 40px -24px rgba(229,179,92,.45)}
.ou-lp .ic{width:48px;height:48px;border-radius:12px;border:1px solid color-mix(in srgb,var(--accent) 25%,transparent);background:color-mix(in srgb,var(--accent) 12%,transparent);display:grid;place-items:center;margin-bottom:16px}
.ou-lp .f h3{font-size:18px;margin-bottom:6px;font-weight:700}.ou-lp .f p{color:var(--mut);font-size:15px}
.ou-lp .shot{display:grid;grid-template-columns:1.55fr 1fr;gap:36px;margin-top:40px;align-items:center}
.ou-lp .frame{margin:0;border:1px solid var(--line);border-radius:18px;overflow:hidden;background:#0C0B0A;box-shadow:0 30px 60px -30px rgba(0,0,0,.6)}
.ou-lp .frame-img{position:relative}.ou-lp .frame img{display:block;width:100%;height:auto}
.ou-lp .frame figcaption{font-size:12px;color:var(--mut);padding:10px 14px;border-top:1px solid var(--line)}
.ou-lp .dot{position:absolute;width:30px;height:30px;margin:-15px 0 0 -15px;border-radius:50%;background:var(--accent);color:#1A1206;font-weight:800;font-size:14px;display:grid;place-items:center;box-shadow:0 0 0 4px rgba(18,17,16,.7)}
.ou-lp .callouts{list-style:none;margin:0;padding:0;counter-reset:c;display:flex;flex-direction:column;gap:22px}
.ou-lp .callouts li{position:relative;padding-left:46px}
.ou-lp .callouts li::before{counter-increment:c;content:counter(c);position:absolute;left:0;top:0;width:30px;height:30px;border-radius:50%;border:1.5px solid var(--accent);color:var(--accent);font-weight:800;display:grid;place-items:center;font-size:14px}
.ou-lp .callouts li:nth-child(-n+2)::before{background:var(--accent);color:#1A1206}
.ou-lp .callouts b{display:block;font-size:17px;margin-bottom:2px}.ou-lp .callouts p{color:var(--mut);font-size:15px;margin:0}
.ou-lp .also{margin:36px 0 0;display:grid;grid-template-columns:repeat(3,1fr);gap:12px 28px;color:var(--mut);font-size:15px;list-style:none;padding:0}
.ou-lp .also li::before{content:"✓ ";color:var(--accent);font-weight:800}
@media(max-width:900px){.ou-lp .shot{grid-template-columns:1fr}.ou-lp .also{grid-template-columns:1fr}}
.ou-lp .steps{display:grid;grid-template-columns:repeat(4,1fr);gap:18px;margin-top:40px;counter-reset:s}
.ou-lp .st{position:relative;padding:24px;border-radius:20px;background:var(--card);border:1px solid var(--line)}
.ou-lp .st::before{counter-increment:s;content:"0" counter(s);font-size:38px;font-weight:800;color:var(--accent);opacity:.9;display:block;margin-bottom:6px}
.ou-lp .st h3{font-size:18px;margin-bottom:6px;font-weight:700}
.ou-lp .st p{color:var(--mut);font-size:14px}
.ou-lp .stats{border:1px solid var(--line);background:var(--dark);color:#fff;border-radius:28px;padding:44px;display:grid;grid-template-columns:repeat(4,1fr);gap:20px;text-align:center;background-image:radial-gradient(60% 120% at 100% 0,rgba(229,179,92,.45),transparent);margin-top:44px}
.ou-lp .stats b{font-size:40px;display:block;letter-spacing:-1px}.ou-lp .stats span{color:#C7BFB2;font-size:14px}
.ou-lp .seg{display:flex;gap:10px;flex-wrap:wrap;margin-top:28px}
.ou-lp .seg span{display:inline-flex;align-items:center;gap:8px;padding:10px 18px;border-radius:999px;border:1.5px solid var(--line);font-weight:600;font-size:14px;background:var(--card);transition:.2s}
.ou-lp .seg span:hover{border-color:var(--accent);color:var(--accent)}
.ou-lp .contact{display:grid;grid-template-columns:1fr 1fr;gap:34px;align-items:start}
.ou-lp .card{background:var(--card);border:1px solid var(--line);border-radius:24px;padding:30px}
.ou-lp .person{display:flex;gap:14px;align-items:center;margin:0 0 22px}
.ou-lp .av{width:56px;height:56px;border-radius:50%;background:linear-gradient(135deg,var(--accent),var(--accent2));color:#1A1206;display:grid;place-items:center;font-weight:800;font-size:20px;flex:none}
.ou-lp .phone{font-size:26px;font-weight:800;letter-spacing:-.5px;display:inline-block}
.ou-lp form{display:grid;gap:12px}
.ou-lp input,.ou-lp select,.ou-lp textarea{width:100%;padding:14px 16px;border-radius:14px;border:1.5px solid var(--line);background:var(--bg);color:var(--ink);font:inherit;font-size:15px}
.ou-lp input:focus,.ou-lp select:focus,.ou-lp textarea:focus{outline:0;border-color:var(--accent);box-shadow:0 0 0 4px color-mix(in srgb,var(--accent) 15%,transparent)}
.ou-lp .note{font-size:12px;color:var(--mut)}
.ou-lp footer{border-top:1px solid var(--line);padding:38px 0 44px;color:var(--mut);font-size:14px;background:var(--dark)}
.ou-lp .foot-grid{display:grid;grid-template-columns:1.2fr 1fr;gap:24px;align-items:start}
.ou-lp .foot-links{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:14px 20px}
.ou-lp .foot-links button{background:none;border:0;color:var(--ink);font:inherit;font-size:14px;font-weight:600;cursor:pointer;padding:10px 4px;min-height:44px;transition:.15s}
.ou-lp .plans{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:24px}
.ou-lp .plan{border:1px solid var(--line, #E7DED0);border-radius:18px;padding:22px;background:var(--card, #fff)}
.ou-lp .plan b.price{font-size:34px;font-weight:800;display:block;margin:6px 0}
.ou-lp .plan ul{margin:12px 0 0;padding-left:18px;line-height:1.8;font-size:14px}
@media(max-width:700px){.ou-lp .plans{grid-template-columns:1fr}.ou-lp .wa{width:48px;height:48px;bottom:calc(84px + env(safe-area-inset-bottom,0px))}}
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
@media(max-width:560px){.ou-lp .feats,.ou-lp .steps{grid-template-columns:1fr}.ou-lp section{padding:56px 0}.ou-lp .stats{padding:30px 20px}.ou-lp .navbtns .btn{padding:9px 14px;font-size:13px}.ou-lp .navbtns .btn .i{display:none}}
.ou-lp .menubtn{display:none;background:none;border:1.5px solid var(--line);color:var(--ink);width:44px;height:44px;border-radius:12px;cursor:pointer;place-items:center;font-size:20px}
.ou-lp .mlinks{display:none}
.ou-lp .mlinks a{display:flex;align-items:center;min-height:48px;padding:0 20px;border-top:1px solid var(--line);font-weight:600}
.ou-lp .loginlink{display:none;align-items:center;min-height:44px;padding:0 6px;font-weight:700;font-size:14px;background:none;border:0;color:var(--ink);cursor:pointer;font-family:inherit}
.ou-lp .stickybar{display:none}
.ou-lp label.fl{display:grid;gap:6px;font-size:13px;font-weight:700;color:var(--ink)}
.ou-lp .addnote{background:none;border:0;color:var(--accent);font:inherit;font-size:14px;font-weight:700;text-align:left;min-height:44px;cursor:pointer;padding:0}
.ou-lp .plan .btn{margin-top:16px;width:100%;justify-content:center}
.ou-lp .stats b{white-space:nowrap;font-size:clamp(26px,7.5vw,40px)}
.ou-lp .av{background:var(--accent)!important;color:#1A1206!important}
@media(max-width:700px){.ou-lp .navbtns .btn{display:none}.ou-lp .loginlink{display:inline-flex}.ou-lp .menubtn{display:grid}.ou-lp .mlinks.open{display:block;background:var(--bg)}
.ou-lp .stickybar{display:grid;grid-template-columns:1fr 1.4fr;gap:10px;position:fixed;left:0;right:0;bottom:0;z-index:25;padding:10px 14px calc(10px + env(safe-area-inset-bottom,0px));background:color-mix(in srgb,var(--bg) 92%,transparent);backdrop-filter:blur(10px);border-top:1px solid var(--line)}
.ou-lp .stickybar .btn{justify-content:center;padding:12px 10px;min-height:48px}
.ou-lp{padding-bottom:calc(72px + env(safe-area-inset-bottom,0px))}
.ou-lp .wa{bottom:calc(84px + env(safe-area-inset-bottom,0px))}.ou-lp .wa.hide{display:none}}
@media(prefers-reduced-motion:reduce){.ou-lp *{animation:none!important;transition:none!important}.ou-lp .rv{opacity:1;transform:none}}
`;

export default function LandingPage({ onNavigate }: LandingPageProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [plan, setPlan] = useState('');
  const [showNote, setShowNote] = useState(false);
  const [contactInView, setContactInView] = useState(false);
  const pickPlan = (name: string) => {
    setPlan(name);
    document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    window.setTimeout(() => (document.querySelector('.ou-lp form input[name="name"]') as HTMLInputElement | null)?.focus({ preventScroll: true }), 500);
  };
  useEffect(() => {
    // finalX (UX-06): hide the floating WhatsApp button while the contact section (which has its own WhatsApp button) is on screen
    const el = document.getElementById('contact');
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setContactInView(e.isIntersecting), { threshold: 0.05 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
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

  const [videoMuted, setVideoMuted] = useState(true);
  const videoRef = useRef<HTMLVideoElement>(null);

useEffect(() => {
  const vid = videoRef.current;
  if (!vid) return;
  vid.defaultMuted = true;
  vid.muted = true;
  vid.play().catch(() => {});
}, []);

const toggleVideoMute = () => {
  const nextMuted = !videoMuted;
  setVideoMuted(nextMuted);
  const vid = videoRef.current;
  if (vid) {
    vid.muted = nextMuted;
    vid.play().catch(() => {});
  }
};
  const handleLeadSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    // finalX (OU-22): only real Indian mobiles.
    const mobile = normalizeIndianMobile(String(d.get('phone') || ''));
    if (!mobile) {
      setFormStatus('Please enter a valid 10-digit mobile number (starts with 6–9).');
      return;
    }
    d.set('phone', mobile);
    const text =
      `Hi ${SALES_CONTACT.name.split(' ')[0]}, I\u2019d like an ${BUSINESS_INFO.brandName} demo.\n` +
      `Name: ${String(d.get('name') || '')}\n` +
      `Phone: ${mobile}\n` +
      `Business: ${String(d.get('biz') || '-')} (${String(d.get('type') || '')})\n` +
      (plan ? `Plan: ${plan}\n` : '') +
      String(d.get('msg') || '');
    // Open WhatsApp first, inside the tap, so the browser doesn't block the pop-up.
    window.open(
      `https://wa.me/${SALES_CONTACT.whatsappNumber}?text=${encodeURIComponent(text)}`,
      '_blank',
      'noopener,noreferrer'
    );
    // finalX (OU-27): also save the lead, so none are lost if WhatsApp isn't sent.
    // SERVER CHANGE NEEDED: POST /api/leads { name, phone, business, type, message }.
    let saved = false;
    try {
      const res = await fetch(`${import.meta.env.VITE_API_URL || 'https://pabee-backend-asia.onrender.com'}/api/leads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: String(d.get('name') || '').slice(0, 80),
          phone: mobile,
          business: String(d.get('biz') || '').slice(0, 120),
          type: String(d.get('type') || ''),
          plan: plan || undefined,
          message: String(d.get('msg') || '').slice(0, 1000),
          source: 'landing',
        }),
      });
      saved = res.ok;
    } catch { /* lead still went to WhatsApp */ }
    setFormStatus(saved
      ? `Thanks! Request received — we\u2019ll call ${mobile} within one working day.`
      : 'Thanks! Please press Send in WhatsApp so we get your request.');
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
        <button type="button" className="logo" onClick={() => onNavigate('/')} aria-label="OrderUstaad home">
  <OrderUstaadLogo variant="dark" size={30} />
</button>

          <div className="links">
            <a href="#features">Features</a>
            <a href="#how">How it works</a>
            <a href="#for">Who it's for</a>
            <a href="#pricing">Pricing</a>
            <a href="#contact">Contact</a>
          </div>

          <div className="navbtns">
            <button type="button" className="loginlink" onClick={() => onNavigate('/login')}>Login</button>
            <button type="button" className="menubtn" aria-label="Open menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}>{menuOpen ? '✕' : '☰'}</button>
            <button type="button" className="btn ghost" onClick={() => onNavigate('/login')}>
              <svg className="i">
                <use href="#i-user" />
              </svg>
              Vendor Login
            </button>
            <a className="btn" href="#contact">
              Book a free demo
            </a>
          </div>
        </div>
        <div className={`mlinks${menuOpen ? ' open' : ''}`} onClick={() => setMenuOpen(false)}>
          <a href="#features">Features</a>
          <a href="#how">How it works</a>
          <a href="#for">Who it's for</a>
          <a href="#pricing">Pricing</a>
          <a href="#contact">Contact</a>
        </div>
      </nav>

      {/* Hero */}
      <header className="hero" id="top">
        <div className="wrap grid2">
          <div>
            <span className="eyebrow" style={{ marginBottom: 14 }}>For QSRs, vada pav carts and chai counters</span>
            <h1>
              Billing, kitchen and galla, <em>on one phone.</em>
            </h1>
            <p className="lead">
              Customers scan your QR and order. Your staff bill at the counter, the kitchen sees every order, and at night you know
              exactly what should be in the galla. ₹299 a month, no commission.
            </p>
            <div className="cta">
              <a className="btn" href="#contact">
                Book a free demo →
              </a>
              <a className="btn ghost" href="#pricing">
                See pricing
              </a>
            </div>
            <div className="trust">
              <span>We set it up with you</span>
              <span>UPI straight to your bank</span>
              <span>Phone, tablet or laptop</span>
            </div>
          </div>

          <div style={{ position: 'relative' }}>
            <div
              style={{
                position: 'relative',
                borderRadius: 22,
                overflow: 'hidden',
                border: '1px solid var(--line)',
                background: '#0C0B0A',
                aspectRatio: '16 / 9',
                boxShadow: '0 40px 80px -30px rgba(229,179,92,.35)',
              }}
            >
              <video
  ref={videoRef}
  src="/hero-demo.mp4"
  autoPlay
  muted={videoMuted}
  loop
  playsInline
  preload="auto"
  onError={(e) => console.error('Hero video failed:', e.currentTarget.error)}
  style={{
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    transform: 'scale(1.08)',
    display: 'block',
  }}
/>
<button
  type="button"
  onClick={toggleVideoMute}
  aria-label={videoMuted ? 'Unmute brand video' : 'Mute brand video'}
  style={{
    position: 'absolute',
    right: 12,
    top: 12,
    padding: '6px 12px',
    borderRadius: 999,
    border: '1px solid rgba(255,255,255,.2)',
    background: 'rgba(13,28,19,.78)',
    color: '#f6f1e4',
    fontSize: 12,
    fontWeight: 700,
    cursor: 'pointer',
    backdropFilter: 'blur(6px)',
  }}
>
  {videoMuted ? '🔇 Sound' : '🔊 Sound'}
</button>
            </div>

          </div>
        </div>
      </header>

      {/* Features: one real screen with callouts (de-AI pass) */}
      <section id="features">
        <div className="wrap">
          <div className="rv">
            <span className="eyebrow">The counter screen</span>
            <h2>Ek screen. Billing, kitchen and galla.</h2>
            <p className="sub">This is the real app with a demo menu: what your cashier sees all day.</p>
          </div>
          <div className="shot rv">
            <figure className="frame">
              <div className="frame-img">
                <img src="/site/counter.jpg" width={1280} height={760} loading="lazy" alt="OrderUstaad counter screen: dish tiles on the left, the bill with Cash and UPI buttons on the right" />
                <span className="dot" style={{ left: '62%', top: '5%' }} aria-hidden="true">1</span>
                <span className="dot" style={{ left: '84%', top: '86%' }} aria-hidden="true">2</span>
              </div>
              <figcaption>Real screen from the app, demo menu (Ustaad Vada Pav)</figcaption>
            </figure>
            <ol className="callouts">
              <li><b>Tap it, type it or say it</b><p>Tap dishes, type a short code like VP, or say “Sunn Ustaad, do vada pav”.</p></li>
              <li><b>Cash or UPI in one tap</b><p>UPI goes straight to your bank account. No commission on any order.</p></li>
              <li><b>The kitchen gets every order</b><p>QR and counter orders both show on the kitchen screen, with a sound.</p></li>
              <li><b>Galla at night</b><p>At closing you see how much cash should be in the galla and how much came by UPI.</p></li>
            </ol>
          </div>
          <ul className="also rv">
            <li>Customers order from the table QR</li>
            <li>Menu set up from a photo of your board</li>
            <li>Staff PINs; every cancel and discount saved with a name</li>
            <li>GST bills and a monthly file for your CA</li>
            <li>Keeps billing when the internet drops</li>
            <li>Low-stock alerts for your raw items</li>
          </ul>
        </div>
      </section>

      {/* How It Works */}
      <section className="alt" id="how">
        <div className="wrap">
          <div className="rv">
            <span className="eyebrow">How it works</span>
            <h2>How your stall goes live</h2>
          </div>
          <div className="steps">
            <div className="st rv">
              <h3>Send us your menu</h3>
              <p>A photo of your menu board is enough. We set up dishes, prices and tables with you.</p>
            </div>
            <div className="st rv">
              <h3>Stick the QR</h3>
              <p>Print the table QR from the app and put it on tables or at the counter.</p>
            </div>
            <div className="st rv">
              <h3>Take orders</h3>
              <p>Customers scan and order, staff bill at the counter, and the kitchen sees both.</p>
            </div>
            <div className="st rv">
              <h3>Close the galla</h3>
              <p>At night, count the cash and match it with the day’s cash and UPI sales.</p>
            </div>
          </div>
        </div>
      </section>

      {/* Who It's For */}
      <section id="for">
        <div className="wrap">
          <div className="rv">
            <span className="eyebrow">Who it's for</span>
            <h2>Made for quick-service restaurants and food stalls</h2>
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
                <use href="#i-utensils" />
              </svg>
              Food stalls & street food
            </span>
            <span>
              <svg className="i">
                <use href="#i-cup" />
              </svg>
              Chai & snack counters
            </span>
            <span>
              <svg className="i">
                <use href="#i-cloud" />
              </svg>
              Cloud kitchens
            </span>
          </div>
        </div>
      </section>

      {/* finalX (OU-24): pricing on the site */}
      <section id="pricing">
        <div className="wrap">
          <div className="rv">
            <span className="eyebrow">Pricing</span>
            <h2>Simple monthly plans. No commission.</h2>
          </div>
          <div className="plans rv">
            {PRICING.map((p) => (
              <div className="plan" key={p.name}>
                <span className="eyebrow">{p.name}</span>
                <b className="price">₹{p.price}<span style={{ fontSize: 15, fontWeight: 600 }}> / month</span></b>
                <ul>{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
                <button type="button" className={`btn${p.name === 'Pro' ? '' : ' ghost'}`} onClick={() => pickPlan(p.name)}>Start with {p.name}</button>
              </div>
            ))}
          </div>
          <p className="note" style={{ marginTop: 12 }}>One restaurant per account. Prices exclude GST. Payment gateway fees (if you use Razorpay) are charged by Razorpay.</p>
        </div>
      </section>

      {/* Contact */}
      <section className="alt" id="contact">
        <div className="wrap contact">
          <div className="rv">
            <span className="eyebrow">Contact us</span>
            <h2>Let's get your outlet on {BUSINESS_INFO.brandName}</h2>
            <p className="sub">
              Tell us about your business and we'll call you back to book your free demo.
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
              {plan && <p className="note" data-testid="picked-plan">Plan: <b style={{ color: 'var(--ink)' }}>{plan}</b> · <button type="button" className="addnote" style={{ minHeight: 0, fontSize: 12 }} onClick={() => setPlan('')}>change</button></p>}
              <label className="fl" htmlFor="lf-name">Your name
                <input id="lf-name" name="name" required autoComplete="name" />
              </label>
              <label className="fl" htmlFor="lf-phone">Mobile number
                <input id="lf-phone" name="phone" type="tel" inputMode="numeric" placeholder="10 digits" required autoComplete="tel" maxLength={16} />
              </label>
              <label className="fl" htmlFor="lf-biz">Stall / restaurant name
                <input id="lf-biz" name="biz" autoComplete="organization" />
              </label>
              <label className="fl" htmlFor="lf-type">Type of business
              <select id="lf-type" name="type" defaultValue="QSR / quick-service restaurant">
                <option>QSR / quick-service restaurant</option>
                <option>Food stall / street food</option>
                <option>Café</option>
                <option>Restaurant</option>
                <option>Cloud kitchen</option>
                <option>Other</option>
              </select>
              </label>
              {showNote ? (
                <label className="fl" htmlFor="lf-msg">Note (optional)
                  <textarea id="lf-msg" name="msg" rows={3} />
                </label>
              ) : (
                <button type="button" className="addnote" onClick={() => setShowNote(true)}>+ Add a note</button>
              )}
              <button className="btn" type="submit" style={{ justifyContent: 'center' }}>
                Book a free demo →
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
  <OrderUstaadLogo variant="dark" size={26} />
  <span>— QR Ordering & POS Management</span>
</div>
            <div className="foot-meta">
              {BUSINESS_INFO.legalEntity}{BUSINESS_INFO.registeredAddress ? ` · ${BUSINESS_INFO.registeredAddress}` : ''}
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
      <div className="stickybar" data-testid="sticky-bar">
        <a className="btn ghost" href="#pricing">Pricing</a>
        <a className="btn" href="#contact">Book a free demo</a>
      </div>
      <a
        className={`wa${contactInView ? ' hide' : ''}`}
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