/**
 * Skin cancer in albinism review — a condition review (DRAFT, owner request
 * 28 Dec 2026). Opened from "Open with this patient".
 *
 * People with oculocutaneous albinism develop actinic keratoses and
 * keratinocyte cancers (mostly cSCC) from early adulthood. This review is
 * the surveillance visit: lesion map, actinic keratoses, suspicious lesions,
 * the nodes, the sun-protection kit and its supply, outdoor work, low
 * vision, support and safety. A lesion being biopsied or excised today is
 * planned with the skin tumour excision module's sections and rules
 * (oncology/skinTumourExcision.ts, SKIN_TUMOUR_PARTS), reused through
 * condition/adapt.ts with the albinism predisposition set, not copied.
 * New here, and DRAFT: the surveillance questions, the rules below (AK
 * treatment, biopsy triggers, SPF 50+, the 3- or 6-monthly interval,
 * large print), the codes, the must-not-miss list and the governance items.
 */
import type { EncounterAnswers, EncounterField, EncounterSection } from '../../../data/encounterModel';
import type { PlanContext, PlanContribution, PlanRule, ProcedureModule, RuleLine, ScoreRule } from '../../types';
import { answered, chosen, isOneOf } from '../../core/answers';
import { G, L, P, merge } from '../../ruleKit';
import { defineConditionModule } from '../../condition/define';
import { namespaceAdapter } from '../../condition/adapt';
import type { ConditionDiagnosis } from '../../condition/types';
import { otherFields } from '../../condition/reuse';
import { withGovernance, type MustNotMiss } from '../../governance';
import { SKIN_TUMOUR_PARTS } from './skinTumourExcision';

export const ALBINISM_REVIEW_ID = 'albinism_skin_review';
const ID = ALBINISM_REVIEW_ID;
const f = (id: string) => `${ID}.${id}`;
const S = SKIN_TUMOUR_PARTS;
const A = namespaceAdapter(S.ID, ID);
const o = (id: string) => `${S.ID}.${id}`;
const BASIS = 'Albinism skin care: BAD actinic keratosis guideline 2017; NCCN BCC / cSCC; Kiprono 2014; Lekalakala 2015 (DRAFT)';

// ── The surveillance core (own questions) ───────────────────────────────────

const NODES = A.field(S.FEATURES.fields.find(x => x.id === o('nodes'))!);

const SKIN_CHECK: EncounterSection = {
  id: f('skin_check'),
  title: 'Skin check',
  intent: 'A full skin examination at every visit, in good light, including the scalp, ears, lips and back.',
  fields: [
    {
      id: f('oca_type'), label: 'Albinism type (if known)', kind: 'select',
      options: [
        { value: 'oca1', label: 'OCA1 (tyrosinase-negative)' }, { value: 'oca2', label: 'OCA2 (tyrosinase-positive; commonest in Africa)' },
        { value: 'oca_other', label: 'Other type' }, { value: 'unknown', label: 'Oculocutaneous, type not known' },
      ],
    },
    {
      id: f('lesion_regions'), label: 'Areas with keratoses or lesions (the lesion map)', kind: 'multiselect', important: true,
      options: [
        { value: 'none', label: 'No lesions anywhere' },
        { value: 'face', label: 'Face' }, { value: 'ears', label: 'Ears' }, { value: 'lips', label: 'Lips' }, { value: 'scalp', label: 'Scalp' },
        { value: 'neck', label: 'Neck' }, { value: 'shoulders_back', label: 'Shoulders / back' }, { value: 'chest', label: 'Chest' },
        { value: 'arms_hands', label: 'Arms / hands' }, { value: 'legs', label: 'Legs' },
      ],
    },
    {
      id: f('ak_count'), label: 'Actinic keratoses (rough, scaly patches)', kind: 'select', important: true,
      options: [
        { value: 'none', label: 'None' }, { value: 'few', label: '1–5' }, { value: 'several', label: '6–20' },
        { value: 'many', label: 'More than 20 / a whole field of sun damage', flag: 'amber', flagReason: 'Field change: field treatment and 3-monthly checks.' },
      ],
    },
    {
      id: f('suspicious'), label: 'Lesions that need a biopsy (tick all)', kind: 'multiselect', important: true,
      options: [
        { value: 'none', label: 'None' },
        { value: 'non_healing', label: 'A sore that has not healed in 4 weeks', flag: 'red', flagReason: 'Non-healing for 4 weeks: biopsy within 2 weeks (possible cSCC).' },
        { value: 'nodular', label: 'A thickened, raised or nodular lesion', flag: 'red', flagReason: 'Nodular or thickened lesion: biopsy within 2 weeks.' },
        { value: 'ulcerated', label: 'Ulcerated or bleeding', flag: 'red', flagReason: 'Ulcerated or bleeding lesion: biopsy within 2 weeks.' },
        { value: 'rapid', label: 'Growing quickly over weeks', flag: 'red', flagReason: 'Rapid growth: treat as cSCC until the biopsy says otherwise.' },
        { value: 'pearly', label: 'Pearly / translucent with rolled edges (possible BCC)', flag: 'amber', flagReason: 'Possible BCC: biopsy.' },
        { value: 'pink_changing', label: 'Pink, red or light-brown, new or changing (possible amelanotic melanoma)', flag: 'red', flagReason: 'Possible amelanotic melanoma: excision biopsy with a 2 mm margin.' },
      ],
    },
    {
      id: f('previous_cancer'), label: 'Skin cancer before', kind: 'select', important: true,
      options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'unknown', label: 'Not known' }],
    },
    NODES,
    {
      id: f('lesion_action'), label: 'A lesion to biopsy or remove today', kind: 'select', important: true,
      help: 'For a biopsy or excision, answer the lesion questions under "More detail: Lesion" (from the skin tumour review).',
      options: [{ value: 'none', label: 'No — surveillance only' }, { value: 'biopsy', label: 'Biopsy' }, { value: 'excision', label: 'Excision' }],
    },
  ],
};

const SUN: EncounterSection = {
  id: f('sun'),
  title: 'Sun protection',
  fields: [
    {
      id: f('sunscreen'), label: 'Sunscreen', kind: 'select', important: true,
      options: [
        { value: 'daily', label: 'Every day, SPF 30 or more' }, { value: 'sometimes', label: 'Sometimes' },
        { value: 'never', label: 'Never', flag: 'amber', flagReason: 'No sunscreen: UV drives keratoses and skin cancer.' },
        { value: 'no_supply', label: 'Cannot get or afford it', flag: 'amber', flagReason: 'No supply: link to a support programme for free sunscreen.' },
      ],
    },
    {
      id: f('cover'), label: 'Also uses (tick all)', kind: 'multiselect',
      options: [
        { value: 'none', label: 'None of these' }, { value: 'hat', label: 'Wide-brimmed hat' }, { value: 'long_sleeves', label: 'Long sleeves and trousers' },
        { value: 'sunglasses', label: 'UV sunglasses' }, { value: 'shade', label: 'Stays in the shade 10:00–16:00' },
      ],
    },
    {
      id: f('outdoor'), label: 'Time outdoors (work, school, travel)', kind: 'select', important: true,
      options: [
        { value: 'mostly_indoor', label: 'Mostly indoors' }, { value: 'some', label: 'Some time outdoors' },
        { value: 'mostly_outdoor', label: 'Mostly outdoors (farming, trading, hawking…)', flag: 'amber', flagReason: 'Outdoor work: highest UV dose — discuss work options and full cover.' },
      ],
    },
  ],
};

const SUPPORT: EncounterSection = {
  id: f('support'),
  title: 'Vision, support and safety',
  detail: true,
  fields: [
    {
      id: f('large_print'), label: 'Reads small print with difficulty (needs large print)', kind: 'select', important: true,
      options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }],
    },
    {
      id: f('vision_care'), label: 'Eye and low-vision care', kind: 'select',
      options: [
        { value: 'has_care', label: 'Seen; has glasses / low-vision aids' }, { value: 'none', label: 'None' }, { value: 'not_assessed', label: 'Not known' },
      ],
    },
    {
      id: f('programme'), label: 'Albinism support programme (sunscreen supply, skin checks)', kind: 'select',
      options: [{ value: 'enrolled', label: 'Enrolled' }, { value: 'not_enrolled', label: 'Not enrolled' }, { value: 'none_available', label: 'None available nearby' }],
    },
    {
      id: f('psychosocial'), label: 'Wellbeing and safety (tick all)', kind: 'multiselect',
      options: [
        { value: 'none', label: 'No concerns' },
        { value: 'stigma', label: 'Stigma, bullying or discrimination' },
        { value: 'low_mood', label: 'Low mood or anxiety' },
        { value: 'isolation', label: 'Isolated / out of school or work' },
        { value: 'safety', label: 'Threats, attacks or fear for safety', flag: 'red', flagReason: 'Safety concern: social work and the support organisation today; police if threatened.' },
      ],
    },
    { id: f('lesion_notes'), label: 'Lesion map notes (site, size and type of each lesion)', kind: 'text' },
  ],
};

// ── A lesion being treated (the skin tumour module's sections) ──────────────

const lesionSection = (s: EncounterSection, title: string, drop: string[] = []): EncounterSection => ({
  ...A.section(s), id: f(`lesion_${s.id.split('.').pop()}`), title: `Lesion: ${title}`, detail: true,
  fields: otherFields(s, drop).map(A.field),
});
const LESION_DETAILS = lesionSection(S.DETAILS, 'the lesion', [o('predisposition')]);
const LESION_FEATURES = lesionSection(S.FEATURES, 'features', [o('nodes')]);
const LESION_PLAN = lesionSection(S.BIOPSY_PLAN, 'diagnosis, margin and closure');
const LESION_PATH = lesionSection(S.PATH_FEATURES, 'histology of a treated lesion');

// ── Reuse: the skin tumour rules with albinism set ──────────────────────────

const treating = (a: EncounterAnswers) => isOneOf(a, f('lesion_action'), 'biopsy', 'excision');
const histologyIn = (a: EncounterAnswers) => answered(a, f('histology'));
const withAlbinism = (a: EncounterAnswers): EncounterAnswers => ({ ...a, [f('predisposition')]: ['albinism'] });

const reused = (r: PlanRule, phase: PlanContext['phase'], as: PlanContext['phase'], when: (a: EncounterAnswers) => boolean): PlanRule => {
  const adapted = A.rule(r);
  return ctx => (ctx.phase === phase && when(ctx.answers) ? adapted({ ...ctx, phase: as, answers: withAlbinism(ctx.answers) }) : null);
};
const reusedScore = (s: ScoreRule): ScoreRule => {
  const adapted = A.score(s);
  return input => (input.phase === 'wound_review' && treating(input.answers) ? adapted({ ...input, phase: 'pre_op', answers: withAlbinism(input.answers) })
    : input.phase === 'follow_up' && histologyIn(input.answers) ? adapted({ ...input, phase: 'follow_up', answers: withAlbinism(input.answers) }) : null);
};

// ── Own rules (DRAFT) ───────────────────────────────────────────────────────

const why = (t: string) => `${t} (${BASIS})`;

export function surveillanceInterval(a: EncounterAnswers): { months: 3 | 6; because: string } {
  const prev = a[f('previous_cancer')];
  if (prev === 'yes') return { months: 3, because: 'previous skin cancer' };
  if (isOneOf(a, f('ak_count'), 'several', 'many')) return { months: 3, because: 'many actinic keratoses' };
  if (chosen(a, f('suspicious')).length) return { months: 3, because: 'a suspicious lesion today' };
  if (prev !== 'no') return { months: 3, because: 'previous skin cancer not yet recorded' };
  if (!answered(a, f('ak_count'))) return { months: 3, because: 'actinic keratoses not yet recorded' };
  return { months: 6, because: 'no previous cancer and few or no keratoses' };
}

const care: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const a = ctx.answers;
  const sus = chosen(a, f('suspicious'));
  const cover = chosen(a, f('cover'));
  const psych = chosen(a, f('psychosocial'));
  const treatment: RuleLine[] = [];
  const inv: RuleLine[] = [];
  const refs: RuleLine[] = [];
  const parts: (PlanContribution | false | null)[] = [];

  const ak = a[f('ak_count')];
  if (ak === 'few') treatment.push(L('Treat the actinic keratoses: cryotherapy (liquid nitrogen) to each, or topical 5-fluorouracil 5% cream to the area once or twice daily for 3–4 weeks', why('1–5 actinic keratoses')));
  if (ak === 'several' || ak === 'many') treatment.push(L('Field treatment of the sun-damaged area: topical 5-fluorouracil 5% cream once or twice daily for 3–4 weeks (or imiquimod 5% three times a week for 4 weeks), area by area; cryotherapy for thick lesions; biopsy any that do not clear', why(ak === 'many' ? 'Field change' : '6–20 actinic keratoses')));
  if (!answered(a, f('ak_count'))) inv.push(L('Full skin examination: record the actinic keratoses', 'Actinic keratoses not recorded', 'urgent'));

  const biopsyTriggers = sus.filter(s => ['non_healing', 'nodular', 'ulcerated', 'rapid', 'pearly'].includes(s));
  if (biopsyTriggers.length && !treating(a)) {
    inv.push(L('Biopsy within 2 weeks (punch or incisional; excision biopsy if small) of each lesion that is non-healing for 4 weeks, nodular, ulcerated, bleeding or growing; send with "albinism" on the form', why(`Biopsy triggers: ${biopsyTriggers.join(', ').replace(/_/g, ' ')}`), 'urgent'));
  }
  if (sus.includes('pink_changing')) {
    inv.push(L('Possible amelanotic melanoma: excision biopsy with a 2 mm margin and primary closure (no flap or wide excision until the histology is back); then the Melanoma WLE review if confirmed', why('Pink / changing lesion — melanoma in albinism is often amelanotic'), 'urgent'));
  }
  if (isOneOf(a, f('nodes'), 'palpable') && !treating(a)) {
    inv.push(L('Ultrasound of the nodal basin with FNA or core biopsy; skin-cancer MDT', why('Palpable regional node'), 'urgent'));
  }

  const sunLines: RuleLine[] = [];
  if (ctx.phase === 'wound_review' || !isOneOf(a, f('sunscreen'), 'daily') || !cover.includes('hat') || !cover.includes('long_sleeves')) {
    sunLines.push(L('Sun-protection kit and teaching: broad-spectrum (UVA and UVB) SPF 50+ sunscreen on all exposed skin 20 minutes before going out and every 2 hours outdoors; wide-brimmed hat; long sleeves and trousers of tightly woven cloth; UV-protective sunglasses; shade between 10:00 and 16:00', why('Albinism: UV protection is the main prevention')));
  }
  if (isOneOf(a, f('sunscreen'), 'no_supply', 'never') || isOneOf(a, f('programme'), 'not_enrolled')) {
    refs.push(L('Link to an albinism support programme or association for a regular free sunscreen supply and skin checks', why(isOneOf(a, f('sunscreen'), 'no_supply') ? 'Cannot get or afford sunscreen' : 'No regular supply')));
  }
  if (isOneOf(a, f('outdoor'), 'mostly_outdoor')) {
    parts.push({ counselling: [P('Outdoor work', 'Most of the sun damage comes from working outdoors. Talk about indoor or shaded work, working early or late in the day, and full cover when outside. We can write to an employer or school.', `${BASIS}`)] });
  }

  const iv = surveillanceInterval(a);
  const monitoring = [L(`Full skin examination every ${iv.months} months for life, with the lesion map updated each time`, why(`Surveillance every ${iv.months} months: ${iv.because}`))];

  if (!isOneOf(a, f('large_print'), 'no')) {
    parts.push({ general: [G('Patient education', L('Give the handout in large print (tick "Large print" on the handout) and read it through with the patient', why(isOneOf(a, f('large_print'), 'yes') ? 'Low vision' : 'Reading ability not recorded: large print until asked')))] });
  }
  if (!isOneOf(a, f('vision_care'), 'has_care')) refs.push(L('Ophthalmology / low-vision clinic: refraction, tinted lenses and magnifiers', why('Albinism: reduced visual acuity and light sensitivity')));
  if (psych.includes('safety')) refs.push(L('Safety: social work and the albinism support organisation today; record the threat; involve the police if threatened', why('Safety concern'), 'urgent'));
  if (psych.some(p => ['stigma', 'low_mood', 'isolation'].includes(p))) {
    parts.push({ general: [G('Psychology and wellbeing', L('Psychological support and peer support (albinism association); school or workplace advocacy for stigma', why(`Wellbeing: ${psych.filter(p => p !== 'safety').join(', ').replace(/_/g, ' ')}`)))] });
  }

  return merge(
    { problem: { goals: [
      L('No skin cancer missed: every suspicious lesion biopsied within 2 weeks', why('Albinism skin surveillance')),
      L('Fewer new keratoses and cancers: daily sun protection with a steady sunscreen supply', why('Albinism skin surveillance')),
    ], treatment, investigations: inv, referrals: refs, monitoring } },
    sunLines.length > 0 && { general: [G('Patient education', ...sunLines)] },
    ctx.phase === 'wound_review' && { counselling: [P('Albinism and the skin', 'Skin cancers are common with albinism but can be caught early: daily sunscreen and cover, a skin check every few months, and come back early for any sore that does not heal in 4 weeks.', BASIS)] },
    ...parts,
  );
};

// ── Diagnoses (ICD-10-CM) ───────────────────────────────────────────────────

const OCA_CODE: Record<string, string> = { oca1: 'E70.320', oca2: 'E70.321', oca_other: 'E70.328', unknown: 'E70.329' };
const HISTO_CODE: Record<string, [string, string]> = {
  bcc_low: ['C44.91', 'Basal cell carcinoma of skin'], bcc_high: ['C44.91', 'Basal cell carcinoma of skin'],
  scc_well: ['C44.92', 'Squamous cell carcinoma of skin'], scc_mod: ['C44.92', 'Squamous cell carcinoma of skin'],
  scc_poor: ['C44.92', 'Squamous cell carcinoma of skin'], ka: ['C44.92', 'Squamous cell carcinoma of skin'],
  scc_insitu: ['D04.9', 'Carcinoma in situ of skin'], melanoma: ['C43.9', 'Malignant melanoma of skin'],
};
export const ALBINISM_CODES = { OCA_CODE, HISTO_CODE, AK: 'L57.0' };

export function albinismDiagnoses(ctx: PlanContext): ConditionDiagnosis[] {
  const a = ctx.answers;
  const t = a[f('oca_type')];
  const out: ConditionDiagnosis[] = [{
    problem: 'Oculocutaneous albinism', code: typeof t === 'string' ? OCA_CODE[t] : 'E70.329', primary: true,
    why: typeof t === 'string' && OCA_CODE[t] ? 'Albinism type as recorded' : 'Oculocutaneous albinism, type not recorded',
  }];
  if (isOneOf(a, f('ak_count'), 'few', 'several', 'many')) {
    out.push({ problem: 'Actinic keratoses', code: 'L57.0', why: 'Actinic keratoses on examination', goal: L('Clear the actinic keratoses', why('Actinic keratoses')) });
  }
  const h = a[f('histology')];
  const c = typeof h === 'string' ? HISTO_CODE[h] : undefined;
  if (c) out.push({ problem: c[1], code: c[0], why: 'Histology of the treated lesion (site-specific code in the skin tumour review)', goal: L('Treat to clear margins and follow up', why('Skin cancer in albinism')) });
  return out;
}

// ── Must not miss (DRAFT) ───────────────────────────────────────────────────

export const ALBINISM_MUST_NOT_MISS: MustNotMiss[] = [
  { id: 'scc', diagnosis: 'Squamous cell carcinoma', ask: 'a thickened, crusted, nodular or ulcerated lesion, or a sore that has not healed in 4 weeks (look at the head, neck, ears and lips)?',
    ifSuspected: 'Biopsy within 2 weeks; then the skin tumour review for margins and nodes' },
  { id: 'bcc', diagnosis: 'Basal cell carcinoma', ask: 'a pearly or translucent papule with rolled edges or fine vessels, or a scar-like patch on the face?',
    ifSuspected: 'Biopsy; then the skin tumour review' },
  { id: 'melanoma', diagnosis: 'Melanoma (often amelanotic in albinism)', ask: 'a pink, red or light-brown lesion that is new, growing, changing or irregular?',
    ifSuspected: 'Excision biopsy with a 2 mm margin; then the Melanoma WLE review' },
];

// ── The module ──────────────────────────────────────────────────────────────

const base: ProcedureModule = {
  id: ID,
  name: 'Skin cancer in albinism review',
  summary: 'Albinism skin surveillance: lesion map, actinic keratoses, biopsy triggers, nodes, the sun-protection kit and supply, outdoor work, low vision, support and safety — and the skin tumour plan for any lesion treated today.',
  group: 'oncology',
  phases: ['wound_review', 'follow_up'],
  problemLabel: 'Oculocutaneous albinism — skin cancer surveillance',
  basis: [
    'BAD guideline for actinic keratosis 2017 (de Berker et al.)',
    'NCCN Guidelines: Basal Cell Skin Cancer; Squamous Cell Skin Cancer',
    'Kiprono SK et al. BMC Cancer 2014; Lekalakala PT et al. J Skin Cancer 2015 (skin cancer in African albinism)',
    'ICD-10-CM (CDC / NCHS) diagnosis codes',
  ],
  catalog: { educationId: null, educationNote: 'Counselling points and the condition handout (large print available) are in this review.' },
  sections: {
    wound_review: [SKIN_CHECK, SUN, SUPPORT, LESION_DETAILS, LESION_FEATURES, LESION_PLAN],
    follow_up: [SKIN_CHECK, SUN, SUPPORT, LESION_PATH],
  },
  detailCore: {
    wound_review: ['wound_assessment', 'wound_infection', 'patient_factors', 'healing_barriers', 'nutrition', 'pressure', 'pain', 'psychology', 'social', 'wound_dressing', 'vte'],
    follow_up: ['nutrition', 'pain', 'psychology', 'vte'],
  },
  carryForward: [f('oca_type'), f('previous_cancer'), f('large_print'), f('vision_care'), f('programme'), f('outdoor')],
  scores: S.scores.map(reusedScore),
  planRules: [
    care,
    ...(['triage', 'stagingWorkup', 'marginPlan', 'theatre'] as const).map(k => reused(S.rules[k], 'wound_review', 'pre_op', treating)),
    reused(S.rules.postOp, 'follow_up', 'follow_up', histologyIn),
  ],
  followUp: {
    wound_review: [{ when: 'Every 3 or 6 months (set by the plan); 2 weeks for a biopsy result', purpose: 'Full skin examination, lesion map, sun protection and supply' }],
    follow_up: [{ when: 'Every 3 or 6 months for life', schedule: { kind: 'recall', dueDay: 90, from: 'operation' }, purpose: 'Full skin examination, lesion map, sun protection and supply' }],
  },
  handoffs: [
    { label: 'Skin tumour excision', moduleId: 'skin_tumour_excision', targetPhase: 'pre_op', phases: ['wound_review', 'follow_up'], when: 'Listing a lesion for excision: consent and the operative record' },
    { label: 'Melanoma WLE / SLNB review', moduleId: 'melanoma_wle', targetPhase: 'pre_op', phases: ['wound_review', 'follow_up'], when: 'Melanoma on biopsy' },
    { label: 'Scalp tumour review', moduleId: 'scalp_tumour_review', phases: ['wound_review', 'follow_up'], when: 'A tumour of the scalp' },
  ],
};

export const albinismSkinCancerReview: ProcedureModule = withGovernance(defineConditionModule(base, {
  chipLabel: 'Skin cancer in albinism',
  phases: ['wound_review', 'follow_up'],
  diagnoses: albinismDiagnoses,
  diabetes: ctx => isOneOf(ctx.answers, 'core.diabetes', 'diet', 'oral', 'insulin'),
}), {
  phases: ['wound_review', 'follow_up'],
  mustReview: {
    wound_review: [f('lesion_regions'), f('ak_count'), f('suspicious'), f('previous_cancer'), f('nodes'), f('lesion_action'), f('sunscreen'), f('outdoor'), f('large_print'), f('care_setting')],
    follow_up: [f('lesion_regions'), f('ak_count'), f('suspicious'), f('nodes'), f('sunscreen'), f('large_print'), f('care_setting')],
  },
  mustNotMiss: { wound_review: ALBINISM_MUST_NOT_MISS, follow_up: ALBINISM_MUST_NOT_MISS },
  wholePatient: true,
});

/** Exposed for tests. */
export const ALBINISM_FIELDS: Record<string, EncounterField> = Object.fromEntries([...SKIN_CHECK.fields, ...SUN.fields, ...SUPPORT.fields].map(x => [x.id, x]));
