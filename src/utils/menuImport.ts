// finalX — turn text read from a menu photo / PDF into draft menu items.
// Pure functions: OCR (photo) and PDF text extraction happen elsewhere; this only parses lines.
// Nothing here publishes anything: the owner reviews every row first.

import { transliterate } from './voiceCommand';

export interface DraftItem {
  key: string;
  name: string;
  price: number | null;
  category: string;
  veg: boolean;
  code: string;
  include: boolean;
  issues: string[];        // shown highlighted in the review table
  source: string;          // the original line, so the owner can compare
}

const NON_VEG = /\b(chicken|chiken|mutton|egg|eggs|anda|omelette|omlet|omelet|fish|prawn|prawns|keema|kheema|kabab|kebab|tandoori chicken|bhurji anda|non veg|non-veg|nonveg|murg|gosht|bombil|surmai|pomfret)\b/i;
const NOT_DISH = /\b(gst|tax|total|thank|thanks|visit again|phone|ph|tel|mob|mobile|contact|call|whatsapp|address|timing|timings|open|closed|fssai|gstin|www|http|@|order online|home delivery|all prices|inclusive|exclusive|menu card|price list|since|estd|est|established)\b/i;
const DEV_DIGITS = '०१२३४५६७८९';

function toAsciiDigits(s: string) {
  return s.replace(/[०-९]/g, (d) => String(DEV_DIGITS.indexOf(d)));
}

function titleCase(s: string) {
  return s
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(^|[\s(/-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
}

function cleanName(raw: string) {
  return raw
    .replace(/^[\s\-–—•*·.,:;|]*\d{1,2}[.)]\s+/, '')     // "1. Poha" / "12) Misal"
    .replace(/[.·…_]{2,}/g, ' ')                           // dotted leaders
    .replace(/\b(rs\.?|inr|₹|\/-|-\/)/gi, ' ')
    .replace(/[|:;*•·~`^_=<>{}[\]"“”‘’]+/g, ' ')                 // OCR specks
    .replace(/(^|\s)[^\p{L}\p{N}()]{1,3}(?=\s|$)/gu, ' ')         // lone symbol groups
    .replace(/\s[-–—]\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function looksLikeHeader(line: string) {
  const t = line.trim();
  if (!t || /\d/.test(toAsciiDigits(t))) return false;
  if (t.length > 32) return false;
  const letters = t.replace(/[^\p{L}\p{M}]/gu, '');
  if (letters.length < 3) return false;
  return /:$/.test(t) || t === t.toUpperCase() || /^(special|specials|snacks|drinks|beverages|breakfast|chinese|south indian|mains|meals|thali|desserts|sweets|starters|rolls|sandwich|sandwiches|pav|chaat|juices|shakes|tea|coffee)\b/i.test(t);
}

// junk from OCR: too few letters compared to the line
function junkScore(s: string) {
  const letters = (s.match(/[\p{L}\p{M}]/gu) || []).length;
  return letters / Math.max(1, s.replace(/\s/g, '').length);
}

export function suggestCodes(names: string[], existing: string[] = []): string[] {
  const taken = new Set(existing.map((c) => c.toUpperCase()));
  return names.map((n) => {
    const words = transliterate(n).replace(/\(.*?\)/g, ' ').replace(/[^A-Za-z\s]/g, ' ').split(/\s+/).filter(Boolean);
    const size = /\((half|full|small|large|regular)\)/i.exec(n)?.[1]?.[0]?.toUpperCase() || '';
    let base = words.map((w) => w[0]).join('').toUpperCase().slice(0, 4) || 'X';
    if (base.length === 1 && words[0]) base = words[0].slice(0, 2).toUpperCase();
    let code = base + size;
    let k = 2;
    while (taken.has(code)) {
      const longer = words[0] ? (words[0].slice(0, k) + words.slice(1).map((w) => w[0]).join('')).toUpperCase() + size : '';
      code = longer && !taken.has(longer) ? longer : `${base}${size}${k}`;
      k++;
      if (k > 6) code = `${base}${size}${taken.size}`;
    }
    taken.add(code);
    return code;
  });
}

export function parseMenuText(text: string, existingCodes: string[] = []): DraftItem[] {
  const out: Omit<DraftItem, 'code'>[] = [];
  let category = 'Menu';
  const lines = toAsciiDigits(text).split(/\r?\n/).map((l) => l.replace(/\t/g, ' ').trim()).filter(Boolean);

  for (const line of lines) {
    if (NOT_DISH.test(line)) continue;
    if (/(?:\d[\s-]?){8,}/.test(line)) continue;   // phone numbers
    if (looksLikeHeader(line)) { category = titleCase(line.replace(/[:\-–—]+$/, '')); continue; }

    // half / full on one line: "Misal Pav 40/70", "Pav Bhaji Half 60 Full 100"
    const hf = /^(.*?)(?:half|h)\s*[-:]?\s*(\d{1,4})\s*(?:\/|,|\s)\s*(?:full|f)\s*[-:]?\s*(\d{1,4})\s*$/i.exec(line)
      || /^(.*?[\p{L})].*?)\s+(?:rs\.?\s*|₹\s*)?(\d{1,4})\s*\/\s*(?:rs\.?\s*|₹\s*)?(\d{1,4})\s*(?:\/-)?\s*$/iu.exec(line);
    if (hf) {
      const name = cleanName(hf[1]);
      const a = Number(hf[2]), b = Number(hf[3]);
      if (name.length >= 2) {
        const issues: string[] = [];
        if (a >= b) issues.push('Check half/full prices');
        out.push({ key: `${out.length}`, name: `${titleCase(name)} (Half)`, price: a, category, veg: !NON_VEG.test(name), include: true, issues: [...issues], source: line });
        out.push({ key: `${out.length}`, name: `${titleCase(name)} (Full)`, price: b, category, veg: !NON_VEG.test(name), include: true, issues: [...issues], source: line });
        continue;
      }
    }

    // single price: last number on the line, 1–4 digits
    const m = /^(.*?[\p{L})].*?)[\s.\-–—:|]*(?:rs\.?\s*|₹\s*|inr\s*)?(\d{1,4})(?:\.\d{1,2})?\s*(?:\/-|-\/|rs\.?)?\s*$/iu.exec(line);
    if (m) {
      const name = cleanName(m[1]);
      const price = Number(m[2]);
      if (name.length < 2) continue;
      const issues: string[] = [];
      if (price < 5) issues.push('Price looks too low');
      if (price > 1500) issues.push('Price looks too high');
      if (junkScore(name) < 0.6) issues.push('Name unclear — check spelling');
      if (/\d{2,}/.test(name)) issues.push('Name has numbers — old price crossed out?');
      out.push({ key: `${out.length}`, name: titleCase(name), price, category, veg: !NON_VEG.test(name), include: true, issues, source: line });
      continue;
    }

    // dish without a price (OCR missed it, or "price on request"); addresses have commas → skip
    if (/,/.test(line)) continue;
    const name = cleanName(line);
    if (name.length >= 3 && junkScore(name) >= 0.7 && name.split(' ').length <= 6) {
      out.push({ key: `${out.length}`, name: titleCase(name), price: null, category, veg: !NON_VEG.test(name), include: true, issues: ['Price missing'], source: line });
    }
  }

  // duplicates (same name twice, e.g. photo of two pages overlapping)
  const seen = new Map<string, number>();
  out.forEach((d, i) => {
    const k = d.name.toLowerCase();
    if (seen.has(k)) { d.issues.push('Appears twice'); d.include = false; } else seen.set(k, i);
  });

  const codes = suggestCodes(out.map((d) => d.name), existingCodes);
  return out.map((d, i) => ({ ...d, code: codes[i] }));
}
