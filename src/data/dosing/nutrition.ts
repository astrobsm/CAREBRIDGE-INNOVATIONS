/**
 * Vitamins, minerals and haematinics (category: vitamins; vitamin K also
 * anticoagulants, zinc also antidiarrheals, magnesium sulphate also others
 * and anticonvulsants, calcium gluconate also others).
 *
 * Sources: BNF 89–90 (chapter 9 Nutrition and blood), BNFc 2025–26, WHO Model
 * List 2023 (sections 10 and 27), WHO guidelines on zinc in childhood
 * diarrhoea and vitamin A supplementation, WHO recommendations for
 * pre-eclampsia/eclampsia (magnesium sulfate), Nigeria Standard Treatment
 * Guidelines (anaemia, eclampsia, malnutrition), Nigeria Essential Medicines
 * List 2020.
 */
import type { DrugRecord } from './types';

const IRON_INSTRUCTIONS = 'Take on an empty stomach (1 hour before food) if you can; with food if it upsets your stomach. Not with tea, coffee, milk or antacids (leave 2 hours). Orange juice or vitamin C helps absorption. Turns stools black (harmless). Keep away from children: an overdose is dangerous.';
const CALCIUM_SPACING = 'Leave 2 hours between calcium and iron, levothyroxine, ciprofloxacin, doxycycline or bisphosphonates.';

export const NUTRITION_DRUGS: DrugRecord[] = [
  {
    name: 'Vitamin C', genericName: 'Ascorbic Acid', categories: ['vitamins'],
    aliases: ['Ascorbic Acid'],
    instructions: 'Take with or after food. High doses can upset the stomach and cause kidney stones.',
    renal: 'Avoid high doses if eGFR is under 30 (oxalate stones).',
    routes: [
      {
        route: 'oral', options: ['100 mg', '250 mg', '500 mg', '1 g'], frequencies: ['Once daily', '12 hourly', '8 hourly'],
        adult: { dose: '500 mg', frequency: '12 hourly', duration: '2 weeks', maxDaily: '2 g', note: 'Scurvy: 1 g a day for 1 week then 500 mg; wound-healing supplement: 500 mg 12 hourly.' },
        child: { bands: [{ minMonths: 1, maxMonths: 48, dose: '100 mg' }, { minMonths: 48, maxMonths: 144, dose: '250 mg' }, { minMonths: 144, maxMonths: 192, dose: '500 mg' }], frequency: 'Once daily', duration: '2 weeks' },
      },
      // CHECK: IV ascorbic acid in this practice (indication and product).
      { route: 'intravenous', adult: { dose: '500 mg', frequency: 'Once daily', duration: '5 days', maxDaily: '2 g' }, instructions: 'Slow IV injection or added to an infusion.' },
    ],
  },
  {
    name: 'Vitamin B Complex', genericName: 'Vitamin B Complex', categories: ['vitamins'],
    aliases: ['B-Complex', 'Vitamin B Co', 'B Co'],
    instructions: 'Take with food. Urine may turn bright yellow (harmless).',
    maxDaily: 'Up to 3 tablets a day',
    routes: [
      {
        route: 'oral', options: ['1 tablet', '2 tablets', '5 mL syrup'], frequencies: ['Once daily', '12 hourly', '8 hourly'],
        adult: { dose: '1 tablet', frequency: '8 hourly', duration: '2 weeks' },
        // CHECK: product strengths vary between Nigerian brands; doses follow the pack.
        child: { bands: [{ minMonths: 12, maxMonths: 144, dose: '5 mL syrup' }, { minMonths: 144, maxMonths: 192, dose: '1 tablet' }], frequency: 'Once daily', duration: '2 weeks' },
      },
      // CHECK: injectable B complex product and dose.
      { route: 'intramuscular', adult: { dose: '2 mL', frequency: 'Once daily', duration: '5 days' }, instructions: 'Deep IM injection.' },
    ],
  },
  {
    name: 'Vitamin B1 (Thiamine)', genericName: 'Thiamine', categories: ['vitamins'],
    aliases: ['Thiamine', 'Vitamin B1', 'Aneurine'],
    instructions: 'Take with or without food. In malnutrition or heavy alcohol use, thiamine is given BEFORE any glucose.',
    routes: [
      {
        route: 'oral', options: ['50 mg', '100 mg'], frequencies: ['8 hourly', 'Once daily'],
        adult: { dose: '100 mg', frequency: '8 hourly', duration: '1 month', maxDaily: '300 mg', note: 'Alcohol dependence / refeeding risk: 100 mg 8 hourly.' },
        // CHECK: BNFc mild deficiency 10–25 mg daily; severe 25–100 mg (specialist).
        child: { bands: [{ minMonths: 1, maxMonths: 144, dose: '10 mg' }, { minMonths: 144, maxMonths: 192, dose: '25 mg' }], frequency: 'Once daily', duration: '1 month' },
      },
      {
        route: 'intravenous', options: ['100 mg', '250 mg', '500 mg'], frequencies: ['8 hourly', 'Once daily'],
        adult: { dose: '100 mg', frequency: '8 hourly', duration: '3 days', maxDaily: '1.5 g', note: "Suspected Wernicke's encephalopathy: 500 mg 8 hourly for 3 days (e.g. Pabrinex 2 pairs)." },
        instructions: 'Give before any glucose. Infuse over 30 minutes; facilities for treating anaphylaxis must be at hand.',
      },
      { route: 'intramuscular', adult: { dose: '100 mg', frequency: 'Once daily', duration: '3 days', maxDaily: '300 mg' }, instructions: 'Deep IM injection.' },
    ],
  },
  {
    name: 'Vitamin B6 (Pyridoxine)', genericName: 'Pyridoxine Hydrochloride', categories: ['vitamins'],
    aliases: ['Pyridoxine', 'Vitamin B6'],
    instructions: 'Take once a day with food. With isoniazid, take it every day for the whole TB course to prevent numb or tingling feet.',
    routes: [
      {
        route: 'oral', options: ['10 mg', '25 mg', '50 mg'], frequencies: ['Once daily', '8 hourly'],
        adult: { dose: '25 mg', frequency: 'Once daily', duration: '6 months', maxDaily: '200 mg', note: 'Isoniazid neuropathy prevention 10–25 mg daily; treatment 50 mg 8 hourly.' },
        child: { bands: [{ minMonths: 1, maxMonths: 144, dose: '5 mg' }, { minMonths: 144, maxMonths: 192, dose: '10 mg' }], frequency: 'Once daily', duration: '6 months', note: 'With isoniazid (prevention of neuropathy).' },
      },
      // CHECK: injectable pyridoxine product and dose.
      { route: 'intramuscular', adult: { dose: '50 mg', frequency: 'Once daily', duration: '5 days', maxDaily: '200 mg' }, instructions: 'IM injection.' },
    ],
  },
  {
    name: 'Vitamin B12', genericName: 'Hydroxocobalamin / Cyanocobalamin', categories: ['vitamins'],
    aliases: ['Cyanocobalamin', 'Hydroxocobalamin', 'Neo-Cytamen'],
    instructions: 'Injections are lifelong in pernicious anaemia. Folic acid alone must never be used to treat B12 deficiency.',
    routes: [
      {
        route: 'intramuscular', options: ['1 mg'], frequencies: ['Weekly', 'Once only'],
        adult: { dose: '1 mg', frequency: 'Weekly', duration: '1 month', note: 'Hydroxocobalamin: 1 mg three times a week for 2 weeks, then 1 mg every 3 months for life (pernicious anaemia).' },
        child: { bands: [{ minMonths: 1, maxMonths: 192, dose: '1 mg' }], frequency: 'Weekly', duration: '1 month', note: 'As for adults (BNFc); specialist follow-up.' },
        instructions: 'Deep IM injection.',
      },
      {
        // CHECK: high-dose oral cyanocobalamin (1 mg daily) for dietary deficiency; BNF lists 50–150 micrograms daily.
        route: 'oral', options: ['50 micrograms', '100 micrograms', '1000 micrograms'],
        adult: { dose: '1000 micrograms', frequency: 'Once daily', duration: '1 month', maxDaily: '1000 micrograms', note: 'Dietary deficiency; not for pernicious anaemia (use injections).' },
        instructions: 'Take once a day, ideally on an empty stomach.',
      },
    ],
  },
  {
    name: 'Folic Acid', genericName: 'Folic Acid', categories: ['vitamins'],
    aliases: ['Folate'],
    instructions: 'Once a day, with or without food. Before and in early pregnancy: 400 micrograms daily (5 mg if high risk, e.g. epilepsy, diabetes, sickle cell, obesity).',
    routes: [{
      route: 'oral', options: ['400 micrograms', '1 mg', '5 mg'], frequencies: ['Once daily'],
      adult: { dose: '5 mg', frequency: 'Once daily', duration: '4 months', maxDaily: '15 mg', note: 'Megaloblastic anaemia: 5 mg daily for 4 months (check B12 first). Sickle cell disease and haemolysis: 5 mg daily long term.' },
      // CHECK: BNFc 1–11 months 500 micrograms/kg once daily (max 5 mg); a fixed 1 mg is used here.
      child: { bands: [{ minMonths: 1, maxMonths: 12, dose: '1 mg' }, { minMonths: 12, maxMonths: 192, dose: '5 mg' }], frequency: 'Once daily', duration: '4 months' },
    }],
  },
  {
    name: 'Vitamin D3', genericName: 'Colecalciferol', categories: ['vitamins'],
    aliases: ['Cholecalciferol', 'Colecalciferol', 'Vitamin D'],
    instructions: 'Take with a meal containing some fat. Weekly high-dose capsules: take on the same day each week.',
    routes: [{
      route: 'oral', options: ['400 units', '800 units', '1000 units', '50000 units'], frequencies: ['Once daily', 'Weekly'],
      adult: { dose: '1000 units', frequency: 'Once daily', duration: '3 months', maxDaily: '4000 units', note: 'Deficiency: 50 000 units weekly for 6 weeks, then maintenance 800–2000 units daily.' },
      child: { bands: [{ minMonths: 1, maxMonths: 12, dose: '400 units' }, { minMonths: 12, maxMonths: 192, dose: '600 units' }], frequency: 'Once daily', duration: '3 months', note: 'Prevention doses; deficiency treatment per BNFc (3000–10 000 units daily by age, 8–12 weeks).' },
    }],
  },
  {
    name: 'Vitamin E', genericName: 'Alpha-Tocopherol', categories: ['vitamins'],
    aliases: ['Alpha-Tocopherol', 'Tocopherol'],
    instructions: 'Take with food. High doses can increase bleeding with warfarin or aspirin.',
    routes: [{ route: 'oral', options: ['100 units', '200 units', '400 units'], adult: { dose: '400 units', frequency: 'Once daily', duration: '1 month', maxDaily: '1000 units' } }],
  },
  {
    name: 'Vitamin A', genericName: 'Retinol (Vitamin A)', categories: ['vitamins'],
    aliases: ['Retinol', 'Vitamin A Palmitate'],
    instructions: 'Single high doses as directed (WHO supplementation, measles, eye disease). Avoid high doses in pregnancy (harms the baby).',
    routes: [{
      route: 'oral', options: ['50000 units', '100000 units', '200000 units'], frequencies: ['Once only', 'Once daily'],
      adult: { dose: '200000 units', frequency: 'Once only', duration: '1 day', note: 'Xerophthalmia: 200 000 units on days 1, 2 and 14. Pregnant women: no more than 10 000 units a day.' },
      child: { bands: [{ minMonths: 1, maxMonths: 6, dose: '50000 units' }, { minMonths: 6, maxMonths: 12, dose: '100000 units' }, { minMonths: 12, maxMonths: 192, dose: '200000 units' }], frequency: 'Once only', duration: '1 day', note: 'WHO: every 4–6 months (6–59 months); measles: on 2 consecutive days.' },
    }],
  },
  {
    name: 'Vitamin K (Phytomenadione)', genericName: 'Phytomenadione (Vitamin K1)', categories: ['vitamins', 'anticoagulants'],
    aliases: ['Phytomenadione', 'Vitamin K1', 'Vitamin K', 'Konakion'],
    instructions: 'Tell your doctor about any bleeding or bruising. If on warfarin, your INR will be rechecked.',
    routes: [
      {
        route: 'intravenous', options: ['1 mg', '5 mg', '10 mg'], frequencies: ['Once only'],
        adult: { dose: '10 mg', frequency: 'Once only', duration: '1 day', maxDaily: '40 mg', note: 'Major bleeding on warfarin: 5–10 mg slow IV with prothrombin complex concentrate (or FFP). INR over 8 without bleeding: 1–5 mg by mouth.' },
        child: { weight: { unit: 'mg', perKg: 0.3, maxPerDose: 10, round: 0.5 }, frequency: 'Once only', duration: '1 day', note: 'Warfarin reversal without major bleeding: 30 micrograms/kg (specialist).' },
        instructions: 'Slow IV injection over at least 30 seconds (or infusion). Rare severe allergic reactions. The INR starts to fall in 6–12 hours.',
      },
      {
        route: 'oral', options: ['1 mg', '2 mg', '5 mg', '10 mg'], frequencies: ['Once only', 'Once daily'],
        // CHECK: oral warfarin-reversal dose (BNF: INR over 8, no bleeding, 1–5 mg using the IV preparation by mouth).
        adult: { dose: '2 mg', frequency: 'Once only', duration: '1 day', maxDaily: '10 mg' },
        instructions: 'The injection solution (Konakion MM Paediatric) can be given by mouth.',
      },
      {
        route: 'intramuscular', options: ['1 mg', '10 mg'],
        adult: { dose: '10 mg', frequency: 'Once only', duration: '1 day', maxDaily: '40 mg', note: 'Avoid IM when the INR is high (haematoma); use IV.' },
        child: { bands: [{ minMonths: 1, maxMonths: 192, dose: '1 mg' }], frequency: 'Once only', note: 'Newborn prophylaxis (1 mg IM at birth) is in the neonatal formulary.' },
      },
    ],
  },
  {
    name: 'Ferrous Sulphate', genericName: 'Ferrous Sulfate', categories: ['vitamins'],
    aliases: ['Ferrous Sulfate', 'Iron', 'Feospan'],
    instructions: IRON_INSTRUCTIONS,
    routes: [{
      route: 'oral', options: ['200 mg (65 mg iron)'], frequencies: ['Once daily', '12 hourly', '8 hourly'],
      adult: { dose: '200 mg', frequency: 'Once daily', duration: '3 months', maxDaily: '600 mg', note: 'Treatment 200 mg 1–3 times a day (once daily or alternate days is as effective with fewer side effects). Continue 3 months after the haemoglobin is normal.' },
      // CHECK: child dose is ELEMENTAL iron 3 mg/kg/day (WHO); convert to the syrup strength stocked.
      child: { weight: { unit: 'mg', perKg: 3, maxPerDose: 65, round: 5 }, frequency: 'Once daily', duration: '3 months', note: 'Dose is ELEMENTAL iron (200 mg tablet = 65 mg iron; check the syrup strength).' },
    }],
  },
  {
    name: 'Ferrous Gluconate', genericName: 'Ferrous Gluconate', categories: ['vitamins'],
    instructions: IRON_INSTRUCTIONS,
    routes: [{
      route: 'oral', options: ['300 mg (35 mg iron)', '600 mg'], frequencies: ['12 hourly', 'Once daily', '8 hourly'],
      adult: { dose: '600 mg', frequency: '12 hourly', duration: '3 months', maxDaily: '1.2 g' },
      child: { bands: [{ minMonths: 72, maxMonths: 144, dose: '300 mg' }, { minMonths: 144, maxMonths: 192, dose: '600 mg' }], frequency: 'Once daily', duration: '3 months', minAgeMonths: 72, avoidReason: 'Tablets not under 6 years: use a syrup.' },
    }],
  },
  {
    name: 'Ferrous Fumarate', genericName: 'Ferrous Fumarate', categories: ['vitamins'],
    aliases: ['Fersamal', 'Galfer'],
    instructions: IRON_INSTRUCTIONS,
    routes: [{
      route: 'oral', options: ['200 mg', '210 mg (68 mg iron)', '322 mg (100 mg iron)', '140 mg/5 mL syrup'], frequencies: ['12 hourly', 'Once daily', '8 hourly'],
      adult: { dose: '210 mg', frequency: '12 hourly', duration: '3 months', maxDaily: '966 mg' },
      // CHECK: BNFc syrup doses (140 mg/5 mL): 1 month–5 years 2.5–5 mL twice daily; confirm the stocked syrup.
      child: { bands: [{ minMonths: 1, maxMonths: 72, dose: '2.5 mL syrup (140 mg/5 mL)' }, { minMonths: 72, maxMonths: 144, dose: '5 mL syrup (140 mg/5 mL)' }, { minMonths: 144, maxMonths: 192, dose: '210 mg' }], frequency: '12 hourly', duration: '3 months' },
    }],
  },
  {
    name: 'Iron and Folic Acid', genericName: 'Ferrous Salt with Folic Acid', categories: ['vitamins'],
    aliases: ['Fefol', 'Ferrous Sulphate with Folic Acid', 'Pregnancy Iron and Folate'],
    instructions: IRON_INSTRUCTIONS,
    routes: [{ route: 'oral', options: ['1 capsule'], adult: { dose: '1 capsule', frequency: 'Once daily', duration: '3 months', note: 'Antenatal prophylaxis (WHO): 30–60 mg iron with 400 micrograms folic acid daily.' } }],
  },
  {
    name: 'Iron Sucrose', genericName: 'Iron Sucrose', categories: ['vitamins'],
    aliases: ['Venofer'],
    instructions: 'Given as a slow IV infusion in hospital; you are watched for 30 minutes afterwards for an allergic reaction. Stop iron tablets during the course.',
    renal: 'Widely used in chronic kidney disease; no dose change (give with dialysis if on it).',
    routes: [{
      route: 'intravenous', options: ['100 mg', '200 mg'], frequencies: ['Weekly', 'Once only'],
      adult: { dose: '200 mg', frequency: 'Weekly', duration: '1 month', maxDaily: '200 mg', note: 'Up to 3 times a week; total course from the Ganzoni formula (iron deficit).' },
      instructions: '200 mg in 100 mL sodium chloride 0.9% over at least 30 minutes; observe for 30 minutes after. Resuscitation equipment at hand.',
    }],
  },
  {
    name: 'Ferric Carboxymaltose', genericName: 'Ferric Carboxymaltose', categories: ['vitamins'],
    aliases: ['Ferinject'],
    // CHECK: availability and cost in Nigeria; useful for pre-operative iron-deficiency anaemia.
    instructions: 'Given as an IV infusion in hospital; you are watched for 30 minutes afterwards for an allergic reaction. May lower blood phosphate.',
    routes: [{
      route: 'intravenous', options: ['500 mg', '1000 mg'],
      adult: { dose: '1000 mg', frequency: 'Once only', duration: '1 day', maxDaily: '1000 mg', note: 'Max 20 mg/kg per dose; a second dose at least 7 days later if needed.' },
      instructions: 'Dilute in sodium chloride 0.9% and infuse over at least 15 minutes; observe for 30 minutes after.',
    }],
  },
  {
    name: 'Zinc Sulphate', genericName: 'Zinc Sulfate', categories: ['vitamins', 'antidiarrheals'],
    aliases: ['Zinc', 'Zinc Sulfate', 'Zinc Dispersible'],
    instructions: 'Take with or after food to avoid nausea; dispersible tablets dissolve in a little clean water or breast milk. Leave 2 hours between zinc and iron, ciprofloxacin or doxycycline.',
    renal: 'Avoid high doses in kidney failure (zinc accumulates).',
    routes: [{
      route: 'oral', options: ['20 mg (elemental zinc)', '125 mg (45 mg zinc)', '220 mg (50 mg zinc)'], frequencies: ['Once daily', '12 hourly', '8 hourly'],
      adult: { dose: '220 mg', frequency: 'Once daily', duration: '2 weeks', maxDaily: '660 mg', note: 'Zinc deficiency or poor wound healing with low zinc: 220 mg 1–3 times a day.' },
      child: { bands: [{ minMonths: 1, maxMonths: 6, dose: '10 mg (elemental zinc)' }, { minMonths: 6, maxMonths: 192, dose: '20 mg (elemental zinc)' }], frequency: 'Once daily', duration: '10 days' },
      byCategory: {
        antidiarrheals: {
          child: { bands: [{ minMonths: 1, maxMonths: 6, dose: '10 mg (elemental zinc)' }, { minMonths: 6, maxMonths: 192, dose: '20 mg (elemental zinc)' }], frequency: 'Once daily', duration: '10 days', note: 'WHO/UNICEF: with ORS for every child with diarrhoea, for 10–14 days.' },
          instructions: 'Give once a day for 10–14 days, even after the diarrhoea stops. Dissolve the tablet in a little clean water or breast milk.',
        },
      },
    }],
  },
  {
    name: 'Calcium Carbonate', genericName: 'Calcium Carbonate', categories: ['vitamins'],
    aliases: ['Calcium', 'Calcichew'],
    instructions: 'Chew or swallow with food. ' + CALCIUM_SPACING + ' Can cause constipation.',
    renal: 'Monitor calcium in kidney disease (risk of high calcium). As a phosphate binder, take with meals.',
    routes: [{
      route: 'oral', options: ['500 mg', '1.25 g (500 mg calcium)', '1.5 g (600 mg calcium)'], frequencies: ['12 hourly', 'Once daily', '8 hourly'],
      adult: { dose: '1.25 g', frequency: '12 hourly', duration: '3 months', maxDaily: '2.5 g' },
    }],
  },
  {
    name: 'Calcium and Vitamin D3', genericName: 'Calcium Carbonate with Colecalciferol', categories: ['vitamins'],
    aliases: ['Calcichew D3', 'Adcal-D3', 'Calcium with Vitamin D'],
    instructions: 'Chew or swallow with food. ' + CALCIUM_SPACING,
    renal: 'Monitor calcium in kidney disease.',
    routes: [{ route: 'oral', options: ['1 tablet'], adult: { dose: '1 tablet', frequency: '12 hourly', duration: 'Ongoing', note: 'Usual tablet: 500–600 mg calcium with 400 units vitamin D3; with bisphosphonates or steroids.' } }],
  },
  {
    name: 'Calcium Gluconate', genericName: 'Calcium Gluconate', categories: ['vitamins', 'others'],
    aliases: ['Calcium Gluconate 10%'],
    instructions: 'Tablets: take with food. ' + CALCIUM_SPACING,
    renal: 'Monitor calcium; reduce in kidney failure.',
    routes: [
      {
        route: 'intravenous', options: ['10 mL of 10%', '20 mL of 10%', '30 mL of 10%'], frequencies: ['Once only', '8 hourly'],
        adult: { dose: '10 mL of 10%', frequency: 'Once only', duration: '1 day', note: 'Acute hypocalcaemia: 10–20 mL of 10% over 10 minutes, then infusion. Hyperkalaemia with ECG changes: 30 mL of 10% (repeat if ECG unchanged). Magnesium toxicity: 10 mL of 10%.' },
        // CHECK: BNFc acute hypocalcaemia 0.11 mmol/kg = 0.5 mL/kg of 10% (max 20 mL).
        child: { weight: { unit: 'mL', perKg: 0.5, maxPerDose: 20, round: 0.5 }, frequency: 'Once only', duration: '1 day', note: 'Of calcium gluconate 10%, over 5–10 minutes with ECG monitoring.' },
        instructions: 'Slow IV over 5–10 minutes with ECG monitoring. Never mix with bicarbonate or phosphate. Leaking into the tissues causes burns.',
      },
      { route: 'oral', options: ['500 mg', '1 g'], adult: { dose: '1 g', frequency: '8 hourly', duration: '1 month', maxDaily: '3 g' } },
    ],
  },
  {
    name: 'Magnesium Sulphate', genericName: 'Magnesium Sulfate', categories: ['vitamins', 'others', 'anticonvulsants'],
    aliases: ['Magnesium Sulfate', 'MgSO4'],
    instructions: 'Given in hospital. Breathing, knee reflexes and urine output are checked; calcium gluconate is kept ready as the antidote.',
    renal: 'eGFR under 30 or low urine output: reduce the dose and monitor magnesium levels (it accumulates).',
    routes: [
      {
        route: 'intravenous', options: ['2 g', '4 g', '5 g'], frequencies: ['Once only', '6 hourly'],
        adult: { dose: '2 g', frequency: 'Once only', duration: '1 day', note: 'Hypomagnesaemia: 2 g (8 mmol) over 10–20 minutes, then up to 20 g (80 mmol) over 24 hours by infusion. Acute severe asthma: 2 g over 20 minutes.' },
        instructions: 'Dilute and infuse; not faster than 150 mg a minute except in eclampsia.',
        byCategory: {
          anticonvulsants: {
            // CHECK: Zuspan regimen as used locally (WHO / Nigeria STG), and maintenance by IV infusion vs Pritchard IM.
            adult: { dose: '4 g', frequency: 'Once only', duration: '1 day', note: 'Eclampsia / severe pre-eclampsia (Zuspan): 4 g IV over 15–20 minutes, then 1 g an hour by infusion for 24 hours after delivery or the last fit. Further fit: 2 g IV over 5 minutes.' },
            instructions: 'Hourly checks: knee reflexes present, breathing over 16 a minute, urine over 30 mL an hour. Stop the infusion and give calcium gluconate 10 mL of 10% if breathing slows.',
          },
        },
      },
      {
        route: 'intramuscular', options: ['1 g', '5 g'], frequencies: ['6 hourly', '4 hourly'],
        adult: { dose: '1 g', frequency: '6 hourly', duration: '1 day', note: 'Hypomagnesaemia: 1 g every 6 hours for 4 doses.' },
        instructions: 'Deep IM injection (50% solution); painful: may be mixed with lidocaine.',
        byCategory: {
          anticonvulsants: {
            // CHECK: Pritchard regimen as used locally (Nigeria STG).
            adult: { dose: '5 g', frequency: '4 hourly', duration: '1 day', note: 'Eclampsia (Pritchard): 4 g IV over 15–20 minutes plus 10 g IM (5 g into each buttock), then 5 g IM every 4 hours into alternate buttocks for 24 hours after delivery or the last fit.' },
            instructions: 'Deep IM into alternate buttocks, 50% solution with 1 mL 2% lidocaine. Before each dose: knee reflexes present, breathing over 16 a minute, urine over 100 mL in the last 4 hours.',
          },
        },
      },
    ],
  },
  {
    name: 'Multivitamin', genericName: 'Multivitamins', categories: ['vitamins'],
    aliases: ['Multivitamins', 'Multivite'],
    instructions: 'Take once a day with food.',
    maxDaily: 'Up to 2 tablets a day',
    routes: [{
      route: 'oral', options: ['1 tablet', '5 mL syrup'], frequencies: ['Once daily', '12 hourly'],
      adult: { dose: '1 tablet', frequency: 'Once daily', duration: '1 month' },
      child: { bands: [{ minMonths: 12, maxMonths: 144, dose: '5 mL syrup' }, { minMonths: 144, maxMonths: 192, dose: '1 tablet' }], frequency: 'Once daily', duration: '1 month' },
    }],
  },
];
