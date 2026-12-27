/**
 * Condition reviews: the seam every condition review plugs into.
 *
 * A condition review (diabetic foot ulcer, pressure sore, tendon injury of
 * the upper or lower limb, hand infection) is an ordinary procedure-review
 * module (registry, core sections, plan rules, scribe plan, consultant
 * approval). What makes it a condition review is this spec, added by
 * condition/define.ts:
 *
 *   - a shared "For the treatment plan" section (care setting, antibiotic
 *     allergy, anticoagulants, bleeding risks, platelets, creatinine,
 *     temperature, eating, a doctor's fluid limit), namespaced to the module;
 *   - the shared plan rules: diagnosis codes (ICD-10-CM), VTE prophylaxis
 *     (Caprini + enoxaparin by weight and creatinine clearance), hydration
 *     (the fluids engine), nutrition targets for the 7-day meal plan
 *     (the nutrition engine and the practice meal planner) and analgesia;
 *   - the module's own medicines (e.g. antibiotics by infection grade) as
 *     prescription lines;
 *   - the live plan panel on the form, and a chip in "Open with this patient".
 *
 * A module supplies only what is specific to its condition (below). The
 * clinical content is owner-confirmed 27 Dec 2026 (ownerConfirmed in condition/catalog.ts);
 * the patient handout wording is still DRAFT.
 */
import type { PlanContext, PlanContribution, ReviewPhase, RuleLine } from '../types';
import type { ConditionInputs } from './inputs';

/** Energy and protein targets a condition sets itself (e.g. a major burn), instead of the wound targets. */
export interface ConditionNutritionTargets {
  kcal: [number, number];
  proteinG: [number, number];
  /** Where the numbers come from, shown as the line's reason. */
  why: string;
  /** Why the 7-day meal plan is withheld (e.g. the dietitian plans the feed), or null. */
  withheld: string | null;
}

export interface ConditionDiagnosis {
  /** The problem name. A primary diagnosis codes the module's primary problem. */
  problem: string;
  /** ICD-10-CM code ("E11.621"). Absent when the answers cannot code it yet. */
  code?: string;
  /** Codes the module's primary problem (several primary codes are joined). */
  primary?: boolean;
  /** What it rests on (the answer or result). */
  why: string;
  /** A further (non-primary) problem needs at least one line of its own. */
  goal?: RuleLine;
}

export interface ConditionSpec {
  /** The chip in "Open with this patient", e.g. "Diabetic foot ulcer". */
  chipLabel: string;
  /** Phases the condition outputs and the live panel apply to. */
  phases: ReviewPhase[];
  /** Diagnoses with ICD-10-CM codes, from the answers. */
  diagnoses: (ctx: PlanContext) => ConditionDiagnosis[];
  /** The module's own medicines (antibiotics and the like) as prescription lines. */
  medicines?: (ctx: PlanContext, inputs: ConditionInputs) => PlanContribution | null;
  /**
   * Why anti-embolism stockings are unsafe for this condition (PAD, a leg or
   * foot ulcer, neuropathy: NICE NG89), or null.
   */
  stockingsUnsafe?: (ctx: PlanContext) => string | null;
  /** A large or deep wound: protein towards the top of the wound range. */
  largeOrDeepWound?: (ctx: PlanContext) => boolean;
  /** Plan the meals for diabetes. */
  diabetes?: (ctx: PlanContext) => boolean;
  /** Heavy wound exudate: the hydration plan asks for measured wound losses. */
  heavyExudate?: (ctx: PlanContext) => boolean;
  /**
   * Why the lower limb is immobilised (a cast, boot or locked brace), or
   * null. When set, an outpatient is not told "no prophylaxis": NICE NG89
   * 1.12 asks for VTE risk assessment of people with lower-limb
   * immobilisation, so the Caprini path runs (outpatient wording, no
   * mechanical line, duration while immobilised).
   */
  immobilisation?: (ctx: PlanContext) => string | null;
  /**
   * The surgeon chose to add VTE prophylaxis for an outpatient who would
   * otherwise get none (optional field; owner 27 Dec 2026, upper-limb
   * tendon). Returns null when not chosen. The usual checks still apply.
   */
  surgeonVte?: (ctx: PlanContext) => { duration: string | null; reason: string | null } | null;
  /**
   * Hydration lines that replace the daily fluid target (e.g. a major burn
   * in resuscitation: the IV plan decides), or null for the usual lines.
   */
  hydrationOverride?: (ctx: PlanContext, inputs: ConditionInputs) => RuleLine[] | null;
  /** Energy and protein targets that replace the wound targets, or null. Kidney and intake gates still apply. */
  nutritionTargets?: (ctx: PlanContext, inputs: ConditionInputs) => ConditionNutritionTargets | null;
}
