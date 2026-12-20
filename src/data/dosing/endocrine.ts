/**
 * Endocrine medicines (categories: antidiabetics; antiinflammatories =
 * systemic corticosteroids and colchicine; dexamethasone also antiemetics;
 * hydrocortisone also others; thyroid, gout, bone and hormonal medicines in
 * others).
 *
 * Sources: BNF 89–90 (Endocrine system; Musculoskeletal: gout), BNFc 2025–26
 * (prednisolone, dexamethasone, hydrocortisone, metformin, carbimazole),
 * WHO Model List 2023 (sections 18 and 3), Nigeria Standard Treatment
 * Guidelines (diabetes mellitus; thyroid disease; gout), Nigeria Essential
 * Medicines List 2020, Joint British Diabetes Societies inpatient guidance.
 */
import type { DrugRecord } from './types';

const INSULIN_INSTRUCTIONS = 'Inject under the skin of the tummy or thigh, changing the spot each time. Know the signs of a low sugar (sweating, shaking, confusion) and treat with sugar or a sweet drink, then a meal. Never skip meals after an injection. Keep unopened insulin in a fridge (or a cool clay pot), never frozen; the pen in use keeps at room temperature for 4 weeks.';
const INSULIN_RENAL = 'Needs often fall as eGFR falls: check sugars closely and reduce the dose.';
const SU_INSTRUCTIONS = 'Take with breakfast (or the first main meal). Can cause a low sugar: never skip meals; carry sugar or sweets. Know the signs (sweating, shaking, confusion).';
const SU_ELDERLY = 'Higher risk of low sugars: prefer gliclazide and start low.';
const STEROID_INSTRUCTIONS = 'Take in the morning with or after breakfast. Do not stop suddenly after more than 3 weeks (or after high doses): the dose is tapered. Can raise blood sugar and blood pressure, upset the stomach and affect mood and sleep. Carry a steroid card on long courses; tell any doctor treating you.';
/** One peri-operative rule for every SGLT2 inhibitor (decided 7 Dec 2026, after the US FDA labels; more cautious than CPOC). */
const SGLT2_SURGERY = 'Stop at least 3 days before surgery (ertugliflozin 4 days); restart only when eating and drinking normally and well hydrated. If unwell, check ketones: ketoacidosis can occur with normal sugars.';
const SGLT2_SURGERY_NOTE = 'Peri-operative: stop at least 3 days before surgery (US FDA labels; ertugliflozin 4 days). The UK CPOC guideline\'s shorter rule (omit the day before and the day of surgery) is an alternative.';
const DIABETES_SICK_DAY = 'If you are vomiting, have diarrhoea or cannot eat and drink, stop it until you are eating and drinking again (sick-day rule) and get advice.';

export const ENDOCRINE_DRUGS: DrugRecord[] = [
  // ── Oral antidiabetics ───────────────────────────────────────────────────
  {
    name: 'Metformin', genericName: 'Metformin Hydrochloride', categories: ['antidiabetics'],
    aliases: ['Glucophage', 'Metformin XR', 'Metformin MR'],
    instructions: 'Take with or just after meals to reduce stomach upset; start low and increase. ' + DIABETES_SICK_DAY + ' Stop on the day of surgery or of an X-ray dye injection until kidneys are checked.',
    renal: 'eGFR 30–45: max 1 g a day, do not start new; stop if under 30.', elderly: 'Check kidney function first.', hepatic: 'Avoid in liver failure or heavy alcohol use (lactic acidosis).',
    routes: [{
      route: 'oral', options: ['500 mg', '850 mg', '1 g', '500 mg MR', '750 mg MR'], frequencies: ['12 hourly', '8 hourly', 'Once daily'],
      adult: { dose: '500 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '3 g', note: 'Start 500 mg with breakfast for a week, then increase weekly; usual 1 g 12 hourly. Modified-release once daily with the evening meal, max 2 g.' },
      child: { bands: [{ minMonths: 120, maxMonths: 192, dose: '500 mg' }], frequency: 'Once daily', duration: 'Ongoing', minAgeMonths: 120, avoidReason: 'Type 2 diabetes in children 10 years and over only (specialist).', note: 'Increase weekly to max 2 g a day in 2–3 doses.' },
    }],
  },
  {
    name: 'Glibenclamide', genericName: 'Glibenclamide', categories: ['antidiabetics'],
    aliases: ['Daonil', 'Glyburide'],
    instructions: SU_INSTRUCTIONS, renal: 'Avoid if eGFR is under 60 (long-lasting low sugars): use gliclazide.', elderly: 'Avoid (prolonged low sugars): use gliclazide.', hepatic: 'Avoid in severe liver disease.',
    routes: [{ route: 'oral', options: ['2.5 mg', '5 mg'], frequencies: ['In the morning', '12 hourly'], adult: { dose: '5 mg', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '15 mg' } }],
  },
  {
    name: 'Gliclazide', genericName: 'Gliclazide', categories: ['antidiabetics'],
    aliases: ['Diamicron', 'Diamicron MR', 'Gliclazide MR'],
    instructions: SU_INSTRUCTIONS + ' Swallow modified-release tablets whole.', renal: 'Use with care if eGFR is under 30; start low.', elderly: SU_ELDERLY, hepatic: 'Avoid in severe liver disease.',
    routes: [{ route: 'oral', options: ['40 mg', '80 mg', '30 mg MR', '60 mg MR'], frequencies: ['In the morning', '12 hourly'], adult: { dose: '80 mg', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '320 mg', note: 'Standard tablets 40–80 mg, up to 160 mg 12 hourly. Modified-release 30 mg with breakfast, max 120 mg.' } }],
  },
  {
    name: 'Glimepiride', genericName: 'Glimepiride', categories: ['antidiabetics'],
    aliases: ['Amaryl'],
    instructions: SU_INSTRUCTIONS, renal: 'Avoid if eGFR is under 30.', elderly: SU_ELDERLY, hepatic: 'Avoid in severe liver disease.',
    // Owner confirmed 21 Dec 2026: BNF max 4 mg (exceptionally 6 mg); the old catalogue said 8 mg (US labelling). 6 mg used.
    routes: [{ route: 'oral', options: ['1 mg', '2 mg', '3 mg', '4 mg'], adult: { dose: '1 mg', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '6 mg' } }],
  },
  {
    name: 'Glipizide', genericName: 'Glipizide', categories: ['antidiabetics'],
    aliases: ['Minidiab'],
    instructions: 'Take 15–30 minutes before breakfast. ' + SU_INSTRUCTIONS, renal: 'Avoid if eGFR is under 30.', elderly: SU_ELDERLY,
    routes: [{ route: 'oral', options: ['2.5 mg', '5 mg'], frequencies: ['In the morning', '12 hourly'], adult: { dose: '5 mg', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '20 mg', note: 'Doses over 15 mg split into two.' } }],
  },
  {
    name: 'Metformin-Glibenclamide', genericName: 'Metformin/Glibenclamide', categories: ['antidiabetics'],
    aliases: ['Glucovance', 'Metformin/Glibenclamide'],
    instructions: SU_INSTRUCTIONS + ' ' + DIABETES_SICK_DAY,
    renal: 'Avoid if eGFR is under 60 (glibenclamide).', elderly: 'Avoid: use separate tablets with gliclazide.',
    routes: [{ route: 'oral', options: ['500/2.5 mg', '500/5 mg'], frequencies: ['12 hourly', 'Once daily'], adult: { dose: '500/5 mg', frequency: '12 hourly', duration: 'Ongoing', note: 'Max 2 g metformin / 20 mg glibenclamide a day.' } }],
  },
  {
    name: 'Pioglitazone', genericName: 'Pioglitazone', categories: ['antidiabetics'],
    aliases: ['Actos'],
    instructions: 'Take once a day with or without food. Report ankle swelling, breathlessness or weight gain (fluid), and blood in the urine. Not if you have heart failure.',
    hepatic: 'Avoid in liver disease; check liver tests.', elderly: 'Watch for fluid retention and fractures.',
    routes: [{ route: 'oral', options: ['15 mg', '30 mg', '45 mg'], adult: { dose: '15 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '45 mg' } }],
  },
  {
    name: 'Sitagliptin', genericName: 'Sitagliptin', categories: ['antidiabetics'],
    aliases: ['Januvia'],
    instructions: 'Take once a day with or without food. Stop and get help for severe, lasting stomach pain (pancreatitis).',
    renal: 'eGFR 30–45: 50 mg once daily; under 30: 25 mg once daily.',
    routes: [{ route: 'oral', options: ['25 mg', '50 mg', '100 mg'], adult: { dose: '100 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '100 mg' } }],
  },
  {
    name: 'Sitagliptin-Metformin', genericName: 'Sitagliptin/Metformin', categories: ['antidiabetics'],
    aliases: ['Janumet', 'Sitagliptin/Metformin'],
    instructions: 'Take with meals. ' + DIABETES_SICK_DAY + ' Stop and get help for severe, lasting stomach pain.',
    renal: 'Avoid if eGFR is under 45 (use the separate tablets).', hepatic: 'Avoid in liver disease.',
    routes: [{ route: 'oral', options: ['50/500 mg', '50/850 mg', '50/1000 mg'], adult: { dose: '50/1000 mg', frequency: '12 hourly', duration: 'Ongoing', note: 'Max 100 mg sitagliptin / 2 g metformin a day.' } }],
  },
  {
    name: 'Vildagliptin', genericName: 'Vildagliptin', categories: ['antidiabetics'],
    aliases: ['Galvus'],
    instructions: 'Take with or without food. Blood tests for the liver before starting and every 3 months in the first year. Report yellow eyes, dark urine or severe stomach pain.',
    renal: 'eGFR under 50: 50 mg once daily.', hepatic: 'Avoid in liver disease.',
    routes: [{ route: 'oral', options: ['50 mg'], frequencies: ['12 hourly', 'Once daily'], adult: { dose: '50 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '100 mg', note: 'With a sulfonylurea: 50 mg once daily in the morning.' } }],
  },
  {
    name: 'Vildagliptin-Metformin', genericName: 'Vildagliptin/Metformin', categories: ['antidiabetics'],
    aliases: ['Galvus Met', 'Vildagliptin/Metformin'],
    instructions: 'Take with meals. ' + DIABETES_SICK_DAY + ' Liver blood tests in the first year.',
    renal: 'Avoid if eGFR is under 45.', hepatic: 'Avoid in liver disease.',
    routes: [{ route: 'oral', options: ['50/500 mg', '50/850 mg', '50/1000 mg'], adult: { dose: '50/1000 mg', frequency: '12 hourly', duration: 'Ongoing', note: 'Max 100 mg vildagliptin a day.' } }],
  },
  {
    name: 'Linagliptin', genericName: 'Linagliptin', categories: ['antidiabetics'],
    aliases: ['Trajenta'],
    instructions: 'Take once a day with or without food. Stop and get help for severe, lasting stomach pain (pancreatitis).',
    routes: [{ route: 'oral', options: ['5 mg'], adult: { dose: '5 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '5 mg', note: 'No dose change for kidney disease.' } }],
  },
  {
    name: 'Empagliflozin', genericName: 'Empagliflozin', categories: ['antidiabetics'],
    aliases: ['Jardiance'],
    instructions: 'Take in the morning with or without food; drink enough water. Keep the genital area clean (thrush is common). ' + DIABETES_SICK_DAY + ' ' + SGLT2_SURGERY,
    renal: 'Diabetes: do not start if eGFR is under 30 (less effect on sugar); heart and kidney benefit continues to eGFR 20.', elderly: 'Watch for dehydration and falls.',
    routes: [{ route: 'oral', options: ['10 mg', '25 mg'], adult: { dose: '10 mg', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '25 mg', note: 'Heart failure / chronic kidney disease: 10 mg once daily. ' + SGLT2_SURGERY_NOTE } }],
  },
  {
    name: 'Dapagliflozin', genericName: 'Dapagliflozin', categories: ['antidiabetics'],
    aliases: ['Forxiga', 'Farxiga'],
    instructions: 'Take in the morning with or without food; drink enough water. Keep the genital area clean (thrush is common). ' + DIABETES_SICK_DAY + ' ' + SGLT2_SURGERY,
    renal: 'Diabetes: do not start if eGFR is under 25 (less effect on sugar); heart and kidney benefit continues.', elderly: 'Watch for dehydration and falls.',
    routes: [{ route: 'oral', options: ['5 mg', '10 mg'], adult: { dose: '10 mg', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '10 mg', note: SGLT2_SURGERY_NOTE } }],
  },
  {
    name: 'Acarbose', genericName: 'Acarbose', categories: ['antidiabetics'],
    aliases: ['Glucobay'],
    instructions: 'Chew with the first mouthful of each main meal, or swallow whole just before it. Wind and bloating are common. If a low sugar happens (with other diabetes medicines), treat with glucose, not table sugar.',
    renal: 'Avoid if eGFR is under 25.', hepatic: 'Avoid in liver disease.',
    routes: [{ route: 'oral', options: ['50 mg', '100 mg'], adult: { dose: '50 mg', frequency: 'Three times daily with meals', duration: 'Ongoing', maxDaily: '600 mg' } }],
  },

  // ── Insulins ─────────────────────────────────────────────────────────────
  {
    name: 'Insulin Regular', genericName: 'Soluble Insulin', categories: ['antidiabetics'],
    aliases: ['Soluble Insulin', 'Actrapid', 'Humulin R', 'Insuman Rapid', 'Neutral Insulin', 'Regular Insulin'],
    instructions: 'Inject 15–30 minutes before meals. ' + INSULIN_INSTRUCTIONS, renal: INSULIN_RENAL, maxDaily: 'Titrate to blood glucose',
    routes: [
      {
        route: 'subcutaneous', options: ['4 units', '6 units', '8 units', '10 units', '12 units', '16 units', '20 units'], frequencies: ['Three times daily before meals', '8 hourly', '12 hourly'],
        adult: { dose: '6 units', frequency: 'Three times daily before meals', duration: 'Ongoing', note: 'Dose by blood glucose; total daily need often 0.5–1 unit/kg, about half as mealtime insulin.' },
      },
      {
        route: 'intravenous', options: ['0.1 units/kg/hour'],
        adult: { dose: '0.1 units/kg/hour (fixed-rate infusion)', frequency: 'Once only', duration: '1 day', note: 'DKA: fixed-rate IV infusion 0.1 units/kg/hour (50 units in 50 mL 0.9% saline). Peri-operative / sick: variable-rate infusion by the local scale. Hourly capillary glucose; potassium in the fluids.' },
        instructions: 'By syringe pump only (50 units in 50 mL sodium chloride 0.9%); hourly glucose; never as an IV bolus outside an emergency protocol.',
      },
    ],
  },
  {
    name: 'Insulin NPH', genericName: 'Isophane Insulin', categories: ['antidiabetics'],
    aliases: ['Isophane Insulin', 'Insulatard', 'Humulin N', 'Insuman Basal'],
    instructions: 'Roll the pen or vial gently 10 times until evenly cloudy before injecting; do not shake. ' + INSULIN_INSTRUCTIONS, renal: INSULIN_RENAL, maxDaily: 'Titrate to blood glucose',
    routes: [{ route: 'subcutaneous', options: ['8 units', '10 units', '12 units', '16 units', '20 units', '24 units', '30 units'], frequencies: ['12 hourly', 'At night', 'Once daily'], adult: { dose: '10 units', frequency: '12 hourly', duration: 'Ongoing', note: 'Type 2 starting basal insulin: 10 units (or 0.1–0.2 units/kg) at bedtime, increased by 2 units every 3 days to target fasting glucose.' } }],
  },
  {
    name: 'Insulin Glargine', genericName: 'Insulin Glargine', categories: ['antidiabetics'],
    aliases: ['Lantus', 'Toujeo', 'Basaglar'],
    instructions: 'Inject once a day at the same time each day; do not mix with other insulins. ' + INSULIN_INSTRUCTIONS, renal: INSULIN_RENAL, maxDaily: 'Titrate to blood glucose',
    routes: [{ route: 'subcutaneous', options: ['10 units', '14 units', '20 units', '30 units', '40 units'], adult: { dose: '10 units', frequency: 'Once daily', duration: 'Ongoing', note: 'Start 10 units (or 0.1–0.2 units/kg); increase by 2 units every 3 days to target fasting glucose. Toujeo (300 units/mL) is not interchangeable unit-for-unit by syringe.' } }],
  },
  {
    name: 'Insulin Detemir', genericName: 'Insulin Detemir', categories: ['antidiabetics'],
    aliases: ['Levemir'],
    instructions: 'Inject at the same time(s) each day. ' + INSULIN_INSTRUCTIONS, renal: INSULIN_RENAL, maxDaily: 'Titrate to blood glucose',
    routes: [{ route: 'subcutaneous', options: ['10 units', '14 units', '20 units'], frequencies: ['Once daily', '12 hourly'], adult: { dose: '10 units', frequency: 'Once daily', duration: 'Ongoing' } }],
  },
  {
    name: 'Insulin Aspart', genericName: 'Insulin Aspart', categories: ['antidiabetics'],
    aliases: ['NovoRapid', 'Fiasp'],
    instructions: 'Inject just before (0–15 minutes) or straight after a meal. ' + INSULIN_INSTRUCTIONS, renal: INSULIN_RENAL, maxDaily: 'Titrate to blood glucose',
    routes: [{ route: 'subcutaneous', options: ['4 units', '6 units', '8 units', '10 units'], adult: { dose: '4 units', frequency: 'Three times daily with meals', duration: 'Ongoing', note: 'Dose by meal size and blood glucose; correction doses by the local scale.' } }],
  },
  {
    name: 'Insulin Lispro', genericName: 'Insulin Lispro', categories: ['antidiabetics'],
    aliases: ['Humalog', 'Admelog'],
    instructions: 'Inject just before (0–15 minutes) or straight after a meal. ' + INSULIN_INSTRUCTIONS, renal: INSULIN_RENAL, maxDaily: 'Titrate to blood glucose',
    routes: [{ route: 'subcutaneous', options: ['4 units', '6 units', '8 units', '10 units'], adult: { dose: '4 units', frequency: 'Three times daily with meals', duration: 'Ongoing' } }],
  },
  {
    name: 'Mixed Insulin 30/70', genericName: 'Biphasic Isophane Insulin', categories: ['antidiabetics'],
    aliases: ['Mixtard 30', 'Humulin 70/30', 'Insuman Comb 30', 'Biphasic Insulin', 'Premixed Insulin 70/30', 'NovoMix 30', 'Biphasic Isophane 30/70'],
    instructions: 'Roll the pen or vial gently until evenly cloudy; inject 30 minutes before breakfast and the evening meal (NovoMix: just before). ' + INSULIN_INSTRUCTIONS, renal: INSULIN_RENAL, maxDaily: 'Titrate to blood glucose',
    routes: [{ route: 'subcutaneous', options: ['10 units', '12 units', '16 units', '20 units', '24 units', '30 units'], adult: { dose: '12 units', frequency: 'Twice daily before breakfast and evening meal', duration: 'Ongoing', note: 'Usually two-thirds of the day\'s dose before breakfast and one-third before the evening meal; total often 0.3–0.6 units/kg to start.' } }],
  },

  // ── Systemic corticosteroids ─────────────────────────────────────────────
  {
    name: 'Prednisolone', genericName: 'Prednisolone', categories: ['antiinflammatories'],
    aliases: ['Deltacortril', 'Prednisone'],
    instructions: STEROID_INSTRUCTIONS, elderly: 'Higher risk of osteoporosis, high sugars and confusion: shortest course.', hepatic: 'Use with care in severe liver disease.',
    routes: [{
      route: 'oral', options: ['1 mg', '5 mg', '20 mg', '25 mg', '40 mg'], frequencies: ['In the morning', 'Once daily'],
      adult: { dose: '40 mg', frequency: 'In the morning', duration: '5 days', maxDaily: '60 mg', note: 'Acute asthma / COPD 40–50 mg for 5 days (no taper needed). Inflammatory disease often 0.5–1 mg/kg, tapered. Maintenance 2.5–15 mg.' },
      // Owner confirmed 21 Dec 2026: BNFc 1–2 mg/kg once daily (asthma max 40 mg; nephrotic syndrome by body surface area); 1 mg/kg, max 60 mg used.
      child: { weight: { unit: 'mg', perKg: 1, maxPerDose: 60, maxPerDay: 60, round: 2.5 }, frequency: 'In the morning', duration: '3 days', note: 'Acute asthma: 1–2 mg/kg (max 40 mg) for 3 days. Croup alternative: 1 mg/kg.' },
    }],
  },
  {
    name: 'Hydrocortisone', genericName: 'Hydrocortisone Sodium Succinate', categories: ['antiinflammatories', 'others'],
    aliases: ['Solu-Cortef', 'Efcortesol', 'Hydrocortisone Sodium Succinate'],
    instructions: 'Given by injection in hospital. Can raise blood sugar. Tablets (replacement): take the first dose on waking and the last by 6 pm; never stop suddenly; double the dose during fever or illness (sick-day rules) and carry a steroid card.',
    maxDaily: 'Adrenal crisis 200 mg a day by infusion',
    routes: [
      {
        route: 'intravenous', options: ['50 mg', '100 mg', '200 mg'], frequencies: ['6 hourly', '8 hourly', 'Once only'],
        adult: { dose: '100 mg', frequency: '6 hourly', duration: '3 days', note: 'Adrenal crisis: 100 mg IV, then 200 mg over 24 hours (or 50 mg 6 hourly). Septic shock on vasopressors: 50 mg 6 hourly. Severe asthma: 100 mg 6 hourly. Peri-operative steroid cover by the surgery size.' },
        // Owner confirmed 21 Dec 2026: BNFc anaphylaxis / adrenal crisis age bands (under 6 months 25 mg; 6 months–5 years 50 mg; 6–11 years 100 mg; 12 years+ 100–200 mg); the Resuscitation Council (2021) no longer advises routine steroids in anaphylaxis.
        child: {
          bands: [
            { minMonths: 1, maxMonths: 6, dose: '25 mg' },
            { minMonths: 6, maxMonths: 72, dose: '50 mg' },
            { minMonths: 72, maxMonths: 144, dose: '100 mg' },
            { minMonths: 144, maxMonths: 192, dose: '100 mg' },
          ],
          frequency: '6 hourly', duration: '2 days', note: 'Emergency dose; then by response (adrenal crisis: 2 mg/kg 6 hourly).',
        },
        instructions: 'Slow IV injection over at least 1 minute, or infusion.',
      },
      {
        route: 'intramuscular', options: ['50 mg', '100 mg'],
        adult: { dose: '100 mg', frequency: 'Once only', duration: '1 day', note: 'Adrenal crisis when no IV access: 100 mg IM at once.' },
        child: {
          bands: [
            { minMonths: 1, maxMonths: 12, dose: '25 mg' },
            { minMonths: 12, maxMonths: 72, dose: '50 mg' },
            { minMonths: 72, maxMonths: 192, dose: '100 mg' },
          ],
          frequency: 'Once only', duration: '1 day', note: 'Adrenal crisis emergency dose.',
        },
      },
      {
        route: 'oral', options: ['10 mg', '20 mg'], frequencies: ['In the morning', '12 hourly'],
        adult: { dose: '10 mg', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '30 mg', note: 'Adrenal insufficiency replacement: 15–25 mg a day, e.g. 10 mg on waking, 5 mg at noon, 5 mg by 6 pm. Double on sick days.' },
        instructions: 'Take the first dose on waking and the last no later than 6 pm. Never miss or stop. Double the dose during fever or illness and get help if vomiting. Carry a steroid card.',
      },
    ],
  },
  {
    name: 'Dexamethasone', genericName: 'Dexamethasone', categories: ['antiinflammatories', 'antiemetics'],
    aliases: ['Decadron', 'Dexamethasone Sodium Phosphate'],
    instructions: STEROID_INSTRUCTIONS, elderly: 'Watch sugars and confusion.',
    routes: [
      {
        route: 'oral', options: ['0.5 mg', '2 mg', '4 mg', '8 mg'], frequencies: ['Once daily', '12 hourly', 'Once only'],
        adult: { dose: '4 mg', frequency: 'Once daily', duration: '5 days', maxDaily: '16 mg', note: 'Cerebral oedema / spinal cord compression: up to 16 mg a day (higher in compression), tapered. Severe COVID / respiratory disease: 6 mg once daily for 10 days.' },
        // Owner confirmed 21 Dec 2026: BNFc croup 150 micrograms/kg single dose (up to 600 micrograms/kg in severe croup); max 10 mg used.
        child: { weight: { unit: 'mg', perKg: 0.15, maxPerDose: 10, round: 0.5 }, frequency: 'Once only', duration: '1 day', note: 'Croup: single dose; may repeat after 12 hours.' },
        byCategory: {
          antiemetics: {
            adult: { dose: '8 mg', frequency: 'Once daily', duration: '3 days', maxDaily: '16 mg', note: 'Chemotherapy nausea: 8–12 mg on the day, then 8 mg for 2–3 days with a 5-HT3 antagonist.' },
            child: { weight: { unit: 'mg', perKg: 0.15, maxPerDose: 8, round: 0.5 }, frequency: 'Once daily', duration: '3 days' },
            instructions: 'Take in the morning with food. Short courses can be stopped without tapering. Can raise blood sugar.',
          },
        },
      },
      {
        route: 'intravenous', options: ['4 mg', '6.6 mg', '8 mg'], frequencies: ['Once daily', '6 hourly', '12 hourly', 'Once only'],
        adult: { dose: '8 mg', frequency: 'Once daily', duration: '3 days', maxDaily: '16 mg', note: 'Cerebral oedema: 10 mg IV then 4 mg 6 hourly. Airway oedema: 8 mg 8 hourly (theatre).' },
        child: { weight: { unit: 'mg', perKg: 0.15, maxPerDose: 8, round: 0.5 }, frequency: 'Once daily', duration: '1 day' },
        instructions: 'Slow IV injection (perineal burning if given fast).',
        byCategory: {
          antiemetics: {
            adult: { dose: '4 mg', frequency: 'Once only', duration: '1 day', maxDaily: '8 mg', note: 'Post-operative nausea and vomiting prophylaxis: 4–8 mg IV at induction.' },
            // Owner confirmed 21 Dec 2026: BNFc PONV prophylaxis 100–150 micrograms/kg (max 4–5 mg depending on source); max 4 mg used.
            child: { weight: { unit: 'mg', perKg: 0.15, maxPerDose: 4, round: 0.1 }, frequency: 'Once only', duration: '1 day', minAgeMonths: 1, avoidReason: 'Neonates: specialist dosing only.' },
            instructions: 'Given at induction of anaesthesia by slow IV injection.',
          },
        },
      },
      { route: 'intramuscular', adult: { dose: '8 mg', frequency: 'Once daily', duration: '3 days', maxDaily: '16 mg', note: 'Antenatal lung maturity: 6 mg IM 12 hourly for 4 doses (Nigeria STG alternative to betamethasone).' } },
    ],
  },
  {
    name: 'Methylprednisolone', genericName: 'Methylprednisolone', categories: ['antiinflammatories'],
    aliases: ['Solu-Medrol', 'Depo-Medrone', 'Medrol', 'Methylprednisolone Sodium Succinate', 'Methylprednisolone Acetate'],
    instructions: STEROID_INSTRUCTIONS, elderly: 'Watch sugars, blood pressure and confusion.',
    routes: [
      {
        route: 'intravenous', options: ['40 mg', '125 mg', '500 mg', '1 g'], frequencies: ['Once daily', '6 hourly', '12 hourly'],
        adult: { dose: '40 mg', frequency: 'Once daily', duration: '3 days', maxDaily: '1 g', note: 'Pulse therapy (lupus, vasculitis, transplant rejection, MS relapse): 500 mg–1 g once daily for 3 days, infused over at least 30 minutes.' },
        // Owner confirmed 21 Dec 2026: BNFc anti-inflammatory 0.5–1.7 mg/kg a day; pulse 10–30 mg/kg (max 1 g). The anti-inflammatory 1 mg/kg (max 40 mg) is suggested.
        child: { weight: { unit: 'mg', perKg: 1, maxPerDose: 40, round: 1 }, frequency: 'Once daily', duration: '3 days', note: 'Pulse therapy (specialist): 10–30 mg/kg once daily, max 1 g.' },
        instructions: 'Doses over 250 mg as an infusion over at least 30 minutes (arrhythmia risk if fast).',
      },
      { route: 'intramuscular', options: ['40 mg', '80 mg', '120 mg'], adult: { dose: '80 mg', frequency: 'Once only', duration: '1 day', note: 'Depot (acetate) 40–120 mg deep IM, repeated after 2–3 weeks if needed.' }, instructions: 'Deep injection into the buttock.' },
      { route: 'oral', options: ['4 mg', '16 mg'], adult: { dose: '16 mg', frequency: 'In the morning', duration: '5 days', maxDaily: '48 mg', note: '4 mg methylprednisolone ≈ 5 mg prednisolone.' } },
      { route: 'intra-articular', options: ['20 mg', '40 mg', '80 mg'], adult: { dose: '40 mg', frequency: 'Once only', duration: '1 day', note: 'Depot (acetate): small joints 4–10 mg, medium 20–40 mg, large 40–80 mg; no more than 3–4 injections a year in one joint.' }, instructions: 'Aseptic technique; rest the joint for 24 hours.' },
    ],
  },
  {
    name: 'Betamethasone', genericName: 'Betamethasone', categories: ['antiinflammatories'],
    aliases: ['Celestone', 'Betnesol', 'Betamethasone Sodium Phosphate'],
    instructions: STEROID_INSTRUCTIONS,
    routes: [
      {
        route: 'intramuscular', options: ['4 mg', '6 mg', '12 mg'], frequencies: ['Once daily', 'Once only'],
        adult: { dose: '12 mg', frequency: 'Once daily', duration: '2 days', maxDaily: '12 mg', note: 'Antenatal corticosteroids for fetal lung maturity (24–34 weeks): 12 mg IM, repeated after 24 hours (2 doses).' },
        instructions: 'Deep IM injection. Antenatal course: two doses 24 hours apart.',
      },
      { route: 'oral', options: ['0.5 mg', '1 mg', '4 mg'], adult: { dose: '1 mg', frequency: 'In the morning', duration: '5 days', maxDaily: '5 mg', note: 'Usual range 0.5–5 mg a day; 0.75 mg betamethasone ≈ 5 mg prednisolone.' } },
    ],
  },
  {
    name: 'Triamcinolone', genericName: 'Triamcinolone Acetonide', categories: ['antiinflammatories'],
    aliases: ['Kenalog', 'Kenacort', 'Triamcinolone Acetonide'],
    instructions: 'Injection: the area may ache for a day or two; skin thinning or lightening at the site can happen (more on dark skin). Tablets: ' + STEROID_INSTRUCTIONS,
    routes: [
      {
        route: 'intralesional', options: ['10 mg/mL', '20 mg/mL', '40 mg/mL'], frequencies: ['Once only'],
        // Owner confirmed 21 Dec 2026: keloid / hypertrophic scar dosing (10–40 mg/mL, total per session, interval) is from plastic surgery practice and the product licence, not a BNF dose table; confirm the practice standard.
        adult: { dose: '20 mg (40 mg/mL, 0.5 mL)', frequency: 'Once only', duration: '1 day', maxDaily: '40 mg', note: 'Keloid / hypertrophic scar: 10–40 mg/mL into the scar (not under it) until it blanches, about 0.1 mL per cm²; max 40 mg a session; repeat every 4–6 weeks.' },
        // Owner confirmed 21 Dec 2026: children's intralesional dose (1 mg/kg, max 20 mg a session) is a practical cap, not a BNFc figure.
        child: { weight: { unit: 'mg', perKg: 1, maxPerDose: 20, round: 5 }, frequency: 'Once only', duration: '1 day', minAgeMonths: 12, avoidReason: 'Under 1 year: specialist decision only.', note: 'Use 10 mg/mL; repeat every 4–6 weeks.' },
        instructions: 'Injected into the scar with a fine needle; it may sting. Watch the scar and the skin around it for thinning, lightening or small blood vessels; come back in 4–6 weeks.',
      },
      { route: 'intra-articular', options: ['10 mg', '20 mg', '40 mg'], adult: { dose: '40 mg', frequency: 'Once only', duration: '1 day', maxDaily: '80 mg', note: 'Large joint 40 mg; small joints 2.5–10 mg; no more than 3–4 injections a year in one joint.' }, instructions: 'Aseptic technique; rest the joint for 24 hours.' },
      { route: 'intramuscular', options: ['40 mg', '80 mg'], adult: { dose: '40 mg', frequency: 'Once only', duration: '1 day', maxDaily: '100 mg', note: 'Depot 40 mg deep IM (gluteal); repeat as needed, max 100 mg in a course.' }, instructions: 'Deep injection into the upper outer buttock (not the arm: fat atrophy).' },
      { route: 'oral', options: ['4 mg'], adult: { dose: '4 mg', frequency: 'In the morning', duration: '5 days', maxDaily: '48 mg' } },
    ],
  },

  // ── Gout ─────────────────────────────────────────────────────────────────
  {
    name: 'Colchicine', genericName: 'Colchicine', categories: ['antiinflammatories'],
    instructions: 'Stop at once and get advice if you get diarrhoea or vomiting. Do not take more than prescribed (toxic in overdose). Avoid with clarithromycin, erythromycin and some antifungals.',
    renal: 'Reduce the dose or interval if eGFR is 10–50; avoid if under 10.', elderly: 'Lower doses; watch kidney function.', hepatic: 'Use with care in liver disease.',
    routes: [{
      route: 'oral', options: ['500 micrograms'], frequencies: ['12 hourly', '8 hourly', 'Once daily'],
      adult: { dose: '500 micrograms', frequency: '12 hourly', duration: '5 days', maxDaily: '2 mg', note: 'Acute gout: 500 micrograms 2–4 times a day until relief, max 6 mg a course; do not repeat within 3 days. Prophylaxis while starting allopurinol: 500 micrograms once or twice daily.' },
    }],
  },
  {
    name: 'Allopurinol', genericName: 'Allopurinol', categories: ['others'],
    aliases: ['Zyloric'],
    instructions: 'Take once a day after food with plenty of water. Not started during an acute gout attack (but carry on if already taking it). Stop at once and get advice for any rash. Interacts with azathioprine.',
    renal: 'Start at 50–100 mg if eGFR is under 60 and increase slowly.', elderly: 'Start at 100 mg or less.', hepatic: 'Reduce the dose in liver disease.',
    routes: [{ route: 'oral', options: ['100 mg', '300 mg'], adult: { dose: '100 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '900 mg', note: 'Increase by 100 mg every 2–4 weeks to keep urate under 360 µmol/L (usually 300 mg). Tumour lysis prevention: 300 mg 12 hourly.' } }],
  },
  {
    name: 'Febuxostat', genericName: 'Febuxostat', categories: ['others'],
    aliases: ['Adenuric'],
    instructions: 'Take once a day with or without food. Gout attacks are common in the first months: keep taking it. Report chest pain or breathlessness.',
    hepatic: 'Check liver tests.',
    routes: [{ route: 'oral', options: ['80 mg', '120 mg'], adult: { dose: '80 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '120 mg', note: 'Avoid in established heart disease.' } }],
  },

  // ── Thyroid ──────────────────────────────────────────────────────────────
  {
    name: 'Levothyroxine', genericName: 'Levothyroxine Sodium', categories: ['others'],
    aliases: ['Thyroxine', 'Eltroxin', 'Synthroid'],
    instructions: 'Take on an empty stomach 30–60 minutes before breakfast, with water, at the same time each day. Do not take calcium, iron or antacids within 4 hours. Keep to the same brand. Blood tests 6–8 weeks after any dose change.',
    elderly: 'Start at 25 micrograms (12.5–25 in heart disease) and increase every 4 weeks.',
    routes: [{ route: 'oral', options: ['25 micrograms', '50 micrograms', '100 micrograms'], frequencies: ['In the morning'], adult: { dose: '50 micrograms', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '300 micrograms', note: 'Usual replacement 1.6 micrograms/kg a day (often 100–150 micrograms); adjust by TSH every 6–8 weeks.' } }],
  },
  {
    name: 'Carbimazole', genericName: 'Carbimazole', categories: ['others'],
    aliases: ['Neo-Mercazole'],
    instructions: 'Stop and get a blood count at once if you get a sore throat, mouth ulcers, fever or bruising (rare but serious fall in white cells). Not in early pregnancy: tell your doctor if you could be pregnant.',
    hepatic: 'Reduce the dose in liver disease.',
    routes: [{
      route: 'oral', options: ['5 mg', '20 mg'], frequencies: ['Once daily', '8 hourly'],
      adult: { dose: '20 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '60 mg', note: '15–40 mg a day until euthyroid (4–8 weeks), then 5–15 mg a day for 12–18 months.' },
      // Owner confirmed 21 Dec 2026: BNFc 1 month–11 years 250 micrograms/kg 8 hourly; 12–17 years 10 mg 8 hourly.
      child: { weight: { unit: 'mg', perKg: 0.25, maxPerDose: 10, round: 1.25 }, frequency: '8 hourly', duration: 'Ongoing', note: 'Specialist.' },
    }],
  },
  {
    name: 'Propylthiouracil', genericName: 'Propylthiouracil', categories: ['others'],
    aliases: ['PTU'],
    instructions: 'Stop and get advice at once for sore throat, fever, mouth ulcers, yellow eyes, dark urine or loss of appetite (blood count or liver injury).',
    renal: 'Reduce the dose if eGFR is under 50.', hepatic: 'Avoid in liver disease (can cause liver failure).',
    routes: [{ route: 'oral', options: ['50 mg'], adult: { dose: '100 mg', frequency: '8 hourly', duration: 'Ongoing', maxDaily: '600 mg', note: 'Preferred in the first trimester of pregnancy and in thyroid storm. Maintenance 50–150 mg a day.' }, child: { avoid: true, avoidReason: 'Children: severe liver injury; use carbimazole (specialist).' } }],
  },

  // ── Bone ─────────────────────────────────────────────────────────────────
  {
    name: 'Alendronic Acid', genericName: 'Alendronic Acid', categories: ['others'],
    aliases: ['Alendronate', 'Fosamax'],
    instructions: 'Take first thing in the morning with a full glass of plain water, at least 30 minutes before food, drink or other medicines; stay upright (sitting or standing) for 30 minutes. Do not chew or suck the tablet. See a dentist before starting; report jaw pain or thigh pain.',
    renal: 'Avoid if eGFR is under 35.',
    routes: [{ route: 'oral', options: ['70 mg', '10 mg'], frequencies: ['Weekly', 'In the morning'], adult: { dose: '70 mg', frequency: 'Weekly', duration: 'Ongoing', maxDaily: '70 mg', note: 'With calcium and vitamin D if intake is low. Review after 5 years.' } }],
  },
  {
    name: 'Risedronate Sodium', genericName: 'Risedronate Sodium', categories: ['others'],
    aliases: ['Risedronate', 'Actonel'],
    instructions: 'Take first thing in the morning with a full glass of plain water, at least 30 minutes before food, drink or other medicines; stay upright for 30 minutes. See a dentist before starting.',
    renal: 'Avoid if eGFR is under 30.',
    routes: [{ route: 'oral', options: ['35 mg', '5 mg'], frequencies: ['Weekly', 'In the morning'], adult: { dose: '35 mg', frequency: 'Weekly', duration: 'Ongoing', maxDaily: '35 mg' } }],
  },
  {
    name: 'Zoledronic Acid', genericName: 'Zoledronic Acid', categories: ['others'],
    aliases: ['Aclasta', 'Zometa'],
    instructions: 'Drink plenty of water before and after the infusion. Flu-like aches and fever for 1–3 days are common (paracetamol helps). See a dentist before starting.',
    renal: 'Avoid if eGFR is under 35 (osteoporosis); reduce for cancer doses.',
    routes: [{ route: 'intravenous', options: ['4 mg', '5 mg'], adult: { dose: '5 mg', frequency: 'Once only', duration: '1 day', maxDaily: '5 mg', note: 'Osteoporosis: 5 mg over at least 15 minutes once a year. Hypercalcaemia of malignancy: 4 mg (repeat per oncology).' }, instructions: 'Infusion over at least 15 minutes, well hydrated; check calcium and vitamin D first.' }],
  },

  // ── Other hormonal medicines ─────────────────────────────────────────────
  {
    name: 'Fludrocortisone', genericName: 'Fludrocortisone Acetate', categories: ['others'],
    aliases: ['Florinef'],
    instructions: 'Take once a day in the morning. Report ankle swelling, headache or weakness. Do not stop suddenly.',
    routes: [{ route: 'oral', options: ['100 micrograms'], adult: { dose: '100 micrograms', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '300 micrograms', note: "Addison's disease: 50–300 micrograms a day with hydrocortisone." } }],
  },
  {
    name: 'Clomifene', genericName: 'Clomifene Citrate', categories: ['others'],
    aliases: ['Clomiphene', 'Clomid'],
    instructions: 'Take once a day for 5 days from day 2 of the period. Report visual changes, severe tummy pain or swelling. Twins are more likely. Ultrasound monitoring as advised.',
    hepatic: 'Avoid in liver disease.',
    routes: [{ route: 'oral', options: ['50 mg', '100 mg'], adult: { dose: '50 mg', frequency: 'Once daily', duration: '5 days', maxDaily: '100 mg', note: 'Days 2–6 of the cycle; max 6 cycles (specialist).' } }],
  },
  {
    name: 'Norethisterone', genericName: 'Norethisterone', categories: ['others'],
    aliases: ['Primolut N', 'Primolut-N'],
    instructions: 'Take with water at evenly spaced times. Not a contraceptive at these doses. Report leg pain or swelling, chest pain or breathlessness.',
    hepatic: 'Avoid in liver disease.',
    routes: [{ route: 'oral', options: ['5 mg'], frequencies: ['8 hourly', '12 hourly'], adult: { dose: '5 mg', frequency: '8 hourly', duration: '10 days', maxDaily: '15 mg', note: 'Heavy bleeding / postponing a period: 5 mg 8 hourly (from 3 days before the expected period).' } }],
  },
  {
    name: 'Medroxyprogesterone', genericName: 'Medroxyprogesterone Acetate', categories: ['others'],
    aliases: ['Depo-Provera', 'Provera', 'Sayana Press'],
    instructions: 'Injection every 12 weeks (13 weeks at the latest). Periods may become irregular or stop. Fertility can take up to a year to return after stopping.',
    routes: [
      { route: 'intramuscular', options: ['150 mg'], adult: { dose: '150 mg', frequency: 'Once only', duration: '1 day', note: 'Contraception: 150 mg deep IM within the first 5 days of the cycle; repeat every 12 weeks.' }, instructions: 'Deep injection into the buttock or upper arm; next injection in 12 weeks.' },
      { route: 'oral', options: ['2.5 mg', '5 mg', '10 mg'], adult: { dose: '10 mg', frequency: 'Once daily', duration: '10 days', maxDaily: '30 mg' } },
    ],
  },
  {
    name: 'Cabergoline', genericName: 'Cabergoline', categories: ['others'],
    aliases: ['Dostinex'],
    instructions: 'Take with food. May cause dizziness on standing at first; get up slowly.',
    hepatic: 'Reduce the dose in severe liver disease.',
    routes: [{ route: 'oral', options: ['500 micrograms', '1 mg'], frequencies: ['Once only', 'Weekly'], adult: { dose: '1 mg', frequency: 'Once only', duration: '1 day', maxDaily: '1 mg', note: 'Prevent lactation: 1 mg on the first day after delivery. Hyperprolactinaemia: 500 micrograms weekly (specialist).' } }],
  },
  // ── Batch 1 (Dec 2026): from the formulary's medicines with no dosing. Owner review: docs/dosing-review/batch-1.md
  {
    name: 'Repaglinide', genericName: 'Repaglinide', categories: ['antidiabetics'],
    aliases: ['Prandin', 'NovoNorm'],
    instructions: 'Take within 30 minutes before each main meal. Skip the dose if you skip the meal (one meal, one dose). Can cause a low sugar: know the signs (sweating, shaking, confusion) and carry sugar.',
    renal: 'Increase the dose carefully in kidney impairment.', elderly: 'Start low; higher risk of low sugars.', hepatic: 'Avoid in severe liver disease.',
    routes: [{
      route: 'oral', options: ['500 micrograms', '1 mg', '2 mg'], frequencies: ['Three times daily before meals'],
      adult: { dose: '500 micrograms', frequency: 'Three times daily before meals', duration: 'Ongoing', maxDaily: '16 mg', note: 'Start 500 micrograms before each main meal (1 mg if moving from another tablet); adjust every 1–2 weeks; max 4 mg a dose and 16 mg a day.' },
    }],
  },
  {
    name: 'Saxagliptin', genericName: 'Saxagliptin', categories: ['antidiabetics'],
    aliases: ['Onglyza'],
    instructions: 'Take once a day with or without food. Stop and get help for severe, lasting stomach pain (pancreatitis).',
    renal: 'eGFR under 45: 2.5 mg once daily; avoid in end-stage kidney disease on dialysis.', hepatic: 'Avoid in severe liver disease.',
    routes: [{ route: 'oral', options: ['2.5 mg', '5 mg'], adult: { dose: '5 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '5 mg' } }],
  },
  {
    name: 'Alogliptin', genericName: 'Alogliptin', categories: ['antidiabetics'],
    aliases: ['Vipidia', 'Nesina'],
    instructions: 'Take once a day with or without food. Stop and get help for severe, lasting stomach pain (pancreatitis).',
    renal: 'eGFR 30–50: 12.5 mg once daily; under 30: 6.25 mg once daily.', hepatic: 'Avoid in severe liver disease.',
    routes: [{ route: 'oral', options: ['6.25 mg', '12.5 mg', '25 mg'], adult: { dose: '25 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '25 mg' } }],
  },
  {
    name: 'Canagliflozin', genericName: 'Canagliflozin', categories: ['antidiabetics'],
    aliases: ['Invokana'],
    instructions: 'Take before breakfast; drink enough water. Keep the genital area clean (thrush is common). Check your feet every day and report any sore. ' + DIABETES_SICK_DAY + ' ' + SGLT2_SURGERY,
    renal: 'eGFR under 60: max 100 mg once daily; do not start for sugar control if eGFR is under 30.', elderly: 'Watch for dehydration and falls.',
    routes: [{ route: 'oral', options: ['100 mg', '300 mg'], adult: { dose: '100 mg', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '300 mg', note: 'Increase to 300 mg once daily if needed and eGFR is 60 or more. ' + SGLT2_SURGERY_NOTE } }],
  },
  {
    name: 'Glucagon', genericName: 'Glucagon', categories: ['antidiabetics', 'others'],
    aliases: ['GlucaGen', 'GlucaGen HypoKit'],
    instructions: 'For a severe low sugar when the person cannot swallow safely. Turn them on their side. Give food once awake and able to swallow. If there is no response in 10 minutes, IV glucose is needed.',
    routes: (['subcutaneous', 'intramuscular', 'intravenous'] as const).map(route => ({
      route, options: ['500 micrograms', '1 mg'], frequencies: ['Once only'],
      adult: { dose: '1 mg', frequency: 'Once only', duration: '1 day', note: 'Severe hypoglycaemia: 1 mg; if no response in 10 minutes give IV glucose. Works poorly in starvation, alcohol-related or prolonged hypoglycaemia. Beta-blocker or calcium-channel-blocker poisoning needs a much larger IV dose: get toxicology advice.' },
      child: {
        weightBands: [{ minKg: 0, maxKg: 25, dose: '500 micrograms' }, { minKg: 25, maxKg: 300, dose: '1 mg' }],
        bands: [{ minMonths: 1, maxMonths: 96, dose: '500 micrograms' }, { minMonths: 96, maxMonths: 192, dose: '1 mg' }],
        frequency: 'Once only', note: 'Under 25 kg (or under 8 years if the weight is not known): 500 micrograms; 25 kg and over: 1 mg.',
      },
    })),
  },
  // ── Batch 2 (Dec 2026): docs/dosing-review/batch-2.md ───────────────────
  {
    name: 'Ertugliflozin', genericName: 'Ertugliflozin', categories: ['antidiabetics'],
    aliases: ['Steglatro'],
    instructions: 'Take in the morning; drink enough water. Keep the genital area clean (thrush is common). Check your feet every day and report any sore. ' + DIABETES_SICK_DAY + ' Stop at least 4 days before surgery; restart only when eating and drinking normally and well hydrated. If unwell, check ketones: ketoacidosis can occur with normal sugars.',
    // Owner confirmed 21 Dec 2026: kidney thresholds (stricter older label entered: do not start under 60, stop if persistently under 45) — confirm against the current BNF.
    renal: 'Do not start if eGFR is under 60; stop if it stays under 45.', elderly: 'Watch for dehydration and falls.', hepatic: 'Avoid in severe liver impairment.',
    routes: [{ route: 'oral', options: ['5 mg', '15 mg'], adult: { dose: '5 mg', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '15 mg', note: 'Increase to 15 mg once daily if needed. Peri-operative: stop at least 4 days before surgery (US FDA label). The UK CPOC guideline\'s shorter rule (omit the day before and the day of surgery) is an alternative.' } }],
  },
  {
    name: 'Nateglinide', genericName: 'Nateglinide', categories: ['antidiabetics'],
    aliases: ['Starlix'],
    instructions: 'Take up to 30 minutes before each main meal; skip the dose if you skip the meal. Can cause a low sugar: carry sugar or sweets.',
    elderly: 'Higher risk of low sugars.', hepatic: 'Avoid in severe liver impairment.',
    routes: [{ route: 'oral', options: ['60 mg', '120 mg', '180 mg'], adult: { dose: '60 mg', frequency: 'Three times daily before meals', duration: 'Ongoing', maxDaily: '540 mg', note: 'With metformin. Increase to 120 mg (max 180 mg) three times a day.' } }],
  },
  {
    name: 'Liothyronine', genericName: 'Liothyronine Sodium', categories: ['others'],
    aliases: ['Liothyronine/T3', 'Cytomel'],
    instructions: 'Take at the same time each day. Report chest pain, palpitations, tremor or sweating (too much). Blood tests guide the dose.',
    elderly: 'Start at 5 micrograms a day (also in heart disease).',
    routes: [{ route: 'oral', options: ['5 micrograms', '10 micrograms', '20 micrograms'], adult: { dose: '10 micrograms', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '60 micrograms', note: 'Hypothyroidism: initially 10–20 micrograms a day, increased gradually to 60 micrograms a day in 2–3 divided doses. 20 micrograms liothyronine is about 100 micrograms levothyroxine. Myxoedema coma (IV) is not entered.' } }],
  },
  {
    name: 'Glucagon Nasal Powder', genericName: 'Glucagon (nasal)', categories: ['antidiabetics', 'others'],
    aliases: ['Glucagon Nasal', 'Baqsimi'],
    instructions: 'For a severe low sugar when the person cannot swallow safely. Put the tip in one nostril and press the plunger fully (no need to sniff). Turn them on their side; give food once awake. No response in 15 minutes: get help (IV glucose).',
    routes: [{
      route: 'intranasal', frequencies: ['Once only'],
      adult: { dose: '3 mg (1 device)', frequency: 'Once only', note: 'Severe hypoglycaemia: one 3 mg device into one nostril.' },
      child: { bands: [{ minMonths: 48, maxMonths: 192, dose: '3 mg (1 device)' }], frequency: 'Once only', minAgeMonths: 48, avoidReason: 'Not under 4 years: use IM glucagon.' },
    }],
  },
];
