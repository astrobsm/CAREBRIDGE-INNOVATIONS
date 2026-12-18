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

export const OWNER_CONFIRMED = false;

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
