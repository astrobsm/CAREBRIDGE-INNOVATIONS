/**
 * The patient's record → the engine's inputs. Pure (gather.ts does the reads).
 *
 * Every value carries its date and where it came from, so the sheet can show
 * "Hb 9.8 g/dL · 12 Nov · Lab result · 23 days ago" and flag it as stale. The
 * clinician's own entries (overrides) are kept apart and laid on top, so a
 * re-read of the record never loses them and the saved assessment shows which
 * figures the clinician supplied.
 *
 * Results are read through the results module's series (one analyte
 * dictionary, canonical units: "Hemoglobin", "Hb" and "Haemoglobin" are one
 * series; mg/dL creatinine becomes µmol/L; D-dimer in DDU becomes FEU).
 */
import type { Investigation, Patient, Surgery, VitalSigns } from '../../../types';
import { allSeries, buildSeries } from '../../results/series';
import { mentionIn } from '../../clinical/scribe/clinicalFacts';
import { LAB_META } from './context';
import { classifyMeds } from './medicines';
import { deriveProcedure } from './procedure';
import { normaliseGenotype } from './domainsSpecial';
import { DAY_MS } from './calculators';
import type { ConditionFact, ConditionId, Datum, EcgReading, FitnessInputs, LabKey, ProcedurePlan, VitalKey } from './types';

export interface RecordBundle {
  patient: Patient;
  now: Date;
  /** Investigations plus lab requests' results (labRequestsAsInvestigations). */
  investigations: Investigation[];
  /** Newest first. */
  vitals: VitalSigns[];
  medications: string[];
  /** Problem-list labels, working diagnoses, admission diagnoses. */
  diagnoses: string[];
  /** Conditions found in the clerking by the scribe (buildClinicalFacts). */
  facts?: { id: string; label: string; presence: 'present' | 'absent'; evidence: string }[];
  surgery?: Partial<Surgery> | null;
}

/** Laboratory names that are ratios of other analytes and must not be read as the analyte itself. */
const RATIO_NAME = /ratio|\/\s*hdl|tc\s*:\s*hdl|chol\s*:\s*hdl/i;
const RATIO_ALLOWED = /aptt|inr|normali[sz]ed|international/i;

const SERIES_TO_LAB: Record<string, LabKey> = { bilirubinTotal: 'bilirubin' };

function cleanInvestigations(invs: Investigation[]): Investigation[] {
  return invs.map(inv => ({
    ...inv,
    results: (inv.results ?? []).filter(r => {
      const name = `${r.parameter ?? ''} ${r.parameterName ?? ''}`;
      return !(RATIO_NAME.test(name) && !RATIO_ALLOWED.test(name));
    }),
  }));
}

const iso = (t: number) => new Date(t).toISOString();

/** Latest value per analyte, the creatinine baseline, and an ECG from machine measurements. */
export function labsFromRecord(investigations: Investigation[], sex: 'male' | 'female' | undefined, now: Date) {
  const series = allSeries(buildSeries(cleanInvestigations(investigations), { sex }));
  const labs: FitnessInputs['labs'] = {};
  let creatinineBaseline: Datum | null = null;
  const ecgPoints: Partial<Record<'rate' | 'prMs' | 'qrsMs' | 'qtMs' | 'qtcMs', { v: number; t: number }>> = {};
  const ECG_KEY: Record<string, keyof typeof ecgPoints> = { ecgRate: 'rate', ecgPr: 'prMs', ecgQrs: 'qrsMs', ecgQt: 'qtMs', ecgQtc: 'qtcMs' };
  for (const s of series) {
    const last = s.points[s.points.length - 1];
    if (!last || last.t > now.getTime() + DAY_MS) continue;
    if (ECG_KEY[s.key]) { ecgPoints[ECG_KEY[s.key]] = { v: last.value, t: last.t }; continue; }
    let key = (SERIES_TO_LAB[s.key] ?? s.key) as LabKey;
    if (s.key.startsWith('x:')) {
      const n = s.key.slice(2);
      if (/control/.test(n) && /\b(pt|prothrombin)\b/.test(n)) key = 'ptControl';
      else if (/control/.test(n) && /aptt|ptt|kaolin|partial thromboplastin/.test(n)) key = 'apttControl';
      else continue;
    }
    if (!LAB_META[key]) continue;
    labs[key] = { value: last.value, unit: LAB_META[key].unit || undefined, at: last.at, source: 'record', sourceLabel: 'Lab result' };
    if (key === 'creatinine' && s.points.length > 1) {
      const earlier = s.points.slice(0, -1).filter(p => last.t - p.t <= 365 * DAY_MS);
      if (earlier.length) {
        const low = earlier.reduce((a, p) => (p.value < a.value ? p : a));
        creatinineBaseline = { value: low.value, unit: 'µmol/L', at: low.at, source: 'record', sourceLabel: 'Lowest creatinine in the previous 12 months' };
      }
    }
  }
  let ecg: EcgReading | null = null;
  const times = Object.values(ecgPoints).map(p => p!.t);
  if (times.length) {
    const t = Math.max(...times);
    ecg = { origin: 'machine', at: iso(t), machineText: 'Measurements recorded with the results' };
    for (const [k, p] of Object.entries(ecgPoints)) if (p && t - p.t < DAY_MS) (ecg as unknown as Record<string, number>)[k] = p.v;
  }
  return { labs, creatinineBaseline, ecg };
}

export function vitalsFromRecord(vitals: VitalSigns[]) {
  const out: FitnessInputs['vitals'] = {};
  let weightKg: Datum | null = null;
  let heightCm: Datum | null = null;
  const put = (k: VitalKey, v: number | undefined | null, at: string) => {
    if (out[k] || v == null || !Number.isFinite(v) || v <= 0) return;
    out[k] = { value: v, at, source: 'record', sourceLabel: 'Vital signs' };
  };
  for (const v of vitals) {
    const at = new Date(v.recordedAt).toISOString();
    if (!out.sbp && (v.bloodPressureSystolic ?? 0) > 0 && (v.bloodPressureDiastolic ?? 0) > 0) { put('sbp', v.bloodPressureSystolic, at); put('dbp', v.bloodPressureDiastolic, at); }
    put('hr', v.pulse || v.heartRate, at);
    put('rr', v.respiratoryRate, at);
    put('spo2', v.oxygenSaturation, at);
    put('temp', v.temperature, at);
    if (!weightKg && v.weight && v.weight > 0) weightKg = { value: v.weight, unit: 'kg', at, source: 'record', sourceLabel: 'Vital signs' };
    if (!heightCm && v.height && v.height > 0) heightCm = { value: v.height, unit: 'cm', at, source: 'record', sourceLabel: 'Vital signs' };
  }
  return { vitals: out, weightKg, heightCm };
}

/** Patterns for the engine's conditions, read from the problem list, diagnoses and chronic conditions. */
const CONDITION_PATTERNS: Partial<Record<ConditionId, RegExp[]>> = {
  diabetes: [/\bdiabet(es|ic)\b/i, /\b(T1DM|T2DM|DM)\b/],
  insulinTreated: [/\binsulin[- ]treated\b/i, /\bon insulin\b/i, /\bT1DM\b/, /\btype 1 diabetes\b/i],
  hypertension: [/\bhypertensi(on|ve)\b/i, /\bHTN\b/],
  ihd: [/\bischa?emic heart\b/i, /\b(IHD|CAD|ACS)\b/, /\bangina\b/i, /\bmyocardial infarct/i, /\bcoronary\b/i],
  heartFailure: [/\bheart failure\b/i, /\b(CCF|CHF|HFrEF|HFpEF)\b/, /\bcardiomyopathy\b/i],
  cerebrovascular: [/\bstroke\b/i, /\bCVA\b/, /\bTIA\b/, /\btransient isch/i],
  ckd: [/\bchronic kidney disease\b/i, /\bCKD\b/, /\bchronic renal\b/i, /\bESRD\b/, /\bESKD\b/],
  dialysis: [/\bdialysis\b/i, /\bhaemodialysis|hemodialysis\b/i, /\bESRD on\b/i],
  liverDisease: [/\bliver disease\b/i, /\bhepatitis\b/i, /\bcirrhosis\b/i],
  cirrhosis: [/\bcirrhosis\b/i],
  copd: [/\bCOPD\b/, /\bchronic obstructive\b/i],
  asthma: [/\basthma\b/i],
  osa: [/\bsleep apno?ea\b/i, /\bOSA\b/],
  smoker: [/\b(current )?smoker\b/i, /\bsmokes\b/i],
  alcoholExcess: [/\balcohol (excess|misuse|dependence|abuse)\b/i],
  pad: [/\bperipheral arter(ial|y) disease\b/i, /\bPAD\b/, /\bPVD\b/, /\bclaudication\b/i, /\bcritical limb\b/i],
  diabeticFoot: [/\bdiabetic foot\b/i],
  footUlcer: [/\bfoot ulcer\b/i, /\bplantar ulcer\b/i],
  activeInfection: [/\binfected\b/i, /\babscess\b/i, /\bcellulitis\b/i, /\bnecrotising\b/i, /\bosteomyelitis\b/i, /\bgangren/i],
  sepsis: [/\bsepsis\b/i, /\bseptic\b/i],
  malignancy: [/\bcarcinoma\b/i, /\bmalignan(t|cy)\b/i, /\bcancer\b/i, /\bmelanoma\b/i, /\bsarcoma\b/i, /\blymphoma\b/i, /\bmarjolin\b/i],
  previousVte: [/\bDVT\b/, /\bdeep vein thrombosis\b/i, /\bpulmonary embol/i, /\bVTE\b/],
  thrombophilia: [/\bthrombophilia\b/i, /\bfactor V Leiden\b/i, /\bantiphospholipid\b/i],
  varicoseVeins: [/\bvaricose\b/i],
  hiv: [/\bHIV\b/, /\bRVD\b/, /\bretroviral (disease|infection)\b/i],
  activeTb: [/\b(active|pulmonary) (TB|tuberculosis)\b/i, /\bPTB\b/, /\bon anti-?TB\b/i],
  hepB: [/\bhepatitis B\b/i, /\bHBV\b/, /\bHBsAg positive\b/i],
  hepC: [/\bhepatitis C\b/i, /\bHCV\b/],
  sickleCell: [/\bsickle[- ]?cell (disease|anaemia|anemia)\b/i, /\bHb ?S[SC]\b/, /\bSCD\b/],
  g6pd: [/\bG6PD\b/i],
  bleedingDisorder: [/\bhaemophilia|hemophilia\b/i, /\bvon Willebrand\b/i, /\bbleeding disorder\b/i],
  steroidUse: [/\blong[- ]term steroid/i, /\bon (prednisolone|steroids)\b/i],
  immunosuppressed: [/\bimmunosuppress/i, /\btransplant\b/i],
  dementia: [/\bdementia\b/i, /\balzheimer/i, /\bcognitive impairment\b/i],
  falls: [/\bfalls?\b/i],
  congenitalHeart: [/\bcongenital heart\b/i, /\b(VSD|ASD|PDA|tetralogy|TOF)\b/],
  prematurity: [/\bpremature\b/i, /\bpreterm\b/i, /\bex-?prem/i],
  epilepsy: [/\bepilep(sy|tic)\b/i, /\bseizure disorder\b/i],
  severeValve: [/\b(aortic|mitral) (stenosis|regurgitation)\b/i, /\bvalv(e|ular) (disease|replacement)\b/i],
  arrhythmia: [/\batrial fibrillation\b/i, /\bAF\b/, /\barrhythmi/i, /\bpacemaker\b/i],
  pulmonaryHypertension: [/\bpulmonary hypertension\b/i],
  malnutrition: [/\bmalnutrition\b/i, /\bmalnourished\b/i, /\bcachexi/i, /\bkwashiorkor|marasmus\b/i],
  pressureInjury: [/\bpressure (ulcer|sore|injur)/i, /\bdecubit/i],
  lowerLimbWound: [/\b(leg|foot|ankle|lower limb|shin|heel) (ulcer|wound)\b/i, /\bvenous ulcer\b/i],
  obesity: [/\bobes(e|ity)\b/i],
};

/** The scribe's clerking facts (its own ids) → the engine's conditions. */
const FACT_TO_CONDITION: Record<string, ConditionId> = {
  diabetes: 'diabetes', hypertension: 'hypertension', sickle_cell: 'sickleCell', hiv: 'hiv', tb: 'activeTb', liver_disease: 'liverDisease',
  heart_disease: 'heartFailure', stroke: 'cerebrovascular', ckd: 'ckd', epilepsy: 'epilepsy', cancer: 'malignancy', thromboembolism: 'previousVte',
  peripheral_arterial: 'pad', immunosuppression: 'immunosuppressed', obesity: 'obesity', pressure_injury: 'pressureInjury', sepsis: 'sepsis',
  wound_infection: 'activeInfection', osteomyelitis: 'activeInfection', malnutrition: 'malnutrition',
};

const SAFETY_TO_CONDITION: Partial<Record<string, ConditionId>> = {
  g6pd: 'g6pd', sickle_cell: 'sickleCell', bleeding: 'bleedingDisorder', heart_failure: 'heartFailure', ihd: 'ihd', hypertension: 'hypertension',
  diabetes: 'diabetes', epilepsy: 'epilepsy', liver: 'liverDisease', renal: 'ckd', asthma: 'asthma',
};

export function conditionsFromRecord(b: Pick<RecordBundle, 'patient' | 'diagnoses' | 'facts'>): FitnessInputs['conditions'] {
  const out: FitnessInputs['conditions'] = {};
  const set = (id: ConditionId, f: ConditionFact) => { if (!out[id]) out[id] = f; };
  const p = b.patient;
  const sources: { text: string; label: string }[] = [
    ...(p.chronicConditions ?? []).map(t => ({ text: t, label: 'Chronic conditions' })),
    ...(p.comorbidities ?? []).map(c => ({ text: `${c.condition}${c.notes ? ` ${c.notes}` : ''}`, label: 'Comorbidities' })),
    ...b.diagnoses.map(t => ({ text: t, label: 'Diagnosis / problem list' })),
  ];
  for (const s of sources) {
    for (const [id, pats] of Object.entries(CONDITION_PATTERNS) as [ConditionId, RegExp[]][]) {
      if (mentionIn(s.text, pats) === 'present') set(id, { present: true, source: 'record', evidence: `${s.label}: ${s.text.slice(0, 80)}` });
    }
  }
  for (const f of b.facts ?? []) {
    const id = FACT_TO_CONDITION[f.id];
    if (id && f.presence === 'present') set(id, { present: true, source: 'record', evidence: `${f.evidence}: ${f.label}` });
  }
  const answers = p.prescribingSafety?.answers ?? {};
  for (const [item, ans] of Object.entries(answers)) {
    const id = SAFETY_TO_CONDITION[item];
    if (id && ans?.answer === 'yes') set(id, { present: true, source: 'record', evidence: 'Prescribing safety profile' });
  }
  const g = normaliseGenotype(p.genotype);
  if (g === 'SS' || g === 'SC' || g === 'SB0' || g === 'SB+') set('sickleCell', { present: true, source: 'record', evidence: `Genotype Hb${p.genotype}` });
  if (out.dialysis) set('ckd', { present: true, source: 'record', evidence: out.dialysis.evidence });
  if (out.cirrhosis) set('liverDisease', { present: true, source: 'record', evidence: out.cirrhosis.evidence });
  return out;
}

export function ageDaysOf(dob: Date | string | undefined | null, now: Date): number | null {
  if (!dob) return null;
  const t = new Date(dob).getTime();
  if (!Number.isFinite(t) || t > now.getTime()) return null;
  return Math.floor((now.getTime() - t) / DAY_MS);
}

export function procedureFromSurgery(s: Partial<Surgery> | null | undefined, fallbackName = ''): ProcedurePlan {
  const plan = deriveProcedure({ name: s?.procedureName || fallbackName, category: s?.category ?? null, type: s?.type ?? null, anaesthesia: s?.anaesthesiaType ?? null });
  return { ...plan, profileSource: s?.procedureName ? 'Surgery record' : 'Not booked — set on the sheet' };
}

/** Everything the record can tell the engine. Clinician answers start empty. */
export function buildInputsFromRecord(b: RecordBundle): FitnessInputs {
  const p = b.patient;
  const sex = p.gender === 'male' || p.gender === 'female' ? p.gender : null;
  const { labs, creatinineBaseline, ecg } = labsFromRecord(b.investigations, sex ?? undefined, b.now);
  const { vitals, weightKg, heightCm } = vitalsFromRecord(b.vitals);
  const conditions = conditionsFromRecord(b);
  const meds = classifyMeds(b.medications);
  const onArt = ['boostedPi', 'efavirenz', 'nevirapine', 'dolutegravir', 'tdf', 'cobicistat'].some(k => meds.classes.has(k as never)) || b.medications.some(m => /lamivudine|zidovudine|abacavir|emtricitabine|tenofovir|\bTLD\b|\bTLE\b/i.test(m));
  const pregnancy = p.prescribingSafety?.answers?.pregnancy?.answer;
  const factPregnant = b.facts?.some(f => f.id === 'pregnancy' && f.presence === 'present');
  const allergyItems = Object.entries(p.prescribingSafety?.answers ?? {}).filter(([k, a]) => k.startsWith('allergy_') && a?.answer === 'yes').map(([k, a]) => `${k.replace('allergy_', '').replace(/_/g, ' ')}${a?.detail ? ` (${a.detail})` : ''}`);
  return {
    now: b.now.toISOString(),
    patient: {
      ageDays: ageDaysOf(p.dateOfBirth, b.now),
      sex,
      weightKg, heightCm,
      pregnant: pregnancy === 'yes' || factPregnant ? true : pregnancy === 'no' ? false : null,
      pregnancyChecked: pregnancy === 'yes' || pregnancy === 'no' ? true : null,
    },
    procedure: procedureFromSurgery(b.surgery),
    labs,
    creatinineBaseline,
    vitals,
    conditions,
    medications: b.medications.map(name => ({ name, source: 'record' as const })),
    allergies: [...new Set([...(p.allergies ?? []).filter(a => a && !/^(nil|none|nkda|no known)/i.test(a)), ...allergyItems])],
    diagnoses: [...new Set(b.diagnoses.filter(Boolean))].slice(0, 20),
    functional: {},
    cardiac: {},
    bleeding: {},
    stopBang: {},
    sickle: p.genotype ? { genotype: { value: p.genotype, source: 'record', sourceLabel: 'Patient record (genotype)' } } : {},
    hiv: conditions.hiv ? { onArt: onArt || null, includeInAssisted: true, includeInExport: false } : { includeInAssisted: true, includeInExport: false },
    nutrition: {},
    ecg,
    doppler: null,
    foot: {},
    capriniExtras: {},
  };
}

// ── Clinician overrides ──────────────────────────────────────────────────

/**
 * What the clinician has entered or changed on the sheet. Kept apart from the
 * record so the record can be re-read; laid on top by applyOverrides.
 */
export interface FitnessOverrides {
  patient?: Partial<FitnessInputs['patient']>;
  procedure?: Partial<ProcedurePlan>;
  labs?: Partial<Record<LabKey, Datum | null>>;
  vitals?: Partial<Record<VitalKey, Datum | null>>;
  conditions?: Partial<Record<ConditionId, ConditionFact | null>>;
  medicationsAdded?: string[];
  functional?: FitnessInputs['functional'];
  cardiac?: FitnessInputs['cardiac'];
  bleeding?: FitnessInputs['bleeding'];
  stopBang?: FitnessInputs['stopBang'];
  sickle?: FitnessInputs['sickle'];
  hiv?: FitnessInputs['hiv'];
  nutrition?: FitnessInputs['nutrition'];
  ecg?: EcgReading | null;
  doppler?: FitnessInputs['doppler'];
  foot?: FitnessInputs['foot'];
  capriniExtras?: Record<string, boolean>;
  vteSigns?: boolean | null;
  /**
   * "Not available" / "Request" marks on the results, `__fs:fitness.<lab key>`
   * (investigations/fieldStatus). Saved with the overrides; the engine never
   * reads them, so a marked result stays missing.
   */
  fieldStatus?: Record<string, string>;
}

function mergeRecord<K extends string, V>(base: Partial<Record<K, V>>, over: Partial<Record<K, V | null>> | undefined): Partial<Record<K, V>> {
  const out = { ...base };
  for (const [k, v] of Object.entries(over ?? {}) as [K, V | null][]) {
    if (v === null) delete out[k]; else if (v !== undefined) out[k] = v;
  }
  return out;
}

export function applyOverrides(base: FitnessInputs, o: FitnessOverrides): FitnessInputs {
  return {
    ...base,
    patient: { ...base.patient, ...o.patient },
    procedure: { ...base.procedure, ...o.procedure },
    labs: mergeRecord(base.labs, o.labs),
    vitals: mergeRecord(base.vitals, o.vitals),
    conditions: mergeRecord(base.conditions, o.conditions),
    medications: [...base.medications, ...(o.medicationsAdded ?? []).filter(Boolean).map(name => ({ name, source: 'clinician' as const }))],
    functional: { ...base.functional, ...o.functional },
    cardiac: { ...base.cardiac, ...o.cardiac },
    bleeding: { ...base.bleeding, ...o.bleeding },
    stopBang: { ...base.stopBang, ...o.stopBang },
    sickle: { ...base.sickle, ...o.sickle },
    hiv: { ...base.hiv, ...o.hiv },
    nutrition: { ...base.nutrition, ...o.nutrition },
    ecg: o.ecg !== undefined ? o.ecg : base.ecg,
    doppler: o.doppler !== undefined ? o.doppler : base.doppler,
    foot: { ...base.foot, ...o.foot },
    capriniExtras: { ...base.capriniExtras, ...o.capriniExtras },
    vteSigns: o.vteSigns ?? base.vteSigns,
  };
}

/** A clinician's entry for a lab (value today unless a date is given). */
export const clinicianDatum = (value: number, opts: { at?: string; unit?: string } = {}): Datum => ({ value, unit: opts.unit, at: opts.at, source: 'clinician', sourceLabel: 'Entered on the fitness sheet' });

/** Lab rows for the sheet: every lab the engine reads that is present, plus the ones the domains asked for. */
export function labRowKeys(i: FitnessInputs, asked: string[]): LabKey[] {
  const keys = new Set<LabKey>(Object.keys(i.labs) as LabKey[]);
  for (const k of asked) if (k.startsWith('lab:')) { const lk = k.slice(4) as LabKey; if (LAB_META[lk]) keys.add(lk); }
  const order = Object.keys(LAB_META) as LabKey[];
  return [...keys].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}
