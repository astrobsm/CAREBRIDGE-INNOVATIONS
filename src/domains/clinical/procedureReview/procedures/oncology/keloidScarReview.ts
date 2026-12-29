/**
 * Keloid / hypertrophic scar review — a condition review (owner-confirmed
 * 27 Dec 2026). Opened from "Open with this patient"; the treatment plan
 * builds in the live panel as the review is filled in.
 *
 * The keloid content is the keloid management module's (site and recurrence
 * risk, cause, size, number, family history, Fitzpatrick type, symptoms,
 * VSS and POSAS scored with the Scar Monitor's own scales, previous
 * treatment, the plan with intralesional triamcinolone, excision only with
 * an adjuvant, radiotherapy timing and site doses, pressure, silicone, the
 * response at follow-up), reused through condition/adapt.ts with this
 * module's own field ids. Its pre-operative rule runs at this review (the
 * plan is made here). This module adds:
 *   - keloid or hypertrophic scar (beyond or within the wound edges) and its
 *     own plan for a hypertrophic scar (International Clinical
 *     Recommendations on Scar Management, 2014 update);
 *   - the most triamcinolone per session by age and weight;
 *   - the tests before triamcinolone the Keloid Care page uses
 *     (keloid/types PRE_TRIAMCINOLONE_TESTS);
 *   - the diagnosis codes (ICD-10-CM L91.0; L73.0 for acne keloidalis);
 * and condition/define.ts adds the shared plan.
 */
import type { EncounterSection } from '../../../data/encounterModel';
import type { PlanContext, PlanRule, ProcedureModule, RuleLine } from '../../types';
import { isOneOf } from '../../core/answers';
import { L, P } from '../../ruleKit';
import { RX, type RxSpec } from '../../condition/rx';
import { namespaceAdapter } from '../../condition/adapt';
import { defineConditionModule } from '../../condition/define';
import { withGovernance } from '../../governance';
import { GOVERNANCE_NINE } from '../../condition/governanceNine';
import { diabetesNsaidBlock, diabetesRecorded, NSAID_BLOCK_TEXT } from '../../condition/shared';
import type { ConditionDiagnosis } from '../../condition/types';
import { readConditionInputs } from '../../condition/inputs';
import { KELOID_PARTS as KP } from './keloidManagement';
import { PRE_TRIAMCINOLONE_TESTS, RADIOTHERAPY_INDICATIONS } from '../../../../keloid/types';

export const KELOID_REVIEW_MODULE_ID = 'keloid_scar_review';
const ID = KELOID_REVIEW_MODULE_ID;
const f = (id: string) => `${ID}.${id}`;
const A = namespaceAdapter(KP.id, ID);

const SCAR_BASIS = 'Gold MH et al. Updated international clinical recommendations on scar management (Dermatol Surg 2014); Monstrey S et al. (J Plast Reconstr Aesthet Surg 2014); Ogawa R et al. JSW consensus 2018 (Burns Trauma 2019)';

/** Most triamcinolone per session (mg): adults 40 mg; children about 1 mg/kg, not over 40 mg (the keloid module's wording; local protocol decides). */
export const TRIAMCINOLONE_ADULT_MAX_MG = 40;
export const TRIAMCINOLONE_CHILD_MG_PER_KG = 1;

const KIND: EncounterSection = {
  id: f('kind'),
  title: 'Keloid or hypertrophic scar',
  intent: 'A keloid grows beyond the edges of the original wound; a hypertrophic scar stays within them and often settles. It decides the plan and the code (ICD-10-CM).',
  fields: [
    {
      id: f('scar_kind'), label: 'Type of scar', kind: 'select', important: true,
      options: [
        { value: 'keloid', label: 'Keloid: grows beyond the edges of the original wound' },
        { value: 'hypertrophic', label: 'Hypertrophic scar: raised but within the edges of the wound' },
        { value: 'not_sure', label: 'Not sure yet' },
      ],
    },
    { id: f('months'), label: 'How long it has been there', kind: 'number', unit: 'months', min: 0, max: 600 },
  ],
};

// ── Reading the answers ─────────────────────────────────────────────────────

const old = (ctx: PlanContext) => A.ctxToOld(ctx);
const kind = (ctx: PlanContext) => String(ctx.answers[f('scar_kind')] ?? '');
const hypertrophic = (ctx: PlanContext) => kind(ctx) === 'hypertrophic';
const steroidPlanned = (ctx: PlanContext) => isOneOf(ctx.answers, f('plan'), 'steroid', 'cryo_steroid', 'excision_steroid');

/**
 * Triamcinolone acetonide as a prescription for one injection session, at
 * most `maxMg` (owner 27 Dec 2026: a real, editable prescription). "Once now"
 * is the session at this visit; the next session is prescribed at its visit.
 */
export function triamcinoloneRx(maxMg: number): RxSpec {
  return {
    name: 'Triamcinolone acetonide', drugId: 'triamcinolone_acetonide', dose: `up to ${maxMg} mg`, route: 'intralesional', frequency: 'stat',
    note: '10–40 mg/mL into the scar only, 10 mg/mL for thin scars and the face; repeat every 4–6 weeks',
  };
}

/** The most triamcinolone per session, or why it cannot be set. */
export function triamcinoloneMaxMg(ageYears: number | null, weightKg: number | null): { mg: number; why: string } | { missing: string } {
  if (ageYears == null) return { missing: 'Record the age to set the most triamcinolone per session' };
  if (ageYears >= 18) return { mg: TRIAMCINOLONE_ADULT_MAX_MG, why: 'adult' };
  if (weightKg == null) return { missing: `Child: record the weight to set the most triamcinolone per session (about ${TRIAMCINOLONE_CHILD_MG_PER_KG} mg/kg, not over ${TRIAMCINOLONE_ADULT_MAX_MG} mg)` };
  const mg = Math.min(TRIAMCINOLONE_ADULT_MAX_MG, Math.round(weightKg * TRIAMCINOLONE_CHILD_MG_PER_KG));
  return { mg, why: `child, ${weightKg} kg` };
}

export function keloidDiagnoses(ctx: PlanContext): ConditionDiagnosis[] {
  const k = kind(ctx);
  if (!k) return [{ problem: 'Keloid or hypertrophic scar', primary: true, why: 'record whether it is a keloid or a hypertrophic scar' }];
  const out: ConditionDiagnosis[] = [{
    problem: k === 'hypertrophic' ? 'Hypertrophic scar' : 'Keloid', code: 'L91.0', primary: true,
    why: k === 'hypertrophic' ? 'raised scar within the wound edges' : k === 'keloid' ? 'scar beyond the wound edges' : 'raised scar, type not yet clear',
  }];
  if (isOneOf(ctx.answers, f('site'), 'nape') && isOneOf(ctx.answers, f('cause'), 'acne')) {
    out.push({ problem: 'Acne keloidalis', code: 'L73.0', why: 'nape, after folliculitis',
      goal: L('Stop close shaving of the nape; treat the folliculitis (topical or oral antibiotic per the dermatology plan)', `Acne keloidalis (${SCAR_BASIS})`) });
  }
  return out;
}

// ── Rules ───────────────────────────────────────────────────────────────────

/** The keloid module's goals and plan, run at this review (not for a hypertrophic scar). */
const keloidGoals: PlanRule = ctx => (ctx.phase === 'wound_review' && !hypertrophic(ctx) ? KP.goals(old(ctx)) : null);
/** The keloid module's own triamcinolone text line: replaced here by the prescription in steroidSafety (one line only). */
const KP_STEROID_TEXT = /^Intralesional triamcinolone 10–40 mg\/mL into the keloid/;
const keloidPlan: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' || hypertrophic(ctx)) return null;
  const c = KP.preOp({ ...old(ctx), phase: 'pre_op' });
  if (!c?.problem?.treatment) return c;
  return { ...c, problem: { ...c.problem, treatment: c.problem.treatment.filter(l => !KP_STEROID_TEXT.test(l.text)) } };
};
/** 5-fluorouracil and the radiotherapy referral criteria (Keloid Care pathway), for a keloid. */
const keloidOptions: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' || hypertrophic(ctx)) return null;
  return { problem: { treatment: [
    L('Option: 5-fluorouracil 50 mg/mL mixed with triamcinolone (e.g. 9:1) into the keloid for a resistant keloid; not in pregnancy; check the full blood count', `Resistant keloid (${SCAR_BASIS})`),
    L(`Refer for radiotherapy (within 24–72 hours of excision) when: ${RADIOTHERAPY_INDICATIONS.join('; ').toLowerCase()}`, 'Radiotherapy referral criteria (Keloid Care pathway; JSW 2018)'),
  ] } };
};
const keloidFollowUp: PlanRule = ctx => (ctx.phase === 'follow_up' ? KP.followUp(old(ctx)) : null);

const hypertrophicPlan: PlanRule = ctx => {
  if (!hypertrophic(ctx) || (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up')) return null;
  return {
    problem: {
      goals: [L('A flat, soft, comfortable scar; most hypertrophic scars improve over 12–18 months', `Hypertrophic scar (${SCAR_BASIS})`)],
      treatment: [
        L('Silicone gel or sheet over the scar at least 12 hours a day for at least 2–3 months; massage with moisturiser', `First line for hypertrophic scars (${SCAR_BASIS})`),
        L('Pressure where the site allows (garment about 23 hours a day for burn scars)', `Hypertrophic scar (${SCAR_BASIS})`),
        L('Still raised or itchy after about 3 months of silicone and pressure: intralesional triamcinolone every 4–6 weeks', `Resistant hypertrophic scar (${SCAR_BASIS})`),
        L('Surgical revision (e.g. Z-plasty) only after the scar has matured (12–18 months), unless a contracture limits movement now', `Scar revision timing (${SCAR_BASIS})`),
      ],
    },
  };
};

const steroidSafety: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  if (!steroidPlanned(ctx) && !(hypertrophic(ctx) && ctx.phase === 'follow_up')) return null;
  const lines: RuleLine[] = [];
  const max = triamcinoloneMaxMg(ctx.patient.ageYears, readConditionInputs(ctx, ID).weightKg);
  lines.push('missing' in max
    ? L(max.missing, 'Triamcinolone dose limit', 'urgent')
    : RX(triamcinoloneRx(max.mg), `Dose limit, ${max.why} (keloid module; local protocol decides)`));
  // Tests before the first injection: the Keloid Care page's list.
  const age = ctx.patient.ageYears;
  const childBearingAge = age != null && age >= 15 && age <= 49;
  const tests: string[] = PRE_TRIAMCINOLONE_TESTS
    .filter(t => !('requiredForFemales' in t) || (ctx.patient.sex === 'female' && childBearingAge))
    .map(t => t.name);
  const inv: RuleLine[] = [L(`Before the first injection: ${tests.join(', ')}`, 'Tests before triamcinolone (Keloid Care pathway)')];
  if (ctx.patient.sex == null && (age == null || childBearingAge)) inv.push(L('Record the sex and age: a pregnancy test is needed for women aged 15–49 before triamcinolone', 'Tests before triamcinolone (Keloid Care pathway)'));
  return { problem: { treatment: lines, investigations: inv } };
};

const counselling: PlanRule = ctx => (ctx.phase === 'wound_review' || ctx.phase === 'follow_up' ? { counselling: [
  P('Silicone and pressure', 'Use the silicone gel or sheet every day and the pressure device as shown; they work only with daily use for months.', SCAR_BASIS),
  P('Injections', 'The injection goes into the scar every 4–6 weeks. The skin around it can become thinner or lighter; tell us if you notice this.', SCAR_BASIS),
  P('Prevention', 'Avoid new piercings, tattoos and cuts where you can; any future operation should be planned to prevent another keloid.', SCAR_BASIS),
] } : null);

// ── The module ──────────────────────────────────────────────────────────────

const base: ProcedureModule = {
  id: ID,
  name: 'Keloid / hypertrophic scar review',
  summary: 'Keloids and hypertrophic scars: keloid or hypertrophic, site and recurrence risk, VSS and POSAS, silicone, pressure, intralesional triamcinolone with its dose limit and pre-treatment tests, excision only with an adjuvant, radiotherapy — with the full treatment plan built as you go.',
  group: 'other',
  phases: ['wound_review', 'follow_up'],
  problemLabel: 'Keloid / hypertrophic scar',
  basis: [
    SCAR_BASIS,
    'Vancouver Scar Scale and POSAS v2.0 — via the Scar Monitor\'s scales',
    'NICE NG89 VTE prophylaxis (2018, updated 2019); NICE CG174 IV fluids in adults',
    'ICD-10-CM (CDC / NCHS) diagnosis codes',
  ],
  catalog: { educationId: 'SCAR-001', patientEducationIds: ['keloid-management'] },
  sections: {
    wound_review: [KIND, A.section(KP.details), A.section(KP.scarNow), A.section(KP.history)],
    follow_up: [KIND, A.section(KP.details), A.section(KP.scarNow), A.section(KP.response)],
  },
  carryForward: [f('scar_kind'), ...KP.carryForward.map(A.toNew)],
  scores: KP.scores.map(A.score),
  planRules: [keloidGoals, keloidPlan, keloidOptions, keloidFollowUp, hypertrophicPlan, steroidSafety, counselling, diabetesNsaidBlock],
  avoidNsaids: ctx => (diabetesRecorded(ctx) ? NSAID_BLOCK_TEXT : null),
  followUp: {
    wound_review: [{ when: '4–6 weeks', purpose: 'Response; next injection; silicone and pressure use' }],
    follow_up: [{ when: '4–6 weeks', schedule: { kind: 'once', startDay: 28, from: 'operation' }, purpose: 'Response; next injection, then every 3 months for 1–2 years' }],
  },
  handoffs: [
    { label: 'Keloid Care (treatment plan, injection schedule, tests)', route: '/keloid-care', phases: ['wound_review', 'follow_up'] },
    { label: 'Scar Monitor (photographs, VSS / POSAS trend)', route: '/scar-monitor', phases: ['wound_review', 'follow_up'] },
    { label: 'Keloid excision with adjuvant (pre-operative)', moduleId: KP.id, targetPhase: 'pre_op', phases: ['wound_review', 'follow_up'], when: 'Excision is planned' },
  ],
};

const ungoverned: ProcedureModule = defineConditionModule(base, {
  chipLabel: 'Keloid / hypertrophic scar',
  phases: ['wound_review', 'follow_up'],
  diagnoses: keloidDiagnoses,
  diabetes: diabetesRecorded,
});

/** Review governance (stage 4): must-review and must-not-miss lists, owner-confirmed 29 Dec 2026 (condition/governanceNine.ts). */
export const keloidScarReview: ProcedureModule = withGovernance(ungoverned, GOVERNANCE_NINE['keloid_scar_review']);
