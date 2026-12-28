import {
    WEEKDAYS,
    FULL_WEEKDAYS,
    toDateKey,
    addDays,
    diffDays,
    weekdayOf,
    round1,
    pctOf,
    pctChange,
    fmtHourRange,
    normKey,
    parseCustomerAndNote,
    median,
  } from './formatters';
  import type {
    AnalyticsReport,
    DateRangeWindow,
    DishVerdict,
    NormalizedCheckin,
    NormalizedExpense,
    NormalizedOrder,
    RawCheckinOrder,
    RawExpense,
    RawInventoryItem,
    RawMenuItem,
    RawOrder,
    RawRecipeEntry,
    StockStatus,
  } from './types';
  
  export function normalizeOrder(raw: RawOrder): NormalizedOrder | null {
    const ts = raw.createdAt || raw.created_at;
    if (!ts) return null;
    const dt = new Date(ts);
    if (Number.isNaN(dt.getTime())) return null;
  
    const date = toDateKey(dt);
    const digits = (raw.customerPhone || '').replace(/\D/g, '');
    const isAnonPhone = digits === '0000000000' || digits === '';
    const tableId = (raw.tableId || '').trim() || 'Counter';
    const payUpper = (raw.paymentMode || '').toUpperCase();
  
    const channel: NormalizedOrder['channel'] =
      isAnonPhone && (tableId === 'Counter' || tableId === 'Parcel')
        ? 'Counter POS'
        : tableId.includes('Parcel') || tableId === 'Counter' || tableId === 'Table-Unknown'
        ? 'Takeaway QR'
        : 'Table QR';
  
    const statusLower = (raw.kitchenStatus || '').toLowerCase();
    // finalX (OU-42): orders still in the kitchen are not "served" revenue yet.
    if (statusLower === 'pending' || statusLower === 'preparing' || statusLower === 'received') return null;
    const { cleanName, note } = parseCustomerAndNote(raw.customerName);
  
    return {
      id: raw.id,
      token: raw.token,
      createdAt: dt.toISOString(),
      date,
      hour: dt.getHours(),
      weekday: weekdayOf(date),
      total: Number(raw.total) || 0,
      pay: payUpper === 'CASH' ? 'Cash' : payUpper === 'UPI' ? 'UPI' : 'Online',
      paymentModeRaw: payUpper || 'CASH',
      cancelled: statusLower === 'cancelled' || statusLower === 'rejected',
      channel,
      tableId,
      custId: digits.length >= 10 && digits !== '0000000000' ? digits : '',
      custName: cleanName,
      cookNote: note,
      promo: (raw.promoCode || '').trim(),
      discount: Number(raw.discountAmount ?? raw.discount ?? 0) || 0,
      packing: Number(raw.packingFee ?? 0) || 0,
      items: raw.items || [],
    };
  }
  
  export function normalizeCheckin(raw: RawCheckinOrder): NormalizedCheckin | null {
    if (!raw.servedAt) return null;
    const served = new Date(raw.servedAt);
    if (Number.isNaN(served.getTime())) return null;
    const nudgeTs = raw.offerSentAt || raw.reminderSentAt;
  
    return {
      date: toDateKey(served),
      bill: Number(raw.total) || 0,
      nudge: raw.offerSentAt ? 'Offer' : raw.reminderSentAt ? 'Reminder' : '',
      minutes: nudgeTs
        ? Math.max(0, (new Date(nudgeTs).getTime() - served.getTime()) / 60000)
        : null,
      push: Boolean(raw.hasPush),
      visited: Boolean(raw.visitedAt),
      reordered: Number(raw.reorderedAmount) || 0,
    };
  }
  
  export function normalizeExpense(raw: RawExpense): NormalizedExpense | null {
    if (!raw.date || raw.category === 'CASH_IN') return null;
    const dt = new Date(raw.date);
    if (Number.isNaN(dt.getTime())) return null;
    const desc = (raw.description || '').replace(/^Other:\s*/i, '').trim();
  
    return {
      date: toDateKey(dt),
      amount: Number(raw.amount) || 0,
      label: raw.category === 'Other' ? desc || 'Other' : raw.category || 'Other',
    };
  }
  
  export function computeAnalyticsReport(params: {
    orders: NormalizedOrder[];
    checkins: NormalizedCheckin[];
    expenses: NormalizedExpense[];
    menuItems: RawMenuItem[];
    inventory: RawInventoryItem[];
    recipesByMenuId: Record<string, RawRecipeEntry[]>;
    win: DateRangeWindow;
    todayIso: string;
  }): AnalyticsReport {
    const { orders, checkins, expenses, menuItems, inventory, recipesByMenuId, win, todayIso } = params;
  
    const inCur = (d: string) => d >= win.curStart && d <= win.curEnd;
    const inPrev = (d: string) => d >= win.prevStart && d <= win.prevEnd;
    const sumBy = <T,>(arr: T[], fn: (x: T) => number) => arr.reduce((acc, x) => acc + fn(x), 0);
  
    // Inventory & dish cost lookup
    const invById: Record<string, RawInventoryItem> = {};
    for (const item of inventory) invById[item.id] = item;
  
    const menuByName: Record<string, RawMenuItem> = {};
    for (const dish of menuItems) menuByName[normKey(dish.name)] = dish;
  
    const dishCostMap: Record<string, { cost: number; source: 'Recipe' | 'Cost price' }> = {};
    for (const dish of menuItems) {
      const rec = recipesByMenuId[dish.id];
      if (rec && rec.length > 0) {
        const cost = rec.reduce(
          (acc, r) => acc + r.quantityUsed * (Number(invById[r.inventoryItemId]?.costPerUnit) || 0),
          0
        );
        dishCostMap[normKey(dish.name)] = { cost, source: 'Recipe' };
      } else if (Number(dish.costPrice) > 0) {
        dishCostMap[normKey(dish.name)] = { cost: Number(dish.costPrice), source: 'Cost price' };
      }
    }
  
    // Food cost helper
    const calcFood = (pred: (d: string) => boolean) => {
      let cost = 0;
      let rev = 0;
      let allRev = 0;
      for (const o of orders) {
        if (o.cancelled || !pred(o.date)) continue;
        for (const item of o.items) {
          const qty = Number(item.qty) || 1;
          const lineRev = (Number(item.price) || 0) * qty;
          allRev += lineRev;
          const c = dishCostMap[normKey(item.name)];
          if (c) {
            cost += c.cost * qty;
            rev += lineRev;
          }
        }
      }
      return { cost, rev, allRev, pct: pctOf(cost, rev) };
    };
  
    const foodCur = calcFood(inCur);
    const foodPrev = calcFood(inPrev);
    const food = {
      cost: Math.round(foodCur.cost),
      pct: round1(foodCur.pct),
      chgPts: foodPrev.rev ? round1(foodCur.pct - foodPrev.pct) : null,
      profit: Math.round(foodCur.rev - foodCur.cost),
      coverage: round1(pctOf(foodCur.rev, foodCur.allRev)),
    };
  
    // Period summary helper
    const summarize = (pred: (d: string) => boolean) => {
      const all = orders.filter((o) => pred(o.date));
      const done = all.filter((o) => !o.cancelled);
      const canc = all.filter((o) => o.cancelled);
      const rev = sumBy(done, (o) => o.total);
      const visitsByCust: Record<string, number> = {};
      for (const o of done) {
        if (o.custId) visitsByCust[o.custId] = (visitsByCust[o.custId] || 0) + 1;
      }
      const custIds = Object.keys(visitsByCust);
      const rep = custIds.filter((id) => visitsByCust[id] > 1).length;
  
      return {
        done,
        rev,
        n: done.length,
        aov: done.length ? rev / done.length : 0,
        canc: canc.length,
        cancPct: pctOf(canc.length, all.length),
        cancVal: sumBy(canc, (o) => o.total),
        disc: sumBy(done, (o) => o.discount),
        pack: sumBy(done, (o) => o.packing),
        custs: custIds.length,
        rep,
        repPct: pctOf(rep, custIds.length),
        cash: sumBy(
          done.filter((o) => o.pay === 'Cash'),
          (o) => o.total
        ),
      };
    };
  
    const cur = summarize(inCur);
    const prev = summarize(inPrev);
    const revChg = pctChange(cur.rev, prev.rev);
  
    const kpis = {
      revenue: cur.rev,
      revenueChg: revChg,
      direction: prev.rev ? ((cur.rev >= prev.rev ? 'up' : 'down') as 'up' | 'down') : null,
      absChg: prev.rev ? Math.abs(revChg || 0) : null,
      orders: cur.n,
      ordersChg: pctChange(cur.n, prev.n),
      avgBill: Math.round(cur.aov),
      avgBillChg: pctChange(cur.aov, prev.aov),
      customers: cur.custs,
      repeatCustomers: cur.rep,
      repeatPct: round1(cur.repPct),
      repeatChgPts: prev.custs ? round1(cur.repPct - prev.repPct) : null,
      cancelled: cur.canc,
      cancelledPct: round1(cur.cancPct),
      cancelledValue: cur.cancVal,
      discount: cur.disc,
      packing: cur.pack,
      cash: cur.cash,
    };
  
    // Daily series
    const revByDay: Record<string, { revenue: number; orders: number }> = {};
    for (const o of orders) {
      if (o.cancelled) continue;
      const bucket = revByDay[o.date] || (revByDay[o.date] = { revenue: 0, orders: 0 });
      bucket.revenue += o.total;
      bucket.orders += 1;
    }
  
    const daily = Array.from({ length: win.days }, (_, idx) => {
      const date = addDays(win.curStart, idx);
      const prevDate = addDays(win.prevStart, idx);
      return {
        date,
        revenue: revByDay[date]?.revenue || 0,
        orders: revByDay[date]?.orders || 0,
        prevDate,
        prevRevenue: revByDay[prevDate]?.revenue || 0,
      };
    });
  
    // Rush-hour heatmap
    const weekdayCounts: Record<string, number> = {};
    for (let i = 0; i < win.days; i++) {
      const wd = weekdayOf(addDays(win.curStart, i));
      weekdayCounts[wd] = (weekdayCounts[wd] || 0) + 1;
    }
  
    let minHour = 24;
    let maxHour = 0;
    for (const o of orders) {
      if (o.hour < minHour) minHour = o.hour;
      if (o.hour > maxHour) maxHour = o.hour;
    }
    if (minHour > maxHour) {
      minHour = 8;
      maxHour = 22;
    }
    const hours = Array.from({ length: maxHour - minHour + 1 }, (_, i) => minHour + i);
  
    const cellStats: Record<string, { n: number; rev: number }> = {};
    for (const o of cur.done) {
      const k = `${o.weekday}|${o.hour}`;
      const cell = cellStats[k] || (cellStats[k] = { n: 0, rev: 0 });
      cell.n += 1;
      cell.rev += o.total;
    }
  
    const heat = WEEKDAYS.flatMap((wd) =>
      hours.map((hr) => {
        const c = cellStats[`${wd}|${hr}`] || { n: 0, rev: 0 };
        const denom = weekdayCounts[wd] || 1;
        return {
          weekday: wd,
          hour: hr,
          avgOrders: round1(c.n / denom),
          avgRevenue: Math.round(c.rev / denom),
        };
      })
    );
  
    let peaks: AnalyticsReport['peaks'] = null;
    if (cur.n > 0 && heat.length > 0) {
      const busiest = heat.reduce((best, c) => (c.avgOrders > best.avgOrders ? c : best));
      const innerHours = hours.length > 2 ? hours.slice(1, -1) : hours;
      const slowest = innerHours
        .map((h) => {
          const rows = heat.filter((c) => c.hour === h);
          return { h, avg: rows.reduce((s, r) => s + r.avgOrders, 0) / (rows.length || 1) };
        })
        .reduce((low, x) => (x.avg < low.avg ? x : low));
  
      const revByWd: Record<string, { s: number; n: number }> = {};
      for (const d of daily) {
        const wd = weekdayOf(d.date);
        const entry = revByWd[wd] || (revByWd[wd] = { s: 0, n: 0 });
        entry.s += d.revenue;
        entry.n += 1;
      }
      const wdAvgs = Object.entries(revByWd).map(([w, v]) => ({
        w: w as keyof typeof FULL_WEEKDAYS,
        a: v.s / (v.n || 1),
      }));
      const bestWd = wdAvgs.reduce((a, b) => (b.a > a.a ? b : a));
      const worstWd = wdAvgs.reduce((a, b) => (b.a < a.a ? b : a));
  
      peaks = {
        peakDay: FULL_WEEKDAYS[busiest.weekday],
        peakHour: fmtHourRange(busiest.hour),
        peakAvg: busiest.avgOrders,
        slowHour: fmtHourRange(slowest.h),
        slowAvg: round1(slowest.avg),
        bestDay: `${FULL_WEEKDAYS[bestWd.w]}s`,
        bestRev: Math.round(bestWd.a),
        worstDay: `${FULL_WEEKDAYS[worstWd.w]}s`,
        worstRev: Math.round(worstWd.a),
      };
    }
  
    // Menu engineering
    const dishAcc: Record<string, { dish: string; qty: number; revenue: number; qtyPrev: number }> = {};
    for (const o of orders) {
      if (o.cancelled) continue;
      const isC = inCur(o.date);
      const isP = inPrev(o.date);
      if (!isC && !isP) continue;
      for (const item of o.items) {
        const dishName = (item.name || '').trim();
        if (!dishName) continue;
        const qty = Number(item.qty) || 1;
        const entry = dishAcc[dishName] || (dishAcc[dishName] = { dish: dishName, qty: 0, revenue: 0, qtyPrev: 0 });
        if (isC) {
          entry.qty += qty;
          entry.revenue += (Number(item.price) || 0) * qty;
        } else {
          entry.qtyPrev += qty;
        }
      }
    }
  
    const rawDishes = Object.values(dishAcc)
      .filter((d) => d.qty > 0)
      .map((d) => {
        const price = Math.round(d.revenue / d.qty);
        const costInfo = dishCostMap[normKey(d.dish)];
        const cost = costInfo ? round1(costInfo.cost) : null;
        return {
          ...d,
          price,
          cost,
          costSource: costInfo ? costInfo.source : null,
          profitPerPlate: cost !== null ? round1(price - cost) : null,
          profit: cost !== null ? Math.round(d.revenue - cost * d.qty) : null,
          foodCostPct: cost !== null && price ? round1((cost / price) * 100) : null,
        };
      });
  
    const totalDishRev = sumBy(rawDishes, (d) => d.revenue);
    const medQty = median(rawDishes.map((d) => d.qty));
    const medPrice = median(rawDishes.map((d) => d.price));
    const medProfit = median(
      rawDishes.filter((d) => d.profitPerPlate !== null).map((d) => d.profitPerPlate as number)
    );
  
    const menu = rawDishes
      .map((d) => {
        const highVol = d.qty >= medQty;
        const highMargin = d.profitPerPlate !== null ? d.profitPerPlate >= medProfit : d.price >= medPrice;
        const verdict: DishVerdict =
          highVol && highMargin
            ? 'Star'
            : highVol
            ? 'Crowd-puller'
            : highMargin
            ? 'Hidden gem'
            : 'Weak';
        return {
          ...d,
          perDay: round1(d.qty / win.days),
          share: round1(pctOf(d.revenue, totalDishRev)),
          qtyChg: d.qtyPrev ? round1(((d.qty - d.qtyPrev) / d.qtyPrev) * 100) : null,
          verdict,
        };
      })
      .sort((a, b) => b.revenue - a.revenue);
  
    const uncosted = menu.filter((d) => d.cost === null).length;
    const marginVal = (d: (typeof menu)[number]) => (d.profitPerPlate !== null ? d.profitPerPlate : d.price);
    const weak = menu.length
      ? [...menu].sort((a, b) => (a.profit ?? a.revenue) - (b.profit ?? b.revenue))[0]
      : null;
    const gem =
      menu
        .filter((d) => d.verdict === 'Hidden gem' && (!weak || d.dish !== weak.dish))
        .sort((a, b) => marginVal(b) / b.qty - marginVal(a) / a.qty)[0] || null;
    const costly =
      menu
        .filter((d) => d.foodCostPct !== null && d.qty >= win.days)
        .sort((a, b) => (b.foodCostPct || 0) - (a.foodCostPct || 0))[0] || null;
  
    const trendingPool = menu.filter(
      (d) => d.qtyChg !== null && d.qtyPrev >= 2 * win.days && (!weak || d.dish !== weak.dish)
    );
    const up = trendingPool.length
      ? trendingPool.reduce((best, x) => ((x.qtyChg ?? 0) > (best.qtyChg ?? 0) ? x : best))
      : null;
    const down = trendingPool.length
      ? trendingPool.reduce((low, x) => ((x.qtyChg ?? 0) < (low.qtyChg ?? 0) ? x : low))
      : null;
  
    // Ingredient consumption & 14-day runway
    const calcIngredientUse = (pred: (d: string) => boolean) => {
      const used: Record<string, number> = {};
      for (const o of orders) {
        if (o.cancelled || !pred(o.date)) continue;
        for (const item of o.items) {
          const dish = menuByName[normKey(item.name)];
          const rec = dish ? recipesByMenuId[dish.id] : undefined;
          if (!rec) continue;
          const qty = Number(item.qty) || 1;
          for (const r of rec) {
            used[r.inventoryItemId] = (used[r.inventoryItemId] || 0) + r.quantityUsed * qty;
          }
        }
      }
      return used;
    };
  
    const usedCur = calcIngredientUse(inCur);
    const usedPrev = calcIngredientUse(inPrev);
    const paceStart = addDays(todayIso, -13);
    const used14d = calcIngredientUse((d) => d >= paceStart && d <= todayIso);
    const inAnyRecipe = new Set(
      Object.values(recipesByMenuId).flatMap((list) => list.map((r) => r.inventoryItemId))
    );
  
    const ingredients = inventory
      .map((item) => {
        const used = usedCur[item.id] || 0;
        const dailyPace = (used14d[item.id] || 0) / 14;
        const stock = Number(item.currentStock) || 0;
        const daysLeft = dailyPace > 0 ? round1(stock / dailyPace) : null;
        const status: StockStatus = !inAnyRecipe.has(item.id)
          ? 'Not in a recipe'
          : stock <= (Number(item.minAlert) || 0)
          ? 'Low now'
          : daysLeft !== null && daysLeft < 2
          ? 'Restock now'
          : daysLeft !== null && daysLeft < 4
          ? 'Restock soon'
          : 'OK';
  
        return {
          id: item.id,
          name: item.name,
          unit: item.unit,
          used,
          perDay: used / win.days,
          usedChg: usedPrev[item.id]
            ? round1(((used - usedPrev[item.id]) / usedPrev[item.id]) * 100)
            : null,
          cost: Math.round(used * (Number(item.costPerUnit) || 0)),
          stock,
          daysLeft,
          status,
        };
      })
      .sort((a, b) => {
        const rank = (x: { status: StockStatus; daysLeft: number | null }) =>
          x.status === 'Not in a recipe' ? 2 : x.daysLeft === null ? 1 : 0;
        return rank(a) - rank(b) || (a.daysLeft ?? 0) - (b.daysLeft ?? 0) || b.cost - a.cost;
      });
  
    const restock = ingredients
      .filter((i) => i.status === 'Low now' || i.status === 'Restock now' || i.status === 'Restock soon')
      .slice(0, 3);
    const ingredientCost = sumBy(ingredients, (i) => i.cost);
  
    // Payments & channels
    const groupOrders = (keyFn: (o: NormalizedOrder) => string) => {
      const map: Record<string, { revenue: number; orders: number }> = {};
      for (const o of cur.done) {
        const k = keyFn(o);
        const entry = map[k] || (map[k] = { revenue: 0, orders: 0 });
        entry.revenue += o.total;
        entry.orders += 1;
      }
      return map;
    };
  
    const payments = Object.entries(groupOrders((o) => o.pay))
      .map(([mode, stats]) => ({ mode, ...stats, share: round1(pctOf(stats.revenue, cur.rev)) }))
      .sort((a, b) => b.revenue - a.revenue);
  
    const channels = Object.entries(groupOrders((o) => o.channel))
      .map(([channel, stats]) => ({
        channel,
        ...stats,
        avgBill: Math.round(stats.revenue / (stats.orders || 1)),
        share: round1(pctOf(stats.orders, cur.n)),
      }))
      .sort((a, b) => b.orders - a.orders);
  
    // Promos
    const promoMap: Record<string, { code: string; uses: number; sales: number; discount: number }> = {};
    for (const o of cur.done) {
      const code = o.promo || 'No code';
      const entry = promoMap[code] || (promoMap[code] = { code, uses: 0, sales: 0, discount: 0 });
      entry.uses += 1;
      entry.sales += o.total;
      entry.discount += o.discount;
    }
    const promos = Object.values(promoMap)
      .map((p) => ({ ...p, avgBill: Math.round(p.sales / (p.uses || 1)) }))
      .sort((a, b) => Number(a.code === 'No code') - Number(b.code === 'No code') || b.uses - a.uses);
  
    // Regulars
    const custMap: Record<string, { id: string; name: string; visits: number; spent: number; last: string }> = {};
    for (const o of cur.done) {
      if (!o.custId) continue;
      const entry =
        custMap[o.custId] || (custMap[o.custId] = { id: o.custId, name: o.custName, visits: 0, spent: 0, last: '' });
      entry.visits += 1;
      entry.spent += o.total;
      if (o.date > entry.last) entry.last = o.date;
    }
    const regulars = Object.values(custMap)
      .sort((a, b) => b.visits - a.visits || b.spent - a.spent)
      .slice(0, 8);
  
    // Table Check-in analytics
    const calcCheckin = (pred: (d: string) => boolean) => {
      const rows = checkins.filter((c) => pred(c.date));
      const nudged = rows.filter((c) => c.nudge !== '');
      const reordered = nudged.filter((c) => c.reordered > 0);
      return {
        rows,
        nudged,
        visited: rows.filter((c) => c.visited).length,
        reorderedCount: reordered.length,
        extra: sumBy(reordered, (c) => c.reordered),
        bills: sumBy(rows, (c) => c.bill),
      };
    };
  
    const ckCur = calcCheckin(inCur);
    const ckPrev = calcCheckin(inPrev);
    const reorderRate = ckCur.nudged.length ? ckCur.reorderedCount / ckCur.nudged.length : 0;
    const avgExtra = ckCur.reorderedCount ? ckCur.extra / ckCur.reorderedCount : 0;
    const missed = ckCur.rows.length - ckCur.nudged.length;
  
    const checkin = {
      served: ckCur.rows.length,
      nudged: ckCur.nudged.length,
      nudgedPct: round1(pctOf(ckCur.nudged.length, ckCur.rows.length)),
      visited: ckCur.visited,
      visitedPct: round1(pctOf(ckCur.visited, ckCur.rows.length)),
      reordered: ckCur.reorderedCount,
      reorderPct: round1(pctOf(ckCur.reorderedCount, ckCur.nudged.length)),
      reorderPts: ckPrev.nudged.length
        ? round1(pctOf(ckCur.reorderedCount, ckCur.nudged.length) - pctOf(ckPrev.reorderedCount, ckPrev.nudged.length))
        : null,
      extra: ckCur.extra,
      extraChg: pctChange(ckCur.extra, ckPrev.extra),
      avgExtra: Math.round(avgExtra),
      lift: round1(pctOf(ckCur.extra, ckCur.bills)),
      missed,
      missedValue: Math.round(missed * reorderRate * avgExtra),
    };
  
    const funnel = [
      { step: 'Orders served', tables: ckCur.rows.length, share: round1(pctOf(ckCur.rows.length, ckCur.rows.length)) },
      { step: 'Reminder / offer sent', tables: ckCur.nudged.length, share: round1(pctOf(ckCur.nudged.length, ckCur.rows.length)) },
      { step: 'Marked visited by staff', tables: ckCur.visited, share: round1(pctOf(ckCur.visited, ckCur.rows.length)) },
      { step: 'Ordered again', tables: ckCur.reorderedCount, share: round1(pctOf(ckCur.reorderedCount, ckCur.rows.length)) },
    ];
  
    const types = (['Reminder', 'Offer'] as const).map((nudge) => {
      const sent = ckCur.nudged.filter((c) => c.nudge === nudge);
      const re = sent.filter((c) => c.reordered > 0);
      const extra = sumBy(re, (c) => c.reordered);
      return {
        nudge,
        sent: sent.length,
        reorderPct: round1(pctOf(re.length, sent.length)),
        avgExtra: re.length ? Math.round(extra / re.length) : 0,
        extra,
      };
    });
  
    const via = (
      [
        ['Push notification', true],
        ['Live tracker only (no push)', false],
      ] as const
    ).map(([label, hasPush]) => {
      const group = ckCur.nudged.filter((c) => c.push === hasPush);
      return {
        via: label,
        sent: group.length,
        visitedPct: round1(pctOf(group.filter((c) => c.visited).length, group.length)),
        reorderPct: round1(pctOf(group.filter((c) => c.reordered > 0).length, group.length)),
      };
    });
  
    const buckets: Array<[string, number, number]> = [
      ['Under 15 min', 0, 15],
      ['15–20 min', 15, 20],
      ['20–25 min', 20, 25],
      ['25–30 min', 25, 30],
      ['30+ min', 30, 1e9],
    ];
    const rawTiming = buckets.map(([bucket, from, to]) => {
      const rows = ckCur.nudged.filter((c) => c.minutes !== null && c.minutes >= from && c.minutes < to);
      return {
        bucket,
        from,
        sent: rows.length,
        reorderPct: round1(pctOf(rows.filter((c) => c.reordered > 0).length, rows.length)),
      };
    });
    const eligibleBuckets = rawTiming.filter((b) => b.sent >= 10);
    const bestBucket = eligibleBuckets.length
      ? eligibleBuckets.reduce((best, x) => (x.reorderPct > best.reorderPct ? x : best))
      : null;
    const timing = rawTiming.map((b) => ({
      ...b,
      best: bestBucket !== null && b.bucket === bestBucket.bucket,
    }));
    const tip = bestBucket
      ? {
          bucket: bestBucket.bucket.replace(' min', ' minutes'),
          rate: bestBucket.reorderPct,
          setting: (bestBucket.from < 20 ? 15 : bestBucket.from < 30 ? 20 : 30) as 15 | 20 | 30,
        }
      : null;
  
    // Expenses
    const expCur = sumBy(expenses.filter((e) => inCur(e.date)), (e) => e.amount);
    const expPrev = sumBy(expenses.filter((e) => inPrev(e.date)), (e) => e.amount);
    const afterCur = cur.rev - expCur;
    const afterPrev = prev.rev - expPrev;
    const profit = {
      expenses: expCur,
      after: afterCur,
      afterChg: prev.rev ? pctChange(afterCur, afterPrev) : null,
    };
  
    const expCatMap: Record<string, number> = {};
    for (const e of expenses) {
      if (inCur(e.date)) expCatMap[e.label] = (expCatMap[e.label] || 0) + e.amount;
    }
    const expenseCats = Object.entries(expCatMap)
      .map(([label, amount]) => ({ label, amount, share: round1(pctOf(amount, expCur)) }))
      .sort((a, b) => b.amount - a.amount);
  
    // Win-back list (always relative to today across loaded history)
    const historyByCust: Record<string, { id: string; name: string; dates: string[] }> = {};
    for (const o of orders) {
      if (o.cancelled || !o.custId) continue;
      const entry =
        historyByCust[o.custId] || (historyByCust[o.custId] = { id: o.custId, name: o.custName, dates: [] });
      entry.dates.push(o.date);
    }
    const winback = Object.values(historyByCust)
      .filter((c) => c.dates.length >= 4)
      .map((c) => {
        const sorted = [...c.dates].sort();
        const last = sorted[sorted.length - 1];
        const avgGap = diffDays(sorted[0], last) / (sorted.length - 1);
        return {
          id: c.id,
          name: c.name,
          orders: sorted.length,
          gap: round1(avgGap),
          away: diffDays(last, todayIso),
        };
      })
      .filter((c) => c.away >= 14 && c.away >= 2 * c.gap)
      .sort((a, b) => b.orders - a.orders || a.away - b.away);
  
    return {
      kpis,
      currentOrders: cur.done,
      daily,
      heat,
      hours,
      peaks,
      menu,
      gem,
      weak,
      up,
      down,
      costly,
      uncosted,
      food,
      ingredients,
      restock,
      ingredientCost,
      payments,
      channels,
      promos,
      regulars,
      checkin,
      funnel,
      types,
      via,
      timing,
      tip,
      profit,
      expenseCats,
      winback,
    };
  }