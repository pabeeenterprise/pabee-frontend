// finalX (OU-42): money counts only when it has actually been collected.
export type PaymentState = 'PAID' | 'UNPAID' | 'REFUNDED' | string | undefined | null;

export function isOrderPaid(o: { paymentStatus?: PaymentState }): boolean {
  return String(o.paymentStatus || '').toUpperCase() === 'PAID';
}

export function isOrderCancelled(o: { kitchenStatus?: string }): boolean {
  const s = String(o.kitchenStatus || '').toLowerCase();
  return s === 'cancelled' || s === 'rejected';
}

export function isOrderServed(o: { kitchenStatus?: string }): boolean {
  return String(o.kitchenStatus || '').toLowerCase() === 'completed';
}

export const formatINR = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
