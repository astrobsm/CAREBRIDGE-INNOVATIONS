/**
 * Scan a stack of diagnostic reports and merge them into one analysis.
 *
 * Several pages at once is the whole point — cross-modality correlation needs
 * the blood gas, the full blood count and the culture together, and a clinician
 * handed four printouts should not run four separate analyses and reconcile
 * them by eye.
 *
 * The values read off the paper stay visible and editable before anything is
 * interpreted. Recognition misreads, and a number nobody checked is a number
 * nobody should act on.
 *
 * A PDF with a text layer is read on this device. Photographs and scanned PDF
 * pages go through the scan queue (saved first, read by Claude now or when the
 * network returns): one waiting is shown as "Saved — waiting for the network",
 * with no values, and once read it is offered back here (and on the assistant
 * page) to add to the analysis. The identity check runs on that text too.
 *
 * Pages picked but not yet read are kept on this device as they are added
 * (16 Dec 2026), and the address carries ?scanDraft=<patient>: a phone that
 * reloads the app while the camera is open reopens this panel with them.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, Camera, CheckCircle2, Clock, FileText, Loader2, Plus, Upload, X } from 'lucide-react';
import {
  scanReports, identityWarnings, readRecordedReports, addQueuedReports, WAITING_TEXT,
  type ScannedFile, type ScanResult,
} from '../services/scanPipeline';
import { useOptionalAuth } from '../../../contexts/AuthContext';
import { useFormScanJobs } from '../../scan-queue/hooks';
import { markScanJobApplied } from '../../scan-queue/queue';
import { resolveScanPatient } from '../../scan-queue/textScan';
import type { ScanJob } from '../../scan-queue/records';
import type { RecordReport } from '../services/patientBridge';
import type { PatientContext } from '../services/engine/types';
import type { Extraction } from '../services/engine/context';
import { readFileAsDataUrl, type CapturedPhoto } from '../../photos/photoService';
import { SCAN_DRAFT_PARAM, clearPageDraft, loadPageDraft, savePageDraft, type PageDraftMeta } from '../../results/slipTrayDraft';
import { draftToFiles, nameKey, reportDraftKey, toDraftPage, type DraftFile } from '../services/reportDraft';

const newPageId = () => `rp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

interface Props {
  patient: PatientContext;
  /** The selected patient's id: photographed reports are saved under it and offered back for it. */
  patientId: string;
  /** Where the "read and ready" toast's Open goes back to. */
  returnPath?: string;
  /** Values already read from the record, so scans can add to them. */
  recordExtraction?: Extraction | null;
  /** Reports already scanned onto the patient's record: read again from their stored text, no re-scan. */
  recordReports?: RecordReport[];
  onCancel: () => void;
  onAnalyse: (extraction: Extraction, documents: ScanResult['documents']) => void;
}

const STATUS_LABEL: Record<ScannedFile['status'], string> = {
  queued: 'Waiting',
  reading: 'Reading',
  parsing: 'Parsing',
  done: 'Read',
  failed: 'Failed',
  waiting: WAITING_TEXT,
};

/** The assistant's route: its reports are offered back here, not in the clerking plan's results. */
export const ASSISTANT_PATH = '/clinician-assistant';

/** Report jobs for this patient that have been read and wait to be added. */
export function readyReportJobs(jobs: ScanJob[] | undefined, exclude: string[] = []): ScanJob[] {
  return (jobs ?? []).filter(j => j.status === 'ready' && !exclude.includes(j.id))
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}

export default function ScanReportsPanel({ patient, patientId, returnPath, recordExtraction, recordReports = [], onCancel, onAnalyse }: Props) {
  const user = useOptionalAuth()?.user ?? null;
  const reportJobs = useFormScanJobs('report_text', { patientId, path: ASSISTANT_PATH });
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  const [queue, setQueue] = useState<DraftFile[]>([]);
  const [progress, setProgress] = useState<ScannedFile[]>([]);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [combine, setCombine] = useState(true);
  const [ticked, setTicked] = useState<Set<string>>(new Set());

  // Pages not yet read survive a reload: kept on the device, and the address
  // marked so the assistant page reopens this panel for this patient.
  const draftKey = reportDraftKey(patientId);
  const [, setParams] = useSearchParams();
  const [restored, setRestored] = useState(0);
  const draftLoaded = useRef(false);
  const dataUrls = useRef(new Map<string, string>());
  // Saves run one after another, so an older save never lands after a newer one.
  const saveChain = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    draftLoaded.current = false;
    let live = true;
    void loadPageDraft(draftKey).then(({ pages, meta }) => {
      if (!live || !pages.length) return;
      for (const p of pages) dataUrls.current.set(p.id, p.dataUrl);
      const files = draftToFiles(pages, meta);
      setQueue(q => (q.length ? q : files));
      setRestored(files.length);
    }).finally(() => { if (live) draftLoaded.current = true; });
    return () => { live = false; };
  }, [draftKey]);
  useEffect(() => {
    if (!draftLoaded.current) return;
    const snapshot = queue;
    saveChain.current = saveChain.current.then(async () => {
      const pages: CapturedPhoto[] = [];
      const meta: PageDraftMeta = {};
      for (const q of snapshot) {
        let url = dataUrls.current.get(q.id);
        if (!url) {
          url = await readFileAsDataUrl(q.file).catch(() => '');
          if (url) dataUrls.current.set(q.id, url);
        }
        if (!url) continue;
        pages.push(toDraftPage(q.id, url, q.file.size));
        meta[nameKey(q.id)] = q.file.name;
      }
      await savePageDraft(draftKey, pages, meta);
    }).catch(() => { /* the draft is a convenience; the pages are still on screen */ });
    const want = snapshot.length ? patientId : null;
    setParams(prev => {
      if ((prev.get(SCAN_DRAFT_PARAM) ?? null) === want) return prev;
      const next = new URLSearchParams(prev);
      if (want) next.set(SCAN_DRAFT_PARAM, want); else next.delete(SCAN_DRAFT_PARAM);
      return next;
    }, { replace: true });
  }, [queue, draftKey, patientId, setParams]);

  /** Closing drops the pages not yet read: ask first (a slip of the thumb would lose them). */
  const close = () => {
    if (queue.length && !result
      && !window.confirm(`Discard the ${queue.length} page${queue.length === 1 ? '' : 's'} you added? They have not been read yet.`)) return;
    saveChain.current = saveChain.current.then(() => clearPageDraft(draftKey)).catch(() => {});
    setParams(prev => {
      if (!prev.has(SCAN_DRAFT_PARAM)) return prev;
      const next = new URLSearchParams(prev);
      next.delete(SCAN_DRAFT_PARAM);
      return next;
    }, { replace: true });
    onCancel();
  };

  const readFromRecord = () => {
    const chosen = recordReports.filter(r => ticked.has(r.id));
    if (!chosen.length) return;
    setQueue([]);
    setProgress([]);
    setResult(readRecordedReports(chosen, patient));
  };

  const addFiles = (list: FileList | null) => {
    if (!list?.length) return;
    // Copied now: the input is cleared straight after, which empties a live FileList
    // before a deferred state update would read it.
    const files = Array.from(list).map(file => ({ id: newPageId(), file }));
    setQueue(prev => [...prev, ...files]);
    setResult(null);
  };

  const run = async () => {
    if (!queue.length) return;
    setScanning(true);
    setProgress([]);
    try {
      const record = await resolveScanPatient(patientId);
      const ctx = user && record
        ? { patient: record, user, returnPath: returnPath ?? `${ASSISTANT_PATH}?patient=${encodeURIComponent(patientId)}` }
        : null;
      const r = await scanReports(queue.map(q => q.file), patient, setProgress, ctx);
      // Reports already read and waiting stay offered below; nothing is lost.
      setResult(r);
      setProgress([]);
      // Read, or saved to the scan queue to be read: the device draft is done with.
      setQueue([]);
      setRestored(0);
    } finally {
      setScanning(false);
    }
  };

  // Read later (through the queue), not yet in this analysis.
  const readyJobs = useMemo(() => readyReportJobs(reportJobs, result?.jobIds ?? []), [reportJobs, result]);
  const addJob = (job: ScanJob) => {
    setQueue([]);
    setProgress([]);
    setResult(prev => addQueuedReports(prev, [job], patient));
  };

  const warnings = identityWarnings(result, patient);

  const analyse = () => {
    if (!result) return;
    onAnalyse(merged(), result.documents);
    // The queued reports in this analysis are done with: they leave the tray.
    if (user) for (const id of result.jobIds) void markScanJobApplied(id, user).catch(() => { /* stays ready; harmless */ });
  };

  const merged = (): Extraction => {
    if (!result) return { analytes: [], observations: [], micro: [], ecg: [] };
    if (!combine || !recordExtraction) return result.extraction;
    // Scanned values are appended AFTER the record's, and ClinicalContext keeps
    // the last value for a given analyte — so a freshly scanned result
    // supersedes an older one already on file, which is the behaviour a
    // clinician expects from a report they have just taken off the printer.
    return {
      analytes: [...recordExtraction.analytes, ...result.extraction.analytes],
      observations: [...recordExtraction.observations, ...result.extraction.observations],
      micro: [...recordExtraction.micro, ...result.extraction.micro],
      ecg: [...recordExtraction.ecg, ...result.extraction.ecg],
    };
  };

  const totalValues = result
    ? result.extraction.analytes.length + result.extraction.micro.length + result.extraction.ecg.length
    : 0;

  return (
    <div className="space-y-4" data-testid="scan-reports-panel">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-gray-900">Scan diagnostic reports</h2>
          <p className="text-sm text-gray-600">
            Add every report for this episode — blood count, biochemistry, blood gas, culture,
            ECG. They are interpreted together, which is what makes the correlations possible.
          </p>
        </div>
        <button onClick={close} aria-label="Close the scan panel" className="p-1 text-gray-400 hover:text-gray-600"><X className="h-5 w-5" /></button>
      </div>

      <input ref={cameraRef} type="file" accept="image/*" capture="environment" multiple className="hidden"
        onChange={e => { addFiles(e.target.files); e.target.value = ''; }} />
      <input ref={galleryRef} type="file" accept="image/*,application/pdf" multiple className="hidden"
        onChange={e => { addFiles(e.target.files); e.target.value = ''; }} />

      {recordReports.length > 0 && !result && (
        <div className="bg-white border rounded-lg p-3">
          <p className="text-sm font-medium text-gray-900">Already scanned for this patient</p>
          <p className="text-xs text-gray-600 mb-2">
            Tick the reports to read again from their stored text: no need to photograph them a second time.
          </p>
          <ul className="text-xs text-gray-700 space-y-1 mb-2 max-h-40 overflow-y-auto">
            {recordReports.map(r => (
              <li key={r.id}>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={ticked.has(r.id)}
                    onChange={e => setTicked(prev => { const n = new Set(prev); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })} />
                  <span className="truncate">{r.title}</span>
                  <span className="text-gray-500 whitespace-nowrap">{r.kind} · {new Date(r.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                </label>
              </li>
            ))}
          </ul>
          <button onClick={readFromRecord} disabled={scanning || ticked.size === 0}
            className="px-3 py-1.5 rounded-md border border-primary-300 text-primary-700 text-sm font-medium disabled:opacity-50 inline-flex items-center gap-2">
            <FileText className="w-4 h-4" />Read {ticked.size || ''} report(s) from the record
          </button>
        </div>
      )}

      {readyJobs.length > 0 && (
        <div data-testid="queued-reports" className="bg-green-50 border border-green-300 rounded-lg p-3">
          <p className="text-sm font-medium text-green-900">
            {readyJobs.length} scanned report(s) read and ready
          </p>
          <p className="text-xs text-green-800 mb-2">
            Saved earlier and read by Claude since. Add them to this analysis; their values are shown for checking first.
          </p>
          <ul className="space-y-1">
            {readyJobs.map(j => (
              <li key={j.id} className="flex items-center justify-between gap-2 text-sm">
                <span className="truncate">{j.label}</span>
                <button onClick={() => addJob(j)} disabled={scanning}
                  className="px-2 py-1 rounded border border-green-400 text-green-800 text-xs font-medium inline-flex items-center gap-1 disabled:opacity-50">
                  <Plus className="w-3 h-3" />Add to the analysis
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <button
          onClick={() => cameraRef.current?.click()}
          disabled={scanning}
          className="py-5 border-2 border-dashed border-primary-300 rounded-xl text-primary-700 hover:bg-primary-50 flex flex-col items-center gap-1.5 disabled:opacity-60"
        >
          <Camera className="w-5 h-5" />
          <span className="text-sm font-medium">Photograph reports</span>
        </button>
        <button
          onClick={() => galleryRef.current?.click()}
          disabled={scanning}
          className="py-5 border-2 border-dashed border-primary-300 rounded-xl text-primary-700 hover:bg-primary-50 flex flex-col items-center gap-1.5 disabled:opacity-60"
        >
          <Upload className="w-5 h-5" />
          <span className="text-sm font-medium">Upload files or PDFs</span>
        </button>
      </div>

      {queue.length > 0 && !result && (
        <div className="bg-white border rounded-lg p-3">
          <p className="text-sm font-medium text-gray-900 mb-2">{queue.length} page(s) queued</p>
          {restored > 0 && (
            <p className="mb-2 rounded bg-emerald-50 px-2 py-1 text-xs text-emerald-800" data-testid="scan-draft-restored">
              {restored} page{restored === 1 ? '' : 's'} you added earlier {restored === 1 ? 'was' : 'were'} kept on this device. Add more, or read them.
            </p>
          )}
          <ul className="text-xs text-gray-600 space-y-1 mb-3">
            {queue.map((q, i) => (
              <li key={q.id} className="flex items-center justify-between gap-2">
                <span className="truncate">{q.file.name}</span>
                {!scanning && (
                  <button
                    onClick={() => setQueue(q => q.filter((_, j) => j !== i))}
                    className="text-red-600 hover:underline"
                  >remove</button>
                )}
              </li>
            ))}
          </ul>
          <button
            onClick={run}
            disabled={scanning}
            className="px-4 py-2 rounded-md bg-primary-600 text-white text-sm font-medium disabled:opacity-50 inline-flex items-center gap-2"
          >
            {scanning ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
            {scanning ? 'Reading…' : `Read ${queue.length} page(s)`}
          </button>
          {scanning && (
            <p className="text-xs text-gray-500 mt-2">
              Files are read one at a time. A PDF with a text layer is read on this device.
              Photographs and scanned pages are saved here first and read by Claude; with no
              network they wait, and are read when it returns.
            </p>
          )}
        </div>
      )}

      {progress.length > 0 && (
        <div className="bg-white border rounded-lg divide-y">
          {progress.map(f => (
            <div key={f.id} className="p-2.5 flex items-center justify-between gap-3 text-sm">
              <span className="truncate flex-1">{f.name}</span>
              <span className="text-xs text-gray-500 whitespace-nowrap">
                {f.kind ? `${f.kind} · ` : ''}{f.readMethod === 'text-layer' ? 'PDF text · ' : f.readMethod === 'mixed' ? 'PDF mixed · ' : ''}{f.confidence === null && f.status === 'done' ? 'Read by Claude — check against the original · ' : ''}{STATUS_LABEL[f.status]}
                {f.status === 'done' && ` · ${f.valueCount} value(s)`}
              </span>
              {f.status === 'done' && <CheckCircle2 className="w-4 h-4 text-green-600 flex-shrink-0" />}
              {f.status === 'failed' && <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0" />}
              {f.status === 'waiting' && <Clock className="w-4 h-4 text-amber-600 flex-shrink-0" />}
              {(f.status === 'reading' || f.status === 'parsing') && (
                <Loader2 className="w-4 h-4 animate-spin text-gray-400 flex-shrink-0" />
              )}
            </div>
          ))}
        </div>
      )}

      {result && (
        <>
          {warnings.map(w => (
            <div key={w} data-testid="identity-warning" className="bg-red-50 border border-red-300 rounded-lg p-3">
              <p className="text-sm text-red-900 flex gap-2">
                <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>{w}</span>
              </p>
            </div>
          ))}

          {result.files.length > 0 && (
            <div className="bg-white border rounded-lg divide-y">
              {result.files.map(f => (
                <div key={f.id} className="p-2.5 flex items-center justify-between gap-3 text-sm">
                  <span className="truncate flex-1">{f.name}</span>
                  <span className="text-xs text-gray-500 whitespace-nowrap">
                    {f.kind ? `${f.kind} · ` : ''}{f.readMethod === 'text-layer' ? 'PDF text · ' : f.readMethod === 'mixed' ? 'PDF mixed · ' : ''}{f.confidence === null && f.status === 'done' ? 'Read by Claude — check against the original · ' : ''}{STATUS_LABEL[f.status]}
                    {f.status === 'done' && ` · ${f.valueCount} value(s)`}
                  </span>
                  {f.status === 'done' && <CheckCircle2 className="w-4 h-4 text-green-600 flex-shrink-0" />}
                  {f.status === 'failed' && <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0" />}
                  {f.status === 'waiting' && <Clock className="w-4 h-4 text-amber-600 flex-shrink-0" />}
                </div>
              ))}
            </div>
          )}

          {result.files.some(f => f.status === 'waiting') && (
            <div className="bg-amber-50 border border-amber-300 rounded-lg p-3 text-sm text-amber-900">
              {result.files.filter(f => f.status === 'waiting').length} report(s) saved on this device and
              waiting for the network. No values are taken from them until they are read; then they are
              offered here and on the assistant page to add to the analysis.
            </div>
          )}

          {result.files.some(f => f.status === 'failed') && (
            <div className="bg-amber-50 border border-amber-300 rounded-lg p-3 text-sm text-amber-900">
              {result.files.filter(f => f.status === 'failed').length} page(s) could not be read and
              were skipped. Re-photograph them in better light, or enter those values by hand.
            </div>
          )}

          <div className="bg-white border rounded-lg p-3">
            <p className="text-sm font-medium text-gray-900 mb-2">
              {totalValues} value(s) read from {result.files.filter(f => f.status === 'done').length} page(s)
            </p>

            {result.extraction.analytes.length > 0 && (
              <div className="max-h-56 overflow-y-auto border rounded">
                <table className="w-full text-xs">
                  <thead className="bg-gray-50 sticky top-0">
                    <tr>
                      <th className="text-left p-1.5">Test</th>
                      <th className="text-left p-1.5">Value</th>
                      <th className="text-left p-1.5">Read as</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.extraction.analytes.map((a, i) => (
                      <tr key={i} className="border-t">
                        <td className="p-1.5">{a.label}</td>
                        <td className="p-1.5 font-mono">{a.value} {a.unit}</td>
                        <td className="p-1.5 text-gray-500">{a.rawText}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <p className="text-xs text-gray-500 mt-2">
              Check these against the printed reports before analysing. Recognition is not perfect,
              and a misread value produces a confident but wrong interpretation.
            </p>
          </div>

          {recordExtraction && recordExtraction.analytes.length > 0 && (
            <label className="flex items-start gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={combine} onChange={e => setCombine(e.target.checked)} className="mt-0.5" />
              <span>
                Combine with the {recordExtraction.analytes.length} value(s) already in this patient's
                record. Where both hold the same test, the scanned result is treated as the newer one.
              </span>
            </label>
          )}

          <div className="flex gap-2">
            <button
              onClick={analyse}
              disabled={totalValues === 0}
              className="px-4 py-2 rounded-md bg-primary-600 text-white text-sm font-medium disabled:opacity-50"
            >
              Analyse these results
            </button>
            <button onClick={() => { setResult(null); setQueue([]); setProgress([]); }} className="px-4 py-2 border rounded-md text-sm">
              Start again
            </button>
          </div>
        </>
      )}
    </div>
  );
}
