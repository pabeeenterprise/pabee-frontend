import { useEffect, useRef } from 'react';
import { Html5QrcodeScanner } from 'html5-qrcode';
import toast from 'react-hot-toast';

interface QRScannerProps {
  onScanSuccess: (vendorId: string, tableId: string) => void;
}

const SCANNER_CSS = `
#ou-qr-reader { border: none !important; background: #0a0a0a; color: #F5F0E8; }
#ou-qr-reader__scan_region img { opacity: 0.65; margin: 16px auto; }
#ou-qr-reader__dashboard_section { padding: 12px !important; }
#ou-qr-reader__dashboard_section_csr button,
#ou-qr-reader__dashboard_section_fsr button,
#ou-qr-reader button {
  background: #E5B35C !important;
  color: #1A1206 !important;
  border: none !important;
  border-radius: 10px !important;
  padding: 10px 16px !important;
  font-weight: 700 !important;
  font-size: 13px !important;
  cursor: pointer !important;
  margin: 6px auto !important;
}
#ou-qr-reader__dashboard_section_swaplink {
  color: #E5B35C !important;
  text-decoration: underline !important;
  font-size: 13px !important;
  display: inline-block !important;
  margin-top: 8px !important;
  cursor: pointer !important;
}
#ou-qr-reader select {
  background: #1C1A18 !important;
  color: #F5F0E8 !important;
  border: 1px solid #3A352E !important;
  border-radius: 8px !important;
  padding: 6px 10px !important;
  margin-bottom: 8px !important;
}
`;

export default function QRScanner({ onScanSuccess }: QRScannerProps) {
  const onScanSuccessRef = useRef(onScanSuccess);
  const hasScannedRef = useRef(false);
  const lastInvalidToastRef = useRef(0);

  useEffect(() => {
    onScanSuccessRef.current = onScanSuccess;
  }, [onScanSuccess]);

  useEffect(() => {
    hasScannedRef.current = false;

    const scanner = new Html5QrcodeScanner(
      'ou-qr-reader',
      { fps: 10, qrbox: { width: 240, height: 240 } },
      false
    );

    const notifyInvalid = (msg: string) => {
      const now = Date.now();
      if (now - lastInvalidToastRef.current > 3000) {
        lastInvalidToastRef.current = now;
        toast.error(msg, { id: 'qr-invalid' });
      }
    };

    scanner.render(
      (decodedText: string) => {
        if (hasScannedRef.current) return;

        try {
          const raw = decodedText.trim();
          let scannedVendor = '';
          let scannedTable = '';

          if (/^https?:\/\//i.test(raw)) {
            const url = new URL(raw);
            scannedVendor = (url.searchParams.get('vendor') || '').trim();
            scannedTable = (url.searchParams.get('table') || 'Counter').trim();
          } else {
            const parts = raw.split(',').map((p) => p.trim());
            scannedVendor = parts[0] || '';
            scannedTable = parts[1] || 'Counter';
          }

          if (!scannedVendor) {
            notifyInvalid('Not a valid Orderustaad table QR. Please point at the menu QR.');
            return;
          }

          hasScannedRef.current = true;
          scanner.clear().catch(() => {});

          const nextUrl = `/?vendor=${encodeURIComponent(scannedVendor)}&table=${encodeURIComponent(
            scannedTable
          )}`;
          window.history.replaceState({}, '', nextUrl);
          onScanSuccessRef.current(scannedVendor, scannedTable);
        } catch {
          notifyInvalid('Could not read that QR code. Please try again.');
        }
      },
      () => {
        // Silent per-frame miss while camera searches for a QR
      }
    );

    return () => {
      scanner.clear().catch(() => {});
    };
  }, []);

  return (
    <div className="min-h-screen bg-[#121110] text-[#F5F0E8] flex flex-col items-center justify-center p-6 font-sans">
      <style>{SCANNER_CSS}</style>

      <a
        href="/"
        className="mb-6 text-xs font-semibold text-[#9A9184] hover:text-[#E5B35C] transition-colors"
      >
        ← Back to Orderustaad
      </a>

      <div className="text-center mb-6">
        <div className="inline-flex items-center gap-2 mb-2">
          <span className="w-8 h-8 rounded-lg bg-[#E5B35C] text-[#1A1206] font-extrabold text-base grid place-items-center">
            O
          </span>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#F5F0E8]">
            Orderustaad<span className="text-[#E5B35C]">.</span>
          </h1>
        </div>
        <h2 className="text-lg font-bold">Scan Table QR</h2>
        <p className="text-sm text-[#9A9184] mt-1">
          Point your camera at the table QR standee to open the menu.
        </p>
      </div>

      <div className="bg-[#1C1A18] p-2.5 rounded-3xl border border-[#3A352E] w-full max-w-sm overflow-hidden shadow-2xl">
        <div
          id="ou-qr-reader"
          className="w-full rounded-2xl overflow-hidden bg-[#0a0a0a] min-h-[280px]"
        />
      </div>

      {import.meta.env.DEV && (
        <button
          type="button"
          onClick={() => {
            window.history.replaceState({}, '', '/?vendor=spice-street-kitchen&table=Table-7');
            onScanSuccess('spice-street-kitchen', 'Table-7');
          }}
          className="mt-10 px-4 py-2 bg-[#1C1A18] border border-[#3A352E] text-[#9A9184] text-xs rounded-lg hover:text-[#E5B35C] transition-colors"
        >
          [Dev Only: Simulate scanning "Table 7"]
        </button>
      )}
    </div>
  );
}