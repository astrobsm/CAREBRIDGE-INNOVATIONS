/**
 * Scalp tumour review — a condition review (owner-confirmed 29 Dec 2026; request 28 Dec
 * 2026). Opened from "Open with this patient".
 *
 * The content is the scalp tumour excision module's
 * (oncology/scalpTumourExcision.ts, SCALP_PARTS), reused through
 * condition/adapt.ts, not copied: the work-up, margins, staging (AJCC 8
 * scalp cSCC), histology actions and surveillance stay in one place. The
 * first review (wound_review) runs the pre-operative rules; a follow-up runs
 * the histology and surveillance rules. The closure is planned in the Scalp
 * reconstruction review (handoff). New here (owner-confirmed): the short core /
 * "More detail" split, the diagnosis codes, the must-not-miss list and the
 * governance items.
 */
import type { EncounterSection } from '../../../data/encounterModel';
import type { PlanContext, PlanRule, ProcedureModule, ScoreRule } from '../../types';
import { isOneOf, isYes } from '../../core/answers';
import { L } from '../../ruleKit';
import { defineConditionModule } from '../../condition/define';
import { namespaceAdapter } from '../../condition/adapt';
import type { ConditionDiagnosis } from '../../condition/types';
import { pickFields, otherFields, ruleAtPhase, scoreAtPhase } from '../../condition/reuse';
import { withGovernance, type MustNotMiss } from '../../governance';
import { SCALP_PARTS } from './scalpTumourExcision';

export const SCALP_REVIEW_ID = 'scalp_tumour_review';
const ID = SCALP_REVIEW_ID;
const f = (id: string) => `${ID}.${id}`;
const A = namespaceAdapter(SCALP_PARTS.ID, ID);
const o = (id: string) => `${SCALP_PARTS.ID}.${id}`;
const S = SCALP_PARTS;

// ── Questions: a short core, the rest under "More detail" ───────────────────

const CORE_IDS = ['tumour', 'region', 'size_cm', 'presentation'].map(o);
const EXTENT_CORE_IDS = ['fixation', 'pulsatile', 'nodes'].map(o);

const CORE: EncounterSection = {
  id: f('core'),
  title: 'The scalp tumour',
  intent: 'The short core: what it is, where, how big, and whether it is fixed, pulsatile or has spread to the nodes. The rest is under "More detail".',
  fields: [...pickFields([S.DETAILS], CORE_IDS), ...pickFields([S.EXTENT], EXTENT_CORE_IDS)].map(A.field),
};
const MORE_EXTENT: EncounterSection = {
  id: f('more_extent'), title: 'Extent and biopsy', detail: true,
  fields: [...otherFields(S.DETAILS, CORE_IDS), ...otherFields(S.EXTENT, EXTENT_CORE_IDS)].map(A.field),
};
const IMAGING: EncounterSection = { ...A.section(S.IMAGING), detail: true };

const FU_CORE_IDS = ['margin_status'].map(o);
const SURV_CORE_IDS = ['local', 'fu_nodes', 'adjuvant'].map(o);
const FU_CORE: EncounterSection = {
  id: f('fu_core'),
  title: 'Since the excision',
  intent: 'Margins, the scar and the nodes at every visit.',
  fields: [...pickFields([S.DETAILS], [o('tumour')]), ...pickFields([S.HISTOLOGY], FU_CORE_IDS), ...pickFields([S.SURVEILLANCE], SURV_CORE_IDS)].map(A.field),
};
const FU_HISTOLOGY: EncounterSection = {
  id: f('fu_histology'), title: 'Histology detail', detail: true,
  fields: otherFields(S.HISTOLOGY, FU_CORE_IDS).map(A.field),
};
const FU_MORE: EncounterSection = {
  id: f('fu_more'), title: 'Scalp field and the tumour detail', detail: true,
  fields: [...otherFields(S.SURVEILLANCE, SURV_CORE_IDS), ...otherFields(S.DETAILS, [o('tumour')])].map(A.field),
};

// ── Diagnoses (ICD-10-CM) ───────────────────────────────────────────────────

const CODE: Record<string, [string, string]> = {
  bcc: ['C44.41', 'Basal cell carcinoma of skin of scalp and neck'],
  scc: ['C44.42', 'Squamous cell carcinoma of skin of scalp and neck'],
  melanoma: ['C43.4', 'Malignant melanoma of scalp and neck'],
  dfsp: ['C44.49', 'Other specified malignant neoplasm of skin of scalp and neck (DFSP)'],
  adnexal: ['C44.49', 'Other specified malignant neoplasm of skin of scalp and neck'],
  angiosarcoma: ['C49.0', 'Malignant neoplasm of connective and soft tissue of head, face and neck (angiosarcoma)'],
  secondary: ['C79.2', 'Secondary malignant neoplasm of skin'],
  undiagnosed: ['D49.2', 'Neoplasm of unspecified behavior of bone, soft tissue, and skin (no histology yet)'],
};
export const SCALP_REVIEW_CODES = CODE;

export function scalpDiagnoses(ctx: PlanContext): ConditionDiagnosis[] {
  const t = ctx.answers[f('tumour')];
  const c = typeof t === 'string' ? CODE[t] : undefined;
  return [c
    ? { problem: 'Scalp tumour', code: c[0], primary: true, why: c[1] }
    : { problem: 'Scalp tumour', primary: true, why: 'record the tumour type (or "Not yet diagnosed")' }];
}

// ── Must not miss (owner-confirmed 29 Dec 2026, with the metastasis, Marjolin and lymphoma / Merkel additions) ───────────────────────────────────────────────────

export const SCALP_MUST_NOT_MISS: MustNotMiss[] = [
  { id: 'dfsp', diagnosis: 'Dermatofibrosarcoma protuberans', ask: 'a firm plaque or nodule growing slowly over years, or one that came back after a simple excision?',
    ifSuspected: 'Deep incisional biopsy including the subcutis; margin-controlled excision on paraffin sections (NCCN DFSP)' },
  { id: 'angiosarcoma', diagnosis: 'Cutaneous angiosarcoma', ask: 'a bruise-like purple patch, facial or scalp swelling, or bleeding nodules in an older person?',
    ifSuspected: 'Biopsy; MRI of the scalp and CT chest; sarcoma MDT before any surgery' },
  { id: 'melanoma', diagnosis: 'Melanoma (including amelanotic)', ask: 'a pigmented or pink changing lesion, irregular edges or colour, or satellite nodules?',
    ifSuspected: 'Excision biopsy with a 2 mm margin and primary closure; then the Melanoma WLE review' },
  { id: 'calvarial', diagnosis: 'Calvarial or dural invasion', ask: 'fixed to bone, a pulsatile mass, headache, seizures or new neurological signs?',
    ifSuspected: 'CT head (bone windows) and MRI with contrast before excision; plan jointly with neurosurgery' },
  { id: 'metastasis', diagnosis: 'Metastasis to the scalp', ask: 'a known or past cancer (breast, lung, kidney, others), weight loss, or a firm painless nodule that appeared quickly?',
    ifSuspected: 'Ask about and examine for a primary (breasts, chest, abdomen, nodes); biopsy; image (CT chest, abdomen and pelvis) and refer to oncology' },
  { id: 'marjolin', diagnosis: 'Squamous cell cancer in an old burn scar or chronic ulcer (Marjolin ulcer)', ask: 'is the lesion in an old burn scar or a scalp ulcer that has not healed for months, now raised, everted or bleeding?',
    ifSuspected: 'Biopsy the edge and the base (several sites); examine the neck nodes; image the skull if fixed; excise with a wide margin' },
  { id: 'lymphoma_merkel', diagnosis: 'Cutaneous lymphoma or Merkel cell carcinoma', ask: 'a fast-growing, painless, firm red-violet nodule (weeks, not years), or several nodules?',
    ifSuspected: 'Biopsy with immunohistochemistry; examine the nodes; staging imaging; skin cancer or haematology MDT before definitive surgery' },
];

// ── Rules (the excision module's, at the review's phases) ──────────────────

const R = S.rules;
const atReview = (r: PlanRule) => ruleAtPhase(A.rule(r), 'wound_review', 'pre_op');
const atFollowUp = (r: PlanRule, as: PlanContext['phase']) => ruleAtPhase(A.rule(r), 'follow_up', as);

const pulsatileFirst: PlanRule = ctx => (ctx.phase === 'wound_review' && isYes(ctx.answers, f('pulsatile'))
  ? { cautions: ['Pulsatile scalp mass: image before any biopsy or excision (vascular lesion, or calvarial / intracranial extension).'] } : null);

const stagedRecon: PlanRule = ctx => (ctx.phase === 'follow_up' && isOneOf(ctx.answers, f('margin_status'), 'clear')
  ? { problem: { referrals: [L('Margins clear: open the Scalp reconstruction review to plan or record the closure', 'Clear margins')] } } : null);

const sccStage: ScoreRule[] = [
  scoreAtPhase(A.score(S.scalpSccStage), 'wound_review', 'pre_op'),
  scoreAtPhase(A.score(S.scalpSccStage), 'follow_up', 'post_op'),
];

const base: ProcedureModule = {
  id: ID,
  name: 'Scalp tumour review',
  summary: 'Scalp tumours (BCC, cSCC, melanoma, DFSP, angiosarcoma): bone and nerve spread, imaging, margins, staging, histology actions and surveillance — with the closure planned in the Scalp reconstruction review.',
  group: 'oncology',
  phases: ['wound_review', 'follow_up'],
  problemLabel: 'Scalp tumour',
  basis: [
    'NCCN Guidelines: Basal Cell Skin Cancer; Squamous Cell Skin Cancer; Dermatofibrosarcoma Protuberans',
    'BAD cSCC guideline 2020; BAD BCC guideline 2021; ESMO-EURACAN-GENTURIS sarcoma guideline 2021 (angiosarcoma)',
    'AJCC Cancer Staging Manual, 8th edition',
    'ICD-10-CM (CDC / NCHS) diagnosis codes',
  ],
  catalog: { educationId: null, educationNote: 'Counselling points and the condition handout are in this review.' },
  sections: {
    wound_review: [CORE, MORE_EXTENT, IMAGING],
    follow_up: [FU_CORE, FU_HISTOLOGY, FU_MORE],
  },
  detailCore: {
    wound_review: ['wound_assessment', 'wound_infection', 'patient_factors', 'healing_barriers', 'nutrition', 'pressure', 'pain', 'psychology', 'social', 'wound_dressing', 'vte'],
    follow_up: ['nutrition', 'pain', 'psychology', 'vte'],
  },
  carryForward: ['tumour', 'biopsy_result', 'region', 'size_cm', 'presentation', 'margin_status', 'bone_histology', 'pni', 'fibrosarcomatous', 'mdt'].map(f),
  scores: sccStage,
  planRules: [
    A.rule(R.goals), pulsatileFirst,
    atReview(R.workup), atReview(R.marginPlan), atReview(R.education),
    atFollowUp(R.postOp, 'post_op'), atFollowUp(R.followUp, 'follow_up'), atFollowUp(R.education, 'follow_up'),
    stagedRecon,
  ],
  followUp: {
    wound_review: [{ when: 'When the imaging and biopsy are back', purpose: 'Agree margins, bone and nerve plan; list for excision' }],
    follow_up: [{ when: 'By tumour type (cSCC 3–6-monthly for 2 years; DFSP 6–12-monthly; angiosarcoma 3-monthly)', schedule: { kind: 'recall', dueDay: 90, from: 'operation' }, purpose: 'Scar, scalp field, parotid and neck nodes' }],
  },
  handoffs: [
    { label: 'Scalp reconstruction review', moduleId: 'scalp_reconstruction', targetPhase: 'pre_op', phases: ['wound_review', 'follow_up'], when: 'Plan the closure: defect size, pericranium / bone and timing' },
    { label: 'Melanoma WLE / SLNB review', moduleId: 'melanoma_wle', targetPhase: 'pre_op', phases: ['wound_review', 'follow_up'], when: 'Scalp melanoma: margins, staging and sentinel node biopsy' },
    { label: 'Scalp tumour excision (operation)', moduleId: 'scalp_tumour_excision', targetPhase: 'pre_op', phases: ['wound_review'], when: 'Listing for the operation: consent and the operative record' },
  ],
};

export const scalpTumourReview: ProcedureModule = withGovernance(defineConditionModule(base, {
  chipLabel: 'Scalp tumour',
  phases: ['wound_review', 'follow_up'],
  diagnoses: scalpDiagnoses,
  diabetes: ctx => isOneOf(ctx.answers, 'core.diabetes', 'diet', 'oral', 'insulin'),
}), {
  phases: ['wound_review', 'follow_up'],
  mustReview: {
    wound_review: [f('tumour'), f('region'), f('size_cm'), f('presentation'), f('fixation'), f('nodes'), f('care_setting')],
    follow_up: [f('tumour'), f('margin_status'), f('local'), f('fu_nodes'), f('care_setting')],
  },
  mustNotMiss: { wound_review: SCALP_MUST_NOT_MISS, follow_up: SCALP_MUST_NOT_MISS.filter(m => m.id === 'calvarial') },
  wholePatient: true,
});
