/**
 * The surgical workflow's prefill from the patient's record, and the write
 * back of the results the surgeon enters. Pure: the page reads the record
 * (src/domains/patient-record) and saves through results/resultsService.
 *
 * Rules:
 *   - a prefilled or seeded value never replaces anything the surgeon typed,
 *     scanned or saved: only empty fields are filled;
 *   - every prefilled value is marked with where it came from and when, and
 *     stays editable;
 *   - a seeded result that the surgeon leaves as it is is NOT written back
 *     (it is already in the record); one the surgeon typed, changed or
 *     scanned is.
 */
import { format } from 'date-fns';
import type { ComorbidityCategory } from '../../preoperative-planning/types';
import type { RecordLabs } from '../../patient-record/labs';
import { LAB_SOURCE_LABEL } from '../../patient-record/labs';
import type { ComorbidityFact, Sourced } from '../../patient-record/facts';
import type { RiskPoint } from '../../riskScores/riskAssessments';
import type { EntryRow } from '../../results/labPanels';
import { conditionsFromRecord } from '../fitness/inputs';
import type { ConditionId } from '../fitness/types';
import type { Patient } from '../../../types';

const DAY = 86_400_000;
const shortDate = (iso: string) => format(new Date(iso), 'd MMM yyyy');

// ── Step 2: results seeded from the record ────────────────────────────────

/** Where a seeded value came from; `value` is what was put in the field (an edit makes it the surgeon's own). */
export interface SeedMark { value: string; at?: string; source: string }
export type SeedMarks = Record<string, SeedMark>;

type Fields = Record<string, string>;

interface SeedSpec {
  field: string;
  key: string;
  /** The panel's date field, set (when empty) only if the whole panel came from the record. */
  dateField: string;
  decimals: number;
  /** Canonical value → the field's unit, given the form's unit toggles. */
  convert?: (v: number, f: Fields) => number;
  /** How old a value may be and still be offered for this operation (default PREOP_SEED_MAX_DAYS). */
  maxDays?: number;
}

/** Results older than this are not offered as the pre-operative value (the surgeon can still type them). */
export const PREOP_SEED_MAX_DAYS = 30;

/**
 * The workflow's result fields that the record can fill, with the analyte
 * each reads. Urea is left out on purpose: the form's field is labelled
 * "Urea/BUN mg/dL" while the record keeps urea in mmol/L, and urea and BUN
 * differ by a factor (owner to decide the field's unit).
 */
export const SEED_SPECS: SeedSpec[] = [
  { field: 'haemoglobin', key: 'hb', dateField: 'fbcDate', decimals: 1 },
  { field: 'platelets', key: 'plt', dateField: 'fbcDate', decimals: 0 },
  { field: 'wbc', key: 'wbc', dateField: 'fbcDate', decimals: 1 },
  { field: 'pcv', key: 'hct', dateField: 'fbcDate', decimals: 0 },
  { field: 'randomGlucose', key: 'glucose', dateField: 'glucoseDate', decimals: 1, convert: (v, f) => (f.glucoseUnit === 'mg/dL' ? v * 18.0182 : v) },
  { field: 'pt', key: 'pt', dateField: 'coagDate', decimals: 1 },
  { field: 'inr', key: 'inr', dateField: 'coagDate', decimals: 2 },
  { field: 'aptt', key: 'aptt', dateField: 'coagDate', decimals: 1 },
  { field: 'sodium', key: 'na', dateField: 'electrolytesDate', decimals: 0 },
  { field: 'potassium', key: 'k', dateField: 'electrolytesDate', decimals: 1 },
  { field: 'chloride', key: 'cl', dateField: 'electrolytesDate', decimals: 0 },
  { field: 'bicarbonate', key: 'hco3', dateField: 'electrolytesDate', decimals: 0 },
  { field: 'creatinine', key: 'creatinine', dateField: 'renalDate', decimals: 2, convert: (v, f) => (f.creatinineUnit === 'µmol/L' ? v : v / 88.42) },
  { field: 'alt', key: 'alt', dateField: 'lftsDate', decimals: 0 },
  { field: 'ast', key: 'ast', dateField: 'lftsDate', decimals: 0 },
  { field: 'alp', key: 'alp', dateField: 'lftsDate', decimals: 0 },
  // The form keeps albumin in g/dL and bilirubin in mg/dL; the record in g/L and µmol/L.
  { field: 'albumin', key: 'albumin', dateField: 'lftsDate', decimals: 1, convert: v => v / 10 },
  { field: 'tbili', key: 'bilirubinTotal', dateField: 'lftsDate', decimals: 1, convert: v => v / 17.1 },
  { field: 'hba1c', key: 'hba1c', dateField: 'hba1cDate', decimals: 1, maxDays: 90 },
];

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

const roundTo = (v: number, d: number) => {
  const m = 10 ** d;
  return String(Math.round(v * m) / m);
};

/** Whether the field still holds the value the record put there (not the surgeon's own). */
export const isSeeded = (field: string, values: Fields, marks: SeedMarks | undefined) =>
  !!marks?.[field] && String(values[field] ?? '') === marks[field].value;

/**
 * Fill the EMPTY result fields from the record. Never touches a field with a
 * value. A panel's date is filled only when none of that panel's fields was
 * typed (so a typed Hb is never dated by a record platelet count).
 * `creatinine` in µmol/L at 0 decimals.
 */
export function seedResultsFromRecord<T extends Fields>(
  current: T, labs: RecordLabs | undefined, opts: { now: Date; bloodGroup?: Sourced<string> | null },
): { next: T; marks: SeedMarks } {
  const next: Fields = { ...current };
  const marks: SeedMarks = {};
  const now = opts.now.getTime();
  const typedInPanel = new Set<string>();
  for (const s of SEED_SPECS) if (String(current[s.field] ?? '').trim()) typedInPanel.add(s.dateField);

  for (const s of SEED_SPECS) {
    if (String(current[s.field] ?? '').trim()) continue;
    const v = labs?.[s.key];
    if (!v || v.calculated || v.comparator || !Number.isFinite(v.value)) continue;
    const t = new Date(v.at).getTime();
    if (!Number.isFinite(t) || t > now + 3600_000 || now - t > (s.maxDays ?? PREOP_SEED_MAX_DAYS) * DAY) continue;
    const decimals = s.field === 'creatinine' && current.creatinineUnit === 'µmol/L' ? 0 : s.field === 'randomGlucose' && current.glucoseUnit === 'mg/dL' ? 0 : s.decimals;
    const value = roundTo(s.convert ? s.convert(v.value, current) : v.value, decimals);
    next[s.field] = value;
    marks[s.field] = { value, at: v.at, source: LAB_SOURCE_LABEL[v.source] };
    if (!typedInPanel.has(s.dateField) && !String(current[s.dateField] ?? '').trim()) {
      const day = format(new Date(t), 'yyyy-MM-dd');
      // The newest of the panel's seeded values dates the panel.
      if (!next[s.dateField] || next[s.dateField] < day) {
        next[s.dateField] = day;
        marks[s.dateField] = { value: day, at: v.at, source: LAB_SOURCE_LABEL[v.source] };
      }
    }
  }
  const bg = opts.bloodGroup?.value?.toUpperCase().replace(/\s/g, '');
  if (bg && BLOOD_GROUPS.includes(bg) && !String(current.bloodGroup ?? '').trim()) {
    next.bloodGroup = bg;
    marks.bloodGroup = { value: bg, source: opts.bloodGroup!.source, ...(opts.bloodGroup!.at ? { at: opts.bloodGroup!.at } : {}) };
  }
  return { next: next as T, marks };
}

/** "from Laboratory, 3 Dec 2026" for a seeded field. */
export const seedLabel = (m: SeedMark) => `from record (${m.source}${m.at ? `, ${shortDate(m.at)}` : ''})`;

// ── Step 2: write the surgeon's results back to the record ────────────────

export interface RecordGroup {
  /** Stable id of the group within the case (the draft remembers the investigation saved for it). */
  id: string;
  panelId?: string;
  testName: string;
  rows: EntryRow[];
  at: Date;
  /** The form fields the rows came from. */
  fields: string[];
}

interface GroupSpec {
  id: string; panelId?: string; testName: string; dateField: string;
  rows: Array<{ field: string; key?: string; name: string; unit?: (f: Fields) => string | undefined }>;
}

const GROUPS: GroupSpec[] = [
  { id: 'fbc', panelId: 'fbc', testName: 'Full blood count (FBC)', dateField: 'fbcDate', rows: [
    { field: 'haemoglobin', key: 'hb', name: 'Haemoglobin', unit: () => 'g/dL' },
    { field: 'platelets', key: 'plt', name: 'Platelets', unit: () => 'x10^9/L' },
    { field: 'wbc', key: 'wbc', name: 'WBC', unit: () => 'x10^9/L' },
    { field: 'pcv', key: 'hct', name: 'PCV', unit: () => '%' },
  ] },
  { id: 'glucose', panelId: 'glucose', testName: 'Blood glucose', dateField: 'glucoseDate', rows: [
    { field: 'fastingGlucose', name: 'Fasting blood glucose', unit: f => f.glucoseUnit || 'mmol/L' },
    { field: 'randomGlucose', name: 'Random blood glucose', unit: f => f.glucoseUnit || 'mmol/L' },
  ] },
  { id: 'hba1c', panelId: 'glucose', testName: 'HbA1c', dateField: 'hba1cDate', rows: [
    { field: 'hba1c', key: 'hba1c', name: 'HbA1c', unit: () => '%' },
  ] },
  { id: 'electrolytes', panelId: 'eucr', testName: 'Serum electrolytes', dateField: 'electrolytesDate', rows: [
    { field: 'sodium', key: 'na', name: 'Sodium', unit: () => 'mmol/L' },
    { field: 'potassium', key: 'k', name: 'Potassium', unit: () => 'mmol/L' },
    { field: 'chloride', key: 'cl', name: 'Chloride', unit: () => 'mmol/L' },
    { field: 'bicarbonate', key: 'hco3', name: 'Bicarbonate', unit: () => 'mmol/L' },
  ] },
  // Creatinine only: eGFR is calculated from it, and urea's unit is ambiguous on the form (see SEED_SPECS).
  { id: 'renal', panelId: 'eucr', testName: 'Renal function (creatinine)', dateField: 'renalDate', rows: [
    { field: 'creatinine', key: 'creatinine', name: 'Creatinine', unit: f => (f.creatinineUnit === 'µmol/L' ? 'umol/L' : 'mg/dL') },
  ] },
  { id: 'coag', panelId: 'coag', testName: 'Clotting (PT / INR / aPTT)', dateField: 'coagDate', rows: [
    { field: 'pt', key: 'pt', name: 'Prothrombin time', unit: () => 's' },
    { field: 'inr', key: 'inr', name: 'INR' },
    { field: 'aptt', key: 'aptt', name: 'aPTT', unit: () => 's' },
  ] },
  { id: 'lft', panelId: 'lft', testName: 'Liver function tests (LFT)', dateField: 'lftsDate', rows: [
    { field: 'alt', key: 'alt', name: 'ALT', unit: () => 'U/L' },
    { field: 'ast', key: 'ast', name: 'AST', unit: () => 'U/L' },
    { field: 'alp', key: 'alp', name: 'ALP', unit: () => 'U/L' },
    { field: 'albumin', key: 'albumin', name: 'Albumin', unit: () => 'g/dL' },
    { field: 'tbili', key: 'bilirubinTotal', name: 'Total bilirubin', unit: () => 'mg/dL' },
  ] },
  { id: 'urinalysis', panelId: 'urinalysis', testName: 'Urinalysis (dipstick)', dateField: 'urinalysisDate', rows: [
    { field: 'urineProtein', key: 'u_protein', name: 'Protein' },
    { field: 'urineGlucose', key: 'u_glucose', name: 'Glucose' },
    { field: 'urineKetones', key: 'u_ketones', name: 'Ketones' },
    { field: 'urineBlood', key: 'u_blood', name: 'Blood' },
    { field: 'urineLeukocytes', key: 'u_leucocytes', name: 'Leucocytes' },
    { field: 'urineNitrites', key: 'u_nitrite', name: 'Nitrite' },
  ] },
  { id: 'hiv', testName: 'HIV 1&2 screening', dateField: 'hivDate', rows: [{ field: 'hiv', name: 'HIV 1&2 screening' }] },
  { id: 'hbsag', testName: 'Hepatitis B (HBsAg)', dateField: 'hepatitisBDate', rows: [{ field: 'hepatitisB', name: 'HBsAg' }] },
  { id: 'hcv', testName: 'Hepatitis C (Anti-HCV)', dateField: 'hepatitisCDate', rows: [{ field: 'hepatitisC', name: 'Anti-HCV' }] },
  { id: 'bloodgroup', testName: 'Blood group', dateField: 'bloodGroupDate', rows: [{ field: 'bloodGroup', name: 'Blood group (ABO / Rh)' }] },
];

/** A yyyy-MM-dd date field as a time: today → now; another day → midday that day; empty → now. */
export function dateOfField(day: string | undefined, now: Date): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((day || '').trim());
  if (!m) return now;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
  if (format(d, 'yyyy-MM-dd') === format(now, 'yyyy-MM-dd')) return now;
  return d.getTime() > now.getTime() ? now : d;
}

/**
 * The surgeon's own results (typed, changed or scanned; not seeded values left
 * as they were), grouped as investigations to save. Empty groups are left out.
 */
export function recordGroupsFromResults(values: Fields, marks: SeedMarks | undefined, now: Date): RecordGroup[] {
  const out: RecordGroup[] = [];
  for (const g of GROUPS) {
    const rows: EntryRow[] = [];
    const fields: string[] = [];
    for (const r of g.rows) {
      const v = String(values[r.field] ?? '').trim();
      if (!v || isSeeded(r.field, values, marks)) continue;
      rows.push({ ...(r.key ? { key: r.key } : {}), name: r.name, value: v, ...(r.unit?.(values) ? { unit: r.unit(values) } : {}) });
      fields.push(r.field);
    }
    if (!rows.length) continue;
    out.push({ id: g.id, ...(g.panelId ? { panelId: g.panelId } : {}), testName: g.testName, rows, at: dateOfField(values[g.dateField], now), fields });
  }
  return out;
}

/** What identifies a group's content, so an unchanged group is not saved twice. */
export const groupFingerprint = (g: RecordGroup) => JSON.stringify([g.rows.map(r => [r.key ?? r.name, r.value, r.unit ?? '']), g.at.toISOString().slice(0, 10)]);

// ── Step 1: Caprini, ASA and comorbidities from the record ────────────────

/** Workflow Caprini labels → what they are called in other risk records (clerking keys, registration labels). */
const CAPRINI_MATCH: Array<{ label: string; re: RegExp; acute?: boolean }> = [
  { label: 'BMI > 25', re: /bmi|obes/i },
  { label: 'Swollen legs', re: /swollen ?legs|leg swelling|o?edema/i },
  { label: 'Varicose veins', re: /varicose/i },
  { label: 'History of DVT/PE', re: /^(?!.*family).*(dvt|vte|pulmonary embol|\bpe\b|thromboembol)/i },
  { label: 'Family history of VTE', re: /family/i },
  { label: 'Oral contraceptives/HRT', re: /\bocp\b|contracept|\bhrt\b|oestrogen|estrogen/i },
  { label: 'Malignancy', re: /malignan|cancer/i },
  // Time-limited items: only from an assessment of the last CAPRINI_ACUTE_DAYS.
  { label: 'Pregnancy/postpartum', re: /pregnan|postpartum/i, acute: true },
  { label: 'Sepsis (< 1 month)', re: /sepsis/i, acute: true },
  { label: 'Bed rest > 72 hours', re: /bed ?rest|bedridden|confined to bed|bed-?bound/i, acute: true },
  { label: 'Central venous access', re: /central/i, acute: true },
  { label: 'Stroke (< 1 month)', re: /stroke/i, acute: true },
  { label: 'Multiple trauma (< 1 month)', re: /trauma/i, acute: true },
];
export const CAPRINI_ACUTE_DAYS = 30;

const truthy = (v: unknown) => v === true || v === 1 || (typeof v === 'string' && /^(true|yes|1)$/i.test(v.trim()));

export interface CapriniPrefillResult {
  ticks: boolean[];
  /** Why each prefilled item is ticked, by index. */
  reasons: Record<number, string>;
}

/**
 * Caprini ticks from the record, for a form with no ticks yet. `labels` are
 * the workflow's items in order. This operation's own saved assessment is
 * restored exactly; otherwise the latest assessment's items are matched by
 * name (time-limited ones only when it is recent), age from the date of
 * birth, and BMI over 25 from the latest measured BMI.
 */
export function capriniPrefill(
  labels: string[], risk: RiskPoint | null | undefined,
  opts: { now: Date; ageYears?: number | null; bmi?: Sourced<number> | null; surgeryId?: string | null },
): CapriniPrefillResult {
  const ticks = labels.map(() => false);
  const reasons: Record<number, string> = {};
  const tick = (label: string, why: string) => {
    const i = labels.indexOf(label);
    if (i >= 0 && !ticks[i]) { ticks[i] = true; reasons[i] = why; }
  };
  const age = opts.ageYears;
  if (age != null && Number.isFinite(age)) {
    if (age >= 75) tick('Age 75+', `Age ${age} (date of birth)`);
    else if (age >= 61) tick('Age 61-74', `Age ${age} (date of birth)`);
    else if (age >= 41) tick('Age 41-60', `Age ${age} (date of birth)`);
  }
  if (risk?.inputs) {
    const when = shortDate(risk.at);
    const own = !!opts.surgeryId && risk.surgeryId === opts.surgeryId;
    const recent = opts.now.getTime() - new Date(risk.at).getTime() <= CAPRINI_ACUTE_DAYS * DAY;
    const keys = Object.entries(risk.inputs).filter(([, v]) => truthy(v)).map(([k]) => k);
    for (const k of keys) {
      if (own && labels.includes(k)) { if (!/^Age /.test(k)) tick(k, `This operation's saved assessment (${when})`); continue; }
      for (const m of CAPRINI_MATCH) {
        if (!m.re.test(k) || (m.acute && !recent)) continue;
        tick(m.label, `Caprini assessment, ${when}`);
        break;
      }
    }
  }
  if (opts.bmi && opts.bmi.value > 25) tick('BMI > 25', `BMI ${opts.bmi.value}${opts.bmi.at ? ` (${shortDate(opts.bmi.at)})` : ''}`);
  return { ticks, reasons };
}

/** The engine's conditions → the workflow's comorbidity chips (only chips the workflow offers). */
const CONDITION_TO_CATEGORY: Partial<Record<ConditionId, ComorbidityCategory>> = {
  hypertension: 'hypertension', diabetes: 'diabetes', asthma: 'asthma', sickleCell: 'sickle_cell', bleedingDisorder: 'bleeding_disorder',
};

/**
 * Comorbidity chips the record supports: the registration comorbidities,
 * chronic conditions, live problem list, the prescribing safety check and the
 * genotype, read through the fitness engine's condition patterns (one set of
 * patterns). `offered`: the chips the form shows.
 */
export function comorbidityPrefill(
  patient: Patient, comorbidities: ComorbidityFact[], offered: ComorbidityCategory[],
): Array<{ category: ComorbidityCategory; evidence: string }> {
  const diagnoses = comorbidities.filter(c => c.source === 'Problem list').map(c => c.label);
  const found = conditionsFromRecord({ patient, diagnoses, facts: [] });
  const out: Array<{ category: ComorbidityCategory; evidence: string }> = [];
  for (const [id, fact] of Object.entries(found) as [ConditionId, { present?: boolean; evidence?: string } | undefined][]) {
    const cat = CONDITION_TO_CATEGORY[id];
    if (!cat || !fact?.present || !offered.includes(cat) || out.some(o => o.category === cat)) continue;
    out.push({ category: cat, evidence: fact.evidence || 'Patient record' });
  }
  return out;
}
