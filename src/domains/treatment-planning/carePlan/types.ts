/**
 * The structured sections of a treatment plan (owner request 19 Dec 2026):
 * diagnoses (ICD-10-CM + comment), investigations, nursing care, risk
 * assessment and monitoring, nutrition, prescriptions (real ones, linked),
 * wound care (every wound with its own site, stage, phase and dressing plan),
 * physiotherapy and planned procedures.
 *
 * Stored on the plan row as `carePlan` (cloud column care_plan JSONB). Plans
 * made before this have none and show as they always did.
 */
import type { PlanEvery } from './frequency';

export const CARE_PLAN_VERSION = 1;

export interface PlanDiagnosis {
  id: string;
  /** ICD-10-CM code with the dot ("L89.154"), or '' for a diagnosis typed in. */
  code: string;
  title: string;
  kind: 'primary' | 'secondary';
  comment?: string;
}

/** A line repeated on a schedule (an investigation, a nursing task, a risk tool, a monitoring item…). */
export interface ScheduledLine {
  id: string;
  /** Catalogue key ("cat:fbc", "braden", "reposition") or "free:" for a typed line. */
  key: string;
  label: string;
  every: PlanEvery;
  /** First due day (YYYY-MM-DD); the plan's start date when absent. */
  from?: string;
  note?: string;
}

export interface PlanNutrition {
  route?: string;
  diet?: string;
  energyKcal?: number;
  proteinG?: number;
  fluidMl?: number;
  supplements?: string;
  /** The risk level the monitoring was filled from (nutrition engine). */
  riskLevel?: 'low' | 'medium' | 'high' | 'refeeding_high';
  monitoring: ScheduledLine[];
  note?: string;
}

/** A prescription line on the plan: the real prescription it came from, and the words as prescribed. */
export interface PlanMedicine {
  /** The prescription line's key (medications/lines.ts RxLine.key). */
  key: string;
  prescriptionId?: string;
  name: string;
  text: string;
  category?: string;
}

export interface PlanDebridement {
  id: string;
  method: string;
  when: string;
  note?: string;
}

/** One wound, with its own stage, phase and dressing plan. */
export interface PlanWound {
  id: string;
  site: string;
  side?: string;
  /** Scale and grade ("NPIAP: Stage 3 — …", "Wagner 2 — …", or a depth). */
  stage?: string;
  phase?: string;
  cleansing?: string;
  primary: string[];
  secondary: string[];
  every: PlanEvery;
  whoDresses?: string;
  debridement: PlanDebridement[];
  note?: string;
}

export interface PlanProcedure {
  id: string;
  /** surgicalFees id, or '' for one typed in. */
  procedureId: string;
  name: string;
  timing: string;
  /** Target date (YYYY-MM-DD), optional. */
  date?: string;
  note?: string;
}

/** A line ticked as done on one day (due tracking). */
export interface PlanDone {
  line: string;
  day: string;
  at: string;
  by?: string;
  byName?: string;
}

export interface CarePlan {
  version: typeof CARE_PLAN_VERSION;
  diagnoses: PlanDiagnosis[];
  investigations: ScheduledLine[];
  nursing: ScheduledLine[];
  risks: ScheduledLine[];
  monitoring: ScheduledLine[];
  nutrition: PlanNutrition;
  medicines: PlanMedicine[];
  wounds: PlanWound[];
  physio: ScheduledLine[];
  procedures: PlanProcedure[];
  done: PlanDone[];
}

export function emptyCarePlan(): CarePlan {
  return {
    version: CARE_PLAN_VERSION,
    diagnoses: [], investigations: [], nursing: [], risks: [], monitoring: [],
    nutrition: { monitoring: [] },
    medicines: [], wounds: [], physio: [], procedures: [], done: [],
  };
}

/** The scheduled sections, in page order, with their headings. */
export const SCHEDULED_SECTIONS = [
  { id: 'investigations', label: 'Investigations' },
  { id: 'nursing', label: 'Nursing care' },
  { id: 'risks', label: 'Risk assessment' },
  { id: 'monitoring', label: 'Monitoring' },
  { id: 'physio', label: 'Physiotherapy' },
] as const;
export type ScheduledSectionId = (typeof SCHEDULED_SECTIONS)[number]['id'];
