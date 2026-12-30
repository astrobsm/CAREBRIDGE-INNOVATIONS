/**
 * The procedure review's prefill from the patient's record: results, vital
 * signs and measurements, conditions, current medicines, the latest clerking
 * answers and the stored risk assessments, put into the review's core fields.
 *
 * Reuses the readers that already exist instead of repeating them: the one
 * lab resolver (patient-record/labs.ts: Results tab AND Laboratory page,
 * canonical units), the patient facts and latest risks (patient-record), the
 * fitness engine's condition patterns and medicine classes
 * (surgery/fitness), the riskScores Caprini / Braden prefills from the
 * clerking, and the units table (utils/units) for every conversion.
 *
 * Rules (owner, 7 Dec 2026; the same as the surgical workflow's prefill):
 *   - results are filled only when recent: 7 days (owner 30 Dec 2026; was 30),
 *     HbA1c 90 days. An older value is not filled; "Last result N days ago"
 *     is shown beside the box instead;
 *   - a value the results review holds as impossible (a negative creatinine,
 *     a value outside what is physically possible) is never filled;
 *   - a condition review's own result boxes (`<module>.crp`, `<module>.sodium`…)
 *     are filled the same way, by the last part of the field id
 *     (MODULE_LAB_FIELDS), in the box's own unit;
 *   - a box marked "Not available" or "Request" is not filled;
 *   - only EMPTY fields are filled: a value the clinician typed, or one
 *     carried forward from an earlier review, is never replaced;
 *   - every filled value says where it came from and when ("From Results,
 *     3 Dec"), and stays editable;
 *   - when the clinician's own value disagrees with the record, the record's
 *     value is shown beside the box (the clinician's value is the one used);
 *   - a kidney stage is never set from one result: a low eGFR is a hint unless
 *     the record has a CKD diagnosis.
 *
 * Pure: the hook (useRecordPrefill.ts) reads the tables and passes the rows in.
 */
import { format } from 'date-fns';
import type { EncounterAnswers, EncounterField } from '../data/encounterModel';
import { isVisible } from '../services/templateEngine';
import type { ClerkingData } from '../clerking/types';
import { latestClerking } from '../scribe/clinicalFacts';
import { CORE_SECTIONS } from './core';
import { CAPRINI_ASKED } from './core/perioperative';
import { mergedInvestigations, resolvePatientLabs, sourceOfInvestigationId, LAB_SOURCE_LABEL, type RecordLab, type RecordLabs } from '../../patient-record/labs';
import { buildPatientFacts, type FactsInput } from '../../patient-record/facts';
import { latestRisksFrom } from '../../patient-record/risks';
import { labRows } from '../../patient-record/summary';
import { bradenPrefill, capriniPrefill, type CapriniFlagKey } from '../../riskScores/scoring';
import type { RiskPoint } from '../../riskScores/riskAssessments';
import { conditionsFromRecord } from '../../surgery/fitness/inputs';
import { classifyMeds, type MedClass } from '../../surgery/fitness/medicines';
import { normaliseGenotype } from '../../surgery/fitness/domainsSpecial';
import { resultTime, withResults } from '../../results/series';
import type { NutritionMeasurement } from '../../nutrition/types';
import { fromCanonical, normaliseUnitText, roundTo, unitDecimals, unitDef, type AnalyteId } from '../../../utils/units';
import { ANALYTE_BY_KEY } from '../../clinician-assistant/services/engine/referenceRanges';
import { heldReason } from '../../results/labReview';
import { readStatus } from '../../investigations/fieldStatus';
import { buildLatestResults, type LatestResults } from './latestResults';
import { keyTrends, keyTrendTable, type TransfusionSources } from '../../results/keyTrends';
import type {
  CalculatorResult, ClinicalEncounter, Investigation, LabRequest, Patient, PreoperativeAssessment, VitalSigns,
} from '../../../types';

const DAY = 86_400_000;

/** Results older than this are not filled (owner 30 Dec 2026: 7 days; was 30). */
export const PREFILL_LAB_DAYS = 7;
/** Weight and MUAC: measurements, not results (the earlier 30-day rule). */
export const PREFILL_MEASURE_DAYS = 30;
/** HbA1c describes three months. */
export const PREFILL_HBA1C_DAYS = 90;
/** Stored assessments that change quickly (ASA, Braden, time-limited Caprini items). */
export const PREFILL_ASSESSMENT_DAYS = 30;
/** Answers from the latest clerking (smoking, occupation, payment…): older is shown, not filled. */
export const PREFILL_CLERKING_DAYS = 365;
/** Height of an adult does not change; a child's does. */
export const PREFILL_ADULT_HEIGHT_DAYS = 365;

// ── Output ──────────────────────────────────────────────────────────────────

/** What the record says for one field. */
export interface PrefillCandidate {
  value: EncounterAnswers[string];
  /** Where it came from: "Results", "Laboratory", "Vital signs", "Clerking", "Current medicines: …". */
  source: string;
  /** ISO time of the value, when the record has one. */
  at?: string;
  /** For a number: the decimals the record value is compared at, and its unit (for the disagreement note). */
  decimals?: number;
  unit?: string;
}

export interface RecordPrefill {
  /** Field id → the record's value. Only values inside their window. */
  values: Record<string, PrefillCandidate>;
  /** Field id → a note beside the box when nothing is filled (older value, out of range, a suggestion). */
  hints: Record<string, string>;
  /** The record's latest value of each analyte, any age (for a condition review's own result boxes). */
  labs?: RecordLabs;
  /** When the prefill was built (the windows are measured from it). */
  at?: string;
  /** The latest reviewed results and their corrections (results review), for the condition reviews. */
  latestResults?: LatestResults;
  /** The key result trends of the last 30 days as a table (care plan summary PDF; keyTrends.ts). */
  resultTrends?: ResultTrendTable | null;
}

/** The key result trends for the care plan summary: one row per test measured more than once, transfusions listed. */
export interface ResultTrendTable { head: string[]; rows: string[][]; transfusions: string[] }
/** How far back the summary's result trends go (owner 30 Dec 2026: charts in the PDF; a table there). */
export const RESULT_TRENDS_PDF_DAYS = 30;

/** A field the prefill filled: the value it put there (an edit makes it the clinician's own). */
export interface PrefillMark { value: EncounterAnswers[string]; source: string; at?: string }
export type PrefillMarks = Record<string, PrefillMark>;

// ── Input ───────────────────────────────────────────────────────────────────

/** The rows the prefill reads (the hook loads them; tests pass them). */
export interface ReviewRecordRows {
  patient: Patient;
  investigations?: Investigation[];
  labRequests?: LabRequest[];
  vitals?: VitalSigns[];
  encounters?: ClinicalEncounter[];
  problems?: FactsInput['problems'];
  admissions?: FactsInput['admissions'];
  adverseEvents?: FactsInput['adverseEvents'];
  calculatorResults?: CalculatorResult[];
  assessments?: PreoperativeAssessment[];
  measurements?: NutritionMeasurement[];
  /** Current medicines (mdt loadMedContext), as "drug dose" text. */
  medicines?: string[];
  /** Blood transfusions and orders, marked on the result trends. */
  transfusions?: TransfusionSources;
}

// ── Helpers ─────────────────────────────────────────────────────────────────

const timeOf = (v: unknown): number => {
  if (v == null || v === '') return NaN;
  const t = new Date(v as string).getTime();
  return Number.isFinite(t) ? t : NaN;
};
const isoOf = (v: unknown): string | undefined => { const t = timeOf(v); return Number.isFinite(t) ? new Date(t).toISOString() : undefined; };
/** Inside the window (and not in the future, beyond an hour's clock slack). Unknown time: not fresh. */
const fresh = (at: string | undefined, days: number, now: Date) => {
  const t = timeOf(at);
  return Number.isFinite(t) && t <= now.getTime() + 3600_000 && now.getTime() - t <= days * DAY;
};
const dayText = (iso: string | undefined, now: Date) => {
  const t = timeOf(iso);
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  return format(d, d.getFullYear() === now.getFullYear() ? 'd MMM' : 'd MMM yyyy');
};
const daysAgo = (iso: string | undefined, now: Date) => {
  const t = timeOf(iso);
  return Number.isFinite(t) ? Math.max(0, Math.floor((now.getTime() - t) / DAY)) : null;
};
/** "Last result 12 days ago: 9.8 g/dL on 3 Dec (Results) — not filled (older than 7 days)." */
const olderHint = (shown: string, at: string | undefined, src: string, days: number, now: Date) => {
  const n = daysAgo(at, now);
  return `Last result ${n == null ? '' : `${n} day${n === 1 ? '' : 's'} ago`}: ${shown} on ${dayText(at, now)} (${src}) — not filled (older than ${days} days).`;
};
/** "Record: -0.9 µmol/L (Results, 3 Dec) is held: A negative value is impossible — correct the result; not filled." */
const heldHint = (shown: string, at: string | undefined, src: string, why: string, now: Date) =>
  `Record: ${shown} (${src}, ${dayText(at, now)}) is held: ${why} — correct the result; not filled.`;
const asList = (v: unknown): string[] => (v == null || v === '' ? [] : Array.isArray(v) ? v.map(String) : [String(v)]);
export const isEmptyAnswer = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

/** Every core field, for the limits and option labels. */
const CORE_FIELDS: Map<string, EncounterField> = new Map(CORE_SECTIONS.flatMap(c => c.section.fields).map(f => [f.id, f]));

/** "From Results, 3 Dec" for a filled field. */
export const prefillLabel = (m: Pick<PrefillMark, 'source' | 'at'>, now: Date = new Date()) =>
  `From ${m.source}${m.at ? `, ${dayText(m.at, now)}` : ''}`;

// ── Results ─────────────────────────────────────────────────────────────────

interface LabSpec {
  field: string;
  key: string;
  /** Unit of the review's box. With an analyte of the units table, converted from the record's canonical unit there. */
  unit: string;
  analyte?: AnalyteId;
  decimals: number;
  days: number;
  label: string;
}

/** The review's result boxes and the analyte each reads. */
export const LAB_SPECS: LabSpec[] = [
  { field: 'core.hb', key: 'hb', unit: 'g/dL', analyte: 'hb', decimals: 1, days: PREFILL_LAB_DAYS, label: 'Hb' },
  { field: 'core.albumin', key: 'albumin', unit: 'g/L', analyte: 'albumin', decimals: 0, days: PREFILL_LAB_DAYS, label: 'Albumin' },
  { field: 'core.prealbumin', key: 'prealbumin', unit: 'mg/L', decimals: 0, days: PREFILL_LAB_DAYS, label: 'Prealbumin' },
  { field: 'core.glucose', key: 'glucose', unit: 'mmol/L', analyte: 'glucose', decimals: 1, days: PREFILL_LAB_DAYS, label: 'Glucose' },
  { field: 'core.hba1c', key: 'hba1c', unit: '%', decimals: 1, days: PREFILL_HBA1C_DAYS, label: 'HbA1c' },
  { field: 'core.inr', key: 'inr', unit: '', decimals: 2, days: PREFILL_LAB_DAYS, label: 'INR' },
  { field: 'core.platelets', key: 'plt', unit: 'x10^9/L', decimals: 0, days: PREFILL_LAB_DAYS, label: 'Platelets' },
];

/** A record value in the box's unit, rounded as the box shows it. */
function inBoxUnit(s: LabSpec, v: RecordLab): number {
  const raw = s.analyte ? fromCanonical(s.analyte, v.value, s.unit) : v.value;
  return roundTo(raw, s.analyte ? unitDecimals(s.analyte, s.unit) : s.decimals);
}

const withUnit = (n: number, unit: string) => `${n}${unit ? ` ${unit}` : ''}`;

/** Why an out-of-range value is not filled: the specific trap where there is one. */
function outOfRangeWhy(key: string, value: number): string {
  if (key === 'albumin' && value > 60) return ' Serum albumin above 60 g/L is not physiological: check it is not the total protein, or an albumin percentage from protein electrophoresis.';
  if (key === 'inr' && value > 10) return ' Check the INR is not the prothrombin time in seconds.';
  return '';
}

function labCandidates(labs: RecordLabs | undefined, now: Date, out: RecordPrefill) {
  for (const s of LAB_SPECS) {
    const v = labs?.[s.key];
    if (!v || v.calculated || !Number.isFinite(v.value)) continue;
    const src = LAB_SOURCE_LABEL[v.source];
    const n = inBoxUnit(s, v);
    const shown = `${v.comparator ?? ''}${withUnit(n, s.unit)}`;
    if (v.comparator) { out.hints[s.field] = `Record: ${shown} (${src}, ${dayText(v.at, now)}) — reported as a bound, not filled.`; continue; }
    const held = heldReason(ANALYTE_BY_KEY[s.key], v.value);
    if (held) { out.hints[s.field] = heldHint(shown, v.at, src, held, now); continue; }
    if (!fresh(v.at, s.days, now)) {
      out.hints[s.field] = olderHint(shown, v.at, src, s.days, now);
      continue;
    }
    const f = CORE_FIELDS.get(s.field);
    if (f && ((f.min != null && n < f.min) || (f.max != null && n > f.max))) {
      out.hints[s.field] = `Record: ${shown} (${src}, ${dayText(v.at, now)}) is outside what this box accepts (${f.min}–${f.max}${s.unit ? ` ${s.unit}` : ''}) — not filled.${outOfRangeWhy(s.key, n)}`;
      continue;
    }
    out.values[s.field] = { value: n, source: src, at: v.at, decimals: s.decimals, unit: s.unit };
  }
}

/** eGFR (reported, else CKD-EPI 2021 from creatinine in adults: patient-record/summary labRows). */
function egfrOf(labs: RecordLabs | undefined, now: Date, ageYears: number | null, sex: string | null) {
  const [row] = labRows(labs, ['egfr'], { now, ageYears, sex });
  if (!row) return null;
  const value = parseFloat(row.text.replace(/^[<>]/, ''));
  return Number.isFinite(value) ? { value, text: row.text, at: row.at, source: row.source, label: row.label } : null;
}

// ── Measurements ────────────────────────────────────────────────────────────

/** The newest measured value of a kind, from vital signs and the nutrition measurements (estimates left out). */
function newestMeasure(kind: 'weight' | 'height' | 'muac', vitals: VitalSigns[], measurements: NutritionMeasurement[]) {
  let best: { value: number; at: string; source: string } | null = null;
  const offer = (value: unknown, at: string | undefined, source: string) => {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || !at) return;
    if (!best || timeOf(at) > timeOf(best.at)) best = { value, at, source };
  };
  if (kind !== 'muac') for (const v of vitals) offer(v[kind], isoOf(v.recordedAt), 'Vital signs');
  for (const m of measurements) if (m.kind === kind && m.method !== 'estimated') offer(m.value, isoOf(m.measuredAt), 'Nutrition measurements');
  return best as { value: number; at: string; source: string } | null;
}

// ── The latest clerking ─────────────────────────────────────────────────────

interface Clerking { data: ClerkingData; at: string }

function clerkingOf(encounters: ClinicalEncounter[]): Clerking | null {
  const e = latestClerking(encounters, 'initial');
  const data = e?.clerking?.data as ClerkingData | undefined;
  const at = isoOf(e?.updatedAt || e?.createdAt);
  return data && at ? { data, at } : null;
}

const pmhOf = (c: Clerking | null) => ((c?.data.history?.pmh ?? {}) as Record<string, Record<string, unknown> | undefined>);
const socialOf = (c: Clerking | null) => ((c?.data.history?.social ?? {}) as Record<string, unknown>);

/** One answer wherever the clerking holds it: a complaint's history, then the examination. */
function clerkingAnswer(data: ClerkingData, id: string): unknown {
  for (const c of data.complaints ?? []) if (c.answers?.[id] !== undefined) return c.answers[id];
  for (const sec of Object.values(data.exam ?? {})) if (sec && (sec as Record<string, unknown>)[id] !== undefined) return (sec as Record<string, unknown>)[id];
  return undefined;
}

// ── Caprini and Braden ──────────────────────────────────────────────────────

/** The clerking / hub Caprini items (riskScores CAPRINI_ITEMS keys) → the review's items; `acute`: time-limited. */
const CAPRINI_FROM_FLAG: Partial<Record<CapriniFlagKey, { key: string; acute?: boolean }>> = {
  swollenLegs: { key: 'swollen_legs', acute: true },
  varicoseVeins: { key: 'varicose_veins' },
  pregnancy: { key: 'pregnancy_postpartum', acute: true },
  postpartum: { key: 'pregnancy_postpartum', acute: true },
  ocp: { key: 'oral_contraceptives', acute: true },
  bedrest: { key: 'medical_patient_bedrest', acute: true },
  sepsis: { key: 'sepsis_1month', acute: true },
  lungDisease: { key: 'serious_lung_disease', acute: true },
  mi: { key: 'acute_mi', acute: true },
  chf: { key: 'chf_1month', acute: true },
  inflammatory: { key: 'inflammatory_bowel' },
  plasterCast: { key: 'immobilizing_cast', acute: true },
  centralLine: { key: 'central_venous_access', acute: true },
  bedridden: { key: 'patient_confined_bed', acute: true },
  cancer: { key: 'malignancy' },
  previousDVT: { key: 'personal_history_vte' },
  familyHistory: { key: 'family_history_vte' },
  thrombophilia: { key: 'other_thrombophilia' },
  heparinThrombocytopenia: { key: 'heparin_thrombocytopenia' },
  stroke: { key: 'stroke_1month', acute: true },
  hipPelvisFracture: { key: 'hip_pelvis_fracture', acute: true },
  acuteSpinal: { key: 'acute_spinal_injury', acute: true },
};
const REVIEW_CAPRINI_KEYS = new Set(CAPRINI_ASKED.map(c => c.key));
const ACUTE_REVIEW_KEYS = new Set(Object.values(CAPRINI_FROM_FLAG).filter(m => m!.acute).map(m => m!.key));
const truthy = (v: unknown) => v === true || v === 1 || (typeof v === 'string' && /^(true|yes|1)$/i.test(v.trim()));

/** Review Caprini items from a set of ticked keys (hub / clerking keys, or the review's own). */
function capriniItems(keys: string[], recent: boolean): string[] {
  const out = new Set<string>();
  for (const k of keys) {
    const m = CAPRINI_FROM_FLAG[k as CapriniFlagKey];
    const key = m?.key ?? (REVIEW_CAPRINI_KEYS.has(k) ? k : null);
    if (!key || (ACUTE_REVIEW_KEYS.has(key) && !recent)) continue;
    out.add(key);
  }
  return [...out];
}

/** Braden subscale keys as stored (camel case from the clerking, snake case from the calculators) → the review's field suffix. */
const BRADEN_FIELD: Record<string, string> = {
  sensoryPerception: 'sensory_perception', sensory_perception: 'sensory_perception',
  moisture: 'moisture', activity: 'activity', mobility: 'mobility', nutrition: 'nutrition',
  frictionShear: 'friction_shear', friction_shear: 'friction_shear',
};

// ── Mapping tables (clerking answers → review options) ─────────────────────

const SMOKING: Record<string, string> = { 'Never': 'never', 'Current smoker': 'current', 'Snuff / chewing tobacco': 'smokeless' };
const PAYMENT: Record<string, string> = { 'Out of pocket': 'out_of_pocket', 'Health insurance (NHIS)': 'nhis', 'Employer': 'employer', 'Charity / support': 'charity' };
const MOBILITY: Record<string, string> = { 'Independent': 'independent', 'Walks with aid': 'aid', 'Wheelchair': 'wheelchair', 'Bed-bound': 'bedbound' };
const SUPPORT: Record<string, string> = { 'Yes': 'available', 'Limited': 'limited', 'No': 'none' };
const SUBSTANCE: Record<string, string> = { 'None': 'none', 'Cannabis': 'cannabis', 'Tramadol / codeine misuse': 'opioid_misuse', 'Other drugs': 'other' };
const HAND: Record<string, string> = { 'Right': 'right', 'Left': 'left', 'Ambidextrous': 'ambidextrous' };
const CKD_STAGE: Record<string, string> = { 'G3a (45–59)': 'ckd_3', 'G3b (30–44)': 'ckd_3', 'G4 (15–29)': 'ckd_4_5', 'G5 (under 15)': 'ckd_4_5', 'Dialysis': 'dialysis' };

/** Medicine classes → the review's anticoagulant / antiplatelet options. */
const ANTICOAG_OPTION: Partial<Record<MedClass, string>> = {
  warfarin: 'warfarin', rivaroxaban: 'rivaroxaban', apixaban: 'apixaban', dabigatran: 'dabigatran',
  lmwh: 'enoxaparin', ufh: 'enoxaparin', aspirin: 'aspirin', clopidogrel: 'clopidogrel',
};
const ANTITHROMBOTIC_NOT_OFFERED: MedClass[] = ['edoxaban', 'ticagrelor', 'prasugrel'];

/** A Hb genotype as the review's options; null for one it does not offer. */
function genotypeOption(g: string): string | null {
  const n = normaliseGenotype(g);
  if (!n) return null;
  if (n === 'SS' || n === 'SC' || n === 'SB0' || n === 'SB+') return 'ss_sc';
  if (n === 'AS') return 'as';
  return g.toUpperCase().replace(/HB|\s|-/g, '') === 'AA' ? 'aa' : null;
}

const GENOTYPE_TEST = /genotype|haemoglobin electrophoresis|hemoglobin electrophoresis|hb electrophoresis|hb ?type|sickling|hplc/i;
const GENOTYPE_VALUE = /^\s*(?:hb\s*)?(AA|AS|AC|SS|SC)\b/i;

/** The newest Hb genotype in the results (Hb electrophoresis), as text "AS". */
function genotypeFromResults(investigations: Investigation[]): { value: string; at: string; source: string } | null {
  let best: { value: string; at: string; source: string } | null = null;
  for (const inv of withResults(investigations)) {
    const invName = `${inv.name ?? ''} ${(inv as { typeName?: string }).typeName ?? ''}`;
    if (/protein/i.test(invName)) continue;
    for (const r of inv.results ?? []) {
      const name = `${r.parameter ?? ''} ${r.parameterName ?? ''}`;
      if (!GENOTYPE_TEST.test(name) && !GENOTYPE_TEST.test(invName)) continue;
      const m = GENOTYPE_VALUE.exec(String(r.value ?? ''));
      const t = resultTime(r, inv);
      if (!m || t == null) continue;
      if (!best || t > timeOf(best.at)) best = { value: m[1].toUpperCase(), at: new Date(t).toISOString(), source: `${LAB_SOURCE_LABEL[sourceOfInvestigationId(inv.id)]} (Hb electrophoresis)` };
    }
  }
  return best;
}

const CULTURE_TEST = /\bmcs\b|m\/c\/s|culture|swab/i;
const CULTURE_PARTS: Array<[RegExp, string]> = [
  [/organism/i, ''], [/sensitive/i, 'sensitive to '], [/resistant/i, 'resistant to '], [/gram|microscopy/i, 'microscopy: '],
];

/** The newest wound culture report, as one line of text. */
function cultureFromResults(investigations: Investigation[]): { text: string; at: string; source: string } | null {
  let best: { text: string; at: string; source: string } | null = null;
  for (const inv of withResults(investigations)) {
    const invName = `${inv.name ?? ''} ${(inv as { typeName?: string }).typeName ?? ''}`;
    const parts: string[] = [];
    let at = -Infinity;
    for (const r of inv.results ?? []) {
      const name = String(r.parameter || r.parameterName || '');
      const text = String(r.value ?? '').trim();
      const t = resultTime(r, inv);
      if (!text || t == null) continue;
      if (CULTURE_TEST.test(invName)) {
        const part = CULTURE_PARTS.find(([re]) => re.test(name));
        if (!part) continue;
        parts.push(`${part[1]}${text}`);
      } else if (CULTURE_TEST.test(name)) {
        parts.push(text);
      } else continue;
      at = Math.max(at, t);
    }
    if (!parts.length || !Number.isFinite(at)) continue;
    if (!best || at > timeOf(best.at)) {
      best = { text: parts.join('; '), at: new Date(at).toISOString(), source: LAB_SOURCE_LABEL[sourceOfInvestigationId(inv.id)] };
    }
  }
  return best;
}

/** Functional capacity in METs → the review's band. */
const metsOption = (mets: number) => (mets < 4 ? '3' : mets < 7 ? '5' : mets < 10 ? '8' : '10');

// ── The prefill ─────────────────────────────────────────────────────────────

/**
 * What the record says for each core field the review asks. Pure. `values`
 * holds only what may be filled (inside its window, a valid option, within
 * the box's limits); `hints` the rest.
 */
export function buildReviewPrefill(rows: ReviewRecordRows, now: Date): RecordPrefill {
  const out: RecordPrefill = { values: {}, hints: {} };
  const p = rows.patient;
  const set = (field: string, value: EncounterAnswers[string], source: string, at?: string, extra: Partial<PrefillCandidate> = {}) => {
    if (out.values[field] || isEmptyAnswer(value)) return;
    out.values[field] = { value, source, ...(at ? { at } : {}), ...extra };
  };
  const hint = (field: string, text: string) => { if (!out.hints[field]) out.hints[field] = text; };

  const encounters = rows.encounters ?? [];
  const facts = buildPatientFacts({
    patient: p, admissions: rows.admissions, encounters, vitals: rows.vitals, problems: rows.problems, adverseEvents: rows.adverseEvents,
  });
  const labs = resolvePatientLabs(rows.investigations, rows.labRequests, { at: now, sex: p.gender, anyAge: true });
  const allInvestigations = mergedInvestigations(rows.investigations, rows.labRequests);
  const risks = latestRisksFrom({ calculatorResults: rows.calculatorResults, assessments: rows.assessments });
  const clerking = clerkingOf(encounters);
  const clerkFresh = !!clerking && fresh(clerking.at, PREFILL_CLERKING_DAYS, now);
  const clerkSrc = 'Clerking';
  const pmh = clerkFresh ? pmhOf(clerking) : {};
  const social = clerkFresh ? socialOf(clerking) : {};
  const yes = (id: string) => pmh[id]?.status === 'Yes';
  const no = (id: string) => pmh[id]?.status === 'No';
  const dob = timeOf(p.dateOfBirth);
  const ageYears = Number.isFinite(dob) ? Math.floor((now.getTime() - dob) / (365.25 * DAY)) : null;

  const diagnoses = facts.comorbidities.filter(c => c.source === 'Problem list').map(c => c.label);
  const cond = conditionsFromRecord({ patient: p, diagnoses, facts: [] }) ?? {};
  const has = (id: keyof typeof cond) => !!cond[id]?.present;
  const evidence = (id: keyof typeof cond) => cond[id]?.evidence || 'Patient record';
  const medicines = rows.medicines ?? [];
  const meds = classifyMeds(medicines);
  const medSrc = (c: MedClass) => `Current medicines (${(meds.byClass[c] ?? []).join(', ')})`;

  // ── Results
  labCandidates(labs, now, out);

  // ── Weight, height, MUAC
  const vitals = rows.vitals ?? [];
  const measurements = rows.measurements ?? [];
  const measures: Array<{ field: string; kind: 'weight' | 'height' | 'muac'; days: number; decimals: number; unit: string }> = [
    { field: 'core.weight_kg', kind: 'weight', days: PREFILL_MEASURE_DAYS, decimals: 1, unit: 'kg' },
    { field: 'core.height_cm', kind: 'height', days: ageYears != null && ageYears >= 18 ? PREFILL_ADULT_HEIGHT_DAYS : PREFILL_MEASURE_DAYS, decimals: 0, unit: 'cm' },
    { field: 'core.muac_cm', kind: 'muac', days: PREFILL_MEASURE_DAYS, decimals: 1, unit: 'cm' },
  ];
  for (const m of measures) {
    const v = newestMeasure(m.kind, vitals, measurements);
    if (!v) continue;
    const n = roundTo(v.value, m.decimals);
    if (!fresh(v.at, m.days, now)) { hint(m.field, `Older value: ${n} ${m.unit} on ${dayText(v.at, now)} (${v.source}) — not filled (older than ${m.days} days).`); continue; }
    const f = CORE_FIELDS.get(m.field);
    if (f && ((f.min != null && n < f.min) || (f.max != null && n > f.max))) { hint(m.field, `Record: ${n} ${m.unit} (${v.source}) is outside what this box accepts — not filled.`); continue; }
    set(m.field, n, v.source, v.at, { decimals: m.decimals, unit: m.unit });
  }

  // ── Diabetes
  const dm = pmh.diabetes;
  const dmTreatment = asList(dm?.treatment);
  const hba1c = labs.hba1c;
  if (meds.classes.has('insulin')) set('core.diabetes', 'insulin', medSrc('insulin'));
  else if (has('insulinTreated')) set('core.diabetes', 'insulin', evidence('insulinTreated'));
  else if (yes('diabetes') && dmTreatment.includes('Insulin')) set('core.diabetes', 'insulin', clerkSrc, clerking!.at);
  if (!out.values['core.diabetes'] && (has('diabetes') || yes('diabetes'))) {
    const src = has('diabetes') ? evidence('diabetes') : clerkSrc;
    const oralClass = (['metformin', 'sulfonylurea', 'sglt2i'] as MedClass[]).find(c => meds.classes.has(c));
    if (oralClass) set('core.diabetes', 'oral', medSrc(oralClass));
    else if (dmTreatment.some(t => ['Metformin', 'Sulfonylurea', 'Other oral agent'].includes(t))) set('core.diabetes', 'oral', clerkSrc, clerking!.at);
    else if (dmTreatment.includes('Diet only')) set('core.diabetes', 'diet', clerkSrc, clerking!.at);
    else hint('core.diabetes', `Diabetes is on the record (${src}) but not how it is treated — choose it.`);
  }
  if (!out.values['core.diabetes'] && !out.hints['core.diabetes']) {
    if (hba1c && !hba1c.comparator && hba1c.value >= 6.5 && fresh(hba1c.at, PREFILL_HBA1C_DAYS, now)) {
      hint('core.diabetes', `HbA1c ${hba1c.value}% on ${dayText(hba1c.at, now)} (${LAB_SOURCE_LABEL[hba1c.source]}) is in the diabetes range (6.5% or more) — confirm the diagnosis; not filled.`);
    } else if (no('diabetes')) set('core.diabetes', 'none', clerkSrc, clerking!.at);
  }

  // ── Kidney function (a stage only from a diagnosis; one result is a hint)
  const ckdStage = CKD_STAGE[String(pmh.ckd?.stage ?? '')];
  const egfr = egfrOf(labs, now, ageYears, p.gender);
  const egfrFresh = egfr && fresh(egfr.at, PREFILL_LAB_DAYS, now) ? egfr : null;
  if (has('dialysis')) set('core.renal', 'dialysis', evidence('dialysis'));
  else if (yes('ckd') && ckdStage) set('core.renal', ckdStage, clerkSrc, clerking!.at);
  else if (has('ckd') || yes('ckd')) {
    hint('core.renal', `Chronic kidney disease is on the record (${has('ckd') ? evidence('ckd') : clerkSrc}) without a stage${egfrFresh ? `; ${egfrFresh.label} ${egfrFresh.text} on ${dayText(egfrFresh.at, now)}` : ''} — choose the stage.`);
  } else if (egfrFresh && egfrFresh.value >= 60) {
    set('core.renal', 'normal', `${egfrFresh.label} ${egfrFresh.text}, ${egfrFresh.source}`, egfrFresh.at);
  } else if (egfrFresh) {
    hint('core.renal', `${egfrFresh.label} ${egfrFresh.text} on ${dayText(egfrFresh.at, now)} (${egfrFresh.source}). One value does not stage CKD (it can be acute kidney injury): confirm it has lasted 3 months before choosing a stage. Not filled.`);
  }

  // ── Heart, lungs, immunity, arteries, bleeding
  const heartTypes = asList(pmh.heart_disease?.type);
  const cardiac: Array<[string, boolean, string]> = [
    ['hypertension', has('hypertension') || yes('hypertension'), has('hypertension') ? evidence('hypertension') : clerkSrc],
    ['ihd', has('ihd') || (yes('heart_disease') && heartTypes.some(t => /Ischaemic|stent/i.test(t))), has('ihd') ? evidence('ihd') : clerkSrc],
    ['heart_failure', has('heartFailure') || (yes('heart_disease') && heartTypes.includes('Heart failure')), has('heartFailure') ? evidence('heartFailure') : clerkSrc],
    ['arrhythmia', has('arrhythmia') || yes('atrial_fibrillation') || (yes('heart_disease') && heartTypes.includes('Atrial fibrillation')), has('arrhythmia') ? evidence('arrhythmia') : clerkSrc],
    ['valve', has('severeValve') || (yes('heart_disease') && heartTypes.some(t => /valve/i.test(t))), has('severeValve') ? evidence('severeValve') : clerkSrc],
  ];
  multi('core.cardiac', cardiac, no('hypertension') && no('heart_disease'));

  const lungType = String(pmh.asthma_copd?.type ?? '');
  multi('core.respiratory', [
    ['asthma', has('asthma') || (yes('asthma_copd') && /Asthma|Both/.test(lungType)), has('asthma') ? evidence('asthma') : clerkSrc],
    ['copd', has('copd') || (yes('asthma_copd') && /COPD|Both/.test(lungType)), has('copd') ? evidence('copd') : clerkSrc],
    ['osa', has('osa'), evidence('osa')],
    ['tb', has('activeTb') || yes('tb'), has('activeTb') ? evidence('activeTb') : clerkSrc],
  ], no('asthma_copd') && no('tb'));

  multi('core.immune', [
    ['steroids', has('steroidUse') || meds.classes.has('steroid'), has('steroidUse') ? evidence('steroidUse') : medSrc('steroid')],
    ['chemo', has('chemotherapy'), evidence('chemotherapy')],
    ['immunosuppressant', meds.classes.has('immunosuppressant') || has('immunosuppressed'), meds.classes.has('immunosuppressant') ? medSrc('immunosuppressant') : evidence('immunosuppressed')],
    ['hiv', has('hiv') || yes('hiv'), has('hiv') ? evidence('hiv') : clerkSrc],
  ], no('hiv') && no('immunosuppression'));

  if (has('pad') || yes('peripheral_arterial')) set('core.pvd', 'confirmed', has('pad') ? evidence('pad') : clerkSrc, has('pad') ? undefined : clerking!.at);
  if (has('bleedingDisorder') || yes('bleeding_disorder')) set('core.bleeding_history', true, has('bleedingDisorder') ? evidence('bleedingDisorder') : clerkSrc);

  // ── Genotype: the patient record, else an Hb electrophoresis result
  const recordGenotype = p.genotype ? { value: String(p.genotype), source: 'Patient record', at: undefined as string | undefined } : genotypeFromResults(allInvestigations);
  if (recordGenotype) {
    const opt = genotypeOption(recordGenotype.value);
    if (opt) set('core.haemoglobinopathy', opt, recordGenotype.source, recordGenotype.at);
    else hint('core.haemoglobinopathy', `Record: Hb${recordGenotype.value} (${recordGenotype.source}) — not one of the options here; record it under other conditions.`);
  }

  // ── Anticoagulants and antiplatelets (current medicines)
  const anticoag = [...new Set(Object.entries(ANTICOAG_OPTION).filter(([c]) => meds.classes.has(c as MedClass)).map(([, o]) => o!))];
  if (anticoag.length) {
    const classes = Object.keys(ANTICOAG_OPTION).filter(c => meds.classes.has(c as MedClass)) as MedClass[];
    set('core.anticoagulant', anticoag, `Current medicines (${[...new Set(classes.flatMap(c => meds.byClass[c] ?? []))].join(', ')})`);
  }
  const notOffered = ANTITHROMBOTIC_NOT_OFFERED.filter(c => meds.classes.has(c));
  if (notOffered.length) hint('core.anticoagulant', `Also on ${notOffered.flatMap(c => meds.byClass[c] ?? []).join(', ')} — not one of the options; record it under other conditions.`);
  else if (!anticoag.length && medicines.length) hint('core.anticoagulant', `None of the ${medicines.length} current medicine(s) on the record is an anticoagulant or antiplatelet — confirm with the patient (not filled).`);

  // ── Smoking, alcohol, substances
  const smoking = String(social.smoking ?? '');
  if (SMOKING[smoking]) set('core.smoking', SMOKING[smoking], clerkSrc, clerking!.at);
  else if (smoking === 'Ex-smoker') hint('core.smoking', `Clerking (${dayText(clerking!.at, now)}): ex-smoker — choose whether they stopped more or less than 4 weeks ago.`);
  const alcohol = String(social.alcohol ?? '');
  const units = Number(social.alcohol_units);
  if (alcohol === 'None') set('core.alcohol', 'none', clerkSrc, clerking!.at);
  else if (Number.isFinite(units) && social.alcohol_units != null && social.alcohol_units !== '' && alcohol && alcohol !== 'Unknown') set('core.alcohol', units > 14 ? 'above' : 'within', `${clerkSrc} (${units} units a week)`, clerking!.at);
  else if (alcohol === 'Heavy') set('core.alcohol', 'above', clerkSrc, clerking!.at);
  else if (alcohol === 'Occasional' || alcohol === 'Regular — within safe limits') set('core.alcohol', 'within', clerkSrc, clerking!.at);
  const substances = asList(social.substances).map(s => SUBSTANCE[s]).filter(Boolean);
  if (substances.length) set('core.substance', [...new Set(substances)], clerkSrc, clerking!.at);

  // ── Pregnancy
  if (p.gender === 'male') set('core.pregnancy', 'not_applicable', 'Patient record (male)');
  else if (p.prescribingSafety?.answers?.pregnancy?.answer === 'yes') set('core.pregnancy', 'pregnant', 'Prescribing safety profile');
  else if (clerking && fresh(clerking.at, 90, now) && (clerking.data.history?.gyn as Record<string, unknown> | undefined)?.pregnancy_possible === 'Pregnancy confirmed') set('core.pregnancy', 'pregnant', clerkSrc, clerking.at);

  // ── Social circumstances
  const occupation = String(social.occupation ?? '');
  if (occupation && !['Other', 'Unknown'].includes(occupation)) set('core.occupation', occupation, clerkSrc, clerking!.at);
  else if (p.occupation?.trim()) set('core.occupation', p.occupation.trim(), 'Patient record');
  if (clerkFresh) {
    const hand = String(clerkingAnswer(clerking!.data, 'hand_dominance') ?? clerkingAnswer(clerking!.data, 'injury_dominant') ?? '');
    if (HAND[hand]) set('core.hand_dominance', HAND[hand], clerkSrc, clerking!.at);
  }
  if (PAYMENT[String(social.payment ?? '')]) set('core.funding', PAYMENT[String(social.payment)], clerkSrc, clerking!.at);
  if (MOBILITY[String(social.mobility ?? '')]) set('core.mobility', MOBILITY[String(social.mobility)], clerkSrc, clerking!.at);
  if (SUPPORT[String(social.support ?? '')]) set('core.carer', SUPPORT[String(social.support)], clerkSrc, clerking!.at);
  const herbal = String(social.herbal_use ?? '');
  if (herbal === 'None') set('core.traditional_remedies', 'none', clerkSrc, clerking!.at);
  else if (herbal && herbal !== 'Unknown') hint('core.traditional_remedies', `Clerking (${dayText(clerking!.at, now)}): herbal / traditional medicines "${herbal}" — choose whether applied to the wound or taken by mouth.`);
  if (clerkFresh && clerking!.data.source?.informant === 'Interpreter') set('core.interpreter_needed', true, `${clerkSrc} (history taken through an interpreter)`, clerking!.at);

  // ── ASA and airway: the newest pre-anaesthetic assessment
  const asa = risks.asa;
  if (asa) {
    if (!fresh(asa.at, PREFILL_ASSESSMENT_DAYS, now)) hint('core.asa', `Older assessment: ASA ${asa.value}${asa.emergency ? 'E' : ''} on ${dayText(asa.at, now)} (${asa.source}) — not filled.`);
    else {
      if (asa.value <= 5) set('core.asa', String(asa.value), asa.source, asa.at);
      if (asa.emergency) set('core.asa_emergency', true, asa.source, asa.at);
      const a = (rows.assessments ?? []).find(x => x.id === asa.assessmentId);
      const air = a?.airwayAssessment;
      if (air) {
        if ([1, 2, 3, 4].includes(Number(air.mallampatiScore))) set('core.mallampati', String(air.mallampatiScore), asa.source, asa.at);
        if (typeof air.mouthOpening === 'number' && air.mouthOpening > 0) set('core.mouth_opening', air.mouthOpening, asa.source, asa.at, { decimals: 1, unit: 'cm' });
        if (typeof air.thyromentalDistance === 'number' && air.thyromentalDistance > 0) set('core.thyromental', air.thyromentalDistance, asa.source, asa.at, { decimals: 1, unit: 'cm' });
        if (['normal', 'limited', 'fixed'].includes(air.neckMobility)) set('core.neck_mobility', air.neckMobility, asa.source, asa.at);
        if (air.previousDifficultIntubation === true) set('core.difficult_airway_history', true, asa.source, asa.at);
      }
      const mets = Number(a?.cardiacRisk?.functionalCapacity);
      if (Number.isFinite(mets) && mets > 0) set('core.mets', metsOption(mets), `${asa.source} (${mets} METs)`, asa.at);
    }
  }

  // ── Caprini: the stored assessment, else the clerking's prefill
  const capriniTicks = new Set<string>();
  const capriniSources: string[] = [];
  let capriniAt: string | undefined;
  const caprini = risks.caprini;
  if (caprini?.inputs) {
    const keys = Object.entries(caprini.inputs).filter(([, v]) => truthy(v)).map(([k]) => k);
    const items = capriniItems(keys, fresh(caprini.at, PREFILL_ASSESSMENT_DAYS, now));
    if (items.length) { items.forEach(i => capriniTicks.add(i)); capriniSources.push('Caprini assessment'); capriniAt = caprini.at; }
  }
  if (clerkFresh) {
    const cp = capriniPrefill(clerking!.data, { ageYears, sex: p.gender });
    const items = capriniItems(Object.keys(cp.ticks).filter(k => cp.ticks[k as CapriniFlagKey]), fresh(clerking!.at, PREFILL_ASSESSMENT_DAYS, now));
    if (items.length) { items.forEach(i => capriniTicks.add(i)); capriniSources.push(clerkSrc); capriniAt = capriniAt ?? clerking!.at; }
  }
  if (capriniTicks.size) set('core.caprini', CAPRINI_ASKED.map(c => c.key).filter(k => capriniTicks.has(k)), capriniSources.join(' + '), capriniAt);

  // ── Braden: the stored assessment, else the clerking's prefill (both recent)
  const braden: RiskPoint | null = risks.braden;
  if (braden?.inputs && fresh(braden.at, PREFILL_ASSESSMENT_DAYS, now)) {
    for (const [k, v] of Object.entries(braden.inputs)) {
      const suffix = BRADEN_FIELD[k];
      const n = Number(v);
      if (suffix && Number.isInteger(n) && n >= 1 && n <= 4) set(`core.braden_${suffix}`, String(n), 'Braden assessment', braden.at);
    }
  } else if (braden) {
    hint('core.braden_sensory_perception', `Older Braden: ${braden.score} on ${dayText(braden.at, now)} — not filled (older than ${PREFILL_ASSESSMENT_DAYS} days).`);
  }
  if (clerking && fresh(clerking.at, PREFILL_ASSESSMENT_DAYS, now)) {
    const bp = bradenPrefill(clerking.data);
    for (const [k, v] of Object.entries(bp.scores)) {
      const suffix = BRADEN_FIELD[k];
      if (suffix && v != null) set(`core.braden_${suffix}`, String(v), `${clerkSrc} (${bp.reasons[k as keyof typeof bp.reasons] ?? ''})`.replace(' ()', ''), clerking.at);
    }
  }

  // ── Wound bed microbiology: the newest culture report
  const culture = cultureFromResults(allInvestigations);
  if (culture) {
    if (fresh(culture.at, PREFILL_LAB_DAYS, now)) {
      set('core.culture', 'result', culture.source, culture.at);
      set('core.culture_result', culture.text, culture.source, culture.at);
    } else hint('core.culture', `Older culture (${dayText(culture.at, now)}, ${culture.source}): ${culture.text} — not filled.`);
  }

  // ── For the condition reviews' own result boxes, and the latest reviewed results
  out.labs = labs;
  out.at = now.toISOString();
  const freshWeight = out.values['core.weight_kg']?.value;
  const freshHeight = out.values['core.height_cm']?.value;
  out.latestResults = buildLatestResults(allInvestigations, {
    ageYears, sex: p.gender === 'male' || p.gender === 'female' ? p.gender : null,
    weightKg: typeof freshWeight === 'number' ? freshWeight : null,
    heightCm: typeof freshHeight === 'number' ? freshHeight : null,
    naHighRisk: null, transfusionRisk: null, activeBleeding: null, knownCKD: has('ckd') || yes('ckd'),
  }, now);
  // The key result trends of the last 30 days, for the care plan summary (a table: the PDF has no charts).
  try {
    const trends = keyTrends(allInvestigations, {
      sex: p.gender === 'male' || p.gender === 'female' ? p.gender : 'unspecified', transfusions: rows.transfusions,
      sinceMs: now.getTime() - RESULT_TRENDS_PDF_DAYS * DAY, minPoints: 2,
    });
    out.resultTrends = trends.length ? keyTrendTable(trends) : null;
  } catch { out.resultTrends = null; }

  return out;

  /** A multiselect from present conditions; ['none'] when the clerking documented every one as absent. */
  function multi(field: string, items: Array<[string, boolean, string]>, documentedNone: boolean) {
    const present = items.filter(([, on]) => on);
    if (present.length) set(field, present.map(([v]) => v), [...new Set(present.map(([, , s]) => s))].join('; '));
    else if (documentedNone) set(field, ['none'], clerkSrc, clerking?.at);
  }
}

// ── A condition review's own result boxes ───────────────────────────────────

/**
 * The last part of a condition review's field id → the record analyte it
 * shows (`fournier_gangrene_review.sodium` reads the latest sodium). Number
 * boxes only; a box that names `prefillFrom` reads that instead.
 */
export const MODULE_LAB_FIELDS: Record<string, { key: string; analyte?: AnalyteId }> = {
  hb: { key: 'hb', analyte: 'hb' }, haemoglobin: { key: 'hb', analyte: 'hb' }, hemoglobin: { key: 'hb', analyte: 'hb' },
  haematocrit: { key: 'hct' }, wbc: { key: 'wbc' }, platelets: { key: 'plt' },
  crp: { key: 'crp', analyte: 'crp' }, esr: { key: 'esr' },
  sodium: { key: 'na' }, potassium: { key: 'k' }, bicarbonate: { key: 'hco3' },
  urea: { key: 'urea', analyte: 'urea' }, creatinine: { key: 'creatinine', analyte: 'creatinine' },
  glucose: { key: 'glucose', analyte: 'glucose' }, hba1c: { key: 'hba1c' },
  albumin: { key: 'albumin', analyte: 'albumin' }, lactate: { key: 'lactate', analyte: 'lactate' }, inr: { key: 'inr' },
};

/** What the record offers a condition review's own result box: a value to fill, or a note. */
export function moduleLabCandidate(f: EncounterField, prefill: RecordPrefill | undefined): { value?: PrefillCandidate; hint?: string } {
  if (!prefill?.labs || f.kind !== 'number' || f.prefillFrom || f.id.startsWith('core.') || !f.id.includes('.')) return {};
  const spec = MODULE_LAB_FIELDS[f.id.slice(f.id.lastIndexOf('.') + 1)];
  const v = spec ? prefill.labs[spec.key] : undefined;
  if (!spec || !v || v.calculated || !Number.isFinite(v.value)) return {};
  const now = prefill.at ? new Date(prefill.at) : new Date();
  const def = ANALYTE_BY_KEY[spec.key];
  const unit = f.unit ?? '';
  let n: number;
  if (spec.analyte) {
    if (!unitDef(spec.analyte, unit)) return {};
    n = roundTo(fromCanonical(spec.analyte, v.value, unit), unitDecimals(spec.analyte, unit));
  } else {
    if (normaliseUnitText(unit) !== normaliseUnitText(def?.unit ?? '')) return {};
    n = roundTo(v.value, def?.decimals ?? 2);
  }
  const src = LAB_SOURCE_LABEL[v.source];
  const shown = `${v.comparator ?? ''}${withUnit(n, unit)}`;
  if (v.comparator) return { hint: `Record: ${shown} (${src}, ${dayText(v.at, now)}) — reported as a bound, not filled.` };
  const held = heldReason(def, v.value);
  if (held) return { hint: heldHint(shown, v.at, src, held, now) };
  const days = spec.key === 'hba1c' ? PREFILL_HBA1C_DAYS : PREFILL_LAB_DAYS;
  if (!fresh(v.at, days, now)) return { hint: olderHint(shown, v.at, src, days, now) };
  if ((f.min != null && n < f.min) || (f.max != null && n > f.max)) {
    return { hint: `Record: ${shown} (${src}, ${dayText(v.at, now)}) is outside what this box accepts (${f.min}–${f.max}${unit ? ` ${unit}` : ''}) — not filled.` };
  }
  return { value: { value: n, source: src, at: v.at, decimals: def?.decimals ?? 2, unit } };
}

/** The record's value for a field: its own (or `prefillFrom`'s) entry, else a condition review's result box. */
export const candidateFor = (f: EncounterField, prefill: RecordPrefill | undefined): PrefillCandidate | undefined =>
  prefill?.values[f.prefillFrom ?? f.id] ?? moduleLabCandidate(f, prefill).value;

/** The note beside an empty box when nothing was filled. */
export const hintFor = (f: EncounterField, prefill: RecordPrefill | undefined): string | undefined =>
  prefill ? prefill.hints[f.id] ?? (f.prefillFrom ? prefill.hints[f.prefillFrom] : undefined) ?? moduleLabCandidate(f, prefill).hint : undefined;

// ── Applying it to the form ─────────────────────────────────────────────────

/** Whether a value is one the field accepts (a select's option, a multiselect's options). */
function accepts(f: EncounterField, value: EncounterAnswers[string]): boolean {
  if (f.kind === 'select') return !!f.options?.some(o => o.value === value);
  if (f.kind === 'multiselect') return Array.isArray(value) && value.every(v => f.options?.some(o => o.value === v));
  if (f.kind === 'number' || f.kind === 'scale') {
    const n = Number(value);
    return typeof value === 'number' && Number.isFinite(n) && (f.min == null || n >= f.min) && (f.max == null || n <= f.max);
  }
  if (f.kind === 'boolean') return typeof value === 'boolean';
  return typeof value === 'string';
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Whether a field still holds the value the record put there (not the clinician's own). */
export const isPrefilled = (field: string, answers: EncounterAnswers, marks: PrefillMarks | undefined) =>
  !!marks?.[field] && same(answers[field], marks[field].value);

/**
 * Fill the EMPTY fields of the form's template from the record. Never touches
 * a field with a value (typed or carried forward), a field it filled before
 * (`skip`: so a value the clinician cleared stays cleared), a field the form
 * does not show, or a value the field does not accept. A field shown only
 * after another answer (HbA1c after diabetes) is filled once that answer is.
 */
export function applyRecordPrefill(
  answers: EncounterAnswers, prefill: RecordPrefill | undefined, fields: EncounterField[], skip: ReadonlySet<string> = new Set(),
): { next: EncounterAnswers; marks: PrefillMarks } {
  const marks: PrefillMarks = {};
  if (!prefill) return { next: answers, marks };
  const next: EncounterAnswers = { ...answers };
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    // Each field reads the record's value for its own id, or for the id it names in prefillFrom.
    for (const f of fields) {
      const id = f.id;
      const c = candidateFor(f, prefill);
      // A box marked "Not available" or "Request" stays as the clinician left it.
      if (!c || marks[id] || skip.has(id) || !isEmptyAnswer(next[id]) || readStatus(next, id) || !isVisible(f, next) || !accepts(f, c.value)) continue;
      next[id] = c.value;
      marks[id] = { value: c.value, source: c.source, ...(c.at ? { at: c.at } : {}) };
      changed = true;
    }
    if (!changed) break;
  }
  return { next, marks };
}

const optionLabel = (f: EncounterField | undefined, v: string) => f?.options?.find(o => o.value === v)?.label ?? v;

/**
 * The record's value beside a box whose value the clinician entered and
 * which disagrees with it ("Record: 9.8 g/dL on 3 Dec (Results)"). Null when
 * the box is empty, still holds the prefilled value, agrees with the record
 * (numbers: at the record's precision), is free text, or the record has
 * nothing recent for it. The clinician's value is the one the review uses.
 */
export function recordDisagreement(
  field: EncounterField, answers: EncounterAnswers, prefill: RecordPrefill | undefined, marks: PrefillMarks | undefined, now: Date = new Date(),
): string | null {
  const c = candidateFor(field, prefill);
  const a = answers[field.id];
  if (!c || isEmptyAnswer(a) || isPrefilled(field.id, answers, marks) || field.kind === 'text') return null;
  const when = c.at ? ` on ${dayText(c.at, now)}` : '';
  if (field.kind === 'number' && typeof c.value === 'number') {
    const typed = typeof a === 'number' ? a : Number(a);
    if (!Number.isFinite(typed)) return null;
    const d = c.decimals ?? 2;
    if (roundTo(typed, d) === roundTo(c.value, d)) return null;
    return `Record: ${withUnit(c.value, c.unit ?? field.unit ?? '')}${when} (${c.source})`;
  }
  if (field.kind === 'multiselect' && Array.isArray(c.value)) {
    const chosen = asList(a);
    const missing = c.value.filter(v => !chosen.includes(v) && v !== 'none');
    if (missing.length) return `Record also lists: ${missing.map(v => optionLabel(field, v)).join(', ')}${when} (${c.source})`;
    if (c.value.includes('none') && chosen.some(v => v !== 'none')) return `Record: ${optionLabel(field, 'none')}${when} (${c.source})`;
    return null;
  }
  if (same(a, c.value)) return null;
  const shown = typeof c.value === 'boolean' ? (c.value ? 'Yes' : 'No') : optionLabel(field, String(c.value));
  return `Record says: ${shown}${when} (${c.source})`;
}
