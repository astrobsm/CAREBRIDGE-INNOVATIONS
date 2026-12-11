/**
 * The cloud readers behind each scanner (Claude vision through the server
 * proxy), wrapped for the scan queue: pages in, fields + raw text out.
 *
 * A transient failure (offline, timeout, 5xx, 408, 429) is thrown as is, so
 * the queue waits for the network. There is NO fallback to on-device OCR for
 * these scanners: its output is poor and the scan would look finished.
 */
import { aiFailureReason, proxyVision } from '../../services/aiProxy';
import { scanLabSlip } from '../results/resultsService';
import type { PageRead } from '../results/multiSlip';
import { scanMdtNote } from '../mdt/service';
import type { MdtScanResult } from '../mdt/scan';
import { isTransientError, type ScanTarget } from './records';

export interface ReaderPage { id: string; dataUrl: string }
export interface ReadResult { fields: unknown; rawText: string; confidence: number | null }
export type ScanReader = (pages: ReaderPage[], signal: AbortSignal) => Promise<ReadResult>;

/** Lab slip: every page read on its own (as the sheet always did); fields = { reads }. */
export interface LabSlipFields { reads: PageRead[] }
/** MDT note: the pages read together; fields = the normalised scan. */
export type MdtNoteFields = MdtScanResult;
/** Scan to text: the text of every page, joined. */
export interface ScanTextFields { text: string }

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

export const SCAN_READERS: Record<ScanTarget, ScanReader> = {
  lab_slip: readLabSlip,
  mdt_note: readMdtNote,
  scan_to_text: readText,
};
