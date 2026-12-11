// Settings -> Offline & Sync: "Re-send all records on this device to the cloud".
// Administrators only (super_admin, hospital_admin). The repair for a device
// that may have missed rows: every record on the device is sent again (upserts
// by id, nothing deleted). See cloudSyncService.resendAllRecords.

import { useState } from 'react';
import { UploadCloud, RefreshCw, AlertCircle, CheckCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  resendAllRecords,
  getAwaitingColumns,
  getOversizedRows,
  type ResendProgress,
  type ResendSummary,
} from '../../../services/cloudSyncService';

const PHASE_LABEL: Record<ResendProgress['phase'], string> = {
  counting: 'Counting the records on this device…',
  pull: 'Fetching the latest from the cloud first…',
  columns: 'Checking columns the cloud was missing…',
  push: 'Sending records…',
  done: 'Finished',
};

interface Props {
  isOnline: boolean;
}

export default function ResendAllRecordsCard({ isOnline }: Props) {
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<ResendProgress | null>(null);
  const [result, setResult] = useState<ResendSummary | null>(null);
  const awaiting = getAwaitingColumns();
  const oversized = getOversizedRows();

  const run = async () => {
    const ok = window.confirm(
      'Re-send all records on this device to the cloud?\n\n' +
      'Every record stored on this device is sent again. Nothing is deleted, here or in the cloud, ' +
      'and records already in the cloud are simply updated with this device’s copy ' +
      '(the latest from the cloud is fetched first). It can take several minutes; keep the app open ' +
      'and the device online until it finishes.',
    );
    if (!ok) return;
    setRunning(true);
    setResult(null);
    try {
      const summary = await resendAllRecords(setProgress);
      setResult(summary);
      if (summary.ok) toast.success(summary.message);
      else toast.error(summary.message);
    } finally {
      setRunning(false);
    }
  };

  const pct = progress && progress.tablesTotal
    ? Math.min(100, Math.round((progress.tablesDone / progress.tablesTotal) * 100))
    : 0;

  return (
    <div className="card border p-4 space-y-3" data-testid="resend-all-records">
      <h3 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
        <UploadCloud className="w-5 h-5 text-indigo-600" />
        Re-send all records on this device
      </h3>
      <p className="text-sm text-gray-600">
        Administrators only. Use this once on each device after an update, or whenever records seem to be
        missing on other devices. Every record on this device is sent to the cloud again; nothing is deleted.
      </p>

      {awaiting.length > 0 && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800">
          <p className="font-medium">Waiting for the cloud to add {awaiting.length === 1 ? 'a column' : 'columns'}:</p>
          <ul className="list-disc ml-5 mt-1">
            {awaiting.map(a => (
              <li key={a.table}>{a.table}: {a.columns.join(', ')} (since {new Date(a.since).toLocaleDateString()})</li>
            ))}
          </ul>
          <p className="mt-1">
            These values are kept on this device and sent automatically once the SQL that adds them has been run.
          </p>
        </div>
      )}

      {oversized.length > 0 && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800">
          {oversized.length} {oversized.length === 1 ? 'record was' : 'records were'} refused by the cloud as too
          large to upload ({[...new Set(oversized.map(o => o.table))].join(', ')}). They are safe on this device.
        </div>
      )}

      {progress && (running || progress.phase !== 'done') && (
        <div className="space-y-1" aria-live="polite">
          <p className="text-sm text-gray-700">{PHASE_LABEL[progress.phase]}</p>
          {progress.phase === 'push' && (
            <>
              <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                <div className="h-full bg-indigo-600 transition-all" style={{ width: `${pct}%` }} />
              </div>
              <p className="text-xs text-gray-500">
                Table {progress.tablesDone} of {progress.tablesTotal}
                {progress.table ? ` (${progress.table})` : ''} · {progress.pushed} of about {progress.recordsTotal} records sent
                {progress.failed ? ` · ${progress.failed} failed` : ''}
              </p>
            </>
          )}
        </div>
      )}

      {result && (
        <div className={`p-3 rounded-lg border text-sm flex items-start gap-2 ${result.ok ? 'bg-green-50 border-green-200 text-green-800' : 'bg-red-50 border-red-200 text-red-800'}`}>
          {result.ok ? <CheckCircle className="w-4 h-4 mt-0.5 shrink-0" /> : <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />}
          <span>{result.message}</span>
        </div>
      )}

      <button
        onClick={run}
        disabled={running || !isOnline}
        className="btn btn-secondary w-full"
      >
        {running ? <RefreshCw className="animate-spin" size={18} /> : <UploadCloud size={18} />}
        {running ? 'Re-sending…' : !isOnline ? 'Offline' : 'Re-send all records to the cloud'}
      </button>
    </div>
  );
}
