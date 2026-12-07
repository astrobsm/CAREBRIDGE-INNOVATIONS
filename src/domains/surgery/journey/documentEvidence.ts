/**
 * A requested investigation whose result is on the patient's record as a
 * document (a lab report scanned on a ward round, a photographed lab slip, a
 * radiology report uploaded under the surgery) rather than as typed values.
 *
 * Readiness used to look only at documents stored under the surgery
 * (encounterId = surgery id), so a report scanned anywhere else left the
 * investigation "awaiting". Now the patient's documents are searched:
 *
 *   window   dated from READINESS_DOC_WINDOW_DAYS before the case was opened
 *            (the same window investigationsForSurgery uses), and not more than
 *            REPORT_GRACE_DAYS before the investigation was requested
 *   kind     an investigation report: lab report, radiology report, ECG, lab slip
 *   match    a lab slip photographed for that investigation (investigationId),
 *            or the report's title / OCR text names the test
 *   order    a document linked to the surgery first, then the newest
 *
 * Pure.
 */
import type { Investigation, Surgery } from '../../../types';
import { DOCUMENT_KIND_LABEL, INVESTIGATION_KINDS, type PatientDocument } from '../../patient-record/documents';

const DAY = 86_400_000;
/** Documents dated up to this many days before the case was opened count. Owner may change. */
export const READINESS_DOC_WINDOW_DAYS = 90;
/** A report dated up to this many days before the request still answers it. Owner may change. */
export const REPORT_GRACE_DAYS = 14;

const time = (d: unknown) => { const t = new Date(d as string).getTime(); return Number.isNaN(t) ? 0 : t; };

/** Words that name each test on a report (lower case). */
const ALIASES: Record<string, RegExp> = {
  full_blood_count: /\b(fbc|cbc|full blood count|complete blood count|haemogram|hemogram|haemoglobin|hemoglobin|pcv|packed cell volume)\b/,
  liver_function: /\b(lft|lfts|liver function)\b/,
  renal_function: /\b(e\/?u\/?cr|eucr|u\s?&\s?e|renal function|kidney function|urea|creatinine|electrolytes?)\b/,
  electrolytes: /\b(e\/?u\/?cr|eucr|u\s?&\s?e|electrolytes?|sodium|potassium)\b/,
  blood_glucose: /\b(fbs|rbs|fbg|rbg|blood (sugar|glucose)|glucose)\b/,
  hba1c: /\b(hba1c|glycated|glycosylated)\b/,
  lipid_profile: /\b(lipid|cholesterol)\b/,
  thyroid_function: /\b(tft|thyroid)\b/,
  cardiac_markers: /\b(troponin|ck-?mb|cardiac markers?)\b/,
  coagulation: /\b(inr|aptt|ptt|prothrombin|clotting|coagulation)\b/,
  urinalysis: /\b(urinalysis|urine analysis|urine dipstick)\b/,
  stool_analysis: /\b(stool)\b/,
  blood_culture: /\b(blood culture)\b/,
  urine_culture: /\b(urine (culture|m\/?c\/?s))\b/,
  xray: /\b(x-?ray|radiograph|cxr)\b/,
  ultrasound: /\b(ultrasound|ultrasonography|uss|sonograph\w*|doppler)\b/,
  ct_scan: /\b(ct|computed tomography)\b/,
  mri: /\b(mri|magnetic resonance)\b/,
  ecg: /\b(ecg|ekg|electrocardiogra\w*)\b/,
  echocardiogram: /\b(echo|echocardiogra\w*)\b/,
  biopsy: /\b(biopsy|histology|histopatholog\w*)\b/,
  cytology: /\b(cytology|fnac)\b/,
};

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The name the request was made under (a generic test leads its clinical details with it). */
export function requestedName(i: Pick<Investigation, 'typeName' | 'name' | 'type' | 'clinicalDetails'>): string {
  return (i.typeName || i.name || (i.clinicalDetails || '').split(' — ')[0] || String(i.type).replace(/_/g, ' ')).trim();
}

/** Does this document's text name the investigation? */
export function documentNamesTest(doc: Pick<PatientDocument, 'title' | 'text' | 'kind'>, inv: Pick<Investigation, 'typeName' | 'name' | 'type' | 'clinicalDetails'>): boolean {
  const hay = `${doc.title}\n${doc.text}`.toLowerCase();
  const alias = ALIASES[String(inv.type)];
  if (alias && alias.test(hay)) return true;
  if (String(inv.type) === 'ecg' && doc.kind === 'ecg') return true;
  const name = requestedName(inv).toLowerCase();
  return name.length >= 3 && new RegExp(`\\b${escape(name)}\\b`).test(hay);
}

/** The investigation reports that can count for this surgery, linked first then newest. */
export function reportDocumentsForSurgery(surgery: Pick<Surgery, 'createdAt'>, docs: PatientDocument[]): PatientDocument[] {
  const from = time(surgery.createdAt) - READINESS_DOC_WINDOW_DAYS * DAY;
  return docs
    .filter(d => INVESTIGATION_KINDS.includes(d.kind) && time(d.at) >= from)
    .sort((a, b) => Number(b.linkedToSurgery) - Number(a.linkedToSurgery) || b.at.localeCompare(a.at));
}

/** For each investigation without results, the document that holds its report (if any). */
export function reportsOnFile(
  surgery: Pick<Surgery, 'createdAt'>,
  pending: Investigation[],
  docs: PatientDocument[],
): Map<string, PatientDocument> {
  const reports = reportDocumentsForSurgery(surgery, docs);
  const out = new Map<string, PatientDocument>();
  for (const inv of pending) {
    const earliest = time(inv.requestedAt ?? inv.createdAt) - REPORT_GRACE_DAYS * DAY;
    const ok = reports.filter(d => time(d.at) >= earliest);
    const hit = ok.find(d => d.investigationId === inv.id) ?? ok.find(d => documentNamesTest(d, inv));
    if (hit) out.set(inv.id, hit);
  }
  return out;
}

/** "Lab report, Ward round, 3 Dec 2026 (with this operation)" — where a counted document came from. */
export function documentProvenance(d: Pick<PatientDocument, 'kind' | 'module' | 'at' | 'linkedToSurgery'>): string {
  const day = new Date(d.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  return `${DOCUMENT_KIND_LABEL[d.kind]}, ${d.module}, ${day}${d.linkedToSurgery ? ' (with this operation)' : ''}`;
}
