/**
 * The cloud readers behind each scanner (Claude vision through the server
 * proxy), wrapped for the scan queue: pages in, fields + raw text out.
 *
 * A transient failure (offline, timeout, 5xx, 408, 429) is thrown as is, so
 * the queue waits for the network. There is NO fallback to on-device OCR for
 * these scanners: its output is poor and the scan would look finished.
 */
import { aiFailureReason, proxyVision, proxyVisionJsonText } from '../../services/aiProxy';
import { scanLabSlip } from '../results/resultsService';
import type { PageRead } from '../results/multiSlip';
import { scanMdtNote } from '../mdt/service';
import type { MdtScanResult } from '../mdt/scan';
import {
  TRANSFUSION_SCAN_SYSTEM_PROMPT, TRANSFUSION_SCAN_USER_TEXT, normaliseTransfusionScan, transfusionScanText,
  type TransfusionChartScan,
} from '../clinical/transfusionChartScan';
import { classifyDocument, extractFields } from '../document-scanner/utils/documentClassifier';
import type { ScannedDocumentField, ScannedDocumentType } from '../../types';
import { readWoundPhoto } from '../wounds/services/aiWoundVision';
import type { AiWoundAssessment } from '../wounds/services/aiWoundMeasurement';
import { normaliseWoundReading, parseWoundScanPath, woundReadingText } from '../wounds/services/woundPhotoScan';
import { confidenceOrNull, isTextTarget, isTransientError, type BaseScanTarget, type ScanJob, type ScanTarget } from './records';

export interface ReaderPage { id: string; dataUrl: string }
export interface ReadResult { fields: unknown; rawText: string; confidence: number | null }
/** What a reader may know about the job besides its pages (the context in its return path). */
export type ReaderJob = Pick<ScanJob, 'id' | 'returnPath'> & Partial<Pick<ScanJob, 'fields'>>;
export type ScanReader = (pages: ReaderPage[], signal: AbortSignal, job?: ReaderJob) => Promise<ReadResult>;

/** Lab slip: every page read on its own (as the sheet always did); fields = { reads }. */
export interface LabSlipFields { reads: PageRead[] }
/** MDT note: the pages read together; fields = the normalised scan. */
export type MdtNoteFields = MdtScanResult;
/** Scan to text: the text of every page, joined. */
export interface ScanTextFields { text: string }
/** Transfusion chart: the chart's fields and its series of readings (see transfusionChartScan.ts). */
export type TransfusionChartFields = TransfusionChartScan;
/**
 * Document scanner: the text of each page, in page order (a page Claude could
 * not read keeps its place with the reason), the joined text, and the type and
 * fields the app's own classifier finds in that text.
 */
export interface DocumentFields {
  pages: Array<{ id: string; text: string; error?: string }>;
  text: string;
  documentType: ScannedDocumentType;
  extractedFields: ScannedDocumentField[];
}

const readLabSlip: ScanReader = async (pages, signal) => {
  const reads: PageRead[] = [];
  let firstHard: unknown;
  for (let i = 0; i < pages.length; i++) {
    try {
      reads.push({ page: i + 1, slipId: pages[i].id, scan: await scanLabSlip(pages[i].dataUrl, signal) });
    } catch (e) {
      if (isTransientError(e)) throw e; // wait for the network, read every page again
      firstHard ??= e;
      reads.push({ page: i + 1, slipId: pages[i].id, error: aiFailureReason(e) });
    }
  }
  if (firstHard !== undefined && reads.every(r => r.error)) throw firstHard;
  const rawText = reads.map(r => r.error
    ? `Page ${r.page}: ${r.error}`
    : `Page ${r.page}${r.scan?.testName ? ` (${r.scan.testName})` : ''}:\n${(r.scan?.rows ?? []).map(x => `${x.name}: ${x.value}${x.unit ? ` ${x.unit}` : ''}${x.referenceRange ? ` [${x.referenceRange}]` : ''}`).join('\n')}`,
  ).join('\n\n');
  const fields: LabSlipFields = { reads };
  return { fields, rawText, confidence: null };
};

const readMdtNote: ScanReader = async (pages, signal) => {
  const s = await scanMdtNote(pages.map(p => p.dataUrl), signal);
  const lines = [
    s.specialty && `Specialty: ${s.specialty}`,
    s.mdtDoctorName && `Doctor: ${s.mdtDoctorName}${s.mdtDoctorDesignation ? `, ${s.mdtDoctorDesignation}` : ''}`,
    s.reason && `Reason: ${s.reason}`,
    s.findings && `Findings: ${s.findings}`,
    s.impression && `Impression: ${s.impression}`,
    s.diagnoses.length && `Diagnoses: ${s.diagnoses.join('; ')}`,
    s.recommendations.length && `Recommendations: ${s.recommendations.map(a => a.text).join('; ')}`,
    s.investigations.length && `Investigations: ${s.investigations.map(a => a.text).join('; ')}`,
    s.prescriptions.length && `Prescription: ${s.prescriptions.map(p => [p.action, p.drug, p.dose, p.route, p.frequency, p.duration].filter(Boolean).join(' ')).join('; ')}`,
    s.followUp && `Follow-up: ${s.followUp}`,
  ].filter(Boolean);
  return { fields: s, rawText: lines.join('\n'), confidence: null };
};

const readText: ScanReader = async (pages, signal) => {
  const parts: string[] = [];
  for (const p of pages) parts.push(await proxyVision(p.dataUrl, true, signal));
  const text = parts.map(t => t.trim()).filter(Boolean).join('\n\n');
  const fields: ScanTextFields = { text };
  return { fields, rawText: text, confidence: null };
};

/** The chart's pages read together (up to the proxy's image limit, as the MDT note). */
const readTransfusionChart: ScanReader = async (pages, signal) => {
  const raw = await proxyVisionJsonText(pages.map(p => p.dataUrl), TRANSFUSION_SCAN_SYSTEM_PROMPT, TRANSFUSION_SCAN_USER_TEXT, 4000, signal);
  const scan = normaliseTransfusionScan(raw);
  return { fields: scan, rawText: transfusionScanText(scan), confidence: null };
};

/** Every page read on its own, kept in page order (multi-page documents). */
const readDocument: ScanReader = async (pages, signal) => {
  const out: DocumentFields['pages'] = [];
  let firstHard: unknown;
  for (const p of pages) {
    try {
      out.push({ id: p.id, text: (await proxyVision(p.dataUrl, true, signal)).trim() });
    } catch (e) {
      if (isTransientError(e)) throw e; // wait for the network, read every page again
      firstHard ??= e;
      out.push({ id: p.id, text: '', error: aiFailureReason(e) });
    }
  }
  if (firstHard !== undefined && out.every(x => x.error)) throw firstHard;
  const text = out.map(x => x.text).filter(Boolean).join('\n\n');
  const fields: DocumentFields = { pages: out, text, documentType: classifyDocument(text), extractedFields: extractFields(text) };
  return { fields, rawText: text, confidence: null };
};

/**
 * Report for the clinician assistant: one file, saved with its plan (each
 * page's text-layer text, null for a page read from its image). Only the image
 * pages are queued, in page order.
 */
export interface ReportPlan { fileName: string; pages: Array<{ text: string | null }> }
/** A read report: every page in its place, and the joined text the parsers take. */
export interface ReportTextFields {
  fileName: string;
  pages: Array<{ source: 'text-layer' | 'image'; text: string; error?: string }>;
  text: string;
}

/**
 * Put a report back together in page order: text-layer pages from the plan,
 * image pages from what Claude read, taken in turn. Pure (tests). With no
 * usable plan every read is an image page.
 */
export function orderReportPages(plan: ReportPlan | null | undefined, imageReads: Array<{ text: string; error?: string }>): ReportTextFields {
  const reads = [...imageReads];
  const planPages = Array.isArray(plan?.pages) ? plan!.pages : null;
  const pages: ReportTextFields['pages'] = [];
  if (planPages) {
    for (const p of planPages) {
      if (typeof p?.text === 'string' && p.text) pages.push({ source: 'text-layer', text: p.text });
      else {
        const r = reads.shift();
        pages.push(r ? { source: 'image', text: r.text, ...(r.error ? { error: r.error } : {}) } : { source: 'image', text: '', error: 'This page was not read' });
      }
    }
  }
  // Reads beyond the plan (no plan, or a plan that miscounted) are kept, after it.
  for (const r of reads) pages.push({ source: 'image', text: r.text, ...(r.error ? { error: r.error } : {}) });
  const text = pages.map(p => p.text.trim()).filter(Boolean).join('\n\n');
  return { fileName: String(plan?.fileName ?? ''), pages, text };
}

/** Each image page read as text on its own; the file put back in page order with its text-layer pages. */
const readReport: ScanReader = async (pages, signal, job) => {
  const reads: Array<{ text: string; error?: string }> = [];
  let firstHard: unknown;
  for (const p of pages) {
    try {
      reads.push({ text: (await proxyVision(p.dataUrl, true, signal)).trim() });
    } catch (e) {
      if (isTransientError(e)) throw e; // wait for the network, read every page again
      firstHard ??= e;
      reads.push({ text: '', error: aiFailureReason(e) });
    }
  }
  if (firstHard !== undefined && reads.every(r => r.error)) throw firstHard;
  const fields = orderReportPages(job?.fields as ReportPlan | null | undefined, reads);
  return { fields, rawText: fields.text, confidence: null };
};

/**
 * Wound monitor photo: Claude's qualitative wound assessment, with the
 * monitor's prompt unchanged (aiWoundVision). The calibration the on-device
 * measurement relied on travels in the job's return path and goes into the
 * prompt exactly as the live call always added it. Geometry stays with the
 * on-device measurement; this is the clinical layer only.
 */
const readWoundPhotoPage: ScanReader = async (pages, signal, job) => {
  const calibration = parseWoundScanPath(job?.returnPath).calibration;
  const raw = await readWoundPhoto(pages[0].dataUrl, {
    calibrationType: calibration ?? undefined,
    calibrationValue: calibration ? 'calibrated on-device' : undefined,
    signal,
  });
  const ai = normaliseWoundReading(raw);
  return { fields: ai, rawText: woundReadingText(ai), confidence: confidenceOrNull(ai.confidence) };
};
/** Wound photo: Claude's reply as the monitor has always parsed it. */
export type WoundPhotoFields = AiWoundAssessment;

export const SCAN_READERS: Record<BaseScanTarget, ScanReader> = {
  lab_slip: readLabSlip,
  mdt_note: readMdtNote,
  scan_to_text: readText,
  transfusion_chart: readTransfusionChart,
  document: readDocument,
  wound_photo: readWoundPhotoPage,
  report_text: readReport,
};

/** The reader of a target: a field's own target (`text:<form>:<field>`) is read as plain text. */
export function readerFor(target: ScanTarget | string): ScanReader {
  if (isTextTarget(target)) return readText;
  const r = SCAN_READERS[target as BaseScanTarget];
  if (!r) throw new Error(`No reader for scans of type "${target}"`);
  return r;
}
