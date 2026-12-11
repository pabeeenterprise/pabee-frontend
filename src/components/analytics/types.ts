export type Weekday = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';

export type PresetKey = '7' | '14' | '28' | 'all' | 'custom';
export type CompareKey = 'prev' | 'week' | 'month' | 'custom';

export interface FilterState {
  preset: PresetKey;
  start: string;
  end: string;
  compare: CompareKey;
  cstart: string;
}

export interface DateRangeWindow {
  days: number;
  curStart: string;
  curEnd: string;
  prevStart: string;
  prevEnd: string;
  curLabel: string;
  prevLabel: string;
  dataMin: string;
  today: string;
  prevPartial: boolean;
  overlap: boolean;
}

export interface RawOrderItem {
  id?: string;
  name: string;
  price: number;
  qty: number;
}

export interface RawOrder {
  id: string;
  token?: number;
  total: number;
  paymentMode: string;
  kitchenStatus: string;
  customerName?: string;
  customerPhone?: string;
  tableId?: string | null;
  promoCode?: string | null;
  discountAmount?: number;
  discount?: number;
  packingFee?: number;
  items?: RawOrderItem[];
  createdAt?: string | Date;
  created_at?: string | Date;
}

export interface RawCheckinOrder {
  id?: string;
  servedAt?: string | Date | null;
  total?: number;
  tableId?: string | null;
  customerPhone?: string | null;
  hasPush?: boolean;
  reminderSentAt?: string | Date | null;
  offerSentAt?: string | Date | null;
  visitedAt?: string | Date | null;
  reorderedAmount?: number;
}

export interface RawExpense {
  id?: string;
  amount: number;
  category?: string;
  description?: string | null;
  date?: string | Date;
}

export interface RawRecipeEntry {
  inventoryItemId: string;
  quantityUsed: number;
}

export interface RawMenuItem {
  id: string;
  name: string;
  price: number;
  costPrice?: number | null;
  available?: boolean;
  recipes?: RawRecipeEntry[];
}

export interface RawInventoryItem {
  id: string;
  name: string;
  unit: string;
  currentStock: number;
  minAlert: number;
  costPerUnit: number;
}

export interface NormalizedOrder {
  id: string;
  token?: number;
  createdAt: string;
  date: string;
  hour: number;
  weekday: Weekday;
  total: number;
  pay: 'Cash' | 'UPI' | 'Online';
  paymentModeRaw: string;
  cancelled: boolean;
  channel: 'Counter POS' | 'Takeaway QR' | 'Table QR';
  tableId: string;
  custId: string;
  custName: string;
  cookNote: string;
  promo: string;
  discount: number;
  packing: number;
  items: RawOrderItem[];
}

export interface NormalizedCheckin {
  date: string;
  bill: number;
  nudge: 'Offer' | 'Reminder' | '';
  minutes: number | null;
  push: boolean;
  visited: boolean;
  reordered: number;
}

export interface NormalizedExpense {
  date: string;
  amount: number;
  label: string;
}

export type DishVerdict = 'Star' | 'Crowd-puller' | 'Hidden gem' | 'Weak';
export type StockStatus = 'Low now' | 'Restock now' | 'Restock soon' | 'OK' | 'Not in a recipe';

export interface DailyPoint {
  date: string;
  revenue: number;
  orders: number;
  prevDate: string;
  prevRevenue: number;
}

export interface HeatCell {
  weekday: Weekday;
  hour: number;
  avgOrders: number;
  avgRevenue: number;
}

export interface DishReportRow {
  dish: string;
  qty: number;
  perDay: number;
  revenue: number;
  share: number;
  price: number;
  cost: number | null;
  costSource: 'Recipe' | 'Cost price' | null;
  profitPerPlate: number | null;
  profit: number | null;
  foodCostPct: number | null;
  qtyPrev: number;
  qtyChg: number | null;
  verdict: DishVerdict;
}

export interface IngredientReportRow {
  id: string;
  name: string;
  unit: string;
  used: number;
  perDay: number;
  usedChg: number | null;
  cost: number;
  stock: number;
  daysLeft: number | null;
  status: StockStatus;
}

export interface AnalyticsReport {
  kpis: {
    revenue: number;
    revenueChg: number | null;
    direction: 'up' | 'down' | null;
    absChg: number | null;
    orders: number;
    ordersChg: number | null;
    avgBill: number;
    avgBillChg: number | null;
    customers: number;
    repeatCustomers: number;
    repeatPct: number;
    repeatChgPts: number | null;
    cancelled: number;
    cancelledPct: number;
    cancelledValue: number;
    discount: number;
    packing: number;
    cash: number;
  };
  currentOrders: NormalizedOrder[];
  daily: DailyPoint[];
  heat: HeatCell[];
  hours: number[];
  peaks: {
    peakDay: string;
    peakHour: string;
    peakAvg: number;
    slowHour: string;
    slowAvg: number;
    bestDay: string;
    bestRev: number;
    worstDay: string;
    worstRev: number;
  } | null;
  menu: DishReportRow[];
  gem: DishReportRow | null;
  weak: DishReportRow | null;
  up: DishReportRow | null;
  down: DishReportRow | null;
  costly: DishReportRow | null;
  uncosted: number;
  food: {
    cost: number;
    pct: number;
    chgPts: number | null;
    profit: number;
    coverage: number;
  };
  ingredients: IngredientReportRow[];
  restock: IngredientReportRow[];
  ingredientCost: number;
  payments: Array<{ mode: string; revenue: number; orders: number; share: number }>;
  channels: Array<{ channel: string; revenue: number; orders: number; avgBill: number; share: number }>;
  promos: Array<{ code: string; uses: number; sales: number; discount: number; avgBill: number }>;
  regulars: Array<{ id: string; name: string; visits: number; spent: number; last: string }>;
  checkin: {
    served: number;
    nudged: number;
    nudgedPct: number;
    visited: number;
    visitedPct: number;
    reordered: number;
    reorderPct: number;
    reorderPts: number | null;
    extra: number;
    extraChg: number | null;
    avgExtra: number;
    lift: number;
    missed: number;
    missedValue: number;
  };
  funnel: Array<{ step: string; tables: number; share: number }>;
  types: Array<{ nudge: string; sent: number; reorderPct: number; avgExtra: number; extra: number }>;
  via: Array<{ via: string; sent: number; visitedPct: number; reorderPct: number }>;
  timing: Array<{ bucket: string; from: number; sent: number; reorderPct: number; best: boolean }>;
  tip: { bucket: string; rate: number; setting: 15 | 20 | 30 } | null;
  profit: { expenses: number; after: number; afterChg: number | null };
  expenseCats: Array<{ label: string; amount: number; share: number }>;
  winback: Array<{ id: string; name: string; orders: number; gap: number; away: number }>;
}