/** Share (phone share sheet, e.g. WhatsApp) or download the acknowledgement of payment PDF. */
import { useState } from 'react';
import toast from 'react-hot-toast';
import { Download, Share2 } from 'lucide-react';
import type { Acknowledgement } from '../receipt';
import { downloadAck, shareOrDownloadAck } from '../receiptPdf';
import { btn, btnPrimary } from './ui';

export default function AckButtons({ make, testId = 'hc-ack', label = 'Acknowledgement of payment', primary = false }: {
  /** Builds the acknowledgement when tapped (throws with a reason when it cannot). */
  make: () => Acknowledgement; testId?: string; label?: string; primary?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const run = async (how: 'share' | 'download') => {
    setBusy(true);
    try {
      const a = make();
      if (how === 'download') { await downloadAck(a); toast.success('Acknowledgement downloaded'); return; }
      const r = await shareOrDownloadAck(a);
      if (r === 'downloaded') toast.success('This device cannot attach files to a message: the PDF was downloaded — send it from your files.', { duration: 6000 });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not make the acknowledgement');
    } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-wrap gap-2" data-testid={testId}>
      <button type="button" className={`${primary ? btnPrimary : btn} inline-flex items-center gap-1`} disabled={busy} onClick={() => void run('share')} data-testid={`${testId}-share`}>
        <Share2 size={16} /> Share {label.toLowerCase()} (PDF)
      </button>
      <button type="button" className={`${btn} inline-flex items-center gap-1`} disabled={busy} onClick={() => void run('download')} data-testid={`${testId}-download`} aria-label={`Download ${label.toLowerCase()} PDF`}>
        <Download size={16} /> Download
      </button>
    </div>
  );
}
