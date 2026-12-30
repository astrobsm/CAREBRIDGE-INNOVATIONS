/**
 * Diabetic foot ulcer review — the first condition review (owner-confirmed
 * 27 Dec 2026; the Limb Salvage pathway card from #266 confirmed 30 Dec).
 * Opened from "Open with this patient"; the treatment plan
 * builds in the live panel as the review is filled in.
 *
 * The IWGDF 2023 content is the diabetic foot debridement module's
 * (classification, neuropathy, perfusion with ABI / TBI, infection and
 * osteomyelitis, offloading, foot team; WIfI, SINBAD, ABI, TBI and IWGDF
 * risk scores; its non-operative rules), reused through condition/adapt.ts
 * with this module's own field ids. This module adds:
 *   - the diabetes type, ulcer depth and antibiotic risk questions;
 *   - the diagnoses with ICD-10-CM codes;
 *   - empirical antibiotics as prescriptions (dfuAntibiotics.ts);
 *   - baseline investigations, debridement and counselling;
 *   - the Limb Salvage decision pathway (dfuLimbSalvage.ts): the limb salvage
 *     or amputation card, its plan lines and care options, and a linked Limb
 *     Salvage assessment saved with the review (owner request 27 Dec);
 * and condition/define.ts adds the shared plan: VTE prophylaxis, hydration,
 * nutrition targets and the 7-day meal plan, paracetamol.
 */
import type { EncounterSection } from '../../../data/encounterModel';
import type { PlanContext, PlanRule, ProcedureModule, RuleLine } from '../../types';
import { answered, isOneOf, numOf, YES_NO } from '../../core/answers';
import { G, L, P } from '../../ruleKit';
import { namespaceAdapter } from '../../condition/adapt';
import { defineConditionModule } from '../../condition/define';
import { withGovernance } from '../../governance';
import { GOVERNANCE_NINE } from '../../condition/governanceNine';
import type { ConditionDiagnosis } from '../../condition/types';
import { NSAID_BLOCK_TEXT, nsaidBlockAlways, OSTEO_TYPE_OPTIONS, osteoTypeOf } from '../../condition/shared';
import { DIABETIC_FOOT_PARTS as DF, diabeticFootDebridement } from './diabeticFootDebridement';
import { dfuAntibioticInput, dfuAntibiotics } from './dfuAntibiotics';
import { DFU_MODULE_ID, LIMB_SALVAGE_SECTION, dfuLimbSalvagePlan, dfuLimbSalvageScore } from './dfuLimbSalvage';

export { DFU_MODULE_ID };
const ID = DFU_MODULE_ID;
const f = (id: string) => `${ID}.${id}`;
const A = namespaceAdapter(DF.id, ID);

// ── This review's own questions ─────────────────────────────────────────────

const CONTEXT: EncounterSection = {
  id: f('context'),
  title: 'Diabetes type and ulcer depth',
  intent: 'For the diagnosis codes (ICD-10-CM). A blank answer leaves the code out and the plan asks for it.',
  fields: [
    {
      id: f('diabetes_type'), label: 'Type of diabetes', kind: 'select', important: true,
      options: [
        { value: 'type_1', label: 'Type 1' },
        { value: 'type_2', label: 'Type 2' },
        { value: 'other', label: 'Other specified (e.g. pancreatic, steroid-induced)' },
        { value: 'not_known', label: 'Not known' },
      ],
    },
    {
      id: f('ulcer_depth'), label: 'Deepest tissue in the ulcer', kind: 'select', important: true,
      options: [
        { value: 'skin', label: 'Skin breakdown only' },
        { value: 'fat', label: 'Fat layer exposed' },
        { value: 'muscle', label: 'Muscle or tendon involved, no necrosis' },
        { value: 'muscle_necrosis', label: 'Muscle necrosis' },
        { value: 'bone', label: 'Bone involved, no necrosis' },
        { value: 'bone_necrosis', label: 'Bone necrosis' },
      ],
    },
    {
      id: f('osteo_type'), label: 'If osteomyelitis is found: acute or chronic', kind: 'select', options: OSTEO_TYPE_OPTIONS,
      help: 'Sets the diagnosis code. Asked directly (owner decision 26 Dec), not inferred from the time to presentation.',
    },
  ],
};

const ANTIBIOTIC_RISK: EncounterSection = {
  id: f('antibiotic_risk'),
  title: 'Antibiotic risks',
  intent: 'For the choice of antibiotic. A blank answer is not taken as "no": the plan asks for it.',
  fields: [
    { id: f('recent_antibiotics'), label: 'Antibiotics in the last 3 months, or this infection did not settle on antibiotics', kind: 'select', important: true, options: YES_NO },
    {
      id: f('mrsa_risk'), label: 'MRSA risk (MRSA before, hospital stay or dialysis in the last year, or a high local MRSA rate)', kind: 'select', important: true, options: YES_NO,
    },
    {
      id: f('pseudomonas_risk'), label: 'Pseudomonas risk (Pseudomonas grown before, or a wet, macerated foot)', kind: 'select', important: true, options: YES_NO,
    },
  ],
};

// ── Reading the answers ─────────────────────────────────────────────────────

type DmType = 'E10' | 'E11' | 'E13' | null;
const dmCategory = (ctx: PlanContext): DmType => {
  const t = ctx.answers[f('diabetes_type')];
  return t === 'type_1' ? 'E10' : t === 'type_2' ? 'E11' : t === 'other' ? 'E13' : null;
};
const sideDigit = (ctx: PlanContext) => (isOneOf(ctx.answers, f('side'), 'right') ? '1' : isOneOf(ctx.answers, f('side'), 'left') ? '2' : null);
const DEPTH_DIGIT: Record<string, string> = { skin: '1', fat: '2', muscle_necrosis: '3', bone_necrosis: '4', muscle: '5', bone: '6' };
const osteoConfirmed = (ctx: PlanContext) =>
  isOneOf(ctx.answers, f('bone_sample'), 'positive') || isOneOf(ctx.answers, f('mri'), 'osteomyelitis') || isOneOf(ctx.answers, f('xray'), 'osteomyelitis');
const padPresent = (ctx: PlanContext) => isOneOf(ctx.answers, 'core.pvd', 'confirmed', 'revascularised') || DF.pad(A.ctxToOld(ctx));
const gangrenous = (ctx: PlanContext) => answered(ctx.answers, f('gangrene')) && !isOneOf(ctx.answers, f('gangrene'), 'none');

/** The diagnoses with ICD-10-CM codes. A code is left out (and asked for) when an answer it needs is blank. */
export function dfuDiagnoses(ctx: PlanContext): ConditionDiagnosis[] {
  const a = ctx.answers;
  const dm = dmCategory(ctx);
  const side = sideDigit(ctx);
  const sideWord = side === '1' ? 'right' : side === '2' ? 'left' : '';
  const out: ConditionDiagnosis[] = [];
  out.push(dm
    ? { problem: 'Diabetes with foot ulcer', code: `${dm}.621`, primary: true, why: `Diabetes type: ${String(a[f('diabetes_type')]).replace('_', ' ')}` }
    : { problem: 'Diabetes with foot ulcer', primary: true, why: 'record the type of diabetes (type 1, type 2 or other)' });
  const region = a[f('region')];
  if (side && (region === 'forefoot' || region === 'midfoot' || region === 'hindfoot')) {
    const site = region === 'forefoot' ? '5' : '4';
    const depth = DEPTH_DIGIT[String(a[f('ulcer_depth')])] ?? '9';
    out.push({ problem: 'Chronic ulcer of the foot', code: `L97.${site}${side}${depth}`, primary: true,
      why: `${sideWord} ${region === 'forefoot' ? 'forefoot (other part of foot)' : 'heel and midfoot'}${depth === '9' ? ', depth not recorded' : ''}` });
  } else {
    out.push({ problem: 'Chronic ulcer of the foot', primary: true, why: 'record the foot (right or left) and the ulcer site to code the ulcer' });
  }
  if (gangrenous(ctx)) {
    out.push({ problem: 'Diabetic foot gangrene', code: dm ? `${dm}.52` : undefined, why: `Gangrene: ${String(a[f('gangrene')]).replace(/_/g, ' ')}`,
      goal: L('Demarcate or remove the gangrene once perfusion is known; wet gangrene is an emergency', 'Gangrene (IWGDF 2023)') });
  } else if (padPresent(ctx)) {
    out.push({ problem: 'Peripheral arterial disease with diabetes', code: dm ? `${dm}.51` : undefined, why: 'PAD recorded or severe ischaemia on the perfusion tests',
      goal: L('Restore perfusion where the ulcer will not heal without it, with the vascular team', 'PAD in a diabetic foot ulcer (IWGDF 2023 PAD)') });
  }
  if (isOneOf(a, f('monofilament'), 'lost')) {
    out.push({ problem: 'Diabetic peripheral neuropathy', code: dm ? `${dm}.42` : undefined, why: 'Loss of protective sensation (10 g monofilament)',
      goal: L('Protect the numb foot: offloading now, protective footwear and daily inspection for life', 'Loss of protective sensation (IWGDF 2023 prevention)') });
  }
  const g = a[f('infection_grade')];
  if (g === '2' || g === '3' || g === '4') {
    out.push({ problem: `Diabetic foot infection, IWGDF/IDSA grade ${g}`, code: side ? `L03.11${side === '1' ? '5' : '6'}` : undefined,
      why: `Infection grade ${g}${side ? '' : '; record the foot to code it'}`,
      goal: L('Control the infection: drainage and debridement where needed, antibiotics by culture', `IWGDF/IDSA grade ${g} (IWGDF/IDSA 2023)`) });
  }
  if (osteoConfirmed(ctx)) {
    // Acute or chronic is asked directly (owner decision 26 Dec); "Not known" codes M86.9.
    const t = osteoTypeOf(a, f('osteo_type'));
    const code = t === 'unknown' ? 'M86.9' : t && side ? `M86.${t === 'chronic' ? '6' : '1'}7${side}` : undefined;
    out.push({ problem: 'Osteomyelitis of the foot', code,
      why: `Osteomyelitis on ${isOneOf(a, f('bone_sample'), 'positive') ? 'bone sample' : isOneOf(a, f('mri'), 'osteomyelitis') ? 'MRI' : 'X-ray'}${t == null ? '; answer whether it is acute or chronic to code it' : t === 'unknown' ? ', acute or chronic not known' : `, ${t}`}${t && t !== 'unknown' && !side ? '; record the foot to code it' : ''}`,
      goal: L('Remove the infected bone, or 6 weeks of antibiotics for a forefoot osteomyelitis without abscess or necrosis', 'Diabetic foot osteomyelitis (IWGDF/IDSA 2023)') });
  }
  return out;
}

// ── Rules of this review ────────────────────────────────────────────────────

const goals: PlanRule = ctx => (ctx.phase === 'wound_review' ? { problem: { goals: [
  L('Heal the ulcer: offload every step, remove dead tissue, treat infection, restore perfusion', 'The four pillars of diabetic foot ulcer care (IWGDF 2023)'),
  L('Keep the foot and keep walking; prevent recurrence once healed', 'Limb salvage and recurrence prevention (IWGDF 2023)'),
] } } : null);

const investigations: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review') return null;
  const a = ctx.answers;
  const want = [
    'FBC',
    answered(a, f('crp')) ? '' : 'CRP',
    answered(a, f('creatinine')) ? 'urea and electrolytes' : 'urea, electrolytes and creatinine',
    answered(a, 'core.glucose') ? '' : 'blood glucose',
    answered(a, 'core.hba1c') ? '' : 'HbA1c (if none in the last 3 months)',
    answered(a, 'core.albumin') ? '' : 'albumin',
  ].filter(Boolean);
  const lines: RuleLine[] = [L(`${want.join(', ')}`, 'Baseline for a diabetic foot ulcer (IWGDF 2023; NICE NG19)')];
  if (isOneOf(a, f('infection_grade'), '2')) {
    lines.push(L('Tissue specimen for culture (curettage or biopsy after cleansing and debridement), not a swab', 'IWGDF/IDSA grade 2 — before antibiotics where it does not delay them (IWGDF/IDSA 2023)'));
  }
  if (!answered(a, f('xray')) || isOneOf(a, f('xray'), 'not_done')) {
    lines.push(L('Plain X-ray of the foot (bone, gas, foreign body, Charcot)', 'Every new diabetic foot ulcer (IWGDF/IDSA 2023)'));
  }
  return { problem: { investigations: lines } };
};

const debridement: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review') return null;
  const ischaemic = padPresent(ctx);
  return { general: [G('Wound care and dressings',
    ischaemic
      ? L('Sharp debridement of callus and slough only; leave dry, stable eschar or dry gangrene until the perfusion is assessed and, if needed, restored', 'Ischaemic diabetic foot ulcer (IWGDF 2023 wound healing)')
      : L('Sharp debridement of callus, slough and dead tissue at each visit; a moist, absorbent dressing chosen for the exudate', 'Diabetic foot ulcer (IWGDF 2023 wound healing)'),
    L('Measure and photograph the ulcer at each visit in the WoundProgress Monitor', 'Healing tracked by area (IWGDF 2023)'),
  )] };
};

const counselling: PlanRule = ctx => (ctx.phase === 'wound_review' || ctx.phase === 'follow_up' ? { counselling: [
  P('Offloading', 'Keep weight off the ulcer at every step, at home too: wear the device or use crutches every time you stand. One walk on the ulcer undoes days of healing.', 'IWGDF 2023 offloading'),
  P('Blood sugar', 'Good blood-sugar control helps the wound heal and the infection settle; take your diabetes medicines and check your sugar as agreed.', 'Glycaemic control in diabetic foot disease (IWGDF 2023)'),
  P('Daily foot checks', 'Look at both feet every day (use a mirror or a family member); never walk barefoot; no hot water bottles or soaking.', 'IWGDF 2023 prevention'),
  P('When to come back at once', 'Come the same day for fever, spreading redness, new swelling, pus, a bad smell, a black area, or new pain in a numb foot.', 'Diabetic foot emergencies (NICE NG19)'),
  P('Smoking', 'Stopping smoking improves the circulation to the foot; we can help you stop.', 'PAD risk factor (IWGDF 2023 PAD)'),
] } : null);

// ── The module ──────────────────────────────────────────────────────────────

const dfSections = (phase: 'wound_review' | 'follow_up') => DF.sections[phase].map(A.section);

const base: ProcedureModule = {
  id: ID,
  name: 'Diabetic foot ulcer review',
  summary: 'Diabetic foot ulcer: IWGDF classification, perfusion, infection grade and osteomyelitis, offloading — with the full treatment plan (codes, antibiotics, VTE, fluids, 7-day meal plan) built as you go.',
  group: 'diabetic_foot',
  phases: ['wound_review', 'follow_up'],
  problemLabel: 'Diabetic foot ulcer',
  basis: [
    ...diabeticFootDebridement.basis,
    'NICE NG89 VTE prophylaxis (2018, updated 2019); NICE CG174 IV fluids in adults; NPIAP/EPUAP 2019 nutrition',
    'ICD-10-CM (CDC / NCHS) diagnosis codes',
  ],
  catalog: {
    educationId: diabeticFootDebridement.catalog.educationId,
    patientEducationIds: diabeticFootDebridement.catalog.patientEducationIds,
  },
  sections: {
    wound_review: [CONTEXT, ...dfSections('wound_review'), LIMB_SALVAGE_SECTION, ANTIBIOTIC_RISK],
    follow_up: [CONTEXT, ...dfSections('follow_up'), LIMB_SALVAGE_SECTION],
  },
  includeCore: { wound_review: ['tetanus'], follow_up: ['wound_assessment', 'healing_barriers'] },
  carryForward: [...DF.carryForward.map(A.toNew), f('diabetes_type'), f('ulcer_depth'), f('osteo_type'), f('care_option')],
  scores: [...DF.scores.map(A.score), dfuLimbSalvageScore],
  planRules: [goals, investigations, debridement, counselling, nsaidBlockAlways, ...DF.rules.map(A.rule), dfuLimbSalvagePlan],
  // Owner decision 26 Dec: never a regular NSAID in this review, whatever the kidney function.
  avoidNsaids: () => NSAID_BLOCK_TEXT,
  therapeuticAntibiotics: c => isOneOf(c.answers, f('infection_grade'), '2', '3', '4') ? `Diabetic foot infection grade ${String(c.answers[f('infection_grade')])}: treatment-course antibiotics (IWGDF/IDSA 2023)` : null,
  followUp: {
    wound_review: [
      { when: '2–3 days', purpose: 'Infection response to antibiotics and debridement (mild / moderate infection)' },
      { when: 'Weekly', purpose: 'Foot clinic: debridement, offloading check, measurement' },
    ],
    follow_up: diabeticFootDebridement.followUp?.follow_up,
  },
  handoffs: (diabeticFootDebridement.handoffs ?? []).flatMap(h => {
    if (!h.phases) return [h];
    const phases = h.phases.filter(p => p === 'wound_review' || p === 'follow_up');
    return phases.length ? [{ ...h, phases }] : [];
  }),
};

const largeOrDeep = (ctx: PlanContext) =>
  isOneOf(ctx.answers, f('ulcer_depth'), 'muscle', 'muscle_necrosis', 'bone', 'bone_necrosis')
  || isOneOf(ctx.answers, f('wagner'), '2', '3', '4', '5')
  || (numOf(ctx.answers, 'core.wound_area') ?? 0) >= 10;

const ungoverned: ProcedureModule = defineConditionModule(base, {
  chipLabel: 'Diabetic foot ulcer',
  phases: ['wound_review', 'follow_up'],
  diagnoses: dfuDiagnoses,
  // Antibiotics are chosen at the wound review (the infection is graded there).
  // The 6-week course needs osteomyelitis confirmed (X-ray, MRI or bone), not only suspected.
  medicines: (ctx, i) => (ctx.phase === 'wound_review' ? dfuAntibiotics(ctx, i, dfuAntibioticInput(ctx, f, osteoConfirmed(ctx))) : null),
  // NICE NG89: no anti-embolism stockings with a foot ulcer, neuropathy or PAD.
  stockingsUnsafe: () => 'diabetic foot ulcer, with possible neuropathy or arterial disease (NICE NG89)',
  largeOrDeepWound: largeOrDeep,
  diabetes: () => true,
  heavyExudate: ctx => isOneOf(ctx.answers, 'core.wound_exudate', 'heavy'),
});

/** Review governance (stage 4): must-review and must-not-miss lists, owner-confirmed 29 Dec 2026 (condition/governanceNine.ts). */
export const diabeticFootUlcerReview: ProcedureModule = withGovernance(ungoverned, GOVERNANCE_NINE['diabetic_foot_ulcer_review']);
