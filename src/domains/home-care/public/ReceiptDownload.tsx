/**
 * "Download the receipt (PDF)" on the family's pages (fee page, plan link):
 * the same acknowledgement of payment staff share (receiptPdf.ts), made on
 * the phone from what the page already shows. jsPDF loads only when tapped.
 */
import { useState } from 'react';
import { Download } from 'lucide-react';
import type { Acknowledgement } from '../receiptCore';

export default function ReceiptDownload({ make, testId, label = 'Download the receipt (PDF)' }: {
  make: () => Acknowledgement; testId: string; label?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setBusy(true); setError(null);
    try {
      const a = make();
      const { downloadAck } = await import('../receiptPdf');
      await downloadAck(a);
    } catch {
      setError('The receipt could not be made on this phone. Try again, or ask the practice to send it.');
    } finally { setBusy(false); }
  };
  return (
    <div className="space-y-1">
      <button type="button" disabled={busy} onClick={() => void run()} data-testid={testId}
        className="inline-flex items-center gap-1 min-h-[44px] px-3 rounded-lg border border-emerald-400 bg-white text-sm font-medium text-emerald-900 disabled:opacity-60">
        <Download size={16} aria-hidden="true" /> {busy ? 'Making the receipt…' : label}
      </button>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    </div>
  );
}
