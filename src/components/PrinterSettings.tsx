import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import {
  getPrinterSettings,
  savePrinterSettings,
  printOrderSlip,
  getSampleTestOrder,
  buildSlipPreviewHtml,
  isAndroidDevice,
  type PrinterSettings as PrinterSettingsState,
  type PaperWidth,
  type PrintDriverMode,
  type BillTheme,
  type BillTaxMode,
} from '../utils/thermalPrint';

export default function PrinterSettings({
  defaultStoreName,
}: {
  defaultStoreName?: string;
}) {
  const [settings, setSettings] = useState<PrinterSettingsState>(() =>
    getPrinterSettings()
  );
  const onAndroid = isAndroidDevice();
  const [previewType, setPreviewType] = useState<'bill' | 'kot'>('bill');
  const previewHtml = useMemo(
    () => buildSlipPreviewHtml(getSampleTestOrder(defaultStoreName), previewType, settings),
    [defaultStoreName, previewType, settings]
  );
  const previewWidth = settings.paperWidth === '80mm' ? 310 : 240;

  const update = (patch: Partial<PrinterSettingsState>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      savePrinterSettings(next);
      return next;
    });
  };

  const handleTestPrint = (type: 'kot' | 'bill') => {
    const sample = getSampleTestOrder(defaultStoreName);
    const res = printOrderSlip(sample, type, settings);
    if (res.warning) {
      toast(res.warning, { icon: 'ℹ️' });
    } else if (res.ok) {
      toast.success(
        res.usedDriver === 'rawbt'
          ? `Sent test ${type.toUpperCase()} to RawBT Bluetooth printer`
          : `Opened ${settings.paperWidth} test ${type.toUpperCase()} print preview`
      );
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-4 items-start">
    <div className="rounded-2xl border border-[#3A352E] bg-[#1C1A18] p-5 space-y-5 text-[#F5F0E8]">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-lg font-bold">Thermal Printer & KOT</h3>
          <p className="text-xs text-[#9A9184] mt-0.5">
            Saved per device — use Browser/USB on your Windows laptop and RawBT on Android.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleTestPrint('kot')}
            className="min-h-[36px] px-3.5 rounded-full border border-[#3A352E] bg-[#121110] text-xs font-semibold text-[#E5B35C] hover:bg-[#E5B35C] hover:text-[#121110] transition-colors"
          >
            Test KOT
          </button>
          <button
            type="button"
            onClick={() => handleTestPrint('bill')}
            className="min-h-[36px] px-3.5 rounded-full bg-[#E5B35C] text-[#121110] text-xs font-bold hover:opacity-90 transition-opacity"
          >
            Test Bill
          </button>
        </div>
      </div>

      {/* Print Driver */}
      <div className="space-y-2">
        <label className="block text-xs font-semibold uppercase tracking-wider text-[#9A9184]">
          Print Method (This Device)
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {(
            [
              {
                id: 'browser',
                title: 'Browser / USB / PDF',
                desc: 'Windows USB printers, PDF preview & AirPrint',
              },
              {
                id: 'rawbt',
                title: 'RawBT Bluetooth (Android)',
                desc: '1-tap silent ESC/POS for 58mm/80mm BT printers',
              },
            ] as Array<{ id: PrintDriverMode; title: string; desc: string }>
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => update({ driver: opt.id })}
              className={`p-3 rounded-xl border text-left transition-colors ${
                settings.driver === opt.id
                  ? 'border-[#E5B35C] bg-[#26231F]'
                  : 'border-[#3A352E] bg-[#121110] hover:border-[#E5B35C]'
              }`}
            >
              <div className="text-sm font-bold">{opt.title}</div>
              <div className="text-xs text-[#9A9184] mt-0.5">{opt.desc}</div>
            </button>
          ))}
        </div>

        {settings.driver === 'rawbt' ? (
          <p className="text-xs text-[#E5B35C] bg-[#26231F] border border-[#3A352E] rounded-lg px-3 py-2">
            {onAndroid
              ? 'Install free "RawBT Print Service" from Play Store, pair your 58mm Bluetooth printer inside RawBT once, and every tap prints silently.'
              : 'You are currently on a non-Android browser — RawBT will automatically fall back to standard print preview here.'}
          </p>
        ) : (
          <p className="text-xs text-[#9A9184]">
            Tip for Windows counter laptops: set your thermal printer as default and turn off
            Headers/Footers in the Chrome print dialog once.
          </p>
        )}
      </div>

      {/* Paper Width */}
      <div className="space-y-2">
        <label className="block text-xs font-semibold uppercase tracking-wider text-[#9A9184]">
          Thermal Roll Width
        </label>
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#121110] border border-[#3A352E]">
          {(
            [
              { id: '58mm', label: '58mm (2 inch · Compact)' },
              { id: '80mm', label: '80mm (3 inch · Standard)' },
            ] as Array<{ id: PaperWidth; label: string }>
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => update({ paperWidth: opt.id })}
              className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                settings.paperWidth === opt.id
                  ? 'bg-[#E5B35C] text-[#121110]'
                  : 'text-[#9A9184] hover:text-[#F5F0E8]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Counter POS Auto-Print */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
        <button
          type="button"
          onClick={() => update({ autoPrintKot: !settings.autoPrintKot })}
          className="flex items-center justify-between p-3 rounded-xl border border-[#3A352E] bg-[#121110]"
        >
          <span className="text-xs font-semibold text-left">
            Auto-print KOT on Counter POS
          </span>
          <span
            className={`w-10 h-5 rounded-full relative transition-colors shrink-0 ${
              settings.autoPrintKot ? 'bg-[#E5B35C]' : 'bg-[#3A352E]'
            }`}
          >
            <span
              className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-[#121110] transition-transform ${
                settings.autoPrintKot ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </span>
        </button>

        <button
          type="button"
          onClick={() => update({ autoPrintBill: !settings.autoPrintBill })}
          className="flex items-center justify-between p-3 rounded-xl border border-[#3A352E] bg-[#121110]"
        >
          <span className="text-xs font-semibold text-left">
            Auto-print Bill on Counter POS
          </span>
          <span
            className={`w-10 h-5 rounded-full relative transition-colors shrink-0 ${
              settings.autoPrintBill ? 'bg-[#E5B35C]' : 'bg-[#3A352E]'
            }`}
          >
            <span
              className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-[#121110] transition-transform ${
                settings.autoPrintBill ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </span>
        </button>
      </div>

      {/* Receipt Header & Legal Details */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#3A352E]">
        <div>
          <label className="block text-xs font-semibold text-[#F5F0E8] mb-1">
            Receipt Header Name
          </label>
          <input
            type="text"
            placeholder={defaultStoreName || 'e.g. Chai & Bites Café'}
            value={settings.storeName}
            onChange={(e) => update({ storeName: e.target.value })}
            className="w-full h-10 rounded-lg border border-[#3A352E] bg-[#121110] px-3 text-sm outline-none focus:border-[#E5B35C]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#F5F0E8] mb-1">
            Contact Phone (optional)
          </label>
          <input
            type="text"
            placeholder="e.g. +91 98765 43210"
            value={settings.storePhone}
            onChange={(e) => update({ storePhone: e.target.value })}
            className="w-full h-10 rounded-lg border border-[#3A352E] bg-[#121110] px-3 text-sm outline-none focus:border-[#E5B35C]"
          />
        </div>

        <div className="sm:col-span-2">
          <label className="block text-xs font-semibold text-[#F5F0E8] mb-1">
            Outlet Address (optional)
          </label>
          <input
            type="text"
            placeholder="e.g. Shop 4, Dharampeth, Nagpur"
            value={settings.storeAddress}
            onChange={(e) => update({ storeAddress: e.target.value })}
            className="w-full h-10 rounded-lg border border-[#3A352E] bg-[#121110] px-3 text-sm outline-none focus:border-[#E5B35C]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#F5F0E8] mb-1">
            GSTIN (optional)
          </label>
          <input
            type="text"
            placeholder="27XXXXX0000X1Z5"
            value={settings.gstin}
            onChange={(e) => update({ gstin: e.target.value.toUpperCase() })}
            className="w-full h-10 rounded-lg border border-[#3A352E] bg-[#121110] px-3 text-sm uppercase outline-none focus:border-[#E5B35C]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#F5F0E8] mb-1">
            FSSAI License No. (optional)
          </label>
          <input
            type="text"
            placeholder="14-digit FSSAI number"
            value={settings.fssai}
            onChange={(e) => update({ fssai: e.target.value })}
            className="w-full h-10 rounded-lg border border-[#3A352E] bg-[#121110] px-3 text-sm outline-none focus:border-[#E5B35C]"
          />
        </div>

        <div className="sm:col-span-2">
          <label className="block text-xs font-semibold text-[#F5F0E8] mb-1">
            Tagline (optional)
          </label>
          <input
            type="text"
            placeholder="e.g. Freshly brewed, every hour"
            value={settings.tagline}
            onChange={(e) => update({ tagline: e.target.value })}
            className="w-full h-10 rounded-lg border border-[#3A352E] bg-[#121110] px-3 text-sm outline-none focus:border-[#E5B35C]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#F5F0E8] mb-1">
            Bill Prefix (optional)
          </label>
          <input
            type="text"
            placeholder="e.g. OU-"
            value={settings.billPrefix}
            onChange={(e) => update({ billPrefix: e.target.value })}
            className="w-full h-10 rounded-lg border border-[#3A352E] bg-[#121110] px-3 text-sm outline-none focus:border-[#E5B35C]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#F5F0E8] mb-1">
            Cashier Name (optional)
          </label>
          <input
            type="text"
            placeholder="e.g. Riya"
            value={settings.cashierName}
            onChange={(e) => update({ cashierName: e.target.value })}
            className="w-full h-10 rounded-lg border border-[#3A352E] bg-[#121110] px-3 text-sm outline-none focus:border-[#E5B35C]"
          />
        </div>

        <div className="sm:col-span-2">
          <label className="block text-xs font-semibold text-[#F5F0E8] mb-1">
            SAC / State footer line (optional)
          </label>
          <input
            type="text"
            placeholder="e.g. SAC 996331 · Maharashtra"
            value={settings.sacStateLine}
            onChange={(e) => update({ sacStateLine: e.target.value })}
            className="w-full h-10 rounded-lg border border-[#3A352E] bg-[#121110] px-3 text-sm outline-none focus:border-[#E5B35C]"
          />
        </div>

        <div className="sm:col-span-2">
          <label className="block text-xs font-semibold text-[#F5F0E8] mb-1">
            Receipt Footer Line
          </label>
          <input
            type="text"
            placeholder="Thank you! Visit again."
            value={settings.footerText}
            onChange={(e) => update({ footerText: e.target.value })}
            className="w-full h-10 rounded-lg border border-[#3A352E] bg-[#121110] px-3 text-sm outline-none focus:border-[#E5B35C]"
          />
        </div>
      </div>

      <button
        type="button"
        onClick={() => update({ showBrandFooter: !settings.showBrandFooter })}
        className="flex items-center gap-2.5 text-xs font-semibold text-[#F5F0E8]"
      >
        <span
          className={`w-4 h-4 rounded border flex items-center justify-center text-[10px] ${
            settings.showBrandFooter
              ? 'bg-[#E5B35C] border-[#E5B35C] text-[#121110]'
              : 'border-[#3A352E] text-transparent'
          }`}
        >
          ✓
        </span>
        <span>Show “Powered by OrderUstaad” mark at bottom of customer bills</span>
      </button>

      <div className="space-y-2 pt-2 border-t border-[#3A352E]">
        <label className="block text-xs font-semibold uppercase tracking-wider text-[#9A9184]">
          Bill Theme
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {(
            [
              { id: 'poster', title: 'Poster Bold', desc: 'Solid black bars and a sawtooth edge' },
              { id: 'boxed', title: 'Classic Boxed', desc: 'Outlined bars for cooler 58mm heads' },
              { id: 'compact', title: 'Compact Saver', desc: 'Shorter slip, less paper' },
            ] as Array<{ id: BillTheme; title: string; desc: string }>
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => update({ billTheme: opt.id })}
              className={`p-3 rounded-xl border text-left transition-colors ${
                settings.billTheme === opt.id
                  ? 'border-[#E5B35C] bg-[#26231F]'
                  : 'border-[#3A352E] bg-[#121110] hover:border-[#E5B35C]'
              }`}
            >
              <div className="text-sm font-bold text-[#F5F0E8]">{opt.title}</div>
              <div className="text-xs text-[#9A9184] mt-0.5">{opt.desc}</div>
            </button>
          ))}
        </div>
        {settings.billTheme === 'compact' ? (
          <p className="text-xs text-[#9A9184]">
            Compact Saver skips the sawtooth, tagline bar, and amount in words.
          </p>
        ) : null}
      </div>

      <div className="space-y-2">
        <label className="block text-xs font-semibold uppercase tracking-wider text-[#9A9184]">
          Tax Mode
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 p-1 rounded-xl bg-[#121110] border border-[#3A352E]">
          {(
            [
              { id: 'none', label: 'No GST' },
              { id: 'gst_5_excl', label: '5% GST Exclusive' },
              { id: 'gst_5_incl', label: '5% GST Inclusive' },
            ] as Array<{ id: BillTaxMode; label: string }>
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => update({ taxMode: opt.id })}
              className={`min-h-[38px] rounded-lg px-2 text-xs font-semibold transition-colors ${
                settings.taxMode === opt.id
                  ? 'bg-[#E5B35C] text-[#121110]'
                  : 'text-[#9A9184] hover:text-[#F5F0E8]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-[#9A9184]">
          The title prints as TAX INVOICE only when GST is on and a GSTIN is saved.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <SwitchRow
          label="Sawtooth border"
          on={settings.showSawtooth}
          onClick={() => update({ showSawtooth: !settings.showSawtooth })}
        />
        <SwitchRow
          label="Token box"
          on={settings.showTokenBox}
          onClick={() => update({ showTokenBox: !settings.showTokenBox })}
        />
        <SwitchRow
          label="Veg / Non-veg icons"
          on={settings.showVegMarks}
          onClick={() => update({ showVegMarks: !settings.showVegMarks })}
        />
        <SwitchRow
          label="Amount in words"
          on={settings.showAmountInWords}
          onClick={() => update({ showAmountInWords: !settings.showAmountInWords })}
        />
      </div>
    </div>

    <div className="lg:sticky lg:top-4">
      <div className="rounded-2xl border border-[#3A352E] bg-[#1C1A18] p-4 text-[#F5F0E8]">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h3 className="text-sm font-bold">Live Receipt Preview</h3>
            <p className="text-xs text-[#9A9184] mt-0.5">Sample order, this device’s settings.</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-1 p-1 mt-3 rounded-xl bg-[#121110] border border-[#3A352E]">
          {(
            [
              { id: 'bill', label: 'Customer Bill' },
              { id: 'kot', label: 'Kitchen KOT' },
            ] as Array<{ id: 'bill' | 'kot'; label: string }>
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setPreviewType(opt.id)}
              className={`min-h-[34px] rounded-lg text-xs font-semibold transition-colors ${
                previewType === opt.id
                  ? 'bg-[#E5B35C] text-[#121110]'
                  : 'text-[#9A9184] hover:text-[#F5F0E8]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <div className="mt-3 rounded-xl bg-[#26231F] border border-[#3A352E] p-4 flex justify-center overflow-auto max-h-[78vh]">
          <iframe
            title={previewType === 'bill' ? 'Customer bill preview' : 'Kitchen KOT preview'}
            srcDoc={previewHtml}
            sandbox=""
            style={{
              width: previewWidth,
              height: 860,
              border: 0,
              background: '#fff',
              flex: '0 0 auto',
            }}
          />
        </div>
      </div>
    </div>
    </div>
  );
}

function SwitchRow({
  label,
  on,
  onClick,
}: {
  label: string;
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[#3A352E] bg-[#121110] text-left"
    >
      <span className="text-xs font-semibold text-[#F5F0E8]">{label}</span>
      <span
        className={`w-10 h-5 rounded-full relative transition-colors shrink-0 ${
          on ? 'bg-[#E5B35C]' : 'bg-[#3A352E]'
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-[#121110] transition-transform ${
            on ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </span>
    </button>
  );
}
