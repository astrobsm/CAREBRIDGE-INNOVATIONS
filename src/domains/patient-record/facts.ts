/**
 * The patient's standing facts, read from every place the app records them:
 * allergies (the one reader, mdt/currentMeds allergiesOf), comorbidities (the
 * registration fields plus the live problem list), blood group, the latest
 * weight / height / BMI and the latest set of vital signs.
 *
 * Pure: the service (service.ts) reads the tables and passes the rows in.
 * Every value says where it came from and, where the record has one, when.
 */
import type { AdverseEvent } from '../riskScores/records';
import type { ClinicalProblem } from '../clinical/clerking/records';
import type { ClinicalEncounter, Patient, VitalSigns } from '../../types';
import { allergiesOf } from '../mdt/currentMeds';

/** A value with where it came from and, when known, when it was recorded (ISO). */
export interface Sourced<T> {
  value: T;
  source: string;
  at?: string;
}

export interface ComorbidityFact {
  label: string;
  source: 'Registration' | 'Chronic conditions' | 'Problem list';
  at?: string;
}

export interface LatestVitals {
  at: string;
  temperature?: number;
  pulse?: number;
  respiratoryRate?: number;
  systolic?: number;
  diastolic?: number;
  spo2?: number;
  painScore?: number;
}

export interface PatientFacts {
  allergies: string[];
  comorbidities: ComorbidityFact[];
  bloodGroup: Sourced<string> | null;
  genotype: Sourced<string> | null;
  weightKg: Sourced<number> | null;
  heightCm: Sourced<number> | null;
  bmi: Sourced<number> | null;
  vitals: LatestVitals | null;
}

export interface FactsInput {
  patient?: Patient | null;
  admissions?: Array<{ allergies?: string[] }>;
  encounters?: ClinicalEncounter[];
  vitals?: VitalSigns[];
  problems?: Pick<ClinicalProblem, 'label' | 'status' | 'updatedAt' | 'createdAt'>[];
  adverseEvents?: Array<Pick<AdverseEvent, 'kind' | 'status' | 'drug' | 'addedToAllergies'>>;
}

/** Problem-list statuses that describe the patient now. */
export const LIVE_PROBLEM_STATUSES = new Set(['active', 'improving', 'worsening']);

const isoOf = (v: unknown): string | undefined => {
  if (v == null || v === '') return undefined;
  const t = new Date(v as string).getTime();
  return Number.isFinite(t) ? new Date(t).toISOString() : undefined;
};
const timeOf = (v: unknown) => { const t = new Date(v as string).getTime(); return Number.isFinite(t) ? t : -Infinity; };
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined);

const NONE = /^(nil|none|no|nkda|n\/a|na|-|not known|unknown)$/i;

/** Registration comorbidities, chronic conditions and live problems, one entry per condition (first source kept). */
export function comorbiditiesOf(patient: Pick<Patient, 'comorbidities' | 'chronicConditions'> | null | undefined, problems: FactsInput['problems'] = []): ComorbidityFact[] {
  const out = new Map<string, ComorbidityFact>();
  const add = (label: string | undefined, source: ComorbidityFact['source'], at?: string) => {
    const t = (label || '').trim();
    if (!t || NONE.test(t) || out.has(t.toLowerCase())) return;
    out.set(t.toLowerCase(), { label: t, source, ...(at ? { at } : {}) });
  };
  for (const c of patient?.comorbidities ?? []) add(c?.condition, 'Registration', isoOf(c?.diagnosedDate));
  for (const c of patient?.chronicConditions ?? []) add(String(c ?? ''), 'Chronic conditions');
  for (const p of problems ?? []) if (LIVE_PROBLEM_STATUSES.has(p.status)) add(p.label, 'Problem list', isoOf(p.updatedAt || p.createdAt));
  return [...out.values()];
}

/** The newest vital-signs row that has the field, with its time. */
function latestWith<K extends keyof VitalSigns>(vitals: VitalSigns[], key: K): { v: number; at?: string } | null {
  let best: VitalSigns | undefined;
  for (const r of vitals) if (num(r[key]) != null && (!best || timeOf(r.recordedAt) > timeOf(best.recordedAt))) best = r;
  return best ? { v: best[key] as number, at: isoOf(best.recordedAt) } : null;
}

export function buildPatientFacts(i: FactsInput): PatientFacts {
  const p = i.patient ?? null;
  const vitals = i.vitals ?? [];
  const w = latestWith(vitals, 'weight');
  const h = latestWith(vitals, 'height');
  const recordedBmi = latestWith(vitals, 'bmi');
  let bmi: Sourced<number> | null = null;
  // A BMI from the latest weight and height when both are measured, unless a recorded BMI is newer.
  if (w && h && h.v > 50 && (!recordedBmi || timeOf(recordedBmi.at) <= Math.min(timeOf(w.at), timeOf(h.at)))) {
    const m = h.v / 100;
    bmi = { value: Math.round((w.v / (m * m)) * 10) / 10, source: 'Calculated from the latest weight and height', at: w.at && h.at ? (timeOf(w.at) < timeOf(h.at) ? w.at : h.at) : w.at };
  } else if (recordedBmi) {
    bmi = { value: recordedBmi.v, source: 'Vital signs', at: recordedBmi.at };
  }

  // The latest row with any observation.
  let last: VitalSigns | undefined;
  for (const r of vitals) {
    const has = num(r.pulse ?? r.heartRate) != null || num(r.bloodPressureSystolic) != null || num(r.temperature) != null || num(r.oxygenSaturation) != null || num(r.respiratoryRate) != null;
    if (has && (!last || timeOf(r.recordedAt) > timeOf(last.recordedAt))) last = r;
  }
  const latest: LatestVitals | null = last && isoOf(last.recordedAt)
    ? {
      at: isoOf(last.recordedAt)!,
      temperature: num(last.temperature), pulse: num(last.pulse ?? last.heartRate), respiratoryRate: num(last.respiratoryRate),
      systolic: num(last.bloodPressureSystolic), diastolic: num(last.bloodPressureDiastolic), spo2: num(last.oxygenSaturation),
      painScore: typeof last.painScore === 'number' ? last.painScore : undefined,
    }
    : null;

  return {
    allergies: allergiesOf({
      patient: p, admissions: i.admissions, encounters: i.encounters,
      prescribingSafety: p?.prescribingSafety ?? null, adverseEvents: i.adverseEvents,
    }),
    comorbidities: comorbiditiesOf(p, i.problems),
    bloodGroup: p?.bloodGroup ? { value: p.bloodGroup, source: 'Patient record' } : null,
    genotype: p?.genotype ? { value: String(p.genotype), source: 'Patient record' } : null,
    weightKg: w ? { value: w.v, source: 'Vital signs', at: w.at } : null,
    heightCm: h ? { value: h.v, source: 'Vital signs', at: h.at } : null,
    bmi,
    vitals: latest,
  };
}
