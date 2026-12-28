// finalX — Money-tab pieces for the Ylist features:
//  PrepCard        (#6) "Aaj ka prep" from the cook-right forecast, with special-day buttons
//  LeftoverStep    (#6) leftovers + sold-out times at day close (used only to learn)
//  NightSummary    (#4) per-staff exceptions for today
//  GstExportCard   (#3) CA Excel + Tally XML for a month
import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import * as XLSX from 'xlsx';
import { buildForecast, DAYCLOSE_KEY, type FcComponent, type FcDayClose, type FcMenuItem, type FcResult } from '../utils/forecast';
import { buildGstSummary, buildSheets, buildTallyXml, type GstOrder } from '../utils/gstExport';
import { getPrinterSettings } from '../utils/thermalPrint';
import { isValidGstin } from '../utils/validation';
import { apiFetch, istDayKey, istMonthKey, localActionLog, readJSON, type ActionEvent } from '../utils/ylistCore';

type Special = 'festival' | 'rain' | 'holiday' | null;
const SPECIAL_KEY = (v: string) => `ou_prep_special_${v}_${istDayKey()}`;

export function soldOutKey(v: string, day = istDayKey()) { return `ou_soldout_${v}_${day}`; }

export function PrepCard({ vendorId }: { vendorId: string }) {
  const [res, setRes] = useState<{ learning: boolean; daysOfHistory: number; components: FcResult[] } | null>(null);
  const [special, setSpecial] = useState<Special>(() => readJSON<Special>(SPECIAL_KEY(vendorId), null));
  const [data, setData] = useState<{ orders: FcMenuItem[] | unknown[]; menu: FcMenuItem[]; comps: FcComponent[] } | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const [s, m, c] = await Promise.all([apiFetch(`/api/vendors/${vendorId}/sales?days=35`), apiFetch(`/api/vendors/${vendorId}/menu-editor`), apiFetch(`/api/vendors/${vendorId}/prep-components`)]);
        const sj = await s.json(), mj = await m.json(), cj = await c.json();
        if (live) setData({ orders: sj.orders || [], menu: mj.items || [], comps: cj.components || [] });
      } catch { if (live) setRes({ learning: true, daysOfHistory: 0, components: [] }); }
    })();
    return () => { live = false; };
  }, [vendorId]);
  useEffect(() => {
    if (!data) return;
    setRes(buildForecast(data.orders as never, data.menu, data.comps, readJSON<FcDayClose[]>(DAYCLOSE_KEY(vendorId), []), { specialDay: special }));
    try { localStorage.setItem(SPECIAL_KEY(vendorId), JSON.stringify(special)); } catch { /* ignore */ }
  }, [data, special, vendorId]);

  // finalX (UX-27): a brand-new stall doesn't need a forecast card on day 1–2; from day 3 the learning note shows.
  if (res && res.learning && res.daysOfHistory < 3) return null;
  return (
    <div className="bg-[#1C1A18] border border-[#E5B35C]/30 rounded-xl p-4 space-y-3" data-testid="prep-card">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-[#E5B35C]">Aaj ka prep · suggestion</div>
          <div className="text-[11px] text-[#9A9184]">From the last 4 {new Date().toLocaleDateString('en-IN', { weekday: 'long' })}s, sell-outs and leftovers</div>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {([['festival', '🎉 Festival +40%'], ['rain', '🌧 Rain −20%'], ['holiday', '🏖 Holiday +15%']] as [Special, string][]).map(([k, label]) => (
          <button key={String(k)} type="button" data-testid={`special-${k}`} onClick={() => setSpecial((s) => (s === k ? null : k))}
            className={`min-h-[34px] px-3 rounded-full text-xs font-bold ${special === k ? 'bg-[#E5B35C] text-[#1A1206]' : 'border border-[#E5B35C]/40 text-[#F5F0E8]'}`}>{label}</button>
        ))}
      </div>
      {!res && <div className="text-sm text-[#9A9184]">Working it out…</div>}
      {res?.learning && <div className="text-sm text-[#C7BFB2]" data-testid="prep-learning">Learning… ({res.daysOfHistory} of 14 days of sales so far). Keep billing — the plan appears after 2 weeks.</div>}
      {res && !res.learning && res.components.map((c) => (
        <div key={c.componentId} className="rounded-lg bg-[#26231F] p-3" data-testid={`prep-${c.componentId}`}>
          <div className="flex items-baseline justify-between">
            <div className="font-extrabold text-[#F5F0E8]">{c.name}</div>
            <div className="text-2xl font-black text-[#E5B35C] tabular-nums" data-testid={`prep-total-${c.componentId}`}>~{c.total} <span className="text-xs font-semibold">{c.unit}</span></div>
          </div>
          <div className="flex flex-wrap gap-1 mt-2" aria-label="Batches: time and quantity">
            {c.batches.map((b, i) => (
              <span key={i} data-testid="prep-batch" className="px-2 py-0.5 rounded-md bg-[#121110] text-[11px] text-[#C7BFB2] tabular-nums">
                <b>{b.at}</b> · {b.qty}
              </span>
            ))}
          </div>
          {(c.basis.censoredDays > 0 || c.basis.leftoverAdj > 0) && (
            <div className="text-[11px] text-[#9A9184] mt-1">
              {c.basis.censoredDays > 0 ? `Sold out early on ${c.basis.censoredDays} of those days, so a little more. ` : ''}
              {c.basis.leftoverAdj > 0 ? `${c.basis.leftoverAdj} fewer because of recent leftovers.` : ''}
            </div>
          )}
        </div>
      ))}
      {res && !res.learning && <p className="text-[11px] text-[#9A9184]">Fry in batches: cooked food shouldn’t sit out more than ~2 hours. Leftover fried items are never counted for tomorrow.</p>}
    </div>
  );
}

export interface PrepCloseData { leftovers: Record<string, number>; soldOutAt: Record<string, string> }

export function LeftoverStep({ vendorId, value, onChange }: { vendorId: string; value: PrepCloseData; onChange: (v: PrepCloseData) => void }) {
  const [comps, setComps] = useState<FcComponent[]>([]);
  const [menu, setMenu] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    apiFetch(`/api/vendors/${vendorId}/prep-components`).then((r) => r.json()).then((j) => setComps(j.components || [])).catch(() => {});
    apiFetch(`/api/vendors/${vendorId}/menu-editor`).then((r) => r.json()).then((j) => setMenu(j.items || [])).catch(() => {});
    const auto = readJSON<Record<string, string>>(soldOutKey(vendorId), {});
    if (Object.keys(auto).length && !Object.keys(value.soldOutAt).length) onChange({ ...value, soldOutAt: auto });
  }, [vendorId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!comps.length) return null;
  return (
    <div className="bg-[#1C1A18] border border-[#3A352E] rounded-xl p-4 space-y-3" data-testid="leftover-step">
      <div>
        <div className="text-xs font-bold uppercase tracking-wider text-[#9A9184]">Leftover today? (helps tomorrow’s prep)</div>
        <div className="text-[11px] text-[#7A7266]">Only used to learn. Never sell fried leftovers tomorrow.</div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {comps.map((c) => (
          <label key={c.id} className="flex items-center justify-between gap-2 rounded-lg bg-[#26231F] px-3 min-h-[48px] text-sm">
            <span className="min-w-0 truncate">{c.name}</span>
            <input type="number" inputMode="numeric" min={0} step={1} data-testid={`leftover-${c.id}`} value={value.leftovers[c.id] ?? ''} placeholder="0"
              onChange={(e) => onChange({ ...value, leftovers: { ...value.leftovers, [c.id]: Math.max(0, Math.floor(Number(e.target.value) || 0)) } })}
              className="w-16 h-9 rounded-md bg-[#121110] border border-[#3A352E] px-2 text-right" aria-label={`${c.name} left over`} />
          </label>
        ))}
      </div>
      {Object.keys(value.soldOutAt).length > 0 && (
        <div className="text-xs text-[#C7BFB2]">
          Sold out today: {Object.entries(value.soldOutAt).map(([id, t]) => `${menu.find((m) => m.id === id)?.name || id} at ${t}`).join(' · ')}
        </div>
      )}
    </div>
  );
}

const TYPE_NAME: Record<string, string> = {
  ORDER_CANCEL: 'Cancels', DISCOUNT: 'Discounts', BILL_REPRINT: 'Bill reprints', UNDO_PAID: 'Undo paid', HANDOVER_UNPAID: 'Handed over unpaid',
  EXPENSE_ADD: 'Expenses added', EXPENSE_DELETE: 'Expenses deleted', MARK_PAID: 'Marked paid',
};

export function NightSummary({ vendorId }: { vendorId: string }) {
  const [events, setEvents] = useState<ActionEvent[]>([]);
  useEffect(() => {
    const day = istDayKey();
    apiFetch(`/api/vendors/${vendorId}/action-log?date=${day}`).then((r) => r.json())
      .then((j) => setEvents(j.events || []))
      .catch(() => setEvents(localActionLog(vendorId).filter((e) => istDayKey(new Date(e.occurredAt)) === day)));
  }, [vendorId]);
  const rows = useMemo(() => {
    const by = new Map<string, Record<string, { n: number; amt: number }>>();
    for (const e of events) {
      if (!TYPE_NAME[e.type]) continue;
      const r = by.get(e.staffName) || {};
      const cell = r[e.type] || { n: 0, amt: 0 };
      cell.n++; cell.amt += Number(e.amount || 0);
      r[e.type] = cell; by.set(e.staffName, r);
    }
    return [...by.entries()];
  }, [events]);
  return (
    <div className="bg-[#1C1A18] border border-[#3A352E] rounded-xl p-4 space-y-2" data-testid="night-summary">
      <div className="text-xs font-bold uppercase tracking-wider text-[#9A9184]">Exceptions by staff · today</div>
      {rows.length === 0 && <div className="text-sm text-[#9A9184]">No cancels, discounts or reprints today ✅</div>}
      {rows.map(([name, r]) => (
        <div key={name} className="rounded-lg bg-[#26231F] p-3 text-sm" data-testid={`summary-${name}`}>
          <div className="font-bold mb-1">👤 {name}</div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[#C7BFB2]">
            {Object.entries(r).map(([t, c]) => <span key={t}>{TYPE_NAME[t]}: <b className="text-white">{c.n}</b>{c.amt ? ` (₹${Math.round(c.amt)})` : ''}</span>)}
          </div>
        </div>
      ))}
      <p className="text-[11px] text-[#7A7266]">Risky ones (cancel after paid, undo paid, 2nd reprint, big discount) also show on the 🔔 Alerts button straight away.</p>
    </div>
  );
}

function download(name: string, data: BlobPart, type: string) {
  const blob = new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function GstExportCard({ vendorId, shopName }: { vendorId: string; shopName: string }) {
  const months = useMemo(() => {
    const out: string[] = []; const d = new Date();
    for (let i = 0; i < 3; i++) out.push(istMonthKey(new Date(d.getFullYear(), d.getMonth() - i, 15)));
    return out;
  }, []);
  const [month, setMonth] = useState(months[1] || months[0]);
  const [orders, setOrders] = useState<GstOrder[] | null>(null);
  const settings = getPrinterSettings();
  const gstinOk = isValidGstin(settings.gstin || '');
  useEffect(() => {
    setOrders(null);
    apiFetch(`/api/vendors/${vendorId}/sales?days=100`).then((r) => r.json()).then((j) => setOrders(j.orders || [])).catch(() => setOrders([]));
  }, [vendorId, month]);
  const g = useMemo(() => (orders ? buildGstSummary(orders, month, settings, gstinOk) : null), [orders, month]); // eslint-disable-line react-hooks/exhaustive-deps
  const label = (m: string) => new Date(`${m}-15`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

  const excel = () => {
    if (!g) return;
    const wb = XLSX.utils.book_new();
    for (const [name, rows] of Object.entries(buildSheets(g, shopName, gstinOk ? settings.gstin : ''))) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name.slice(0, 31));
    const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    download(`OrderUstaad-${g.scheme === 'unregistered' ? 'sales' : 'GST'}-${month}.xlsx`, out, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    toast.success('Excel ready — send it to your CA');
  };
  const tally = () => { if (g) { download(`OrderUstaad-Tally-${month}.xml`, buildTallyXml(g, shopName), 'application/xml'); toast.success('Tally file ready'); } };

  return (
    <div className="bg-[#1C1A18] border border-[#3A352E] rounded-xl p-4 space-y-3" data-testid="gst-card">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-bold uppercase tracking-wider text-[#9A9184]">{gstinOk ? 'GST / CA export' : 'Monthly sales register (for your CA)'}</div>
        <select value={month} onChange={(e) => setMonth(e.target.value)} data-testid="gst-month" className="h-9 rounded-lg bg-[#26231F] border border-[#3A352E] px-2 text-xs">
          {months.map((m) => <option key={m} value={m}>{label(m)}</option>)}
        </select>
      </div>
      {!g && <div className="text-sm text-[#9A9184]">Reading bills…</div>}
      {g && (
        <>
          <div className="text-[11px] text-[#9A9184]" data-testid="gst-scheme">
            {g.scheme === 'regular' ? 'Regular GST · restaurant service 5%, included in prices' : g.scheme === 'composition' ? 'Composition scheme · Bill of Supply · CMP-08 helper included' : 'Not GST registered · simple sales register (add GSTIN in Settings → Printer for GST sheets)'}
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-[#26231F] p-2"><div className="text-lg font-bold" data-testid="gst-issued">{g.issued}</div><div className="text-[10px] text-[#9A9184]">bills</div></div>
            <div className="rounded-lg bg-[#26231F] p-2"><div className="text-lg font-bold" data-testid="gst-cancelled">{g.cancelled}</div><div className="text-[10px] text-[#9A9184]">cancelled</div></div>
            <div className="rounded-lg bg-[#26231F] p-2"><div className="text-lg font-bold tabular-nums" data-testid="gst-total">₹{g.total.toLocaleString('en-IN')}</div><div className="text-[10px] text-[#9A9184]">billed</div></div>
          </div>
          {g.scheme === 'regular' && (
            <div className="text-xs text-[#C7BFB2]" data-testid="gst-tax">Taxable ₹{g.taxable.toLocaleString('en-IN')} · CGST ₹{g.cgst.toLocaleString('en-IN')} · SGST ₹{g.sgst.toLocaleString('en-IN')}</div>
          )}
          {g.unpaidServed > 0 && <div className="text-xs text-[#F2B33D]">₹{g.unpaidServed.toLocaleString('en-IN')} served but not yet paid — still counts for GST.</div>}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" data-testid="gst-excel" onClick={excel} className="min-h-[48px] rounded-xl bg-[#E5B35C] text-[#1A1206] font-bold text-sm">⬇ CA Excel</button>
            <button type="button" data-testid="gst-tally" onClick={tally} className="min-h-[48px] rounded-xl border border-[#E5B35C]/50 text-[#E5B35C] font-bold text-sm">⬇ Tally XML</button>
          </div>
        </>
      )}
    </div>
  );
}
