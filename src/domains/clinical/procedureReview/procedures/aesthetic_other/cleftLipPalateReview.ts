/**
 * Cleft lip / palate review — a condition review (owner request
 * 28 Dec 2026, stage 3 of the 12). Opened from "Open with this patient".
 *
 * The cleft content is the cleft lip and palate module's
 * (aesthetic_other/cleftLipPalate.ts, CLEFT_PARTS), reused through
 * condition/adapt.ts, not copied: the cleft, associated anomalies, airway,
 * feeding, the rule of 10s, palate timing, hearing, speech, teeth, the cleft
 * team and the follow-up rules stay in one place. The first review
 * (wound_review) runs the pre-operative rules; a follow-up runs the cleft
 * follow-up rules. New here (owner-confirmed 29 Dec 2026): the short core / "More detail" split,
 * the weight trend, the timing line, the diagnosis codes, the must-not-miss
 * list and the governance items. A child's review: no adult defaults.
 */
import type { EncounterField, EncounterSection } from '../../../data/encounterModel';
import type { PlanContext, PlanRule, ProcedureModule } from '../../types';
import { chosen, isOneOf } from '../../core/answers';
import { G, L } from '../../ruleKit';
import { defineConditionModule } from '../../condition/define';
import { namespaceAdapter } from '../../condition/adapt';
import type { ConditionDiagnosis } from '../../condition/types';
import { pickFields, otherFields, ruleAtPhase } from '../../condition/reuse';
import { infantDoseCaution } from '../../condition/paediatric';
import { withGovernance, type MustNotMiss } from '../../governance';
import { CLEFT_PARTS } from './cleftLipPalate';

export const CLEFT_REVIEW_ID = 'cleft_lip_palate_review';
const ID = CLEFT_REVIEW_ID;
const f = (id: string) => `${ID}.${id}`;
const S = CLEFT_PARTS;
const A = namespaceAdapter(S.ID, ID);
const o = (id: string) => `${S.ID}.${id}`;
const BASIS = 'ACPA 2018; NICE NG75; WHO growth standards';
const why = (t: string) => `${t} (${BASIS})`;

// ── Questions: a short core, the rest under "More detail" ───────────────────

const NEXT_OP: EncounterField = { ...A.field(S.OPERATION), label: 'Next cleft operation planned' };

const WEIGHT_TREND: EncounterField = {
  id: f('weight_trend'), label: 'Weight on the growth chart', kind: 'select', important: true,
  help: 'Plot today\'s weight on the WHO chart (Growth charts).',
  options: [
    { value: 'gaining', label: 'Gaining, following a centile' },
    { value: 'slow', label: 'Static or falling across centiles', flag: 'amber', flagReason: 'Faltering growth: feeding review this week and weekly weights.' },
    { value: 'losing', label: 'Losing weight, or below birth weight after 2 weeks', flag: 'red', flagReason: 'Weight loss in a baby with a cleft: feeding team and paediatrics now; consider tube feeding.' },
    { value: 'not_weighed', label: 'Not weighed today', flag: 'amber', flagReason: 'Weigh and plot at every visit.' },
  ],
};

const READY_CORE = ['airway', 'feeding'].map(o);
const CORE: EncounterSection = {
  id: f('core'),
  title: 'The cleft and the child',
  intent: 'The short core: the cleft, other conditions, breathing, feeding and growth, and the next operation. Ears, infections, immunisations and the cleft team are under "More detail".',
  fields: [
    ...pickFields([S.DETAILS], [o('cleft'), o('side'), o('associated'), o('age_weeks')]).map(A.field),
    ...pickFields([S.READINESS], READY_CORE).map(A.field),
    WEIGHT_TREND,
    NEXT_OP,
  ],
};
const MORE: EncounterSection = {
  id: f('more'), title: 'Ears, infections, immunisations and the cleft team', detail: true,
  fields: otherFields(S.READINESS, READY_CORE).map(A.field),
};

const FU_CORE_IDS = ['lip_result', 'fistula', 'speech', 'hearing_fu'].map(o);
const FU_CORE: EncounterSection = {
  id: f('fu_core'),
  title: 'Since the last review',
  intent: 'Growth, the repair, speech and hearing at every visit.',
  fields: [A.field(S.CLEFT), WEIGHT_TREND, ...pickFields([S.FU], FU_CORE_IDS).map(A.field)],
};
const FU_MORE: EncounterSection = {
  id: f('fu_more'), title: 'Teeth, wellbeing and the next operation', detail: true,
  fields: [...otherFields(S.FU, FU_CORE_IDS).map(A.field), NEXT_OP],
};

// ── Diagnoses (ICD-10-CM) ───────────────────────────────────────────────────

const CODE: Record<string, [string, string]> = {
  ucl_incomplete: ['Q36.9', 'Cleft lip, unilateral'],
  ucl_complete: ['Q36.9', 'Cleft lip, unilateral'],
  bcl: ['Q36.0', 'Cleft lip, bilateral'],
  uclp: ['Q37.5', 'Cleft hard and soft palate with unilateral cleft lip'],
  bclp: ['Q37.4', 'Cleft hard and soft palate with bilateral cleft lip'],
  cp: ['Q35.9', 'Cleft palate, unspecified (hard and / or soft)'],
  smcp: ['Q35.9', 'Cleft palate, unspecified (submucous cleft)'],
};
export const CLEFT_REVIEW_CODES = CODE;

export function cleftDiagnoses(ctx: PlanContext): ConditionDiagnosis[] {
  const a = ctx.answers;
  const c = a[f('cleft')];
  const code = typeof c === 'string' ? CODE[c] : undefined;
  const out: ConditionDiagnosis[] = [code
    ? { problem: 'Cleft lip and / or palate', code: code[0], primary: true, why: code[1] }
    : { problem: 'Cleft lip and / or palate', primary: true, why: 'record the type of cleft' }];
  if (chosen(a, f('associated')).includes('pierre_robin')) {
    out.push({ problem: 'Pierre Robin sequence', code: 'Q87.0', why: 'Pierre Robin sequence (congenital malformation syndrome affecting facial appearance)',
      goal: L('Keep the airway safe: positioning, oximetry and the airway plan', why('Pierre Robin sequence'), 'urgent') });
  }
  if (isOneOf(a, f('weight_trend'), 'slow', 'losing')) {
    out.push({ problem: 'Faltering growth', code: 'R62.51', why: 'Failure to thrive (child): static or falling weight',
      goal: L('Back on the growth centile with a feeding plan that works', why('Faltering growth')) });
  }
  return out;
}

// ── Must not miss ───────────────────────────────────────────────────────────

export const CLEFT_MUST_NOT_MISS: MustNotMiss[] = [
  { id: 'airway', diagnosis: 'Airway obstruction (Pierre Robin sequence, small jaw)', ask: 'snoring, pauses in breathing, noisy breathing, chest in-drawing, blue spells or tiring during feeds?',
    ifSuspected: 'Lie on the side or front; pulse oximetry (overnight); ENT and senior paediatric review today; nasopharyngeal airway if desaturating; admit' },
  { id: 'ftt', diagnosis: 'Failure to thrive', ask: 'below birth weight after 2 weeks, falling across centiles, feeds taking over 30–40 minutes, or few wet nappies?',
    ifSuspected: 'Cleft nurse / feeding review now; weekly weights; paediatric dietitian; nasogastric feeding if still losing; look for a syndrome or heart problem' },
  { id: 'aspiration', diagnosis: 'Aspiration with feeds', ask: 'coughing, choking or colour change during feeds, milk from the nose with distress, or repeated chest infections?',
    ifSuspected: 'Feeding and swallow assessment; chest examination (chest X-ray if signs); change the feeding method; treat a chest infection' },
  { id: 'cardiac_22q11', diagnosis: 'Heart anomaly or 22q11.2 deletion', ask: 'a heart murmur, blue colour, sweating or breathlessness with feeds, low calcium (jitteriness, fits), repeated infections or other anomalies?',
    ifSuspected: 'Echocardiogram and cardiology before any anaesthetic; calcium and full blood count; clinical genetics (22q11.2 testing where available)' },
];

// ── Rules ───────────────────────────────────────────────────────────────────

const R = S.rules;
const AT = (ph: PlanContext['phase']) => ph === 'wound_review' || ph === 'follow_up';

const timing: PlanRule = ctx => (ctx.phase === 'wound_review' ? { problem: { goals: [
  L('Usual cleft-team timing: lip repair from about 3 months when the rule of 10s is met; palate repair by 6–12 months; speech checks at about 3 and 5 years; alveolar bone graft at 8–11 years', why('Cleft-team timing')),
] } } : null);

const growth: PlanRule = ctx => {
  if (!AT(ctx.phase)) return null;
  const a = ctx.answers;
  if (isOneOf(a, f('weight_trend'), 'losing')) {
    return { general: [G('Nutrition',
      L('Weight loss: cleft nurse / feeding team and paediatrics today; feeding plan with the paediatric dietitian (expressed breast milk or formula by squeezable cleft bottle; fortified feeds as the dietitian advises); nasogastric feeding if intake stays low; weigh twice a week', why('Weight loss'), 'urgent'),
    )] };
  }
  if (isOneOf(a, f('weight_trend'), 'slow')) {
    return { general: [G('Nutrition',
      L('Faltering growth: feeding review this week (method, volume, time per feed), paediatric dietitian, weekly weights until back on the centile', why('Faltering growth')),
    )] };
  }
  if (isOneOf(a, f('weight_trend'), 'not_weighed')) return { general: [G('Nutrition', L('Weigh today and plot on the WHO growth chart', why('Growth not checked')))] };
  return null;
};

const feedingTeach: PlanRule = ctx => (ctx.phase === 'wound_review' ? { general: [G('Patient education',
  L('Feeding teaching: feed sitting upright (45–60°), small frequent feeds, burp often; a squeezable cleft bottle or cup / spoon if the baby cannot suck; breastfeeding or expressed breast milk where possible', why('Cleft feeding')),
)] } : null);

// ── The module ──────────────────────────────────────────────────────────────

const base: ProcedureModule = {
  id: ID,
  name: 'Cleft lip / palate review',
  summary: 'A child with a cleft lip and / or palate: associated conditions, airway, feeding and growth, timing of each operation, hearing, speech, teeth and the cleft team.',
  group: 'other',
  phases: ['wound_review', 'follow_up'],
  problemLabel: 'Cleft lip and / or palate',
  basis: [
    'American Cleft Palate-Craniofacial Association. Parameters for evaluation and treatment of patients with cleft lip/palate or other craniofacial differences (revised 2018)',
    'NICE NG75 Faltering growth (2017); WHO Child Growth Standards (2006)',
    'Wilhelmsen HR, Musgrave RH 1966 (the rule of 10s)',
    'ICD-10-CM (CDC / NCHS) diagnosis codes',
  ],
  catalog: { educationId: 'CONGEN-001', patientEducationIds: ['cleft-lip-palate'] },
  paediatric: true,
  sections: {
    wound_review: [CORE, MORE],
    follow_up: [FU_CORE, FU_MORE],
  },
  excludeCore: {
    wound_review: ['wound_assessment', 'wound_infection', 'wound_dressing', 'healing_barriers'],
  },
  detailCore: {
    wound_review: ['patient_factors', 'nutrition', 'pressure', 'pain', 'psychology', 'social', 'vte'],
    follow_up: ['nutrition', 'pain', 'psychology', 'vte'],
  },
  carryForward: [f('cleft'), f('side'), f('associated'), f('operation')],
  scores: [],
  planRules: [
    A.rule(R.goals), timing,
    ruleAtPhase(A.rule(R.preOp), 'wound_review', 'pre_op'),
    ruleAtPhase(A.rule(R.followUp), 'follow_up', 'follow_up'),
    growth, feedingTeach, infantDoseCaution,
  ],
  followUp: {
    wound_review: [{ when: 'Every 2–4 weeks until the lip repair (weekly weights while feeding is hard)', purpose: 'Feeding, weight, airway and readiness for the operation' }],
    follow_up: [{ when: 'Every 6–12 months (cleft team)', schedule: { kind: 'next', startDay: 180, everyDays: 180, from: 'operation' }, purpose: 'Growth, hearing, speech, teeth and wellbeing' }],
  },
  handoffs: [
    { label: 'Cleft lip and palate repair (operation)', moduleId: 'cleft_lip_palate', targetPhase: 'pre_op', phases: ['wound_review', 'follow_up'], when: 'Listing for the operation: consent, rule of 10s on the day' },
    { label: 'Growth charts', route: '/growth', phases: ['wound_review', 'follow_up'], when: 'Plot the weight on the WHO chart' },
    { label: 'Nutrition', route: '/nutrition', phases: ['wound_review', 'follow_up'], when: 'Faltering growth or feeding difficulty' },
    { label: 'MDT (cleft team)', route: '/mdt', phases: ['wound_review', 'follow_up'], when: 'Cleft-team planning' },
  ],
};

export const cleftLipPalateReview: ProcedureModule = withGovernance(defineConditionModule(base, {
  chipLabel: 'Cleft lip / palate',
  phases: ['wound_review', 'follow_up'],
  diagnoses: cleftDiagnoses,
}), {
  phases: ['wound_review', 'follow_up'],
  mustReview: {
    wound_review: [f('cleft'), f('associated'), f('airway'), f('feeding'), f('weight_trend'), f('operation'), f('hearing'), f('mdt'), f('care_setting')],
    follow_up: [f('cleft'), f('weight_trend'), f('fistula'), f('speech'), f('hearing_fu'), f('care_setting')],
  },
  mustNotMiss: { wound_review: CLEFT_MUST_NOT_MISS, follow_up: CLEFT_MUST_NOT_MISS.filter(m => m.id === 'ftt' || m.id === 'aspiration') },
  wholePatient: true,
});
