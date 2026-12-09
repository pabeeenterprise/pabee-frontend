export interface CheckinConfig {
    enabled: boolean;
    reminderMsg: string;
    offerTemplateIdx: 0 | 1 | 2;
    offerItemId: string | null;
    offerPrice: number;
    highlightAfterMin: 15 | 20 | 30;
    whoCanSend: 'all' | 'owner';
    closeHourIst: number;
  }
  
  export interface CheckinMenuItem {
    id: string;
    name: string;
    price: number;
    available: boolean;
  }
  
  export const OFFER_TEMPLATES = [
    'Something sweet? {i} at ₹{p}',
    'Chai time! {i} at ₹{p}',
    'Just for you: {i} at ₹{p}',
  ] as const;
  
  export const OFFER_TEMPLATE_LABELS = [
    'Something sweet?',
    'Chai time!',
    'Just for you',
  ] as const;
  
  export function formatOfferMessage(
    templateIdx: 0 | 1 | 2,
    itemName: string,
    offerPrice: number
  ): string {
    return OFFER_TEMPLATES[templateIdx]
      .replace('{i}', itemName || 'Special Item')
      .replace('{p}', String(offerPrice || 0));
  }
  
  export function cleanIndianPhone(raw?: string | null): string {
    const digits = String(raw || '').replace(/\D/g, '');
    if (!digits || /^0+$/.test(digits)) return '';
    if (digits.length === 10) return `91${digits}`;
    if (digits.length === 12 && digits.startsWith('91')) return digits;
    return '';
  }