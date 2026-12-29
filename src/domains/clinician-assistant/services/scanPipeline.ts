/**
 * Scan several diagnostic reports and merge them into one analysable dataset.
 *
 * This is the path PocketClinician was built around: photograph or upload the
 * paper reports, read the values off them, and interpret everything together
 * rather than one report at a time. Cross-modality correlation is the point —
 * a raised white count means something different alongside a raised creatinine
 * than it does alone.
 *
 * PDFs WITH A TEXT LAYER ARE READ ON THIS DEVICE. An electronically issued
 * report carries a real text layer, and reading it is exact and needs no
 * network. Such a file is never sent anywhere.
 *
 * PHOTOGRAPHS, AND PDF PAGES WITH NO TEXT LAYER, GO THROUGH THE SCAN QUEUE
 * (src/domains/scan-queue): the pages become images, saved on the device first
 * with one 'report_text' job per file, then read as text by Claude now or when
 * the network allows. There is NO on-device OCR fallback: its misreads looked
 * like finished values. Each page's text-layer text travels in the job (null
 * for a page read from its image), so a mixed PDF is put back in page order.
 * A report read later is offered back on the scan panel and on the assistant
 * page; the identity check runs again on the text added that way.
 *
 * Only the PARSERS came across from PocketClinician, and they take text, so
 * they attach to whatever produced it.
 */

import { classifyReport } from './parse/classify';
import { parseLabValues, resolvePercentages, parseDemographics } from './parse/labParser';
import { parseMicrobiology } from './parse/microParser';
import { parseEcg } from './parse/ecgParser';
import { emptyExtraction, type Extraction } from './engine/context';
import type { PatientContext, ScannedDocument } from './engine/types';
import { enqueueScan, runScanJob, watchScanJob } from '../../scan-queue/queue';
import { captureDataUrl } from '../../scan-queue/capture';
import type { ScanJob } from '../../scan-queue/records';
import type { ReportPlan, ReportTextFields } from '../../scan-queue/readers';
import type { ScanPatient } from '../../scan-queue/textScan';
import type { User } from '../../../types';

export type ScanStatus = 'queued' | 'reading' | 'parsing' | 'done' | 'failed' | 'waiting';

/** The words for a report that is saved and waits to be read. */
export const WAITING_TEXT = 'Saved — waiting for the network';

export interface ScannedFile {
  id: string;
  name: string;
  status: ScanStatus;
  /** 0-1 while a file is being prepared. */
  progress: number;
  /** What the classifier decided this page is. */
  kind?: string;
  /** How many values were read off it. */
  valueCount: number;
  /** 1 for a PDF's own text layer; null when Claude read the image (it reports no confidence). */
  confidence: number | null;
  error?: string;
  text?: string;
  /** Pages in the source document; 1 for a photograph. */
  pageCount?: number;
  /**
   * How the text was obtained. 'text-layer' means it was read exactly from the
   * PDF and carries no recognition error — worth showing, because it changes
   * how much the values need checking. 'ocr' is read by Claude from the image.
   */
  readMethod?: 'ocr' | 'text-layer' | 'mixed';
  /** The scan job of a file read through the queue (waiting, or read). */
  jobId?: string;
}

export interface ScanResult {
  extraction: Extraction;
  documents: ScannedDocument[];
  files: ScannedFile[];
  /** Demographics read off the first report that carries them (kept for callers). */
  demographics: ReturnType<typeof parseDemographics> | null;
  /** Demographics of EVERY report, so each one is checked against the patient. */
  identities: Array<{ fileId: string; name: string; demographics: ReturnType<typeof parseDemographics> }>;
  /** Scan jobs whose text is in this result: marked applied when it is analysed. */
  jobIds: string[];
}

/** Where a photographed report is saved and who saved it (the queue needs both). */
export interface ReportQueueContext {
  patient: ScanPatient;
  user: User;
  /** Where the toast's Open goes back to. */
  returnPath: string;
}

/**
 * Claude reports no confidence for text it reads from an image, so none is
 * recorded (owner decision, 12 Dec 2026): no made-up percentage. Text-layer
 * text is 1.
 */
export const CLAUDE_READ_CONFIDENCE = null;

const newId = () => `scan-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export const emptyScanResult = (): ScanResult => ({ extraction: emptyExtraction(), documents: [], files: [], demographics: null, identities: [], jobIds: [] });

/** A file, prepared: all of its text now (text layer), or a plan plus the page images to queue. */
export interface PreparedReport {
  pageCount: number;
  /** Every page had a text layer: the text, read on this device. */
  text: string | null;
  /** Otherwise: each page's text-layer text (null = read from its image)... */
  plan: ReportPlan | null;
  /** ...and the images of the pages to read, in page order. */
  images: string[];
}

const isPdfFile = (file: File) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not open this file'));
    reader.readAsDataURL(file);
  });
}

/**
 * Decide how a file is read. A PDF's text layer is read here (pdf.js is loaded
 * only now, not with the app); its pages without one are rasterised. A
 * photograph is one image page.
 */
export async function prepareReport(file: File, onProgress?: (p: number) => void): Promise<PreparedReport> {
  if (isPdfFile(file)) {
    const { readPdf } = await import('./pdfReader');
    const { pages } = await readPdf(file, (done, total) => onProgress?.(total ? done / total : 0));
    if (pages.length && pages.every(p => !!p.text)) {
      return { pageCount: pages.length, text: pages.map(p => p.text).join('\n\n'), plan: null, images: [] };
    }
    const images: string[] = [];
    for (const p of pages) if (!p.text && p.canvas) images.push(p.canvas.toDataURL('image/jpeg', 0.92));
    return {
      pageCount: pages.length, text: null, images,
      plan: { fileName: file.name, pages: pages.map(p => ({ text: p.text ? p.text : null })) },
    };
  }
  return { pageCount: 1, text: null, plan: { fileName: file.name, pages: [{ text: null }] }, images: [await fileToDataUrl(file)] };
}

/** The text of a read report job ('' when none). */
export function reportTextOf(job: Pick<ScanJob, 'fields' | 'rawText'>): string {
  const f = job.fields as Partial<ReportTextFields> | null | undefined;
  return String((f && typeof f.text === 'string' ? f.text : job.rawText) ?? '').trim();
}

/** How a read report job's text was obtained. */
function methodOf(job: Pick<ScanJob, 'fields'>): ScannedFile['readMethod'] {
  const pages = (job.fields as Partial<ReportTextFields> | null)?.pages ?? [];
  return pages.some(p => p.source === 'text-layer') ? 'mixed' : 'ocr';
}

interface ReadOne { file: ScannedFile; extraction: Extraction; document: ScannedDocument | null }

/** Parse text that has been read (text layer or Claude) into an entry. */
function parsedEntry(entry: ScannedFile, text: string, patient: PatientContext, mime: string, name: string): ReadOne {
  const extraction = emptyExtraction();
  entry.text = text;
  if (!text.trim()) {
    return { file: { ...entry, status: 'failed', error: 'No text could be read from this page' }, extraction, document: null };
  }
  // With no reading confidence (a Claude read), values carry only the parser's own certainty.
  const classification = parseReportText(text, patient, entry.id, entry.confidence ?? 1, extraction);
  entry.kind = classification.primary;
  entry.valueCount = extraction.analytes.length + extraction.micro.length + extraction.ecg.length;
  entry.status = 'done';
  const document: ScannedDocument = {
    id: entry.id,
    fileName: name,
    mime,
    pageCount: entry.pageCount ?? 1,
    rawText: text,
    meanConfidence: entry.confidence,
    detectedModules: classification.modules,
    addedAt: new Date().toISOString(),
    status: 'done',
  };
  return { file: entry, extraction, document };
}

/**
 * Read one file and parse whatever modality it turns out to be.
 *
 * The classifier decides; the caller does not have to tell us what a page is.
 * A clinician handed a stack of reports should not have to sort them first.
 */
async function readOne(
  file: File,
  patient: PatientContext,
  queue: ReportQueueContext | null,
  onProgress: (p: number) => void,
): Promise<ReadOne> {
  const entry: ScannedFile = { id: newId(), name: file.name, status: 'reading', progress: 0, valueCount: 0, confidence: 0 };
  try {
    const prepared = await prepareReport(file, onProgress);
    entry.pageCount = prepared.pageCount;
    if (prepared.text !== null) {
      // Every page had a text layer: exact, on this device, never queued.
      entry.readMethod = 'text-layer';
      entry.confidence = 1;
      entry.status = 'parsing';
      return parsedEntry(entry, prepared.text, patient, file.type || 'application/pdf', file.name);
    }
    if (!queue) {
      return { file: { ...entry, status: 'failed', error: 'Photographs and scanned pages are read with assistance. Sign in, then try again.' }, extraction: emptyExtraction(), document: null };
    }
    if (!prepared.images.length) {
      return { file: { ...entry, status: 'failed', error: 'No page of this file could be turned into an image' }, extraction: emptyExtraction(), document: null };
    }
    // Saved on the device first (one job per file), then read now if possible.
    const pages = [];
    for (const img of prepared.images) pages.push(await captureDataUrl(img));
    const job = await enqueueScan({
      target: 'report_text', label: `Report: ${file.name}`, documentType: 'lab_report',
      patient: queue.patient, returnPath: queue.returnPath, pages, user: queue.user,
      photoKind: 'document', caption: `Report for analysis: ${file.name}`, fields: prepared.plan,
    });
    entry.jobId = job.id;
    const unwatch = watchScanJob(job.id); // the panel is open and waiting: no toast
    let after: ScanJob | undefined;
    try { after = await runScanJob(job.id); } finally { unwatch(); }
    if (after?.status !== 'ready') {
      // Nothing is invented while it waits: no text, no values.
      return {
        file: { ...entry, status: after?.status === 'failed' ? 'failed' : 'waiting', error: after?.lastError ?? undefined },
        extraction: emptyExtraction(), document: null,
      };
    }
    entry.readMethod = methodOf(after);
    entry.confidence = CLAUDE_READ_CONFIDENCE;
    entry.status = 'parsing';
    return parsedEntry(entry, reportTextOf(after), patient, file.type || 'image/*', file.name);
  } catch (err: any) {
    return { file: { ...entry, status: 'failed', error: err?.message || 'Could not read this page' }, extraction: emptyExtraction(), document: null };
  }
}

/**
 * Parse report text (PDF text layer, Claude's reading, or a report already on
 * the record) into `extraction`, and say what kind of report it is.
 */
function parseReportText(text: string, patient: PatientContext, id: string, confidence: number, extraction: Extraction) {
  const classification = classifyReport(text);

  // Laboratory values. Percentages are held back and converted once the white
  // cell count is known — the engine's own routine does that, including
  // correcting a decimal point lost in recognition.
  const lab = parseLabValues(text, patient, id, confidence);
  extraction.analytes.push(...lab.analytes);
  extraction.observations.push(...lab.observations);
  const derived = resolvePercentages(lab, patient, id, confidence);
  extraction.analytes.push(...derived);

  // Microbiology and ECG report text are separate structures, not analytes.
  const micro = parseMicrobiology(text);
  if (micro) extraction.micro.push(micro);

  const ecg = parseEcg(text);
  if (ecg) extraction.ecg.push(ecg);
  return classification;
}

function mergeInto(target: Extraction, add: Extraction) {
  target.analytes.push(...add.analytes);
  target.observations.push(...add.observations);
  target.micro.push(...add.micro);
  target.ecg.push(...add.ecg);
}

function noteIdentity(result: ScanResult, file: ScannedFile) {
  if (!file.text) return;
  const d = parseDemographics(file.text);
  if (!d || !(d.name || d.hospitalNumber)) return;
  result.identities.push({ fileId: file.id, name: file.name, demographics: d });
  // Demographics from the first page that carries them, kept as before.
  result.demographics ??= d;
}

/**
 * Reports already scanned onto the patient's record, read again from their
 * stored text: the same parsers as a fresh scan, with no camera and no OCR.
 * The stored text was checked when it was scanned, so it is read at full
 * confidence; the values are still shown for checking before analysis.
 */
export function readRecordedReports(
  reports: Array<{ id: string; title: string; text: string }>,
  patient: PatientContext,
): ScanResult {
  const merged = emptyExtraction();
  const files: ScannedFile[] = [];
  const documents: ScannedDocument[] = [];
  for (const r of reports) {
    const extraction = emptyExtraction();
    const entry: ScannedFile = { id: `record-${r.id}`, name: r.title, status: 'parsing', progress: 1, valueCount: 0, confidence: 1, text: r.text, pageCount: 1, readMethod: 'text-layer' };
    if (!r.text.trim()) {
      files.push({ ...entry, status: 'failed', error: 'No stored text for this report' });
      continue;
    }
    const classification = parseReportText(r.text, patient, entry.id, 1, extraction);
    entry.kind = classification.primary;
    entry.valueCount = extraction.analytes.length + extraction.micro.length + extraction.ecg.length;
    entry.status = 'done';
    files.push(entry);
    mergeInto(merged, extraction);
    documents.push({
      id: entry.id, fileName: r.title, mime: 'text/plain', pageCount: 1, rawText: r.text, meanConfidence: 1,
      detectedModules: classification.modules, addedAt: new Date().toISOString(), status: 'done',
    });
  }
  return { extraction: merged, documents, files, demographics: null, identities: [], jobIds: [] };
}

/**
 * Read a batch of reports and merge them.
 *
 * Sequential, not parallel: on a ward tablet several PDFs rasterised at once
 * make every one of them slower while the interface stops responding.
 *
 * A page that fails is reported and skipped — one unreadable photograph must
 * not discard the four that read cleanly. A photograph that cannot be read
 * now is saved and waits (status 'waiting'); it is offered back once read.
 */
export async function scanReports(
  files: File[],
  patient: PatientContext,
  onUpdate?: (files: ScannedFile[]) => void,
  queue: ReportQueueContext | null = null,
): Promise<ScanResult> {
  const result = emptyScanResult();
  const entries: ScannedFile[] = files.map(f => ({
    id: newId(),
    name: f.name,
    status: 'queued' as ScanStatus,
    progress: 0,
    valueCount: 0,
    confidence: 0,
  }));
  onUpdate?.([...entries]);

  for (let i = 0; i < files.length; i++) {
    const { file, extraction, document } = await readOne(files[i], patient, queue, () => {
      entries[i] = { ...entries[i], status: 'reading' };
      onUpdate?.([...entries]);
    });

    entries[i] = file;
    onUpdate?.([...entries]);

    mergeInto(result.extraction, extraction);
    if (document) result.documents.push(document);
    if (file.jobId && file.status === 'done') result.jobIds.push(file.jobId);
    // Check every report against the selected patient — a report belonging to
    // someone else is the failure that matters most here.
    noteIdentity(result, file);
  }
  result.files = entries;
  return result;
}

/**
 * Reports read later (through the queue) added to the analysis: parsed like
 * a fresh scan, and the identity check runs on their text too. A job already
 * in the result is not added twice. Returns a new result.
 */
export function addQueuedReports(base: ScanResult | null, jobs: ScanJob[], patient: PatientContext): ScanResult {
  const prev = base ?? emptyScanResult();
  const out: ScanResult = {
    extraction: { analytes: [...prev.extraction.analytes], observations: [...prev.extraction.observations], micro: [...prev.extraction.micro], ecg: [...prev.extraction.ecg] },
    documents: [...prev.documents], files: [...prev.files], demographics: prev.demographics,
    identities: [...prev.identities], jobIds: [...prev.jobIds],
  };
  for (const job of jobs) {
    if (job.status !== 'ready' || out.jobIds.includes(job.id)) continue;
    const name = (job.fields as Partial<ReportTextFields> | null)?.fileName || job.label;
    const pageCount = ((job.fields as Partial<ReportTextFields> | null)?.pages ?? []).length || job.pageRefs.length || 1;
    const entry: ScannedFile = {
      id: `job-${job.id}`, name, status: 'parsing', progress: 1, valueCount: 0,
      confidence: CLAUDE_READ_CONFIDENCE, pageCount, readMethod: methodOf(job), jobId: job.id,
    };
    const { file, extraction, document } = parsedEntry(entry, reportTextOf(job), patient, 'image/jpeg', name);
    // Replace a waiting row for the same job (this session's), else add it.
    const at = out.files.findIndex(f => f.jobId === job.id);
    if (at >= 0) out.files[at] = file; else out.files.push(file);
    mergeInto(out.extraction, extraction);
    if (document) out.documents.push(document);
    out.jobIds.push(job.id);
    noteIdentity(out, file);
  }
  return out;
}

/**
 * Does the scanned paperwork appear to belong to the selected patient?
 *
 * Returns null when there is nothing to compare. A mismatch is surfaced, never
 * acted on automatically: names are transcribed inconsistently and OCR misreads,
 * so this prompts a human check rather than blocking the analysis.
 */
export function identityWarning(
  scanned: ScanResult['demographics'],
  patient: PatientContext
): string | null {
  if (!scanned) return null;

  const norm = (s: unknown) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

  const scannedNo = norm(scanned.hospitalNumber);
  const patientNo = norm(patient.hospitalNumber);
  if (scannedNo && patientNo && scannedNo !== patientNo) {
    return `The report carries hospital number "${scanned.hospitalNumber}" but the selected patient is "${patient.hospitalNumber}". Confirm these are the same person before using this analysis.`;
  }

  const scannedName = norm(scanned.name);
  const patientName = norm(patient.name);
  if (scannedName && patientName) {
    // Surnames survive transcription better than full names, so compare tokens
    // rather than the whole string.
    const tokens = String(scanned.name || '').toLowerCase().split(/\s+/).filter(t => t.length > 2);
    const anyMatch = tokens.some(t => patientName.includes(t.replace(/[^a-z0-9]/g, '')));
    if (!anyMatch) {
      return `The report is in the name "${scanned.name}" but the selected patient is "${patient.name}". Confirm these are the same person.`;
    }
  }

  return null;
}

/** The identity check on every report in the result (fresh, recorded or added later), once each. */
export function identityWarnings(result: Pick<ScanResult, 'identities' | 'demographics'> | null, patient: PatientContext): string[] {
  if (!result) return [];
  const list = result.identities?.length ? result.identities.map(i => i.demographics) : [result.demographics];
  const out: string[] = [];
  for (const d of list) {
    const w = identityWarning(d, patient);
    if (w && !out.includes(w)) out.push(w);
  }
  return out;
}
