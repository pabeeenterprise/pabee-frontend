// finalX — pick ONE add-on suggestion for the current cart (QR checkout and counter).
// Expert rules: owner pairs first, learned pairs only with enough data, never sold-out,
// never something already in the cart or from the same category, learned pairs ≤ 50% of the cart (min ₹20),
// veg-only respected, time-of-day sense (no cold coffee before 10 am), dismissed stays dismissed.

export interface AddonMenuItem { id: string; name: string; price: number; category: string; veg?: boolean; available?: boolean }
export interface AddonPair { triggerItemId: string; suggestItemId: string; message?: string; active?: boolean }
export interface LearnedPair { triggerItemId: string; suggestItemId: string; lift: number; support: number }
export interface AddonPick { item: AddonMenuItem; source: 'pair' | 'learned'; message: string; triggerName: string }

const COLD = /cold coffee|lassi|shake|ice|kulfi|juice|cold drink|soda/i;
const MORNING_ONLY = /poha|upma|idli|sheera|sabudana khichdi/i;

export function pickAddon(
  cart: { id: string; qty: number }[],
  menu: AddonMenuItem[],
  pairs: AddonPair[],
  learned: LearnedPair[],
  ctx: { hourIst: number; vegOnly?: boolean; dismissed?: Set<string> },
): AddonPick | null {
  if (!cart.length) return null;
  const byId = new Map(menu.map((m) => [m.id, m]));
  const inCart = new Set(cart.map((c) => c.id));
  const cartCats = new Set(cart.map((c) => byId.get(c.id)?.category).filter(Boolean) as string[]);
  const cartTotal = cart.reduce((s, c) => s + (byId.get(c.id)?.price || 0) * c.qty, 0);

  // price cap only for learned pairs: the owner chose their own pairs (a ₹15 chai with a ₹25 vada pav is normal)
  const ok = (s: AddonMenuItem | undefined, learnedPair = false): s is AddonMenuItem => {
    if (!s || s.available === false) return false;
    if (inCart.has(s.id)) return false;
    if (cartCats.has(s.category)) return false;
    if (ctx.vegOnly && s.veg === false) return false;
    if (learnedPair && s.price > Math.max(cartTotal * 0.5, 20)) return false;
    if (ctx.dismissed?.has(s.id)) return false;
    if (COLD.test(s.name) && ctx.hourIst < 10) return false;
    if (MORNING_ONLY.test(s.name) && ctx.hourIst >= 12) return false;
    return true;
  };

  // most recently added trigger first feels natural ("you just added vada pav…")
  const triggers = [...cart].reverse().map((c) => c.id);
  for (const t of triggers) {
    const p = pairs.find((x) => x.active !== false && x.triggerItemId === t && ok(byId.get(x.suggestItemId)));
    if (p) {
      const item = byId.get(p.suggestItemId)!;
      return { item, source: 'pair', message: p.message || `Add ${item.name} ₹${item.price}?`, triggerName: byId.get(t)?.name || '' };
    }
  }
  const good = learned.filter((l) => l.support >= 30 && l.lift > 1.2).sort((a, b) => b.lift - a.lift);
  for (const t of triggers) {
    const l = good.find((x) => x.triggerItemId === t && ok(byId.get(x.suggestItemId), true));
    if (l) {
      const item = byId.get(l.suggestItemId)!;
      return { item, source: 'learned', message: `Often taken with ${byId.get(t)?.name}: add ${item.name} ₹${item.price}?`, triggerName: byId.get(t)?.name || '' };
    }
  }
  return null;
}
