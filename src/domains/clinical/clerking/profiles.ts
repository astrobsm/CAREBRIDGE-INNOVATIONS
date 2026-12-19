/**
 * Smart clerking: how each presenting complaint adapts the shared question
 * modules, without copying them.
 *
 * A complaint is clerked from the general symptom analysis plus its modules
 * (modules*.ts). Those modules are shared — "Wound / ulcer" serves a sacral
 * pressure sore and a venous leg ulcer alike — so their option lists were
 * generic. A PROFILE tailors any question for a family of complaints: the
 * options offered (pressure points for a pressure sore, gaiter area for a
 * venous ulcer, hand zones for a hand injury), the label and hint, whether it
 * is asked at all, and which questions come first. Profiles are layered:
 *
 *   ALL (every complaint) → the complaint's system profiles → its own profile.
 *
 * Rules that keep the rest of the app working:
 *  - question ids and option text are never renamed. A tailored list may add
 *    specific options ("Sacrum", "Heel"); OPTION_ALIASES maps each onto the
 *    generic option the differential rules match on ("Lower back / sacrum",
 *    "Foot (sole / heel)"), so the rules keep firing (engine: valuesForKey);
 *  - a saved answer outside the tailored list is still shown, and a hidden
 *    question that already has an answer is still shown (engine);
 *  - clerkingTailoring.test.ts checks that every tailored key exists and that
 *    no complaint hides a question or an option one of its linked
 *    differential rules needs.
 *
 * Patient-level questions (PATIENT_LEVEL_IDS) are about the patient, not the
 * complaint: they are asked once for all the complaints (engine:
 * sharedQuestionsFor). SHARED_GROUPS are different questions that record the
 * same fact (tetanus status in the injury, burn and wound modules): asked once.
 */
import type { Complaint, ComplaintProfile, QuestionTailor } from './types';
import { PRESSURE_STAGES, WAGNER_GRADES } from './woundSites';

// ── Option lists ───────────────────────────────────────────────────────────

const PRESSURE_SITES = [
  'Sacrum', 'Coccyx', 'Ischial tuberosity (sitting bone)', 'Greater trochanter (side of the hip)', 'Buttock', 'Heel', 'Malleolus (ankle bone)',
  'Occiput (back of the head)', 'Shoulder blade (scapula)', 'Spine (spinous processes)', 'Elbow', 'Knee (side or front)', 'Ear (lying on one side)',
  'Under a device (cast, splint, catheter, tubing, mask)', 'Multiple sites', 'Other',
];
const FOOT_SITES = [
  'Big toe', 'Lesser toe(s) — tip', 'Toe(s) — top / knuckle', 'Between the toes', 'Ball of the foot (under the metatarsal heads)', 'Sole — midfoot',
  'Heel', 'Side of the foot (5th metatarsal)', 'Top of the foot (dorsum)', 'Ankle / malleolus', 'Amputation stump', 'Leg (shin / calf)', 'Multiple sites', 'Other',
];
const LEG_SITES = [
  'Gaiter area — inner ankle (medial malleolus)', 'Gaiter area — outer ankle (lateral malleolus)', 'Lower third of the shin / calf', 'Shin (front of the leg)',
  'Calf (back of the leg)', 'Around the whole leg (circumferential)', 'Top of the foot (dorsum)', 'Heel', 'Toe(s)', 'Knee', 'Thigh', 'Multiple sites', 'Other',
];
const HAND_SITES = [
  'Fingertip / pulp', 'Nail / nail fold', 'Finger — middle or end joint', 'Finger — base / flexor crease', 'Thumb', 'Palm', 'Thumb base (thenar)',
  'Back of the hand', 'Knuckle (MCP joint)', 'Wrist — thumb side', 'Wrist — little-finger side', 'Wrist — front', 'Wrist — back', 'Forearm', 'Elbow', 'Other',
];
const FACE_SITES = [
  'Forehead', 'Temple', 'Eyelid / around the eye', 'Nose', 'Cheek', 'Upper lip', 'Lower lip', 'Chin', 'Jaw line / angle of the jaw',
  'In front of the ear (parotid)', 'Ear', 'Scalp', 'Neck', 'Multiple sites', 'Other',
];
const NECK_SITES = [
  'Midline — moves on swallowing (thyroid / thyroglossal)', 'Under the chin (submental)', 'Under the jaw (submandibular)', 'In front of the ear (parotid)',
  'Behind the ear', 'Side of the neck — upper (along the sternomastoid)', 'Side of the neck — lower', 'Above the collarbone (supraclavicular)',
  'Back of the neck', 'Several areas', 'Other',
];
const SCALP_SITES = ['Front of the scalp', 'Top of the head (vertex)', 'Side of the head (temporal / parietal)', 'Back of the head (occipital)', 'Forehead', 'Outer end of the eyebrow', 'Other'];
const JAW_SITES = ['Lower jaw — front (chin)', 'Lower jaw — body', 'Lower jaw — angle / ramus', 'Upper jaw (maxilla)', 'Gum', 'Palate', 'Other'];
const GROIN_SITES = ['Above the groin crease (inguinal)', 'Below the groin crease (femoral)', 'Extends into the scrotum / labium', 'Groin / inguinal', 'Other'];
const MOUTH_SITES = ['Tongue', 'Floor of the mouth', 'Inside of the cheek', 'Gum', 'Palate', 'Lip', 'Tonsil / throat', 'Other'];
const NAIL_SITES = ['Thumbnail', 'Index fingernail', 'Middle fingernail', 'Ring fingernail', 'Little fingernail', 'Big toenail', 'Other toenail', 'Other'];
const ABDO_SITES = [
  'Right upper abdomen (RUQ)', 'Epigastrium (upper middle)', 'Left upper abdomen (LUQ)', 'Right loin / flank', 'Around the umbilicus', 'Left loin / flank',
  'Right lower abdomen (right iliac fossa)', 'Suprapubic (lower middle)', 'Left lower abdomen (left iliac fossa)', 'Whole abdomen (generalised)', 'Groin / inguinal', 'Other',
];
const CHEST_SITES = ['Central chest (behind the breastbone)', 'Left chest', 'Right chest', 'One spot on the chest wall', 'Upper abdomen / epigastrium', 'Back / between the shoulder blades', 'Other'];
const HEAD_SITES = ['Forehead', 'Temples', 'One side of the head', 'Whole head', 'Back of the head / neck', 'Behind the eye', 'Face / sinuses', 'Other'];
const ENT_SITES = ['Ear', 'Throat', 'Nose / sinuses', 'Eye', 'Tooth / gum', 'Jaw', 'Face', 'Other'];
const URO_SITES = ['Loin (flank)', 'Loin to groin', 'Suprapubic (lower middle)', 'Scrotum / testis', 'Penis', 'Perineum', 'Other'];
const ANAL_SITES = ['At the anus', 'Beside the anus', 'Natal cleft', 'Perineum / genitalia', 'Buttock', 'Other'];
const BREAST_SITES = ['Breast', 'Axilla', 'Chest wall', 'Other'];

/**
 * Specific options mapped onto the generic option the rules, conditions and
 * older records use. Rules read an answer as itself plus its alias.
 */
const SITE_ALIAS: Record<string, string> = {
  Sacrum: 'Lower back / sacrum', Coccyx: 'Lower back / sacrum', 'Ischial tuberosity (sitting bone)': 'Buttock', 'Greater trochanter (side of the hip)': 'Hip',
  Heel: 'Foot (sole / heel)', 'Malleolus (ankle bone)': 'Ankle', 'Occiput (back of the head)': 'Head / scalp', 'Shoulder blade (scapula)': 'Upper back',
  'Spine (spinous processes)': 'Upper back', 'Knee (side or front)': 'Knee', 'Ear (lying on one side)': 'Ear',
  'Big toe': 'Toe(s)', 'Lesser toe(s) — tip': 'Toe(s)', 'Toe(s) — top / knuckle': 'Toe(s)', 'Between the toes': 'Toe(s)',
  'Ball of the foot (under the metatarsal heads)': 'Foot (sole / heel)', 'Sole — midfoot': 'Foot (sole / heel)', 'Side of the foot (5th metatarsal)': 'Foot (sole / heel)',
  'Top of the foot (dorsum)': 'Foot (dorsum)', 'Ankle / malleolus': 'Ankle', 'Amputation stump': 'Foot (sole / heel)',
  'Gaiter area — inner ankle (medial malleolus)': 'Ankle', 'Gaiter area — outer ankle (lateral malleolus)': 'Ankle', 'Lower third of the shin / calf': 'Leg (shin / calf)',
  'Shin (front of the leg)': 'Leg (shin / calf)', 'Calf (back of the leg)': 'Leg (shin / calf)', 'Around the whole leg (circumferential)': 'Leg (shin / calf)',
  'Fingertip / pulp': 'Finger(s) / thumb', 'Nail / nail fold': 'Finger(s) / thumb', 'Finger — middle or end joint': 'Finger(s) / thumb',
  'Finger — base / flexor crease': 'Finger(s) / thumb', Thumb: 'Finger(s) / thumb', Palm: 'Hand (palm)', 'Thumb base (thenar)': 'Hand (palm)',
  'Back of the hand': 'Hand (dorsum)', 'Knuckle (MCP joint)': 'Hand (dorsum)', 'Wrist — thumb side': 'Wrist', 'Wrist — little-finger side': 'Wrist',
  'Wrist — front': 'Wrist', 'Wrist — back': 'Wrist',
  Forehead: 'Face', Temple: 'Face', 'Eyelid / around the eye': 'Eye / periorbital', Cheek: 'Face', 'Upper lip': 'Lip / mouth', 'Lower lip': 'Lip / mouth',
  Chin: 'Face', 'Jaw line / angle of the jaw': 'Face', 'In front of the ear (parotid)': 'Face', Scalp: 'Head / scalp',
  'Midline — moves on swallowing (thyroid / thyroglossal)': 'Neck', 'Under the chin (submental)': 'Neck', 'Under the jaw (submandibular)': 'Neck',
  'Behind the ear': 'Neck', 'Side of the neck — upper (along the sternomastoid)': 'Neck', 'Side of the neck — lower': 'Neck',
  'Above the collarbone (supraclavicular)': 'Neck', 'Back of the neck': 'Neck', 'Several areas': 'Multiple sites',
  'Front of the scalp': 'Head / scalp', 'Top of the head (vertex)': 'Head / scalp', 'Side of the head (temporal / parietal)': 'Head / scalp', 'Back of the head (occipital)': 'Head / scalp',
  'Lower jaw — front (chin)': 'Face', 'Lower jaw — body': 'Face', 'Lower jaw — angle / ramus': 'Face', 'Upper jaw (maxilla)': 'Face', Gum: 'Lip / mouth', Palate: 'Lip / mouth',
  'Above the groin crease (inguinal)': 'Groin / inguinal', 'Below the groin crease (femoral)': 'Groin / inguinal', 'Extends into the scrotum / labium': 'Groin / inguinal',
  Tongue: 'Lip / mouth', 'Floor of the mouth': 'Lip / mouth', 'Inside of the cheek': 'Lip / mouth', Lip: 'Lip / mouth', 'Tonsil / throat': 'Lip / mouth',
  Thumbnail: 'Finger(s) / thumb', 'Index fingernail': 'Finger(s) / thumb', 'Middle fingernail': 'Finger(s) / thumb', 'Ring fingernail': 'Finger(s) / thumb',
  'Little fingernail': 'Finger(s) / thumb', 'Big toenail': 'Toe(s)', 'Other toenail': 'Toe(s)',
  'Right upper abdomen (RUQ)': 'Abdomen (anterior)', 'Epigastrium (upper middle)': 'Abdomen (anterior)', 'Left upper abdomen (LUQ)': 'Abdomen (anterior)',
  'Right loin / flank': 'Flank', 'Left loin / flank': 'Flank', 'Around the umbilicus': 'Abdomen (anterior)', 'Right lower abdomen (right iliac fossa)': 'Abdomen (anterior)',
  'Suprapubic (lower middle)': 'Abdomen (anterior)', 'Left lower abdomen (left iliac fossa)': 'Abdomen (anterior)', 'Whole abdomen (generalised)': 'Abdomen (anterior)',
  'Central chest (behind the breastbone)': 'Chest wall', 'Left chest': 'Chest wall', 'Right chest': 'Chest wall', 'One spot on the chest wall': 'Chest wall',
  'Upper abdomen / epigastrium': 'Abdomen (anterior)', 'Back / between the shoulder blades': 'Upper back',
  Temples: 'Head / scalp', 'One side of the head': 'Head / scalp', 'Whole head': 'Head / scalp', 'Back of the head / neck': 'Head / scalp', 'Behind the eye': 'Eye / periorbital',
  'Face / sinuses': 'Face', Throat: 'Neck', 'Nose / sinuses': 'Nose', Eye: 'Eye / periorbital', 'Tooth / gum': 'Lip / mouth', Jaw: 'Face',
  'Loin (flank)': 'Flank', 'Loin to groin': 'Flank', 'Scrotum / testis': 'Perineum / genitalia', Penis: 'Perineum / genitalia', Perineum: 'Perineum / genitalia',
  'At the anus': 'Perineum / genitalia', 'Beside the anus': 'Perineum / genitalia', 'Natal cleft': 'Lower back / sacrum',
  'Sole of the foot': 'Foot (sole / heel)', 'Under a nail': 'Finger(s) / thumb', 'Outer end of the eyebrow': 'Eye / periorbital', 'Under the breast': 'Breast',
};
const SITE_QUESTIONS = ['wound_site', 'pain_site', 'lump_site', 'lesion_site'];

/** Specific option → the generic option it also counts as, per question. */
export const OPTION_ALIASES: Record<string, Record<string, string>> = {
  ...Object.fromEntries(SITE_QUESTIONS.map(q => [q, SITE_ALIAS])),
  // "Whole abdomen" is also generalised pain.
  aggravating: { 'Standing / walking': 'Weight bearing', 'Standing for long': 'Dependency (hanging down)', 'Walking / standing': 'Weight bearing', Walking: 'Weight bearing',
    'Lying on the sore': 'Pressure / touch', 'Sitting on the sore': 'Pressure / touch', 'Tight footwear': 'Pressure / touch' },
  relieving: { 'Offloading / turning': 'Rest', 'Offloading / special footwear': 'Rest', 'Offloading / avoiding pressure': 'Rest' },
};

/**
 * One question's answer standing for another's in the rules (the precise
 * tetanus question of a condition template answers the generic one).
 */
export const ANSWER_IMPLIES: Record<string, Array<{ from: string; when: string[] | 'any'; value: string }>> = (() => {
  const precise = ['lac_tetanus', 'ab_tetanus', 'fx_tetanus'];
  const simple = ['ht_tetanus', 'fl_tetanus'];
  const rules = (target: string) => [
    ...precise.map(from => ({ from, when: ['Up to date (3+ doses, last under 10 years)'], value: 'Yes' })),
    ...precise.map(from => ({ from, when: ['Incomplete / last dose over 10 years ago', 'Never immunised'], value: 'No' })),
    ...simple.map(from => ({ from, when: ['Up to date (< 10 years)'], value: 'Yes' })),
    ...simple.map(from => ({ from, when: ['Not up to date'], value: 'No' })),
  ];
  const BITES = ['Human bite', 'Dog bite', 'Snake bite', 'Punch — tooth wound over a knuckle (fight bite)'];
  return {
    injury_tetanus: rules('injury_tetanus'), burn_tetanus: rules('burn_tetanus'), wound_tetanus: rules('wound_tetanus'),
    // An injury complaint asks the mechanism, not the generic "precipitating event": the mechanism answers it for the rules.
    precipitant: [
      { from: 'injury_mechanism', when: 'any', value: 'Trauma / injury' },
      { from: 'injury_mechanism', when: BITES, value: 'Insect / animal bite' },
      { from: 'burn_mechanism', when: 'any', value: 'Burn' },
      { from: 'scar_cause', when: ['Burn'], value: 'Burn' },
      { from: 'scar_cause', when: ['Laceration', 'Surgery'], value: 'Trauma / injury' },
    ],
    // A condition template's own question, asked instead of the module's duplicate (DUPLICATE_OF).
    scar_beyond_border: [{ from: 'kel_beyond', when: ['Yes'], value: 'Yes' }, { from: 'kel_beyond', when: ['No'], value: 'No' }],
    scar_recurrence: [{ from: 'kel_recurrence', when: ['Yes'], value: 'Yes' }, { from: 'kel_recurrence', when: ['No'], value: 'No' }, { from: 'kel_recurrence', when: ['Not applicable'], value: 'Not applicable' }],
    lump_site: [
      { from: 'nl_site', when: 'any', value: 'Neck' },
      { from: 'he_site', when: ['Groin (inguinal)', 'Upper thigh below the groin crease'], value: 'Groin / inguinal' },
      { from: 'he_site', when: ['Umbilicus / around the navel', 'Upper midline (epigastric)', 'Through a scar (incisional)', 'Beside a stoma'], value: 'Abdomen (anterior)' },
      { from: 'he_site', when: ['Scrotum'], value: 'Perineum / genitalia' },
    ],
    lump_side: [{ from: 'nl_site', when: ['Midline'], value: 'Midline' }],
  };
})();

/**
 * The values an answer counts as in the rules: itself, its generic alias, and
 * — only when the question itself is unanswered in this complaint — what the
 * complaint's other answers imply.
 */
export function expandedValues(qid: string, answers: Record<string, unknown> | undefined): string[] {
  if (!answers) return [];
  const list = (v: unknown): string[] => (v === undefined || v === null || v === '' ? [] : Array.isArray(v) ? v.map(String) : [String(v)]);
  const own = list(answers[qid]);
  const alias = OPTION_ALIASES[qid];
  const out = [...own, ...(alias ? own.map(v => alias[v]).filter(Boolean) : [])];
  if (own.length) return [...new Set(out)];
  for (const imp of ANSWER_IMPLIES[qid] ?? []) {
    const from = list(answers[imp.from]).filter(v => v !== 'Unknown');
    if (imp.when === 'any' ? from.length > 0 : from.some(v => imp.when.includes(v))) out.push(imp.value);
  }
  return [...new Set(out)];
}

/**
 * A module question not asked when the complaint already asks the same thing
 * in another question (usually a condition template's more precise one):
 * question → the questions that make it redundant. Kept when already answered.
 * Rules that read the hidden question read the other through ANSWER_IMPLIES.
 */
export const DUPLICATE_OF: Record<string, string[]> = {
  wound_discharge_amount: ['wh_exudate'],
  scar_site: ['kel_site', 'wound_site'],
  scar_symptoms: ['kel_symptoms'],
  scar_previous_treatment: ['kel_previous'],
  scar_maturity: ['kel_age_scar'],
  scar_beyond_border: ['kel_beyond'],
  scar_recurrence: ['kel_recurrence'],
  lump_site: ['nl_site', 'he_site'],
  lump_side: ['breast_side'],
  wound_side: ['breast_side'],
  onset: ['ly_onset'],
};

// ── Patient-level questions ────────────────────────────────────────────────

/**
 * Asked once for all the complaints (besides any question with
 * scope: 'patient'): comorbidity, social and risk questions that sit in a
 * complaint module but describe the patient.
 */
export const PATIENT_LEVEL_IDS = new Set<string>([
  // Wounds and skin.
  'wound_contact_sickle', 'wh_nutrition', 'wh_glucose', 'wound_tetanus',
  'lesion_sun', 'lesion_albinism', 'lesion_family', 'lesion_immunosuppressed', 'lesion_previous_skin_cancer',
  'scar_family', 'scar_multiple',
  // Injury and hand.
  'injury_tetanus', 'burn_tetanus', 'lac_tetanus', 'ab_tetanus', 'fx_tetanus', 'ht_tetanus', 'fl_tetanus',
  'injury_dominant', 'hand_dominance', 'injury_occupation_hand', 'ht_occupation', 'hand_demands',
  // Circulation, breast, aesthetic.
  'vasc_smoker', 'vasc_previous_dvt', 'breast_family', 'breast_risk',
  'aes_vte', 'aes_skin_lightening', 'aes_pregnancy_plans', 'aes_weight_stable',
  // Pressure care.
  'pi_continence', 'pi_carer',
  // Bleeding, heart, chest, fever.
  'bleed_anticoag', 'bleed_anticoag_which', 'bleed_disorder', 'hrt_risk', 'hrt_known_cardiac', 'hrt_family_sudden',
  'rs_tb_contact', 'rs_tb_previous', 'rs_biomass', 'rs_occupation', 'rs_vaccines', 'fv_immune',
  // Sickle cell, HIV, diabetes, blood.
  'sk_genotype', 'sk_steady_hb', 'sk_frequency', 'sk_complications', 'sk_treatment', 'cm_sickle',
  'hv_status', 'hv_art', 'hv_adherence', 'hv_vl', 'hv_cd4', 'hv_prophylaxis',
  'en_regimen', 'en_hba1c', 'en_monitoring', 'en_complications', 'en_foot_check',
  'hm_family_bleed', 'hm_transfusions',
  // Bones, theatre, abdomen, liver.
  'jt_steroid_alcohol', 'ot_premorbid_mobility', 'ot_last_meal', 'gs_prev_abdo_surgery', 'gs_af', 'gs_nsaid', 'cr_family', 'hp_hbv', 'hp_alcohol_units',
]);

/**
 * Questions that record the same fact: asked once (the first one present),
 * and an answer is written to every question of the group. A group whose
 * questions offer more precise answers wins over the generic Yes / No one.
 */
export const SHARED_GROUPS: string[][] = [
  ['lac_tetanus', 'ab_tetanus', 'fx_tetanus'],
  ['ht_tetanus', 'fl_tetanus'],
  ['injury_tetanus', 'burn_tetanus', 'wound_tetanus'],
  ['injury_dominant', 'hand_dominance'],
  ['injury_occupation_hand', 'ht_occupation'],
];
/** Generic groups left out when a more precise one is asked (rules still read them through ANSWER_IMPLIES). */
export const SHARED_GROUP_SUPERSEDED: Array<{ generic: number; by: number[] }> = [{ generic: 2, by: [0, 1] }];

// ── Profiles ───────────────────────────────────────────────────────────────

const t = (o: Record<string, QuestionTailor>) => o;
const hide = { hide: true } as const;
const show = { hide: false } as const;

/** Tailoring of the general symptom analysis, built from its parts. */
interface GeneralTailor {
  onset?: string[] | false; course?: string[] | false; severity?: false; timing?: string[] | false; precipitant?: string[] | false;
  aggravating?: string[] | false; relieving?: string[] | false; previous?: string | false; treatment?: string[] | false; function?: string[] | false;
  concerns?: string[] | false; labels?: Record<string, string>; hints?: Record<string, string>;
}
function general(g: GeneralTailor): Record<string, QuestionTailor> {
  const out: Record<string, QuestionTailor> = {};
  // Offering options means the question is asked (a later layer can show what an earlier one hid).
  const set = (id: string, v: string[] | false | undefined) => { if (v === false) out[id] = { hide: true }; else if (v) out[id] = { options: v, hide: false }; };
  set('onset', g.onset); set('course', g.course); if (g.severity === false) out.severity = { hide: true };
  set('timing', g.timing); set('precipitant', g.precipitant); set('aggravating', g.aggravating); set('relieving', g.relieving);
  if (g.previous === false) out.previous_episodes = { hide: true }; else if (g.previous) out.previous_episodes = { label: g.previous, hide: false };
  set('treatment_so_far', g.treatment); set('function', g.function); set('concerns', g.concerns);
  for (const [id, label] of Object.entries(g.labels ?? {})) out[id] = { ...out[id], label };
  for (const [id, hint] of Object.entries(g.hints ?? {})) out[id] = { ...out[id], hint };
  return out;
}

const CONCERNS_WOUND = ['Healing', 'Pain relief', 'Smell / discharge', 'Fear of amputation', 'Fear of cancer', 'Appearance', 'Cost of treatment', 'Return to work', 'Other', 'Not discussed'];
const CONCERNS_MEDICAL = ['Getting a diagnosis', 'Feeling better', 'Pain relief', 'Fear of cancer', 'Cost of treatment', 'Return to work', 'Other', 'Not discussed'];
const CONCERNS_BURN = ['Pain relief', 'Healing', 'Scarring / appearance', 'Function / contracture', 'Return to work / school', 'Cost of treatment', 'Other', 'Not discussed'];
const TREAT_WOUND = ['None', 'Self-medication', 'Over-the-counter analgesics', 'Antibiotics (oral)', 'Antibiotics (injection)', 'Herbal / traditional medicine', 'Topical / native application',
  'Wound dressing at a clinic', 'Surgery elsewhere', 'Admitted elsewhere', 'Unknown', 'Other'];
const TREAT_MEDICAL = ['None', 'Self-medication', 'Over-the-counter analgesics', 'Antimalarial', 'Antibiotics (oral)', 'Antibiotics (injection)', 'Herbal / traditional medicine', 'Admitted elsewhere', 'Unknown', 'Other'];
const COURSE_ACUTE = ['Improving', 'Static / unchanged', 'Progressively worsening', 'Rapidly worsening', 'Unknown'];
const ONSET_SLOW = ['Since birth', 'Noticed in childhood', 'Gradual / insidious (weeks–months)', 'Subacute (days)', 'Acute (hours)', 'Sudden (seconds–minutes)', 'Unknown'];

export const PROFILES: Record<string, ComplaintProfile> = {
  /** Every complaint: claudication only where the limb's circulation is in question. */
  all: { tailor: t({ pain_claudication: hide }) },

  // ── Wounds ──
  wound: {
    tailor: t({
      ...general({
        onset: ['Sudden (seconds–minutes)', 'Acute (hours)', 'Subacute (days)', 'Gradual / insidious (weeks–months)', 'Unknown'],
        timing: ['Constant', 'Worse at night', 'Worse on standing / walking', 'Worse at the end of the day', 'Worse at dressing changes', 'No pattern', 'Unknown'],
        precipitant: ['None identified', 'Trauma / injury', 'Insect / animal bite', 'Burn', 'Injection', 'Surgery / procedure', 'Pressure / immobility', 'Scratching / a pimple or boil',
          'Footwear / rubbing', 'Infection', 'Traditional / herbal treatment', 'Unknown', 'Other'],
        aggravating: ['Standing / walking', 'Dependency (hanging down)', 'Pressure / touch', 'Movement', 'Dressing changes', 'Cold', 'Elevation', 'None', 'Other'],
        relieving: ['Rest', 'Elevation', 'Dependency', 'Dressing', 'Compression', 'Offloading / avoiding pressure', 'Analgesics', 'Antibiotics', 'Nothing relieves it', 'None', 'Other'],
        treatment: TREAT_WOUND, concerns: CONCERNS_WOUND,
        labels: { onset: 'How it began', timing: 'Pattern of pain / discharge', previous_episodes: 'Similar wounds before' },
        hints: { aggravating: 'What makes the wound worse or more painful.' },
      }),
      pain_site: hide, pain_radiation: hide,
    }),
    first: ['wound_site', 'wound_sites_detail', 'wound_start', 'wound_size_change', 'wound_on_scar', 'wound_heaped_edge', 'wound_discharge', 'wound_odour'],
  },
  chronic_ulcer: {
    tailor: t({
      // Claudication and rest pain only when the ulcer is on the leg or foot.
      pain_claudication: { hide: false, showIf: { q: 'wound_site', in: ['Leg (shin / calf)', 'Ankle', 'Foot (dorsum)', 'Foot (sole / heel)', 'Toe(s)', 'Knee', 'Thigh'] } },
    }),
  },
  pressure: {
    tailor: t({
      ...general({
        onset: ['Acute (hours)', 'Subacute (days)', 'Gradual / insidious (weeks–months)', 'Unknown'], severity: false, timing: false,
        precipitant: ['Pressure / immobility', 'Admission or operation elsewhere', 'Acute illness that kept the patient in bed', 'Lying on the floor or a hard surface for long (fall, collapse)',
          'Device (cast, splint, catheter, tubing, mask)', 'Surgery / procedure', 'Unknown', 'Other'],
        aggravating: ['Lying on the sore', 'Sitting on the sore', 'Sliding down the bed / shearing', 'Moisture / incontinence', 'Infrequent turning', 'Poor eating', 'Spasms',
          'Hard mattress / chair', 'None', 'Other'],
        relieving: ['Offloading / turning', 'Pressure-relieving mattress / cushion', 'Dressing', 'Analgesics', 'Antibiotics', 'Nothing relieves it', 'None', 'Other'],
        treatment: ['None', 'Dressings at home', 'Wound dressing at a clinic', 'Regular turning', 'Pressure-relieving mattress', 'Antibiotics (oral)', 'Antibiotics (injection)',
          'Herbal / traditional medicine', 'Topical / native application', 'Surgery elsewhere', 'Admitted elsewhere', 'Unknown', 'Other'],
        function: ['Walks independently', 'Walks with help', 'Wheelchair user', 'Bed-bound', 'Unknown'],
        labels: { onset: 'How quickly it appeared', precipitant: 'What led to the sore', aggravating: 'What makes it worse', function: 'Mobility', previous_episodes: 'Pressure sores before' },
        hints: { aggravating: 'Ask about turning, sliding down the bed, wet sheets and spasms.' },
      }),
      wound_site: { options: PRESSURE_SITES, label: 'Site(s) (pressure points)' },
      wound_sites_detail: { options: PRESSURE_STAGES, label: 'Each pressure sore: side, stage and clinical phase' },
      wound_start: { options: ['Over a pressure area (bed sore)', 'As a red or dark patch that blistered', 'Under a cast, splint or device', 'After lying on the floor for long',
        'After surgery (wound breakdown)', 'On a scar / old burn scar', 'Unknown', 'Other'] },
      wound_numbness: { label: 'Reduced feeling over the area', hint: 'Reduced sensation (spinal cord injury, stroke, neuropathy): sores recur unless pressure is managed.' },
      pain_night: hide,
    }),
    first: ['wound_site', 'wound_sites_detail', 'wound_start', 'wound_size_change', 'wound_discharge', 'wound_odour', 'wound_on_scar'],
  },
  leg_ulcer: {
    tailor: t({
      ...general({
        timing: ['Constant', 'Worse at the end of the day', 'Worse at night', 'Worse on standing / walking', 'No pattern', 'Unknown'],
        precipitant: ['None identified', 'Trauma / injury', 'Insect / animal bite', 'Scratching / a pimple or boil', 'Injection', 'Burn', 'Surgery / procedure', 'Unknown', 'Other'],
        aggravating: ['Standing for long', 'Dependency (hanging down)', 'Walking', 'Elevation', 'Cold', 'Pressure / touch', 'None', 'Other'],
        relieving: ['Elevation', 'Compression', 'Rest', 'Dependency', 'Dressing', 'Analgesics', 'Antibiotics', 'Nothing relieves it', 'None', 'Other'],
        hints: { aggravating: 'Venous: worse standing, better elevated. Arterial: worse elevated or walking, better hanging down.' },
      }),
      wound_site: { options: LEG_SITES },
      pain_claudication: show,
    }),
    first: ['wound_site', 'wound_sites_detail', 'wound_start', 'wound_on_scar', 'wound_heaped_edge', 'wound_size_change'],
  },
  diabetic_foot: {
    tailor: t({
      ...general({
        precipitant: ['None identified', 'Footwear / rubbing', 'Walking barefoot', 'Trauma / injury', 'Burn', 'Insect / animal bite', 'Nail / corn cutting at home', 'Injection', 'Unknown', 'Other'],
        aggravating: ['Walking / standing', 'Weight bearing', 'Tight footwear', 'Elevation', 'Dependency (hanging down)', 'Night time', 'None', 'Other'],
        relieving: ['Rest', 'Dependency', 'Offloading / special footwear', 'Dressing', 'Antibiotics', 'Analgesics', 'Nothing relieves it', 'None', 'Other'],
        hints: { aggravating: 'Pain on elevation, eased by hanging the leg down: ischaemia.' },
      }),
      wound_site: { options: FOOT_SITES },
      wound_sites_detail: { options: WAGNER_GRADES, label: 'Each ulcer: side, Wagner grade and clinical phase' },
      wound_start: { options: ['After trauma / injury', 'Spontaneously as a blister', 'From footwear / a tight shoe', 'After a burn (hot water, fire, hot sand)', 'After cutting a corn / nail at home',
        'As a pimple / boil', 'After an insect / snake bite', 'Over a pressure area (bed sore)', 'Unknown', 'Other'] },
      wound_numbness: { label: 'Numbness of the feet (neuropathy)' },
      pain_claudication: show,
    }),
    first: ['wound_site', 'wound_sites_detail', 'wound_pain', 'wound_discharge', 'wound_odour', 'wound_size_change', 'pain_night', 'pain_claudication', 'pain_out_of_proportion'],
  },
  gangrene: { tailor: t({
    wound_site: { options: [...FOOT_SITES.slice(0, -2), 'Finger(s) / thumb', 'Hand (dorsum)', 'Multiple sites', 'Other'] },
    wound_sites_detail: { options: WAGNER_GRADES, label: 'Each area: side, Wagner grade and clinical phase' },
  }) },
  acute_wound: {
    tailor: t({
      ...general({
        onset: false, timing: false, precipitant: false, previous: 'Previous wounds or discharge at this site', course: COURSE_ACUTE,
        aggravating: ['Movement', 'Pressure / touch', 'Using the hand / limb', 'None', 'Other'],
        relieving: ['Rest', 'Elevation', 'Analgesics', 'Dressing', 'Splint', 'Nothing relieves it', 'None', 'Other'],
        treatment: ['None', 'Washed with water', 'Bandaged / dressed', 'Stitched elsewhere', 'Tetanus injection', 'Antibiotics (oral)', 'Antibiotics (injection)', 'Herbal / traditional medicine',
          'Topical / native application', 'Unknown', 'Other'],
        concerns: ['Function', 'Appearance / scarring', 'Pain relief', 'Infection', 'Return to work', 'Cost of treatment', 'Other', 'Not discussed'],
      }),
      pain_night: hide, pain_radiation: hide,
    }),
    first: ['injury_mechanism', 'injury_time', 'injury_bleeding', 'injury_contamination', 'injury_numbness', 'injury_weakness'],
  },
  skin_infection: {
    tailor: t({
      ...general({
        onset: ['Sudden (seconds–minutes)', 'Acute (hours)', 'Subacute (days)', 'Gradual / insidious (weeks–months)', 'Unknown'], timing: false,
        precipitant: ['None identified', 'Trauma / injury', 'Insect / animal bite', 'Injection', 'Scratching / a pimple or boil', 'Fungal infection between the toes', 'Surgery / procedure',
          'Traditional / herbal treatment', 'Unknown', 'Other'],
        aggravating: ['Movement', 'Pressure / touch', 'Dependency (hanging down)', 'Heat', 'None', 'Other'],
        relieving: ['Rest', 'Elevation', 'Warm compress', 'Analgesics', 'Antibiotics', 'It burst / drained', 'Nothing relieves it', 'None', 'Other'],
        treatment: TREAT_WOUND, concerns: CONCERNS_WOUND,
      }),
    }),
  },
  sinus: {
    tailor: t({
      ...general({
        precipitant: ['None identified', 'Trauma / injury', 'Surgery / procedure', 'Injection', 'Infection', 'Sitting for long / hair in the natal cleft', 'Unknown', 'Other'],
        aggravating: ['Sitting', 'Pressure / touch', 'Movement', 'None', 'Other'],
        relieving: ['It discharged', 'Antibiotics', 'Dressing', 'Nothing relieves it', 'None', 'Other'], timing: false,
      }),
    }),
  },
  postop: {
    tailor: t({
      ...general({
        precipitant: ['Surgery / procedure', 'Injection', 'Trauma / injury', 'Infection', 'Medication', 'Unknown', 'Other'],
        labels: { precipitant: 'What it followed' },
        aggravating: ['Movement', 'Coughing / straining', 'Eating', 'Pressure / touch', 'Dressing changes', 'None', 'Other'],
        relieving: ['Rest', 'Analgesics', 'Antibiotics', 'Dressing', 'Drainage of the wound', 'Nothing relieves it', 'None', 'Other'],
        concerns: ['Healing', 'Pain relief', 'Infection', 'Return to work', 'Cost of treatment', 'Other', 'Not discussed'],
      }),
    }),
  },

  // ── Burns ──
  burn_acute: {
    tailor: t({
      // The burn module asks the mechanism, agent, first aid and care before arrival.
      ...general({
        onset: false, timing: false, precipitant: false, treatment: false, course: COURSE_ACUTE,
        aggravating: ['Movement', 'Pressure / touch', 'Dressing changes', 'Heat', 'None', 'Other'],
        relieving: ['Cooling', 'Analgesics', 'Dressing', 'Elevation', 'Rest', 'Nothing relieves it', 'None', 'Other'],
        concerns: CONCERNS_BURN, previous: 'Previous burns',
      }),
      pain_site: hide, pain_radiation: hide, pain_night: hide,
    }),
    first: ['burn_mechanism', 'burn_time', 'burn_enclosed', 'burn_inhalation', 'burn_co_symptoms', 'burn_loc', 'burn_electrical', 'burn_associated_trauma', 'burn_nai_concern'],
  },
  burn_late: {
    tailor: t({
      ...general({
        onset: false,
        precipitant: ['Flame', 'Scald (hot liquid)', 'Contact (hot object)', 'Electrical', 'Chemical', 'Explosion (gas / petrol / kerosene)', 'Unknown', 'Other'],
        timing: ['Constant', 'Worse at night', 'Worse with heat / sweating', 'No pattern', 'Unknown'],
        aggravating: ['Heat / sweating', 'Stretching / movement', 'Friction from clothing', 'Scratching', 'Dressing changes', 'None', 'Other'],
        relieving: ['Moisturiser / massage', 'Silicone gel / sheet', 'Pressure garment', 'Antihistamine', 'Analgesics', 'Dressing', 'Nothing relieves it', 'None', 'Other'],
        treatment: TREAT_WOUND, concerns: CONCERNS_BURN, labels: { precipitant: 'Type of the original burn' },
      }),
      pain_site: hide, pain_radiation: hide,
    }),
  },

  // ── Lumps, skin lesions, scars ──
  lump: {
    tailor: t({
      ...general({
        onset: ONSET_SLOW, severity: false, timing: false,
        precipitant: ['None identified', 'Trauma / injury', 'Insect / animal bite', 'Infection (throat, tooth, skin)', 'Injection', 'Pregnancy / childbirth', 'Unknown', 'Other'],
        aggravating: ['Pressure / touch', 'Movement', 'Coughing / straining', 'Exertion', 'Dependency (hanging down)', 'Heat', 'Before periods', 'None', 'Other'],
        relieving: ['Lying down', 'Pressing on it', 'Analgesics', 'Antibiotics', 'Warm compress', 'Nothing relieves it', 'None', 'Other'],
        treatment: ['None', 'Herbal / traditional medicine', 'Topical / native application', 'Antibiotics (oral)', 'Antibiotics (injection)', 'Incision / drainage elsewhere', 'Surgery elsewhere', 'Unknown', 'Other'],
        concerns: ['Fear of cancer', 'Appearance', 'Pain relief', 'Function', 'Cost of treatment', 'Other', 'Not discussed'],
        labels: { aggravating: 'Makes it bigger or more painful', relieving: 'Makes it smaller or less painful', previous_episodes: 'Similar lumps before' },
      }),
    }),
    first: ['lump_site', 'lump_growth', 'lump_constitutional', 'lump_skin_change', 'lump_painful', 'lump_other_lumps'],
  },
  /** A lump that cannot be a hernia: no reducibility or cough impulse. */
  lump_fixed: { tailor: t({ lump_reducible: hide, lump_cough_impulse: hide }) },
  neck_lump: { tailor: t({ lump_site: { options: NECK_SITES, label: 'Where in the neck' }, aggravating: { addOptions: ['Eating (salivary)'] } }) },
  face_lump: { tailor: t({ lump_site: { options: FACE_SITES }, aggravating: { addOptions: ['Eating (salivary)'] } }) },
  jaw: { tailor: t({ lump_site: { options: JAW_SITES }, aggravating: { addOptions: ['Chewing'] } }) },
  scalp: { tailor: t({ lump_site: { options: SCALP_SITES } }) },
  groin: { tailor: t({ lump_site: { options: GROIN_SITES }, lump_side: { options: ['Left', 'Right', 'Bilateral'] } }), first: ['lump_site', 'lump_reducible', 'lump_cough_impulse', 'lump_painful'] },
  axilla: { tailor: t({ lump_site: { options: ['Axilla', 'Under the breast', 'Breast', 'Groin / inguinal', 'Perineum / genitalia', 'Buttock', 'Other'], label: 'Site (and other sites affected)' } }) },
  breast_lump: { tailor: t({ lump_site: { options: BREAST_SITES, label: 'Site (breast or armpit)' } }) },
  hand_lump: { tailor: t({ lump_site: { options: [...HAND_SITES.slice(0, -1), 'Foot (dorsum)', 'Other'] } }) },
  skin_lesion: {
    tailor: t({
      ...general({
        onset: ['Since birth', 'Noticed in childhood', 'Gradual / insidious (weeks–months)', 'Subacute (days)', 'Unknown'], severity: false, timing: false,
        precipitant: ['None identified', 'Trauma / injury', 'Insect / animal bite', 'Burn', 'Sun exposure', 'Unknown', 'Other'],
        aggravating: ['Sun exposure', 'Scratching / rubbing', 'Shaving', 'Friction from clothing', 'Heat', 'None', 'Other'],
        relieving: ['Topical creams', 'Antihistamine (itch)', 'Nothing relieves it', 'None', 'Other'],
        // "Previous treatment of this lesion" in the module asks it.
        treatment: false,
        concerns: ['Fear of cancer', 'Appearance', 'Itching', 'Bleeding', 'Cost of treatment', 'Other', 'Not discussed'],
        labels: { aggravating: 'Makes it itch, bleed or grow' },
      }),
    }),
    first: ['lesion_change', 'lesion_acral', 'lesion_nail_streak', 'lesion_colour', 'lesion_duration'],
  },
  acral: { tailor: t({ lesion_site: { addOptions: ['Sole of the foot', 'Palm', 'Under a nail'] } }) },
  nail: {
    tailor: t({
      lesion_site: { options: NAIL_SITES, label: 'Which nail' },
      pain_site: { options: ['Fingertip / pulp', 'Nail / nail fold', 'Thumb', 'Big toe', 'Lesser toe(s) — tip', 'Other'] }, pain_radiation: hide,
      // A dark nail after a crush is a haematoma; one that appeared slowly is not.
      onset: { options: ['Sudden (seconds–minutes)', 'Acute (hours)', 'Subacute (days)', 'Gradual / insidious (weeks–months)', 'Since birth', 'Unknown'], hide: false },
    }),
  },
  vascular: {
    tailor: t({
      aggravating: { options: ['Dependency (hanging down)', 'Crying / straining', 'Exertion', 'Heat', 'Pressure / touch', 'None', 'Other'], label: 'Makes it bigger or more painful', hide: false },
    }),
  },
  /** Keloid and hypertrophic scar: the keloid template asks site, symptoms, treatment and recurrence. */
  keloid: { tailor: t({ scar_recurrence_after: { showIf: { q: 'kel_recurrence', in: ['Yes'] } } }), first: ['kel_site', 'scar_cause', 'kel_beyond', 'kel_recurrence'] },
  scar: {
    tailor: t({
      ...general({
        onset: ['Gradual / insidious (weeks–months)', 'Subacute (days)', 'Since birth', 'Unknown'], timing: false,
        // The scar module asks the original injury and previous treatment.
        precipitant: false, treatment: false,
        aggravating: ['Heat / sweating', 'Friction from clothing', 'Stretching / movement', 'Pregnancy', 'Scratching', 'None', 'Other'],
        relieving: ['Steroid injection', 'Silicone gel / sheet', 'Pressure therapy', 'Antihistamine', 'Nothing relieves it', 'None', 'Other'],
        concerns: ['Appearance', 'Itching', 'Pain', 'Restricted movement', 'Fear of recurrence', 'Fear of cancer', 'Cost of treatment', 'Other', 'Not discussed'],
        labels: { onset: 'How the scar developed', previous_episodes: 'Keloids or thick scars before' },
      }),
    }),
    first: ['scar_site', 'scar_cause', 'scar_beyond_border', 'scar_recurrence', 'scar_symptoms'],
  },

  // ── Hand ──
  hand: {
    tailor: t({
      ...general({
        precipitant: ['None identified', 'Trauma / injury', 'Repetitive work', 'Pregnancy / childbirth', 'Insect / animal bite', 'Injection', 'Unknown', 'Other'],
        timing: ['Constant', 'Worse at night', 'Worse in the morning', 'Related to activity', 'Intermittent', 'No pattern', 'Unknown'],
        aggravating: ['Gripping', 'Pinching / opening jars', 'Typing / repetitive use', 'Wrist bending', 'Elbow bending', 'Cold', 'Night time', 'Pressure / touch', 'Movement', 'None', 'Other'],
        relieving: ['Rest', 'Splint', 'Shaking the hand', 'Analgesics', 'Steroid injection', 'Warmth', 'Nothing relieves it', 'None', 'Other'],
        concerns: ['Function', 'Pain relief', 'Return to work', 'Appearance', 'Cost of treatment', 'Other', 'Not discussed'],
      }),
      pain_site: { options: HAND_SITES },
      pain_radiation: { options: ['None', 'To the arm', 'Along a nerve distribution', 'To the shoulder', 'Unknown'] },
    }),
  },
  hand_injury: {
    tailor: t({ pain_site: { options: HAND_SITES } }),
    first: ['injury_mechanism', 'injury_time', 'injury_bleeding', 'injury_numbness', 'injury_weakness', 'injury_dominant', 'injury_occupation_hand'],
  },

  // ── Trauma ──
  trauma: {
    tailor: t({
      ...general({
        onset: false, timing: false, precipitant: false, previous: 'Previous problems at this site (injury, infection, discharge)', course: COURSE_ACUTE,
        aggravating: ['Movement', 'Weight bearing', 'Pressure / touch', 'Breathing in', 'None', 'Other'],
        relieving: ['Rest', 'Splint / immobilisation', 'Elevation', 'Analgesics', 'Nothing relieves it', 'None', 'Other'],
        treatment: ['None', 'Self-medication', 'Over-the-counter analgesics', 'Traditional bone setter', 'Herbal / traditional medicine', 'Splint / bandage elsewhere', 'Wound dressing at a clinic',
          'Antibiotics (oral)', 'Antibiotics (injection)', 'Surgery elsewhere', 'Admitted elsewhere', 'Unknown', 'Other'],
        concerns: ['Pain relief', 'Function', 'Return to work', 'Fear of amputation', 'Appearance', 'Cost of treatment', 'Other', 'Not discussed'],
      }),
      pain_night: { label: 'Night or rest pain, including before the injury', hint: 'Pain at night before a low-energy fracture: pathological fracture (tumour, infection).' },
    }),
    first: ['injury_mechanism', 'injury_time', 'injury_bleeding', 'injury_head', 'injury_deformity', 'injury_numbness', 'injury_weakness'],
  },
  /** A closed injury: no wound to contaminate, no tetanus question. */
  closed_injury: { tailor: t({ injury_tetanus: hide, injury_contamination: hide }) },
  /** Not a hand injury: hand dominance and hand use for work are not asked. */
  not_hand: { tailor: t({ injury_dominant: hide, injury_occupation_hand: hide }) },
  face_injury: { tailor: t({ pain_site: { options: FACE_SITES } }) },

  // ── Congenital, face, breast, aesthetic, lymphoedema ──
  congenital: {
    tailor: t({
      ...general({
        onset: ['Since birth', 'Noticed in infancy', 'Noticed in childhood', 'After injury', 'Unknown'], severity: false, timing: false, precipitant: false,
        aggravating: false, relieving: false,
        treatment: ['None', 'Surgery elsewhere', 'Splint / physiotherapy', 'Traditional bone setter', 'Herbal / traditional medicine', 'Unknown', 'Other'],
        concerns: ['Appearance', 'Feeding', 'Speech', 'Hearing', 'Function', 'Teasing / school', 'Cost of treatment', 'Other', 'Not discussed'],
        labels: { onset: 'First noticed' },
      }),
    }),
  },
  face: { tailor: t({ wound_site: { options: FACE_SITES }, pain_site: { options: FACE_SITES } }) },
  oral: {
    tailor: t({
      wound_site: { options: MOUTH_SITES }, pain_site: { options: MOUTH_SITES },
      aggravating: { options: ['Eating / chewing', 'Spicy or acidic food', 'Hot drinks', 'Brushing teeth', 'Talking', 'None', 'Other'] },
      relieving: { options: ['Mouthwash', 'Analgesics', 'Antibiotics', 'Nothing relieves it', 'None', 'Other'] },
      timing: { hide: true },
    }),
  },
  /** Weakness, numbness, confusion, fits: no aggravating or relieving factors to ask. */
  neuro_deficit: { tailor: t({ aggravating: hide, relieving: hide }) },
  /** Nothing makes it better or worse: a request, a screen or a test result. */
  no_modifiers: { tailor: t({ aggravating: hide, relieving: hide, timing: hide }) },
  eye: {
    tailor: t({
      ...general({
        precipitant: ['None identified', 'Trauma / injury', 'Foreign body', 'Chemical splash', 'Infection (red, sticky eye)', 'Contact lens', 'Traditional eye medicine', 'Medication', 'Unknown', 'Other'],
        aggravating: ['Bright light', 'Reading / close work', 'Eye movement', 'Rubbing', 'Dust / smoke', 'None', 'Other'],
        relieving: ['Eye drops', 'Closing the eyes', 'Analgesics', 'Nothing relieves it', 'None', 'Other'],
        concerns: ['Vision', 'Pain relief', 'Appearance', 'Getting a diagnosis', 'Cost of treatment', 'Other', 'Not discussed'],
      }),
      pain_site: hide,
    }),
  },
  breast: {
    tailor: t({
      ...general({
        timing: ['Constant', 'Related to menses', 'Intermittent', 'No pattern', 'Unknown'],
        precipitant: ['None identified', 'Breastfeeding', 'Trauma / injury', 'Pregnancy / childbirth', 'Medication', 'Surgery / procedure', 'Unknown', 'Other'],
        aggravating: ['Before periods', 'Pressure / touch', 'Movement', 'Breastfeeding', 'Bra / tight clothing', 'None', 'Other'],
        relieving: ['After periods', 'Analgesics', 'Supportive bra', 'Antibiotics', 'Nothing relieves it', 'None', 'Other'],
        concerns: ['Fear of cancer', 'Pain relief', 'Appearance', 'Breastfeeding', 'Cost of treatment', 'Other', 'Not discussed'],
      }),
      pain_site: { options: BREAST_SITES },
      pain_radiation: { options: ['None', 'To the armpit', 'To the arm', 'To the back', 'Unknown'] },
      pain_out_of_proportion: hide, pain_night: hide,
    }),
    first: ['breast_side', 'breast_quadrant', 'breast_lump_duration', 'breast_lump_growth', 'breast_skin', 'breast_axilla', 'breast_discharge_type', 'breast_nipple'],
  },
  aesthetic: {
    tailor: t({
      ...general({
        onset: false, course: false, severity: false, timing: false, precipitant: false, aggravating: false, relieving: false, previous: false, treatment: false, function: false,
        concerns: ['Appearance', 'Clothing fit', 'Self-confidence', 'Function (rashes, back or neck pain)', 'Partner / family wish', 'Cost of treatment', 'Other', 'Not discussed'],
        labels: { concerns: 'Main reason for the consultation' },
      }),
    }),
  },
  lymphoedema: {
    tailor: t({
      ...general({
        onset: ['Since birth', 'Since childhood / puberty', 'Gradual / insidious (weeks–months)', 'Subacute (days)', 'Unknown'],
        precipitant: ['None identified', 'Surgery / procedure', 'Radiotherapy', 'Infection (cellulitis)', 'Trauma / injury', 'Pregnancy / childbirth',
          'Walking barefoot on red clay soil (podoconiosis)', 'Living in a filariasis area', 'Unknown', 'Other'],
        timing: ['Constant', 'Worse at the end of the day', 'Worse in hot weather', 'No pattern', 'Unknown'],
        aggravating: ['Standing for long', 'Dependency (hanging down)', 'Heat', 'Episodes of infection', 'None', 'Other'],
        relieving: ['Elevation', 'Compression', 'Massage / lymphatic drainage', 'Exercise', 'Nothing relieves it', 'None', 'Other'],
      }),
    }),
  },

  // ── Medicine and surgery by system ──
  medical: {
    tailor: t({
      ...general({
        timing: ['Constant', 'Intermittent', 'Worse at night', 'Worse in the morning', 'No pattern', 'Unknown'],
        precipitant: ['None identified', 'Infection', 'Medication', 'Traditional / herbal treatment', 'Travel', 'Pregnancy / childbirth', 'Surgery / procedure', 'Unknown', 'Other'],
        aggravating: false, relieving: false, treatment: TREAT_MEDICAL, concerns: CONCERNS_MEDICAL,
      }),
    }),
  },
  respiratory: {
    tailor: t({
      ...general({
        timing: ['Constant', 'Worse at night', 'Worse in the morning', 'Related to activity', 'Seasonal', 'Intermittent', 'No pattern', 'Unknown'],
        precipitant: ['None identified', 'Infection (cold / flu)', 'Smoke / dust exposure', 'Choking / inhaled object', 'Allergen', 'Exertion', 'Surgery / procedure',
          'Long journey / immobility', 'Medication', 'Pregnancy / childbirth', 'Unknown', 'Other'],
        aggravating: ['Exertion', 'Lying flat', 'Cold air / weather', 'Dust / smoke', 'Allergens (perfume, pollen, animals)', 'Coughing / straining', 'Talking / eating', 'Night time', 'None', 'Other'],
        relieving: ['Rest', 'Sitting up', 'Inhaler', 'Oxygen', 'Antibiotics', 'Sitting forward', 'Nothing relieves it', 'None', 'Other'],
        treatment: TREAT_MEDICAL, concerns: [...CONCERNS_MEDICAL.slice(0, 2), 'Breathing', ...CONCERNS_MEDICAL.slice(2)],
      }),
    }),
  },
  cardio: {
    tailor: t({
      ...general({
        timing: ['Constant', 'Comes on with exertion', 'Related to activity', 'Worse at night', 'Worse lying flat', 'Worse after meals', 'Intermittent', 'No pattern', 'Unknown'],
        precipitant: ['None identified', 'Exertion', 'Emotional stress', 'Infection', 'Long journey / immobility', 'Surgery / procedure', 'Pregnancy / childbirth', 'Medication', 'Unknown', 'Other'],
        aggravating: ['Exertion', 'Lying flat', 'Standing up quickly', 'Eating', 'Cold', 'Stress', 'Caffeine / alcohol', 'None', 'Other'],
        relieving: ['Rest', 'Sitting up', 'Lying down', 'GTN (under the tongue)', 'Sitting forward', 'Diuretic', 'Nothing relieves it', 'None', 'Other'],
        treatment: TREAT_MEDICAL, concerns: CONCERNS_MEDICAL,
      }),
      pain_site: { options: CHEST_SITES },
    }),
    first: ['pain_character', 'pain_radiation', 'pain_score', 'cvs_exertional', 'cvs_sweating', 'cvs_syncope'],
  },
  limb_vascular: {
    tailor: t({
      ...general({
        timing: ['Constant', 'Worse at the end of the day', 'Worse on walking', 'Worse at night', 'Worse when cold', 'No pattern', 'Unknown'],
        precipitant: ['None identified', 'Long journey / immobility', 'Surgery / procedure', 'Pregnancy / childbirth', 'Trauma / injury', 'Insect / animal bite', 'Injection', 'Infection', 'Medication', 'Unknown', 'Other'],
        aggravating: ['Standing for long', 'Walking', 'Dependency (hanging down)', 'Elevation', 'Cold', 'Exertion', 'None', 'Other'],
        relieving: ['Rest', 'Elevation', 'Dependency', 'Compression', 'Sitting forward', 'Nothing relieves it', 'None', 'Other'],
        hints: { relieving: 'Leg pain eased by sitting or bending forward (not by standing still): spinal stenosis rather than arterial claudication.' },
        treatment: TREAT_MEDICAL,
      }),
      pain_claudication: show,
    }),
  },
  abdomen: {
    tailor: t({
      ...general({
        precipitant: ['None identified', 'A large or fatty meal', 'Alcohol binge', 'Medication', 'Traditional / herbal treatment', 'Trauma / injury', 'Surgery / procedure', 'Infection',
          'Pregnancy / childbirth', 'Unknown', 'Other'],
        aggravating: ['Eating', 'Fatty food', 'Movement', 'Coughing / straining', 'Lying flat', 'Bending over', 'Alcohol', 'Passing stool', 'None', 'Other'],
        relieving: ['Eating', 'Antacids', 'Vomiting', 'Passing stool / wind', 'Lying still', 'Sitting forward', 'Knees drawn up', 'Analgesics', 'Nothing relieves it', 'None', 'Other'],
        treatment: TREAT_MEDICAL, concerns: CONCERNS_MEDICAL,
      }),
      pain_site: { options: ABDO_SITES },
    }),
    first: ['pain_site', 'pain_character', 'pain_radiation', 'pain_score'],
  },
  anorectal: {
    tailor: t({
      pain_site: { options: ANAL_SITES },
      aggravating: { options: ['Passing stool', 'Sitting', 'Straining', 'None', 'Other'] },
      relieving: { options: ['Warm sitz bath', 'Laxatives / softer stools', 'Analgesics', 'It burst / drained', 'Nothing relieves it', 'None', 'Other'] },
      pain_radiation: hide,
    }),
  },
  hernia: {
    tailor: t({
      timing: hide,
      aggravating: { options: ['Coughing / straining', 'Lifting / exertion', 'Standing', 'Walking', 'None', 'Other'] },
      relieving: { options: ['Lying down', 'Pushing it back', 'Nothing relieves it', 'None', 'Other'] },
    }),
  },
  urology: {
    tailor: t({
      ...general({
        timing: ['Constant', 'Intermittent', 'Worse at night', 'Comes in waves', 'No pattern', 'Unknown'],
        precipitant: ['None identified', 'Infection', 'Catheter / instrumentation', 'Surgery / procedure', 'Trauma / injury', 'Sexual activity', 'Medication', 'Dehydration', 'Unknown', 'Other'],
        aggravating: ['Passing urine', 'Drinking fluids', 'Exertion / jolting', 'Sexual activity', 'None', 'Other'],
        relieving: ['Passing urine', 'Analgesics', 'Antibiotics', 'Catheter', 'Nothing relieves it', 'None', 'Other'],
        treatment: TREAT_MEDICAL, concerns: CONCERNS_MEDICAL,
      }),
      pain_site: { options: URO_SITES },
    }),
  },
  gynae: {
    tailor: t({
      ...general({
        timing: ['Constant', 'Related to menses', 'Mid-cycle', 'After intercourse', 'Intermittent', 'No pattern', 'Unknown'],
        precipitant: ['None identified', 'Pregnancy / childbirth', 'Miscarriage / termination', 'Contraception change', 'Infection', 'Surgery / procedure', 'Medication', 'Unknown', 'Other'],
        aggravating: ['Periods', 'Intercourse', 'Passing urine', 'Movement', 'None', 'Other'],
        relieving: ['Analgesics', 'Rest', 'Hormonal treatment', 'Nothing relieves it', 'None', 'Other'],
        treatment: TREAT_MEDICAL, concerns: ['Getting a diagnosis', 'Fertility', 'Pain relief', 'Fear of cancer', 'Cost of treatment', 'Other', 'Not discussed'],
      }),
    }),
  },
  obstetric: {
    tailor: t({
      ...general({
        timing: false, aggravating: false, relieving: false,
        precipitant: ['None identified', 'Trauma / fall', 'Intercourse', 'Infection', 'Surgery / procedure', 'Medication', 'Traditional / herbal treatment', 'Unknown', 'Other'],
        treatment: TREAT_MEDICAL, concerns: ["Baby's wellbeing", 'Own health', 'Pain relief', 'Delivery plans', 'Cost of treatment', 'Other', 'Not discussed'],
        previous: 'In a previous pregnancy',
      }),
    }),
  },
  neuro: {
    tailor: t({
      ...general({
        precipitant: ['None identified', 'Trauma / injury', 'Fever / infection', 'Missed medication', 'Alcohol / drugs', 'Stress', 'Lack of sleep', 'Medication', 'Unknown', 'Other'],
        aggravating: ['Bright light', 'Noise', 'Coughing / straining', 'Bending forward', 'Lying flat', 'Movement', 'Stress', 'Lack of sleep', 'Exertion', 'None', 'Other'],
        relieving: ['Rest', 'Dark quiet room', 'Sleep', 'Analgesics', 'Nothing relieves it', 'None', 'Other'],
        treatment: TREAT_MEDICAL, concerns: CONCERNS_MEDICAL,
      }),
    }),
  },
  headache: {
    tailor: t({
      pain_site: { options: HEAD_SITES },
      pain_radiation: { options: ['None', 'To the jaw / neck', 'Behind the eye', 'To the face', 'Unknown'] },
      pain_out_of_proportion: hide,
    }),
    first: ['pain_site', 'pain_character', 'pain_score', 'neuro_headache_red'],
  },
  msk: {
    tailor: t({
      ...general({
        precipitant: ['None identified', 'Trauma / injury', 'Overuse / new activity', 'Infection', 'Injection', 'Medication', 'Unknown', 'Other'],
        aggravating: ['Movement', 'Weight bearing', 'Walking', 'Climbing stairs', 'Bending', 'Sitting', 'Coughing / straining', 'Rest (stiff after resting)', 'Cold', 'Pressure / touch', 'None', 'Other'],
        relieving: ['Rest', 'Movement / exercise', 'Analgesics', 'Heat', 'Cold', 'Lying down', 'Sitting forward', 'Physiotherapy', 'Steroid injection', 'Nothing relieves it', 'None', 'Other'],
        treatment: ['None', 'Self-medication', 'Over-the-counter analgesics', 'Traditional bone setter', 'Herbal / traditional medicine', 'Physiotherapy', 'Steroid injection',
          'Antibiotics (oral)', 'Antibiotics (injection)', 'Surgery elsewhere', 'Admitted elsewhere', 'Unknown', 'Other'],
        concerns: ['Pain relief', 'Function', 'Walking', 'Return to work', 'Fear of cancer', 'Cost of treatment', 'Other', 'Not discussed'],
      }),
    }),
  },
  back: {
    tailor: t({
      pain_claudication: { hide: false, hint: 'In back pain: leg pain on walking eased by sitting or bending forward suggests spinal stenosis; eased by standing still suggests arterial disease.' },
    }),
    first: ['pain_site', 'pain_radiation', 'pain_night'],
  },
  paediatric: {
    tailor: t({
      ...general({
        aggravating: false, relieving: false,
        precipitant: ['None identified', 'Infection (cold, diarrhoea, fever)', 'Trauma / injury', 'Choking / swallowed object', 'Medication', 'Traditional / herbal treatment', 'Unknown', 'Other'],
        function: ['Playing normally', 'Less active / not playing', 'Not feeding / drinking', 'Lethargic / floppy', 'Unknown'],
        concerns: ["Child's comfort", 'Feeding', 'Growth', 'School', 'Getting a diagnosis', 'Cost of treatment', 'Other', 'Not discussed'],
        labels: { function: "Effect on the child's activity" },
      }),
    }),
  },
  newborn: {
    tailor: t({
      ...general({
        onset: ['Since birth', 'First 24 hours of life', 'Day 2–7', 'After the first week', 'Unknown'], severity: false, timing: false, precipitant: false,
        aggravating: false, relieving: false, function: false,
        treatment: ['None', 'Herbal / traditional medicine', 'Treated at another clinic', 'Phototherapy / sunlight', 'Antibiotics (injection)', 'Unknown', 'Other'],
        concerns: ['Feeding', 'Jaundice', 'Breathing', 'Fever', 'Growth', 'Other', 'Not discussed'],
      }),
    }),
  },
  derm: {
    tailor: t({
      ...general({
        timing: ['Constant', 'Worse at night', 'Worse in heat', 'Comes and goes', 'Seasonal', 'No pattern', 'Unknown'],
        precipitant: ['None identified', 'New medicine', 'Medication', 'Insect / animal bite', 'Trauma / injury', 'Injection', 'Infection', 'Contact with a plant / chemical', 'Traditional / herbal treatment', 'Skin-lightening cream', 'Unknown', 'Other'],
        aggravating: ['Heat / sweating', 'Sun exposure', 'Scratching', 'Soap / detergents', 'Certain foods', 'New medicine', 'Stress', 'Night time', 'None', 'Other'],
        relieving: ['Cool bathing', 'Antihistamine', 'Moisturiser', 'Steroid cream', 'Nothing relieves it', 'None', 'Other'],
        treatment: ['None', 'Self-medication', 'Topical / native application', 'Herbal / traditional medicine', 'Steroid / bleaching cream', 'Antibiotics (oral)', 'Antifungal', 'Unknown', 'Other'],
        concerns: ['Itching', 'Appearance', 'Getting a diagnosis', 'Infection', 'Cost of treatment', 'Other', 'Not discussed'],
      }),
    }),
  },
  ent_eye: {
    tailor: t({
      ...general({
        precipitant: ['None identified', 'Cold / flu', 'Trauma / injury', 'Foreign body', 'Swimming / water', 'Loud noise', 'Medication', 'Unknown', 'Other'],
        aggravating: ['Eating / chewing', 'Swallowing', 'Talking', 'Bending forward', 'Cold', 'Lying down', 'Noise', 'Head movement', 'None', 'Other'],
        relieving: ['Analgesics', 'Antibiotics', 'Decongestant', 'Ear / nose drops', 'Keeping still', 'Nothing relieves it', 'None', 'Other'],
        treatment: [...TREAT_MEDICAL.slice(0, -2), 'Eye / ear drops', 'Unknown', 'Other'], concerns: ['Hearing', 'Vision', 'Pain relief', 'Getting a diagnosis', 'Cost of treatment', 'Other', 'Not discussed'],
      }),
      pain_site: { options: ENT_SITES }, pain_out_of_proportion: hide,
    }),
  },
  endocrine: {
    tailor: t({
      ...general({
        timing: false, aggravating: false, relieving: false,
        precipitant: ['None identified', 'Infection', 'Missed medication', 'Stopped treatment (cost)', 'Steroids', 'Pregnancy / childbirth', 'Herbal / traditional medicine', 'Unknown', 'Other'],
        treatment: TREAT_MEDICAL, concerns: CONCERNS_MEDICAL,
      }),
    }),
  },
  mental: {
    tailor: t({
      ...general({
        timing: ['Constant', 'Worse in the morning', 'Worse at night', 'Comes in episodes', 'No pattern', 'Unknown'],
        precipitant: ['None identified', 'Bereavement / loss', 'Relationship problem', 'Financial / work stress', 'Trauma / injury', 'Burn', 'Substance use', 'Childbirth', 'Physical illness', 'Medication', 'Unknown', 'Other'],
        hints: { precipitant: 'Trauma, assault or a burn before the symptoms: ask about flashbacks and avoidance (PTSD).' },
        aggravating: ['Stress', 'Being alone', 'Lack of sleep', 'Alcohol / drugs', 'Crowds', 'None', 'Other'],
        relieving: ['Talking to someone', 'Sleep', 'Prayer / religious support', 'Medication', 'Nothing relieves it', 'None', 'Other'],
        treatment: ['None', 'Counselling', 'Psychiatric medicine', 'Prayer house / spiritual healer', 'Herbal / traditional medicine', 'Admitted elsewhere', 'Unknown', 'Other'],
        concerns: ['Feeling better', 'Sleep', 'Work / school', 'Family relationships', 'Safety', 'Stigma', 'Other', 'Not discussed'],
      }),
    }),
  },
  infection: {
    tailor: t({
      ...general({
        timing: ['Constant', 'Evening rises', 'Comes and goes', 'With chills / rigors', 'Worse at night', 'No pattern', 'Unknown'],
        precipitant: ['None identified', 'Travel', 'Contact with a sick person', 'Rats / rodents at home', 'Animal bite', 'Untreated water', 'Injection / transfusion', 'Unknown', 'Other'],
        aggravating: false,
        relieving: ['Paracetamol / antipyretic', 'Antimalarial', 'Antibiotics', 'Tepid sponging', 'Nothing relieves it', 'None', 'Other'],
        treatment: TREAT_MEDICAL, concerns: CONCERNS_MEDICAL,
      }),
    }),
  },
  haematology: {
    tailor: t({
      ...general({
        precipitant: ['None identified', 'Infection / fever', 'Cold exposure', 'Dehydration', 'Exertion', 'Pregnancy / childbirth', 'Medication', 'Unknown', 'Other'],
        aggravating: ['Cold', 'Dehydration', 'Exertion', 'Infection', 'Stress', 'Movement', 'None', 'Other'],
        relieving: ['Rest', 'Fluids', 'Warmth', 'Analgesics', 'Transfusion', 'Nothing relieves it', 'None', 'Other'],
        treatment: TREAT_MEDICAL, concerns: CONCERNS_MEDICAL,
      }),
    }),
  },
  tox: {
    tailor: t({
      ...general({
        timing: false, aggravating: false, relieving: false,
        precipitant: ['None identified', 'Deliberate (self-harm)', 'Accidental', 'Medication error', 'Food / drink', 'Insect sting / bite', 'Medication', 'Traditional / herbal treatment', 'Unknown', 'Other'],
        treatment: TREAT_MEDICAL, concerns: CONCERNS_MEDICAL,
      }),
    }),
  },
  periop: {
    tailor: t({
      ...general({
        onset: false, course: false, severity: false, timing: false, precipitant: false, aggravating: false, relieving: false, previous: false,
        concerns: ['Safety of the operation', 'Recovery time', 'Cost of treatment', 'Other', 'Not discussed'],
      }),
    }),
  },
  oncology: {
    tailor: t({
      ...general({
        precipitant: false, timing: ['Constant', 'Worse at night', 'Intermittent', 'No pattern', 'Unknown'],
        aggravating: ['Movement', 'Eating', 'Lying flat', 'Pressure / touch', 'None', 'Other'],
        relieving: ['Analgesics', 'Morphine', 'Rest', 'Nothing relieves it', 'None', 'Other'],
        treatment: ['None', 'Surgery elsewhere', 'Chemotherapy', 'Radiotherapy', 'Herbal / traditional medicine', 'Analgesics', 'Unknown', 'Other'],
        concerns: ['Pain relief', 'Getting a diagnosis', 'Treatment options', 'Cost of treatment', 'Family', 'Other', 'Not discussed'],
      }),
    }),
  },
};

/** The profiles of each system. */
export const SYSTEM_PROFILE_KEYS: Record<string, string[]> = {
  'Wounds & skin': ['wound'],
  Burns: ['burn_acute'],
  'Lumps & skin lesions': ['lump'],
  Scars: ['scar'],
  'Hand & upper limb': ['hand'],
  'Congenital & craniofacial': ['congenital'],
  'Breast & body': ['breast'],
  Trauma: ['trauma'],
  General: ['medical'],
  Respiratory: ['respiratory'],
  Cardiovascular: ['cardio'],
  Gastrointestinal: ['abdomen'],
  'Paediatric surgery': ['lump', 'hernia', 'paediatric'],
  Postoperative: ['postop'],
  Genitourinary: ['urology'],
  Gynaecological: ['gynae'],
  Neurological: ['neuro'],
  Musculoskeletal: ['msk'],
  'Paediatric orthopaedics': ['msk', 'paediatric'],
  Skin: ['derm'],
  'Eye & ENT': ['ent_eye'],
  Endocrine: ['endocrine'],
  Psychological: ['mental'],
  'Infection & tropical medicine': ['infection'],
  Haematology: ['haematology'],
  'Acute medicine & toxicology': ['tox'],
  'Perioperative medicine': ['periop'],
  Paediatrics: ['paediatric'],
  Newborn: ['newborn'],
  Obstetrics: ['obstetric'],
  Gynaecology: ['gynae'],
  'Mental health': ['mental'],
  'Ear, nose and throat': ['ent_eye'],
  Eye: ['ent_eye'],
  Urology: ['urology'],
  Oncology: ['oncology'],
  'Plastic surgery conditions': ['lump'],
  'General surgery conditions': ['abdomen'],
  'Internal medicine conditions': ['periop'],
};

/** Complaints whose profiles differ from their system's (replace the system list). */
export const COMPLAINT_PROFILE_KEYS: Record<string, string[]> = {
  // Wounds.
  chronic_ulcer: ['wound', 'chronic_ulcer'],
  leg_ulcer: ['wound', 'leg_ulcer'],
  foot_ulcer: ['wound', 'leg_ulcer', 'diabetic_foot'],
  hot_diabetic_foot: ['wound', 'leg_ulcer', 'diabetic_foot'],
  pressure_sore: ['wound', 'pressure'],
  gangrene: ['wound', 'leg_ulcer', 'gangrene'],
  acute_wound: ['acute_wound'],
  animal_bite: ['acute_wound', 'not_hand'],
  skin_loss: ['acute_wound'],
  snake_bite: ['acute_wound', 'not_hand'],
  cellulitis: ['skin_infection', 'limb_vascular'],
  abscess: ['skin_infection', 'lump', 'lump_fixed'],
  wound_infection: ['wound', 'skin_infection', 'chronic_ulcer'],
  wound_dehiscence: ['wound', 'postop'],
  sinus_fistula: ['wound', 'sinus'],
  pilonidal: ['wound', 'sinus', 'anorectal'],
  // Burns.
  burn_wound_old: ['wound', 'burn_late'],
  burn_contracture: ['scar', 'burn_late'],
  burn_scar_itch: ['scar', 'burn_late'],
  burn_review: ['burn_late'],
  // Lumps and skin lesions.
  neck_lump: ['lump', 'lump_fixed', 'neck_lump'],
  face_lump: ['lump', 'lump_fixed', 'face_lump'],
  jaw_swelling: ['lump', 'lump_fixed', 'jaw'],
  scalp_lump: ['lump', 'lump_fixed', 'scalp'],
  groin_lump: ['lump', 'groin'],
  axillary_lump: ['lump', 'lump_fixed', 'axilla'],
  neurofibromas: ['lump', 'lump_fixed'],
  skin_lesion: ['skin_lesion'],
  keloid: ['scar', 'keloid'],
  hypertrophic_scar: ['scar', 'keloid'],
  pigmented_lesion: ['skin_lesion', 'acral'],
  nail_streak: ['skin_lesion', 'nail'],
  nail_problem: ['skin_lesion', 'hand', 'nail'],
  vascular_lesion: ['skin_lesion', 'congenital', 'vascular'],
  ulcer_in_scar: ['scar', 'wound', 'chronic_ulcer'],
  // Hand.
  hand_injury: ['hand', 'trauma', 'hand_injury'],
  finger_injury: ['hand', 'trauma', 'hand_injury'],
  closed_finger_injury: ['hand', 'trauma', 'hand_injury', 'closed_injury'],
  fight_bite: ['hand', 'trauma', 'hand_injury'],
  high_pressure_injection: ['hand', 'trauma', 'hand_injury'],
  hand_infection: ['hand', 'skin_infection'],
  brachial_plexus: ['trauma', 'neuro', 'closed_injury', 'not_hand'],
  hand_lump: ['hand', 'lump', 'lump_fixed', 'hand_lump'],
  hand_stiffness: ['hand'],
  congenital_hand: ['congenital'],
  // Congenital and craniofacial.
  facial_injury: ['trauma', 'not_hand', 'face_injury'],
  facial_palsy: ['neuro', 'neuro_deficit'],
  noma: ['wound', 'face'],
  oral_ulcer: ['wound', 'oral'],
  // Breast and body.
  breast_lump: ['lump', 'lump_fixed', 'breast_lump', 'breast'],
  breast_size: ['aesthetic', 'breast'],
  post_mastectomy: ['aesthetic', 'breast'],
  breast_implant_problem: ['breast'],
  abdominal_wall: ['aesthetic'],
  aesthetic_request: ['aesthetic'],
  lymphoedema: ['lymphoedema'],
  advanced_breast: ['wound', 'breast'],
  gynaecomastia: ['breast'],
  // Trauma.
  head_injury: ['trauma', 'not_hand'],
  abdominal_trauma: ['trauma', 'not_hand'],
  lower_limb_injury: ['trauma', 'not_hand'],
  pelvic_injury: ['trauma', 'closed_injury', 'not_hand'],
  spinal_injury: ['trauma', 'closed_injury', 'not_hand'],
  dislocation: ['trauma', 'closed_injury'],
  compartment_concern: ['trauma'],
  cast_problem: ['trauma'],
  // Cardiovascular / limb.
  leg_swelling: ['limb_vascular'],
  cold_limb: ['limb_vascular'],
  claudication: ['limb_vascular'],
  varicose_veins: ['limb_vascular'],
  // Abdomen.
  perianal: ['abdomen', 'anorectal'],
  anal_pain: ['abdomen', 'anorectal'],
  rectal_bleeding: ['abdomen', 'anorectal'],
  hernia: ['abdomen', 'hernia', 'lump'],
  irreducible_hernia: ['abdomen', 'hernia'],
  abdominal_lump: ['lump', 'abdomen'],
  child_abdomen: ['abdomen', 'paediatric'],
  flap_problem: ['wound', 'postop'],
  graft_problem: ['wound', 'postop'],
  previous_surgery_complication: ['wound', 'postop'],
  referred_continuing_care: ['postop'],
  // Genitourinary and urology.
  scrotal_swelling: ['urology', 'lump'],
  testis_lump: ['urology', 'lump'],
  genital_ulcer: ['wound', 'urology'],
  // Neurology.
  headache: ['neuro', 'headache'],
  limb_weakness: ['neuro', 'neuro_deficit'],
  numbness: ['neuro', 'neuro_deficit'],
  confusion: ['neuro', 'neuro_deficit'],
  stroke_symptoms: ['neuro', 'neuro_deficit'],
  seizure: ['neuro', 'neuro_deficit'],
  // Eye.
  eye_problem: ['ent_eye', 'eye'],
  red_eye: ['ent_eye', 'eye'],
  sudden_vision_loss: ['ent_eye', 'eye'],
  blurred_vision: ['ent_eye', 'eye'],
  swollen_eyelids: ['ent_eye', 'eye'],
  white_pupil: ['ent_eye', 'eye', 'paediatric'],
  // Gynaecology without symptoms to modify.
  infertility: ['gynae', 'no_modifiers'],
  contraception: ['gynae', 'no_modifiers'],
  cervical_screening: ['gynae', 'no_modifiers'],
  amenorrhoea: ['gynae', 'no_modifiers'],
  numb_patch: ['derm', 'no_modifiers'],
  skin_bleaching: ['derm', 'no_modifiers'],
  // Musculoskeletal.
  back_pain: ['msk', 'back'],
  neck_pain: ['msk', 'back'],
  limb_pain: ['msk', 'limb_vascular'],
  bone_swelling: ['lump', 'lump_fixed', 'msk'],
  chronic_bone_sinus: ['wound', 'sinus', 'msk'],
  limb_deformity: ['congenital', 'msk'],
  knee_injury: ['trauma', 'closed_injury', 'not_hand'],
  achilles_injury: ['trauma', 'closed_injury', 'not_hand'],
  hip_fracture_older: ['trauma', 'closed_injury', 'not_hand'],
  fragility_fracture: ['trauma', 'closed_injury', 'not_hand'],
  // Paediatric orthopaedics.
  child_deformity: ['congenital', 'paediatric'],
  clubfoot: ['congenital', 'paediatric'],
  infant_hip: ['congenital', 'paediatric'],
  // ENT / eye / dental.
  eye_injury: ['ent_eye', 'eye', 'trauma', 'not_hand'],
  // Endocrine, mental health, infection, haematology.
  thyroid: ['lump', 'lump_fixed', 'endocrine', 'neck_lump'],
  self_harm: ['trauma', 'mental'],
  rabies_exposure: ['infection', 'acute_wound', 'not_hand'],
  snakebite_systemic: ['infection', 'acute_wound', 'not_hand'],
  tetanus_symptoms: ['infection'],
  sickle_pain_crisis: ['haematology'],
  lymph_nodes_general: ['haematology', 'lump', 'lump_fixed'],
  anaphylaxis: ['tox'],
  unwell_sepsis: ['infection'],
  child_injury_concern: ['trauma', 'paediatric', 'not_hand'],
  palliative: ['oncology'],
  renal_colic: ['urology'],
  pelvic_pain_discharge: ['gynae'],
  // Condition templates offered as their own complaints.
  cond_syndactyly: ['congenital'],
  cond_polydactyly: ['congenital'],
  cond_congenital_hand: ['congenital'],
  cond_dupuytren: ['hand'],
  cond_carpal_tunnel: ['hand'],
  cond_cubital_tunnel: ['hand'],
  cond_ganglion: ['lump', 'lump_fixed', 'hand_lump'],
  cond_lipoma_cyst: ['lump', 'lump_fixed'],
  cond_malignancy: ['lump', 'lump_fixed'],
  cond_atypical_ulcer: ['wound', 'chronic_ulcer'],
  cond_venous_leg_ulcer: ['wound', 'leg_ulcer'],
  cond_hidradenitis: ['skin_infection'],
  cond_necrotising_soft_tissue_infection: ['skin_infection'],
};

/** The last layer: one complaint's own tailoring. */
export const COMPLAINT_TAILOR: Record<string, ComplaintProfile> = {
  chest_pain: {
    tailor: t({
      pain_site: { options: CHEST_SITES },
      // Pleuritic, musculoskeletal and reflux pain: what a chest-pain history asks.
      aggravating: { addOptions: ['Breathing in', 'Movement', 'Pressure / touch'] },
      relieving: { addOptions: ['Antacids', 'Analgesics'] },
    }),
    first: ['pain_character', 'pain_radiation', 'pain_score', 'cvs_exertional', 'cvs_sweating'],
  },
  toothache: { tailor: t({ pain_site: { options: ['Tooth / gum', 'Jaw', 'Face', 'Ear', 'Other'] } }) },
  smoke_inhalation: { first: ['burn_enclosed', 'burn_inhalation', 'burn_co_symptoms', 'resp_sputum', 'resp_dyspnoea_grade'] },
  frostbite: {
    tailor: t({
      aggravating: { options: ['Cold', 'Movement', 'Pressure / touch', 'Dressing changes', 'None', 'Other'] },
      relieving: { options: ['Rewarming in warm water', 'Analgesics', 'Dressing', 'Elevation', 'Nothing relieves it', 'None', 'Other'] },
    }),
  },
  gynaecomastia: {
    tailor: t({
      timing: { hide: true },
      precipitant: { options: ['None identified', 'Puberty', 'Medication', 'Anabolic steroids / supplements', 'Herbal / traditional medicine', 'Alcohol / cannabis', 'Unknown', 'Other'] },
      aggravating: { options: ['Pressure / touch', 'Tight clothing', 'Exercise', 'None', 'Other'] },
      relieving: { options: ['Analgesics', 'Nothing relieves it', 'None', 'Other'] },
      concerns: { options: ['Appearance', 'Fear of cancer', 'Pain relief', 'Teasing / self-confidence', 'Cost of treatment', 'Other', 'Not discussed'] },
    }),
  },
  hyperhidrosis: { tailor: t({ aggravating: { options: ['Heat / sweating', 'Stress', 'Exercise', 'Spicy food', 'None', 'Other'] }, relieving: { options: ['Antiperspirant', 'Cool environment', 'Nothing relieves it', 'None', 'Other'] } }) },
  electrical_burn: { first: ['burn_electrical', 'burn_mechanism', 'burn_time', 'burn_loc'] },
  chemical_burn: { first: ['burn_mechanism', 'burn_chemical_agent', 'burn_time', 'burn_first_aid'] },
  child_burn: { first: ['burn_nai_concern', 'burn_child_illness', 'burn_mechanism', 'burn_time'] },
  // Abdominal pain: pain out of proportion to the signs is asked in the surgical module.
  abdominal_pain: { tailor: t({ pain_out_of_proportion: { hide: true } }) },
  // Wound complaints whose wound is post-operative.
  wound_dehiscence: { tailor: t({ wound_start: { options: ['After surgery (wound breakdown)', 'Unknown', 'Other'] } }) },
};

// ── Resolution ─────────────────────────────────────────────────────────────

export interface ResolvedProfile { keys: string[]; tailor: Record<string, QuestionTailor>; first: string[] }

/** Merge two layers of tailoring for one question: later wins; added and removed options accumulate unless the later layer replaces the list. */
export function mergeTailor(a: QuestionTailor | undefined, b: QuestionTailor): QuestionTailor {
  if (!a) return { ...b };
  const out: QuestionTailor = { ...a, ...b };
  if (b.options) { out.addOptions = b.addOptions; out.removeOptions = b.removeOptions; }
  else {
    out.addOptions = [...(a.addOptions ?? []), ...(b.addOptions ?? [])];
    out.removeOptions = [...(a.removeOptions ?? []), ...(b.removeOptions ?? [])];
  }
  out.redFlags = [...new Set([...(a.redFlags ?? []), ...(b.redFlags ?? [])])];
  for (const k of ['addOptions', 'removeOptions', 'redFlags'] as const) if (!out[k]?.length) delete out[k];
  return out;
}

/** The profile keys of a complaint, in layer order (ALL first). */
export function profileKeysFor(complaint: Pick<Complaint, 'id' | 'system'> | undefined): string[] {
  if (!complaint) return ['all'];
  return ['all', ...(COMPLAINT_PROFILE_KEYS[complaint.id] ?? SYSTEM_PROFILE_KEYS[complaint.system] ?? [])];
}

const cache = new Map<string, ResolvedProfile>();
/** The merged tailoring of a complaint (cached). */
export function profileFor(complaint: Pick<Complaint, 'id' | 'system'> | undefined): ResolvedProfile {
  const key = complaint ? `${complaint.id}|${complaint.system}` : '';
  const hit = cache.get(key);
  if (hit) return hit;
  const keys = profileKeysFor(complaint);
  const layers = [...keys.map(k => PROFILES[k]).filter(Boolean), ...(complaint && COMPLAINT_TAILOR[complaint.id] ? [COMPLAINT_TAILOR[complaint.id]] : [])];
  const tailor: Record<string, QuestionTailor> = {};
  const first: string[] = [];
  for (const layer of layers) {
    for (const [id, tl] of Object.entries(layer.tailor ?? {})) tailor[id] = mergeTailor(tailor[id], tl);
    // A later layer's order goes ahead of an earlier one's.
    if (layer.first?.length) { const rest = first.filter(id => !layer.first!.includes(id)); first.length = 0; first.push(...layer.first, ...rest); }
  }
  const resolved = { keys, tailor, first: [...new Set(first)] };
  cache.set(key, resolved);
  return resolved;
}
