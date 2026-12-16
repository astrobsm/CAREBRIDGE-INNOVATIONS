/**
 * Upload a paper transfusion monitoring chart, read by Claude on the
 * offline-first scan queue (src/domains/scan-queue, target 'transfusion_chart').
 *
 *   1. The chart's photographs are saved on the device first (the patient's
 *      document photos) with a scan job, before any network call.
 *   2. Claude reads it now, or later in the background when the network
 *      allows ("Saved on this device"; a toast says when it is ready).
 *   3. The clinician checks what was read, laid out as pre-, during- and
 *      post-transfusion observations, corrects it, and only then saves the
 *      chart (the job becomes 'applied'). Discard is allowed.
 *
 * A cell left blank on the chart stays blank: nothing is defaulted
 * (transfusionChartScan.ts). The earlier "Extract Text" placeholder (fake OCR)
 * is gone. "Save the image only" keeps the old upload-without-reading path.
 */
import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { v4 as uuidv4 } from 'uuid';
import { Camera, CheckCircle2, FileUp, Plus, Sparkles, Trash2, Upload, X } from 'lucide-react';
import { Sheet } from '../../../components/motion';
import { PatientSelector } from '../../../components/patient';
import { db } from '../../../database';
import { syncRecord } from '../../../services/cloudSyncService';
import { AI_MAX_IMAGES } from '../../../services/aiProxy';
import { useAuth } from '../../../contexts/AuthContext';
import { patientFullName } from '../../../utils/patientName';
import type { Patient, TransfusionMonitoringChart } from '../../../types';
import { capturePhoto, type CapturedPhoto } from '../../photos/photoService';
import { enqueueScan, loadJobPages, markScanJobApplied, runScanJob, watchScanJob } from '../../scan-queue/queue';
import { useFormScanJobs } from '../../scan-queue/hooks';
import { asCaptured } from '../../scan-queue/capture';
import { EarlierScans, SavedOnDevice, confirmDiscard } from '../../scan-queue/components/ScanParts';
import type { ScanJob } from '../../scan-queue/records';
import { useSearchParams } from 'react-router-dom';
import { SCAN_DRAFT_PARAM, clearPageDraft, loadPageDraft, savePageDraft } from '../../results/slipTrayDraft';
import {
  OUTCOMES, PHASE_LABEL, TRANSFUSION_PHASES, chartFieldsFromScan, chartProblems, groupByPhase, readingProblems, transfusionScanText,
  type TransfusionChartScan, type TransfusionPhase, type TransfusionScanReading,
} from '../transfusionChartScan';

/** The page the scans come back to (?scanJob= opens the review). */
export const TRANSFUSION_SCAN_PATH = '/blood-transfusion';

interface Props {
  open: boolean;
  onClose: () => void;
  hospitalId?: string;
  /** Open this scan job for review (the toast's Open, the tray, the banner). */
  initialJobId?: string | null;
}

const input = 'w-full rounded border border-gray-300 px-1.5 py-1 text-xs';
const OUTCOME_LABEL: Record<typeof OUTCOMES[number], string> = {
  completed_uneventful: 'Completed uneventful',
  completed_with_reaction: 'Completed with reaction',
  stopped_due_to_reaction: 'Stopped due to reaction',
};

const VALUE_COLS: Array<[keyof TransfusionScanReading, string, string]> = [
  ['temperature', 'Temp (°C)', 'temperature'], ['pulse', 'Pulse', 'pulse'], ['bp', 'BP', 'BP'], ['respiratoryRate', 'RR', 'respiratory rate'],
  ['spo2', 'SpO2 (%)', 'SpO2'], ['volumeInfused', 'Vol (mL)', 'volume'], ['symptoms', 'Symptoms / notes', 'symptoms'], ['initials', 'Initials', 'initials'],
];

function ReadingRows({ title, rows, onChange, onRemove }: {
  title: string; rows: TransfusionScanReading[];
  onChange: (id: string, patch: Partial<TransfusionScanReading>) => void; onRemove: (id: string) => void;
}) {
  if (!rows.length) return null;
  return (
    <section aria-label={title} className="space-y-1" data-testid={`transfusion-phase-${title.split(' ')[0].toLowerCase().replace(/[^a-z]/g, '')}`}>
      <h4 className="text-xs font-semibold text-gray-800">{title}</h4>
      <div className="overflow-x-auto">
        <table className="min-w-[760px] w-full text-xs">
          <thead>
            <tr className="text-left text-gray-500">
              <th className="pr-1 font-medium">Phase</th><th className="pr-1 font-medium">Time</th>
              {VALUE_COLS.map(([k, label]) => <th key={k} className="pr-1 font-medium">{label}</th>)}<th />
            </tr>
          </thead>
          <tbody>
            {rows.map(r => {
              const name = r.rowLabel || r.clockTime || 'row';
              return (
                <tr key={r.id} className={r.readable ? '' : 'bg-amber-50'}>
                  <td className="pr-1 py-0.5">
                    <select aria-label={`Phase of ${name}`} className={input} value={r.phase ?? ''} onChange={e => onChange(r.id, { phase: (e.target.value || null) as TransfusionPhase | null })}>
                      <option value="">Choose…</option>
                      {TRANSFUSION_PHASES.map(p => <option key={p} value={p}>{p === 'pre' ? 'Pre' : p === 'during' ? 'During' : 'Post'}</option>)}
                    </select>
                  </td>
                  <td className="pr-1 py-0.5"><input aria-label={`Time of ${name}`} className={input} value={r.rowLabel ?? r.clockTime ?? ''} onChange={e => onChange(r.id, { rowLabel: e.target.value || null })} /></td>
                  {VALUE_COLS.map(([k, , word]) => (
                    <td key={k} className="pr-1 py-0.5">
                      <input aria-label={`${word} at ${name}`} className={input} value={(r[k] as string | null) ?? ''} onChange={e => onChange(r.id, { [k]: e.target.value || null } as Partial<TransfusionScanReading>)} />
                    </td>
                  ))}
                  <td><button type="button" className="p-1 text-red-600" aria-label={`Remove ${name}`} onClick={() => onRemove(r.id)}><Trash2 size={12} /></button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function TransfusionChartScanSheet({ open, onClose, hospitalId, initialJobId }: Props) {
  const { user } = useAuth();
  const [patient, setPatient] = useState<Patient | null>(null);
  const [photos, setPhotos] = useState<CapturedPhoto[]>([]);
  const [job, setJob] = useState<ScanJob | null>(null);
  const [scanning, setScanning] = useState(false);
  const [deferred, setDeferred] = useState<{ reason: string | null; failed: boolean } | null>(null);
  const [scan, setScan] = useState<TransfusionChartScan | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const unwatch = useRef<() => void>(() => {});
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; unwatch.current(); }; }, []);
  const earlier = useFormScanJobs('transfusion_chart', patient ? { patientId: patient.id } : { path: open ? TRANSFUSION_SCAN_PATH : undefined });

  // Pages taken but not yet sent are kept on the device as they are taken (a
  // reload while the camera is open brings them back), with ?scanDraft= in the
  // address so the reloaded page reopens this sheet (16 Dec 2026).
  const draftKey = `transfusion:${user?.id ?? 'signed-out'}`;
  const [, setParams] = useSearchParams();
  const [restored, setRestored] = useState(0);
  const draftLoaded = useRef(false);
  useEffect(() => {
    if (!open) { draftLoaded.current = false; return; }
    if (initialJobId) { draftLoaded.current = true; return; }
    let live = true;
    void loadPageDraft(draftKey).then(async ({ pages, meta }) => {
      if (!live || !pages.length) return;
      setPhotos(ps => (ps.length ? ps : pages));
      setRestored(pages.length);
      if (meta.patientId) { const p = await db.patients.get(meta.patientId); if (live && p) setPatient(cur => cur ?? p); }
    }).finally(() => { draftLoaded.current = true; });
    return () => { live = false; };
  }, [open, initialJobId, draftKey]);
  useEffect(() => {
    if (!open || !draftLoaded.current) return;
    const keep = job ? [] : photos;
    void savePageDraft(draftKey, keep, { patientId: patient?.id });
    const want = keep.length ? '1' : null;
    setParams(prev => {
      if ((prev.get(SCAN_DRAFT_PARAM) ?? null) === want) return prev;
      const next = new URLSearchParams(prev);
      if (want) next.set(SCAN_DRAFT_PARAM, want); else next.delete(SCAN_DRAFT_PARAM);
      return next;
    }, { replace: true });
  }, [open, photos, job, patient?.id, draftKey, setParams]);

  const reset = () => {
    setPatient(null); setPhotos([]); setJob(null); setDeferred(null); setScan(null); setError(null); setRestored(0);
  };
  const close = () => {
    // Closing drops the pages not yet sent: ask first.
    if (photos.length && !job && !window.confirm(`Discard the ${photos.length} page${photos.length === 1 ? '' : 's'} you took? They have not been saved or read yet.`)) return;
    void clearPageDraft(draftKey);
    setParams(prev => {
      if (!prev.has(SCAN_DRAFT_PARAM)) return prev;
      const next = new URLSearchParams(prev);
      next.delete(SCAN_DRAFT_PARAM);
      return next;
    }, { replace: true });
    reset(); onClose();
  };

  const addFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    try {
      const got: CapturedPhoto[] = [];
      for (const f of Array.from(list)) got.push(await capturePhoto(f));
      setPhotos(p => [...p, ...got].slice(0, AI_MAX_IMAGES));
      setJob(null); setDeferred(null); setScan(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'The photo could not be read');
    }
  };

  /** Save the pages and a scan job on the device, then read them (now, or later in the background). */
  const read = async () => {
    if (!photos.length || !patient) return;
    if (!user) { toast.error('Sign in to scan'); return; }
    setScanning(true); setError(null); setDeferred(null);
    try {
      const queued = await enqueueScan({
        target: 'transfusion_chart', label: photos.length > 1 ? `Transfusion chart, ${photos.length} pages` : 'Transfusion chart', documentType: 'document',
        patient, returnPath: `${TRANSFUSION_SCAN_PATH}?tab=charts&scanJob=:jobId`, pages: photos, user,
        photoKind: 'document', caption: 'Transfusion monitoring chart, scanned for reading',
      });
      if (!mounted.current) return;
      setJob(queued);
      unwatch.current = watchScanJob(queued.id);
      const after = await runScanJob(queued.id);
      unwatch.current();
      if (!mounted.current) return; // closed while reading: the toast announces it
      if (after) setJob(after);
      if (after?.status === 'ready' && after.fields) { setScan(after.fields as TransfusionChartScan); return; }
      setDeferred({ reason: after?.lastError ?? null, failed: after?.status === 'failed' });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The scan could not be saved');
    } finally {
      if (mounted.current) { unwatch.current(); setScanning(false); }
    }
  };

  /** Open a scan that has been read: its pages back, the review filled. */
  const reviewJob = async (j: ScanJob) => {
    const pages = await loadJobPages(j);
    if (!mounted.current) return;
    if (!pages.length) { toast.error('The scanned pages are not on this device yet. Try again after the next sync.'); return; }
    const p = j.patientId ? await db.patients.get(j.patientId) : undefined;
    if (!mounted.current) return;
    if (!p) { toast.error('The patient of this scan is not on this device yet.'); return; }
    setPatient(p);
    setPhotos(pages.map(asCaptured));
    setJob(j); setDeferred(null); setError(null);
    setScan(j.fields ? (j.fields as TransfusionChartScan) : null);
  };

  useEffect(() => {
    if (!open || !initialJobId) return;
    void db.scanJobs.get(initialJobId).then(j => { if (j && j.status === 'ready' && j.target === 'transfusion_chart') void reviewJob(j); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialJobId]);

  const setReading = (id: string, patch: Partial<TransfusionScanReading>) =>
    setScan(s => (s ? { ...s, readings: s.readings.map(r => (r.id === id ? { ...r, ...patch } : r)) } : s));
  const removeReading = (id: string) => setScan(s => (s ? { ...s, readings: s.readings.filter(r => r.id !== id) } : s));
  const addReading = () => setScan(s => (s ? {
    ...s, readings: [...s.readings, {
      id: uuidv4(), rowLabel: null, clockTime: null, phase: null, temperature: null, pulse: null, bp: null,
      respiratoryRate: null, spo2: null, volumeInfused: null, symptoms: null, initials: null, readable: true,
    }],
  } : s));
  const setHead = (patch: Partial<TransfusionChartScan>) => setScan(s => (s ? { ...s, ...patch } : s));

  const problems = scan ? [...chartProblems(scan), ...readingProblems(scan.readings)] : [];

  /** The clinician confirmed: the chart is saved and the scan marked applied. */
  const apply = async () => {
    if (!scan || !patient || !user || problems.length) return;
    setSaving(true); setError(null);
    try {
      const now = new Date();
      const chart: TransfusionMonitoringChart = {
        id: uuidv4(),
        chartId: `CHART-${Date.now()}`,
        patientId: patient.id,
        hospitalId: patient.hospitalId || patient.registeredHospitalId || hospitalId,
        patientName: patientFullName(patient),
        hospitalNumber: patient.hospitalNumber,
        ...chartFieldsFromScan(scan),
        uploadedChartBase64: photos[0]?.dataUrl,
        ocrText: transfusionScanText(scan),
        ocrProcessedAt: now,
        status: 'uploaded',
        createdAt: now,
        updatedAt: now,
      };
      await db.transfusionMonitoringCharts.add(chart);
      void syncRecord('transfusionMonitoringCharts', chart as unknown as Record<string, unknown>);
      if (job) await markScanJobApplied(job.id, user);
      toast.success('Monitoring chart saved');
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The chart could not be saved');
    } finally {
      setSaving(false);
    }
  };

  /** The old path: keep the picture without reading it. */
  const saveImageOnly = async () => {
    if (!patient || !photos.length) return;
    try {
      const now = new Date();
      const chart: TransfusionMonitoringChart = {
        id: uuidv4(), chartId: `CHART-${Date.now()}`, patientId: patient.id,
        hospitalId: patient.hospitalId || patient.registeredHospitalId || hospitalId,
        patientName: patientFullName(patient), hospitalNumber: patient.hospitalNumber, wardBed: '',
        chartDate: now, productType: '', unitNumber: '', entries: [],
        uploadedChartBase64: photos[0].dataUrl, status: 'uploaded', createdAt: now, updatedAt: now,
      };
      await db.transfusionMonitoringCharts.add(chart);
      void syncRecord('transfusionMonitoringCharts', chart as unknown as Record<string, unknown>);
      toast.success('Chart uploaded successfully');
      close();
    } catch {
      toast.error('Failed to save chart');
    }
  };

  const g = scan ? groupByPhase(scan.readings) : null;

  return (
    <Sheet open={open} onClose={close} label="Upload Monitoring Chart" size="4xl" closeOnBackdrop={false} hasUnsavedInput={photos.length > 0 ? true : undefined}>
      {() => (
        <div data-testid="transfusion-chart-scan">
          <div className="flex items-center justify-between p-4 border-b bg-green-50">
            <h2 className="text-xl font-semibold flex items-center gap-2"><Upload className="text-green-600" /> Upload Monitoring Chart</h2>
            <button type="button" onClick={close} className="p-2 hover:bg-green-100 rounded-lg" title="Close"><X size={20} /></button>
          </div>

          <div className="p-4 sm:p-6 overflow-y-auto max-h-[calc(90vh-8rem)] space-y-5">
            {!scan && <EarlierScans jobs={earlier} exceptId={job?.id} onReview={j => void reviewJob(j)} />}

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Select Patient *</label>
              {scan || job ? (
                <p className="text-sm text-gray-900">{patient ? `${patientFullName(patient)} (${patient.hospitalNumber})` : ''}</p>
              ) : (
                <PatientSelector value={patient?.id || ''} onChange={(_id, p) => setPatient(p || null)} placeholder="Search patient for monitoring chart..." />
              )}
            </div>

            {!scan && (
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Chart photographs (up to {AI_MAX_IMAGES} pages)</label>
                {restored > 0 && photos.length > 0 && (
                  <p className="mb-2 rounded-lg bg-emerald-50 px-2 py-1 text-xs text-emerald-800" data-testid="scan-draft-restored">
                    {restored} page{restored === 1 ? '' : 's'} you took earlier {restored === 1 ? 'was' : 'were'} kept on this device.
                  </p>
                )}
                <div className="flex flex-wrap gap-2 mb-3">
                  {photos.map((p, i) => (
                    <div key={p.id} className="relative">
                      <img src={p.thumbDataUrl} alt={`Chart page ${i + 1}`} className="h-24 w-20 object-cover rounded border" />
                      {!job && <button type="button" className="absolute -top-1.5 -right-1.5 bg-white rounded-full border p-0.5" aria-label="Remove page" onClick={() => setPhotos(ps => ps.filter(x => x.id !== p.id))}><Trash2 size={12} /></button>}
                    </div>
                  ))}
                </div>
                {!job && photos.length < AI_MAX_IMAGES && (
                  <div className="flex gap-3">
                    <button type="button" onClick={() => fileRef.current?.click()} className="flex-1 p-4 border-2 border-dashed border-gray-300 rounded-lg hover:border-green-400 hover:bg-green-50">
                      <FileUp className="mx-auto text-gray-400 mb-2" size={28} /><p className="text-sm text-gray-600">Upload from device</p>
                    </button>
                    <button type="button" onClick={() => cameraRef.current?.click()} className="flex-1 p-4 border-2 border-dashed border-gray-300 rounded-lg hover:border-green-400 hover:bg-green-50">
                      <Camera className="mx-auto text-gray-400 mb-2" size={28} /><p className="text-sm text-gray-600">Take a photo</p>
                    </button>
                  </div>
                )}
                <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" data-testid="transfusion-chart-files" title="Upload chart image from device"
                  onChange={e => { void addFiles(e.target.files); e.target.value = ''; }} />
                <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" title="Capture chart image with camera"
                  onChange={e => { void addFiles(e.target.files); e.target.value = ''; }} />
                <p className="mt-2 text-xs text-gray-500">The photographs are saved on this device first. Claude reads only what is written on the chart; a blank cell stays blank. Nothing is added to the record until you check it and save.</p>
              </div>
            )}

            {scanning && job && <p className="text-sm text-sky-800" role="status">Saved on this device. Claude is reading the chart…</p>}
            {deferred && (
              <SavedOnDevice reason={deferred.reason} failed={deferred.failed} onClose={close} />
            )}
            {error && <p className="text-sm text-red-700">{error}</p>}

            {scan && g && (
              <div className="space-y-4" data-testid="transfusion-scan-review">
                <div className="grid gap-4 md:grid-cols-[minmax(0,14rem)_1fr]">
                  <div className="space-y-2">
                    {photos.map((p, i) => <a key={p.id} href={p.dataUrl} target="_blank" rel="noreferrer"><img src={p.dataUrl} alt={`Scanned chart page ${i + 1}`} className="w-full rounded border bg-white" /></a>)}
                  </div>
                  <div className="space-y-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">Read by Claude: check every value against the chart before saving</p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      <label className="text-xs text-gray-600">Chart date *<input type="date" aria-label="Chart date" className={input} value={scan.chartDate ?? ''} onChange={e => setHead({ chartDate: e.target.value || null })} /></label>
                      <label className="text-xs text-gray-600">Ward / bed<input aria-label="Ward / bed" className={input} value={scan.wardBed ?? ''} onChange={e => setHead({ wardBed: e.target.value || null })} /></label>
                      <label className="text-xs text-gray-600">Product<input aria-label="Product" className={input} value={scan.productType ?? ''} onChange={e => setHead({ productType: e.target.value || null })} /></label>
                      <label className="text-xs text-gray-600">Unit number<input aria-label="Unit number" className={input} value={scan.unitNumber ?? ''} onChange={e => setHead({ unitNumber: e.target.value || null })} /></label>
                      <label className="text-xs text-gray-600">Start time<input type="time" aria-label="Start time" className={input} value={scan.startTime ?? ''} onChange={e => setHead({ startTime: e.target.value || null })} /></label>
                      <label className="text-xs text-gray-600">End time<input type="time" aria-label="End time" className={input} value={scan.endTime ?? ''} onChange={e => setHead({ endTime: e.target.value || null })} /></label>
                    </div>
                  </div>
                </div>

                <ReadingRows title={PHASE_LABEL.pre} rows={g.pre} onChange={setReading} onRemove={removeReading} />
                <ReadingRows title={PHASE_LABEL.during} rows={g.during} onChange={setReading} onRemove={removeReading} />
                <ReadingRows title={PHASE_LABEL.post} rows={g.post} onChange={setReading} onRemove={removeReading} />
                <ReadingRows title="Not placed: choose pre, during or post" rows={g.unplaced} onChange={setReading} onRemove={removeReading} />
                {!scan.readings.length && <p className="text-sm text-gray-600">Claude found no readings on this chart. Add them by hand or discard the scan.</p>}
                <button type="button" className="text-xs text-sky-700 inline-flex items-center gap-1" onClick={addReading}><Plus size={12} /> Add a row</button>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <label className="text-xs text-gray-600">Total volume (mL)<input aria-label="Total volume" className={input} value={scan.totalVolume ?? ''} onChange={e => setHead({ totalVolume: e.target.value || null })} /></label>
                  <label className="text-xs text-gray-600">Complications<input aria-label="Complications" className={input} value={scan.complications ?? ''} onChange={e => setHead({ complications: e.target.value || null })} /></label>
                  <label className="text-xs text-gray-600">Outcome
                    <select aria-label="Outcome" className={input} value={scan.outcome ?? ''} onChange={e => setHead({ outcome: (e.target.value || null) as TransfusionChartScan['outcome'] })}>
                      <option value="">Not ticked</option>
                      {OUTCOMES.map(o => <option key={o} value={o}>{OUTCOME_LABEL[o]}</option>)}
                    </select>
                  </label>
                </div>
                {!!scan.unreadable.length && <p className="text-xs text-amber-800">Claude could not read: {scan.unreadable.join('; ')}</p>}
                {!!problems.length && (
                  <ul className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 list-disc list-inside" data-testid="transfusion-scan-problems">
                    {problems.map(p => <li key={p}>{p}</li>)}
                  </ul>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap justify-end gap-2 p-4 border-t bg-gray-50">
            {job && (scan || deferred) && (
              <button type="button" className="mr-auto px-3 py-2 text-sm rounded-lg border border-red-200 text-red-700" onClick={() => void confirmDiscard(job).then(ok => { if (ok) close(); })}>
                <Trash2 size={14} className="inline mr-1" />Discard scan
              </button>
            )}
            <button type="button" onClick={close} className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg">Cancel</button>
            {!scan && !job && (
              <>
                <button type="button" onClick={() => void saveImageOnly()} disabled={!patient || !photos.length || scanning}
                  className="px-4 py-2 rounded-lg border border-gray-300 text-gray-700 disabled:opacity-50">Save the image only</button>
                <button type="button" onClick={() => void read()} disabled={!patient || !photos.length || scanning}
                  className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50 flex items-center gap-2">
                  <Sparkles size={16} /> {scanning ? 'Claude is reading the chart…' : 'Save and read with Claude'}
                </button>
              </>
            )}
            {scan && (
              <button type="button" onClick={() => void apply()} disabled={saving || problems.length > 0}
                className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50 flex items-center gap-2">
                <CheckCircle2 size={16} /> {saving ? 'Saving…' : 'Confirm and save chart'}
              </button>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}
