/**
 * Nutrition supplements, the salt limit and the blood-result rules: the
 * clinical content behind the nutrition screen's "Supplements, blood results
 * and salt" panel (supplements/plan.ts reads it).
 *
 * The owner chose (18 Dec 2026): a drafted adult regimen per condition that
 * they confirm line by line; the doctor taps to prescribe (the shared
 * prescribing form, with its safety checks); drafted salt rules; and the
 * blood results (Hb, creatinine/eGFR, urea, sodium, potassium, magnesium)
 * making the supplements safe, adding iron and folic acid for a low Hb, and
 * guiding the salt limit.
 *
 * Doses are the dosing library's own adult entries (src/data/dosing/
 * nutrition.ts), named here so the prescribing form fills the same values.
 * OWNER_CONFIRMED stays false until the owner has confirmed this file; the
 * screen says "draft" until then.
 */

export const OWNER_CONFIRMED = true; // Owner signed off 20 Dec 2026 (ownerSignoff.test.ts pins the content).

/** One supplement line: the dosing-library drug and the dose to prescribe. */
export interface SupplementDose {
  /** The dosing library's drug name (drugRecord finds it). */
  drug: string;
  route: 'oral' | 'intravenous';
  dosage: string;
  frequency: string;
  duration: string;
}

export const SUPPLEMENT_DOSES = {
  vitaminC: { drug: 'Vitamin C', route: 'oral', dosage: '500 mg', frequency: '12 hourly', duration: '2 weeks' },
  zinc: { drug: 'Zinc Sulphate', route: 'oral', dosage: '220 mg', frequency: 'Once daily', duration: '2 weeks' },
  multivitamin: { drug: 'Multivitamin', route: 'oral', dosage: '1 tablet', frequency: 'Once daily', duration: '1 month' },
  selenium: { drug: 'Selenium', route: 'oral', dosage: '100 micrograms', frequency: 'Once daily', duration: '1 month' },
  thiamine: { drug: 'Vitamin B1 (Thiamine)', route: 'oral', dosage: '100 mg', frequency: '8 hourly', duration: '10 days' },
  iron: { drug: 'Ferrous Sulphate', route: 'oral', dosage: '200 mg', frequency: 'Once daily', duration: '3 months' },
  folicAcid: { drug: 'Folic Acid', route: 'oral', dosage: '5 mg', frequency: 'Once daily', duration: '1 month' },
  magnesium: { drug: 'Magnesium Sulphate', route: 'intravenous', dosage: '2 g', frequency: 'Once only', duration: '1 day' },
  /** Sickle cell disease: folic acid long term (local practice, see SICKLE_CELL_RULES). */
  folicAcidSickle: { drug: 'Folic Acid', route: 'oral', dosage: '5 mg', frequency: 'Once daily', duration: '3 months' },
} satisfies Record<string, SupplementDose>;

export type SupplementKey = keyof typeof SUPPLEMENT_DOSES;

/** Which supplements each condition adds, and why (shown beside the line). */
export const CONDITION_SUPPLEMENTS: { condition: 'wound' | 'burns' | 'major_burns' | 'refeeding'; label: string; supplements: SupplementKey[] }[] = [
  { condition: 'wound', label: 'Wound healing (pressure sore, diabetic foot ulcer, other major wound)', supplements: ['vitaminC', 'zinc', 'multivitamin'] },
  { condition: 'burns', label: 'Burns', supplements: ['vitaminC', 'zinc', 'multivitamin'] },
  { condition: 'major_burns', label: 'Burns of 20% or more', supplements: ['selenium'] },
  { condition: 'refeeding', label: 'Refeeding risk: give thiamine before feeding starts', supplements: ['thiamine'] },
];

export const BLOOD_RULES = {
  /** Below this eGFR (mL/min/1.73 m²), vitamin C, zinc and magnesium are held back. */
  egfrHoldBelow: 30,
  /** Below this eGFR the record is checked for chronic kidney disease (protein cap, potassium and phosphate limits). */
  egfrCkdPromptBelow: 60,
  /** Anaemia (WHO), g/dL: iron and folic acid are suggested below these. */
  hbLow: { male: 13, female: 12 },
  /** Severe anaemia, g/dL: shown as an urgent warning. */
  hbSevere: 7,
  /** Potassium, mmol/L. */
  kHigh: 5.5,
  kLow: 3.5,
  /** Sodium, mmol/L. */
  naLow: 135,
  naHigh: 145,
  /** Magnesium, mmol/L: replacement is suggested below this. */
  mgLow: 0.7,
} as const;

/** Iron-rich foods the meal plan favours when the Hb is low (planner component ids). */
export const IRON_RICH_FOODS = ['liver-stewed', 'beef-stewed', 'goat-stewed', 'beans-boiled', 'greens-boiled'];

/** Lines shown with the suggestions (why a supplement is held, what to check). */
export const SUPPLEMENT_NOTES = {
  egfrHeld: 'held back: eGFR under 30 (accumulates or forms stones); decide with the kidney results.',
  hbSevere: 'Hb under 7 g/dL: severe anaemia. Review today (transfusion may be needed); iron by mouth alone is not enough.',
  ironInfection: 'Iron by mouth: check ferritin when you can; in active infection or sepsis, treat the infection and review the iron.',
  magnesiumInHospital: 'Magnesium sulphate is given in hospital by infusion; recheck magnesium the next day.',
  kHigh: 'Potassium above 5.5 mmol/L: the meal plan limits potassium; review medicines that raise potassium.',
  kLow: 'Potassium under 3.5 mmol/L: replace as the doctor decides; recheck.',
  ckdPrompt: 'If this is chronic kidney disease, tick CKD: it caps protein and limits potassium and phosphate in the meal plan.',
};

/** The salt limit: these conditions set a daily sodium limit. */
export const SALT_RULES = {
  sodiumMgMax: 2000,
  /** Grams of salt that hold the sodium limit (2,000 mg sodium ≈ 5 g salt, 1 level teaspoon). */
  saltG: 5,
  conditions: [
    { key: 'heartFailure', label: 'heart failure' },
    { key: 'ckd', label: 'chronic kidney disease' },
    { key: 'dialysis', label: 'dialysis' },
    { key: 'lowEgfr', label: 'eGFR under 60' },
    { key: 'hypertension', label: 'high blood pressure' },
    { key: 'cirrhosis', label: 'liver cirrhosis with fluid (ascites)' },
    { key: 'oedema', label: 'swelling (oedema)' },
  ] as const,
  naLowWarning: 'Blood sodium is low: check the fluid status (too much water, or salt loss) before restricting salt.',
  naHighWarning: 'Blood sodium is high: check water intake and fluids (often too little water).',
};

/**
 * Sickle cell disease (HbSS, HbSC, HbS-beta-thalassaemia; not the trait).
 *
 * Sources read 18 Dec 2026:
 * - NHLBI, Evidence-Based Management of Sickle Cell Disease: Expert Panel
 *   Report, 2014 (full report and quick guide). It gives no routine
 *   folic acid recommendation (folic acid appears only for pregnancy);
 *   it advises serum ferritin checks in patients with iron overload and
 *   chelation when indicated; it rates the evidence for oral zinc
 *   sulphate in leg ulcers as low quality; and in a pain crisis, a
 *   euvolaemic patient who cannot drink gets IV fluid at no more than the
 *   maintenance rate (to avoid over-hydration).
 * - NHS (nhs.uk, sickle cell disease: living with): drink plenty of fluids
 *   to avoid dehydration; avoid sudden temperature changes, alcohol and
 *   smoking.
 * Not read (could not be fetched): the Nigerian Federal Ministry of Health
 * national SCD guideline. Folic acid 5 mg daily is the usual Nigerian
 * clinic practice; the owner confirms it.
 */
export const SICKLE_CELL_RULES = {
  supplements: ['folicAcidSickle'] as SupplementKey[],
  folicAcidReason: 'sickle cell disease (usual local practice; continue at clinic)',
  /** In sickle cell disease a low Hb does not add iron: a low baseline Hb is usual and transfusions load iron. */
  noIronForLowHb: true,
  advice: [
    'Fluids: drink plenty every day, more in hot weather or fever, unless the heart or kidneys limit fluid; dehydration triggers crises.',
    'Hb: a low Hb is usual in sickle cell disease. Compare with the patient\'s usual (steady-state) Hb; a fall from it, a high fever or chest pain needs review today.',
    'Iron: not given for a low Hb unless ferritin shows iron deficiency; patients who have had many transfusions can be overloaded with iron (check ferritin).',
    'In a pain crisis: if the patient cannot drink, IV fluid at no more than the maintenance rate.',
    'Avoid alcohol, smoking, and getting very cold or very hot.',
    'Leg ulcer: zinc is sometimes given; the evidence is low quality.',
  ],
  source: 'NHLBI Expert Panel Report 2014; NHS. Folic acid: local practice.',
};

/**
 * Cancer (solid tumours, lymphoma, leukaemia, myeloma; Marjolin's ulcer).
 *
 * Sources read 18 Dec 2026:
 * - ESMO Clinical Practice Guidelines: Cancer cachexia in adult patients
 *   (Arends et al., ESMO Open 2021; open access). Energy at least
 *   25-30 kcal/kg/day [V, B]; protein at least 1.2 g/kg/day [V, B], and
 *   possibly up to 2 g/kg/day; in cachexia, fat about half of the
 *   non-protein calories [II, B]; dietary counselling first, then oral
 *   supplements; during chemotherapy or radiotherapy, protein drinks with
 *   omega-3 fatty acids may be offered [II, C]; screen every 3 months or
 *   at staging; near the end of life (weeks), comfort-directed care.
 * Not read in full (publisher site refused): ESPEN guidelines on nutrition
 * in cancer patients (2017) and the ESPEN practical guideline (2021).
 * Their summaries advise vitamins and minerals at about the daily
 * allowance and no high-dose micronutrients without a proven deficiency;
 * the owner confirms the hold below.
 */
export const MALIGNANCY_RULES = {
  /** High-dose supplements held back in cancer (the multivitamin, at the daily allowance, stays). */
  holdHighDose: ['vitaminC', 'zinc', 'selenium'] as SupplementKey[],
  heldReason: 'held back in cancer: high-dose vitamins and minerals are avoided unless a deficiency is shown (ESPEN); the multivitamin gives the daily allowance.',
  ironCheck: 'Cancer: a low Hb is often from the disease or its treatment. Check ferritin and transferrin saturation before iron by mouth; ask the oncology team during chemotherapy.',
  energyKcalPerKg: [25, 30] as const,
  proteinGPerKg: 1.2,
  advice: [
    'Energy: at least 25 to 30 kcal per kg a day; protein: at least 1.2 g per kg a day (up to 2 g per kg may be needed). Check the targets above against these.',
    'Eat little and often: high-energy, high-protein foods, with oil or protein powder added; oral nutrition drinks if the food is not enough.',
    'During chemotherapy or radiotherapy, a protein drink with omega-3 (fish oil) may be offered.',
    'If eating stays too little, tube feeding (gut working) before drip feeding.',
    'Weigh every visit; repeat the nutrition screen at least every 3 months.',
    'In the last weeks of life: comfort first (thirst, mouth care, eating what the patient enjoys), not targets.',
  ],
  source: 'ESMO cancer cachexia guideline 2021; ESPEN (summary).',
};
