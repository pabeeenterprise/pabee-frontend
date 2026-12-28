// finalX — Voice billing engine ("Sunn Ustaad, …").
// Pure functions only (no browser APIs) so they can be unit-tested.
// Flow: transcript → detectWake() → parseVoiceCommand() → the counter applies the result.
// Nothing happens unless the wake phrase is heard; payments can never be marked by voice.

export interface VoiceMenuItem {
  id: string;
  name: string;
  code?: string;
  available?: boolean;
}

export type VoiceAction =
  | { kind: 'add'; lines: { itemId: string; name: string; qty: number }[]; unknown: string[]; ambiguous: { phrase: string; qty: number; options: { id: string; name: string }[] }[]; parcel?: boolean; soldOut: string[] }
  | { kind: 'remove'; lines: { itemId: string; name: string; qty: number }[]; unknown: string[] }
  | { kind: 'ready'; token: number }
  | { kind: 'parcel'; on: boolean }
  | { kind: 'bill' }
  | { kind: 'clear' }
  | { kind: 'repeat' }
  | { kind: 'refused'; reason: string }
  | { kind: 'none'; heard: string };

// ---------- text normalising ----------

// Devanagari → rough Latin, enough to match "सुन उस्ताद", "दो वडा पाव", "एक कटिंग".
const DEV_VOWELS: Record<string, string> = {
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऋ': 'ri', 'ऑ': 'o',
};
const DEV_MATRAS: Record<string, string> = {
  'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ृ': 'ri', 'ॉ': 'o', 'ॅ': 'e',
};
const DEV_CONS: Record<string, string> = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'f', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'ळ': 'l', 'व': 'v', 'श': 'sh',
  'ष': 'sh', 'स': 's', 'ह': 'h', 'क़': 'k', 'ख़': 'kh', 'ग़': 'g', 'ज़': 'z', 'ड़': 'd', 'ढ़': 'dh', 'फ़': 'f',
};
const DEV_DIGITS = '०१२३४५६७८९';

export function transliterate(input: string): string {
  let out = '';
  const chars = Array.from(input.normalize('NFC'));
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    const next = chars[i + 1];
    const d = DEV_DIGITS.indexOf(c);
    if (d >= 0) { out += String(d); continue; }
    if (DEV_VOWELS[c]) { out += DEV_VOWELS[c]; continue; }
    if (DEV_CONS[c]) {
      out += DEV_CONS[c];
      if (next === '्') { i++; continue; }            // halant: no vowel
      if (next && DEV_MATRAS[next]) { out += DEV_MATRAS[next]; i++; continue; }
      // inherent 'a' unless the word ends here (schwa deletion, roughly)
      const endOfWord = !next || /[\s,.!?।]/.test(next);
      if (!endOfWord) out += 'a';
      continue;
    }
    if (c === 'ं' || c === 'ँ') { out += 'n'; continue; }
    if (c === 'ः') { out += 'h'; continue; }
    if (c === '।') { out += '.'; continue; }
    if (c === '़' || c === '्') continue;
    out += c;
  }
  return out;
}

export function normalise(text: string): string {
  return transliterate(text)
    .toLowerCase()
    .replace(/[“”"'’‘`]/g, '')
    .replace(/[^a-z0-9#\s,.&+-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// consonant skeleton: "ustaad" → "std", "vada" → "vd", "wada" → "vd"
export function skeleton(word: string): string {
  return word
    .toLowerCase()
    .replace(/chh?/g, 'C')
    .replace(/c/g, 'k')
    .replace(/q/g, 'k')
    .replace(/z/g, 'j')
    .replace(/w/g, 'v')
    .replace(/ph/g, 'f')
    .replace(/(.)h/g, '$1')          // th→t, dh→d, kh→k, chh→c
    .replace(/[aeiouy]/g, '')
    .replace(/(.)\1+/g, '$1');
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

// 1 = same word, 0.8 = sounds the same (wada/vada, kating/cutting), 0 = different
function similarity(a: string, b: string): number {
  if (a === b) return 1;
  const sa = skeleton(a), sb = skeleton(b);
  if (sa && sa === sb && sa[0] === sb[0] && Math.abs(a.length - b.length) <= 3) return 0.8;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen >= 5 && levenshtein(a, b) <= 1) return 0.8;
  if (maxLen >= 6 && sa.length >= 3 && sa[0] === sb[0] && levenshtein(sa, sb) <= 1 && levenshtein(a, b) <= 2) return 0.6;
  return 0;
}

// ---------- wake phrase ----------

const WAKE_FIRST = ['sun', 'sunn', 'suno', 'sunna', 'son', 'soon', 'sune', 'sunaa', 'suna'];
const WAKE_SECOND = ['ustad', 'ustaad', 'usthad', 'ustaadji', 'ustadji', 'ustaad ji', 'ustaadh', 'ostad', 'usted', 'ustaz'];
const FILLERS = new Set(['arre', 'are', 'ae', 'ay', 'hey', 'hello', 'oye', 'o', 'oh', 'ok', 'okay', 'ho', 'haan', 'ha', 'ji']);

function isWakeFirst(w: string) {
  return WAKE_FIRST.includes(w) || (w.length <= 5 && skeleton(w) === 'sn');
}
function isWakeSecond(w: string) {
  if (WAKE_SECOND.includes(w)) return true;
  const s = skeleton(w);
  return w.startsWith('us') || w.startsWith('os') ? levenshtein(s, 'std') <= 1 && s.length >= 2 : false;
}

/** Returns the command after "Sunn Ustaad", or null when the wake phrase isn't at the start. */
export function detectWake(transcript: string): { woke: boolean; command: string } {
  const words = normalise(transcript).replace(/[,.]/g, ' ').split(' ').filter(Boolean);
  let i = 0;
  while (i < words.length && FILLERS.has(words[i]) && i < 2) i++;
  // "sunustaad" glued together
  if (words[i] && /^su?nn?o?ustaa?d/.test(words[i])) {
    return { woke: true, command: words.slice(i + 1).join(' ') };
  }
  if (words[i] && words[i + 1] && isWakeFirst(words[i])) {
    // allow one filler between: "sun o ustaad", "sun na ustaad"
    if (isWakeSecond(words[i + 1])) {
      let j = i + 2;
      if (words[j] === 'ji') j++;
      return { woke: true, command: words.slice(j).join(' ') };
    }
    if (words[i + 2] && ['o', 'na', 're', 'ae', 'zara', 'jara'].includes(words[i + 1]) && isWakeSecond(words[i + 2])) {
      return { woke: true, command: words.slice(i + 3).join(' ') };
    }
  }
  return { woke: false, command: '' };
}

// ---------- numbers (Hindi, Marathi, English) ----------

const NUM_WORDS: Record<string, number> = {
  ek: 1, ak: 1, one: 1, won: 1, ekk: 1,
  do: 2, don: 2, doan: 2, two: 2, to: 2, too: 2,
  teen: 3, tin: 3, three: 3, tree: 3,
  char: 4, chaar: 4, four: 4, for: 4,
  paanch: 5, panch: 5, pach: 5, paach: 5, five: 5,
  chhe: 6, chhah: 6, che: 6, chah: 6, saha: 6, six: 6,
  saat: 7, sat: 7, seven: 7,
  aath: 8, ath: 8, aat: 8, eight: 8,
  nau: 9, nav: 9, nine: 9,
  das: 10, daha: 10, ten: 10,
  gyarah: 11, gyara: 11, akra: 11, eleven: 11,
  barah: 12, bara: 12, baara: 12, twelve: 12,
  terah: 13, tera: 13, thirteen: 13,
  chaudah: 14, chauda: 14, fourteen: 14,
  pandrah: 15, pandra: 15, fifteen: 15,
  solah: 16, sola: 16, sixteen: 16,
  satrah: 17, satra: 17, seventeen: 17,
  atharah: 18, athra: 18, eighteen: 18,
  unnis: 19, ekonis: 19, nineteen: 19,
  bees: 20, vees: 20, twenty: 20,
  pachchis: 25, pachis: 25, pachvees: 25,
  tees: 30, thirty: 30, chalis: 40, chaalis: 40, forty: 40, pachaas: 50, pannas: 50, fifty: 50,
};
// "do" is also a Hindi verb ("de do"); only read it as 2 when a dish follows.
const AMBIGUOUS_NUM = new Set(['do', 'to', 'too', 'for', 'tree', 'won', 'ak']);

export function readNumber(w: string): number | null {
  if (/^\d{1,3}$/.test(w)) return Number(w);
  if (w in NUM_WORDS) return NUM_WORDS[w];
  return null;
}

// ---------- intents ----------

// expert review: 'ho gaya / done / serve / nikal' are everyday words — only these mean READY
const READY_WORDS = ['ready', 'redy', 'reddy', 'taiyar', 'tayyar', 'tayar', 'tyar', 'zala', 'jhala', 'complete'];
const TOKEN_WORDS = ['token', 'tokan', 'number', 'no', 'nambar', 'numbar', '#'];
const BILL_WORDS = ['bill', 'bil', 'total', 'checkout', 'payment', 'hisab', 'hisaab', 'paisa', 'paise'];
const PAID_WORDS = ['paid', 'pay', 'mila', 'mil', 'jama', 'received', 'cash', 'upi', 'gpay', 'phonepe', 'paytm'];
const REMOVE_WORDS = ['hatao', 'hata', 'hatado', 'remove', 'cancel', 'kam', 'minus', 'nako', 'nahi', 'nai', 'mat', 'delete', 'kaat', 'kato'];
const CLEAR_PHRASES = ['sab cancel', 'sab hatao', 'clear', 'saaf', 'sab saaf', 'naya order', 'new order', 'reset'];
const PARCEL_ON = ['parcel', 'parsal', 'takeaway', 'take away', 'pack', 'packing', 'bandh', 'baandh'];
const PARCEL_OFF = ['dine in', 'yahin', 'yahi', 'idhar', 'no parcel', 'parcel nahi', 'parcel cancel'];
const REPEAT_WORDS = ['repeat', 'phir se', 'wahi', 'same again', 'dobara', 'parat'];
const JOINERS = new Set(['aur', 'or', 'and', 'ani', 'aani', 'plus', 'n', 'ek', 'saath', 'sath', 'with', 'bhi', 'pan']);
const STOP = new Set(['plate', 'plates', 'piece', 'pieces', 'pc', 'pcs', 'glass', 'cup', 'cups', 'wala', 'wali', 'vala', 'vali', 'de', 'dena', 'do', 'please', 'pls', 'bhai', 'bhaiya', 'karo', 'kar', 'lagao', 'add', 'daal', 'dal', 'chahiye', 'pahije', 'hai', 'he', 'na', 'ji', 'ka', 'ki', 'ke', 'the', 'a', 'an', 'of', 'mein', 'me', 'madhe']);

function hasPhrase(text: string, phrases: string[]) {
  return phrases.some((p) => (` ${text} `).includes(` ${p} `));
}

// ---------- dish matching ----------

interface IndexedItem { item: VoiceMenuItem; words: string[]; code: string }

function indexMenu(menu: VoiceMenuItem[]): IndexedItem[] {
  return menu.map((item) => ({
    item,
    words: normalise(item.name).replace(/[,.&+-]/g, ' ').split(' ').filter((w) => w && !STOP.has(w)),
    code: (item.code || '').toLowerCase(),
  }));
}

function scoreItem(phraseWords: string[], ix: IndexedItem): number {
  if (!phraseWords.length || !ix.words.length) return 0;
  if (ix.code && phraseWords.length === 1 && phraseWords[0] === ix.code) return 1.2;
  let hits = 0;
  const used = new Set<number>();
  for (const pw of phraseWords) {
    let bestK = -1, bestS = 0;
    ix.words.forEach((iw, n) => { if (used.has(n)) return; const sc = similarity(pw, iw); if (sc > bestS) { bestS = sc; bestK = n; } });
    if (bestK >= 0) { used.add(bestK); hits += bestS; }
  }
  if (!hits) return 0;
  const coverItem = hits / ix.words.length;       // how much of the dish name was said
  const coverPhrase = hits / phraseWords.length;  // how much of what was said is this dish
  return coverItem * 0.65 + coverPhrase * 0.35;
}

export function matchDish(
  phrase: string,
  menu: VoiceMenuItem[],
  aliases: Record<string, string> = {},
): { best?: VoiceMenuItem; options: VoiceMenuItem[] } {
  const p = normalise(phrase);
  const aliasId = aliases[p];
  if (aliasId) {
    const hit = menu.find((m) => m.id === aliasId);
    if (hit) return { best: hit, options: [hit] };
  }
  const words = p.split(' ').filter((w) => w && !STOP.has(w));
  const ix = indexMenu(menu.filter((m) => m.available !== false));
  const scored = ix
    .map((x) => ({ x, s: scoreItem(words, x) }))
    .filter((r) => r.s >= 0.5)
    .sort((a, b) => b.s - a.s);
  if (!scored.length) return { options: [] };
  const top = scored[0];
  const close = scored.filter((r) => top.s - r.s < 0.08);
  if (close.length > 1) {
    // "chai" said, both "Cutting Chai" and "Masala Chai" fit → ask, don't guess
    return { options: close.slice(0, 4).map((r) => r.x.item) };
  }
  return { best: top.x.item, options: [top.x.item] };
}

// Split "do vada pav ek cutting aur teen chai" into [{qty:2, phrase:'vada pav'}, {qty:1, phrase:'cutting'}, {qty:3, phrase:'chai'}]
export function splitLines(command: string): { qty: number; phrase: string }[] {
  const words = command.replace(/[,.]/g, ' , ').split(' ').filter(Boolean);
  const lines: { qty: number; phrase: string[] }[] = [];
  let cur: { qty: number; phrase: string[] } | null = null;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w === ',') { if (cur && cur.phrase.length) { lines.push(cur); cur = null; } continue; }
    const n = readNumber(w);
    const nextIsWord = words[i + 1] && words[i + 1] !== ',' && readNumber(words[i + 1]) === null;
    // "vada pav do", "VP 3": a number after the dish with nothing after it is that dish's qty
    if (n !== null && cur && cur.phrase.length && !nextIsWord && !JOINERS.has(words[i + 1] || '')) {
      cur.qty = Math.min(n, 20); lines.push(cur); cur = null; continue;
    }
    const startsNew = n !== null && (!AMBIGUOUS_NUM.has(w) || nextIsWord) && (!cur || cur.phrase.length > 0);
    if (startsNew) {
      if (cur && cur.phrase.length) lines.push(cur);
      cur = { qty: Math.min(n as number, 20), phrase: [] };
      continue;
    }
    if (JOINERS.has(w) && w !== 'ek') {
      if (cur && cur.phrase.length) { lines.push(cur); cur = null; }
      continue;
    }
    if (!cur) cur = { qty: 1, phrase: [] };
    cur.phrase.push(w);
  }
  if (cur && cur.phrase.length) lines.push(cur);
  return lines
    .map((l) => ({ qty: Math.max(1, l.qty), phrase: l.phrase.filter((w) => !STOP.has(w) && !PARCEL_ON.includes(w)).join(' ') }))
    .filter((l) => l.phrase.length > 0);
}

export function parseVoiceCommand(
  command: string,
  menu: VoiceMenuItem[],
  aliases: Record<string, string> = {},
): VoiceAction {
  const text = normalise(command);
  if (!text) return { kind: 'none', heard: '' };
  const words = text.replace(/[,.]/g, ' ').split(' ').filter(Boolean);

  // 1. Money is never moved by voice (staff could fake "paid").
  if (words.some((w) => PAID_WORDS.includes(w)) && !words.some((w) => BILL_WORDS.includes(w))) {
    return { kind: 'refused', reason: 'Payment voice se mark nahi hota — screen par confirm karein.' };
  }

  // 2. "token 12 ready" / "12 number ready" / "baara number tayyar" — only with an explicit token word
  //    next to the number, or the whole command is just "<number> ready". Never when a dish is named.
  if (words.some((w) => READY_WORDS.includes(w))) {
    let num: number | null = null;
    for (let i = 0; i < words.length; i++) {
      if (!TOKEN_WORDS.includes(words[i].replace(/^#$/, '#'))) continue;
      for (const j of [i + 1, i - 1, i + 2]) {
        const n = words[j] ? readNumber(words[j].replace(/^#/, '')) : null;
        if (n !== null) { num = n; break; }
      }
      if (num !== null) break;
    }
    const hashTok = words.find((w) => /^#\d{1,3}$/.test(w));
    if (num === null && hashTok) num = Number(hashTok.slice(1));
    const rest = words.filter((w) => !READY_WORDS.includes(w) && !TOKEN_WORDS.includes(w));
    if (num === null && rest.length === 1 && readNumber(rest[0]) !== null) num = readNumber(rest[0]);
    const namesDish = splitLines(words.filter((w) => !READY_WORDS.includes(w) && !TOKEN_WORDS.includes(w) && readNumber(w) === null).join(' '))
      .some((l) => !!matchDish(l.phrase, menu.map((m) => ({ ...m, available: true })), aliases).best || matchDish(l.phrase, menu.map((m) => ({ ...m, available: true })), aliases).options.length > 0);
    if (num !== null && num > 0 && !namesDish) return { kind: 'ready', token: num };
  }

  if (hasPhrase(text, CLEAR_PHRASES)) return { kind: 'clear' };
  if (hasPhrase(text, REPEAT_WORDS) && words.length <= 3) return { kind: 'repeat' };
  if (words.some((w) => BILL_WORDS.includes(w)) && words.length <= 4) return { kind: 'bill' };

  const parcelOff = hasPhrase(text, PARCEL_OFF);
  const parcelOn = !parcelOff && words.some((w) => PARCEL_ON.includes(w));

  const removing = words.some((w) => REMOVE_WORDS.includes(w));
  const cleaned = words.filter((w) => !REMOVE_WORDS.includes(w)).join(' ');
  const lines = splitLines(cleaned);

  if (!lines.length) {
    if (parcelOn) return { kind: 'parcel', on: true };
    if (parcelOff) return { kind: 'parcel', on: false };
    return { kind: 'none', heard: text };
  }

  const found: { itemId: string; name: string; qty: number }[] = [];
  const unknown: string[] = [];
  const ambiguous: { phrase: string; qty: number; options: { id: string; name: string }[] }[] = [];
  const soldOut: string[] = [];
  const allOn = menu.map((m) => ({ ...m, available: true }));
  for (const l of lines) {
    // a dish that exists but is sold out is reported as such — never swapped for a look-alike
    const any = matchDish(l.phrase, allOn, aliases);
    if (any.best && menu.find((x) => x.id === any.best!.id)?.available === false) { soldOut.push(any.best.name); continue; }
    const m = matchDish(l.phrase, menu, aliases);
    if (m.best) {
      const prev = found.find((f) => f.itemId === m.best!.id);
      if (prev) prev.qty = Math.min(20, prev.qty + l.qty);
      else found.push({ itemId: m.best.id, name: m.best.name, qty: l.qty });
    } else if (m.options.length > 1) {
      ambiguous.push({ phrase: l.phrase, qty: l.qty, options: m.options.map((o) => ({ id: o.id, name: o.name })) });
    } else if (!(parcelOn && PARCEL_ON.some((p) => l.phrase.includes(p)))) {
      unknown.push(l.phrase);
    }
  }

  if (removing) return found.length ? { kind: 'remove', lines: found, unknown } : { kind: 'none', heard: text };
  if (!found.length && !ambiguous.length && !soldOut.length && (parcelOn || parcelOff)) return { kind: 'parcel', on: parcelOn };
  if (!found.length && !ambiguous.length && !soldOut.length) return { kind: 'none', heard: text };
  const action: VoiceAction = { kind: 'add', lines: found, unknown, ambiguous, parcel: parcelOn ? true : parcelOff ? false : undefined, soldOut };
  return action;
}

/** Spoken confirmation in simple Hinglish, e.g. "2 vada pav, 1 cutting chai". */
export function confirmationText(a: VoiceAction): string {
  switch (a.kind) {
    case 'add': {
      const parts = a.lines.map((l) => `${l.qty} ${l.name}`);
      if (a.parcel) parts.push('parcel');
      if (a.soldOut.length) parts.push(`${a.soldOut.join(', ')} khatam hai`);
      if (a.ambiguous.length) parts.push(`${a.ambiguous[0].phrase} kaunsa?`);
      return parts.join(', ');
    }
    case 'remove': return a.lines.length ? `${a.lines.map((l) => `${l.qty} ${l.name}`).join(', ')} hataya` : 'Kya hatana hai?';
    case 'ready': return `Token ${a.token} ready`;
    case 'parcel': return a.on ? 'Parcel' : 'Parcel hataya';
    case 'bill': return 'Bill';
    case 'clear': return 'Order saaf karna hai? Screen par confirm karein';
    case 'repeat': return 'Pichla order dobara';
    case 'refused': return a.reason;
    default: return 'Samjha nahi';
  }
}
