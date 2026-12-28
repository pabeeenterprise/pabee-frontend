// finalX — Menu upload from a photo or PDF (Ylist #8).
// Prototype reads in the browser: PDF text with pdf.js, photos with tesseract.js (English + Hindi/Marathi),
// both loaded only when used. Production should use a server-side vision model with a fixed JSON format.
// Nothing is published until the owner reviews the table and confirms with the PIN.
import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { parseMenuText, suggestCodes, type DraftItem } from '../utils/menuImport';
import { apiFetch, logAction, readJSON, requireStepUp, uuid, writeJSON } from '../utils/ylistCore';
import { stationOfItem } from './StationBoard';

interface ExistingItem { id: string; name: string; price: number; code?: string }
interface Props { vendorId: string; existing: ExistingItem[]; onClose: () => void; onPublished: () => void }

const DRAFT_KEY = (v: string) => `ou_menu_import_draft_${v}`;

// OCR misreads "₹30" as "230" / "730": flag prices where dropping a leading 2/7 gives a normal stall price
function suspectRupeeSign(price: number | null): boolean {
  if (!price || price < 200) return false;
  const s = String(price);
  if (!/^[27]/.test(s)) return false;
  const rest = Number(s.slice(1));
  return rest >= 5 && rest <= 150;
}

async function pdfToText(file: File): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const lines: string[] = [];
  for (let p = 1; p <= Math.min(doc.numPages, 6); p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    // group text pieces into lines by their y position
    const rows = new Map<number, { x: number; s: string }[]>();
    for (const it of content.items as { str: string; transform: number[] }[]) {
      if (!it.str.trim()) continue;
      const y = Math.round(it.transform[5] / 3) * 3;
      rows.set(y, [...(rows.get(y) || []), { x: it.transform[4], s: it.str }]);
    }
    [...rows.entries()].sort((a, b) => b[0] - a[0]).forEach(([, parts]) => lines.push(parts.sort((a, b) => a.x - b.x).map((p2) => p2.s).join(' ')));
  }
  return lines.join('\n');
}

async function imageToText(file: File, onProgress: (p: number) => void): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const base = new URL('./ocr/', document.baseURI).href;
  const worker = await createWorker(['eng', 'hin'], 1, {
    workerPath: `${base}worker.min.js`,
    corePath: base,
    langPath: base,
    gzip: true,
    logger: (m: { status: string; progress: number }) => { if (m.status === 'recognizing text') onProgress(Math.round(m.progress * 100)); },
  });
  const { data } = await worker.recognize(file);
  await worker.terminate();
  return data.text;
}

export default function MenuImport({ vendorId, existing, onClose, onPublished }: Props) {
  const [rows, setRows] = useState<DraftItem[]>(() => readJSON<DraftItem[]>(DRAFT_KEY(vendorId), []));
  const [busy, setBusy] = useState<string | null>(null);
  const [pasted, setPasted] = useState('');
  const [showPaste, setShowPaste] = useState(false);
  const [importId] = useState(() => uuid());
  useEffect(() => { writeJSON(DRAFT_KEY(vendorId), rows); }, [rows, vendorId]);

  const existingByName = useMemo(() => new Map(existing.map((e) => [e.name.trim().toLowerCase().replace(/\s+/g, ' '), e])), [existing]);
  const fuzzyExisting = (name: string) => {
    const k = name.trim().toLowerCase().replace(/\s+/g, ' ');
    if (existingByName.has(k)) return existingByName.get(k)!;
    const sk = k.replace(/w/g, 'v').replace(/[aeiou\s]/g, '');
    return existing.find((e) => e.name.toLowerCase().replace(/w/g, 'v').replace(/[aeiou\s]/g, '') === sk);
  };

  const ingest = (text: string) => {
    const parsed = parseMenuText(text, existing.map((e) => e.code || '').filter(Boolean)).map((d) => ({
      ...d,
      issues: [...d.issues, ...(suspectRupeeSign(d.price) ? ['Price may be misread (₹ read as 2/7?)'] : [])],
    }));
    if (!parsed.length) { toast.error('Could not find dishes with prices. Try a clearer photo, or paste the text.'); return; }
    setRows(parsed);
    toast.success(`Found ${parsed.length} dishes — please check them`);
  };

  const onFile = async (file: File) => {
    try {
      if (/pdf$/i.test(file.type) || /\.pdf$/i.test(file.name)) {
        setBusy('Reading PDF…');
        const text = await pdfToText(file);
        if (text.replace(/\s/g, '').length < 20) { toast('This PDF is a scanned picture — reading it like a photo…'); setBusy('Reading photo… 0%'); ingest(await imageToText(file, (p) => setBusy(`Reading photo… ${p}%`))); }
        else ingest(text);
      } else if (/^image\//.test(file.type)) {
        setBusy('Reading photo… 0%');
        ingest(await imageToText(file, (p) => setBusy(`Reading photo… ${p}%`)));
      } else toast.error('Upload a photo (JPG/PNG) or a PDF');
    } catch (err) {
      console.error(err);
      toast.error('Could not read this file here. Paste the menu text instead.');
      setShowPaste(true);
    } finally { setBusy(null); }
  };

  const update = (key: string, patch: Partial<DraftItem>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch, issues: patch.price !== undefined || patch.name !== undefined ? r.issues.filter((i) => !(patch.price !== undefined && /price/i.test(i)) && !(patch.name !== undefined && /name/i.test(i))) : r.issues } : r)));
  const included = rows.filter((r) => r.include);
  const missingPrice = included.filter((r) => !r.price || r.price <= 0).length;

  // codes must stay unique after edits
  const codeClash = useMemo(() => {
    const seen = new Map<string, number>();
    [...existing.map((e) => e.code || ''), ...included.map((r) => r.code)].filter(Boolean).forEach((c) => seen.set(c.toUpperCase(), (seen.get(c.toUpperCase()) || 0) + 1));
    return new Set([...seen.entries()].filter(([, n]) => n > 1).map(([c]) => c));
  }, [existing, included]);

  const publish = async () => {
    if (!included.length) return;
    if (missingPrice) { toast.error(`${missingPrice} dish${missingPrice === 1 ? ' has' : 'es have'} no price`); return; }
    if (codeClash.size) { toast.error(`Short code used twice: ${[...codeClash].join(', ')}`); return; }
    const who = await requireStepUp(vendorId, `Publish ${included.length} dishes to your live menu`, { owner: true });
    if (!who) return;
    setBusy('Publishing…');
    try {
      const items = included.map((r) => {
        const ex = fuzzyExisting(r.name);
        return { name: ex ? ex.name : r.name, price: r.price, category: r.category, veg: r.veg, code: r.code.toUpperCase(), station: stationOfItem(r.name),
          variantGroup: /\((half|full)\)$/i.test(r.name) ? r.name.replace(/\s*\((half|full)\)$/i, '') : null, updatePrice: !!ex };
      });
      const res = await apiFetch(`/api/vendors/${vendorId}/menu/bulk`, { method: 'POST', body: { importId, items }, vendorId, idempotencyKey: importId });
      if (!res.ok) throw new Error('publish failed');
      logAction(vendorId, 'MENU_IMPORT', { text: `${items.length} dishes from photo/PDF`, meta: { importId } });
      items.filter((i) => i.updatePrice).forEach((i) => { const ex = existing.find((e) => e.name === i.name); if (ex && ex.price !== i.price) logAction(vendorId, 'PRICE_EDIT', { amount: i.price ?? undefined, text: `${i.name}: ₹${ex.price} → ₹${i.price} (menu import)` }); });
      writeJSON(DRAFT_KEY(vendorId), []);
      toast.success(`${items.length} dishes are live on your menu`);
      onPublished();
    } catch { toast.error('Could not publish — check internet, your draft is kept'); } finally { setBusy(null); }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/75 flex items-end sm:items-center justify-center" role="dialog" aria-label="Import menu">
      <div className="w-full sm:max-w-3xl max-h-[92dvh] overflow-y-auto bg-[#1A1816] border border-[#3A352E] rounded-t-2xl sm:rounded-2xl p-4 space-y-3 text-[#F5F0E8]">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-extrabold">📷 Import menu from photo or PDF</h3>
          <button type="button" onClick={onClose} className="h-10 w-10 rounded-lg border border-[#3A352E]" aria-label="Close">✕</button>
        </div>
        {!rows.length && (
          <div className="space-y-3">
            <p className="text-sm text-[#C7BFB2]">Take a clear photo of your menu board or card (straight, good light), or upload a PDF. You’ll check every dish before anything goes live.</p>
            <label className="w-full min-h-[120px] rounded-2xl border-2 border-dashed border-[#E5B35C]/60 grid place-items-center text-center cursor-pointer p-4">
              <input type="file" accept="image/*,application/pdf" capture="environment" className="hidden" data-testid="import-file" disabled={!!busy}
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.currentTarget.value = ''; }} />
              <span className="font-bold text-[#E5B35C]">{busy || 'Tap to take photo / choose file'}</span>
              <span className="block text-xs text-[#9A9184] mt-1">JPG, PNG or PDF</span>
            </label>
            <button type="button" onClick={() => setShowPaste((s) => !s)} className="text-xs underline text-[#9A9184]">Or paste menu text (WhatsApp, Zomato listing…)</button>
            {showPaste && (
              <div className="space-y-2">
                <textarea data-testid="import-paste" value={pasted} onChange={(e) => setPasted(e.target.value)} rows={6} placeholder={'Vada Pav 20\nMisal Pav 40/70\nCutting Chai ₹15'}
                  className="w-full rounded-xl bg-[#26231F] border border-[#3A352E] p-3 text-sm" />
                <button type="button" data-testid="import-read-text" onClick={() => ingest(pasted)} className="min-h-[44px] px-4 rounded-xl bg-[#E5B35C] text-[#1A1206] font-bold text-sm">Read dishes</button>
              </div>
            )}
          </div>
        )}

        {rows.length > 0 && (
          <>
            <p className="text-xs text-[#C7BFB2]">Check names and prices. <span className="text-[#F2B33D] font-semibold">Yellow</span> rows need a look. Half/full sizes become two dishes.</p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-[#9A9184]"><tr>
                  <th className="p-1 text-left">✓</th><th className="p-1 text-left">Dish</th><th className="p-1 text-left">₹</th><th className="p-1 text-left">Category</th><th className="p-1">Veg</th><th className="p-1 text-left">Code</th><th className="p-1 text-left">Status</th>
                </tr></thead>
                <tbody>
                  {rows.map((r) => {
                    const ex = fuzzyExisting(r.name);
                    const warn = r.issues.length > 0 || (!!r.code && codeClash.has(r.code.toUpperCase()));
                    return (
                      <tr key={r.key} data-testid="import-row" className={`${warn ? 'bg-[#2E2410]' : ''} ${r.include ? '' : 'opacity-40'} border-t border-[#3A352E]`}>
                        <td className="p-1"><input type="checkbox" checked={r.include} onChange={(e) => update(r.key, { include: e.target.checked })} aria-label={`Include ${r.name}`} /></td>
                        <td className="p-1 min-w-[150px]"><input value={r.name} onChange={(e) => update(r.key, { name: e.target.value })} className="w-full h-9 rounded-md bg-[#26231F] border border-[#3A352E] px-2" />
                          {r.issues.length > 0 && <div className="text-[10px] text-[#F2B33D] mt-0.5" data-testid="import-issue">{r.issues.join(' · ')}</div>}
                          <div className="text-[10px] text-[#7A7266] truncate" title={r.source}>read: “{r.source}”</div></td>
                        <td className="p-1"><input type="number" inputMode="numeric" value={r.price ?? ''} onChange={(e) => update(r.key, { price: e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value))) })} className="w-16 h-9 rounded-md bg-[#26231F] border border-[#3A352E] px-1 text-right" data-testid="import-price" /></td>
                        <td className="p-1"><input value={r.category} onChange={(e) => update(r.key, { category: e.target.value })} className="w-24 h-9 rounded-md bg-[#26231F] border border-[#3A352E] px-1" /></td>
                        <td className="p-1 text-center"><input type="checkbox" checked={r.veg} onChange={(e) => update(r.key, { veg: e.target.checked })} aria-label="Veg" /></td>
                        <td className="p-1"><input value={r.code} onChange={(e) => update(r.key, { code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5) })} className={`w-14 h-9 rounded-md bg-[#26231F] border px-1 ${codeClash.has(r.code.toUpperCase()) ? 'border-red-500' : 'border-[#3A352E]'}`} data-testid="import-code" /></td>
                        <td className="p-1 text-[10px]">{ex ? <span className="text-[#7FB0F0]">On menu (₹{ex.price}) → update price</span> : <span className="text-[#5CC97B]">New</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setRows((rs) => { const codes = suggestCodes(rs.map((r) => r.name), existing.map((e) => e.code || '').filter(Boolean)); return rs.map((r, i) => ({ ...r, code: codes[i] })); })} className="min-h-[44px] px-3 rounded-xl border border-[#3A352E] text-xs">Re-suggest codes</button>
              <button type="button" onClick={() => { setRows([]); writeJSON(DRAFT_KEY(vendorId), []); }} className="min-h-[44px] px-3 rounded-xl border border-[#3A352E] text-xs">Start again</button>
              <button type="button" data-testid="import-publish" disabled={!!busy || !included.length} onClick={publish}
                className="flex-1 min-h-[48px] rounded-xl bg-[#E5B35C] text-[#1A1206] font-extrabold text-sm disabled:opacity-40">
                {busy || `Publish ${included.length} dishes`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
