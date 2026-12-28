// finalX — voice billing bar for the counter.
// Mode 1 (default, as asked): always listening, acts ONLY after "Sunn Ustaad, …".
// Mode 2 (expert option for very noisy stalls): hold the mic button while speaking.
// Voice can add/remove items, set parcel, open the bill, mark a token ready (same unpaid check),
// but it can NEVER take or mark a payment.
import { Keyboard, Mic, SlidersHorizontal } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { confirmationText, normalise, parseVoiceCommand, type VoiceAction, type VoiceMenuItem } from '../utils/voiceCommand';
import { speechSupported, useWakeListener } from '../utils/useWakeListener';
import { logAction, readJSON, writeJSON } from '../utils/ylistCore';

interface MenuLike extends VoiceMenuItem { voiceAliases?: string[] }
interface CartLine { id: string; name: string; price: number; qty: number; veg?: boolean }

interface Props {
  vendorId: string;
  menu: MenuLike[];
  getCart: () => CartLine[];
  setCartAll: (c: CartLine[]) => void;
  add: (itemId: string, qty: number) => void;
  remove: (itemId: string, qty: number) => void;
  setParcel: (on: boolean) => void;
  getParcel: () => boolean;
  onBill: () => void;
  onClear: () => void;
  onReady: (token: number) => Promise<string>;
  onRepeat: () => boolean;
}

type Lang = 'en-IN' | 'hi-IN' | 'mr-IN';
const SETTINGS_KEY = (v: string) => `ou_voice_${v}`;
const ALIAS_KEY = (v: string) => `ou_voice_aliases_${v}`;

function speak(text: string, lang: Lang) {
  try {
    if (!('speechSynthesis' in window) || !text) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === 'en-IN' ? 'hi-IN' : lang;
    u.rate = 1.05;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  } catch { /* no voice output on this device */ }
}

export default function VoiceBilling(props: Props) {
  const { vendorId, menu } = props;
  const saved = readJSON<{ on?: boolean; mode?: 'wake' | 'hold'; lang?: Lang; speak?: boolean }>(SETTINGS_KEY(vendorId), {});
  const [mode, setMode] = useState<'wake' | 'hold'>(saved.mode || 'wake');
  const [lang, setLang] = useState<Lang>(saved.lang || 'hi-IN');
  const [speakBack, setSpeakBack] = useState(saved.speak !== false);
  const [showSettings, setShowSettings] = useState(false);
  const [showType, setShowType] = useState(!speechSupported() || /voiceTest=1/.test(window.location.search));
  const [typed, setTyped] = useState('');
  const [result, setResult] = useState<{ text: string; tone: 'ok' | 'warn' | 'err'; undo?: () => void } | null>(null);
  const [ambiguous, setAmbiguous] = useState<{ phrase: string; qty: number; options: { id: string; name: string }[] } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [holding, setHolding] = useState(false);
  const undoTimer = useRef<number | null>(null);
  const readyTimer = useRef<number | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => { writeJSON(SETTINGS_KEY(vendorId), { on: saved.on, mode, lang, speak: speakBack }); }, [vendorId, mode, lang, speakBack]); // eslint-disable-line react-hooks/exhaustive-deps

  // read fresh every time: a choice the cook made a moment ago must count on the next command
  const getAliases = useCallback(() => {
    const a: Record<string, string> = {};
    menu.forEach((m) => (m.voiceAliases || []).forEach((al) => { a[normalise(al)] = m.id; }));
    return { ...a, ...readJSON<Record<string, string>>(ALIAS_KEY(vendorId), {}) };
  }, [menu, vendorId]);

  const show = useCallback((text: string, tone: 'ok' | 'warn' | 'err', undo?: () => void) => {
    setResult({ text, tone, undo });
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setResult((r) => (r && r.text === text ? { ...r, undo: undefined } : r)), 5000);
  }, []);

  const apply = useCallback(async (action: VoiceAction, heard: string) => {
    const p = propsRef.current;
    const before = p.getCart().map((c) => ({ ...c }));
    const parcelBefore = p.getParcel();
    const undo = () => { p.setCartAll(before); p.setParcel(parcelBefore); setResult({ text: 'Undone', tone: 'warn' }); };
    logAction(vendorId, 'VOICE_CMD', { text: heard, meta: { kind: action.kind } });

    switch (action.kind) {
      case 'add': {
        action.lines.forEach((l) => p.add(l.itemId, l.qty));
        if (action.parcel !== undefined) p.setParcel(action.parcel);
        if (action.ambiguous.length) setAmbiguous(action.ambiguous[0]);
        const soldOut = action.soldOut;
        const parts: string[] = [];
        if (action.lines.length) parts.push(action.lines.map((l) => `+${l.qty} ${l.name}`).join(' · '));
        if (action.parcel) parts.push('Parcel ON');
        if (soldOut.length) parts.push(`${soldOut.join(', ')} khatam hai`);
        const notFound = action.unknown;
        if (notFound.length) parts.push(`Samjha nahi: "${notFound.join('", "')}"`);
        show(parts.join(' · ') || 'Kaunsa?', soldOut.length || notFound.length ? 'warn' : 'ok', action.lines.length || action.parcel ? undo : undefined);
        if (speakBack) speak(confirmationText(action), lang);
        break;
      }
      case 'remove': {
        action.lines.forEach((l) => p.remove(l.itemId, l.qty));
        show(action.lines.map((l) => `−${l.qty} ${l.name}`).join(' · '), 'ok', undo);
        if (speakBack) speak(confirmationText(action), lang);
        break;
      }
      case 'parcel': p.setParcel(action.on); show(action.on ? 'Parcel ON' : 'Parcel OFF', 'ok', undo); break;
      case 'bill': p.onBill(); show('Bill opened — tap Cash or UPI to take payment', 'ok'); if (speakBack) speak('Bill', lang); break;
      case 'clear': setConfirmClear(true); show('Clear the whole order? Tap to confirm', 'warn'); break;
      case 'repeat': { const ok = p.onRepeat(); show(ok ? 'Last order added again' : 'No earlier order today', ok ? 'ok' : 'warn', ok ? undo : undefined); break; }
      case 'ready': {
        // expert review: 5 seconds to undo before anyone is called — a misheard number must not call the wrong customer
        if (readyTimer.current) window.clearTimeout(readyTimer.current);
        let cancelled = false;
        show(`Calling token ${action.token} in 5 s…`, 'warn', () => { cancelled = true; if (readyTimer.current) window.clearTimeout(readyTimer.current); setResult({ text: `Token ${action.token} not called`, tone: 'warn' }); });
        if (speakBack) speak(`Token ${action.token}?`, lang);
        readyTimer.current = window.setTimeout(async () => {
          if (cancelled) return;
          const msg = await propsRef.current.onReady(action.token);
          setResult({ text: msg, tone: /ready ✅/.test(msg) ? 'ok' : 'warn' });
          if (speakBack) speak(/ready ✅/.test(msg) ? `Token ${action.token} ready` : msg, lang);
        }, 5000);
        break;
      }
      case 'refused': show(action.reason, 'err'); if (speakBack) speak('Payment screen par confirm karein', lang); break;
      default: show(`Samjha nahi: "${heard}"`, 'warn');
    }
  }, [getAliases, lang, menu, show, speakBack, vendorId]);

  const onCommand = useCallback((command: string, heard: string) => {
    const action = parseVoiceCommand(command, menu, getAliases());
    void apply(action, heard);
  }, [getAliases, apply, menu]);

  const listener = useWakeListener({ lang, onCommand, onWakeOnly: () => { if (speakBack) speak('Haan', lang); } });

  // test hook (prototype + Playwright): window.__voice.inject("sunn ustaad do vada pav")
  useEffect(() => {
    (window as unknown as { __voice?: unknown }).__voice = { inject: (t: string) => listener.feed(t), command: (t: string) => onCommand(t, t) };
  }, [listener, onCommand]);

  const toggle = () => {
    if (listener.state === 'listening' || listener.state === 'awake') { listener.stop(); writeJSON(SETTINGS_KEY(vendorId), { on: false, mode, lang, speak: speakBack }); }
    else { listener.start(); writeJSON(SETTINGS_KEY(vendorId), { on: true, mode, lang, speak: speakBack }); }
  };

  // hold-to-talk: one phrase while the button is held, no wake word needed
  const holdRec = useRef<{ stop: () => void } | null>(null);
  const holdStart = () => {
    const w = window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any }; // eslint-disable-line @typescript-eslint/no-explicit-any
    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Rec) { setShowType(true); return; }
    const r = new Rec();
    r.lang = lang; r.continuous = false; r.interimResults = false; r.maxAlternatives = 1;
    r.onresult = (e: { results: { 0: { transcript: string } }[] }) => { const t = String(e.results[0][0].transcript || ''); onCommand(t, t); };
    r.onerror = () => setHolding(false);
    r.onend = () => setHolding(false);
    try { r.start(); setHolding(true); holdRec.current = r; } catch { setHolding(false); }
  };
  const holdEnd = () => { try { holdRec.current?.stop(); } catch { /* */ } };

  const learnAlias = (phrase: string, itemId: string) => {
    const a = readJSON<Record<string, string>>(ALIAS_KEY(vendorId), {});
    a[normalise(phrase)] = itemId;
    writeJSON(ALIAS_KEY(vendorId), a);
  };

  const on = listener.state === 'listening' || listener.state === 'awake';
  const stateLabel: Record<string, string> = {
    off: 'Voice off', listening: 'Listening for “Sunn Ustaad…”', awake: 'Haan? Bolo…', unsupported: 'Voice not supported here — type below',
    blocked: 'Mic blocked — allow microphone in browser settings', offline: 'Voice needs internet — tap to bill as usual',
  };

  return (
    <div className="rounded-xl border border-[#3A352E] bg-[#171513] p-2 space-y-2" data-testid="voice-bar">
      <div className="flex items-center gap-2">
        {mode === 'wake' ? (
          <button type="button" data-testid="voice-toggle" onClick={toggle} aria-pressed={on}
            className={`h-10 px-3 rounded-lg font-bold text-xs flex items-center gap-1.5 shrink-0 ${on ? 'bg-red-600 text-white' : 'bg-[#26231F] border border-[#3A352E] text-[#F5F0E8]'}`}>
            <Mic className="w-4 h-4" aria-hidden="true" /> {on ? 'ON' : 'Voice'}
            {on && <span className={`w-2 h-2 rounded-full ${listener.state === 'awake' ? 'bg-yellow-300 animate-ping' : 'bg-white animate-pulse'}`} />}
          </button>
        ) : (
          <button type="button" data-testid="voice-hold" onPointerDown={holdStart} onPointerUp={holdEnd} onPointerLeave={holdEnd}
            className={`h-10 px-3 rounded-lg font-bold text-xs shrink-0 select-none flex items-center gap-1.5 ${holding ? 'bg-red-600 text-white' : 'bg-[#26231F] border border-[#3A352E]'}`}>
            {holding ? <><span className="w-2 h-2 rounded-full bg-white animate-pulse" /> Bol rahe…</> : <><Mic className="w-4 h-4" aria-hidden="true" /> Hold & speak</>}
          </button>
        )}
        <span className="text-[11px] text-[#9A9184] flex-1 min-w-0 truncate" data-testid="voice-state">
          {mode === 'hold' ? 'Hold the button and say the order' : stateLabel[listener.state]}
        </span>
        <button type="button" onClick={() => setShowType((s) => !s)} aria-label="Type a voice command" className="h-9 w-9 rounded-lg border border-[#3A352E] grid place-items-center shrink-0"><Keyboard className="w-4 h-4" aria-hidden="true" /></button>
        <button type="button" onClick={() => setShowSettings((s) => !s)} aria-label="Voice settings" className="h-9 w-9 rounded-lg border border-[#3A352E] grid place-items-center shrink-0"><SlidersHorizontal className="w-4 h-4" aria-hidden="true" /></button>
      </div>

      {showSettings && (
        <div className="grid grid-cols-2 gap-2 text-xs">
          <label className="flex flex-col gap-1"><span className="text-[#9A9184]">Mode</span>
            <select value={mode} onChange={(e) => { listener.stop(); setMode(e.target.value as 'wake' | 'hold'); }} className="h-9 rounded-lg bg-[#26231F] border border-[#3A352E] px-2">
              <option value="wake">“Sunn Ustaad” (always listening)</option>
              <option value="hold">Hold to talk (noisy stall)</option>
            </select></label>
          <label className="flex flex-col gap-1"><span className="text-[#9A9184]">Language</span>
            <select value={lang} onChange={(e) => setLang(e.target.value as Lang)} className="h-9 rounded-lg bg-[#26231F] border border-[#3A352E] px-2">
              <option value="hi-IN">Hindi / Hinglish</option>
              <option value="mr-IN">Marathi</option>
              <option value="en-IN">English (India)</option>
            </select></label>
          <label className="col-span-2 flex items-center gap-2"><input type="checkbox" checked={speakBack} onChange={(e) => setSpeakBack(e.target.checked)} /> Speak back what was added</label>
          <p className="col-span-2 text-[11px] text-[#9A9184] leading-snug">
            Say: “Sunn Ustaad, do vada pav ek cutting parcel” · “Sunn Ustaad, token 12 ready” · “Sunn Ustaad, bill”. Payment is never taken by voice.
            Voice uses the browser’s speech service (needs internet). Put a small notice at the counter that the mic is on.
          </p>
        </div>
      )}

      {showType && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) { listener.feed(typed); setTyped(''); } }}>
          <input data-testid="voice-test-input" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Type what was said, e.g. Sunn Ustaad, do vada pav"
            className="flex-1 min-w-0 h-9 rounded-lg bg-[#26231F] border border-[#3A352E] px-2 text-xs text-white" />
          <button type="submit" className="h-9 px-3 rounded-lg bg-[#E5B35C] text-[#1A1206] text-xs font-bold">Say</button>
        </form>
      )}

      {listener.lastHeard && mode === 'wake' && on && (
        <div className="text-[11px] text-[#7A7266] truncate">Heard: “{listener.lastHeard}”</div>
      )}

      {result && (
        <div data-testid="voice-result" role="status"
          className={`rounded-lg px-2.5 py-2 text-xs font-semibold flex items-center justify-between gap-2 ${result.tone === 'ok' ? 'bg-[#13261A] text-[#5CC97B]' : result.tone === 'warn' ? 'bg-[#2E2410] text-[#F2B33D]' : 'bg-red-500/10 text-red-300'}`}>
          <span className="min-w-0">{result.text}</span>
          {result.undo && <button type="button" data-testid="voice-undo" onClick={result.undo} className="shrink-0 underline font-bold">Undo</button>}
        </div>
      )}

      {ambiguous && (
        <div className="rounded-lg bg-[#14223A] p-2 space-y-1.5" data-testid="voice-ambiguous">
          <div className="text-xs text-[#7FB0F0] font-semibold">“{ambiguous.phrase}” — which one? ({ambiguous.qty})</div>
          <div className="flex flex-wrap gap-1.5">
            {ambiguous.options.map((o) => (
              <button key={o.id} type="button" className="min-h-[36px] px-3 rounded-full bg-[#7FB0F0] text-[#0B1628] text-xs font-bold"
                onClick={() => { props.add(o.id, ambiguous.qty); learnAlias(ambiguous.phrase, o.id); show(`+${ambiguous.qty} ${o.name} (will remember “${ambiguous.phrase}”)`, 'ok'); setAmbiguous(null); }}>
                {o.name}
              </button>
            ))}
            <button type="button" className="min-h-[36px] px-3 rounded-full border border-[#3A352E] text-xs" onClick={() => setAmbiguous(null)}>None</button>
          </div>
        </div>
      )}

      {confirmClear && (
        <div className="flex gap-2">
          <button type="button" data-testid="voice-clear-confirm" className="flex-1 min-h-[40px] rounded-lg bg-red-600 text-white text-xs font-bold" onClick={() => { props.onClear(); setConfirmClear(false); show('Order cleared', 'ok'); }}>Yes, clear order</button>
          <button type="button" className="flex-1 min-h-[40px] rounded-lg border border-[#3A352E] text-xs" onClick={() => { setConfirmClear(false); toast('Kept the order'); }}>Keep</button>
        </div>
      )}
    </div>
  );
}
