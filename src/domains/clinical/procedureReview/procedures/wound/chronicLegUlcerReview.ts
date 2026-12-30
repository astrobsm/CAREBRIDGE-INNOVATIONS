/**
 * Chronic leg ulcer review — a condition review (owner request 30 Dec 2026).
 * Opened from "Open with this patient".
 *
 * A fast cause-finder for any leg ulcer open for 4–6 weeks or more. A short
 * core (the ulcer, its background, blood supply and nerves, red flags) feeds a
 * cause screen that ranks every cause the owner listed:
 *   vascular   — venous, arterial, mixed, lymphoedema, vasculitis, Martorell
 *                (hypertensive), calciphylaxis;
 *   metabolic / blood — diabetic or neuropathic (and leprosy), sickle cell,
 *                other blood disorders (polycythaemia, thrombocythaemia),
 *                hydroxyurea, other drugs, pressure;
 *   infection  — tropical ulcer, Buruli ulcer, TB, leishmaniasis, mycetoma /
 *                deep fungal, yaws, osteomyelitis, chronic infection;
 *   malignancy and other — Marjolin (squamous cell cancer in a chronic ulcer
 *                or scar), basal cell cancer, melanoma, Kaposi sarcoma,
 *                lymphoma, pyoderma gangrenosum, an old burn or snake-bite
 *                scar, trauma or self-inflicted.
 * A cause with its own review (venous, diabetic foot, sickle cell, pressure
 * sore) is handed over: "Continue in the … review", and the answers given
 * here are carried into it (condition/handoffCarry.ts). A cause without one
 * gets its plan here.
 *
 * Safety rules that always run: no compression until the ABPI is measured;
 * urgent vascular referral for ABPI under 0.5, rest pain or gangrene; a biopsy
 * prompt for an atypical ulcer, a rolled or everted edge, overgranulation,
 * bleeding, an ulcer in an old scar, or no healing after 12 weeks of good
 * care; no sharp debridement when pyoderma gangrenosum is possible.
 *
 * DRAFT (owner request 30 Dec 2026, awaiting owner sign-off): the questions,
 * the cause points and thresholds, and every plan line, drafted from SIGN 120
 * (2010), NICE CKS Leg ulcer (2023), ESVS 2022/2023, WHO Buruli ulcer
 * guidance (2012/2019) and the WHO NTD skin guidance. catalog.ts keeps
 * ownerConfirmed null until then.
 */
import type { EncounterSection } from '../../../data/encounterModel';
import type { PlanContext, PlanRule, ProcedureModule, ReviewPatient, RuleLine, ScoreRule } from '../../types';
import { answered, chosen, hasAny, isOneOf, isYes, numOf, YES_NO } from '../../core/answers';
import { G, L, P } from '../../ruleKit';
import { iwiiStage } from '../../engine';
import { defineConditionModule } from '../../condition/define';
import { withGovernance, type MustNotMiss, type TreatmentCheckContext, type TreatmentGap } from '../../governance';
import { COMPRESSION_LINE } from '../../condition/governanceNine';
import { diabetesNsaidBlock, diabetesRecorded, NSAID_BLOCK_TEXT } from '../../condition/shared';
import type { ConditionDiagnosis } from '../../condition/types';
import { cellulitisAntibiotics } from './cellulitisAntibiotics';
import { VLU_SITES } from './venousLegUlcerReview';

export const CLU_REVIEW_ID = 'chronic_leg_ulcer_review';
const ID = CLU_REVIEW_ID;
const f = (id: string) => `${ID}.${id}`;

/** Owner sign-off of the rules and wording (false: DRAFT, awaiting the owner). */
export const CLU_RULES_CONFIRMED = false;

export const CLU_BASIS = 'SIGN 120 Management of chronic venous leg ulcers (2010); NICE CKS Leg ulcer (2023); ESVS chronic venous disease (2022) and PAD (2023) guidelines';
const WHO_BURULI = 'WHO Treatment of Mycobacterium ulcerans disease (Buruli ulcer) (2012); WHO laboratory diagnosis of Buruli ulcer (2014)';
const WHO_SKIN_NTD = 'WHO Recognizing neglected tropical diseases through changes on the skin (2018)';
const IWII = 'International Wound Infection Institute. Wound infection in clinical practice (2022)';
const DRAFT_WHY = `${CLU_BASIS} — draft, awaiting owner sign-off`;

// ── Questions: the short core ───────────────────────────────────────────────

const DEPTH_OPTIONS = [
  { value: 'skin', label: 'Skin breakdown only' },
  { value: 'fat', label: 'Fat layer exposed' },
  { value: 'muscle', label: 'Muscle or tendon involved, no necrosis' },
  { value: 'muscle_necrosis', label: 'Muscle necrosis' },
  { value: 'bone', label: 'Bone involved, no necrosis', flag: 'amber' as const, flagReason: 'Bone in the ulcer: think of osteomyelitis (X-ray, bone sample).' },
  { value: 'bone_necrosis', label: 'Bone necrosis', flag: 'red' as const, flagReason: 'Dead bone: osteomyelitis — X-ray and surgical review.' },
];

const ULCER: EncounterSection = {
  id: f('ulcer'),
  title: 'The ulcer',
  intent: 'Where it is, how long, and what the edge, base and skin around it look like. Measure and photograph it in the wound assessment (photo and tracing give the area and the healing rate).',
  fields: [
    { id: f('side'), label: 'Leg', kind: 'select', important: true, options: [{ value: 'right', label: 'Right' }, { value: 'left', label: 'Left' }, { value: 'both', label: 'Both legs' }] },
    { id: f('site'), label: 'Main ulcer site', kind: 'select', important: true, options: VLU_SITES.map(s => ({ value: s.value, label: s.label })) },
    { id: f('weeks'), label: 'How long it has been open', kind: 'number', unit: 'weeks', min: 0, max: 2600, important: true },
    { id: f('episode'), label: 'First ulcer or recurrence', kind: 'select', options: [{ value: 'first', label: 'First ulcer' }, { value: 'recurrent', label: 'Has had a leg ulcer before (recurrence)' }] },
    { id: f('ulcer_depth'), label: 'Deepest tissue in the ulcer', kind: 'select', important: true, options: DEPTH_OPTIONS },
    { id: f('count'), label: 'Number of ulcers', kind: 'select', options: [{ value: 'one', label: 'One' }, { value: 'several', label: 'Several (or new ones appearing)' }] },
    {
      id: f('edge'), label: 'Edge', kind: 'select', important: true,
      options: [
        { value: 'sloping', label: 'Sloping, shallow (typical venous)' },
        { value: 'punched_out', label: 'Punched out, sharply cut (typical arterial or vasculitic)' },
        { value: 'rolled_everted', label: 'Rolled, raised or everted, or tissue growing over the edge', flag: 'red', flagReason: 'Possible skin cancer (Marjolin / squamous or basal cell): biopsy within 2 weeks.' },
        { value: 'undermined_violaceous', label: 'Undermined with a violet or purple border', flag: 'amber', flagReason: 'Think of pyoderma gangrenosum: no sharp debridement; biopsy the edge; specialist review.' },
        { value: 'undermined_wide', label: 'Widely undermined, painless, white cotton-like base' },
        { value: 'callused', label: 'Thick callus around it (pressure on a numb foot)' },
        { value: 'irregular', label: 'Irregular, none of these' },
      ],
    },
    {
      id: f('base'), label: 'Base (tick all)', kind: 'multiselect', important: true,
      options: [
        { value: 'granulation', label: 'Red granulation' },
        { value: 'slough', label: 'Yellow slough' },
        { value: 'necrosis', label: 'Black or dry dead tissue' },
        { value: 'pale_dry', label: 'Pale, dry, little bleeding' },
        { value: 'overgranulation', label: 'Overgranulation, cauliflower-like or friable tissue', flag: 'red', flagReason: 'Possible malignancy: biopsy within 2 weeks.' },
        { value: 'bone_tendon', label: 'Bone or tendon seen, or probe reaches bone', flag: 'amber', flagReason: 'Possible osteomyelitis: X-ray and bone sample.' },
        { value: 'grains', label: 'Discharging sinuses with grains', flag: 'amber', flagReason: 'Possible mycetoma: grain microscopy and culture, foot X-ray.' },
      ],
    },
    {
      id: f('surround'), label: 'Skin around it (tick all)', kind: 'multiselect', important: true,
      options: [
        { value: 'none', label: 'Normal' },
        { value: 'haemosiderin', label: 'Brown staining (haemosiderin)' },
        { value: 'lipodermatosclerosis', label: 'Hard, tight skin (lipodermatosclerosis) or white scars (atrophie blanche)' },
        { value: 'eczema', label: 'Venous eczema (itchy, red, scaly)' },
        { value: 'varicose', label: 'Varicose veins' },
        { value: 'shiny_hairless', label: 'Shiny, hairless, cool skin' },
        { value: 'livedo_purpura', label: 'Net-like purple mottling (livedo) or purpura', flag: 'amber', flagReason: 'Think of vasculitis or calciphylaxis.' },
        { value: 'cellulitis', label: 'Spreading redness and warmth', flag: 'amber', flagReason: 'Spreading infection: antibiotic course.' },
        { value: 'papillomatous', label: 'Thick, warty or cobblestone skin (lymphoedema)' },
        { value: 'scar', label: 'Old scar (burn, snake bite, injury) around or under it', flag: 'amber', flagReason: 'Ulcer in an old scar: Marjolin risk — biopsy.' },
        { value: 'pigmented', label: 'Dark, irregular pigment at the edge', flag: 'red', flagReason: 'Possible melanoma: biopsy within 2 weeks.' },
        { value: 'purple_nodules', label: 'Purple nodules or plaques', flag: 'amber', flagReason: 'Think of Kaposi sarcoma: HIV test and biopsy.' },
      ],
    },
    {
      id: f('pain'), label: 'Pain (tick all)', kind: 'multiselect', important: true,
      options: [
        { value: 'painless', label: 'Painless' },
        { value: 'aching_eased_raising', label: 'Aching, worse standing, eased by raising the leg' },
        { value: 'rest_night', label: 'Pain in the foot at night, eased by hanging the leg down', flag: 'amber', flagReason: 'Rest pain: critical arterial disease — urgent vascular review.' },
        { value: 'severe', label: 'Severe, out of proportion to the ulcer', flag: 'amber', flagReason: 'Severe pain: think of arterial disease, vasculitis, pyoderma, Martorell, calciphylaxis or necrotising infection.' },
      ],
    },
  ],
};

const BACKGROUND: EncounterSection = {
  id: f('background'),
  title: 'How it started and the background',
  intent: 'The history that points to the cause. Diabetes, sickle cell status, HIV and kidney function are also read from the record.',
  fields: [
    {
      id: f('onset'), label: 'How it started', kind: 'select', important: true,
      options: [
        { value: 'injury', label: 'After a knock, scratch or insect bite' },
        { value: 'nodule', label: 'As a painless lump that broke down' },
        { value: 'pustule', label: 'As a painful pustule or blister that broke down fast' },
        { value: 'purple_patch', label: 'As a purple or black patch of skin' },
        { value: 'scar', label: 'In an old scar (burn, snake bite, injury)' },
        { value: 'spontaneous', label: 'By itself, slowly' },
        { value: 'unknown', label: 'Not known' },
      ],
    },
    {
      id: f('history'), label: 'Background (tick all)', kind: 'multiselect', important: true,
      options: [
        { value: 'none', label: 'None of these' },
        { value: 'dvt', label: 'Past DVT or a swollen leg after a fracture or surgery' },
        { value: 'varicose', label: 'Varicose veins (or treated before)' },
        { value: 'hypertension', label: 'High blood pressure' },
        { value: 'rheumatoid_ctd', label: 'Rheumatoid arthritis, lupus or vasculitis' },
        { value: 'ibd', label: 'Inflammatory bowel disease (Crohn\'s, ulcerative colitis)' },
        { value: 'blood_disorder', label: 'Polycythaemia, high platelets or another blood disorder (not sickle cell)' },
        { value: 'leprosy', label: 'Leprosy (now or treated)' },
        { value: 'immobile', label: 'Bed- or chair-bound, or cannot feel or move the leg' },
        { value: 'malignancy', label: 'Cancer now or before' },
        { value: 'snake_bite', label: 'Snake bite on this leg' },
        { value: 'old_burn', label: 'Burn on this leg in the past' },
        { value: 'weight_loss', label: 'Weight loss, night sweats or swollen glands', flag: 'amber', flagReason: 'Think of TB, lymphoma or HIV-related disease.' },
      ],
    },
    {
      id: f('drugs'), label: 'Medicines and substances (tick all)', kind: 'multiselect', important: true,
      options: [
        { value: 'none', label: 'None of these' },
        { value: 'hydroxyurea', label: 'Hydroxyurea', flag: 'amber', flagReason: 'Hydroxyurea can cause leg ulcers: discuss with haematology.' },
        { value: 'methotrexate', label: 'Methotrexate' },
        { value: 'nicorandil', label: 'Nicorandil' },
        { value: 'warfarin', label: 'Warfarin (started recently, skin went black)' },
        { value: 'injecting', label: 'Injecting drugs into the leg' },
        { value: 'caustic', label: 'Herbal, caustic or traditional applications on the ulcer' },
      ],
    },
    { id: f('good_care_12w'), label: 'Already had 12 weeks or more of good wound care without healing', kind: 'select', important: true, options: YES_NO },
  ],
};

const BLOOD_SUPPLY: EncounterSection = {
  id: f('blood_supply'),
  title: 'Blood supply, nerves and swelling',
  intent: 'The ABPI (ankle–brachial pressure index) is required before any compression. A blank ABPI is never taken as normal.',
  fields: [
    { id: f('abpi'), label: 'ABPI of the ulcer leg', kind: 'number', min: 0, max: 3, important: true, help: 'Highest ankle pressure ÷ highest arm pressure (hand-held Doppler).' },
    { id: f('abpi_other'), label: 'ABPI of the other leg', kind: 'number', min: 0, max: 3, showWhen: { field: f('side'), equals: ['both'] } },
    { id: f('toe_pressure'), label: 'Toe pressure (if the ABPI is over 1.3 or diabetic)', kind: 'number', unit: 'mmHg', min: 0, max: 250 },
    {
      id: f('pulses'), label: 'Foot pulses', kind: 'select', important: true,
      options: [{ value: 'present', label: 'Present' }, { value: 'weak', label: 'Weak or one absent' }, { value: 'absent', label: 'Absent', flag: 'amber', flagReason: 'Absent foot pulses: arterial disease likely — vascular assessment.' }],
    },
    {
      id: f('neuropathy'), label: 'Feeling in the foot (10 g monofilament)', kind: 'select', important: true,
      options: [{ value: 'normal', label: 'Normal' }, { value: 'lost', label: 'Lost', flag: 'amber', flagReason: 'Neuropathy: protect the foot; compression only with care.' }, { value: 'not_tested', label: 'Not tested' }],
    },
    {
      id: f('swelling'), label: 'Leg swelling', kind: 'select', important: true,
      options: [
        { value: 'none', label: 'None' },
        { value: 'pitting', label: 'Pitting ankle swelling' },
        { value: 'lymphoedema', label: 'Whole leg, firm, does not pit (lymphoedema)' },
        { value: 'new_one_leg', label: 'New, painful swelling of one leg', flag: 'red', flagReason: 'Possible DVT: duplex today; no compression until treated.' },
      ],
    },
  ],
};

const RED_FLAGS: EncounterSection = {
  id: f('red_flags_section'),
  title: 'Red flags today',
  fields: [
    {
      id: f('red_flags'), label: 'Present today (tick all)', kind: 'multiselect', important: true,
      options: [
        { value: 'none', label: 'None of these' },
        { value: 'gangrene', label: 'Gangrene (black toes or foot)', flag: 'red', flagReason: 'Gangrene: urgent vascular and surgical review today.' },
        { value: 'systemic', label: 'Fever, fast pulse or unwell with the ulcer', flag: 'red', flagReason: 'Systemic infection: sepsis screen and IV antibiotics.' },
        { value: 'nsti', label: 'Crepitus, rapidly spreading dusky skin, or pain out of proportion', flag: 'red', flagReason: 'Possible necrotising infection: surgical emergency.' },
        { value: 'rapid_growth', label: 'Growing quickly or bleeding easily', flag: 'red', flagReason: 'Possible malignancy: biopsy within 2 weeks.' },
        { value: 'nodes', label: 'Enlarged glands in the groin', flag: 'amber', flagReason: 'Think of malignancy (Marjolin, melanoma) or infection: examine and biopsy.' },
      ],
    },
  ],
};

/** Rarer and tropical causes, the tests already done, and a cause confirmed elsewhere (opens on demand). */
const WORKUP: EncounterSection = {
  id: f('workup'),
  title: 'Tropical and rarer causes, and tests already done',
  detail: true,
  intent: 'Open when the cause is not clear, the ulcer is atypical, or results are back. Results within 7 days are filled from the record.',
  fields: [
    {
      id: f('exposure'), label: 'Lives in or has visited (tick all)', kind: 'multiselect',
      options: [
        { value: 'none', label: 'None of these' },
        { value: 'buruli_area', label: 'Near rivers, swamps or farmland where Buruli ulcer occurs' },
        { value: 'sandfly_area', label: 'Northern Nigeria or the Sahel (sandfly areas)' },
        { value: 'barefoot', label: 'Walks or farms barefoot' },
        { value: 'tb_contact', label: 'Lives with someone with TB' },
        { value: 'yaws_area', label: 'A forest community where yaws occurs (child or young person)' },
      ],
    },
    { id: f('hiv'), label: 'HIV status', kind: 'select', options: [{ value: 'negative', label: 'Negative (tested)' }, { value: 'positive', label: 'Positive' }, { value: 'not_tested', label: 'Not tested' }] },
    { id: f('hb'), label: 'Haemoglobin', kind: 'number', unit: 'g/dL', min: 2, max: 25 },
    { id: f('hba1c'), label: 'HbA1c', kind: 'number', unit: '%', min: 3, max: 20 },
    { id: f('esr'), label: 'ESR', kind: 'number', unit: 'mm/h', min: 0, max: 150 },
    { id: f('crp'), label: 'CRP', kind: 'number', unit: 'mg/L', min: 0, max: 600 },
    { id: f('albumin'), label: 'Albumin', kind: 'number', unit: 'g/L', min: 5, max: 60 },
    {
      id: f('duplex'), label: 'Venous duplex scan', kind: 'select',
      options: [
        { value: 'not_done', label: 'Not done' },
        { value: 'superficial', label: 'Superficial reflux (treatable by ablation)' },
        { value: 'deep', label: 'Deep reflux or obstruction' },
        { value: 'mixed', label: 'Superficial and deep' },
        { value: 'normal', label: 'No reflux' },
      ],
    },
    {
      id: f('biopsy'), label: 'Biopsy result', kind: 'select',
      options: [
        { value: 'not_done', label: 'Not done' },
        { value: 'nonspecific', label: 'Non-specific inflammation only' },
        { value: 'scc', label: 'Squamous cell carcinoma' },
        { value: 'bcc', label: 'Basal cell carcinoma' },
        { value: 'melanoma', label: 'Melanoma' },
        { value: 'kaposi', label: 'Kaposi sarcoma' },
        { value: 'lymphoma', label: 'Lymphoma' },
        { value: 'vasculitis', label: 'Vasculitis' },
        { value: 'pyoderma', label: 'In keeping with pyoderma gangrenosum' },
        { value: 'granuloma_afb', label: 'Granulomas or acid-fast bacilli' },
        { value: 'leishmania', label: 'Leishmania' },
        { value: 'fungal', label: 'Fungal elements or grains' },
        { value: 'calciphylaxis', label: 'Vascular calcification (calciphylaxis)' },
      ],
    },
    { id: f('buruli_pcr'), label: 'Buruli ulcer PCR (IS2404)', kind: 'select', options: [{ value: 'not_done', label: 'Not done' }, { value: 'positive', label: 'Positive' }, { value: 'negative', label: 'Negative' }] },
  ],
};

// ── Causes ──────────────────────────────────────────────────────────────────

export type CluCause =
  | 'venous' | 'arterial' | 'mixed' | 'lymphoedema' | 'vasculitis' | 'martorell' | 'calciphylaxis'
  | 'diabetic' | 'leprosy' | 'sickle_cell' | 'blood_disorder' | 'hydroxyurea' | 'drug' | 'pressure'
  | 'tropical' | 'buruli' | 'tb' | 'leishmaniasis' | 'mycetoma' | 'yaws' | 'osteomyelitis' | 'chronic_infection'
  | 'marjolin' | 'bcc' | 'melanoma' | 'kaposi' | 'lymphoma' | 'pyoderma' | 'scar' | 'factitious';

export const CLU_CAUSE_LABEL: Record<CluCause, string> = {
  venous: 'Venous', arterial: 'Arterial (peripheral arterial disease)', mixed: 'Mixed arterial and venous', lymphoedema: 'Lymphoedema',
  vasculitis: 'Vasculitis (incl. rheumatoid, lupus)', martorell: 'Hypertensive (Martorell) ulcer', calciphylaxis: 'Calciphylaxis (kidney failure)',
  diabetic: 'Diabetic / neuropathic', leprosy: 'Leprosy neuropathy', sickle_cell: 'Sickle cell disease', blood_disorder: 'Other blood disorder (polycythaemia, thrombocythaemia)',
  hydroxyurea: 'Hydroxyurea', drug: 'Other medicine or injection', pressure: 'Pressure',
  tropical: 'Tropical ulcer', buruli: 'Buruli ulcer (M. ulcerans)', tb: 'Tuberculosis of the skin', leishmaniasis: 'Cutaneous leishmaniasis',
  mycetoma: 'Mycetoma / deep fungal infection', yaws: 'Yaws', osteomyelitis: 'Osteomyelitis under the ulcer', chronic_infection: 'Chronic infection / biofilm',
  marjolin: 'Squamous cell cancer (Marjolin ulcer)', bcc: 'Basal cell cancer', melanoma: 'Melanoma', kaposi: 'Kaposi sarcoma', lymphoma: 'Lymphoma',
  pyoderma: 'Pyoderma gangrenosum', scar: 'Unstable old scar (burn, snake bite)', factitious: 'Trauma or self-inflicted',
};

/** The answers, read once for the cause screen and the rules. */
export interface CluFacts {
  site: string | null; weeks: number | null; edge: string | null; onset: string | null;
  base: string[]; surround: string[]; pain: string[]; history: string[]; drugs: string[]; flags: string[]; exposure: string[];
  abpiLow: number | null; abpiHigh: number | null; toe: number | null; pulses: string | null; neuropathy: string | null; swelling: string | null;
  several: boolean; goodCare12: boolean; diabetes: boolean; sickle: boolean; hiv: boolean; kidneyFailure: boolean; pvd: boolean; smoker: boolean;
  hb: number | null; platelets: number | null; hba1c: number | null; duplex: string | null; biopsy: string | null; buruliPcr: string | null;
  sex: ReviewPatient['sex'] | null; ageYears: number | null; depthBone: boolean;
}

const pos = (v: number | null) => (v != null && v > 0 ? v : null);

export function cluFacts(ctx: Pick<PlanContext, 'answers'> & { patient?: Partial<ReviewPatient> }): CluFacts {
  const a = ctx.answers;
  const abpis = [pos(numOf(a, f('abpi'))), pos(numOf(a, f('abpi_other')))].filter((x): x is number => x != null);
  const str = (id: string) => (typeof a[id] === 'string' && a[id] ? String(a[id]) : null);
  const history = chosen(a, f('history'));
  return {
    site: str(f('site')), weeks: numOf(a, f('weeks')), edge: str(f('edge')), onset: str(f('onset')),
    base: chosen(a, f('base')), surround: chosen(a, f('surround')), pain: chosen(a, f('pain')), history, drugs: chosen(a, f('drugs')),
    flags: chosen(a, f('red_flags')), exposure: chosen(a, f('exposure')),
    abpiLow: abpis.length ? Math.min(...abpis) : null, abpiHigh: abpis.length ? Math.max(...abpis) : null,
    toe: numOf(a, f('toe_pressure')), pulses: str(f('pulses')), neuropathy: str(f('neuropathy')), swelling: str(f('swelling')),
    several: isOneOf(a, f('count'), 'several'), goodCare12: isYes(a, f('good_care_12w')),
    diabetes: isOneOf(a, 'core.diabetes', 'diet', 'oral', 'insulin'),
    sickle: isOneOf(a, 'core.haemoglobinopathy', 'ss_sc'),
    hiv: isOneOf(a, f('hiv'), 'positive') || hasAny(a, 'core.immune', 'hiv'),
    kidneyFailure: isOneOf(a, 'core.renal', 'ckd_4_5', 'dialysis'),
    pvd: isOneOf(a, 'core.pvd', 'suspected', 'confirmed', 'revascularised'),
    smoker: isOneOf(a, 'core.smoking', 'current', 'vaping'),
    hb: numOf(a, f('hb')) ?? numOf(a, 'core.hb'), platelets: numOf(a, f('platelets')), hba1c: numOf(a, f('hba1c')),
    duplex: str(f('duplex')), biopsy: str(f('biopsy')), buruliPcr: str(f('buruli_pcr')),
    sex: ctx.patient?.sex ?? null, ageYears: ctx.patient?.ageYears ?? null,
    depthBone: isOneOf(a, f('ulcer_depth'), 'bone', 'bone_necrosis'),
  };
}

type Points = [number, string][];
const has = (list: string[], ...v: string[]) => v.some(x => list.includes(x));
const FOOT_SITES = ['heel_midfoot', 'foot_other'];

/** Points for each cause, with the reason for each point (DRAFT weights). */
export function causePoints(x: CluFacts): Record<CluCause, Points> {
  const p = (cond: boolean, n: number, why: string): Points => (cond ? [[n, why]] : []);
  const venousSigns = ['haemosiderin', 'lipodermatosclerosis', 'eczema', 'varicose'].filter(s => x.surround.includes(s));
  const arterialAbpi = x.abpiLow != null && x.abpiLow < 0.8;
  const hbHigh = x.hb != null && (x.sex === 'male' ? x.hb >= 18.5 : x.hb >= 16.5);
  const pts: Record<CluCause, Points> = {
    venous: [
      ...p(x.site === 'ankle' || x.site === 'calf', 1, 'gaiter area'),
      ...p(venousSigns.length > 0, Math.min(2, venousSigns.length), `venous skin signs (${venousSigns.join(', ')})`),
      ...p(has(x.history, 'dvt', 'varicose'), 2, 'past DVT or varicose veins'),
      ...p(x.edge === 'sloping', 1, 'sloping edge'),
      ...p(x.pain.includes('aching_eased_raising'), 1, 'eased by raising the leg'),
      ...p(x.swelling === 'pitting', 1, 'pitting ankle swelling'),
      ...p(x.duplex === 'superficial' || x.duplex === 'deep' || x.duplex === 'mixed', 3, 'venous reflux on duplex'),
      ...p(x.duplex === 'normal', -2, 'no reflux on duplex'),
    ],
    arterial: [
      ...p(x.abpiLow != null && x.abpiLow < 0.5, 4, `ABPI ${x.abpiLow} (under 0.5)`),
      ...p(x.abpiLow != null && x.abpiLow >= 0.5 && x.abpiLow < 0.8, 3, `ABPI ${x.abpiLow} (under 0.8)`),
      ...p(x.toe != null && x.toe < 30, 3, `toe pressure ${x.toe} mmHg`),
      ...p(x.pulses === 'absent', 2, 'absent foot pulses'),
      ...p(x.pulses === 'weak', 1, 'weak foot pulses'),
      ...p(x.pain.includes('rest_night'), 2, 'rest pain'),
      ...p(x.edge === 'punched_out', 1, 'punched-out edge'),
      ...p(x.surround.includes('shiny_hairless'), 1, 'shiny, hairless skin'),
      ...p(has(x.base, 'pale_dry', 'necrosis'), 1, 'pale or necrotic base'),
      ...p(x.site != null && FOOT_SITES.includes(x.site), 1, 'on the foot'),
      ...p(x.smoker, 1, 'smokes'),
      ...p(x.pvd, 2, 'arterial disease on the record'),
      ...p(x.flags.includes('gangrene'), 2, 'gangrene'),
    ],
    mixed: [],
    lymphoedema: [
      ...p(x.swelling === 'lymphoedema', 3, 'non-pitting whole-leg swelling'),
      ...p(x.surround.includes('papillomatous'), 2, 'warty, cobblestone skin'),
      ...p(x.exposure.includes('barefoot') && x.swelling === 'lymphoedema', 1, 'barefoot farming (podoconiosis)'),
    ],
    vasculitis: [
      ...p(x.history.includes('rheumatoid_ctd'), 3, 'rheumatoid arthritis, lupus or vasculitis'),
      ...p(x.surround.includes('livedo_purpura'), 2, 'livedo or purpura'),
      ...p(x.several, 1, 'several ulcers'),
      ...p(x.edge === 'punched_out' && !arterialAbpi, 1, 'punched out with a normal ABPI'),
      ...p(x.pain.includes('severe'), 1, 'severe pain'),
      ...p(x.biopsy === 'vasculitis', 6, 'biopsy shows vasculitis'),
    ],
    martorell: x.history.includes('hypertension') ? [
      [2, 'high blood pressure'],
      ...p(x.pain.includes('severe'), 1, 'severe pain'),
      ...p(x.site === 'calf' || x.site === 'lower_leg_other', 1, 'calf or shin'),
      ...p(x.abpiLow != null && x.abpiLow >= 0.8 && x.abpiLow <= 1.3, 1, 'normal ABPI'),
      ...p(x.diabetes, 1, 'diabetes'),
    ] : [],
    calciphylaxis: x.kidneyFailure || x.biopsy === 'calciphylaxis' ? [
      ...p(x.kidneyFailure, 3, 'kidney failure (CKD 4–5 or dialysis)'),
      ...p(x.surround.includes('livedo_purpura'), 1, 'livedo or purpura'),
      ...p(x.base.includes('necrosis'), 1, 'black eschar'),
      ...p(x.pain.includes('severe'), 1, 'severe pain'),
      ...p(x.drugs.includes('warfarin'), 1, 'warfarin'),
      ...p(x.biopsy === 'calciphylaxis', 6, 'biopsy shows calciphylaxis'),
    ] : [],
    diabetic: [
      ...p(x.diabetes, 2, 'diabetes'),
      ...p(x.hba1c != null && x.hba1c >= 6.5 && !x.diabetes, 2, `HbA1c ${x.hba1c}% (diabetes range, not recorded)`),
      ...p(x.neuropathy === 'lost', 2, 'loss of protective feeling'),
      ...p(x.site != null && FOOT_SITES.includes(x.site), 1, 'on the foot'),
      ...p(x.edge === 'callused', 1, 'callus around it'),
      ...p(x.pain.includes('painless') && x.diabetes, 1, 'painless'),
    ],
    leprosy: x.history.includes('leprosy') || (x.neuropathy === 'lost' && !x.diabetes) ? [
      ...p(x.history.includes('leprosy'), 4, 'leprosy'),
      ...p(x.neuropathy === 'lost' && !x.diabetes, 2, 'numb foot without diabetes'),
      ...p(x.site != null && FOOT_SITES.includes(x.site), 1, 'on the foot'),
    ] : [],
    sickle_cell: [
      ...p(x.sickle, 4, 'sickle cell disease (SS / SC)'),
      ...p(x.sickle && x.site === 'ankle', 1, 'around the ankle'),
    ],
    blood_disorder: [
      ...p(x.history.includes('blood_disorder'), 4, 'blood disorder'),
      ...p(hbHigh, 2, `Hb ${x.hb} g/dL (high${x.sex ? '' : '; sex not recorded'})`),
      ...p(x.platelets != null && x.platelets >= 600, 2, `platelets ${x.platelets}`),
    ],
    hydroxyurea: p(x.drugs.includes('hydroxyurea'), 4, 'on hydroxyurea'),
    drug: [
      ...p(has(x.drugs, 'methotrexate', 'nicorandil'), 3, x.drugs.filter(d => d === 'methotrexate' || d === 'nicorandil').join(' and ')),
      ...p(x.drugs.includes('warfarin') && (x.onset === 'purple_patch' || x.base.includes('necrosis')), 3, 'skin necrosis on warfarin'),
      ...p(x.drugs.includes('injecting'), 3, 'injecting into the leg'),
      ...p(x.drugs.includes('caustic'), 1, 'caustic or herbal applications'),
    ],
    pressure: [
      ...p(x.history.includes('immobile'), 2, 'cannot move or feel the leg'),
      ...p(x.site === 'heel_midfoot' || x.site === 'ankle', 1, 'over a bony point'),
      ...p(x.edge === 'callused' && !x.diabetes, 1, 'callus'),
    ],
    tropical: [
      ...p(x.onset === 'injury', 1, 'started after a scratch or bite'),
      ...p(x.base.includes('slough') && (x.ageYears == null || x.ageYears < 40), 1, 'sloughy base in a younger person'),
      ...p(x.pain.includes('severe') && x.onset === 'injury', 1, 'painful from the start'),
    ],
    buruli: [
      ...p(x.onset === 'nodule', 3, 'painless lump that broke down'),
      ...p(x.edge === 'undermined_wide', 2, 'widely undermined edge'),
      ...p(x.pain.includes('painless'), 1, 'painless'),
      ...p(x.exposure.includes('buruli_area'), 2, 'lives near rivers or swamps'),
      ...p(x.buruliPcr === 'positive', 6, 'Buruli PCR positive'),
      ...p(x.buruliPcr === 'negative', -3, 'Buruli PCR negative'),
    ],
    tb: [
      ...p(x.exposure.includes('tb_contact'), 2, 'TB contact'),
      ...p(x.history.includes('weight_loss'), 1, 'weight loss or night sweats'),
      ...p(x.hiv, 1, 'HIV'),
      ...p(x.edge === 'undermined_wide' || x.edge === 'undermined_violaceous', 1, 'undermined edge'),
      ...p(x.biopsy === 'granuloma_afb', 5, 'granulomas or acid-fast bacilli'),
    ],
    leishmaniasis: [
      ...p(x.exposure.includes('sandfly_area'), 3, 'lives in or visited a sandfly area'),
      ...p(x.onset === 'nodule', 1, 'started as a lump'),
      ...p(x.biopsy === 'leishmania', 6, 'Leishmania found'),
    ],
    mycetoma: [
      ...p(x.base.includes('grains'), 5, 'sinuses with grains'),
      ...p(x.exposure.includes('barefoot'), 1, 'barefoot farming'),
      ...p(x.biopsy === 'fungal', 5, 'fungal elements or grains'),
    ],
    yaws: x.exposure.includes('yaws_area') ? [
      [2, 'yaws area'],
      ...p(x.ageYears != null && x.ageYears < 15, 1, 'child'),
      ...p(x.surround.includes('papillomatous'), 1, 'papillomatous skin'),
    ] : [],
    osteomyelitis: [
      ...p(x.base.includes('bone_tendon'), 4, 'bone seen or probed'),
      ...p(x.depthBone, 2, 'bone involved'),
    ],
    chronic_infection: [
      ...p(x.base.includes('slough'), 1, 'slough'),
      ...p(x.surround.includes('cellulitis'), 2, 'spreading redness'),
      ...p(x.flags.includes('systemic'), 2, 'unwell with the ulcer'),
    ],
    marjolin: [
      ...p(x.edge === 'rolled_everted', 3, 'rolled or everted edge'),
      ...p(x.base.includes('overgranulation'), 2, 'overgranulation'),
      ...p(x.flags.includes('rapid_growth'), 2, 'growing or bleeding'),
      ...p(x.onset === 'scar' || x.surround.includes('scar') || has(x.history, 'old_burn', 'snake_bite'), 2, 'in an old scar'),
      ...p(x.weeks != null && x.weeks >= 52, 1, 'open for a year or more'),
      ...p(x.flags.includes('nodes'), 1, 'enlarged groin glands'),
      ...p(x.biopsy === 'scc', 8, 'biopsy: squamous cell carcinoma'),
    ],
    bcc: [...p(x.edge === 'rolled_everted', 1, 'rolled edge'), ...p(x.biopsy === 'bcc', 8, 'biopsy: basal cell carcinoma')],
    melanoma: [...p(x.surround.includes('pigmented'), 3, 'irregular pigment at the edge'), ...p(x.biopsy === 'melanoma', 8, 'biopsy: melanoma')],
    kaposi: [...p(x.surround.includes('purple_nodules'), 3, 'purple nodules or plaques'), ...p(x.hiv, 1, 'HIV'), ...p(x.biopsy === 'kaposi', 8, 'biopsy: Kaposi sarcoma')],
    lymphoma: [...p(x.history.includes('weight_loss') && x.flags.includes('nodes'), 2, 'weight loss with enlarged glands'), ...p(x.biopsy === 'lymphoma', 8, 'biopsy: lymphoma')],
    pyoderma: [
      ...p(x.edge === 'undermined_violaceous', 3, 'undermined violet edge'),
      ...p(x.onset === 'pustule', 2, 'started as a pustule that broke down fast'),
      ...p(x.history.includes('ibd'), 2, 'inflammatory bowel disease'),
      ...p(x.history.includes('rheumatoid_ctd') || x.history.includes('blood_disorder'), 1, 'arthritis or a blood disorder'),
      ...p(x.pain.includes('severe'), 1, 'severe pain'),
      ...p(x.biopsy === 'pyoderma', 3, 'biopsy in keeping with pyoderma'),
    ],
    scar: [
      ...p(x.onset === 'scar' || x.surround.includes('scar'), 2, 'in an old scar'),
      ...p(has(x.history, 'old_burn', 'snake_bite'), 2, 'old burn or snake bite on this leg'),
    ],
    factitious: [
      ...p(x.onset === 'injury' && x.goodCare12, 1, 'not healing despite good care'),
      ...p(x.drugs.includes('caustic'), 1, 'caustic applications'),
    ],
  };
  // Mixed: both venous and arterial features, or an ABPI of 0.5–0.79 with venous signs.
  const sum = (c: Points) => c.reduce((s, [n]) => s + n, 0);
  if ((sum(pts.venous) >= 3 && sum(pts.arterial) >= 3) || (x.abpiLow != null && x.abpiLow >= 0.5 && x.abpiLow < 0.8 && venousSigns.length > 0)) {
    pts.mixed = [[Math.max(4, Math.min(sum(pts.venous), sum(pts.arterial)) + 1), 'venous and arterial features together']];
  }
  return pts;
}

export interface RankedCause { cause: CluCause; label: string; score: number; level: 'confirmed' | 'likely' | 'possible'; reasons: string[] }

/** Confirmed by a biopsy or the PCR (the cause is then certain, not ranked). */
const CONFIRMING: Partial<Record<string, CluCause>> = {
  scc: 'marjolin', bcc: 'bcc', melanoma: 'melanoma', kaposi: 'kaposi', lymphoma: 'lymphoma', vasculitis: 'vasculitis',
  leishmania: 'leishmaniasis', fungal: 'mycetoma', calciphylaxis: 'calciphylaxis',
};

/** Likely from 4 points, possible from 2 (DRAFT thresholds). Highest first. */
export function rankCauses(x: CluFacts): RankedCause[] {
  const pts = causePoints(x);
  const confirmed = new Set<CluCause>();
  if (x.biopsy && CONFIRMING[x.biopsy]) confirmed.add(CONFIRMING[x.biopsy]!);
  if (x.buruliPcr === 'positive') confirmed.add('buruli');
  const out: RankedCause[] = [];
  for (const cause of Object.keys(pts) as CluCause[]) {
    const score = pts[cause].reduce((s, [n]) => s + n, 0);
    const reasons = pts[cause].filter(([n]) => n > 0).map(([, w]) => w);
    if (confirmed.has(cause)) { out.push({ cause, label: CLU_CAUSE_LABEL[cause], score: Math.max(score, 10), level: 'confirmed', reasons }); continue; }
    if (score >= 4) out.push({ cause, label: CLU_CAUSE_LABEL[cause], score, level: 'likely', reasons });
    else if (score >= 2) out.push({ cause, label: CLU_CAUSE_LABEL[cause], score, level: 'possible', reasons });
  }
  const order = { confirmed: 0, likely: 1, possible: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level] || b.score - a.score);
}

const ranked = (ctx: PlanContext) => rankCauses(cluFacts(ctx));
const isOn = (r: RankedCause[], c: CluCause, level: RankedCause['level'][] = ['confirmed', 'likely', 'possible']) => r.some(x => x.cause === c && level.includes(x.level));

// ── Safety triggers ─────────────────────────────────────────────────────────

/** Why a biopsy is due (empty: none of the triggers). */
export function biopsyTriggers(x: CluFacts, phase: string, status: string | null): string[] {
  const out: string[] = [];
  if (x.biopsy && x.biopsy !== 'not_done' && x.biopsy !== 'nonspecific') return out;
  if (x.edge === 'rolled_everted') out.push('rolled, raised or everted edge');
  if (x.base.includes('overgranulation')) out.push('overgranulation or friable tissue');
  if (x.flags.includes('rapid_growth')) out.push('growing quickly or bleeding easily');
  if (x.onset === 'scar' || x.surround.includes('scar')) out.push('ulcer in an old scar');
  if (x.surround.includes('pigmented')) out.push('irregular pigment at the edge');
  if (x.surround.includes('purple_nodules')) out.push('purple nodules or plaques');
  if (x.site === 'thigh') out.push('unusual site (thigh)');
  if (x.goodCare12) out.push('not healed after 12 weeks of good care');
  if (phase === 'follow_up' && (status === 'static' || status === 'worse') && x.weeks != null && x.weeks >= 12) out.push(`open ${x.weeks} weeks and not healing`);
  if (x.edge === 'undermined_violaceous') out.push('undermined violet edge (to confirm pyoderma and exclude other causes)');
  if (x.several && x.surround.includes('livedo_purpura')) out.push('several ulcers with livedo or purpura (vasculitis)');
  return out;
}

/** Why the vascular team is needed today (empty: not urgent). */
export function urgentVascular(x: CluFacts): string[] {
  const out: string[] = [];
  if (x.abpiLow != null && x.abpiLow < 0.5) out.push(`ABPI ${x.abpiLow} (under 0.5)`);
  if (x.toe != null && x.toe < 30) out.push(`toe pressure ${x.toe} mmHg (under 30)`);
  if (x.pain.includes('rest_night')) out.push('rest pain');
  if (x.flags.includes('gangrene')) out.push('gangrene');
  return out;
}

// ── Rules ───────────────────────────────────────────────────────────────────

const HANDOFF: Partial<Record<CluCause, { moduleId: string; label: string }>> = {
  venous: { moduleId: 'venous_leg_ulcer_review', label: 'Venous leg ulcer review' },
  mixed: { moduleId: 'venous_leg_ulcer_review', label: 'Venous leg ulcer review (reduced compression with vascular advice)' },
  diabetic: { moduleId: 'diabetic_foot_ulcer_review', label: 'Diabetic foot ulcer review' },
  sickle_cell: { moduleId: 'sickle_cell_ulcer_review', label: 'Sickle cell ulcer review' },
  hydroxyurea: { moduleId: 'sickle_cell_ulcer_review', label: 'Sickle cell ulcer review' },
  pressure: { moduleId: 'pressure_sore_review', label: 'Pressure sore review' },
};

const goals: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const r = ranked(ctx);
  const lines: RuleLine[] = [L('Find the cause of the ulcer and treat it; heal the ulcer and stop it coming back', DRAFT_WHY)];
  const top = r.filter(x => x.level !== 'possible');
  const maybe = r.filter(x => x.level === 'possible');
  for (const c of top) {
    lines.push(L(`${c.level === 'confirmed' ? 'Confirmed' : 'Likely'} cause: ${c.label}`, `Cause screen: ${c.reasons.join('; ') || 'result'} (${DRAFT_WHY})`));
  }
  if (maybe.length) lines.push(L(`Possible causes to exclude: ${maybe.map(m => m.label).join(', ')}`, `Cause screen: ${maybe.map(m => `${m.label.toLowerCase()} — ${m.reasons.join(', ')}`).join('; ')}`));
  if (!r.length) lines.push(L('Cause not clear yet: complete the screen (ABPI, edge, background); if still unclear after the blood tests, biopsy the edge', DRAFT_WHY));
  if (r.length > 1 && top.length) lines.push(L('More than one cause can act together (e.g. venous with diabetes or sickle cell): treat each', DRAFT_WHY));
  return { problem: { goals: lines } };
};

const handoffs: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const seen = new Set<string>();
  const lines: RuleLine[] = [];
  for (const c of ranked(ctx).filter(x => x.level !== 'possible')) {
    const h = HANDOFF[c.cause];
    if (!h || seen.has(h.moduleId)) continue;
    seen.add(h.moduleId);
    lines.push(L(`Continue in the ${h.label}: the answers given here are carried over`, `${c.level === 'confirmed' ? 'Confirmed' : 'Likely'} ${c.label.toLowerCase()} ulcer has its own review (${DRAFT_WHY})`));
  }
  return lines.length ? { problem: { treatment: lines } } : null;
};

const compression: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const x = cluFacts(ctx);
  const r = ranked(ctx);
  const lines: RuleLine[] = [];
  if (x.swelling === 'new_one_leg') {
    lines.push(L('No compression until a DVT is excluded: venous duplex today', 'New painful swelling of one leg (NICE NG158)', 'urgent'));
  } else if (x.abpiLow == null || x.abpiHigh == null) {
    lines.push(L('No compression until the ABPI is measured: measure the ABPI of both legs (hand-held Doppler) at this visit', `Compression needs arterial disease excluded (${CLU_BASIS})`, 'urgent'));
  } else if (x.abpiHigh > 1.3) {
    lines.push(L('No compression on this reading: calcified arteries give a falsely high ABPI; toe pressures or arterial duplex first', `ABPI ${x.abpiHigh} (over 1.3) (${CLU_BASIS})`, 'urgent'));
  } else if (x.abpiLow < 0.5) {
    lines.push(L('No compression: critical arterial disease', `ABPI ${x.abpiLow} (under 0.5) (${CLU_BASIS})`, 'urgent'));
  } else if (x.abpiLow < 0.8) {
    lines.push(L('Reduced compression only (about 20–25 mmHg), and only with vascular advice', `ABPI ${x.abpiLow} (0.5–0.79) (${CLU_BASIS})`, 'urgent'));
  } else if (isOn(r, 'venous') || isOn(r, 'lymphoedema') || x.swelling === 'pitting') {
    lines.push(L(isOn(r, 'lymphoedema') && !isOn(r, 'venous')
      ? 'Compression can be used: lymphoedema bandaging by a trained nurse or lymphoedema service'
      : 'Full compression can be used (about 40 mmHg, multilayer or two-layer, by a trained nurse): set it in the venous leg ulcer review',
    `ABPI ${x.abpiLow}${x.abpiHigh !== x.abpiLow ? `–${x.abpiHigh}` : ''} (0.8–1.3) (${CLU_BASIS})`));
  } else {
    lines.push(L('No compression needed for this cause unless the leg swells (the ABPI allows it)', `ABPI ${x.abpiLow} (0.8–1.3), no venous or lymphatic cause found (${CLU_BASIS})`));
  }
  if (isOn(r, 'pyoderma')) {
    lines.push(L('No sharp debridement and no skin graft while pyoderma gangrenosum is possible (it spreads after injury — pathergy); gentle cleansing and a non-adherent moist dressing', `Pyoderma gangrenosum (${DRAFT_WHY})`, 'urgent'));
  }
  if (x.drugs.includes('caustic')) lines.push(L('Stop caustic, herbal or traditional applications on the ulcer', `They damage the wound bed (${DRAFT_WHY})`));
  return { general: [G('Wound care and dressings', ...lines)] };
};

/** What each cause without its own review adds to the plan (DRAFT). */
type CausePlan = { investigations?: RuleLine[]; treatment?: RuleLine[]; referrals?: RuleLine[]; cautions?: string[] };
function causePlan(c: CluCause, x: CluFacts): CausePlan {
  const why = (t: string, basis = DRAFT_WHY) => `${t} (${basis})`;
  switch (c) {
    case 'arterial':
    case 'mixed':
      return {
        investigations: [L('Arterial duplex of the leg (CT or MR angiography if revascularisation is considered)', why('Arterial or mixed ulcer'))],
        treatment: [L('Vascular secondary prevention if no contraindication: stop smoking, an antiplatelet and a statin (doses by the prescriber), blood pressure and glucose control', why('Peripheral arterial disease'))],
      };
    case 'lymphoedema':
      return {
        investigations: [L('Filarial antigen test or a night blood film; ask about barefoot soil exposure (podoconiosis)', why('Lymphoedema in Nigeria', WHO_SKIN_NTD))],
        treatment: [L('Lymphoedema care: daily washing and drying between the toes, emollient, elevation, exercise; treat fungal infection between the toes', why('Lymphoedema skin care', WHO_SKIN_NTD))],
        referrals: [L('Lymphoedema service or physiotherapy for decongestive therapy', why('Lymphoedema'))],
      };
    case 'vasculitis':
      return {
        investigations: [L('ANCA, ANA, rheumatoid factor, complement C3/C4, hepatitis B and C, cryoglobulins; urine dipstick for blood and protein', why('Possible vasculitis'))],
        referrals: [L('Rheumatology (or dermatology)', why('Vasculitis needs systemic treatment'))],
      };
    case 'pyoderma':
      return {
        investigations: [L('Look for an underlying cause: FBC and film, serum protein electrophoresis, bowel symptoms (faecal calprotectin), joint symptoms', why('Pyoderma gangrenosum is often linked to bowel, joint or blood disease'))],
        treatment: [L('Systemic treatment (a corticosteroid or ciclosporin) is started by dermatology; good pain relief', why('Pyoderma gangrenosum'))],
        referrals: [L('Dermatology urgently', why('Pyoderma gangrenosum'), 'urgent')],
      };
    case 'martorell':
      return {
        treatment: [L('Control the blood pressure (target set by the physician); strong, regular pain relief', why('Hypertensive (Martorell) ulcer'))],
        referrals: [L('Plastic surgery: early debridement and a split-skin graft give the fastest healing and pain relief', why('Martorell ulcer'))],
      };
    case 'calciphylaxis':
      return {
        investigations: [L('Calcium, phosphate, parathyroid hormone, albumin', why('Possible calciphylaxis'))],
        referrals: [L('Nephrology urgently: calcium, phosphate and dialysis changes; stopping warfarin and calcium or vitamin D supplements is the nephrologist\'s decision; biopsy only on specialist advice', why('Calciphylaxis'), 'urgent')],
      };
    case 'leprosy':
      return {
        investigations: [L('Slit-skin smear and a check for leprosy reactions if leprosy is not yet treated', why('Leprosy neuropathy', WHO_SKIN_NTD))],
        treatment: [L('Protect the numb foot: offload the ulcer, protective footwear, check the foot every day', why('Neuropathic ulcer', WHO_SKIN_NTD))],
        referrals: [L('Leprosy / TB programme (multidrug therapy if active)', why('Leprosy', WHO_SKIN_NTD))],
      };
    case 'blood_disorder':
      return {
        investigations: [L('Blood film; JAK2 if the Hb or platelets are high', why('Possible myeloproliferative disorder'))],
        referrals: [L('Haematology', why('Blood disorder as the cause of the ulcer'))],
      };
    case 'hydroxyurea':
      return { referrals: [L('Haematology: discuss reducing or stopping hydroxyurea — the ulcer usually heals only after that', why('Hydroxyurea ulcer'))] };
    case 'drug':
      return {
        treatment: [
          ...(x.drugs.includes('nicorandil') ? [L('Ask the prescriber to stop nicorandil if possible: nicorandil ulcers heal only after it is stopped', why('Nicorandil ulcer'))] : []),
          ...(x.drugs.includes('methotrexate') ? [L('Review methotrexate with its prescriber (dose, folic acid, FBC)', why('Methotrexate ulcer'))] : []),
          ...(x.drugs.includes('warfarin') ? [L('Skin necrosis on warfarin: haematology today (protein C or S deficiency, heparin cover)', why('Warfarin skin necrosis'), 'urgent')] : []),
          ...(x.drugs.includes('injecting') ? [L('Injection ulcer: harm-reduction service, blood-borne virus tests (HIV, hepatitis B and C), check for retained needle or abscess', why('Injecting drug use'))] : []),
        ],
      };
    case 'tropical':
      return {
        treatment: [L('Tropical ulcer: clean and remove slough, a course of penicillin and metronidazole (doses by the prescriber), improve nutrition; skin graft once clean if large', why('Tropical ulcer', WHO_SKIN_NTD))],
      };
    case 'buruli':
      return {
        investigations: [L('Two swabs from the undermined edge (or a fine-needle aspirate of a nodule) for IS2404 PCR and Ziehl–Neelsen stain', why('Suspected Buruli ulcer', WHO_BURULI), 'urgent')],
        treatment: [L('Buruli ulcer: rifampicin with clarithromycin for 8 weeks, dosed by weight under the national programme; wound care; prevent contractures; surgery only after the antibiotics if needed', why('Buruli ulcer', WHO_BURULI))],
        referrals: [L('State Buruli ulcer / NTD programme (notify)', why('Buruli ulcer', WHO_BURULI))],
      };
    case 'tb':
      return {
        investigations: [L('Biopsy for histology and TB culture / GeneXpert; chest X-ray; HIV test', why('Possible skin TB'))],
        referrals: [L('TB programme (DOTS)', why('Skin tuberculosis'))],
      };
    case 'leishmaniasis':
      return {
        investigations: [L('Slit-skin smear or biopsy of the raised edge for Leishmania', why('Possible cutaneous leishmaniasis', WHO_SKIN_NTD))],
        referrals: [L('Dermatology or infectious diseases', why('Cutaneous leishmaniasis', WHO_SKIN_NTD))],
      };
    case 'mycetoma':
      return {
        investigations: [L('Microscopy and culture of the grains; X-ray of the foot for bone involvement', why('Possible mycetoma', WHO_SKIN_NTD))],
        referrals: [L('Mycetoma specialist (dermatology / surgery): treatment depends on fungal or bacterial grains', why('Mycetoma', WHO_SKIN_NTD))],
      };
    case 'yaws':
      return {
        investigations: [L('Treponemal rapid test (and confirmatory test if available)', why('Possible yaws', WHO_SKIN_NTD))],
        referrals: [L('Yaws / NTD programme: single-dose azithromycin by weight treats the patient and contacts', why('Yaws', WHO_SKIN_NTD))],
      };
    case 'osteomyelitis':
      return {
        investigations: [L('X-ray of the bone under the ulcer (MRI if available); ESR and CRP; bone sample for culture before antibiotics if stable', why('Possible osteomyelitis'))],
        referrals: [L('Orthopaedic or plastic surgery for debridement of infected bone', why('Osteomyelitis'))],
      };
    case 'chronic_infection':
      return {
        treatment: [L('Debride slough and biofilm; an antimicrobial dressing for 2 weeks, then review', why('Chronic wound infection', IWII))],
      };
    case 'marjolin':
    case 'scar':
      return {
        referrals: [L('Plastic surgery: wide excision with a graft or flap if the biopsy shows cancer (or for an unstable scar); examine the groin nodes', why(c === 'marjolin' ? 'Marjolin ulcer' : 'Unstable scar'))],
      };
    case 'bcc':
    case 'melanoma':
      return { referrals: [L('Plastic surgery / skin cancer team (melanoma: staging)', why(CLU_CAUSE_LABEL[c]), 'urgent')] };
    case 'kaposi':
      return {
        investigations: [L('HIV test, CD4 count and viral load', why('Kaposi sarcoma'))],
        referrals: [L('HIV clinic (start or optimise ART) and oncology', why('Kaposi sarcoma'), 'urgent')],
      };
    case 'lymphoma':
      return { referrals: [L('Haematology / oncology', why('Lymphoma'), 'urgent')] };
    case 'factitious':
      return {
        treatment: [L('If self-injury is possible: a sealed dressing that cannot be removed between visits to test healing, and a kind, private mental health review', why('Possible self-inflicted ulcer'))],
      };
    default:
      return {};
  }
}

const causes: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const x = cluFacts(ctx);
  const out: Required<CausePlan> = { investigations: [], treatment: [], referrals: [], cautions: [] };
  for (const c of ranked(ctx).filter(r => r.level !== 'possible' || ['buruli', 'tb', 'osteomyelitis', 'marjolin', 'melanoma', 'kaposi', 'calciphylaxis', 'vasculitis', 'pyoderma'].includes(r.cause))) {
    const p = causePlan(c.cause, x);
    out.investigations.push(...(p.investigations ?? []));
    out.treatment.push(...(p.treatment ?? []));
    out.referrals.push(...(p.referrals ?? []));
    out.cautions.push(...(p.cautions ?? []));
  }
  const dedupe = (lines: RuleLine[]) => [...new Map(lines.map(l => [l.text, l])).values()];
  return {
    problem: { investigations: dedupe(out.investigations), treatment: dedupe(out.treatment), referrals: dedupe(out.referrals) },
    ...(out.cautions.length ? { cautions: [...new Set(out.cautions)] } : {}),
  };
};

const investigations: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review') return null;
  const a = ctx.answers;
  const x = cluFacts(ctx);
  const lines: RuleLine[] = [];
  const want = [
    'FBC', 'ESR and CRP', 'urea, electrolytes and creatinine', 'blood glucose',
    numOf(a, f('hba1c')) == null ? 'HbA1c' : '', numOf(a, f('albumin')) == null && numOf(a, 'core.albumin') == null ? 'albumin' : '', 'urine dipstick',
  ].filter(Boolean);
  lines.push(L(want.join(', '), `Baseline for any chronic leg ulcer (${CLU_BASIS})`));
  if (x.abpiLow == null) lines.push(L('ABPI of both legs (hand-held Doppler)', `Required before compression (${CLU_BASIS})`, 'urgent'));
  if (x.abpiHigh != null && x.abpiHigh > 1.3) lines.push(L('Toe pressures / toe–brachial index, or arterial duplex', 'ABPI over 1.3 (calcified arteries)', 'urgent'));
  if (!answered(a, 'core.haemoglobinopathy') || isOneOf(a, 'core.haemoglobinopathy', 'unknown')) lines.push(L('Haemoglobin genotype (electrophoresis) if not known', `Sickle cell disease is a common cause of leg ulcers in Nigeria (${DRAFT_WHY})`));
  if (!x.hiv && !isOneOf(a, f('hiv'), 'negative')) lines.push(L('Offer an HIV test (with consent)', `HIV changes the causes to consider: Kaposi sarcoma, TB, infections (${DRAFT_WHY})`));
  if (isOn(ranked(ctx), 'venous') && (!answered(a, f('duplex')) || isOneOf(a, f('duplex'), 'not_done'))) {
    lines.push(L('Venous duplex scan of the leg', `Confirms reflux; superficial reflux can be treated by ablation (${CLU_BASIS})`));
  }
  if (iwiiStage(a).total != null && (iwiiStage(a).total ?? 0) >= 3) lines.push(L('Tissue sample or swab for culture after cleansing', `Spreading infection (${IWII})`));
  return { problem: { investigations: lines } };
};

const biopsy: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const x = cluFacts(ctx);
  const why = biopsyTriggers(x, ctx.phase, typeof ctx.answers[f('status')] === 'string' ? String(ctx.answers[f('status')]) : null);
  if (!why.length) return null;
  const r = ranked(ctx);
  const infective = ['tb', 'leishmaniasis', 'mycetoma', 'buruli'].filter(c => isOn(r, c as CluCause));
  return { problem: {
    investigations: [L(
      `Biopsy within 2 weeks: punch or incisional biopsy from the ulcer edge (several sites in a large ulcer), for histology${infective.length ? '; also tissue for TB culture / GeneXpert, fungal culture and Leishmania' : ''}`,
      `${why.join('; ')} — exclude skin cancer and specific causes (${CLU_BASIS})`, 'urgent')],
    referrals: [L('Dermatology or plastic surgery for the biopsy', 'Biopsy needed', 'urgent')],
  } };
};

const vascular: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const x = cluFacts(ctx);
  const urgent = urgentVascular(x);
  if (urgent.length) return { problem: { referrals: [L('Vascular surgeon urgently (today or within 24 hours)', `${urgent.join('; ')} (${CLU_BASIS})`, 'urgent')] } };
  const r = ranked(ctx);
  if ((x.abpiLow != null && x.abpiLow < 0.8) || x.pulses === 'absent' || (x.abpiHigh != null && x.abpiHigh > 1.3) || isOn(r, 'arterial', ['confirmed', 'likely']) || isOn(r, 'mixed', ['confirmed', 'likely'])) {
    return { problem: { referrals: [L('Vascular surgeon', `ABPI outside 0.8–1.3, absent pulses, or an arterial or mixed ulcer: revascularisation decides healing (${CLU_BASIS})`)] } };
  }
  return null;
};

const redFlags: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const x = cluFacts(ctx);
  const lines: RuleLine[] = [];
  if (x.flags.includes('nsti')) lines.push(L('Possible necrotising infection: surgical review now (open the necrotising soft tissue infection review); do not wait for imaging', 'Crepitus, dusky spreading skin or pain out of proportion', 'urgent'));
  if (x.flags.includes('systemic')) lines.push(L('Unwell with the ulcer: sepsis screen (observations, lactate, blood cultures) and IV antibiotics', `Systemic infection (${IWII})`, 'urgent'));
  if (x.flags.includes('gangrene')) lines.push(L('Gangrene: keep it dry, no compression, vascular and surgical review today', 'Gangrene', 'urgent'));
  return lines.length ? { problem: { treatment: lines } } : null;
};

const monitoring: PlanRule = ctx => (ctx.phase === 'wound_review' || ctx.phase === 'follow_up' ? { problem: { monitoring: [
  L('Measure and photograph the ulcer every 2–4 weeks (photo and tracing in the wound assessment); expect it to be about 40% smaller by 4 weeks once the cause is treated', `Healing trajectory (${CLU_BASIS})`),
  L('Not healing at 12 weeks despite good care: biopsy and rethink the cause', `Non-healing ulcer (${CLU_BASIS})`),
] } } : null);

const counselling: PlanRule = ctx => (ctx.phase === 'wound_review' || ctx.phase === 'follow_up' ? { counselling: [
  P('Why we look for the cause', 'Leg ulcers have many causes. The treatment depends on the cause, so we check the blood flow, the blood and sometimes take a small sample of the ulcer.', DRAFT_WHY),
  P('Do not put things on the ulcer', 'Do not put herbs, powders, hot water or other mixtures on the ulcer. Use only the dressing we give you.', DRAFT_WHY),
  P('When to come back at once', 'Come the same day for spreading redness, fever, the foot going cold, blue or black, bleeding from the ulcer, or a lump growing in it.', DRAFT_WHY),
] } : null);

const draftNote: PlanRule = ctx => (ctx.phase === 'wound_review' || ctx.phase === 'follow_up' ? { cautions: ['Chronic leg ulcer review: draft rules from guidelines, awaiting owner sign-off — check every line before use.'] } : null);

const PROGRESS: EncounterSection = {
  id: f('progress'),
  title: 'Progress',
  fields: [
    {
      id: f('status'), label: 'The ulcer now', kind: 'select', important: true,
      options: [
        { value: 'healing', label: 'Getting smaller' },
        { value: 'static', label: 'No change', flag: 'amber', flagReason: 'Not healing: recheck the cause (ABPI, biopsy), infection and adherence.' },
        { value: 'worse', label: 'Larger or deeper', flag: 'amber', flagReason: 'Worse: infection, arterial disease, malignancy, pyoderma or the wrong cause.' },
        { value: 'healed', label: 'Healed' },
      ],
    },
  ],
};

export const cluScore: ScoreRule = ({ phase, answers, patient }) => {
  if (phase !== 'wound_review' && phase !== 'follow_up') return null;
  const x = cluFacts({ answers, patient });
  const r = rankCauses(x);
  const incomplete = [
    x.abpiLow == null ? 'ABPI' : '', !x.edge ? 'Edge' : '', !answered(answers, f('history')) ? 'Background' : '', !x.pulses ? 'Foot pulses' : '',
  ].filter(Boolean);
  const top = r[0];
  return {
    id: f('cause_screen'), name: 'Leg ulcer cause screen', abbreviation: 'Cause', total: top ? top.score : null,
    band: top ? {
      label: `${top.level === 'confirmed' ? 'Confirmed' : top.level === 'likely' ? 'Likely' : 'Possible'}: ${top.label}`,
      level: top.level === 'possible' ? 'moderate' : 'high',
      interpretation: r.slice(0, 4).map(c => `${c.label} ${c.score} (${c.level})`).join('; '),
    } : null,
    incomplete,
    source: DRAFT_WHY,
  };
};

// ── Must not miss and governance ────────────────────────────────────────────

export const CLU_MUST_NOT_MISS: MustNotMiss[] = [
  { id: 'malignancy', diagnosis: 'Skin cancer in the ulcer (Marjolin squamous cell cancer, basal cell, melanoma, Kaposi)', ask: 'a rolled or everted edge, overgranulation, bleeding, growth, an old scar, pigment, purple nodules, or no healing after 12 weeks of good care?',
    ifSuspected: 'Biopsy the edge within 2 weeks (several sites); plastic surgery / skin cancer team' },
  { id: 'arterial', diagnosis: 'Critical arterial ischaemia', ask: 'ABPI under 0.5, toe pressure under 30 mmHg, rest pain, absent pulses or gangrene?',
    ifSuspected: 'No compression; vascular surgeon today' },
  { id: 'osteomyelitis', diagnosis: 'Osteomyelitis under the ulcer', ask: 'bone seen or probed, or a deep ulcer over bone that will not heal?',
    ifSuspected: 'X-ray (MRI if available), ESR/CRP, bone sample; surgical review' },
  { id: 'nsti', diagnosis: 'Necrotising soft tissue infection', ask: 'crepitus, dusky rapidly spreading skin, or pain out of proportion?',
    ifSuspected: 'Surgical emergency: open the necrotising soft tissue infection review now' },
  { id: 'buruli', diagnosis: 'Buruli ulcer', ask: 'a painless lump that broke down, a widely undermined edge, or life near rivers or swamps?',
    ifSuspected: 'Swabs for IS2404 PCR and Ziehl–Neelsen; notify the Buruli ulcer programme; no long courses of other antibiotics' },
];

/** Missed-treatment checks of this review (DRAFT). */
const cluChecks = ({ phase, answers, ctx, any }: TreatmentCheckContext): TreatmentGap[] => {
  if (phase !== 'wound_review' && phase !== 'follow_up') return [];
  const x = cluFacts({ answers, patient: ctx.patient });
  const gaps: TreatmentGap[] = [];
  if (!any(COMPRESSION_LINE)) gaps.push({ id: 'clu_compression', label: 'Chronic leg ulcer: compression is not decided (on, reduced, or off with the reason)' });
  if (biopsyTriggers(x, phase, typeof answers[f('status')] === 'string' ? String(answers[f('status')]) : null).length && !any(/biopsy/i)) gaps.push({ id: 'clu_biopsy', label: 'Chronic leg ulcer: a biopsy is indicated but not planned' });
  if (urgentVascular(x).length && !any(/vascular surgeon/i)) gaps.push({ id: 'clu_vascular', label: 'Chronic leg ulcer: critical ischaemia signs but no vascular referral' });
  return gaps;
};

// ── The module ──────────────────────────────────────────────────────────────

const L97_DEPTH: Record<string, string> = { skin: '1', fat: '2', muscle_necrosis: '3', bone_necrosis: '4', muscle: '5', bone: '6' };

/** ICD-10-CM codes for causes confirmed by a biopsy or the PCR (a suspected cause is not coded). */
export const CLU_CONFIRMED_CODES: Partial<Record<CluCause, string>> = {
  vasculitis: 'L95.9', calciphylaxis: 'E83.59', buruli: 'A31.1', leishmaniasis: 'B55.1', mycetoma: 'B47.9',
  kaposi: 'C46.0', lymphoma: 'C85.90',
};

export function cluDiagnoses(ctx: PlanContext): ConditionDiagnosis[] {
  const a = ctx.answers;
  const need = (what: string): ConditionDiagnosis => ({ problem: 'Chronic leg ulcer', primary: true, why: what });
  const sideAns = a[f('side')];
  const sides: ('right' | 'left')[] = sideAns === 'right' ? ['right'] : sideAns === 'left' ? ['left'] : sideAns === 'both' ? ['right', 'left'] : [];
  const site = VLU_SITES.find(s => s.value === a[f('site')]);
  if (!sides.length) return [need('record the leg (right, left or both) to code it')];
  if (!site) return [need('record the ulcer site to code it')];
  const depth = L97_DEPTH[String(a[f('ulcer_depth')])] ?? '9';
  const out: ConditionDiagnosis[] = sides.map(side => ({
    problem: 'Chronic leg ulcer', code: `L97.${site.digit}${side === 'right' ? '1' : '2'}${depth}`, primary: true,
    why: `Non-pressure chronic ulcer, ${side} ${site.label.toLowerCase()}${depth === '9' ? ', depth not recorded' : ''}`,
  }));
  for (const c of rankCauses(cluFacts(ctx)).filter(r => r.level === 'confirmed')) {
    const code = CLU_CONFIRMED_CODES[c.cause]
      ?? (c.cause === 'marjolin' ? (sides.length === 1 ? (sides[0] === 'right' ? 'C44.722' : 'C44.729') : 'C44.721') : undefined)
      ?? (c.cause === 'bcc' ? (sides.length === 1 ? (sides[0] === 'right' ? 'C44.712' : 'C44.719') : 'C44.711') : undefined)
      ?? (c.cause === 'melanoma' ? (sides.length === 1 ? (sides[0] === 'right' ? 'C43.71' : 'C43.72') : 'C43.70') : undefined);
    out.push({ problem: c.label, code, why: c.reasons.join('; ') || 'confirmed result', goal: L(`Treat the ${c.label.toLowerCase()}`, `Confirmed cause (${DRAFT_WHY})`) });
  }
  return out;
}

const iwii = (ctx: PlanContext) => iwiiStage(ctx.answers).total ?? 0;

const base: ProcedureModule = {
  id: ID,
  name: 'Chronic leg ulcer review',
  summary: 'Any leg ulcer open 4–6 weeks or more: a short screen of the ulcer, background, blood supply and red flags ranks every cause (venous, arterial, diabetic, sickle cell, pressure, vasculitis, pyoderma, infection incl. tropical causes, malignancy), hands over to the cause\'s own review, and plans the rest. DRAFT rules awaiting owner sign-off.',
  group: 'wound',
  phases: ['wound_review', 'follow_up'],
  problemLabel: 'Chronic leg ulcer',
  basis: [CLU_BASIS, WHO_BURULI, WHO_SKIN_NTD, IWII, 'NICE NG158 VTE diseases (2020)', 'ICD-10-CM (CDC / NCHS) diagnosis codes'],
  catalog: { educationId: null, educationNote: 'Counselling points and the condition handout are in this review.' },
  sections: {
    wound_review: [ULCER, BACKGROUND, BLOOD_SUPPLY, RED_FLAGS, WORKUP],
    follow_up: [ULCER, PROGRESS, BLOOD_SUPPLY, RED_FLAGS, WORKUP],
  },
  includeCore: { follow_up: ['wound_assessment', 'wound_infection'] },
  detailCore: {
    wound_review: ['patient_factors', 'healing_barriers', 'nutrition', 'pressure', 'psychology', 'social'],
    follow_up: ['nutrition', 'psychology'],
  },
  carryForward: [f('side'), f('site'), f('ulcer_depth'), f('episode'), f('onset'), f('history'), f('drugs'), f('abpi'), f('abpi_other'), f('pulses'), f('neuropathy'), f('exposure'), f('hiv'), f('duplex'), f('biopsy'), f('buruli_pcr')],
  scores: [cluScore],
  planRules: [goals, handoffs, compression, causes, investigations, biopsy, vascular, redFlags, monitoring, counselling, draftNote, diabetesNsaidBlock],
  avoidNsaids: ctx => (diabetesRecorded(ctx) ? NSAID_BLOCK_TEXT : null),
  therapeuticAntibiotics: c => (iwii(c) >= 3 ? 'Spreading or systemic infection of a leg ulcer: treatment-course antibiotics' : null),
  followUp: {
    wound_review: [
      { when: '2 weeks', purpose: 'Results of the cause work-up (blood tests, ABPI, duplex, biopsy): confirm the cause and continue in its own review' },
      { when: '4 weeks', purpose: 'Measure: about 40% smaller? If not, recheck the cause, infection and the blood supply' },
    ],
    follow_up: [{ when: '2–4 weeks until healed', schedule: { kind: 'next', startDay: 14, everyDays: 14, from: 'operation' }, purpose: 'Measure and photograph; results; is the cause right?' }],
  },
  handoffs: [
    { label: 'Venous leg ulcer review', moduleId: 'venous_leg_ulcer_review', phases: ['wound_review', 'follow_up'], when: 'Likely venous or mixed ulcer (answers carried over)' },
    { label: 'Diabetic foot ulcer review', moduleId: 'diabetic_foot_ulcer_review', phases: ['wound_review', 'follow_up'], when: 'Diabetic or neuropathic foot ulcer (answers carried over)' },
    { label: 'Sickle cell ulcer review', moduleId: 'sickle_cell_ulcer_review', phases: ['wound_review', 'follow_up'], when: 'Sickle cell disease or hydroxyurea (answers carried over)' },
    { label: 'Pressure sore review', moduleId: 'pressure_sore_review', phases: ['wound_review', 'follow_up'], when: 'Ulcer from pressure (answers carried over)' },
    { label: 'Cellulitis / abscess review', moduleId: 'cellulitis_abscess_review', phases: ['wound_review', 'follow_up'], when: 'Spreading redness around the ulcer' },
  ],
};

const ungoverned: ProcedureModule = defineConditionModule(base, {
  chipLabel: 'Chronic leg ulcer',
  phases: ['wound_review', 'follow_up'],
  diagnoses: cluDiagnoses,
  medicines: (ctx, i) => {
    if (ctx.phase !== 'wound_review' || iwii(ctx) < 3) return null;
    const systemic = iwii(ctx) >= 4 || hasAny(ctx.answers, f('red_flags'), 'systemic');
    return cellulitisAntibiotics(i, {
      type: 'cellulitis', eron: systemic ? 'III' : 'II', drained: false, facial: false, orbital: false, bite: false,
      necrotising: isYes(ctx.answers, 'core.nsti_concern') || hasAny(ctx.answers, f('red_flags'), 'nsti'), systemic,
      highRiskHost: diabetesRecorded(ctx) || chosen(ctx.answers, 'core.immune').length > 0,
      immunosuppressed: chosen(ctx.answers, 'core.immune').length > 0,
      mrsaRisk: false, unanswered: [],
    }, systemic ? 'Systemic infection from a leg ulcer' : 'Cellulitis around a leg ulcer');
  },
  // NICE NG89: no anti-embolism stockings on a leg with an ulcer.
  stockingsUnsafe: () => 'leg ulcer (NICE NG89)',
  largeOrDeepWound: ctx => (numOf(ctx.answers, 'core.wound_area') ?? 0) >= 10 || isOneOf(ctx.answers, f('ulcer_depth'), 'muscle', 'muscle_necrosis', 'bone', 'bone_necrosis'),
  diabetes: diabetesRecorded,
  heavyExudate: ctx => isOneOf(ctx.answers, 'core.wound_exudate', 'heavy'),
});

export const chronicLegUlcerReview: ProcedureModule = withGovernance(ungoverned, {
  phases: ['wound_review', 'follow_up'],
  wholePatient: true,
  treatmentChecks: cluChecks,
  mustReview: {
    wound_review: ['side', 'site', 'weeks', 'edge', 'base', 'surround', 'pain', 'onset', 'history', 'drugs', 'good_care_12w', 'abpi', 'pulses', 'neuropathy', 'swelling', 'red_flags', 'care_setting', 'antibiotic_allergy'].map(f),
    follow_up: ['status', 'edge', 'abpi', 'pulses', 'red_flags', 'care_setting'].map(f),
  },
  mustNotMiss: { wound_review: CLU_MUST_NOT_MISS, follow_up: CLU_MUST_NOT_MISS.filter(m => m.id !== 'buruli') },
});

