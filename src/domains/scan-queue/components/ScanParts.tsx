/**
 * Small pieces the scanners share: the list of earlier scans on a scanner's
 * capture step, the "Saved on this device" step, and the section banner.
 */
import React from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle, CheckCircle2, CloudOff, Loader2, RotateCcw, Smartphone, Trash2 } from 'lucide-react';
import { discardScanJob, readScanJobNow, retryScanJob } from '../queue';
import { STATUS_WORDS, bannerLines, patientWords, type ScanJob } from '../records';

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

const STATUS_STYLE: Record<ScanJob['status'], string> = {
  queued: 'bg-gray-100 text-gray-700', reading: 'bg-sky-100 text-sky-800', failed: 'bg-red-100 text-red-800',
  ready: 'bg-amber-100 text-amber-900', applied: 'bg-emerald-100 text-emerald-800', discarded: 'bg-gray-100 text-gray-500',
};

export const StatusChip: React.FC<{ status: ScanJob['status'] }> = ({ status }) => (
  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${STATUS_STYLE[status]}`}>
    {status === 'reading' && <Loader2 size={10} className="animate-spin" aria-hidden="true" />}
    {STATUS_WORDS[status]}
  </span>
);

/** Discard after asking (the job stays in the record as discarded). */
export async function confirmDiscard(job: Pick<ScanJob, 'id' | 'label'>): Promise<boolean> {
  if (!window.confirm(`Discard this scan (${job.label})? What Claude read will not be used. The page is kept, not deleted, but it no longer shows in the patient's photos; it still opens from Scanned documents.`)) return false;
  await discardScanJob(job.id);
  toast('Scan discarded');
  return true;
}

/** Earlier scans for this form and patient, on the scanner's capture step. */
export const EarlierScans: React.FC<{
  jobs: ScanJob[] | undefined;
  /** Leave out the job on screen. */
  exceptId?: string | null;
  onReview: (job: ScanJob) => void;
  reviewLabel?: string;
}> = ({ jobs, exceptId, onReview, reviewLabel = 'Review and confirm' }) => {
  const list = (jobs ?? []).filter(j => j.id !== exceptId);
  if (!list.length) return null;
  return (
    <section aria-label="Earlier scans" className="rounded-lg border border-gray-200 bg-white p-2 space-y-1.5" data-testid="earlier-scans">
      <p className="text-xs font-semibold text-gray-700">Earlier scans for this {list[0].patientId ? 'patient' : 'page'}</p>
      <ul className="divide-y divide-gray-100">
        {list.map(j => (
          <li key={j.id} className="py-1.5 flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium text-gray-900">{j.label}</span>
            <span className="text-gray-500">{when(j.createdAt)}</span>
            <StatusChip status={j.status} />
            {j.lastError && j.status !== 'ready' && <span className="w-full text-[11px] text-amber-800">{j.lastError}</span>}
            <span className="ml-auto flex flex-wrap gap-1.5">
              {j.status === 'ready' && <button type="button" className="rounded border border-amber-400 bg-amber-50 px-2 py-0.5 text-amber-900" onClick={() => onReview(j)}>{reviewLabel}</button>}
              {j.status === 'failed' && <button type="button" className="rounded border px-2 py-0.5 inline-flex items-center gap-1" onClick={() => void retryScanJob(j.id)}><RotateCcw size={12} /> Retry</button>}
              {j.status === 'queued' && <button type="button" className="rounded border px-2 py-0.5" onClick={() => void readScanJobNow(j.id)}>Read now</button>}
              <button type="button" className="rounded border px-2 py-0.5 text-red-700 inline-flex items-center gap-1" onClick={() => void confirmDiscard(j)}><Trash2 size={12} /> Discard</button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
};

/** The read was deferred: the scan is safe on the device and will be read later. */
export const SavedOnDevice: React.FC<{ reason?: string | null; failed?: boolean; onClose: () => void; extra?: React.ReactNode }> = ({ reason, failed, onClose, extra }) => (
  <div role="status" className="rounded-lg border border-sky-200 bg-sky-50 p-3 space-y-2 text-sm text-sky-950" data-testid="scan-saved-on-device">
    <p className="font-semibold flex items-center gap-1.5"><Smartphone size={16} aria-hidden="true" /> Saved on this device</p>
    <p className="text-xs">
      {failed
        ? 'Claude could not read it. Retry it from the scan list (the header scan icon) or type the details instead.'
        : 'It will be read automatically when the network allows. You will see a message when it is ready to confirm; nothing is added to the record until you confirm it.'}
    </p>
    {reason && <p className="text-xs text-sky-800 flex items-start gap-1"><CloudOff size={14} className="mt-0.5 shrink-0" aria-hidden="true" /> {reason}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className="px-3 py-1.5 rounded-lg bg-sky-700 text-white text-sm" onClick={onClose}>Close</button>
      {extra}
    </div>
  </div>
);

/** "2 scans read and ready to confirm [Review]" / "1 saved, waiting for the network". */
export const ScanBanner: React.FC<{ jobs: ScanJob[] | undefined; onReview: (job: ScanJob) => void; className?: string }> = ({ jobs, onReview, className = '' }) => {
  const list = jobs ?? [];
  const lines = bannerLines(list);
  if (!lines.ready && !lines.waiting && !lines.failed) return null;
  const firstReady = list.find(j => j.status === 'ready');
  const firstFailed = list.find(j => j.status === 'failed');
  return (
    <div className={`space-y-1.5 ${className}`} data-testid="scan-banner">
      {lines.ready && firstReady && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950 flex flex-wrap items-center gap-2">
          <CheckCircle2 size={16} aria-hidden="true" /> <span>{lines.ready}</span>
          <button type="button" className="ml-auto rounded border border-amber-500 bg-white px-2 py-0.5 text-xs font-medium" onClick={() => onReview(firstReady)}>Review</button>
        </div>
      )}
      {lines.waiting && (
        <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-700 flex items-center gap-2">
          <CloudOff size={14} aria-hidden="true" /> {lines.waiting}
        </div>
      )}
      {lines.failed && firstFailed && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900 flex flex-wrap items-center gap-2">
          <AlertTriangle size={14} aria-hidden="true" /> {lines.failed}
          <button type="button" className="ml-auto rounded border border-red-300 bg-white px-2 py-0.5" onClick={() => onReview(firstFailed)}>Show</button>
        </div>
      )}
    </div>
  );
};

export { patientWords, when as scanWhen };
