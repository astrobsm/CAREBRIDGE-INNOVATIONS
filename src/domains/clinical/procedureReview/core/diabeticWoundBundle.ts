/**
 * The practice's diabetic wound support set (owner directive 27 Dec 2026,
 * doses verbatim): in every wound review of an adult with diabetes, the plan
 * suggests
 *   Vitamin A 10,000 IU by mouth once daily for 3 weeks
 *   Vitamin C 500 mg by mouth once daily for 3 weeks
 *   Astyfer 1 capsule by mouth once daily for 4 weeks
 *   Pentoxifylline 400 mg by mouth three times daily for 3 weeks
 *   Neurovite Forte 1 tablet by mouth twice daily for 3 weeks
 *
 * One core rule (CORE_RULES), so every procedure-review module with a wound
 * review phase gets it; no module copies it. The lines are ordinary
 * suggested prescriptions (PlanLine.rx): the reviewer can untick, decline or
 * change them, and the prescribing safety check runs at "Prescribe".
 *
 * Holds (shown as a line, not prescribed):
 *   - pentoxifylline with active or recent bleeding, a clotting disorder, a
 *     bleeding history or a high bleeding score (BNF: contraindicated in
 *     haemorrhage);
 *   - pentoxifylline before theatre in the open fracture and abdominal wound
 *     breakdown reviews (owner 29 Dec 2026: bleeding risk; restart after
 *     surgery when the bleeding risk settles; the rest of the set stays);
 *   - vitamin A in pregnancy, possible pregnancy, or a woman (or patient of
 *     unrecorded sex) aged 15-49 whose pregnancy status is not recorded
 *     (owner: held in pregnancy; teratogenic above 10,000 IU a day).
 * Cautions (the owner's dose is kept, the note goes with the line):
 *   - pentoxifylline on an anticoagulant or antiplatelet;
 *   - pentoxifylline with creatinine clearance below 30 mL/min or CKD 4-5 /
 *     dialysis (BNF: reduce the dose by 30-50%);
 *   - Astyfer (iron) in sickle cell disease;
 *   - Neurovite Forte: not beyond 3 weeks (high-dose vitamin B6).
 * Under 18, or diabetes not recorded: nothing is added. Age not recorded:
 * a caution says why the set was not added (a missing age is never assumed
 * adult).
 *
 * OWNER-CONFIRMED 27 Dec 2026 (DIABETIC_WOUND_OWNER_CONFIRMED), answers to
 * the questions of PR #274:
 *   1. Astyfer: the ferrous fumarate haematinic capsule as listed.
 *   2. Neurovite Forte 1 tablet twice daily for 3 weeks, with a caution not
 *      to continue beyond 3 weeks (Neurovit Forte: 250 mg B6 a tablet).
 *   3. The pentoxifylline holds and cautions as built.
 *   4. Vitamin A held until pregnancy is excluded (as built).
 *   5. Added at the first wound review only: at a follow-up the running
 *      course shows as "Continue" until its length has passed
 *      (condition/followUp.ts), never restarted.
 */
import type { PlanContext, PlanContribution, RuleLine } from '../types';
import { RX, type RxSpec } from '../condition/rx';
import { readConditionInputs } from '../condition/inputs';
import { chosen, isOneOf, isYes } from './answers';
import { ageInMonths } from './age';

/** The owner's confirmation of the set and its holds (answers to PR #274). */
export const DIABETIC_WOUND_OWNER_CONFIRMED = '2026-12-27';

export const DIABETIC_WOUND_WHY = 'Diabetic wound support (practice protocol, owner 27 Dec)';

/** Modules whose patients have diabetes by definition. */
export const DIABETIC_MODULE_IDS = ['diabetic_foot_ulcer_review', 'diabetic_foot_debridement'] as const;

/** The five drug ids the set uses (ids in data/bnfDrugDatabase; a test checks each one). */
export const DIABETIC_WOUND_DRUG_IDS = ['vitamin_a', 'ascorbic_acid', 'astyfer', 'pentoxifylline', 'neurovite_forte'] as const;

/** Owner 27 Dec: keep twice daily for 3 weeks, with this caution. */
export const NEUROVITE_CAUTION = 'do not continue beyond 3 weeks: Neurovit Forte has 250 mg vitamin B6 per tablet, 500 mg a day at twice daily; long courses can cause neuropathy';

const VITAMIN_A: RxSpec = { name: 'Vitamin A', drugId: 'vitamin_a', dose: '10,000 IU', route: 'oral', frequency: 'od', duration: '3 weeks' };
const VITAMIN_C: RxSpec = { name: 'Vitamin C (ascorbic acid)', drugId: 'ascorbic_acid', dose: '500 mg', route: 'oral', frequency: 'od', duration: '3 weeks' };
const ASTYFER: RxSpec = { name: 'Astyfer', drugId: 'astyfer', dose: '1 capsule', route: 'oral', frequency: 'od', duration: '4 weeks' };
const PENTOXIFYLLINE: RxSpec = { name: 'Pentoxifylline', drugId: 'pentoxifylline', dose: '400 mg', route: 'oral', frequency: 'tds', duration: '3 weeks' };
const NEUROVITE: RxSpec = { name: 'Neurovite Forte', drugId: 'neurovite_forte', dose: '1 tablet', route: 'oral', frequency: 'bd', duration: '3 weeks', note: NEUROVITE_CAUTION };

/**
 * Reviews of acute surgical wounds that may go to theatre: pentoxifylline is
 * held before theatre (owner 29 Dec 2026, answer to PR #284) — only when
 * theatre is planned (owner 29 Dec 2026, answer to PR #285). Each of these
 * reviews asks "Theatre planned?" (`<module>.theatre_planned`): yes holds it,
 * no prescribes it, and not decided / blank prescribes it with a caution.
 */
export const PENTOXIFYLLINE_HELD_BEFORE_THEATRE_MODULE_IDS = ['open_fracture_review', 'abdominal_wound_review'] as const;

export const PENTOXIFYLLINE_THEATRE_HOLD = 'Pentoxifylline held before theatre (bleeding risk): restart after surgery when bleeding risk settles';
export const PENTOXIFYLLINE_THEATRE_CAUTION = 'hold if theatre is booked (bleeding risk); restart after surgery when bleeding risk settles';

/** The "Theatre planned?" answer id in a review that holds pentoxifylline before theatre. */
export const theatrePlannedId = (moduleId: string) => `${moduleId}.theatre_planned`;

/** The "Theatre planned?" question; `derive` pre-fills it from the review's own answers. */
export function theatrePlannedField(moduleId: string, derive: (a: Record<string, unknown>) => string | undefined) {
  return {
    id: theatrePlannedId(moduleId), label: 'Theatre planned?', kind: 'select' as const, important: true,
    options: [
      { value: 'yes', label: 'Yes: theatre booked or planned' },
      { value: 'no', label: 'No: no operation planned' },
      { value: 'not_decided', label: 'Not yet decided' },
    ],
    derive: (a: Record<string, unknown>) => derive(a),
  };
}

/** The record facts the set needs (core/recordFacts.ts). */
export interface BundleRecordFacts { diabetes: boolean; advancedRenal: boolean; anticoagulant: boolean; pregnant: boolean }

const L = (text: string, why: string): RuleLine => ({ text, why });

export function hasDiabetes(ctx: PlanContext, rec: BundleRecordFacts): boolean {
  if ((DIABETIC_MODULE_IDS as readonly string[]).includes(ctx.module.id)) return true;
  const dm = ctx.answers['core.diabetes'];
  if (dm === 'diet' || dm === 'oral' || dm === 'insulin') return true;
  // Diabetes in the record counts when this review has not asked.
  return dm == null && rec.diabetes;
}

/** True when the set is added: a wound review of an adult (18 or over, age recorded) with diabetes. */
export function bundleApplies(ctx: PlanContext, rec: BundleRecordFacts): boolean {
  if (ctx.phase !== 'wound_review' || !hasDiabetes(ctx, rec)) return false;
  const months = ageInMonths(ctx.patient);
  return months != null && months >= 18 * 12;
}

/**
 * Pentoxifylline as a suggested prescription with its cautions, or the hold
 * line when bleeding forbids it. Shared by the diabetic set and the venous
 * leg ulcer review, so both apply the same owner-confirmed checks.
 */
export function pentoxifyllineLine(ctx: PlanContext, rec: BundleRecordFacts, spec: RxSpec, why: string): RuleLine {
  const a = ctx.answers;
  // The condition reviews ask bleeding risks and creatinine in their own section.
  const ci = ctx.module.condition ? readConditionInputs(ctx, ctx.module.id) : null;
  const bleedingReasons = [
    ...(ci?.bleeding.includes('active_bleeding') ? ['active bleeding'] : []),
    ...(ci?.bleeding.includes('recent_bleed') ? ['a major bleed in the last month'] : []),
    ...(ci?.bleeding.includes('coagulopathy') ? ['a clotting disorder or INR above 1.5'] : []),
    ...(isYes(a, 'core.bleeding_history') ? ['a history of abnormal bleeding'] : []),
    ...(ctx.scores.bleeding?.band?.level === 'high' ? ['a high bleeding risk score'] : []),
  ];
  if (bleedingReasons.length) {
    return L(`Pentoxifylline withheld: ${bleedingReasons.join(', ')} (contraindicated with bleeding)`, `${why}; BNF`);
  }
  const theatreModule = ctx.phase === 'wound_review' && (PENTOXIFYLLINE_HELD_BEFORE_THEATRE_MODULE_IDS as readonly string[]).includes(ctx.module.id);
  const theatre = theatreModule ? a[theatrePlannedId(ctx.module.id)] : null;
  if (theatreModule && theatre === 'yes') {
    return L(PENTOXIFYLLINE_THEATRE_HOLD, `${why}; owner 29 Dec 2026`);
  }
  const anticoag = chosen(a, 'core.anticoagulant').some(d => d !== 'none') || rec.anticoagulant || !!ci?.anticoagulated;
  const lowClearance = (ci?.crcl != null && ci.crcl < 30) || isOneOf(a, 'core.renal', 'ckd_4_5', 'dialysis') || rec.advancedRenal;
  const notes = [
    ...(spec.note ? [spec.note] : []),
    ...(theatreModule && theatre !== 'no' ? [PENTOXIFYLLINE_THEATRE_CAUTION] : []),
    ...(anticoag ? ['on an anticoagulant or antiplatelet: watch for bleeding'] : []),
    ...(lowClearance ? ['kidney function low (creatinine clearance below 30 mL/min or CKD 4-5): BNF advises reducing the dose by 30-50%'] : []),
  ];
  return RX(notes.length ? { ...spec, note: notes.join('; ') } : spec, why);
}

export function diabeticWoundBundle(ctx: PlanContext, rec: BundleRecordFacts): PlanContribution | null {
  if (ctx.phase !== 'wound_review' || !hasDiabetes(ctx, rec)) return null;
  const months = ageInMonths(ctx.patient);
  if (months == null) {
    return { cautions: ['Diabetic wound support set (vitamin A, vitamin C, Astyfer, pentoxifylline, Neurovite Forte) not added: the age is not recorded and the set is for adults (18 and over).'] };
  }
  if (months < 18 * 12) return null;
  const ageYears = Math.floor(months / 12);
  const a = ctx.answers;

  const pregnant = isOneOf(a, 'core.pregnancy', 'pregnant', 'possible') || rec.pregnant;
  const pregnancyAnswered = isOneOf(a, 'core.pregnancy', 'not_pregnant', 'not_applicable', 'pregnant', 'possible');
  const couldBePregnant = ctx.patient.sex !== 'male' && ageYears >= 15 && ageYears <= 49 && !pregnancyAnswered;

  const lines: RuleLine[] = [];
  if (pregnant) {
    lines.push(L('Vitamin A withheld: pregnant or possibly pregnant (vitamin A supplements are teratogenic)', `${DIABETIC_WOUND_WHY}; held in pregnancy`));
  } else if (couldBePregnant) {
    lines.push(L('Vitamin A withheld until pregnancy is excluded (pregnancy status not recorded)', `${DIABETIC_WOUND_WHY}; held in pregnancy`));
  } else {
    lines.push(RX(VITAMIN_A, DIABETIC_WOUND_WHY));
  }
  lines.push(RX(VITAMIN_C, DIABETIC_WOUND_WHY));
  const sickle = isOneOf(a, 'core.haemoglobinopathy', 'ss_sc');
  lines.push(RX(sickle ? { ...ASTYFER, note: 'sickle cell disease: give iron only with proven iron deficiency' } : ASTYFER, DIABETIC_WOUND_WHY));
  lines.push(pentoxifyllineLine(ctx, rec, PENTOXIFYLLINE, DIABETIC_WOUND_WHY));
  lines.push(RX(NEUROVITE, DIABETIC_WOUND_WHY));
  return { comorbidities: [{ condition: 'Diabetes', actions: lines }] };
}
