/**
 * The patient's record: every page scanned for Claude to read (lab slips,
 * MDT notes, scanned text), from every device (the cloud's scan_jobs merged
 * into this device's copy), with scans not yet sent marked "only on this
 * device". Opening one shows the page beside what was read.
 */
import { useEffect, useState } from 'react';
import { FileScan } from 'lucide-react';
import { usePatientScanJobs } from '../hooks';
import { refreshPatientScanJobs, sentFromThisDevice } from '../cloud';
import { thisDeviceId } from '../queue';
import type { ScanJob } from '../records';
import { StatusChip, scanWhen } from './ScanParts';
import ScanJobViewer from './ScanJobViewer';

export default function PatientScanJobsSection({ patientId }: { patientId: string }) {
  const jobs = usePatientScanJobs(patientId);
  const [cloudIds, setCloudIds] = useState<Set<string> | null>(null);
  const [viewing, setViewing] = useState<ScanJob | null>(null);
  const [showClosed, setShowClosed] = useState(false);

  useEffect(() => {
    let live = true;
    void refreshPatientScanJobs(patientId).then(ids => { if (live) setCloudIds(ids); });
    return () => { live = false; };
  }, [patientId]);

  const mine = thisDeviceId();
  const localOnly = (j: ScanJob) => j.deviceId === mine && (cloudIds ? !cloudIds.has(j.id) : !sentFromThisDevice(j));
  const all = jobs ?? [];
  const list = showClosed ? all : all.filter(j => j.status !== 'discarded');
  const hidden = all.length - list.length;

  return (
    <section className="rounded-xl border border-gray-200 p-3 space-y-2" aria-label="Scanned documents read by Claude" data-testid="patient-scan-jobs">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5"><FileScan size={16} aria-hidden="true" /> Scanned documents read by Claude ({list.length})</h3>
        {hidden > 0 && <button type="button" className="text-xs text-sky-700" onClick={() => setShowClosed(true)}>Show {hidden} discarded</button>}
      </div>
      {jobs === undefined ? <p className="text-xs text-gray-500">Loading…</p> : !list.length ? (
        <p className="text-xs text-gray-500">No scans yet. Lab slips, MDT notes and scanned text read by Claude appear here, from every device.</p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {list.map(j => (
            <li key={j.id}>
              <button type="button" onClick={() => setViewing(j)} className="w-full text-left py-2 flex flex-wrap items-center gap-2 hover:bg-gray-50 rounded">
                <span className="text-sm text-gray-900">{j.label}</span>
                <StatusChip status={j.status} />
                {localOnly(j) && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] text-gray-600">only on this device</span>}
                <span className="ml-auto text-xs text-gray-500">{scanWhen(j.createdAt)}{j.createdByName ? ` · ${j.createdByName}` : ''}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {viewing && <ScanJobViewer job={viewing} localOnly={localOnly(viewing)} onClose={() => setViewing(null)} />}
    </section>
  );
}
