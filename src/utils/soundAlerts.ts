// src/utils/soundAlerts.ts

export type SoundPreset =
  | 'bell_classic'
  | 'digital_chime'
  | 'kitchen_buzzer'
  | 'arcade_ping'
  | 'two_tone_alert'
  | 'audio_file';

export type SoundProfile = 'busy' | 'quiet' | 'custom';
export type PickupMode = 'name' | 'number' | 'chime' | 'off';
export type NewOrderMode = 'sound' | 'voice';
export type StockAlertMode = 'voice' | 'sound' | 'off';
export type MissedReminderSec = 0 | 30 | 60 | 120;

export interface SoundOption {
  id: SoundPreset;
  label: string;
  desc: string;
  icon: string;
}

export interface SoundSettingsConfig {
  profile: SoundProfile;
  enabled: boolean;
  volume: number; // 0 to 100
  tone: SoundPreset;
  newOrderMode: NewOrderMode;
  pickupMode: PickupMode;
  pickupRepeat: 1 | 2;
  missedReminderSec: MissedReminderSec;
  stockAlertMode: StockAlertMode;
}

export const SOUND_OPTIONS: SoundOption[] = [
  { id: 'bell_classic', label: 'Classic Service Bell', desc: 'Resonant bronze counter bell ring', icon: '🛎️' },
  { id: 'digital_chime', label: 'Digital Order Chime', desc: 'Clean rising dual-frequency chime', icon: '✨' },
  { id: 'kitchen_buzzer', label: 'Grill Rush Buzzer', desc: 'Urgent square-wave alert for noisy kitchens', icon: '🚨' },
  { id: 'arcade_ping', label: 'Counter Cash Ping', desc: 'Crisp arcade-style high pickup tone', icon: '⚡' },
  { id: 'two_tone_alert', label: 'Double Pulse', desc: 'Punchy low-to-high double beep', icon: '🔔' },
  { id: 'audio_file', label: 'Custom File (/bell.wav)', desc: 'Static fallback audio file from public folder', icon: '🔊' },
];

export const DEFAULT_SOUND_SETTINGS: SoundSettingsConfig = {
  profile: 'busy',
  enabled: true,
  volume: 85,
  tone: 'bell_classic',
  newOrderMode: 'voice',
  pickupMode: 'name',
  pickupRepeat: 1,
  missedReminderSec: 60,
  stockAlertMode: 'voice',
};

const PROFILE_PRESETS: Record<'busy' | 'quiet', Partial<SoundSettingsConfig>> = {
  busy: {
    profile: 'busy',
    enabled: true,
    volume: 90,
    tone: 'kitchen_buzzer',
    newOrderMode: 'voice',
    pickupMode: 'name',
    pickupRepeat: 2,
    missedReminderSec: 60,
    stockAlertMode: 'voice',
  },
  quiet: {
    profile: 'quiet',
    enabled: true,
    volume: 55,
    tone: 'digital_chime',
    newOrderMode: 'sound',
    pickupMode: 'chime',
    pickupRepeat: 1,
    missedReminderSec: 120,
    stockAlertMode: 'sound',
  },
};

const LEGACY_PRESET_KEY = 'pabee_sound_preset';
const SETTINGS_STORAGE_KEY = 'orderustaad_sound_settings_v1';

const BLOCKED_NAMES = new Set([
  'xyz', 'abc', 'test', 'na', 'none', 'null', 'guest', 'customer',
  'user', 'asdf', 'qwerty', 'hello', 'hi', 'me', 'admin',
  'counter', 'walkup', 'walk-up', 'table', 'parcel', 'dine', 'order',
]);

let audioCtx: AudioContext | null = null;
let activeOscillators: OscillatorNode[] = [];
let pendingSpeechTimer: number | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function stopCurrentSound(): void {
  if (pendingSpeechTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(pendingSpeechTimer);
    pendingSpeechTimer = null;
  }
  activeOscillators.forEach((osc) => {
    try {
      osc.stop();
      osc.disconnect();
    } catch {
      // Ignore already-stopped nodes
    }
  });
  activeOscillators = [];

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore TTS errors on restricted browsers
    }
  }
}

export function unlockAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  const buffer = ctx.createBuffer(1, 1, 22050);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.start(0);
}

export function getSoundSettings(): SoundSettingsConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_SOUND_SETTINGS };
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SoundSettingsConfig>;
      const validTone =
        parsed.tone && SOUND_OPTIONS.some((o) => o.id === parsed.tone)
          ? parsed.tone
          : DEFAULT_SOUND_SETTINGS.tone;
      return {
        ...DEFAULT_SOUND_SETTINGS,
        ...parsed,
        tone: validTone,
        volume: Math.min(100, Math.max(0, Number(parsed.volume ?? DEFAULT_SOUND_SETTINGS.volume))),
      };
    }
  } catch {
    // Fall back to defaults on corrupted storage
  }

  // Migrate legacy preset key if present
  const legacyTone = localStorage.getItem(LEGACY_PRESET_KEY) as SoundPreset | null;
  if (legacyTone && SOUND_OPTIONS.some((o) => o.id === legacyTone)) {
    return { ...DEFAULT_SOUND_SETTINGS, tone: legacyTone };
  }
  return { ...DEFAULT_SOUND_SETTINGS };
}

export function saveSoundSettings(
  updates: Partial<SoundSettingsConfig>,
  markCustom = true
): SoundSettingsConfig {
  const current = getSoundSettings();
  const next: SoundSettingsConfig = {
    ...current,
    ...updates,
    profile:
      updates.profile !== undefined
        ? updates.profile
        : markCustom
        ? 'custom'
        : current.profile,
  };

  if (typeof window !== 'undefined') {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
    localStorage.setItem(LEGACY_PRESET_KEY, next.tone);
  }
  return next;
}

export function applySoundProfile(profile: 'busy' | 'quiet'): SoundSettingsConfig {
  return saveSoundSettings(PROFILE_PRESETS[profile], false);
}

export function resetSoundSettings(): SoundSettingsConfig {
  return saveSoundSettings({ ...DEFAULT_SOUND_SETTINGS }, false);
}

// Backwards-compatible helpers
export function getSavedSoundPreset(): SoundPreset {
  return getSoundSettings().tone;
}

export function saveSoundPreset(preset: SoundPreset): void {
  saveSoundSettings({ tone: preset });
}

export function checkCustomerName(
  raw?: string
): { ok: true; name: string } | { ok: false; why: string } {
  const firstWord = String(raw || '').trim().split(/\s+/)[0] || '';
  if (!firstWord) return { ok: false, why: 'No name given' };

  const lower = firstWord.toLowerCase();
  if (firstWord.length < 2) return { ok: false, why: 'Name too short' };
  if (/[0-9]/.test(firstWord)) return { ok: false, why: 'Name has numbers' };
  if (/[^A-Za-z\u0900-\u097F.'-]/.test(firstWord)) {
    return { ok: false, why: 'Name has symbols' };
  }
  if (BLOCKED_NAMES.has(lower)) {
    return { ok: false, why: `“${firstWord}” looks like a placeholder` };
  }
  if (/^(.)\1+$/i.test(firstWord)) {
    return { ok: false, why: 'Repeated letters' };
  }
  if (/^[A-Za-z]+$/.test(firstWord) && !/[aeiouy]/i.test(firstWord)) {
    return { ok: false, why: `“${firstWord}” doesn’t look like a real name` };
  }
  if (firstWord.length <= 3 && firstWord === firstWord.toUpperCase() && /[A-Z]/.test(firstWord)) {
    return { ok: false, why: `“${firstWord}” looks like initials` };
  }
  if (firstWord.length > 15) return { ok: false, why: 'Name too long' };

  const clean = firstWord.charAt(0).toUpperCase() + firstWord.slice(1).toLowerCase();
  return { ok: true, name: clean };
}

export function formatPickupAnnouncement(
  token: number | string,
  customerName?: string,
  mode?: PickupMode
): { display: string; speech: string; usedFallback: boolean; reason?: string } {
  const activeMode = mode ?? getSoundSettings().pickupMode;
  const tokenStr = String(token);
  
  if (activeMode === 'off') {
    return {
      display: 'Pickup callout is off on this counter device.',
      speech: '',
      usedFallback: false,
    };
  }

  if (activeMode === 'chime') {
    return {
      display: 'Chime only. No voice callout.',
      speech: '',
      usedFallback: false,
    };
  }

  const tokenFallback = `Order number ${tokenStr}, your order is ready. Please collect it from the counter.`;

  if (activeMode === 'number') {
    return {
      display: tokenFallback,
      speech: tokenFallback,
      usedFallback: false,
    };
  }

  const check = checkCustomerName(customerName);
  if (check.ok) {
    const line = `Hey ${check.name}, order number ${tokenStr} is ready. Please collect it from the counter.`;
    return { display: line, speech: line, usedFallback: false };
  }

  return {
    display: tokenFallback,
    speech: tokenFallback,
    usedFallback: true,
    reason: `${check.why} — using token number instead`,
  };
}

function registerOsc(osc: OscillatorNode): void {
  activeOscillators.push(osc);
  osc.onended = () => {
    activeOscillators = activeOscillators.filter((o) => o !== osc);
  };
}

function synthBell(ctx: AudioContext, dest: AudioNode): number {
  const now = ctx.currentTime;
  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const gain = ctx.createGain();

  registerOsc(osc1);
  registerOsc(osc2);

  osc1.type = 'sine';
  osc1.frequency.setValueAtTime(852, now);
  osc1.frequency.exponentialRampToValueAtTime(840, now + 0.8);

  osc2.type = 'sine';
  osc2.frequency.setValueAtTime(1704, now);
  osc2.frequency.exponentialRampToValueAtTime(1690, now + 0.5);

  gain.gain.setValueAtTime(0.7, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 1.1);

  osc1.connect(gain);
  osc2.connect(gain);
  gain.connect(dest);

  osc1.start(now);
  osc2.start(now);
  osc1.stop(now + 1.1);
  osc2.stop(now + 1.1);
  return 750;
}

function synthDigitalChime(ctx: AudioContext, dest: AudioNode): number {
  const now = ctx.currentTime;
  const notes = [523.25, 659.25, 783.99, 1046.5];

  notes.forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const start = now + idx * 0.08;

    registerOsc(osc);

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, start);

    gain.gain.setValueAtTime(0.35, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.38);

    osc.connect(gain);
    gain.connect(dest);

    osc.start(start);
    osc.stop(start + 0.38);
  });
  return 620;
}

function synthKitchenBuzzer(ctx: AudioContext, dest: AudioNode): number {
  const now = ctx.currentTime;
  [0, 0.18].forEach((offset) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const start = now + offset;

    registerOsc(osc);

    osc.type = 'square';
    osc.frequency.setValueAtTime(440, start);

    gain.gain.setValueAtTime(0.4, start);
    gain.gain.exponentialRampToValueAtTime(0.01, start + 0.12);

    osc.connect(gain);
    gain.connect(dest);

    osc.start(start);
    osc.stop(start + 0.12);
  });
  return 450;
}

function synthArcadePing(ctx: AudioContext, dest: AudioNode): number {
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  registerOsc(osc);

  osc.type = 'sine';
  osc.frequency.setValueAtTime(987.77, now);
  osc.frequency.exponentialRampToValueAtTime(1318.51, now + 0.15);

  gain.gain.setValueAtTime(0.55, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);

  osc.connect(gain);
  gain.connect(dest);

  osc.start(now);
  osc.stop(now + 0.48);
  return 500;
}

function synthTwoTone(ctx: AudioContext, dest: AudioNode): number {
  const now = ctx.currentTime;

  const osc1 = ctx.createOscillator();
  const gain1 = ctx.createGain();
  registerOsc(osc1);
  osc1.type = 'sine';
  osc1.frequency.setValueAtTime(600, now);
  gain1.gain.setValueAtTime(0.45, now);
  gain1.gain.exponentialRampToValueAtTime(0.01, now + 0.15);
  osc1.connect(gain1);
  gain1.connect(dest);
  osc1.start(now);
  osc1.stop(now + 0.15);

  const osc2 = ctx.createOscillator();
  const gain2 = ctx.createGain();
  registerOsc(osc2);
  osc2.type = 'sine';
  osc2.frequency.setValueAtTime(900, now + 0.16);
  gain2.gain.setValueAtTime(0.45, now + 0.16);
  gain2.gain.exponentialRampToValueAtTime(0.01, now + 0.4);
  osc2.connect(gain2);
  gain2.connect(dest);
  osc2.start(now + 0.16);
  osc2.stop(now + 0.4);
  return 520;
}

function playSynthTone(preset: SoundPreset, volumePct: number): number {
  if (volumePct <= 0) return 0;

  if (typeof navigator !== 'undefined' && navigator.vibrate) {
    navigator.vibrate([150, 75, 150]);
  }

  if (preset === 'audio_file') {
    try {
      const audio = new Audio('/bell.wav');
      audio.volume = Math.min(1, Math.max(0, volumePct / 100));
      audio.play().catch(() => {
        const ctx = getAudioContext();
        if (ctx) {
          const master = ctx.createGain();
          master.gain.value = Math.min(1, Math.max(0.02, volumePct / 100));
          master.connect(ctx.destination);
          synthBell(ctx, master);
        }
      });
      return 700;
    } catch {
      return 0;
    }
  }

  const ctx = getAudioContext();
  if (!ctx) return 0;

  const master = ctx.createGain();
  master.gain.setValueAtTime(Math.min(1, Math.max(0.02, volumePct / 100)), ctx.currentTime);
  master.connect(ctx.destination);

  switch (preset) {
    case 'bell_classic':
      return synthBell(ctx, master);
    case 'digital_chime':
      return synthDigitalChime(ctx, master);
    case 'kitchen_buzzer':
      return synthKitchenBuzzer(ctx, master);
    case 'arcade_ping':
      return synthArcadePing(ctx, master);
    case 'two_tone_alert':
      return synthTwoTone(ctx, master);
    default:
      return synthBell(ctx, master);
  }
}

function chainSpeech(text: string, waitMs: number, volumePct: number, repeat = 1): void {
  if (!text || volumePct <= 0 || typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return;
  }

  pendingSpeechTimer = window.setTimeout(() => {
    try {
      const synth = window.speechSynthesis;
      synth.cancel();
      const vol = Math.min(1, Math.max(0.05, volumePct / 100));
      for (let i = 0; i < repeat; i++) {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = 'en-IN';
        utterance.rate = 0.96;
        utterance.volume = vol;
        synth.speak(utterance);
      }
    } catch {
      // Ignore browser TTS restriction errors
    }
  }, Math.max(80, waitMs));
}

export function playOrderAlert(customPreset?: SoundPreset, volumeOverride?: number): void {
  stopCurrentSound();
  const settings = getSoundSettings();
  const preset = customPreset || settings.tone;
  const vol = volumeOverride ?? settings.volume;
  playSynthTone(preset, vol);
}

export function playNewOrderNotification(
  order: {
    token: number | string;
    items?: Array<{ qty: number }>;
    tableId?: string;
  },
  override?: Partial<SoundSettingsConfig>
): void {
  const settings = { ...getSoundSettings(), ...override };
  if (!settings.enabled || settings.volume <= 0) return;

  stopCurrentSound();
  const waitMs = playSynthTone(settings.tone, settings.volume);

  if (settings.newOrderMode === 'voice') {
    const itemCount = (order.items || []).reduce((sum, item) => sum + (item.qty || 1), 0);
    const itemsPart = itemCount > 0 ? `, ${itemCount} ${itemCount === 1 ? 'item' : 'items'}` : '';
    const tablePart =
      order.tableId && order.tableId !== 'Table-Unknown' ? `, ${order.tableId}` : '';
    chainSpeech(
      `New order, token ${order.token}${itemsPart}${tablePart}.`,
      waitMs,
      settings.volume,
      1
    );
  }
}

export function playPickupReadyNotification(
  order: { token: number | string; customerName?: string },
  override?: Partial<SoundSettingsConfig>
): void {
  const settings = { ...getSoundSettings(), ...override };
  if (!settings.enabled || settings.volume <= 0 || settings.pickupMode === 'off') return;

  stopCurrentSound();
  const waitMs = playSynthTone('digital_chime', settings.volume);
  const announcement = formatPickupAnnouncement(
    order.token,
    order.customerName,
    settings.pickupMode
  );

  if (announcement.speech) {
    chainSpeech(announcement.speech, waitMs, settings.volume, settings.pickupRepeat);
  }
}

export function playMissedOrderReminder(
  pendingTokens: Array<number | string>,
  override?: Partial<SoundSettingsConfig>
): void {
  const settings = { ...getSoundSettings(), ...override };
  if (!settings.enabled || settings.volume <= 0 || pendingTokens.length === 0) return;

  stopCurrentSound();
  const waitMs = playSynthTone('two_tone_alert', settings.volume);

  if (settings.newOrderMode === 'voice') {
    const label =
      pendingTokens.length === 1
        ? `Reminder: token ${pendingTokens[0]} is still waiting.`
        : `Reminder: ${pendingTokens.length} orders are still waiting in queue.`;
    chainSpeech(label, waitMs, settings.volume, 1);
  }
}

export function playStockShortageAlert(
  itemNames: string[],
  orderToken?: number | string,
  override?: Partial<SoundSettingsConfig>
): void {
  const settings = { ...getSoundSettings(), ...override };
  if (!settings.enabled || settings.volume <= 0 || settings.stockAlertMode === 'off') return;

  stopCurrentSound();
  const waitMs = playSynthTone('kitchen_buzzer', settings.volume);

  if (settings.stockAlertMode === 'voice' && itemNames.length > 0) {
    const list = itemNames.slice(0, 3).join(', ');
    const prefix = orderToken ? `Order ${orderToken} alert. ` : '';
    chainSpeech(`${prefix}Out of stock: ${list}. Please restock.`, waitMs, settings.volume, 1);
  }
}

export function playCustomerReadyAlert(
  token: number | string,
  customerName?: string
): void {
  stopCurrentSound();
  const waitMs = playSynthTone('digital_chime', 95);
  const announcement = formatPickupAnnouncement(token, customerName, 'name');
  if (announcement.speech) {
    chainSpeech(announcement.speech, waitMs, 95, 1);
  }
}