/**
 * Bridge between AstroHEALTH's patient record and the diagnostic engine.
 *
 * The engine was written for a standalone tool that read everything off a
 * scanned page. Here the same values already exist locally — lab results, vital
 * signs, demographics — so the scan becomes optional and the record becomes the
 * primary source.
 *
 * ADAPTED FOR ASTROHEALTH: the original read Postgres through a REST client.
 * This reads IndexedDB (Dexie) directly, which means it works on a ward with no
 * network — the same property the engine itself has, and the reason the
 * interpretation is client-side in the first place.
 *
 * MAPPING IS NOT INVENTED. Test names coming off lab requests are matched to
 * canonical analyte keys using the engine's OWN synonym dictionary
 * (ANALYTES[].synonyms) and its own unit normaliser (toCanonical). Writing a
 * second mapping table here would be a duplicate that silently drifts from the
 * one the parsers use, so anything the engine cannot recognise is reported as
 * unmapped rather than guessed at.
 */

import { db } from '../../../database';
import type { UnmappedResult } from './analyteMapping';
import type { Extraction } from './engine/context';
import { emptyPatient, type PatientContext, type Sex } from './engine/types';
import { extractionFromRecords, vitalsToObservations } from './recordExtraction';
import { buildRecordContext, type RecordContext } from '../../patient-record/recordContext';

export { vitalsToObservations };

export type { UnmappedResult };

/** A report already scanned onto the patient's record, whose text can be parsed again instead of re-scanning the paper. */
export interface RecordReport {
  id: string;
  title: string;
  kind: string;
  /** ISO. */
  at: string;
  /** OCR text and extracted fields, as stored. Read on this device only. */
  text: string;
}

/** Scanned document types that carry results the engine's parsers read. */
const REPORT_TYPES = new Set(['lab_result', 'radiology_report', 'ecg']);
const REPORT_KIND: Record<string, string> = { lab_result: 'Lab report', radiology_report: 'Radiology report', ecg: 'ECG' };
const isoOrEmpty = (v: unknown): string => { const t = new Date(v as string).getTime(); return Number.isFinite(t) ? new Date(t).toISOString() : ''; };

export interface BridgeResult {
  patient: PatientContext;
  extraction: Extraction;
  /** Results the engine could not recognise — shown to the clinician, never dropped silently. */
  unmapped: UnmappedResult[];
  sources: { investigations: number; vitals: number };
  /**
   * The shared patient-record context (patient-record/recordContext.ts):
   * allergies, problems, current medicines, risks, wounds and documents.
   * Null when it could not be read.
   */
  record: RecordContext | null;
  /** Reports already scanned for this patient, newest first. */
  reports: RecordReport[];
}

const sexFrom = (gender: unknown): Sex => {
  const g = String(gender || '').toLowerCase();
  if (g.startsWith('m')) return 'male';
  if (g.startsWith('f')) return 'female';
  return 'unspecified';
};

function ageFrom(dateOfBirth: unknown): number | null {
  if (!dateOfBirth) return null;
  const dob = new Date(String(dateOfBirth));
  if (Number.isNaN(dob.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - dob.getFullYear();
  const m = now.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) age--;
  return age >= 0 && age < 130 ? age : null;
}

const time = (v: unknown): number => {
  if (!v) return 0;
  const t = new Date(v as string).getTime();
  return Number.isFinite(t) ? t : 0;
};

/**
 * Assemble everything the engine needs for one patient, straight from the local
 * mirror. Each read degrades independently: a patient with no recorded lab
 * results still yields a valid context, and the UI reports what was found
 * rather than failing the whole analysis.
 */
export async function buildFromPatientRecord(patientId: string | number): Promise<BridgeResult> {
  const pid = String(patientId);

  const [patientRow, labRows, investigationRows, vitalRows, recordSources] = await Promise.all([
    db.patients.get(pid).catch(() => undefined),
    db.labRequests.where('patientId').equals(pid).toArray().catch(() => []),
    // Results entered on the Results / lab pages live on investigations, not
    // lab requests: read both (recordExtraction.ts).
    db.investigations.where('patientId').equals(pid).toArray().catch(() => []),
    db.vitalSigns.where('patientId').equals(pid).toArray().catch(() => []),
    // Medicines, allergies, problems, risks, wounds and scanned documents.
    import('../../patient-record/recordContextService').then(m => m.loadRecordContextSources(pid)).catch(() => null),
  ]);

  const p = (patientRow || {}) as Record<string, unknown>;
  const patient: PatientContext = {
    ...emptyPatient(),
    name: [p.firstName, p.lastName].filter(Boolean).join(' ').trim(),
    hospitalNumber: (p.hospitalNumber as string) || '',
    age: ageFrom(p.dateOfBirth),
    sex: sexFrom(p.gender),
    weightKg: Number.isFinite(Number(p.weight)) ? Number(p.weight) : null,
    heightCm: Number.isFinite(Number(p.height)) ? Number(p.height) : null,
    ward: (p.ward as string) || '',
    diagnosis: (p.primaryDiagnosis as string) || '',
    collectedAt: new Date().toISOString(),
  };

  // ── Lab results: lab requests AND investigations, latest value per analyte ──
  // Mapped with the engine's own dictionary; differential percentages are
  // converted to absolute counts by the engine's resolvePercentages.
  const mapped = extractionFromRecords(patient, labRows, investigationRows);
  const extraction: Extraction = mapped.extraction;
  const unmapped: UnmappedResult[] = mapped.unmapped;
  const investigationCount = mapped.analyteCount;

  // ── Vital signs: most recent set only ──
  const latestVitals = [...vitalRows].sort(
    (a, b) => time(b.recordedAt) - time(a.recordedAt),
  )[0] as unknown as Record<string, unknown> | undefined;

  if (latestVitals) {
    extraction.observations.push(...vitalsToObservations(latestVitals));
    // Temperature drives infective correlation rules in the engine.
    const temp = Number(latestVitals.temperature);
    if (Number.isFinite(temp) && temp >= 38) patient.fever = true;
    const wt = Number(latestVitals.weight);
    if (!patient.weightKg && Number.isFinite(wt) && wt > 0) patient.weightKg = wt;
    const ht = Number(latestVitals.height);
    if (!patient.heightCm && Number.isFinite(ht) && ht > 0) patient.heightCm = ht;
  }

  // ── The rest of the record: allergies, medicines, known conditions ──
  // Only switches facts ON that the record states; nothing is inferred.
  const record = recordSources ? buildRecordContext(recordSources) : null;
  if (record) {
    if (!patient.allergies.length) patient.allergies = [...record.allergies];
    if (record.flags.onAnticoagulant) { patient.onAnticoagulant = true; patient.anticoagulantName = record.flags.anticoagulantName; }
    if (record.flags.knownCKD) patient.knownCKD = true;
    if (record.flags.pregnant) patient.pregnant = true;
    if (!patient.clinicalDetails && record.conditions.length) patient.clinicalDetails = record.conditions.map(c => c.text).join('; ');
  }
  const facts = recordSources?.facts;
  if (!patient.weightKg && facts?.weightKg) patient.weightKg = facts.weightKg.value;
  if (!patient.heightCm && facts?.heightCm) patient.heightCm = facts.heightCm.value;

  const reports: RecordReport[] = (recordSources?.documents ?? [])
    .filter(d => REPORT_TYPES.has(d.documentType))
    .map(d => ({
      id: d.id, title: d.title || REPORT_KIND[d.documentType], kind: REPORT_KIND[d.documentType],
      at: isoOrEmpty(d.createdAt),
      text: [d.fullText, ...(d.extractedFields ?? []).map(f => `${f.label} ${f.value}`)].filter(Boolean).join('\n'),
    }))
    .filter(r => r.text.trim() && r.at)
    .sort((a, b) => b.at.localeCompare(a.at));

  return {
    patient,
    extraction,
    unmapped,
    sources: { investigations: investigationCount, vitals: latestVitals ? 1 : 0 },
    record,
    reports,
  };
}
