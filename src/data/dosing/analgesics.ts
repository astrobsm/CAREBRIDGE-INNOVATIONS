/**
 * Analgesics, antipyretics and NSAIDs (categories: analgesics, antipyretics,
 * antiinflammatories; aspirin also anticoagulants).
 *
 * Sources: BNF 89–90 (Analgesics; NSAIDs; Opioids), BNFc 2025–26 (Pain),
 * WHO Model List 2023 (section 2), Nigeria Standard Treatment Guidelines
 * (pain management), MHRA advice on codeine and tramadol in children.
 */
import type { DrugRecord } from './types';

const NSAID_INSTRUCTIONS = 'Take with or after food or milk. Stop and get advice for black stools, stomach pain or vomiting blood. Avoid if an NSAID has ever made your asthma worse. Do not take two anti-inflammatory painkillers together.';
const NSAID_RENAL = 'Avoid if eGFR is under 30; use the lowest dose for the shortest time if under 60 (can worsen kidney function).';
const NSAID_ELDERLY = 'Lowest dose for the shortest time; give a PPI with it; watch kidneys, blood pressure and for bleeding.';
const OPIOID_INSTRUCTIONS = 'Can cause drowsiness: do not drive or drink alcohol. Take a laxative while on it to prevent constipation. Can be habit-forming: take only as prescribed.';
const TOPICAL_NSAID = 'Rub gently into the painful area and wash your hands after. Not on broken skin, near the eyes or under a tight bandage; avoid strong sunlight on the area. Do not use if aspirin or another NSAID has caused asthma.';

export const ANALGESIC_DRUGS: DrugRecord[] = [
  {
    name: 'Paracetamol', genericName: 'Acetaminophen', categories: ['analgesics', 'antipyretics'],
    aliases: ['Acetaminophen', 'Panadol', 'Emzor Paracetamol'],
    instructions: 'Leave at least 4 hours between doses; no more than 4 doses in 24 hours. Can be taken with or without food. Do not take other medicines that contain paracetamol (many cold and pain remedies do).',
    hepatic: 'Liver disease, heavy alcohol use, malnutrition or weight under 50 kg: no more than 3 g a day (or 15 mg/kg a dose).',
    maxDaily: '4 g (75 mg/kg/day in children)',
    routes: [
      {
        route: 'oral', options: ['500 mg', '1 g', '120 mg/5 mL', '250 mg/5 mL'], frequencies: ['6 hourly', '8 hourly', 'PRN'],
        adult: { dose: '1 g', frequency: '6 hourly', duration: '5 days', maxDaily: '4 g' },
        child: {
          weight: { unit: 'mg', perKg: 15, maxPerDose: 1000, maxPerKgPerDay: 75, maxPerDay: 4000, round: 25 },
          bands: [
            { minMonths: 1, maxMonths: 3, dose: '30 mg', frequency: '8 hourly' },
            { minMonths: 3, maxMonths: 6, dose: '60 mg' },
            { minMonths: 6, maxMonths: 24, dose: '120 mg' },
            { minMonths: 24, maxMonths: 48, dose: '180 mg' },
            { minMonths: 48, maxMonths: 72, dose: '240 mg' },
            { minMonths: 72, maxMonths: 96, dose: '250 mg' },
            { minMonths: 96, maxMonths: 120, dose: '375 mg' },
            { minMonths: 120, maxMonths: 144, dose: '500 mg' },
            // Owner confirmed 21 Dec 2026: BNFc gives 480–750 mg for 12–15 years; the lower practical dose is used here.
            { minMonths: 144, maxMonths: 192, dose: '500 mg' },
          ],
          frequency: '6 hourly', duration: '3 days',
        },
      },
      {
        route: 'intravenous', frequencies: ['6 hourly', '8 hourly'],
        adult: {
          dose: '1 g', frequency: '6 hourly', duration: '3 days', maxDaily: '4 g',
          weight: [
            { unit: 'mg', perKg: 15, maxPerDose: 1000, maxPerKgPerDay: 60, maxPerDay: 3000, round: 50, maxKg: 50 },
            { unit: 'mg', perKg: 15, maxPerDose: 1000, maxPerDay: 4000, round: 50, minKg: 50 },
          ],
          note: 'Under 50 kg: 15 mg/kg, max 60 mg/kg a day.',
        },
        child: {
          weight: [
            { unit: 'mg', perKg: 10, maxPerKgPerDay: 30, maxPerDose: 100, round: 5, maxKg: 10 },
            { unit: 'mg', perKg: 15, maxPerKgPerDay: 60, maxPerDose: 1000, maxPerDay: 3000, round: 25, minKg: 10 },
          ],
          frequency: '6 hourly', note: 'Infuse over 15 minutes.',
        },
        instructions: 'Infuse over 15 minutes. Leave at least 4 hours between doses. Check that no paracetamol has been given by mouth or rectum in the last 4 hours.',
      },
      {
        route: 'rectal', frequencies: ['6 hourly', '8 hourly'],
        adult: { dose: '1 g', frequency: '6 hourly', maxDaily: '4 g' },
        child: {
          bands: [
            { minMonths: 3, maxMonths: 12, dose: '125 mg' },
            { minMonths: 12, maxMonths: 60, dose: '250 mg' },
            // Owner confirmed 21 Dec 2026: BNFc gives 250–500 mg for 5–11 years; 250 mg up to 10 years keeps 4 doses within 75 mg/kg/day.
            { minMonths: 60, maxMonths: 120, dose: '250 mg' },
            { minMonths: 120, maxMonths: 192, dose: '500 mg' },
          ],
          frequency: '6 hourly', note: 'Suppository strengths: 125 mg, 250 mg, 500 mg.',
        },
        instructions: 'Unwrap and push the suppository gently into the back passage; lie still for a few minutes. Leave at least 4 hours between doses; no more than 4 doses in 24 hours.',
      },
    ],
  },
  {
    name: 'Ibuprofen', genericName: 'Ibuprofen', categories: ['analgesics', 'antipyretics', 'antiinflammatories'],
    aliases: ['Brufen', 'Nurofen'],
    instructions: NSAID_INSTRUCTIONS, renal: NSAID_RENAL, elderly: NSAID_ELDERLY,
    routes: [
      {
        route: 'oral', options: ['200 mg', '400 mg', '600 mg', '100 mg/5 mL'], frequencies: ['8 hourly', '6 hourly', 'PRN'],
        adult: { dose: '400 mg', frequency: '8 hourly', duration: '5 days', maxDaily: '2.4 g' },
        child: {
          weight: { unit: 'mg', perKg: 10, maxPerDose: 400, maxPerKgPerDay: 30, maxPerDay: 2400, round: 10 },
          bands: [
            { minMonths: 3, maxMonths: 12, dose: '50 mg' },
            { minMonths: 12, maxMonths: 48, dose: '100 mg' },
            { minMonths: 48, maxMonths: 84, dose: '150 mg' },
            { minMonths: 84, maxMonths: 120, dose: '200 mg' },
            { minMonths: 120, maxMonths: 144, dose: '300 mg' },
            { minMonths: 144, maxMonths: 192, dose: '400 mg' },
          ],
          frequency: '8 hourly', duration: '3 days',
          minAgeMonths: 3, avoidReason: 'Not for babies under 3 months (or under 5 kg).',
        },
      },
    ],
  },
  {
    name: 'Diclofenac', genericName: 'Diclofenac Sodium', categories: ['analgesics', 'antiinflammatories'],
    aliases: ['Voltaren', 'Cataflam', 'Diclofenac Potassium'],
    instructions: NSAID_INSTRUCTIONS + ' Swallow enteric-coated tablets whole.', renal: NSAID_RENAL, elderly: NSAID_ELDERLY,
    routes: [
      {
        route: 'oral', options: ['25 mg', '50 mg', '75 mg SR', '100 mg SR'], frequencies: ['8 hourly', '12 hourly'],
        adult: { dose: '50 mg', frequency: '8 hourly', duration: '5 days', maxDaily: '150 mg', note: 'Avoid in heart failure, ischaemic heart disease, stroke or peripheral arterial disease.' },
        child: {
          weight: { unit: 'mg', perKg: 1, maxPerDose: 50, maxPerKgPerDay: 3, maxPerDay: 150, round: 5 },
          frequency: '8 hourly', duration: '3 days', minAgeMonths: 6, avoidReason: 'Not under 6 months.',
        },
      },
      {
        route: 'intramuscular', frequencies: ['12 hourly', 'Once daily'],
        adult: { dose: '75 mg', frequency: '12 hourly', duration: '2 days', maxDaily: '150 mg', note: 'Injection for no more than 2 days, then by mouth.' },
        child: { avoid: true, avoidReason: 'Diclofenac injection is not licensed for children: use oral or rectal.' },
        instructions: 'Deep injection into the upper outer buttock. For no more than 2 days; then switch to tablets.',
      },
      {
        route: 'rectal', options: ['12.5 mg', '25 mg', '50 mg', '100 mg'], frequencies: ['12 hourly', 'Once daily', '8 hourly'],
        adult: { dose: '100 mg', frequency: 'Once daily', duration: '3 days', maxDaily: '150 mg' },
        child: {
          weight: { unit: 'mg', perKg: 1, maxPerDose: 75, maxPerKgPerDay: 3, maxPerDay: 150, round: 12.5 },
          frequency: '12 hourly', minAgeMonths: 72, avoidReason: 'Suppositories are for children 6 years and over.',
        },
        instructions: 'Push the suppository gently into the back passage. Do not use with diclofenac tablets beyond the total daily maximum (150 mg).',
      },
    ],
  },
  {
    name: 'Aceclofenac', genericName: 'Aceclofenac', categories: ['analgesics', 'antiinflammatories'],
    aliases: ['Airtal'],
    instructions: NSAID_INSTRUCTIONS, renal: NSAID_RENAL, elderly: NSAID_ELDERLY,
    routes: [{ route: 'oral', adult: { dose: '100 mg', frequency: '12 hourly', duration: '5 days', maxDaily: '200 mg' }, child: { avoid: true, avoidReason: 'Not for children.' } }],
  },
  {
    name: 'Naproxen', genericName: 'Naproxen', categories: ['analgesics', 'antiinflammatories'],
    instructions: NSAID_INSTRUCTIONS, renal: NSAID_RENAL, elderly: NSAID_ELDERLY,
    routes: [{
      route: 'oral', options: ['250 mg', '500 mg'], frequencies: ['12 hourly', '8 hourly'],
      adult: { dose: '500 mg', frequency: '12 hourly', duration: '5 days', maxDaily: '1 g', note: 'Acute gout: 750 mg, then 250 mg 8 hourly.' },
      child: { weight: { unit: 'mg', perKg: 5, maxPerDose: 500, maxPerDay: 1000, round: 25 }, frequency: '12 hourly', minAgeMonths: 24, avoidReason: 'Not under 2 years.' },
    }],
  },
  {
    name: 'Mefenamic Acid', genericName: 'Mefenamic Acid', categories: ['analgesics', 'antiinflammatories'],
    aliases: ['Ponstan'],
    instructions: NSAID_INSTRUCTIONS + ' Stop if diarrhoea or a rash develops.', renal: NSAID_RENAL, elderly: NSAID_ELDERLY,
    routes: [{
      route: 'oral', adult: { dose: '500 mg', frequency: '8 hourly', duration: '5 days', maxDaily: '1.5 g' },
      child: { bands: [{ minMonths: 144, maxMonths: 192, dose: '500 mg' }], frequency: '8 hourly', minAgeMonths: 144, avoidReason: 'Not under 12 years.' },
    }],
  },
  {
    name: 'Piroxicam', genericName: 'Piroxicam', categories: ['analgesics', 'antiinflammatories'],
    aliases: ['Feldene'],
    instructions: NSAID_INSTRUCTIONS, renal: NSAID_RENAL, elderly: 'Avoid if possible (high risk of stomach bleeding); if used, lowest dose with a PPI.',
    routes: [
      { route: 'oral', options: ['10 mg', '20 mg'], adult: { dose: '20 mg', frequency: 'Once daily', duration: '7 days', maxDaily: '20 mg', note: 'Second-line: higher risk of stomach bleeding and skin reactions than other NSAIDs.' }, child: { avoid: true, avoidReason: 'Not for children under 16 in this list.' } },
      { route: 'intramuscular', adult: { dose: '20 mg', frequency: 'Once daily', duration: '2 days', maxDaily: '20 mg' }, child: { avoid: true, avoidReason: 'Not for children.' }, instructions: 'Deep injection into the buttock; for 1–2 days only, then tablets.' },
    ],
  },
  {
    name: 'Meloxicam', genericName: 'Meloxicam', categories: ['analgesics', 'antiinflammatories'],
    instructions: NSAID_INSTRUCTIONS, renal: NSAID_RENAL, elderly: NSAID_ELDERLY,
    routes: [{ route: 'oral', options: ['7.5 mg', '15 mg'], adult: { dose: '15 mg', frequency: 'Once daily', duration: '7 days', maxDaily: '15 mg', note: 'Osteoarthritis: 7.5 mg a day.' }, child: { avoid: true, avoidReason: 'Not for children under 16 in this list.' } }],
  },
  {
    name: 'Celecoxib', genericName: 'Celecoxib', categories: ['analgesics', 'antiinflammatories'],
    aliases: ['Celebrex'],
    instructions: 'Take with or after food. Do not take if you are allergic to sulfonamide ("sulfa") medicines. Stop and get advice for chest pain, breathlessness or a rash.',
    renal: NSAID_RENAL, elderly: NSAID_ELDERLY,
    routes: [{ route: 'oral', options: ['100 mg', '200 mg'], frequencies: ['Once daily', '12 hourly'], adult: { dose: '200 mg', frequency: 'Once daily', duration: '7 days', maxDaily: '400 mg', note: 'Avoid in ischaemic heart disease, stroke or heart failure.' }, child: { avoid: true, avoidReason: 'Not for children.' } }],
  },
  {
    name: 'Etoricoxib', genericName: 'Etoricoxib', categories: ['analgesics', 'antiinflammatories'],
    aliases: ['Arcoxia'],
    instructions: 'Take with or without food, once a day. Have your blood pressure checked: it can raise it. Stop and get advice for chest pain or breathlessness.',
    renal: 'Avoid if eGFR is under 30.', elderly: NSAID_ELDERLY,
    routes: [{ route: 'oral', options: ['60 mg', '90 mg', '120 mg'], adult: { dose: '90 mg', frequency: 'Once daily', duration: '7 days', maxDaily: '120 mg', note: 'Acute gout 120 mg a day for up to 8 days; osteoarthritis 30–60 mg.' }, child: { avoid: true, avoidReason: 'Not for children.' } }],
  },
  {
    name: 'Ketorolac', genericName: 'Ketorolac Trometamol', categories: ['analgesics', 'antiinflammatories'],
    aliases: ['Toradol'],
    instructions: 'Short-term only (injection up to 2 days; tablets up to 5 days in all). Take tablets with food.',
    renal: 'Avoid if eGFR is under 30 or the patient is dehydrated or bleeding.', elderly: 'Max 60 mg a day by injection; avoid if possible.',
    routes: [
      {
        route: 'intravenous', frequencies: ['6 hourly', '8 hourly'],
        adult: { dose: '30 mg', frequency: '6 hourly', duration: '2 days', maxDaily: '90 mg', note: 'Under 50 kg or 65 and over: 15 mg a dose, max 60 mg a day. Give a test dose of 10 mg first.' },
        child: { weight: { unit: 'mg', perKg: 0.5, maxPerDose: 15, maxPerDay: 60, round: 1 }, frequency: '6 hourly', duration: '2 days', minAgeMonths: 6, avoidReason: 'Not under 6 months.' },
        instructions: 'Slow IV injection over at least 15 seconds. No more than 2 days, then switch to tablets.',
      },
      {
        route: 'intramuscular', frequencies: ['6 hourly', '8 hourly'],
        adult: { dose: '30 mg', frequency: '6 hourly', duration: '2 days', maxDaily: '90 mg' },
        child: { weight: { unit: 'mg', perKg: 0.5, maxPerDose: 15, maxPerDay: 60, round: 1 }, frequency: '6 hourly', duration: '2 days', minAgeMonths: 6, avoidReason: 'Not under 6 months.' },
      },
      {
        route: 'oral', adult: { dose: '10 mg', frequency: '6 hourly', duration: '5 days', maxDaily: '40 mg', note: 'Only to continue injection; total course (injection plus tablets) no more than 5 days.' },
        child: { avoid: true, avoidReason: 'Tablets are not for children under 16.' },
      },
    ],
  },
  {
    name: 'Aspirin', genericName: 'Acetylsalicylic Acid', categories: ['analgesics', 'antipyretics', 'anticoagulants'],
    aliases: ['Acetylsalicylic Acid', 'Asprin', 'Cardioprin'],
    instructions: 'Take with or after food. Swallow enteric-coated tablets whole; dispersible tablets in water.',
    renal: 'Avoid analgesic doses if eGFR is under 10; the 75 mg antiplatelet dose can continue.', elderly: 'Higher bleeding risk: consider a PPI.',
    routes: [{
      route: 'oral', options: ['75 mg', '150 mg', '300 mg', '600 mg'], frequencies: ['6 hourly', 'Once daily'],
      adult: { dose: '300 mg', frequency: '6 hourly', duration: '3 days', maxDaily: '4 g', note: 'Pain or fever: 300–900 mg every 4–6 hours.' },
      child: { avoid: true, avoidReason: "Not for children under 16 (risk of Reye's syndrome), except on specialist advice (e.g. Kawasaki disease)." },
      byCategory: {
        anticoagulants: {
          adult: { dose: '75 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '300 mg', note: 'Acute coronary syndrome or stroke: 300 mg loading dose, then 75 mg daily.' },
          instructions: 'Take once a day with or after food. Do not stop without asking your doctor (before surgery the surgeon will say when). Tell dentists you take it.',
        },
      },
    }],
  },
  {
    name: 'Tramadol', genericName: 'Tramadol Hydrochloride', categories: ['analgesics'],
    aliases: ['Tramal', 'Tramadol HCl'],
    instructions: OPIOID_INSTRUCTIONS + ' Can cause fits in people with epilepsy; avoid with antidepressants unless your doctor agrees.',
    renal: 'eGFR under 30: 12 hourly, max 200 mg a day; avoid if under 10.', elderly: 'Over 75: max 300 mg a day.', hepatic: 'Severe liver disease: 12 hourly.',
    routes: [
      {
        route: 'oral', options: ['50 mg', '100 mg', '100 mg SR'], frequencies: ['6 hourly', '8 hourly', '12 hourly', 'PRN'],
        adult: { dose: '50 mg', frequency: '6 hourly', duration: '5 days', maxDaily: '400 mg' },
        child: { bands: [{ minMonths: 144, maxMonths: 192, dose: '50 mg' }], frequency: '6 hourly', minAgeMonths: 144, avoidReason: 'Not for children under 12 (MHRA); never after tonsillectomy in under 18s.' },
      },
      {
        route: 'intravenous', frequencies: ['6 hourly', '8 hourly'],
        adult: { dose: '50 mg', frequency: '6 hourly', duration: '2 days', maxDaily: '400 mg', note: 'Initially 100 mg, then 50–100 mg every 4–6 hours.' },
        child: { bands: [{ minMonths: 144, maxMonths: 192, dose: '50 mg' }], frequency: '6 hourly', minAgeMonths: 144, avoidReason: 'Not for children under 12.' },
        instructions: 'Slow IV injection over 2–3 minutes or by infusion.',
      },
      {
        route: 'intramuscular', adult: { dose: '50 mg', frequency: '6 hourly', duration: '2 days', maxDaily: '400 mg' },
        child: { bands: [{ minMonths: 144, maxMonths: 192, dose: '50 mg' }], frequency: '6 hourly', minAgeMonths: 144, avoidReason: 'Not for children under 12.' },
      },
    ],
  },
  {
    name: 'Morphine', genericName: 'Morphine Sulphate', categories: ['analgesics'],
    aliases: ['Morphine Sulfate', 'Oramorph', 'MST'],
    instructions: OPIOID_INSTRUCTIONS + ' Controlled drug: keep it locked away from children.',
    renal: 'Reduce the dose and lengthen the interval if eGFR is under 30; avoid regular dosing if under 15 (metabolites accumulate).',
    elderly: 'Start at half the dose; watch for confusion, drowsiness and slow breathing.', hepatic: 'Avoid or reduce in severe liver disease.',
    maxDaily: 'Titrate to pain (no fixed maximum)',
    routes: [
      {
        route: 'oral', options: ['5 mg', '10 mg', '20 mg', '10 mg/5 mL', '10 mg MR', '30 mg MR'], frequencies: ['4 hourly', 'PRN', '12 hourly'],
        adult: { dose: '10 mg', frequency: '4 hourly', duration: '3 days', note: 'Opioid-naive: 5–10 mg every 4 hours; modified-release (MST) is 12 hourly.' },
        child: { weight: { unit: 'mg', perKg: 0.2, maxPerDose: 10, round: 0.5 }, frequency: '4 hourly', minAgeMonths: 12, avoidReason: 'Under 1 year: specialist dosing only (BNFc).' },
      },
      {
        route: 'intravenous', options: ['1 mg', '2.5 mg', '5 mg'], frequencies: ['4 hourly', 'PRN'],
        adult: { dose: '2.5 mg', frequency: '4 hourly', duration: '2 days', note: 'Titrate 1–2.5 mg every 5 minutes to effect; monitor breathing and sedation.' },
        // Owner confirmed 21 Dec 2026: BNFc IV 1–11 years 100–200 micrograms/kg; the lower end is used, capped at 5 mg.
        child: { weight: { unit: 'mg', perKg: 0.1, maxPerDose: 5, round: 0.1 }, frequency: '4 hourly', minAgeMonths: 12, avoidReason: 'Under 1 year: specialist dosing only (BNFc).', note: 'Slow IV over at least 5 minutes; monitor breathing and sedation.' },
        instructions: 'Slow IV injection, titrated to pain. Watch breathing rate and sedation; naloxone must be available.',
      },
      {
        route: 'subcutaneous', options: ['2.5 mg', '5 mg', '10 mg'], frequencies: ['4 hourly', 'PRN'],
        adult: { dose: '5 mg', frequency: '4 hourly', duration: '3 days' },
        child: { weight: { unit: 'mg', perKg: 0.1, maxPerDose: 5, round: 0.1 }, frequency: '4 hourly', minAgeMonths: 12, avoidReason: 'Under 1 year: specialist dosing only (BNFc).' },
      },
      {
        route: 'intramuscular', adult: { dose: '10 mg', frequency: '4 hourly', duration: '2 days' },
        child: { weight: { unit: 'mg', perKg: 0.1, maxPerDose: 5, round: 0.1 }, frequency: '4 hourly', minAgeMonths: 12, avoidReason: 'Under 1 year: specialist dosing only (BNFc).' },
      },
    ],
  },
  {
    name: 'Pentazocine', genericName: 'Pentazocine', categories: ['analgesics'],
    aliases: ['Fortwin', 'Talwin'],
    instructions: OPIOID_INSTRUCTIONS + ' Can cause hallucinations; avoid if you are on other opioids (it can bring on withdrawal).',
    renal: 'Reduce the dose if eGFR is under 30.', elderly: 'Avoid if possible (confusion, hallucinations).',
    routes: [
      {
        route: 'intramuscular', options: ['30 mg', '60 mg'], frequencies: ['4 hourly', '6 hourly', 'PRN'],
        adult: { dose: '30 mg', frequency: '6 hourly', duration: '2 days', maxDaily: '360 mg', note: 'Avoid in myocardial infarction and raised intracranial pressure.' },
        // Owner confirmed 21 Dec 2026: no current BNFc entry (withdrawn in the UK); children's dosing left to the prescriber.
      },
      { route: 'intravenous', adult: { dose: '30 mg', frequency: '6 hourly', duration: '2 days', maxDaily: '360 mg' } },
      { route: 'oral', adult: { dose: '50 mg', frequency: '6 hourly', duration: '3 days', maxDaily: '600 mg' } },
    ],
  },
  {
    name: 'Pethidine', genericName: 'Pethidine Hydrochloride', categories: ['analgesics'],
    aliases: ['Meperidine'],
    instructions: OPIOID_INSTRUCTIONS,
    renal: 'Avoid if eGFR is under 30 (norpethidine accumulates and causes fits).', elderly: 'Avoid if possible; use morphine instead.',
    routes: [
      { route: 'intramuscular', options: ['50 mg', '100 mg'], adult: { dose: '50 mg', frequency: '4 hourly', duration: '2 days', maxDaily: '600 mg', note: 'Short-term only; not for chronic pain or sickle cell crisis maintenance.' } },
      { route: 'intravenous', adult: { dose: '25 mg', frequency: '4 hourly', duration: '2 days', maxDaily: '600 mg' } },
    ],
  },
  {
    name: 'Codeine Phosphate', genericName: 'Codeine Phosphate', categories: ['analgesics', 'antidiarrheals'],
    aliases: ['Codeine'],
    instructions: OPIOID_INSTRUCTIONS,
    renal: 'Reduce the dose if eGFR is under 30.', elderly: 'Start at 15 mg; watch for constipation and confusion.',
    routes: [{
      route: 'oral', options: ['15 mg', '30 mg', '60 mg'], frequencies: ['6 hourly', 'PRN'],
      adult: { dose: '30 mg', frequency: '6 hourly', duration: '3 days', maxDaily: '240 mg' },
      child: { bands: [{ minMonths: 144, maxMonths: 192, dose: '30 mg' }], frequency: '6 hourly', minAgeMonths: 144, avoidReason: 'Contraindicated under 12 years and after tonsillectomy or adenoidectomy in under 18s (MHRA).' },
      byCategory: { antidiarrheals: { adult: { dose: '30 mg', frequency: '8 hourly', duration: '3 days', maxDaily: '240 mg' } } },
    }],
  },
  {
    name: 'Dihydrocodeine', genericName: 'Dihydrocodeine Tartrate', categories: ['analgesics'],
    aliases: ['DF118'],
    instructions: OPIOID_INSTRUCTIONS + ' Take with or after food.',
    renal: 'Reduce the dose if eGFR is under 30.', elderly: 'Start low.',
    routes: [{ route: 'oral', adult: { dose: '30 mg', frequency: '6 hourly', duration: '3 days', maxDaily: '240 mg' }, child: { bands: [{ minMonths: 144, maxMonths: 192, dose: '30 mg' }], frequency: '6 hourly', minAgeMonths: 144, avoidReason: 'Not under 12 years.' } }],
  },
  {
    name: 'Fentanyl', genericName: 'Fentanyl', categories: ['analgesics'],
    aliases: ['Durogesic'],
    instructions: OPIOID_INSTRUCTIONS,
    elderly: 'Lower doses; watch breathing.', maxDaily: 'Titrate',
    routes: [
      {
        route: 'intravenous', options: ['25 micrograms', '50 micrograms', '100 micrograms'], frequencies: ['PRN', 'Once only'],
        adult: { dose: '50 micrograms', frequency: 'PRN', note: 'Theatre / HDU only: titrate 25–50 micrograms; monitor breathing.' },
        child: { weight: { unit: 'microgram', perKg: 1, maxPerDose: 50, round: 5 }, frequency: 'PRN', minAgeMonths: 1, avoidReason: 'Newborns: specialist (neonatal) dosing only.', note: 'Theatre / HDU only, with monitoring.' },
        instructions: 'Given by the anaesthetist or HDU nurse with breathing monitored; naloxone at hand.',
      },
      {
        route: 'transdermal', options: ['12 micrograms/hour', '25 micrograms/hour', '50 micrograms/hour'], frequencies: ['Once only'],
        adult: { dose: '12 micrograms/hour patch', frequency: 'Once only', duration: '3 days', note: 'Not for acute or post-operative pain, or opioid-naive patients. Change the patch every 72 hours.' },
        child: { avoid: true, avoidReason: 'Patches are specialist-only in children.' },
        instructions: 'Stick on clean, dry, hairless skin of the chest or upper arm; change every 72 hours to a new place. Keep away from heat (hot water bottles, sun). Fold used patches in half and return them.',
      },
    ],
  },
  // ── Batch 1 (Dec 2026): from the formulary's medicines with no dosing. Owner review: docs/dosing-review/batch-1.md
  {
    name: 'Oxycodone', genericName: 'Oxycodone Hydrochloride', categories: ['analgesics'],
    aliases: ['OxyNorm'],
    instructions: OPIOID_INSTRUCTIONS + ' These are the immediate-release capsules or liquid; modified-release tablets are dosed 12 hourly and swallowed whole.',
    // Owner confirmed 21 Dec 2026: renal and hepatic wording (conservative, 7 Dec: reduce the starting dose; avoid in severe impairment).
    renal: 'Reduce the starting dose and increase slowly; avoid in severe kidney impairment.',
    hepatic: 'Reduce the starting dose; avoid in moderate to severe liver disease.',
    elderly: 'Start at the lower end and increase slowly.',
    routes: [{
      route: 'oral', options: ['5 mg', '10 mg', '5 mg/5 mL'], frequencies: ['6 hourly', '4 hourly', 'PRN'],
      // No child dose here: BNFc oxycodone doses are for the pain team.
      adult: { dose: '5 mg', frequency: '6 hourly', duration: '3 days', note: 'Opioid-naive: 5 mg every 4–6 hours, adjusted to response. From oral morphine: oxycodone 1 mg ≈ morphine 1.5 mg.' },
    }],
  },
  {
    name: 'Buprenorphine', genericName: 'Buprenorphine', categories: ['analgesics'],
    aliases: ['Temgesic'],
    instructions: OPIOID_INSTRUCTIONS + ' Let the tablet dissolve under the tongue; do not chew or swallow it.',
    hepatic: 'Reduce the dose or avoid in severe liver disease.',
    routes: [{
      route: 'sublingual', options: ['200 micrograms', '400 micrograms'], frequencies: ['8 hourly', '6 hourly'],
      adult: { dose: '200 micrograms', frequency: '8 hourly', duration: '3 days', note: 'Moderate to severe pain: 200–400 micrograms every 6–8 hours. Naloxone only partly reverses it. Patches and opioid-dependence doses are separate.' },
    }],
  },
  {
    name: 'Nalbuphine', genericName: 'Nalbuphine Hydrochloride', categories: ['analgesics'],
    aliases: ['Nubain'],
    instructions: OPIOID_INSTRUCTIONS + ' A mixed agonist–antagonist: it can bring on withdrawal in someone taking a regular strong opioid.',
    routes: (['intravenous', 'intramuscular', 'subcutaneous'] as const).map(route => ({
      route, options: ['10 mg', '20 mg'], frequencies: ['6 hourly', '4 hourly', 'PRN'],
      adult: { dose: '10 mg', frequency: '6 hourly', duration: '2 days', note: '10–20 mg for a 70 kg adult every 3–6 hours, adjusted to response.' },
    })),
  },
  {
    name: 'Tapentadol', genericName: 'Tapentadol', categories: ['analgesics'],
    aliases: ['Palexia'],
    instructions: OPIOID_INSTRUCTIONS + ' Can cause fits or serotonin toxicity with some antidepressants: tell your doctor everything else you take.',
    // Owner confirmed 21 Dec 2026: renal and hepatic wording (conservative, 7 Dec; hepatic starting dose from the SmPC).
    renal: 'Avoid in severe kidney impairment (eGFR under 30).',
    hepatic: 'Moderate liver disease: start 50 mg no more often than every 8 hours; avoid in severe.',
    routes: [{
      route: 'oral', options: ['50 mg', '75 mg', '100 mg'], frequencies: ['6 hourly', '4 hourly'],
      adult: { dose: '50 mg', frequency: '6 hourly', duration: '3 days', maxDaily: '600 mg', note: 'Immediate release: 50–100 mg every 4–6 hours; max 700 mg on the first day, then 600 mg a day. Modified release is dosed 12 hourly.' },
    }],
  },
  {
    name: 'Ketoprofen', genericName: 'Ketoprofen', categories: ['analgesics', 'antiinflammatories'],
    aliases: ['Oruvail', 'Orudis'],
    instructions: NSAID_INSTRUCTIONS, renal: NSAID_RENAL, elderly: NSAID_ELDERLY,
    routes: [
      {
        route: 'oral', options: ['50 mg', '100 mg', '100 mg MR', '200 mg MR'], frequencies: ['8 hourly', '12 hourly', 'Once daily'],
        adult: { dose: '50 mg', frequency: '8 hourly', duration: '5 days', maxDaily: '200 mg', note: '100–200 mg a day in 2–4 divided doses; modified release 100–200 mg once daily.' },
        child: { avoid: true, avoidReason: 'Not licensed for children.' },
      },
      {
        route: 'intramuscular', options: ['50 mg', '100 mg'], frequencies: ['12 hourly', '4 hourly'],
        adult: { dose: '100 mg', frequency: '12 hourly', duration: '3 days', maxDaily: '200 mg', note: '50–100 mg every 4 hours if needed; max 200 mg a day, for no more than 3 days.' },
        child: { avoid: true, avoidReason: 'Not licensed for children.' },
        instructions: 'Deep injection into the upper outer buttock. For no more than 3 days; then switch to tablets.',
      },
    ],
  },
  {
    name: 'Indometacin', genericName: 'Indometacin', categories: ['analgesics', 'antiinflammatories'],
    aliases: ['Indomethacin', 'Indocid'],
    instructions: NSAID_INSTRUCTIONS + ' Can cause headache and dizziness: do not drive if affected.', renal: NSAID_RENAL, elderly: NSAID_ELDERLY,
    routes: [
      {
        route: 'oral', options: ['25 mg', '50 mg', '75 mg MR'], frequencies: ['8 hourly', '12 hourly'],
        adult: { dose: '25 mg', frequency: '8 hourly', duration: '5 days', maxDaily: '200 mg', note: 'Pain and inflammation: 50–200 mg a day in divided doses. Acute gout: 150–200 mg a day in divided doses until the attack settles.' },
      },
      {
        route: 'rectal', options: ['100 mg'], frequencies: ['At night', '12 hourly'],
        adult: { dose: '100 mg', frequency: 'At night', duration: '5 days', maxDaily: '200 mg', note: '100 mg at night, repeated in the morning if needed; max 150–200 mg a day by mouth and rectum together.' },
        instructions: 'Push the suppository gently into the back passage at bedtime.',
      },
    ],
  },
  {
    name: 'Dexketoprofen', genericName: 'Dexketoprofen Trometamol', categories: ['analgesics', 'antiinflammatories'],
    aliases: ['Keral', 'Enantyum'],
    instructions: NSAID_INSTRUCTIONS, renal: NSAID_RENAL,
    // Owner confirmed 21 Dec 2026: renal and hepatic wording (conservative, 7 Dec), and the 50 mg a day starting limit for older people and mild–moderate liver disease (SmPC).
    elderly: 'By mouth, start at no more than 50 mg a day. ' + NSAID_ELDERLY,
    hepatic: 'Mild to moderate: max 50 mg a day by mouth; avoid in severe.',
    routes: [
      {
        route: 'oral', options: ['12.5 mg', '25 mg'], frequencies: ['8 hourly', '6 hourly'],
        adult: { dose: '25 mg', frequency: '8 hourly', duration: '5 days', maxDaily: '75 mg', note: '12.5 mg every 4–6 hours or 25 mg every 8 hours; max 75 mg a day.' },
        child: { avoid: true, avoidReason: 'Not licensed for children.' },
      },
      {
        route: 'intravenous', options: ['50 mg'], frequencies: ['8 hourly', '12 hourly'],
        adult: { dose: '50 mg', frequency: '8 hourly', duration: '2 days', maxDaily: '150 mg', note: '50 mg every 8–12 hours (repeat after 6 hours if needed); max 150 mg a day, for no more than 2 days, then by mouth.' },
        child: { avoid: true, avoidReason: 'Not licensed for children.' },
        instructions: 'Slow IV injection over at least 15 seconds, or infusion over 10–30 minutes. For no more than 2 days.',
      },
      {
        route: 'intramuscular', options: ['50 mg'], frequencies: ['8 hourly', '12 hourly'],
        adult: { dose: '50 mg', frequency: '8 hourly', duration: '2 days', maxDaily: '150 mg', note: '50 mg every 8–12 hours; max 150 mg a day, for no more than 2 days, then by mouth.' },
        child: { avoid: true, avoidReason: 'Not licensed for children.' },
        instructions: 'Slow deep injection into the muscle. For no more than 2 days.',
      },
    ],
  },
  {
    name: 'Parecoxib', genericName: 'Parecoxib', categories: ['analgesics', 'antiinflammatories'],
    aliases: ['Dynastat'],
    instructions: 'Given in hospital for pain after an operation, for a short time only. Report black stools, stomach pain or vomiting blood.',
    renal: NSAID_RENAL,
    elderly: 'Under 50 kg: start 20 mg; max 40 mg a day.',
    hepatic: 'Moderate liver disease: halve the dose (max 40 mg a day); avoid in severe.',
    routes: [
      {
        route: 'intravenous', options: ['20 mg', '40 mg'], frequencies: ['12 hourly', '6 hourly'],
        adult: { dose: '40 mg', frequency: '12 hourly', duration: '3 days', maxDaily: '80 mg', note: 'Post-operative pain: 40 mg, then 20–40 mg every 6–12 hours; max 80 mg a day. Little experience beyond 3 days.' },
        child: { avoid: true, avoidReason: 'Not licensed for children.' },
        instructions: 'Rapid IV injection. Not after coronary artery bypass surgery; avoid in ischaemic heart disease, stroke or heart failure.',
      },
      {
        route: 'intramuscular', options: ['20 mg', '40 mg'], frequencies: ['12 hourly', '6 hourly'],
        adult: { dose: '40 mg', frequency: '12 hourly', duration: '3 days', maxDaily: '80 mg', note: 'Post-operative pain: 40 mg, then 20–40 mg every 6–12 hours; max 80 mg a day.' },
        child: { avoid: true, avoidReason: 'Not licensed for children.' },
        instructions: 'Slow deep injection into the muscle. Not after coronary artery bypass surgery.',
      },
    ],
  },
  // ── Batch 2 (Dec 2026): docs/dosing-review/batch-2.md ───────────────────
  {
    name: 'Hydromorphone', genericName: 'Hydromorphone Hydrochloride', categories: ['analgesics'],
    aliases: ['Palladone'],
    instructions: OPIOID_INSTRUCTIONS,
    // Owner confirmed 21 Dec 2026: kidney and liver wording is conservative (BNF: reduce the dose / start low).
    renal: 'Start low and increase slowly; avoid in severe impairment (eGFR under 30).', elderly: 'Start low; watch for drowsiness and slow breathing.', hepatic: 'Reduce the dose; avoid in severe liver disease.',
    routes: [{
      route: 'oral', options: ['1.3 mg', '2.6 mg'], frequencies: ['4 hourly', '6 hourly'],
      adult: { dose: '1.3 mg', frequency: '4 hourly', duration: '3 days', note: 'Immediate-release capsules: 1.3 mg every 4 hours, increased if needed. The formulary lists 2 mg tablets (a different strength): check what is stocked. Injection doses are not entered.' },
    }],
  },
  {
    name: 'Capsaicin Cream', genericName: 'Capsaicin', categories: ['analgesics', 'topicalAgents'],
    aliases: ['Capsaicin Cream 0.025%', 'Capsaicin Cream 0.075%', 'Capsaicin HP', 'Zacin', 'Axsain'],
    instructions: 'Rub a small amount in well and wash your hands straight after (unless treating the hands). Keep away from the eyes and from broken or inflamed skin. Burning is common at first and settles with regular use. Not under a tight bandage or with a heat pad.',
    routes: [{
      route: 'topical', options: ['0.025%', '0.075%'], frequencies: ['6 hourly', '8 hourly'],
      adult: { dose: 'Apply sparingly', frequency: '6 hourly', duration: '8 weeks', note: '0.025% (osteoarthritis): 4 times a day. 0.075% (post-herpetic or painful diabetic neuropathy): 3–4 times a day, not more often than every 4 hours, only once the skin has healed. Review after 8 weeks. The 8% patch is clinic-applied: not covered.' },
    }],
  },
  {
    name: 'Diclofenac Gel', genericName: 'Diclofenac Diethylammonium 1.16% Gel', categories: ['analgesics', 'topicalAgents'],
    aliases: ['Diclofenac Gel 1%', 'Diclofenac Topical Gel', 'Voltarol Emulgel', 'Voltarol Gel'],
    instructions: TOPICAL_NSAID,
    routes: [{
      route: 'topical', options: ['2 g', '4 g'], frequencies: ['6 hourly', '8 hourly'],
      adult: { dose: '2–4 g (rub in)', frequency: '6 hourly', duration: '14 days', note: '1.16% gel: 3–4 times a day to the painful area. Review after 14 days (7 days if self-treating). The 2.32% gel is twice daily: a separate entry.' },
    }],
  },
  {
    name: 'Diclofenac Gel 2.32%', genericName: 'Diclofenac Diethylammonium 2.32% Gel', categories: ['analgesics', 'topicalAgents'],
    aliases: ['Voltarol 12 Hour'],
    instructions: TOPICAL_NSAID,
    routes: [{
      route: 'topical', options: ['2 g', '4 g'], frequencies: ['12 hourly'],
      adult: { dose: '2–4 g (rub in)', frequency: '12 hourly', duration: '14 days', note: 'Twice a day (morning and evening). Review after 14 days (7 days if self-treating).' },
    }],
  },
  {
    name: 'Ibuprofen Gel', genericName: 'Ibuprofen (topical gel)', categories: ['analgesics', 'topicalAgents'],
    aliases: ['Ibuprofen Gel 5%', 'Ibuprofen Gel 10%', 'Ibuleve', 'Ibuleve Maximum'],
    instructions: TOPICAL_NSAID,
    routes: [{
      route: 'topical', options: ['5%', '10%'], frequencies: ['8 hourly'],
      adult: { dose: '1 application (rub in)', frequency: '8 hourly', duration: '14 days', note: 'Up to 3 times a day to the painful area. Review after 14 days.' },
    }],
  },
];
