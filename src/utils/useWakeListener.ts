// finalX — always-on listener that only acts after "Sunn Ustaad".
// Uses the browser's speech recognition (Chrome on Android: free, needs internet; audio is
// processed by the browser's speech service). Production can swap in an on-device wake-word
// engine (e.g. a custom "Sunn Ustaad" keyword model) without changing the parser.
import { useCallback, useEffect, useRef, useState } from 'react';
import { detectWake } from './voiceCommand';

type Lang = 'en-IN' | 'hi-IN' | 'mr-IN';

export type ListenerState = 'off' | 'listening' | 'awake' | 'unsupported' | 'blocked' | 'offline';

interface Options {
  lang: Lang;
  onCommand: (command: string, heard: string) => void;
  onWakeOnly?: () => void;
  awakeWindowMs?: number;      // "Sunn Ustaad" … pause … "do vada pav"
  idleStopMs?: number;         // stop after long silence to save battery
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRec = any;

export function speechSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as AnyRec;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function useWakeListener({ lang, onCommand, onWakeOnly, awakeWindowMs = 6000, idleStopMs = 10 * 60 * 1000 }: Options) {
  const [state, setState] = useState<ListenerState>(() => (speechSupported() ? 'off' : 'unsupported'));
  const [lastHeard, setLastHeard] = useState('');
  const recRef = useRef<AnyRec>(null);
  const wantOnRef = useRef(false);
  const awakeUntilRef = useRef(0);
  const lastActivityRef = useRef(Date.now());
  const cmdRef = useRef(onCommand);
  const wakeRef = useRef(onWakeOnly);
  cmdRef.current = onCommand;
  wakeRef.current = onWakeOnly;

  // Feed one transcript (also used by the on-screen test box and automated tests).
  const handleTranscript = useCallback((alternatives: string[]) => {
    const heard = alternatives[0] || '';
    lastActivityRef.current = Date.now();
    setLastHeard(heard);
    // try every alternative the recogniser offered for the wake phrase
    for (const alt of alternatives) {
      const w = detectWake(alt);
      if (w.woke) {
        if (w.command.trim()) {
          awakeUntilRef.current = 0;
          setState((s) => (s === 'awake' ? 'listening' : s));
          cmdRef.current(w.command, alt);
        } else {
          awakeUntilRef.current = Date.now() + awakeWindowMs;
          setState('awake');
          wakeRef.current?.();
          window.setTimeout(() => {
            if (Date.now() >= awakeUntilRef.current) setState((s) => (s === 'awake' ? 'listening' : s));
          }, awakeWindowMs + 50);
        }
        return;
      }
    }
    // "Sunn Ustaad" said a moment ago, command came as a separate phrase
    if (Date.now() < awakeUntilRef.current && heard.trim()) {
      awakeUntilRef.current = 0;
      setState('listening');
      cmdRef.current(heard, heard);
    }
    // otherwise: ordinary talk at the counter → ignored
  }, [awakeWindowMs]);

  const stop = useCallback(() => {
    wantOnRef.current = false;
    try { recRef.current?.stop(); } catch { /* already stopped */ }
    recRef.current = null;
    setState(speechSupported() ? 'off' : 'unsupported');
  }, []);

  const start = useCallback(() => {
    if (!speechSupported()) { setState('unsupported'); return; }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { setState('offline'); return; }
    const w = window as AnyRec;
    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    const rec: AnyRec = new Rec();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = false;
    rec.maxAlternatives = 3;
    rec.onresult = (e: AnyRec) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (!r.isFinal) continue;
        const alts: string[] = [];
        for (let k = 0; k < r.length; k++) alts.push(String(r[k].transcript || ''));
        handleTranscript(alts);
      }
    };
    rec.onerror = (e: AnyRec) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { wantOnRef.current = false; setState('blocked'); }
      else if (e.error === 'network') { setState('offline'); }
      // 'no-speech' / 'aborted' are normal at a quiet counter: onend restarts
    };
    rec.onend = () => {
      // Chrome ends sessions after silence; keep listening while the toggle is on
      if (!wantOnRef.current) return;
      if (Date.now() - lastActivityRef.current > idleStopMs) { stop(); return; }
      window.setTimeout(() => {
        if (!wantOnRef.current) return;
        try { rec.start(); } catch { /* start called twice */ }
      }, 250);
    };
    recRef.current = rec;
    wantOnRef.current = true;
    lastActivityRef.current = Date.now();
    try { rec.start(); setState('listening'); } catch { setState('blocked'); }
  }, [lang, handleTranscript, idleStopMs, stop]);

  // restart with the new language if it changes while on
  useEffect(() => {
    if (!wantOnRef.current) return;
    try { recRef.current?.stop(); } catch { /* ignore */ }
    recRef.current = null;
    start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  useEffect(() => () => { wantOnRef.current = false; try { recRef.current?.stop(); } catch { /* ignore */ } }, []);

  useEffect(() => {
    const goOnline = () => { if (wantOnRef.current) start(); };
    const goOffline = () => { if (wantOnRef.current) setState('offline'); };
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => { window.removeEventListener('online', goOnline); window.removeEventListener('offline', goOffline); };
  }, [start]);

  return { state, lastHeard, start, stop, feed: (text: string) => handleTranscript([text]) };
}
