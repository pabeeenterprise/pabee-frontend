export interface LiveMenuDish {
    id: string;
    name: string;
    price: number;
    category: string;
    veg: boolean;
    prep?: string;
    available?: boolean;
  }
  
  export interface SavedHistoryLine {
    id?: string;
    menuItemId?: string;
    name: string;
    price?: number;
    qty?: number;
  }
  
  export interface SavedOrderHistoryEntry {
    id: string;
    vendorId: string;
    date: string;
    summary?: string;
    total?: number;
    rawItems?: SavedHistoryLine[];
  }
  
  export interface ResolvedUsualItem {
    dish: LiveMenuDish;
    qty: number;
  }
  
  export interface ResolvedUsualOrder {
    items: ResolvedUsualItem[];
    skippedNames: string[];
    liveTotal: number;
    summaryText: string;
    priceChanged: boolean;
  }
  
  export function resolveUsualOrder(
    vendorId: string,
    liveMenu: LiveMenuDish[]
  ): ResolvedUsualOrder | null {
    if (!vendorId || liveMenu.length === 0) return null;
  
    let history: SavedOrderHistoryEntry[] = [];
    try {
      history = JSON.parse(localStorage.getItem('pabee_order_history') || '[]');
    } catch {
      return null;
    }
  
    const lastOrder = history.find(
      (entry) => entry?.vendorId === vendorId && Array.isArray(entry.rawItems) && entry.rawItems.length > 0
    );
    if (!lastOrder || !lastOrder.rawItems) return null;
  
    const items: ResolvedUsualItem[] = [];
    const skippedNames: string[] = [];
    let liveTotal = 0;
    let priceChanged = false;
  
    for (const saved of lastOrder.rawItems) {
      const qty = Math.max(1, Math.floor(Number(saved.qty) || 1));
      const savedId = saved.id || saved.menuItemId;
      const liveDish =
        (savedId ? liveMenu.find((m) => m.id === savedId) : undefined) ||
        liveMenu.find((m) => m.name.trim().toLowerCase() === (saved.name || '').trim().toLowerCase());
  
      if (!liveDish || liveDish.available === false) {
        if (saved.name) skippedNames.push(saved.name);
        continue;
      }
  
      const livePrice = Number(liveDish.price) || 0;
      if (typeof saved.price === 'number' && Math.round(saved.price) !== Math.round(livePrice)) {
        priceChanged = true;
      }
  
      items.push({ dish: liveDish, qty });
      liveTotal += livePrice * qty;
    }
  
    if (items.length === 0) return null;
  
    return {
      items,
      skippedNames,
      liveTotal: Math.round(liveTotal),
      summaryText: items.map((x) => `${x.qty}× ${x.dish.name}`).join(' • '),
      priceChanged,
    };
  }