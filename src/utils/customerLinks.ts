export type LinkPlatform =
  | 'google'
  | 'instagram'
  | 'youtube'
  | 'facebook'
  | 'telegram'
  | 'whatsapp'
  | 'website';

export interface ParsedCustomerLink {
  url: string;
  platform: LinkPlatform;
  title: string;
  subtitle: string;
  bgColor: string;
  textColor: string;
  borderColor?: string;
}

import { normalizeIndianMobile } from './validation';

export function normalizeLinkUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  // finalX (OU-38): a mobile number typed into a link slot becomes a WhatsApp chat link
  // instead of silently disappearing.
  if (/^[+\d][\d\s-]{8,15}$/.test(trimmed)) {
    const mobile = normalizeIndianMobile(trimmed);
    return mobile ? `https://wa.me/91${mobile}` : '';
  }
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return '';
}

function extractHandle(urlObj: URL): string {
  const parts = urlObj.pathname
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return urlObj.hostname.replace(/^www\./, '');

  const first = parts[0];
  if (first.startsWith('@')) return first;
  if (['channel', 'c', 'user', 'pages', 'p', 'reel', 'reels', 'r'].includes(first.toLowerCase())) {
    return parts[1] ? `@${parts[1].replace(/^@/, '')}` : urlObj.hostname.replace(/^www\./, '');
  }
  return `@${first.replace(/^@/, '')}`;
}

export function parseCustomerLink(raw: string): ParsedCustomerLink | null {
  const normalized = normalizeLinkUrl(raw);
  if (!normalized) return null;

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const full = normalized.toLowerCase();

  // Google Reviews (g.page, maps.app.goo.gl, google.com/maps, search.google.com/local/writereview)
  if (
    host === 'g.page' ||
    host.endsWith('.g.page') ||
    host === 'maps.app.goo.gl' ||
    (host.includes('google.') &&
      (full.includes('review') || full.includes('/maps') || full.includes('local')))
  ) {
    return {
      url: normalized,
      platform: 'google',
      title: 'Rate us on Google',
      subtitle: 'Takes 10 seconds',
      bgColor: '#FFFFFF',
      textColor: '#D97706',
      borderColor: '#E5E7EB',
    };
  }

  if (host === 'instagram.com' || host.endsWith('.instagram.com') || host === 'instagr.am') {
    return {
      url: normalized,
      platform: 'instagram',
      title: 'Follow on Instagram',
      subtitle: extractHandle(parsed),
      bgColor: '#D62976',
      textColor: '#FFFFFF',
    };
  }

  if (host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be') {
    return {
      url: normalized,
      platform: 'youtube',
      title: 'Watch us on YouTube',
      subtitle: extractHandle(parsed),
      bgColor: '#DC2626',
      textColor: '#FFFFFF',
    };
  }

  if (host === 'facebook.com' || host.endsWith('.facebook.com') || host === 'fb.com') {
    return {
      url: normalized,
      platform: 'facebook',
      title: 'Follow on Facebook',
      subtitle: extractHandle(parsed),
      bgColor: '#1877F2',
      textColor: '#FFFFFF',
    };
  }

  if (host === 't.me' || host === 'telegram.me' || host === 'telegram.org') {
    return {
      url: normalized,
      platform: 'telegram',
      title: 'Join on Telegram',
      subtitle: extractHandle(parsed),
      bgColor: '#229ED9',
      textColor: '#FFFFFF',
    };
  }

  if (host === 'wa.me' || host.includes('whatsapp.com')) {
    return {
      url: normalized,
      platform: 'whatsapp',
      title: 'Message on WhatsApp',
      subtitle: 'Tap to open chat',
      bgColor: '#25D366',
      textColor: '#FFFFFF',
    };
  }

  return {
    url: normalized,
    platform: 'website',
    title: 'Visit our link',
    subtitle: host,
    bgColor: '#18181B',
    textColor: '#FFFFFF',
  };
}

export function sanitizeLinksArray(links: unknown): string[] {
  if (!Array.isArray(links)) return [];
  return links
    .map((item) => (typeof item === 'string' ? normalizeLinkUrl(item) : ''))
    .filter(Boolean)
    .slice(0, 3);
}