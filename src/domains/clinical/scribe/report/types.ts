/**
 * The Medical Scribe case analysis: what is gathered (CaseRecord) and what
 * both engines produce (CaseAnalysis). The App engine (analyseCase.ts) and
 * the Claude engine (claudeCase.ts) return the SAME shape, so the page, the
 * case summary PDF and the report letter never care which engine wrote it.
 */
import type {
  Hospital, Investigation, LabRequest, Patient, VitalSigns,
} from '../../../../types';
import type { MonitoredWound } from '../../../wounds/monitorTypes';
import type { Severity } from '../../../clinician-assistant/services/engine/types';
import type { ScribeSources } from '../scribeSummary';

export type { Severity };

/** Everything the scribe reads about one patient. Pure builders take this. */
export interface CaseRecord {
  now: Date;
  patient: Patient;
  /** The scribe summary's sources (admissions, encounters, rounds, prescriptions, investigations, problems, plan, MDT…). */
  sources: ScribeSources;
  /** Every vital-signs set, OLDEST first. */
  vitals: VitalSigns[];
  investigations: Investigation[];
  labRequests: LabRequest[];
  wounds: MonitoredWound[];
  hospital?: Hospital | null;
}

export type Direction = 'rising' | 'falling' | 'stable' | 'insufficient';
export type RangeFlag = 'normal' | 'low' | 'high' | 'critical_low' | 'critical_high';

/** One line of the analysis, with the values and dates it came from. */
export interface CaseItem {
  text: string;
  evidence: string[];
  severity?: Severity;
}

export interface CaseAlert {
  title: string;
  detail: string;
  severity: Severity;
  evidence: string[];
  /** Set when an App alert was carried into a Claude analysis that left it out. */
  origin?: 'app' | 'claude' | 'from App rules';
}

export interface CaseProblem {
  title: string;
  status: string;
  trajectory: 'improving' | 'worsening' | 'stable' | 'unknown';
  evidence: string[];
}

export interface VitalRow {
  key: VitalKey;
  label: string;
  unit: string;
  latest: number;
  latestAt: string;
  /** "60–100" for the patient's age. */
  range: string;
  flag: RangeFlag;
  min: number;
  max: number;
  count: number;
  direction: Direction;
  /** Least-squares slope per day over the trend window. */
  slopePerDay: number | null;
  change24h: Change | null;
  change72h: Change | null;
  changeAll: Change | null;
  /** Oldest first, for the sparkline. */
  points: { t: number; v: number }[];
}

export interface Change { from: number; to: number; abs: number; pct: number | null; fromAt: string }

export type VitalKey = 'temperature' | 'pulse' | 'rr' | 'sbp' | 'dbp' | 'spo2' | 'glucose' | 'pain' | 'weight';

export interface LabRow {
  key: string;
  label: string;
  unit: string;
  latest: string;
  at: string;
  range: string;
  flag: RangeFlag;
  severity: Severity;
  trend: string;
  /** One-line reading: value, flag, change and direction. */
  text: string;
  points: { t: number; v: number }[];
}

export interface CaseCorrelation {
  id: string;
  title: string;
  severity: Severity;
  narrative: string;
  evidence: string[];
  /** The guideline or physiological basis of the rule. */
  basis: string;
  actions: string[];
}

export interface CaseDifferential {
  diagnosis: string;
  likelihood: 'likely' | 'possible' | 'less likely';
  for: string[];
  against: string[];
  undocumented: string[];
  dangerous?: boolean;
}

export interface Recommendations {
  immediate: string[];
  investigations: string[];
  management: string[];
  monitoring: string[];
  referrals: string[];
}

export const REC_GROUPS: { key: keyof Recommendations; label: string }[] = [
  { key: 'immediate', label: 'Immediate actions' },
  { key: 'investigations', label: 'Investigations' },
  { key: 'management', label: 'Management' },
  { key: 'monitoring', label: 'Monitoring' },
  { key: 'referrals', label: 'Referrals' },
];

export interface CaseSnapshot {
  ageText: string;
  ageYears: number | null;
  paediatric: boolean;
  sex: string;
  setting: string;
  admitted: boolean;
  diagnoses: string[];
  medications: string[];
  allergies: string;
  wounds: string[];
}

export interface CaseAnalysis {
  engine: 'app' | 'claude';
  generatedAt: string;
  /** One-sentence clinical bottom line. */
  headline: string;
  overallSeverity: Severity;
  /** Act-now items. */
  criticalAlerts: CaseAlert[];
  snapshot: CaseSnapshot;
  problems: CaseProblem[];
  symptomsAndSigns: {
    complaints: string[];
    redFlags: string[];
    present: string[];
    absent: string[];
    statements: CaseItem[];
  };
  vitals: {
    rows: VitalRow[];
    statements: CaseItem[];
    scores: CaseItem[];
    latestAt: string | null;
  };
  labs: {
    rows: LabRow[];
    statements: CaseItem[];
    impression: string[];
  };
  correlations: CaseCorrelation[];
  differentials: CaseDifferential[];
  recommendations: Recommendations;
  dataGaps: string[];
  assumptions: string[];
  /** Claude only: what would change the assessment, and where it disagreed with the App rules. */
  uncertainty?: string[];
  sources: { label: string; detail: string }[];
}

/** The clinician's edits before export. */
export interface ClinicianEdits {
  headline?: string;
  recommendations?: Recommendations;
  comment?: string;
}

/** The analysis with the clinician's edits applied. */
export function withEdits(a: CaseAnalysis, e: ClinicianEdits | null | undefined): CaseAnalysis {
  if (!e) return a;
  return {
    ...a,
    headline: e.headline?.trim() ? e.headline.trim() : a.headline,
    recommendations: e.recommendations ?? a.recommendations,
  };
}
