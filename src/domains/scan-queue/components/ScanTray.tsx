/**
 * The header's scan tray: an icon with a badge (amber and pulsing when a scan
 * is ready to confirm) listing the scans still to deal with, waiting, ready
 * or failed, with Open the form, View, Retry, Discard and Read now. Hidden
 * when there is nothing to show.
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ScanLine, RotateCcw, Trash2, Eye, ExternalLink } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { useTrayJobs } from '../hooks';
import { readScanJobNow, retryScanJob } from '../queue';
import { patientWords, type ScanJob } from '../records';
import { StatusChip, confirmDiscard, scanWhen } from './ScanParts';
import ScanJobViewer from './ScanJobViewer';

export default function ScanTray() {
  const { user } = useAuth();
  const jobs = useTrayJobs(user?.id);
  const [open, setOpen] = useState(false);
  const [viewing, setViewing] = useState<ScanJob | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const list = jobs ?? [];
  if (!list.length && !viewing) return null;
  const ready = list.filter(j => j.status === 'ready').length;
  const label = `Scans: ${list.length} to deal with${ready ? `, ${ready} ready to confirm` : ''}`;

  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen(o => !o)} className="relative p-2 rounded-lg hover:bg-gray-100" title={label} aria-label={label} aria-expanded={open} data-testid="scan-tray-button">
        <ScanLine size={20} className={ready ? 'text-amber-600' : 'text-gray-600'} />
        {list.length > 0 && (
          <span className={`absolute -top-0.5 -right-0.5 min-w-[1.1rem] h-[1.1rem] px-1 rounded-full text-[10px] font-bold leading-[1.1rem] text-center text-white ${ready ? 'bg-amber-500 animate-pulse' : 'bg-gray-500'}`}>
            {list.length}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-[22rem] max-w-[calc(100vw-1rem)] bg-white rounded-xl shadow-lg border border-gray-200 overflow-hidden z-50" role="dialog" aria-label="Scans" data-testid="scan-tray">
          <div className="px-4 py-3 border-b border-gray-200">
            <h3 className="font-semibold text-gray-900">Scans</h3>
            <p className="text-xs text-gray-500">Saved on the device first, read by Claude when the network allows, added to the record only when you confirm.</p>
          </div>
          <ul className="max-h-96 overflow-y-auto divide-y divide-gray-100">
            {list.map(j => (
              <li key={j.id} className="px-4 py-2.5 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-gray-900">{j.label}</span>
                  <StatusChip status={j.status} />
                </div>
                <p className="text-xs text-gray-500">{patientWords(j) || 'No patient'} · {scanWhen(j.createdAt)}</p>
                {j.lastError && j.status !== 'ready' && <p className="text-[11px] text-amber-800">{j.lastError}</p>}
                <div className="flex flex-wrap gap-1.5 pt-0.5 text-xs">
                  <button type="button" className="rounded border px-2 py-0.5 inline-flex items-center gap-1" onClick={() => { setOpen(false); navigate(j.returnPath); }}><ExternalLink size={12} /> Open the form</button>
                  <button type="button" className="rounded border px-2 py-0.5 inline-flex items-center gap-1" onClick={() => { setOpen(false); setViewing(j); }}><Eye size={12} /> View</button>
                  {j.status === 'failed' && <button type="button" className="rounded border px-2 py-0.5 inline-flex items-center gap-1" onClick={() => void retryScanJob(j.id)}><RotateCcw size={12} /> Retry</button>}
                  {j.status === 'queued' && <button type="button" className="rounded border px-2 py-0.5" onClick={() => void readScanJobNow(j.id)}>Read now</button>}
                  <button type="button" className="rounded border px-2 py-0.5 text-red-700 inline-flex items-center gap-1" onClick={() => void confirmDiscard(j)}><Trash2 size={12} /> Discard</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {viewing && <ScanJobViewer job={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}
