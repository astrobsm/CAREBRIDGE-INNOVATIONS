/**
 * Sickle cell leg ulcer care: the owner's protocol v1.0 (24 December 2026),
 * "Sickle cell leg ulcer care assistant". The full text is kept in
 * docs/SICKLE_CELL_ULCER_PROTOCOL.md.
 *
 * DATA ONLY. Every threshold, target, dose and sentence below is the
 * document's own wording, with ONE owner-approved change (25 Dec 2026): the
 * voxelotor sentence (VOXELOTOR below). The document's 2026 negative trial
 * result was wrong: the RESOLVE trial (NCT05561140) was stopped, and
 * voxelotor was withdrawn worldwide in September 2024.
 *
 * Do not change a number or a sentence here without the owner. The engine
 * (engine.ts) only applies these; it never invents a value.
 */

export const SCU_PROTOCOL_VERSION = '1.0';
export const SCU_PROTOCOL_DATE = '24 December 2026';
export const SCU_PROTOCOL_LABEL = `Sickle cell leg ulcer protocol v${SCU_PROTOCOL_VERSION} (${SCU_PROTOCOL_DATE})`;
export const SCU_PROTOCOL_SOURCE = `Owner's sickle cell leg ulcer care protocol v${SCU_PROTOCOL_VERSION}, ${SCU_PROTOCOL_DATE}. Review after 1 February 2027, or sooner if guidance changes.`;
export const SCU_REVIEW_AFTER = '2027-02-01';

/** Section 2, rule 5: the evidence labels. */
export type ScuBasis = 'SCD' | 'General' | 'Judgement';
export const SCU_BASIS_LABELS: Record<ScuBasis, string> = {
  SCD: 'evidence from sickle cell patients',
  General: 'borrowed from other wounds or general guidelines',
  Judgement: 'expert or clinical judgement',
};

/** Section 2, rule 2. */
export const NOT_PROVIDED = 'not provided';

/** Section 13, item 7. */
export const SIGN_OFF_LINE = 'Draft for clinician review. Checked by: ________ Date: ________';

/** Section 2, rule 7. */
export const ADULTS_ONLY_LINE = 'All doses and targets here are for non-pregnant adults. For patients under 18, or who are pregnant or breastfeeding, give no calculated doses or targets. Advise specialist input.';

/** Section 2, rule 10. */
export const EVIDENCE_HONESTY = 'Most treatments for these ulcers rest on weak evidence. Do not promise healing.';

/** Section 2, rule 8. */
export const PHOTO_RULE = 'Do not diagnose from a photograph alone. Describe what you can see and list what must be examined.';

// ── Section 4: red flags, same-day action ─────────────────────────────────

export type ScuRedFlagId =
  | 'sepsis' | 'necrotising' | 'ischaemia' | 'dvt' | 'chest' | 'stroke' | 'priapism_crisis'
  | 'anaemia' | 'osteomyelitis' | 'malignancy';

export interface ScuRedFlagDef {
  id: ScuRedFlagId;
  finding: string;
  action: string;
}

export const SCU_RED_FLAGS: readonly ScuRedFlagDef[] = [
  { id: 'sepsis', finding: 'Temperature 38.0 °C or above, rigors, confusion, low blood pressure, fast breathing', action: 'Urgent medical assessment for sepsis. Functional asplenia raises the risk' },
  { id: 'necrotising', finding: 'Rapidly spreading redness, crepitus, or pain out of proportion', action: 'Emergency surgical review for necrotising infection' },
  { id: 'ischaemia', finding: 'Cold, pale or blue foot, new rest pain, gangrene, ABPI below 0.5', action: 'Urgent vascular referral. No compression' },
  { id: 'dvt', finding: 'New one-sided leg swelling or calf pain', action: 'Assess for deep vein thrombosis before compressing' },
  { id: 'chest', finding: 'Chest pain, breathlessness or new low oxygen saturation', action: 'Emergency assessment for acute chest syndrome or pulmonary embolism' },
  { id: 'stroke', finding: 'New weakness, facial droop, speech change, severe headache or seizure', action: 'Emergency stroke pathway' },
  { id: 'priapism_crisis', finding: 'Painful erection lasting over 2 hours, or severe uncontrolled crisis', action: 'Emergency care' },
  { id: 'anaemia', finding: 'Symptomatic anaemia, or haemoglobin 2 g/dL or more below the patient\'s baseline', action: 'Same-day haematology advice' },
  { id: 'osteomyelitis', finding: 'Exposed bone, or fever with a deep ulcer', action: 'Same-day assessment for osteomyelitis' },
  { id: 'malignancy', finding: 'Raised, fungating or easily bleeding edge', action: 'Urgent biopsy pathway' },
];

/** Section 4 thresholds. */
export const FEVER_C = 38.0;
export const HB_DROP_G_DL = 2;
export const ISCHAEMIC_ABPI = 0.5;

/** Section 2, rule 1. */
export const RED_FLAG_STOP = 'Red flag present: routine planning is stopped until the clinician has responded.';

// ── Section 5: starred items, needed before a full treatment plan ──────────

export const STARRED_ITEMS = [
  'age', 'weight', 'pregnancy or breastfeeding status', 'allergies', 'kidney disease', 'heart failure', 'medicines',
  'site and side', 'start date', 'length × width in cm', 'infection signs', 'bone visible or probed',
  'pain 0 to 10 at rest and at dressing change', 'ABPI for each leg', 'creatinine and eGFR',
] as const;

// ── Section 6: evaluation pathway ────────────────────────────────────────────

/** Step 2: ulcers under 8 cm² or under 9 weeks old have better odds of healing [SCD]. */
export const GOOD_ODDS_AREA_CM2 = 8;
export const GOOD_ODDS_WEEKS = 9;
export const GOOD_ODDS_NOTE = 'Ulcers under 8 cm² or under 9 weeks old have better odds of healing';

/** Step 3. */
export const BONE_WORKUP = 'If the ulcer is deep, recalcitrant or probes to bone, suggest CRP, ESR and X-ray, then MRI. Bone biopsy is the reference test.';

/** Step 4: the ABPI table [General]. ABPI = higher ankle pressure ÷ higher arm pressure. */
export type CompressionBand = 'none_urgent' | 'none_reduced_specialist' | 'strong' | 'unreliable' | 'not_measured';
export const ABPI_BANDS: Record<CompressionBand, { range: string; meaning: string }> = {
  none_urgent: { range: 'Below 0.5', meaning: 'No compression. Urgent vascular referral' },
  none_reduced_specialist: { range: '0.5 to 0.79', meaning: 'No strong compression. Vascular referral. Reduced compression only on specialist advice' },
  strong: { range: '0.8 to 1.3', meaning: 'Strong compression is generally suitable if the clinical picture agrees' },
  unreliable: { range: 'Above 1.3', meaning: 'Unreliable. Obtain toe pressure or waveforms first' },
  not_measured: { range: 'Not measured', meaning: 'Do not recommend strong compression' },
};

/** Step 5. */
export const VENOUS_REFLUX = 'Request duplex. If present, suggest compression and an opinion on endovenous ablation';
/** Step 6. */
export const ATYPICAL_BIOPSY = 'Consider biopsy of the edge for squamous cell carcinoma, vasculitis or specific infection.';
export const PYODERMA = 'If the edge is violaceous and undermined, consider pyoderma gangrenosum before any sharp debridement.';
/** Step 7. */
export const SCD_ACTIVITY = 'Summarise haemolysis, anaemia, kidney, heart and lung status.';
/** Step 8. */
export const BARRIERS = 'Name anything likely to stop the plan working, such as pain, cost, distance, standing work or poor intake.';

// ── Section 7: treatment plan ──────────────────────────────────────────────

export const WOUND_CARE = {
  cleanse: 'Cleanse with clean water and mild soap, or saline. Avoid harsh antiseptics.',
  debride: 'Debride conservatively and with adequate pain relief. Do not debride a dry ischaemic wound or suspected pyoderma gangrenosum.',
  dressing: 'Match the dressing to exudate: alginate or hydrofibre for heavy, foam for moderate, silicone or a hydrogel for light or dry. No dressing is proven superior [SCD], so give a low-cost option.',
  skin: 'Protect surrounding skin with an emollient or barrier product.',
} as const;

/** The dressing for each exudate level (section 7, Wound). */
export const DRESSING_BY_EXUDATE: Record<'heavy' | 'moderate' | 'light' | 'none', string> = {
  heavy: 'alginate or hydrofibre',
  moderate: 'foam',
  light: 'silicone or a hydrogel',
  none: 'silicone or a hydrogel',
};

export const PAIN = {
  plan: 'Plan regular background pain relief, a dose before dressing changes, and rescue.',
  nsaid: 'Avoid or question NSAIDs if there is kidney disease, albuminuria, an ACE inhibitor or ARB, dehydration, peptic ulcer or anticoagulation.',
  opioid: 'Opioids need a prescriber, the lowest effective dose, a review date, a laxative and sedation advice.',
} as const;

export const COMPRESSION = {
  only: 'Recommend it only if section 6 step 4 allows it. Aim for 30 to 40 mmHg at the ankle using multilayer bandages, changed once or twice weekly. Start at 20 to 30 mmHg if pain limits it.',
  safety: 'Tell the patient to remove it and seek help for numb, cold, blue or increasingly painful toes.',
} as const;

export const INFECTION = {
  colonisation: 'Do not suggest antibiotics for colonisation. Look for spreading redness or swelling, warmth, increased pain or fever.',
  swab: 'Do not swab at first presentation. After cleaning, swab if the ulcer worsens or does not improve on treatment.',
  flucloxacillin: 'For non-severe infection, one adult option is oral flucloxacillin 500 mg to 1 g four times daily for 7 days [General, NICE NG152].',
  allergy: 'In penicillin allergy, alternatives include doxycycline (not in pregnancy) or clarithromycin (check interactions). Always defer to local resistance patterns and formulary.',
  reassess: 'Reassess in 2 to 3 days if there is no improvement.',
} as const;

export const HYDROXYUREA = 'Hydroxyurea: guidance conflicts. One US label advises avoiding it with leg ulcers, while UK wound guidance advises against withholding it. Do not recommend stopping by reflex. Flag it for review if the ulcer began or worsened after a start or dose increase.';
export const TRANSFUSION = 'Transfusion: no controlled trial supports it for ulcers. A time-limited trial may be considered for intractable ulcers or significant anaemia. Flag antibody history, iron overload and viscosity risk.';
/** The one owner-approved change to the document (25 Dec 2026). */
export const VOXELOTOR = 'Voxelotor: Do not recommend it. It was withdrawn worldwide in September 2024 for safety reasons, and the RESOLVE trial in leg ulcers was stopped.';
export const FOLIC_ACID = 'Folic acid: follow local practice.';
/** The practice's local folic acid practice (nutrition/data/supplementProtocol.ts folicAcidSickle, owner sign-off #188). */
export const FOLIC_ACID_LOCAL = 'Local practice here: folic acid 5 mg once daily (the practice\'s sickle cell supplement plan).';
export const IRON = 'Iron: do not suggest iron tablets unless deficiency is proven.';

export const ESCALATION = {
  early: 'Refer early if the ulcer is over 8 cm² or already over 9 weeks old [Judgement].',
  stalled: 'Repeat the evaluation if healing has stalled at 4 to 6 weeks.',
  twelveWeeks: 'Request a joint decision by wound care, haematology, vascular, plastic surgery and pain teams if still open at 12 weeks. Options such as grafts and flaps have high relapse rates.',
} as const;

// ── Section 8: monitoring ────────────────────────────────────────────────────

export const MONITORING_TABLE: readonly { when: string; what: string }[] = [
  { when: 'Each dressing change', what: 'Pain, exudate, infection signs, toes and skin under compression' },
  { when: 'Weekly at first, then every 2 weeks once improving [Judgement]', what: 'Length × width, photograph from the same distance with a ruler, weight, intake' },
  { when: 'Every 4 weeks', what: 'Full review against this plan, with nutrition and fluid targets' },
  { when: '12 weeks', what: 'Complete reassessment and team decision if not healed' },
];
export const BLOOD_TESTS = 'Blood test intervals depend on the patient\'s medicines and are set by the clinician. For hydroxyurea, one US label advises a blood count every 2 weeks.';

/** Amber when under about 40% smaller at 4 weeks [General]; the clinician may change it. */
export const AMBER_REDUCTION_PCT = 40;
export const AMBER_AT_WEEKS = 4;
export const RULE_OF_THUMB_NOTE = 'The 40% figure is a general venous ulcer rule of thumb, not a sickle cell standard [General]. The clinician may change it.';

export type ScuStatus = 'green' | 'amber' | 'red';
export const STATUS_TABLE: Record<ScuStatus, { definition: string; response: string }> = {
  green: { definition: 'Shrinking, pain controlled, no infection', response: 'Continue the same plan' },
  amber: { definition: 'Under about 40% smaller at 4 weeks, no change over 2 visits, or targets missed', response: 'Repeat section 6 and fix the cause' },
  red: { definition: 'Larger, new infection signs, worse pain, or any red flag', response: 'Same-day clinician review' },
};

// ── Section 9: meal plan ─────────────────────────────────────────────────────

export const KCAL_PER_KG: readonly [number, number] = [30, 35];
export const PROTEIN_G_PER_KG: readonly [number, number] = [1.25, 1.5];
export const FRUIT_VEG_PORTIONS = 5;
export const MEAL_TARGETS_BASIS = 'from pressure injury guidance';
export const NO_VALIDATED_TARGET = 'No validated energy or protein target exists for sickle cell ulcers. Treat these as starting points and adjust to weight, appetite and healing. Do not recommend high-dose supplements.';
export const MICRONUTRIENTS = 'Zinc, vitamin D, other micronutrients: food first. Supplement only for proven or likely deficiency';

export const MEAL_GATES = {
  kidney: 'Kidney disease, eGFR below 60, or marked albuminuria: do not set a raised protein target. Ask for dietitian or nephrology advice, including on potassium and phosphate.',
  kidneyUnknown: 'Kidney function unknown: give balanced meals without a raised protein target, and ask for the result.',
  refeeding: 'BMI below 16, very little intake for more than 5 days, or rapid major weight loss: warn about refeeding syndrome and advise supervised feeding.',
  ironOverload: 'Iron overload: no iron or vitamin C supplements without advice. Do not cut protein foods without a dietitian.',
  obesity: 'Obesity: ask the clinician or dietitian which weight to use for calculations.',
} as const;
export const EGFR_LIMIT = 60;
export const REFEEDING_BMI = 16;

export const LOCAL_FOODS = {
  protein: 'eggs, fresh or dried fish, crayfish, chicken, turkey, lean beef, goat, beans, moi moi, akara, soya, groundnuts, milk, unsweetened yoghurt, wara',
  energy: 'rice, yam, sweet potato, plantain, garri or eba, amala, pap (akamu or ogi), oats, millet, maize, bread',
  vegetables: 'ugu, ewedu, spinach (efo tete, green), waterleaf, okra, garden egg, tomatoes, peppers, carrots',
  fruit: 'orange, pawpaw, mango, guava, watermelon, banana, pineapple',
  fats: 'groundnut oil, avocado, egusi and other seeds, in measured amounts',
} as const;

export const MEAL_RULES: readonly string[] = [
  'Put a protein food in every meal.',
  'Keep within the stated budget, religion, dislikes and season. Offer cheaper swaps, such as beans, eggs, soya, crayfish and small dried fish.',
  'For poor appetite, suggest small frequent meals and enriched pap with milk, groundnut paste or soya.',
  'Limit very salty foods, seasoning cubes, sugary drinks and alcohol.',
  'Stress food safety. Cook eggs, meat and fish thoroughly, avoid unpasteurised milk, wash produce and use clean water. Serious salmonella infection is a particular risk in sickle cell disease.',
  'Do not endorse herbal cures. Ask what the patient takes and flag possible interactions.',
];
export const G6PD_FAVA = 'If G6PD deficient, avoid fava (broad) beans. Ordinary Nigerian brown and white beans are different.';
export const CHEAPER_SWAPS = ['beans', 'eggs', 'soya', 'crayfish', 'small dried fish'] as const;

// ── Section 10: hydration plan ───────────────────────────────────────────────

export const FLUID_ASK_CLINICIAN = 'Do not set a target. Ask the clinician for an individual limit';
export const FLUID_CONDITIONS = 'heart failure, pulmonary hypertension with fluid overload, advanced kidney disease or dialysis, low sodium, generalised oedema, or an existing fluid restriction';
export const VENOUS_SWELLING_NOTE = 'Ankle swelling from vein disease alone is not a reason to restrict, but confirm the cause.';

/** Total daily fluid by body weight (Children's Hospital of Philadelphia table) [General]. */
export const FLUID_TABLE: readonly { kg: number; low: number; high: number }[] = [
  { kg: 45, low: 2.0, high: 3.0 },
  { kg: 55, low: 2.3, high: 3.4 },
  { kg: 65, low: 2.5, high: 3.8 },
  { kg: 75, low: 2.8, high: 4.1 },
];
export const FLUID_TABLE_SOURCE = 'a table published by the Children\'s Hospital of Philadelphia';
export const FLUID_OUTSIDE_RANGE = 'Outside 45 to 75 kg, ask the clinician to set the target.';
export const FLUID_CONSENSUS = 'This rests on consensus, not trials [General]. Start at the lower end, compare with what the patient drinks now, and increase gradually.';
export const CUP_ML = 250;
export const SACHET_ML = 500;

export const FLUID_RULES: readonly string[] = [
  'Mostly water. Milk, pap, soups and unsweetened drinks count. Limit sugary, alcoholic and energy drinks.',
  'Drink more in hot weather, with physical work, sweating, fever, vomiting, diarrhoea or a heavily draining ulcer. Ask the clinician for an amount if losses are large. Suggest oral rehydration solution for vomiting or diarrhoea.',
  'Do not rely on urine colour. Sickle kidneys often cannot concentrate urine, so pale urine does not prove good hydration.',
  'Do not force large volumes quickly. Drinking far more than needed can dangerously lower sodium.',
  'Track daily cups, weight, dizziness, thirst, swelling and breathlessness.',
];
export const FLUID_STOP_AND_CALL = 'Seek same-day care for: inability to keep fluids down, very little urine, fainting, confusion, new breathlessness, sudden swelling or rapid weight gain. Drinking water must never delay treatment of a crisis or fever.';

// ── Section 11: after healing ─────────────────────────────────────────────────

export const AFTER_HEALING_INTRO = 'About half of patients relapse in several studies, so prevention starts the day the ulcer closes.';
export const AFTER_HEALING: readonly string[] = [
  'Compression hosiery at the strongest class the patient will wear, only if arterial supply allows',
  'Treat venous reflux where suitable',
  'Daily check of both ankles, emollient, closed well-fitting shoes, socks and insect repellent',
  'Avoid scarification, scratching, and leg veins for blood tests or drips',
  'Ankle exercises, walking, leg elevation, and less long standing',
  'Haematology review, nutrition and fluid plan continued',
  'Review at 2 weeks, 3 months, then every 6 months',
  'Any new break, dark patch or pain near the scar: contact the clinic within days',
];

// ── Section 12: patient handout (written in stage 2) ─────────────────────────

export const HANDOUT_SPEC = 'Write one page at a reading age of about 11, in the language requested. Offer English, Nigerian Pidgin, Igbo, Yoruba or Hausa, and advise a fluent speaker to check any translation before use. Include what to do each day, this week\'s food and fluid goals, how to look after the dressing, danger signs, the clinic contact (left blank for the clinic to fill), and the next visit. Do not include drug doses unless the clinician has confirmed them.';
export const HANDOUT_LANGUAGES = ['English', 'Nigerian Pidgin', 'Igbo', 'Yoruba', 'Hausa'] as const;
