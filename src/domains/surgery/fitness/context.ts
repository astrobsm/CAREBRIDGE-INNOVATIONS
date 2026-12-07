/**
 * What every domain rule needs, worked out once from the inputs: age band,
 * medicine classes, kidney function, BMI, and each value with its staleness.
 * Also the lab dictionary for the sheet (label, unit, staleness window). Pure.
 */
import { calculateBMI } from '../../calculators/engine/calculationEngine';
import { ageBandOf, AGE_BAND_LABEL, isChild, isOlder, yearsOf, type AgeBand } from './ageBands';
import { ageInDays, renalFunction, type RenalCalc } from './calculators';
import { classifyMeds, hasAnticoagulant, type ClassifiedMeds } from './medicines';
import type { ConditionId, Datum, DomainResult, FitnessInputs, LabKey, Level, MissingPrompt } from './types';
import type { AnalyteId } from '../../../utils/units';

export interface LabMeta { label: string; unit: string; staleDays: number; staleDaysOnAnticoagulant?: number }

/**
 * Staleness windows (days). A practice convention (citation 'localStaleness'),
 * anchored where a guideline gives one: HbA1c 3 months and ECG 12 months
 * (NICE NG45), viral load 6 months and CD4 12 months (NYSDOH). On an
 * anticoagulant the INR / clotting must be from the day before or the day of
 * surgery, so the window shrinks to 1 day. Routine bloods (FBC, clotting,
 * U&E) are 14 days: practice decision, 5 Dec 2026.
 */
export const LAB_META: Record<LabKey, LabMeta> = {
  hb: { label: 'Haemoglobin', unit: 'g/dL', staleDays: 14, staleDaysOnAnticoagulant: 7 },
  plt: { label: 'Platelets', unit: '×10⁹/L', staleDays: 14, staleDaysOnAnticoagulant: 7 },
  wbc: { label: 'White cells', unit: '×10⁹/L', staleDays: 14 },
  lymph: { label: 'Lymphocytes', unit: '×10⁹/L', staleDays: 14 },
  retic: { label: 'Reticulocytes', unit: '%', staleDays: 14 },
  hbsPercent: { label: 'HbS', unit: '%', staleDays: 14 },
  pt: { label: 'Prothrombin time', unit: 's', staleDays: 14, staleDaysOnAnticoagulant: 1 },
  ptControl: { label: 'PT control', unit: 's', staleDays: 14, staleDaysOnAnticoagulant: 1 },
  inr: { label: 'INR', unit: '', staleDays: 14, staleDaysOnAnticoagulant: 1 },
  aptt: { label: 'APTT', unit: 's', staleDays: 14, staleDaysOnAnticoagulant: 1 },
  apttControl: { label: 'APTT control', unit: 's', staleDays: 14, staleDaysOnAnticoagulant: 1 },
  apttRatio: { label: 'APTT ratio', unit: '', staleDays: 14, staleDaysOnAnticoagulant: 1 },
  fibrinogen: { label: 'Fibrinogen', unit: 'g/L', staleDays: 14, staleDaysOnAnticoagulant: 7 },
  ddimer: { label: 'D-dimer', unit: 'mg/L FEU', staleDays: 2 },
  bleedingTime: { label: 'Bleeding time', unit: 'min', staleDays: 90 },
  creatinine: { label: 'Creatinine', unit: 'µmol/L', staleDays: 14, staleDaysOnAnticoagulant: 7 },
  urea: { label: 'Urea', unit: 'mmol/L', staleDays: 14 },
  na: { label: 'Sodium', unit: 'mmol/L', staleDays: 14 },
  k: { label: 'Potassium', unit: 'mmol/L', staleDays: 14 },
  magnesium: { label: 'Magnesium', unit: 'mmol/L', staleDays: 14 },
  phosphate: { label: 'Phosphate', unit: 'mmol/L', staleDays: 14 },
  calcium: { label: 'Calcium', unit: 'mmol/L', staleDays: 14 },
  hco3: { label: 'Bicarbonate', unit: 'mmol/L', staleDays: 14 },
  glucose: { label: 'Glucose', unit: 'mmol/L', staleDays: 1 },
  hba1c: { label: 'HbA1c', unit: '%', staleDays: 90 },
  albumin: { label: 'Albumin', unit: 'g/L', staleDays: 30 },
  prealbumin: { label: 'Prealbumin', unit: 'mg/L', staleDays: 14 },
  totalProtein: { label: 'Total protein', unit: 'g/L', staleDays: 30 },
  crp: { label: 'CRP', unit: 'mg/L', staleDays: 7 },
  ferritin: { label: 'Ferritin', unit: 'µg/L', staleDays: 90 },
  tsat: { label: 'Transferrin saturation', unit: '%', staleDays: 90 },
  zinc: { label: 'Zinc', unit: 'mcg/dL', staleDays: 180 },
  vitaminD: { label: 'Vitamin D', unit: 'ng/mL', staleDays: 365 },
  b12: { label: 'Vitamin B12', unit: 'ng/L', staleDays: 365 },
  folate: { label: 'Folate', unit: 'µg/L', staleDays: 365 },
  bilirubin: { label: 'Bilirubin', unit: 'µmol/L', staleDays: 30 },
  alt: { label: 'ALT', unit: 'U/L', staleDays: 30 },
  tc: { label: 'Total cholesterol', unit: 'mmol/L', staleDays: 365 },
  ldl: { label: 'LDL-C', unit: 'mmol/L', staleDays: 365 },
  hdl: { label: 'HDL-C', unit: 'mmol/L', staleDays: 365 },
  tg: { label: 'Triglycerides', unit: 'mmol/L', staleDays: 365 },
  nonHdl: { label: 'Non-HDL-C', unit: 'mmol/L', staleDays: 365 },
  cd4: { label: 'CD4', unit: 'cells/µL', staleDays: 365 },
  viralLoad: { label: 'Viral load', unit: 'copies/mL', staleDays: 180 },
  bnp: { label: 'BNP', unit: 'pg/mL', staleDays: 90 },
  ntprobnp: { label: 'NT-proBNP', unit: 'pg/mL', staleDays: 90 },
  troponin: { label: 'Troponin', unit: 'ng/L', staleDays: 7 },
};


/** Sheet results that have more than one common unit (src/utils/units). Each one's LAB_META unit is the analyte's canonical unit. */
export const LAB_ANALYTE: Partial<Record<LabKey, AnalyteId>> = {
  hb: 'hb', creatinine: 'creatinine', urea: 'urea', glucose: 'glucose', albumin: 'albumin', totalProtein: 'totalProtein',
  bilirubin: 'bilirubin', calcium: 'calcium', magnesium: 'magnesium', phosphate: 'phosphate',
  tc: 'cholesterol', ldl: 'cholesterol', hdl: 'cholesterol', nonHdl: 'cholesterol', tg: 'triglyceride',
};

export const VITAL_STALE_DAYS = 2;
export const WEIGHT_STALE_DAYS_ADULT = 90;
export const WEIGHT_STALE_DAYS_CHILD = 30;
export const ECG_STALE_DAYS = 365;
export const DOPPLER_STALE_DAYS = 180;

export interface Ctx {
  i: FitnessInputs;
  now: string;
  band: AgeBand;
  bandLabel: string;
  ageYears: number | null;
  child: boolean;
  older: boolean;
  meds: ClassifiedMeds;
  onAnticoagulant: boolean;
  renal: RenalCalc;
  bmi: number | null;
  weightKg: number | null;
  heightCm: number | null;
  urgent: boolean;
  has: (id: ConditionId) => boolean;
  /** A lab value only if present and not stale (stale values are still shown, and flagged). */
  lab: (k: LabKey) => number | null;
  labDatum: (k: LabKey) => Datum | null;
  isStale: (k: LabKey) => boolean;
  age: (k: LabKey) => number | null;
}

export function staleWindow(k: LabKey, onAnticoagulant: boolean): number {
  const m = LAB_META[k];
  return onAnticoagulant && m.staleDaysOnAnticoagulant != null ? m.staleDaysOnAnticoagulant : m.staleDays;
}

export function buildCtx(i: FitnessInputs): Ctx {
  const band = ageBandOf(i.patient.ageDays);
  const ageYears = yearsOf(i.patient.ageDays);
  const meds = classifyMeds(i.medications.map(m => m.name));
  const onAnticoagulant = hasAnticoagulant(meds);
  const weightKg = i.patient.weightKg?.value ?? null;
  const heightCm = i.patient.heightCm?.value ?? null;
  const age = (k: LabKey) => ageInDays(i.labs[k]?.at, i.now);
  const isStale = (k: LabKey) => {
    const d = i.labs[k];
    if (!d) return false;
    if (d.source === 'clinician' && !d.at) return false;
    const a = age(k);
    return a == null ? true : a > staleWindow(k, onAnticoagulant);
  };
  const labDatum = (k: LabKey) => i.labs[k] ?? null;
  const lab = (k: LabKey) => {
    const d = i.labs[k];
    if (!d || !Number.isFinite(d.value)) return null;
    return d.value;
  };
  const renal = renalFunction({ ageYears: ageYears == null ? null : ageYears, sex: i.patient.sex, creatinineUmolL: lab('creatinine'), heightCm, weightKg });
  return {
    i, now: i.now, band, bandLabel: AGE_BAND_LABEL[band], ageYears: ageYears == null ? null : Math.floor(ageYears * 10) / 10,
    child: isChild(band), older: isOlder(band), meds, onAnticoagulant, renal,
    bmi: weightKg && heightCm && !isChild(band) ? calculateBMI(weightKg, heightCm) : null,
    weightKg, heightCm,
    urgent: i.procedure.urgency === 'urgent' || i.procedure.urgency === 'emergency' || !!i.procedure.sourceControl,
    has: (id) => i.conditions[id]?.present === true,
    lab, labDatum, isStale, age,
  };
}

// ── Domain-building helpers ──────────────────────────────────────────────

export class DomainBuilder {
  r: DomainResult;
  constructor(id: DomainResult['id'], title: string, ageBand: string, applicable = true) {
    this.r = { id, title, level: 'info', findings: [], recommendations: [], explanation: [], cites: [], missing: [], ageBand, notValidated: [], monitoring: [], applicable };
  }
  find(level: Level, text: string, cites: string[] = [], deferrable = true) {
    this.r.findings.push({ text, level, cites, deferrable });
    for (const c of cites) if (!this.r.cites.includes(c)) this.r.cites.push(c);
    return this;
  }
  rec(text: string, cites: string[] = []) {
    if (!this.r.recommendations.includes(text)) this.r.recommendations.push(text);
    for (const c of cites) if (!this.r.cites.includes(c)) this.r.cites.push(c);
    return this;
  }
  why(text: string) { this.r.explanation.push(text); return this; }
  miss(m: MissingPrompt) { if (!this.r.missing.some(x => x.key === m.key)) this.r.missing.push(m); return this; }
  mon(text: string) { if (!this.r.monitoring!.includes(text)) this.r.monitoring!.push(text); return this; }
  notValid(text: string) { this.r.notValidated.push(text); return this; }
  value(v: string, grade?: string) { this.r.value = v; if (grade) this.r.grade = grade; return this; }
  done(): DomainResult {
    const rank: Record<Level, number> = { info: 0, precaution: 1, optimise: 2, postpone: 3 };
    this.r.level = this.r.findings.reduce<Level>((a, f) => (rank[f.level] > rank[a] ? f.level : a), 'info');
    return this.r;
  }
}

export const fmt = (n: number | null | undefined, dp = 1) => (n == null || !Number.isFinite(n) ? '—' : String(Math.round(n * 10 ** dp) / 10 ** dp));

/** "Hb 9.1 g/dL (12 Nov, 23 days ago)" for the explanation lines. */
export function describe(c: Ctx, k: LabKey): string {
  const d = c.labDatum(k);
  if (!d) return `${LAB_META[k].label}: not available`;
  const a = c.age(k);
  const when = d.at ? `${d.at.slice(0, 10)}${a != null ? `, ${a} day${a === 1 ? '' : 's'} ago` : ''}` : 'date not recorded';
  const src = d.source === 'clinician' ? 'entered by clinician' : d.sourceLabel ?? 'record';
  return `${LAB_META[k].label} ${fmt(d.value, 2)} ${d.unit ?? LAB_META[k].unit} (${when}; ${src})${c.isStale(k) ? ' — STALE' : ''}`;
}

export const missingLab = (k: LabKey, why: string): MissingPrompt => ({ key: `lab:${k}`, label: LAB_META[k].label, why });

/** NICE NG45 test indications: is this test needed for this grade / ASA? */
export function ng45Needs(test: 'fbc' | 'renal' | 'ecg', grade: string, asa: number, ctx: { age: number | null; cardiorenal: boolean; diabetes: boolean; akiRisk: boolean }): 'yes' | 'consider' | 'no' {
  const major = grade === 'major' || grade === 'complex';
  if (test === 'fbc') return major ? 'yes' : grade === 'intermediate' && asa >= 3 && ctx.cardiorenal ? 'consider' : 'no';
  if (test === 'renal') {
    if (major) return asa >= 2 ? 'yes' : ctx.akiRisk ? 'consider' : 'no';
    if (grade === 'intermediate') return asa >= 3 ? 'yes' : asa === 2 && ctx.akiRisk ? 'consider' : 'no';
    return asa >= 3 && ctx.akiRisk ? 'consider' : 'no';
  }
  if (major) return asa >= 2 ? 'yes' : (ctx.age ?? 0) > 65 ? 'consider' : 'no';
  if (grade === 'intermediate') return asa >= 3 ? 'yes' : asa === 2 && (ctx.cardiorenal || ctx.diabetes) ? 'consider' : 'no';
  return asa >= 3 ? 'consider' : 'no';
}
