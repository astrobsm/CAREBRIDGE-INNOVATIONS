/**
 * One scan opened from the tray or the patient's record: the page image
 * beside what Claude read. Read-only: confirming happens in the form the
 * scan came from (Open the form).
 */
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import { Sheet } from '../../../components/motion';
import { loadJobPages } from '../queue';
import { fetchCloudPage } from '../cloud';
import { isTextTarget, patientWords, type ScanJob } from '../records';
import type { DocumentFields, LabSlipFields, MdtNoteFields, ScanTextFields, TransfusionChartFields, WoundPhotoFields } from '../readers';
import { StatusChip, scanWhen } from './ScanParts';
import { DOCUMENT_TYPE_LABELS } from '../../document-scanner/utils/documentClassifier';
import { PHASE_LABEL, groupByPhase, readingName, type TransfusionScanReading } from '../../clinical/transfusionChartScan';

/** The chart's readings, read-only, grouped pre / during / post (blank cells shown blank). */
export const TransfusionReadings: React.FC<{ readings: TransfusionScanReading[] }> = ({ readings }) => {
  const g = groupByPhase(readings ?? []);
  const groups: Array<[string, TransfusionScanReading[]]> = [
    [PHASE_LABEL.pre, g.pre], [PHASE_LABEL.during, g.during], [PHASE_LABEL.post, g.post], ['Not placed (the chart does not say)', g.unplaced],
  ];
  if (!readings?.length) return <p className="text-xs text-gray-600">No readings were read from the chart.</p>;
  return (
    <div className="space-y-2">
      {groups.filter(([, list]) => list.length).map(([title, list]) => (
        <section key={title} aria-label={title}>
          <p className="text-xs font-semibold text-gray-700">{title}</p>
          <table className="w-full text-xs">
            <thead><tr className="text-left text-gray-500"><th className="pr-1">Time</th><th className="pr-1">T</th><th className="pr-1">P</th><th className="pr-1">BP</th><th className="pr-1">RR</th><th className="pr-1">SpO2</th><th className="pr-1">Vol</th><th>Notes</th></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {list.map((r, i) => (
                <tr key={r.id} className={r.readable ? '' : 'bg-amber-50'}>
                  <td className="py-0.5 pr-1">{readingName(r, i)}{r.clockTime && r.rowLabel ? ` (${r.clockTime})` : ''}</td>
                  <td className="py-0.5 pr-1">{r.temperature ?? ''}</td>
                  <td className="py-0.5 pr-1">{r.pulse ?? ''}</td>
                  <td className="py-0.5 pr-1">{r.bp ?? ''}</td>
                  <td className="py-0.5 pr-1">{r.respiratoryRate ?? ''}</td>
                  <td className="py-0.5 pr-1">{r.spo2 ?? ''}</td>
                  <td className="py-0.5 pr-1">{r.volumeInfused ?? ''}</td>
                  <td className="py-0.5">{[r.symptoms, r.initials && `(${r.initials})`].filter(Boolean).join(' ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
};

interface Page { id: string; dataUrl?: string; missing?: boolean }

function usePages(job: ScanJob): Page[] | null {
  const [pages, setPages] = useState<Page[] | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      const local = await loadJobPages(job);
      const out: Page[] = [];
      for (const ref of job.pageRefs) {
        const have = local.find(p => p.id === ref.id);
        if (have) { out.push({ id: ref.id, dataUrl: have.dataUrl }); continue; }
        const cloud = ref.store === 'patientPhotos' ? await fetchCloudPage(ref.id) : null;
        out.push(cloud ? { id: ref.id, dataUrl: cloud.dataUrl } : { id: ref.id, missing: true });
      }
      if (live) setPages(out);
    })();
    return () => { live = false; };
  }, [job]);
  return pages;
}

/** What was read, in the target's own shape. */
export const ScanFields: React.FC<{ job: ScanJob }> = ({ job }) => {
  const f = job.fields as unknown;
  if (job.status === 'queued' || job.status === 'reading') return <p className="text-sm text-gray-600">Not read yet.</p>;
  if (!f) return job.rawText ? <pre className="whitespace-pre-wrap text-xs text-gray-800">{job.rawText}</pre> : <p className="text-sm text-gray-600">Nothing was read.</p>;
  if (job.target === 'lab_slip') {
    const reads = (f as LabSlipFields).reads ?? [];
    return (
      <div className="space-y-3">
        {reads.map(r => (
          <section key={r.page} aria-label={`Page ${r.page}`}>
            <p className="text-xs font-semibold text-gray-700">Page {r.page}{r.scan?.testName ? ` · ${r.scan.testName}` : ''}</p>
            {r.error ? <p className="text-xs text-amber-800">{r.error}</p> : (
              <table className="w-full text-xs">
                <tbody className="divide-y divide-gray-100">
                  {(r.scan?.rows ?? []).map(row => (
                    <tr key={row.id} className={row.attention ? 'bg-amber-50' : ''}>
                      <td className="py-0.5 pr-2">{row.name}</td>
                      <td className="py-0.5 pr-2 font-medium">{row.value || '—'}</td>
                      <td className="py-0.5 pr-2 text-gray-500">{row.unit}</td>
                      <td className="py-0.5 text-gray-500">{row.referenceRange}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {!!r.scan?.unreadable.length && <p className="text-[11px] text-amber-800">Could not read: {r.scan.unreadable.join('; ')}</p>}
          </section>
        ))}
      </div>
    );
  }
  if (job.target === 'mdt_note') {
    const s = f as MdtNoteFields;
    const line = (k: string, v?: string | null) => (v ? <p className="text-xs"><span className="text-gray-500">{k}: </span>{v}</p> : null);
    return (
      <div className="space-y-1">
        {line('Specialty', s.specialty)}
        {line('MDT doctor', [s.mdtDoctorName, s.mdtDoctorDesignation].filter(Boolean).join(', '))}
        {line('Reason', s.reason)}
        {line('Findings', s.findings)}
        {line('Impression', s.impression)}
        {line('Diagnoses', (s.diagnoses ?? []).join('; '))}
        {line('Recommendations', (s.recommendations ?? []).map(a => a.text).join('; '))}
        {line('Investigations', (s.investigations ?? []).map(a => a.text).join('; '))}
        {line('Prescription', (s.prescriptions ?? []).map(p => [p.action, p.drug, p.dose, p.route, p.frequency, p.duration].filter(Boolean).join(' ')).join('; '))}
        {line('Follow-up', s.followUp)}
        {!!s.unreadable?.length && <p className="text-[11px] text-amber-800">Could not read: {s.unreadable.join('; ')}</p>}
      </div>
    );
  }
  if (job.target === 'transfusion_chart') {
    const s = f as TransfusionChartFields;
    const line = (k: string, v?: string | null) => (v ? <p className="text-xs"><span className="text-gray-500">{k}: </span>{v}</p> : null);
    return (
      <div className="space-y-2">
        <div className="space-y-0.5">
          {line('Chart date', s.chartDate)}
          {line('Ward/bed', s.wardBed)}
          {line('Product', s.productType)}
          {line('Unit number', s.unitNumber)}
          {line('Start', s.startTime)}
          {line('End', s.endTime)}
        </div>
        <TransfusionReadings readings={s.readings ?? []} />
        {line('Total volume (mL)', s.totalVolume)}
        {line('Complications', s.complications)}
        {line('Outcome', s.outcome ? s.outcome.replace(/_/g, ' ') : null)}
        {!!s.unreadable?.length && <p className="text-[11px] text-amber-800">Could not read: {s.unreadable.join('; ')}</p>}
      </div>
    );
  }
  if (job.target === 'document') {
    const d = f as DocumentFields;
    return (
      <div className="space-y-2">
        <p className="text-xs"><span className="text-gray-500">Type (auto): </span>{DOCUMENT_TYPE_LABELS[d.documentType] ?? d.documentType}</p>
        {!!d.extractedFields?.length && (
          <ul className="text-xs space-y-0.5">{d.extractedFields.map(x => <li key={x.key}><span className="text-gray-500">{x.label}: </span>{x.value}</li>)}</ul>
        )}
        {(d.pages ?? []).map((p, i) => (
          <section key={p.id} aria-label={`Page ${i + 1} text`}>
            <p className="text-xs font-semibold text-gray-700">Page {i + 1}</p>
            {p.error ? <p className="text-xs text-amber-800">{p.error}</p> : p.text ? <pre className="whitespace-pre-wrap text-xs text-gray-800">{p.text}</pre> : <p className="text-xs text-gray-500">No text found.</p>}
          </section>
        ))}
      </div>
    );
  }
  if (job.target === 'wound_photo') {
    const w = f as WoundPhotoFields;
    const line = (k: string, v?: string | null) => (v ? <p className="text-xs"><span className="text-gray-500">{k}: </span>{v}</p> : null);
    const wb = w.wound_bed;
    const pct = (v?: number) => (v == null ? '?' : `${v}%`);
    return (
      <div className="space-y-1">
        {line('Healing stage', w.healing_stage)}
        {wb && line('Wound bed', `granulation ${pct(wb.granulation_pct)}, slough ${pct(wb.slough_pct)}, necrotic ${pct(wb.necrotic_pct)}, epithelialisation ${pct(wb.epithelialization_pct)}`)}
        {line('Edges', w.edges)}
        {line('Exudate', [w.exudate, w.exudate_type].filter(Boolean).join(' · '))}
        {line('Periwound skin', w.surrounding_skin)}
        {!!w.signs_of_infection?.length && <p className="text-xs text-red-700">Possible infection: {w.signs_of_infection.join(', ')}</p>}
        {w.graft_viability && w.graft_viability !== 'N/A' && line('Graft', w.graft_viability)}
        {w.flap_status && w.flap_status !== 'N/A' && line('Flap', w.flap_status)}
        {line('Observations', w.observations)}
        <p className="text-[11px] text-gray-500">The size comes from the on-device measurement in the wound monitor, not from this reading.</p>
      </div>
    );
  }
  const text = (f as ScanTextFields).text ?? job.rawText ?? '';
  return text ? <pre className="whitespace-pre-wrap text-xs text-gray-800">{text}</pre> : <p className="text-sm text-gray-600">Claude found no text.</p>;
};

export const ScanJobViewer: React.FC<{ job: ScanJob; onClose: () => void; localOnly?: boolean }> = ({ job, onClose, localOnly }) => {
  const pages = usePages(job);
  const navigate = useNavigate();
  const who = patientWords(job);
  return (
    <Sheet onClose={onClose} label={`Scan: ${job.label}`} size="4xl" placement="center">
      {close => (
        <div className="p-4 space-y-3" data-testid="scan-job-viewer">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-gray-900">{job.label}</h3>
            <StatusChip status={job.status} />
            {localOnly && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] text-gray-600">only on this device</span>}
          </div>
          <p className="text-xs text-gray-500">{who ? `${who} · ` : ''}scanned {scanWhen(job.createdAt)}{job.createdByName ? ` by ${job.createdByName}` : ''}{job.appliedAt ? ` · ${job.status === 'applied' ? 'applied' : 'closed'} ${scanWhen(job.appliedAt)}${job.appliedByName ? ` by ${job.appliedByName}` : ''}` : ''}</p>
          {job.lastError && job.status !== 'ready' && job.status !== 'applied' && <p className="text-xs text-amber-800">{job.lastError}</p>}
          <div className="grid md:grid-cols-2 gap-3">
            <div className="space-y-2" aria-label="Scanned pages">
              {pages === null && <p className="text-sm text-gray-500">Loading the page…</p>}
              {pages?.map((p, i) => p.dataUrl
                ? <a key={p.id} href={p.dataUrl} target="_blank" rel="noreferrer"><img src={p.dataUrl} alt={`Scanned page ${i + 1}`} className="w-full rounded border bg-white" /></a>
                : <p key={p.id} className="rounded border border-dashed p-4 text-xs text-gray-500">Page {i + 1} is not on this device yet (it arrives with the next sync).</p>)}
            </div>
            <div className="space-y-2" aria-label="What was read">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Read by Claude{job.status === 'ready' ? ': not confirmed yet' : ''}</p>
              <ScanFields job={job} />
              {job.rawText && !isTextTarget(job.target) && job.target !== 'wound_photo' && job.target !== 'report_text' && (
                <details className="text-xs text-gray-600"><summary className="cursor-pointer">Raw text</summary><pre className="whitespace-pre-wrap mt-1">{job.rawText}</pre></details>
              )}
            </div>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            {job.status !== 'applied' && job.status !== 'discarded' && job.returnPath && (
              <button type="button" className="px-3 py-2 text-sm rounded-lg border inline-flex items-center gap-1" onClick={() => { close(); navigate(job.returnPath); }}><ExternalLink size={14} /> Open the form</button>
            )}
            <button type="button" className="px-3 py-2 text-sm rounded-lg bg-gray-800 text-white" onClick={close}>Close</button>
          </div>
        </div>
      )}
    </Sheet>
  );
};

export default ScanJobViewer;
