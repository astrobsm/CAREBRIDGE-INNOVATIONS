/**
 * Surgical Fitness Engine: the inputs it reads and the assessment it returns.
 *
 * Inputs are plain values each carrying where they came from (the record or
 * the clinician) and when, so the sheet can show the date and source of every
 * figure and flag stale ones. The engine itself is pure (engine.ts): the same
 * inputs always give the same assessment.
 */

export type DataSource = 'record' | 'clinician' | 'derived' | 'confirmed_reading';

export interface Datum<T = number> {
  value: T;
  /** Canonical unit (see labKeys.ts). */
  unit?: string;
  /** ISO date-time the value was measured. */
  at?: string;
  source: DataSource;
  /** Where in the record ("Lab result", "Vital signs", "Clerking"). */
  sourceLabel?: string;
}

// ── Patient ──────────────────────────────────────────────────────────────

export type Sex = 'male' | 'female';

export interface FitnessPatient {
  /** Age in whole days (precise for neonates and infants). */
  ageDays: number | null;
  sex: Sex | null;
  weightKg?: Datum | null;
  heightCm?: Datum | null;
  /** Ex-premature infants: gestation at birth in weeks, for post-conceptional age. */
  gestationAtBirthWeeks?: number | null;
  pregnant?: boolean | null;
  /** Pregnancy status checked (test or a documented sensitive enquiry) in a person of childbearing potential. */
  pregnancyChecked?: boolean | null;
}

// ── Procedure and anaesthesia ────────────────────────────────────────────

/** NICE NG45 surgical grade. */
export type SurgeryGrade = 'minor' | 'intermediate' | 'major' | 'complex';
/** ESC 2022 Table 5 surgical (cardiovascular) risk. */
export type CvSurgicalRisk = 'low' | 'intermediate' | 'high';
/** CHEST 2022 procedural bleeding risk. */
export type BleedingRiskClass = 'minimal' | 'low_moderate' | 'high';
export type Urgency = 'elective' | 'expedited' | 'urgent' | 'emergency';
export type Anaesthesia = 'local' | 'local_sedation' | 'peripheral_block' | 'neuraxial' | 'general';

export interface ProcedurePlan {
  name: string;
  grade: SurgeryGrade;
  cvRisk: CvSurgicalRisk;
  bleedingRisk: BleedingRiskClass;
  urgency: Urgency;
  anaesthesia: Anaesthesia;
  /** Drainage / debridement of infection that must not wait. */
  sourceControl?: boolean;
  lowerLimb?: boolean;
  foot?: boolean;
  amputation?: boolean;
  freeFlap?: boolean;
  /** Upper abdominal or intrathoracic incision (ARISCAT). */
  upperAbdominal?: boolean;
  intrathoracic?: boolean;
  headNeck?: boolean;
  /** Expected duration, minutes. */
  durationMin?: number | null;
  /** Expected blood loss >500 mL (Muñoz 2017). */
  bloodLossOver500?: boolean;
  tourniquet?: boolean;
  /** Where the profile came from: the catalogue, the surgery record, or the clinician. */
  profileSource?: string;
}

// ── Laboratory ───────────────────────────────────────────────────────────

export type LabKey =
  | 'hb' | 'plt' | 'wbc' | 'lymph' | 'retic' | 'hbsPercent'
  | 'pt' | 'ptControl' | 'inr' | 'aptt' | 'apttControl' | 'apttRatio' | 'fibrinogen' | 'ddimer' | 'bleedingTime'
  | 'creatinine' | 'urea' | 'na' | 'k' | 'magnesium' | 'phosphate' | 'calcium' | 'hco3'
  | 'glucose' | 'hba1c'
  | 'albumin' | 'prealbumin' | 'totalProtein' | 'crp' | 'ferritin' | 'tsat' | 'zinc' | 'vitaminD' | 'b12' | 'folate'
  | 'bilirubin' | 'alt'
  | 'tc' | 'ldl' | 'hdl' | 'tg' | 'nonHdl'
  | 'cd4' | 'viralLoad'
  | 'bnp' | 'ntprobnp' | 'troponin';

export type Labs = Partial<Record<LabKey, Datum>>;

// ── Vital signs ──────────────────────────────────────────────────────────

export type VitalKey = 'sbp' | 'dbp' | 'hr' | 'rr' | 'spo2' | 'temp';
export type Vitals = Partial<Record<VitalKey, Datum>>;

// ── Conditions and medicines ─────────────────────────────────────────────

export type ConditionId =
  | 'diabetes' | 'insulinTreated' | 'hypertension' | 'ihd' | 'heartFailure' | 'cerebrovascular' | 'ckd' | 'dialysis'
  | 'liverDisease' | 'cirrhosis' | 'copd' | 'asthma' | 'osa' | 'recentUrti' | 'smoker' | 'alcoholExcess'
  | 'pad' | 'diabeticFoot' | 'footUlcer' | 'activeInfection' | 'sepsis' | 'malignancy' | 'chemotherapy' | 'radiotherapySite'
  | 'previousVte' | 'thrombophilia' | 'immobile' | 'varicoseVeins' | 'ocpHrt' | 'centralLine'
  | 'hiv' | 'activeTb' | 'hepB' | 'hepC' | 'sickleCell' | 'g6pd' | 'bleedingDisorder'
  | 'steroidUse' | 'immunosuppressed' | 'dementia' | 'sensoryImpairment' | 'falls' | 'congenitalHeart' | 'ieHighRisk'
  | 'prematurity' | 'epilepsy' | 'severeValve' | 'arrhythmia' | 'pulmonaryHypertension' | 'malnutrition' | 'pressureInjury'
  | 'lowerLimbWound' | 'safeguardingConcern' | 'obesity';

export interface ConditionFact {
  present: boolean;
  source: DataSource;
  evidence?: string;
  detail?: string;
}

export type Conditions = Partial<Record<ConditionId, ConditionFact>>;

export interface MedicationEntry { name: string; source: DataSource; detail?: string }

export interface DatedEvent { date?: string | null; detail?: string }

// ── Functional, frailty, cognition ───────────────────────────────────────

export interface FunctionalStatus {
  /** Can climb two flights of stairs / ≥4 METs (ESC 2022). */
  metsAtLeast4?: boolean | null;
  dasi?: number | null;
  /** Clinical Frailty Scale 1–9. */
  cfs?: number | null;
  adlDependent?: boolean | null;
  fourAT?: number | null;
  /** The items behind dasi and fourAT, picked one by one (the totals are their sums once complete). */
  dasiItems?: Record<string, number> | null;
  fourATItems?: Record<string, number> | null;
  /** Decision-making capacity for this decision. */
  capacity?: 'has' | 'lacks' | 'unknown' | null;
  advanceWishes?: boolean | null;
}

export interface CardiacHistory {
  recentMi?: DatedEvent | null;
  pci?: (DatedEvent & { acs?: boolean }) | null;
  symptomsUnexplained?: boolean | null;
  murmur?: boolean | null;
}

export interface BleedingHistory {
  surgicalOrDentalBleeding?: boolean | null;
  easyBruising?: boolean | null;
  heavyMenses?: boolean | null;
  familyBleedingDisorder?: boolean | null;
  herbalMedicines?: string | null;
}

export interface StopBangAnswers {
  snoring?: boolean | null;
  tired?: boolean | null;
  observedApnoea?: boolean | null;
  neckOver40?: boolean | null;
}

export interface SickleDetails {
  genotype?: Datum<string> | null;
  steadyStateHb?: number | null;
  recentCrisis?: DatedEvent | null;
  acuteChestHistory?: boolean | null;
  hydroxyurea?: boolean | null;
  chronicTransfusion?: boolean | null;
  alloantibodies?: boolean | null;
  priorStroke?: boolean | null;
  tcdAbnormal?: boolean | null;
  pulmonaryHypertension?: boolean | null;
  nephropathy?: boolean | null;
  legUlcers?: boolean | null;
  avn?: boolean | null;
  lastTransfusion?: DatedEvent | null;
  penicillinProphylaxis?: boolean | null;
  immunisationsUpToDate?: boolean | null;
}

export interface HivDetails {
  onArt?: boolean | null;
  regimen?: string | null;
  adherenceGood?: boolean | null;
  opportunisticInfection?: boolean | null;
  cotrimoxazole?: boolean | null;
  /** Clinician's choice to send HIV details to Assisted analysis (default on, with a note). */
  includeInAssisted?: boolean;
  /** Clinician's choice to print HIV details in a shareable / patient-facing export (default off). */
  includeInExport?: boolean;
}

export interface NutritionDetails {
  weightLossPercent?: number | null;
  weightLossMonths?: number | null;
  reducedIntakeDays?: number | null;
  /** Intake as % of needs. */
  intakePercent?: number | null;
  giSymptoms?: boolean | null;
  swallowingProblem?: boolean | null;
  reducedMuscle?: boolean | null;
  muacCm?: number | null;
  calfCm?: number | null;
  bilateralOedema?: boolean | null;
  /** WHO z-scores (children), entered. */
  whz?: number | null;
  haz?: number | null;
  waz?: number | null;
  bmiForAgeZ?: number | null;
  /** Screening results, entered from the existing tools. */
  mustScore?: number | null;
  mnaSf?: number | null;
  strongKids?: number | null;
  /** The items behind mustScore, mnaSf and strongKids, picked one by one. */
  mustItems?: Record<string, number> | null;
  mnaSfItems?: Record<string, number> | null;
  strongKidsItems?: Record<string, number> | null;
  /** Large or deep wound / pressure injury (protein up to 2 g/kg). */
  largeWound?: boolean | null;
}

// ── ECG and Doppler (confirmed readings only) ────────────────────────────

export type ConfirmState = 'draft' | 'confirmed' | 'edited' | 'rejected';

export interface EcgReading {
  at?: string;
  /** 'machine' = printed interpretation typed in; 'manual' = clinician measured; 'assisted' = vision draft. */
  origin: 'manual' | 'machine' | 'assisted';
  rate?: number | null;
  rhythm?: 'sinus' | 'af' | 'flutter' | 'svt' | 'vt' | 'paced' | 'other' | 'cannot_determine' | null;
  prMs?: number | null;
  qrsMs?: number | null;
  qtMs?: number | null;
  qtcMs?: number | null;
  qtcMethod?: string | null;
  axis?: string | null;
  avBlock?: 'none' | 'first' | 'mobitz1' | 'mobitz2' | 'complete' | 'cannot_determine' | null;
  bundleBranchBlock?: 'none' | 'rbbb' | 'lbbb' | 'bifascicular' | 'cannot_determine' | null;
  acuteIschaemia?: boolean | null;
  oldInfarct?: boolean | null;
  lvh?: boolean | null;
  lvhStrain?: boolean | null;
  newFinding?: boolean | null;
  machineText?: string | null;
  quality?: string | null;
  /** Per field: draft/confirmed/edited/rejected. Only confirmed or edited fields reach the engine. */
  confirm?: Partial<Record<EcgField, ConfirmState>>;
  /** Downscaled, redacted image (data URL), kept with the assessment. */
  image?: string | null;
}

export type EcgField = 'rate' | 'rhythm' | 'prMs' | 'qrsMs' | 'qtMs' | 'qtcMs' | 'axis' | 'avBlock' | 'bundleBranchBlock' | 'acuteIschaemia' | 'oldInfarct' | 'lvh' | 'lvhStrain';

export type Waveform = 'triphasic' | 'biphasic' | 'monophasic' | 'absent';

export interface DopplerLeg {
  brachialMmHg?: number | null;
  dpMmHg?: number | null;
  ptMmHg?: number | null;
  abi?: number | null;
  toePressureMmHg?: number | null;
  tbi?: number | null;
  tcpo2MmHg?: number | null;
  waveforms?: Partial<Record<'femoral' | 'popliteal' | 'pt' | 'dp', Waveform>>;
  stenosis?: string | null;
  nonCompressible?: boolean | null;
  dvt?: boolean | null;
  venousReflux?: boolean | null;
}

export type DopplerField = 'right' | 'left' | 'conclusion';

export interface DopplerReport {
  at?: string;
  origin: 'manual' | 'assisted';
  right?: DopplerLeg | null;
  left?: DopplerLeg | null;
  conclusion?: string | null;
  confirm?: Partial<Record<DopplerField, ConfirmState>>;
  image?: string | null;
}

/** WIfI wound and foot-infection grades come from the clinician. */
export interface FootGrades {
  /** WIfI wound grade 0–3. */
  wound?: 0 | 1 | 2 | 3 | null;
  /** IWGDF/IDSA infection grade 1 (uninfected) – 4 (severe) → WIfI fI 0–3. */
  infection?: 1 | 2 | 3 | 4 | null;
}

// ── Everything ───────────────────────────────────────────────────────────

export interface FitnessInputs {
  /** "Now", ISO, for staleness. */
  now: string;
  patient: FitnessPatient;
  procedure: ProcedurePlan;
  labs: Labs;
  /** The lowest earlier creatinine (µmol/L) in the record, as a baseline for AKI staging. */
  creatinineBaseline?: Datum | null;
  vitals: Vitals;
  conditions: Conditions;
  medications: MedicationEntry[];
  allergies: string[];
  diagnoses: string[];
  functional: FunctionalStatus;
  cardiac: CardiacHistory;
  bleeding: BleedingHistory;
  stopBang: StopBangAnswers;
  sickle: SickleDetails;
  hiv: HivDetails;
  nutrition: NutritionDetails;
  ecg?: EcgReading | null;
  doppler?: DopplerReport | null;
  foot: FootGrades;
  /** Extra Caprini factors the clinician ticks (calculationEngine CapriniInput keys). */
  capriniExtras: Record<string, boolean>;
  /** Clinical signs of DVT/PE now. */
  vteSigns?: boolean | null;
}

// ── Assessment ───────────────────────────────────────────────────────────

/** How strongly a finding bears on going ahead. */
export type Level = 'info' | 'precaution' | 'optimise' | 'postpone';

export const LEVEL_RANK: Record<Level, number> = { info: 0, precaution: 1, optimise: 2, postpone: 3 };

export interface Finding {
  text: string;
  level: Level;
  cites: string[];
  /** For urgent/emergency surgery an optimise/postpone finding becomes a precaution, unless this is false. */
  deferrable?: boolean;
}

export interface MissingPrompt { key: string; label: string; why: string }

export type DomainId =
  | 'renal' | 'cardiac' | 'asa' | 'bleeding' | 'vte' | 'anaemia' | 'sickle' | 'hiv' | 'glycaemic' | 'respiratory'
  | 'nutrition' | 'electrolytes' | 'frailty' | 'paediatric' | 'perfusion' | 'medicines' | 'fasting' | 'wound' | 'postop';

export interface DomainResult {
  id: DomainId;
  title: string;
  /** Headline value ("eGFR 54 mL/min/1.73 m² (G3a)"). */
  value?: string;
  /** Category / grade label. */
  grade?: string;
  level: Level;
  findings: Finding[];
  recommendations: string[];
  /** The "why": how the value was reached. */
  explanation: string[];
  cites: string[];
  missing: MissingPrompt[];
  /** The age band the thresholds were taken for ("Adult range", "Child 1–5 years"). */
  ageBand: string;
  /** Scores not applied because they are not validated for this age. */
  notValidated: string[];
  /** Monitoring lines (also gathered into the post-op plan). */
  monitoring?: string[];
  applicable: boolean;
}

export type Verdict = 'proceed' | 'proceed_with_precautions' | 'optimise' | 'postpone';

export const VERDICT_LABEL: Record<Verdict, string> = {
  proceed: 'Proceed',
  proceed_with_precautions: 'Proceed with precautions',
  optimise: 'Optimise before surgery',
  postpone: 'Postpone',
};

export interface MealPlanTargets {
  energyKcal: { low: number; high: number } | null;
  proteinG: { low: number; high: number } | null;
  fluidMl: { low: number; high: number } | null;
  basis: string[];
  restrictions: string[];
  indication: 'wound_healing' | 'preop_optimisation' | 'postop';
}

export interface FitnessAssessment {
  engineVersion: string;
  generatedAt: string;
  ageBand: string;
  ageYears: number | null;
  verdict: Verdict;
  reasons: { domain: DomainId; text: string; level: Level }[];
  /** Set when urgency changed what would otherwise delay surgery. */
  urgencyNote?: string;
  domains: DomainResult[];
  /** Key derived numbers for the banner, the note and the PDF. */
  numbers: {
    egfr?: number | null; egfrMethod?: string; ckdStage?: string; crcl?: number | null;
    caprini?: number | null; rcri?: number | null; stopBang?: number | null; ariscat?: number | null;
    asa?: number | null; isthDic?: number | null; wifiStage?: number | null; bmi?: number | null;
  };
  mealPlan: MealPlanTargets | null;
  monitoring: string[];
  missingEssential: string[];
}
