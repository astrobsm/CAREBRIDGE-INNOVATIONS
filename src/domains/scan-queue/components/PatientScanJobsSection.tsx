/**
 * The scans read by Claude in the patient's "Scanned documents" section
 * (document-scanner/components/ScannedDocumentsPanel, which shows them with
 * the saved documents): every page scanned for reading (lab slips, MDT notes,
 * scanned text, transfusion charts, documents), from every device (the
 * cloud's scan_jobs merged into this device's copy), with scans not yet sent
 * marked "only on this device". Opening one shows the page beside what was
 * read; a document ready to confirm opens in the scanner to check and save.
 */
import { useEffect, useState } from 'react';
import { usePatientScanJobs } from '../hooks';
import { refreshPatientScanJobs, sentFromThisDevice } from '../cloud';
import { thisDeviceId } from '../queue';
import type { ScanJob } from '../records';
import { StatusChip, scanWhen } from './ScanParts';

/** The patient's scan jobs, refreshed from the cloud once, with "only on this device" known. */
export function usePatientScanList(patientId: string | undefined, enabled = true) {
  const jobs = usePatientScanJobs(enabled ? patientId : undefined);
  const [cloudIds, setCloudIds] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (!enabled || !patientId) return;
    let live = true;
    void refreshPatientScanJobs(patientId).then(ids => { if (live) setCloudIds(ids); });
    return () => { live = false; };
  }, [patientId, enabled]);
  const mine = thisDeviceId();
  const localOnly = (j: ScanJob) => j.deviceId === mine && (cloudIds ? !cloudIds.has(j.id) : !sentFromThisDevice(j));
  return { jobs, localOnly };
}

/** The rows (no heading: the section around them has it). */
export function PatientScanJobsList({ jobs, localOnly, onOpen }: {
  jobs: ScanJob[];
  localOnly: (j: ScanJob) => boolean;
  onOpen: (j: ScanJob) => void;
}) {
  if (!jobs.length) return null;
  return (
    <ul className="space-y-1.5" aria-label="Scans read by Claude" data-testid="patient-scan-jobs">
      {jobs.map(j => (
        <li key={j.id}>
          <button type="button" onClick={() => onOpen(j)} className="w-full text-left rounded-lg border border-gray-200 bg-white px-3 py-2 flex flex-wrap items-center gap-2 hover:border-indigo-300 hover:bg-indigo-50/40">
            <span className="text-sm text-gray-900">{j.label}</span>
            <StatusChip status={j.status} />
            {j.status === 'ready' && j.target === 'document' && <span className="text-[11px] text-amber-800">Check and save</span>}
            {localOnly(j) && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] text-gray-600">only on this device</span>}
            <span className="ml-auto text-xs text-gray-500">{scanWhen(j.createdAt)}{j.createdByName ? ` · ${j.createdByName}` : ''}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
