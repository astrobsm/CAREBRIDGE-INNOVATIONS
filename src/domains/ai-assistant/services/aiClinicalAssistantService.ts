// ---------------------------------------------------------------------------
// AI Clinical Assistant service
// ---------------------------------------------------------------------------
// Online-only. Synthesises a patient's local clinical record into DRAFT
// clinician-facing content (summaries, problem lists, differentials, notes).
// All output is explicitly a draft requiring clinician review and is NOT
// written back into the clinical record automatically.
//
// Privacy: what is sent to Claude carries no name, hospital number, phone,
// email or address, and its dates are relative ("3 d ago"). The record is
// described by age and sex, every remaining identifier is scrubbed
// (deidentifyText, through patient-record scrubText), and the patient's name
// is put back into the reply on this device only.
//
// Context: the shared patient-record context (patient-record/recordContext.ts:
// allergies, problems, current medicines, vitals, latest results, risk
// assessments, wounds and scanned documents, de-identified and held to a
// size budget), plus this assistant's own encounters, admission and surgeries.
// ---------------------------------------------------------------------------

import { differenceInYears } from 'date-fns';
import { db } from '../../../database';
import { proxyChat } from '../../../services/aiProxy';
import { ago, recordAddresses, recordContextText, recordIdentifiers, scrubText, type RecordContext } from '../../patient-record/recordContext';
import type {
  Patient,
  VitalSigns,
  ClinicalEncounter,
  Prescription,
  Investigation,
  Surgery,
  Admission,
} from '../../../types';
import { patientFullName } from '../../../utils/patientName';

export type AIDraftMode =
  | 'summary'
  | 'problems'
  | 'differentials'
  | 'investigations'
  | 'treatment'
  | 'progress_note'
  | 'ward_round'
  | 'discharge_summary';

export interface AIDraftModeDef {
  value: AIDraftMode;
  label: string;
  instruction: string;
}

export const AI_DRAFT_MODES: AIDraftModeDef[] = [
  {
    value: 'summary',
    label: 'Clinical summary',
    instruction:
      'Write a concise clinical summary of this patient (presentation, course, current status).',
  },
  {
    value: 'problems',
    label: 'Active problems list',
    instruction:
      'Produce a prioritised active problems list. For each problem give a one-line status.',
  },
  {
    value: 'differentials',
    label: 'Differential diagnoses',
    instruction:
      'Provide a ranked differential diagnosis for the current presentation with brief reasoning for each.',
  },
  {
    value: 'investigations',
    label: 'Suggested investigations',
    instruction:
      'Suggest appropriate further investigations, grouped by urgency, with a short rationale for each.',
  },
  {
    value: 'treatment',
    label: 'Treatment options',
    instruction:
      'Outline evidence-based treatment options for the active problems, noting WHO/BNF-consistent choices suitable for a Nigerian setting. Flag anything requiring senior review.',
  },
  {
    value: 'progress_note',
    label: 'Daily progress note (SOAP)',
    instruction:
      'Draft a daily progress note in SOAP format (Subjective, Objective, Assessment, Plan).',
  },
  {
    value: 'ward_round',
    label: 'Ward round summary',
    instruction:
      'Draft a concise ward round entry: current status, overnight events, examination, plan for today.',
  },
  {
    value: 'discharge_summary',
    label: 'Discharge summary',
    instruction:
      'Draft a discharge summary: diagnosis, course in hospital, procedures, discharge medications, follow-up plan and safety-net advice.',
  },
];

export interface AIDraftResult {
  mode: AIDraftMode;
  label: string;
  content: string;
  generatedAt: Date;
  source: 'anthropic';
}

export interface PatientContext {
  patient: Patient;
  vitals: VitalSigns[];
  encounters: ClinicalEncounter[];
  prescriptions: Prescription[];
  investigations: Investigation[];
  surgeries: Surgery[];
  admissions: Admission[];
  /** The shared patient-record context (already de-identified). Absent: the older sections below are used. */
  record?: RecordContext;
}

/** Whether the assistant can run right now (online). Keys live on the server. */
export function getAIAvailability(): { available: boolean; reason?: string } {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { available: false, reason: 'You are offline. The AI assistant needs an internet connection.' };
  }
  return { available: true };
}

async function gatherContext(patientId: string): Promise<PatientContext | null> {
  const patient = await db.patients.get(patientId);
  if (!patient) return null;

  const [vitals, encounters, prescriptions, investigations, surgeries, admissions] =
    await Promise.all([
      db.vitalSigns.where('patientId').equals(patientId).toArray(),
      db.clinicalEncounters.where('patientId').equals(patientId).toArray(),
      db.prescriptions.where('patientId').equals(patientId).toArray(),
      db.investigations.where('patientId').equals(patientId).toArray(),
      db.surgeries.where('patientId').equals(patientId).toArray(),
      db.admissions.where('patientId').equals(patientId).toArray(),
    ]);

  const byDateDesc = (a: string | Date, b: string | Date) =>
    new Date(b).getTime() - new Date(a).getTime();

  vitals.sort((a, b) => byDateDesc(a.recordedAt, b.recordedAt));
  encounters.sort((a, b) => byDateDesc(a.createdAt, b.createdAt));
  prescriptions.sort((a, b) => byDateDesc(a.prescribedAt, b.prescribedAt));
  investigations.sort((a, b) => byDateDesc(a.createdAt, b.createdAt));

  // The record context never blocks a draft: without it the older sections are used.
  // Loaded on use: the record readers pull in the sync service.
  const record = await import('../../patient-record/recordContextService')
    .then(m => m.getRecordContext(patientId))
    .catch(() => undefined);

  return { patient, vitals, encounters, prescriptions, investigations, surgeries, admissions, record };
}

/**
 * Everything that could identify the patient in free text: their names,
 * hospital number, phone numbers and email, and the next of kin's name and
 * phone. Each name part is listed on its own as well, so "Ezinne" is caught
 * when only one name was written in a note.
 */
export function assistantIdentifiers(patient: Partial<Patient>): string[] {
  // The same fields as clerkingService.patientIdentifiers, plus the next of
  // kin: the one list the shared record context uses too (longest first).
  return recordIdentifiers(patient);
}

/** The prompt exactly as it leaves the device: de-identified. Pure. */
export function buildDeidentifiedPrompt(ctx: PatientContext, instruction: string, now: Date = new Date()): string {
  const text = `${instruction}\n\nUse this patient record:\n\n${buildContextText(ctx, now)}`;
  return scrubText(text, assistantIdentifiers(ctx.patient), recordAddresses(ctx.patient));
}

/** Put the patient's name and hospital number back into the reply, on this device. Pure. */
export function reidentifyDraft(content: string, patient: Partial<Patient>): string {
  const name = patientFullName(patient as Patient) || 'the patient';
  return content
    .replace(/\[PATIENT\]/g, name)
    .replace(/\[HOSPITAL-NO\]/g, patient.hospitalNumber || '[hospital no.]');
}

export function buildContextText(ctx: PatientContext, now: Date = new Date()): string {
  const { patient, vitals, encounters, prescriptions, investigations, surgeries, admissions, record } = ctx;
  const age = patient.dateOfBirth
    ? differenceInYears(now, new Date(patient.dateOfBirth))
    : 'Unknown';

  const lines: string[] = [];
  // Age and sex only: no name or hospital number leaves the device.
  lines.push(`PATIENT: ${age}y ${patient.gender ?? ''}`.trimEnd());

  const activeAdmission = admissions.find((a) => a.status === 'active');
  if (activeAdmission) {
    lines.push(
      `CURRENT ADMISSION: admitted ${ago(activeAdmission.admissionDate, now)}, ward ${activeAdmission.wardName ?? '—'}, bed ${activeAdmission.bedNumber ?? '—'}`
    );
  }

  if (record) {
    // The shared record context: allergies, problems, medicines, vitals,
    // results, risks, wounds and scanned documents, within its own budget.
    lines.push(recordContextText(record, { now }));
  } else {
    if (patient.allergies?.length) lines.push(`Allergies: ${patient.allergies.join(', ')}`);
    if (patient.chronicConditions?.length) lines.push(`Chronic conditions: ${patient.chronicConditions.join(', ')}`);
    if (patient.comorbidities?.length)
      lines.push(`Comorbidities: ${patient.comorbidities.map((c) => c.condition).join(', ')}`);
    const v = vitals[0];
    if (v) {
      lines.push(
        `LATEST VITALS (${ago(v.recordedAt, now)}): T ${v.temperature ?? '—'}°C, HR ${v.pulse ?? v.heartRate ?? '—'}, BP ${v.bloodPressureSystolic ?? '—'}/${v.bloodPressureDiastolic ?? '—'}, RR ${v.respiratoryRate ?? '—'}, SpO2 ${v.oxygenSaturation ?? '—'}%${v.painScore != null ? `, pain ${v.painScore}/10` : ''}`
      );
    }
  }

  if (encounters.length) {
    lines.push(`\nRECENT ENCOUNTERS (most recent ${Math.min(5, encounters.length)}):`);
    encounters.slice(0, 5).forEach((enc, i) => {
      const dx = enc.diagnosis?.map((d) => d.description || (d as { name?: string }).name).filter(Boolean).join(', ');
      lines.push(
        `${i + 1}. ${ago(enc.createdAt, now)} [${enc.type}] CC: ${(enc.chiefComplaint || '—').slice(0, 200)}; Dx: ${dx || '—'}; Plan: ${(enc.treatmentPlan || '—').slice(0, 200)}`
      );
    });
  }

  if (!record) {
    const activeMeds = prescriptions
      .filter((rx) => rx.status !== 'cancelled')
      .flatMap((rx) => rx.medications?.map((m) => `${m.name} ${m.dosage} ${m.frequency}`) ?? []);
    if (activeMeds.length) lines.push(`\nCURRENT MEDICATIONS: ${[...new Set(activeMeds)].join('; ')}`);

    if (investigations.length) {
      lines.push(`\nRECENT INVESTIGATIONS (most recent ${Math.min(8, investigations.length)}):`);
      investigations.slice(0, 8).forEach((inv) => {
        const name = (inv as { testName?: string; name?: string }).testName || (inv as { name?: string }).name || 'Investigation';
        const result = (inv as { result?: string; findings?: string }).result || (inv as { findings?: string }).findings || (inv as { status?: string }).status || '—';
        lines.push(`- ${name}: ${String(result).slice(0, 120)}`);
      });
    }
  }

  if (surgeries.length) {
    lines.push(`\nSURGERIES: ${surgeries.map((s) => `${s.procedureName ?? 'Procedure'} (${(s as { status?: string }).status ?? '—'})`).slice(0, 5).join('; ')}`);
  }

  return lines.join('\n');
}

const SYSTEM_PROMPT =
  'You are a clinical decision-support assistant for a surgical/reconstructive service in Nigeria. ' +
  'You produce concise, professional DRAFT documentation to support (never replace) clinician judgement. ' +
  'Use only the information provided; do not invent results. Where data is missing, say so. ' +
  'Prefer WHO-adapted and BNF-consistent guidance. Keep output clinically actionable and clearly structured. ' +
  'Do NOT include any preamble like "Here is"; output only the requested content. ' +
  'The record is de-identified: refer to the patient as [PATIENT] (or "the patient") and never guess a name.';

/** Generate a DRAFT for a patient in the requested mode. Online-only. */
export async function generateAIDraft(
  patientId: string,
  mode: AIDraftMode
): Promise<AIDraftResult> {
  const availability = getAIAvailability();
  if (!availability.available) throw new Error(availability.reason);

  const ctx = await gatherContext(patientId);
  if (!ctx) throw new Error('Patient not found.');

  const def = AI_DRAFT_MODES.find((m) => m.value === mode)!;
  const userPrompt = buildDeidentifiedPrompt(ctx, def.instruction);

  const reply = await proxyChat({ system: SYSTEM_PROMPT, prompt: userPrompt });

  if (!reply) throw new Error('The AI returned an empty response. Please try again.');

  const content = reidentifyDraft(reply, ctx.patient);
  return { mode, label: def.label, content, generatedAt: new Date(), source: 'anthropic' };
}
