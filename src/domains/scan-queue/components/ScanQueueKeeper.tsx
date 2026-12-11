/**
 * Renders nothing: starts the background scan reader (app start, `online`,
 * every 2 minutes while visible) and, when a scan is read while no scanner is
 * watching it, says so with a toast whose Open button goes back to the form.
 */
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { onScanJobRead, startScanRunner } from '../queue';
import { readToastText } from '../records';

export default function ScanQueueKeeper() {
  const navigate = useNavigate();
  // The router hands out a new navigate on every route change: keep the
  // runner started once, and use the latest navigate.
  const nav = useRef(navigate);
  nav.current = navigate;
  useEffect(() => {
    const off = onScanJobRead((job, { watched }) => {
      if (watched) return; // the open scanner shows it
      toast(t => (
        <span className="flex items-center gap-3" data-testid="scan-read-toast">
          <span>{readToastText(job)}</span>
          <button type="button" className="shrink-0 rounded border border-gray-300 px-2 py-0.5 text-xs font-medium"
            onClick={() => { toast.dismiss(t.id); nav.current(job.returnPath); }}>Open</button>
        </span>
      ), { id: `scan-read-${job.id}`, duration: 15000 });
    });
    const stop = startScanRunner();
    return () => { off(); stop(); };
  }, []);
  return null;
}
