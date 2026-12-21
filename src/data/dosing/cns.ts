/**
 * Central nervous system: sedatives and anxiolytics, antipsychotics,
 * antidepressants, anticonvulsants and muscle relaxants (categories:
 * sedatives, antipsychotics, antidepressants, anticonvulsants, muscleTissue;
 * some also analgesics or antiemetics).
 *
 * Sources: BNF 89–90 (chapter 4: hypnotics and anxiolytics, antipsychotics,
 * antidepressants, antiepileptics; chapter 10: skeletal muscle relaxants),
 * BNFc 2025–26 (epilepsy, status epilepticus, neuropathic pain), WHO Model
 * List 2023 (sections 5, 24), Nigeria Standard Treatment Guidelines (epilepsy,
 * psychiatry), Nigeria Essential Medicines List 2020, MHRA valproate
 * Pregnancy Prevention Programme (2024).
 */
import type { DrugRecord } from './types';

const BENZO_INSTRUCTIONS = 'Causes drowsiness: do not drive, operate machines or drink alcohol. Short-term use only (2–4 weeks): it can be habit-forming. Do not stop suddenly after more than a few weeks; the dose is reduced slowly.';
const BENZO_ELDERLY = 'Half the adult dose; high risk of falls, confusion and over-sedation.';
const BENZO_HEPATIC = 'Reduce the dose; avoid in severe liver disease (can bring on hepatic encephalopathy).';
const ANTIPSYCHOTIC_INSTRUCTIONS = 'Can cause drowsiness, stiffness, shaking or restlessness: tell your doctor. Get help at once for fever with muscle stiffness or confusion. Do not drink alcohol. Do not stop suddenly.';
const ANTIPSYCHOTIC_ELDERLY = 'Start at a quarter to half the dose; antipsychotics raise the risk of stroke and death in dementia.';
const SSRI_INSTRUCTIONS = 'Take once a day at the same time, with or without food. It takes 2–4 weeks to start working: keep taking it. Do not stop suddenly. Tell your doctor at once about thoughts of harming yourself. Avoid alcohol.';
const SSRI_ELDERLY = 'Start low; check sodium (hyponatraemia) and bleeding risk (with NSAIDs or aspirin give a PPI).';
const ANTIEPILEPTIC_INSTRUCTIONS = 'Take at the same times every day; do not miss doses or stop suddenly (fits can return). Can cause drowsiness: do not drive until your doctor says you may.';

export const CNS_DRUGS: DrugRecord[] = [
  // ── Sedatives and anxiolytics ─────────────────────────────────────────
  {
    name: 'Diazepam', genericName: 'Diazepam', categories: ['sedatives', 'anticonvulsants', 'muscleTissue'],
    aliases: ['Valium'],
    instructions: BENZO_INSTRUCTIONS, elderly: BENZO_ELDERLY, hepatic: BENZO_HEPATIC,
    routes: [
      {
        route: 'oral', options: ['2 mg', '5 mg', '10 mg'], frequencies: ['8 hourly', '12 hourly', 'At night', 'PRN'],
        adult: { dose: '2 mg', frequency: '8 hourly', duration: '14 days', maxDaily: '30 mg', note: 'Anxiety: 2 mg three times a day, up to 30 mg a day in divided doses.' },
        byCategory: {
          muscleTissue: {
            adult: { dose: '5 mg', frequency: '8 hourly', duration: '7 days', maxDaily: '60 mg', note: 'Muscle spasm: 2–15 mg a day in divided doses; up to 60 mg in spasticity.' },
            child: {
              bands: [
                { minMonths: 12, maxMonths: 60, dose: '2.5 mg' },
                { minMonths: 60, maxMonths: 144, dose: '5 mg' },
                { minMonths: 144, maxMonths: 192, dose: '10 mg' },
              ],
              frequency: '12 hourly', minAgeMonths: 12, avoidReason: 'Under 1 year: 250 micrograms/kg twice a day (BNFc): work it out by weight.',
            },
          },
        },
      },
      {
        route: 'intravenous', options: ['5 mg', '10 mg'], frequencies: ['Once only', 'PRN'],
        adult: { dose: '5 mg', frequency: 'Once only', maxDaily: '30 mg', note: 'Severe agitation or alcohol withdrawal: 5–10 mg, slowly (5 mg a minute).' },
        byCategory: {
          anticonvulsants: {
            adult: { dose: '10 mg', frequency: 'Once only', maxDaily: '20 mg', note: 'Status epilepticus: 10 mg at 5 mg a minute; repeat once after 10 minutes if fits continue.' },
            child: { weight: { unit: 'mg', perKg: 0.3, maxPerDose: 10, round: 0.5 }, frequency: 'Once only', note: 'Repeat once after 10 minutes if needed. Use rectal or buccal if there is no IV access.' },
          },
        },
        instructions: 'Slow IV injection into a large vein (5 mg a minute) with breathing monitored; flumazenil and airway equipment at hand.',
      },
      {
        route: 'rectal', options: ['5 mg', '10 mg'], frequencies: ['Once only'],
        adult: { dose: '10 mg', frequency: 'Once only', maxDaily: '20 mg', note: 'Fits: 10–20 mg rectal tube; repeat once after 10–15 minutes if needed.' },
        child: {
          // Owner confirmed 21 Dec 2026: BNFc gives 5–10 mg for 2–11 years; 5 mg under 5 and 10 mg from 5 years is used here.
          bands: [
            { minMonths: 1, maxMonths: 24, dose: '5 mg' },
            { minMonths: 24, maxMonths: 60, dose: '5 mg' },
            { minMonths: 60, maxMonths: 144, dose: '10 mg' },
            { minMonths: 144, maxMonths: 192, dose: '10 mg' },
          ],
          frequency: 'Once only', note: 'Repeat once after 10 minutes if fits continue.',
        },
        instructions: 'Rectal tube: lie on the side, insert the nozzle fully, squeeze the tube empty and hold the buttocks together for a minute. Call for help if the fit does not stop within 10 minutes.',
      },
      {
        route: 'intramuscular', frequencies: ['Once only'],
        adult: { dose: '10 mg', frequency: 'Once only', note: 'IM absorption is slow and erratic: use only when IV or rectal is not possible.' },
      },
    ],
  },
  {
    name: 'Lorazepam', genericName: 'Lorazepam', categories: ['sedatives', 'anticonvulsants'],
    aliases: ['Ativan'],
    instructions: BENZO_INSTRUCTIONS, elderly: BENZO_ELDERLY, hepatic: BENZO_HEPATIC,
    routes: [
      {
        route: 'oral', options: ['0.5 mg', '1 mg', '2 mg'], frequencies: ['12 hourly', '8 hourly', 'At night'],
        adult: { dose: '1 mg', frequency: '12 hourly', duration: '14 days', maxDaily: '4 mg', note: 'Anxiety: 1–4 mg a day in divided doses. Insomnia with anxiety: 1–2 mg at night.' },
      },
      {
        route: 'intravenous', options: ['2 mg', '4 mg'], frequencies: ['Once only'],
        adult: { dose: '4 mg', frequency: 'Once only', maxDaily: '8 mg', note: 'Status epilepticus: 4 mg slowly; repeat once after 10 minutes if needed.' },
        child: { weight: { unit: 'mg', perKg: 0.1, maxPerDose: 4, round: 0.1 }, frequency: 'Once only', note: 'Repeat once after 10 minutes if fits continue.' },
        instructions: 'Slow IV injection into a large vein with breathing monitored; flumazenil and airway equipment at hand.',
      },
      {
        route: 'intramuscular', frequencies: ['Once only'],
        adult: { dose: '2 mg', frequency: 'Once only', maxDaily: '4 mg', note: 'Acute agitation or panic: 25–30 micrograms/kg; IV is preferred for fits.' },
      },
    ],
  },
  {
    name: 'Midazolam', genericName: 'Midazolam', categories: ['sedatives', 'anticonvulsants'],
    aliases: ['Hypnovel', 'Buccolam', 'Dormicum'],
    instructions: 'Given in hospital with someone watching your breathing. You will be drowsy: do not drive, sign documents or drink alcohol for 24 hours.',
    renal: 'eGFR under 10: smaller doses; the effect lasts longer.', elderly: 'Much smaller doses (IV 0.5–1 mg, max 3.5 mg in total).', hepatic: 'Reduce the dose.',
    routes: [
      {
        route: 'intravenous', options: ['1 mg', '2 mg', '2.5 mg'], frequencies: ['Once only', 'PRN'],
        adult: { dose: '2 mg', frequency: 'Once only', maxDaily: '7.5 mg', note: 'Procedural sedation: 2 mg over 30 seconds, then 1 mg every 2 minutes to effect; usual total 3.5–5 mg, max 7.5 mg.' },
        child: { weight: { unit: 'mg', perKg: 0.05, maxPerDose: 2.5, round: 0.1 }, frequency: 'Once only', minAgeMonths: 1, avoidReason: 'Neonates: neonatal formulary only.', note: 'Sedation: 25–50 micrograms/kg; total max 6 mg (under 6 years) or 10 mg (6–11 years).' },
        instructions: 'Slow IV with oxygen saturation monitored; flumazenil and airway equipment at hand.',
      },
      {
        route: 'buccal', options: ['2.5 mg', '5 mg', '7.5 mg', '10 mg'], frequencies: ['Once only'],
        adult: { dose: '10 mg', frequency: 'Once only', maxDaily: '20 mg', note: 'Prolonged fit (over 5 minutes): repeat once after 10 minutes if needed.' },
        child: {
          bands: [
            { minMonths: 3, maxMonths: 12, dose: '2.5 mg' },
            { minMonths: 12, maxMonths: 60, dose: '5 mg' },
            { minMonths: 60, maxMonths: 120, dose: '7.5 mg' },
            { minMonths: 120, maxMonths: 192, dose: '10 mg' },
          ],
          frequency: 'Once only', minAgeMonths: 3, avoidReason: 'Under 3 months: hospital only (300 micrograms/kg, BNFc).',
        },
        instructions: 'Put the liquid between the gum and the cheek (half each side for larger doses). Note the time. Call for help if the fit does not stop within 10 minutes.',
      },
      {
        route: 'intranasal', frequencies: ['Once only'],
        adult: { dose: '10 mg', frequency: 'Once only', maxDaily: '20 mg' },
        // Owner confirmed 21 Dec 2026: intranasal midazolam is unlicensed; 200 micrograms/kg (max 10 mg) is the usual emergency dose.
        child: { weight: { unit: 'mg', perKg: 0.2, maxPerDose: 10, round: 0.5 }, frequency: 'Once only' },
        instructions: 'Drip or spray half the dose into each nostril. Call for help if the fit does not stop within 10 minutes.',
      },
      {
        route: 'intramuscular', frequencies: ['Once only'],
        adult: { dose: '5 mg', frequency: 'Once only', note: 'Premedication: 70–100 micrograms/kg 20–60 minutes before surgery.' },
        byCategory: {
          anticonvulsants: {
            adult: { dose: '10 mg', frequency: 'Once only', maxDaily: '20 mg', note: 'Status epilepticus without IV access.' },
            child: { weightBands: [{ minKg: 13, maxKg: 40, dose: '5 mg' }, { minKg: 40, maxKg: 250, dose: '10 mg' }], frequency: 'Once only' },
          },
        },
      },
      {
        route: 'oral', frequencies: ['Once only'],
        adult: { dose: '7.5 mg', frequency: 'Once only', maxDaily: '15 mg', note: 'Premedication 30–60 minutes before the procedure.' },
        child: { weight: { unit: 'mg', perKg: 0.5, maxPerDose: 20, round: 0.5 }, frequency: 'Once only', minAgeMonths: 1, avoidReason: 'Neonates: neonatal formulary only.', note: 'Premedication 30–60 minutes before; tastes bitter: can be mixed with juice.' },
      },
    ],
  },
  {
    name: 'Clonazepam', genericName: 'Clonazepam', categories: ['sedatives', 'anticonvulsants'],
    aliases: ['Rivotril'],
    instructions: BENZO_INSTRUCTIONS, elderly: BENZO_ELDERLY, hepatic: BENZO_HEPATIC,
    routes: [{
      route: 'oral', options: ['0.25 mg', '0.5 mg', '1 mg', '2 mg'], frequencies: ['At night', '12 hourly', '8 hourly'],
      adult: { dose: '0.5 mg', frequency: 'At night', duration: '14 days', maxDaily: '4 mg', note: 'Panic disorder (unlicensed): 0.25–0.5 mg twice a day.' },
      byCategory: {
        anticonvulsants: {
          adult: { dose: '1 mg', frequency: 'At night', duration: 'Ongoing', maxDaily: '20 mg', note: 'Epilepsy: start 1 mg at night for 4 nights; increase over 2–4 weeks to 4–8 mg a day in divided doses.' },
          child: {
            bands: [
              { minMonths: 1, maxMonths: 60, dose: '250 micrograms' },
              { minMonths: 60, maxMonths: 144, dose: '500 micrograms' },
              { minMonths: 144, maxMonths: 192, dose: '1 mg' },
            ],
            frequency: 'At night', note: 'Starting dose: increase gradually under specialist advice.',
          },
          instructions: ANTIEPILEPTIC_INSTRUCTIONS,
        },
      },
    }],
  },
  {
    name: 'Phenobarbital', genericName: 'Phenobarbital', categories: ['sedatives', 'anticonvulsants'],
    aliases: ['Phenobarbitone', 'Luminal', 'Gardenal'],
    instructions: ANTIEPILEPTIC_INSTRUCTIONS + ' Reduces the effect of the contraceptive pill and many other medicines.',
    renal: 'Reduce the dose if eGFR is under 10.', elderly: 'Avoid if possible (confusion, falls).', hepatic: 'Reduce the dose; avoid in severe liver disease.',
    routes: [
      {
        route: 'oral', options: ['15 mg', '30 mg', '60 mg', '100 mg'], frequencies: ['At night', 'Once daily', '12 hourly'],
        adult: { dose: '60 mg', frequency: 'At night', duration: 'Ongoing', maxDaily: '180 mg', note: 'Epilepsy: 60–180 mg at night.' },
        child: { weight: { unit: 'mg', perKg: 1.5, maxPerDose: 90, maxPerDay: 180, round: 5 }, frequency: '12 hourly', note: 'Start 1–1.5 mg/kg twice a day; increase to 2.5–4 mg/kg twice a day as needed.' },
      },
      {
        route: 'intravenous', frequencies: ['Once only'],
        adult: { dose: '10 mg/kg (max 1 g)', frequency: 'Once only', weight: { unit: 'mg', perKg: 10, maxPerDose: 1000, round: 50 }, note: 'Status epilepticus: no faster than 100 mg a minute (diluted 1 in 10 with water for injection).' },
        child: { weight: { unit: 'mg', perKg: 20, maxPerDose: 1000, round: 10 }, frequency: 'Once only', note: 'Status epilepticus: over 5 minutes, no faster than 1 mg/kg a minute.' },
        instructions: 'Slow IV with breathing and blood pressure monitored.',
      },
      {
        route: 'intramuscular', frequencies: ['Once only'],
        // Owner confirmed 21 Dec 2026: IM phenobarbital is still used in Nigeria when there is no IV access; BNF gives no IM dose.
        adult: { dose: '200 mg', frequency: 'Once only', maxDaily: '600 mg', note: 'Only when IV is not possible; repeat after 6 hours if needed.' },
      },
    ],
  },
  {
    name: 'Nitrazepam', genericName: 'Nitrazepam', categories: ['sedatives'],
    aliases: ['Mogadon'],
    instructions: 'Take just before bed. ' + BENZO_INSTRUCTIONS + ' You may still feel drowsy the next morning.',
    elderly: '2.5–5 mg; high risk of falls.', hepatic: BENZO_HEPATIC,
    routes: [{ route: 'oral', options: ['5 mg', '10 mg'], adult: { dose: '5 mg', frequency: 'At night', duration: '7 days', maxDaily: '10 mg' }, child: { avoid: true, avoidReason: 'Not for sleep problems in children.' } }],
  },
  {
    name: 'Zolpidem', genericName: 'Zolpidem Tartrate', categories: ['sedatives'],
    aliases: ['Stilnox'],
    instructions: 'Take immediately before going to bed, not after a meal. Do not drive or operate machines the next morning if you still feel drowsy. Short-term only; do not drink alcohol.',
    elderly: '5 mg at night.', hepatic: '5 mg; avoid in severe liver disease.',
    routes: [{ route: 'oral', options: ['5 mg', '10 mg'], adult: { dose: '10 mg', frequency: 'At night', duration: '7 days', maxDaily: '10 mg' }, child: { avoid: true, avoidReason: 'Not for children.' } }],
  },
  {
    name: 'Zopiclone', genericName: 'Zopiclone', categories: ['sedatives'],
    aliases: ['Imovane'],
    instructions: 'Take just before bed. Can leave a bitter taste. Do not drive the next morning if still drowsy. Short-term only (up to 4 weeks); no alcohol.',
    renal: 'eGFR under 30: start at 3.75 mg.', elderly: '3.75 mg at night.', hepatic: '3.75 mg; avoid in severe liver disease.',
    routes: [{ route: 'oral', options: ['3.75 mg', '7.5 mg'], adult: { dose: '7.5 mg', frequency: 'At night', duration: '7 days', maxDaily: '7.5 mg' }, child: { avoid: true, avoidReason: 'Not for children.' } }],
  },
  {
    name: 'Bromazepam', genericName: 'Bromazepam', categories: ['sedatives'],
    aliases: ['Lexotan'],
    instructions: BENZO_INSTRUCTIONS, elderly: BENZO_ELDERLY, hepatic: BENZO_HEPATIC,
    // Owner confirmed 21 Dec 2026: not in the BNF (not marketed in the UK); dose from the manufacturer's labelling (1.5–3 mg up to three times a day).
    routes: [{ route: 'oral', options: ['1.5 mg', '3 mg', '6 mg'], adult: { dose: '3 mg', frequency: '8 hourly', duration: '14 days', maxDaily: '18 mg' }, child: { avoid: true, avoidReason: 'Not for children.' } }],
  },
  {
    name: 'Alprazolam', genericName: 'Alprazolam', categories: ['sedatives'],
    aliases: ['Xanax'],
    instructions: BENZO_INSTRUCTIONS, elderly: '250 micrograms two or three times a day.', hepatic: BENZO_HEPATIC,
    routes: [{ route: 'oral', options: ['0.25 mg', '0.5 mg', '1 mg'], adult: { dose: '0.25 mg', frequency: '8 hourly', duration: '14 days', maxDaily: '3 mg', note: 'Anxiety: 250–500 micrograms three times a day.' }, child: { avoid: true, avoidReason: 'Not for children.' } }],
  },
  {
    name: 'Chlordiazepoxide', genericName: 'Chlordiazepoxide Hydrochloride', categories: ['sedatives'],
    aliases: ['Librium'],
    instructions: BENZO_INSTRUCTIONS, elderly: BENZO_ELDERLY, hepatic: BENZO_HEPATIC,
    routes: [{
      route: 'oral', options: ['5 mg', '10 mg', '20 mg', '30 mg'], frequencies: ['8 hourly', '6 hourly'],
      adult: { dose: '10 mg', frequency: '8 hourly', duration: '14 days', maxDaily: '100 mg', note: 'Alcohol withdrawal: 10–30 mg four times a day, reduced over 7–10 days (reducing regimen).' },
      child: { avoid: true, avoidReason: 'Not for children.' },
    }],
  },

  // ── Antipsychotics ────────────────────────────────────────────────────
  {
    name: 'Haloperidol', genericName: 'Haloperidol', categories: ['antipsychotics', 'antiemetics'],
    aliases: ['Haldol', 'Serenace'],
    instructions: ANTIPSYCHOTIC_INSTRUCTIONS, elderly: ANTIPSYCHOTIC_ELDERLY + ' Delirium: 0.5 mg.', hepatic: 'Halve the dose.',
    routes: [
      {
        route: 'oral', options: ['0.5 mg', '1.5 mg', '5 mg', '10 mg'], frequencies: ['12 hourly', 'Once daily', 'At night'],
        adult: { dose: '2.5 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '20 mg', note: 'Schizophrenia: 2–10 mg a day in 1–2 doses. Get an ECG before treatment (QT).' },
        byCategory: { antiemetics: { adult: { dose: '1.5 mg', frequency: 'At night', duration: '7 days', maxDaily: '5 mg', note: 'Nausea (palliative or drug-induced): 0.5–1.5 mg at night.' } } },
      },
      {
        route: 'intramuscular', options: ['2 mg', '5 mg'], frequencies: ['Once only', 'PRN'],
        // Owner confirmed 21 Dec 2026: current BNF IM maximum for acute agitation is 12 mg a day (older texts say 20 mg).
        adult: { dose: '5 mg', frequency: 'Once only', maxDaily: '12 mg', note: 'Acute agitation: 5 mg, repeated hourly if needed; often with lorazepam or promethazine.' },
        byCategory: { antiemetics: { adult: { dose: '1 mg', frequency: '12 hourly', duration: '2 days', maxDaily: '5 mg' } } },
      },
      {
        route: 'intravenous', frequencies: ['Once only', '12 hourly'],
        adult: { dose: '1 mg', frequency: 'Once only', maxDaily: '5 mg', note: 'Delirium or postoperative nausea (unlicensed IV): ECG monitoring advised.' },
      },
    ],
  },
  {
    name: 'Chlorpromazine', genericName: 'Chlorpromazine Hydrochloride', categories: ['antipsychotics', 'antiemetics'],
    aliases: ['Largactil'],
    instructions: ANTIPSYCHOTIC_INSTRUCTIONS + ' Makes skin burn easily in the sun: cover up. Avoid touching the liquid or crushed tablets (skin rash).',
    elderly: ANTIPSYCHOTIC_ELDERLY, hepatic: 'Avoid in liver disease (can cause jaundice).',
    routes: [
      {
        route: 'oral', options: ['25 mg', '50 mg', '100 mg'], frequencies: ['8 hourly', 'At night', '6 hourly'],
        adult: { dose: '25 mg', frequency: '8 hourly', duration: 'Ongoing', maxDaily: '1 g', note: 'Psychosis: 25 mg three times a day or 75 mg at night, adjusted to 75–300 mg a day.' },
        byCategory: {
          antiemetics: {
            adult: { dose: '25 mg', frequency: '6 hourly', duration: '3 days', maxDaily: '100 mg', note: 'Nausea and vomiting, or intractable hiccup: 10–25 mg every 4–6 hours.' },
            child: { weight: { unit: 'mg', perKg: 0.5, maxPerDose: 25, maxPerDay: 75, round: 2.5 }, frequency: '6 hourly', minAgeMonths: 12, avoidReason: 'Not under 1 year.' },
          },
        },
      },
      {
        route: 'intramuscular', options: ['25 mg', '50 mg'], frequencies: ['8 hourly', '6 hourly', 'Once only'],
        adult: { dose: '25 mg', frequency: '8 hourly', duration: '2 days', maxDaily: '200 mg', note: 'Can drop the blood pressure: patient lying down for 30 minutes after.' },
        byCategory: { antiemetics: { adult: { dose: '25 mg', frequency: '6 hourly', duration: '2 days', maxDaily: '100 mg' } } },
        instructions: 'Deep IM injection; lie down for 30 minutes afterwards (low blood pressure).',
      },
    ],
  },
  {
    name: 'Trifluoperazine', genericName: 'Trifluoperazine', categories: ['antipsychotics'],
    aliases: ['Stelazine'],
    instructions: ANTIPSYCHOTIC_INSTRUCTIONS, elderly: ANTIPSYCHOTIC_ELDERLY,
    routes: [{ route: 'oral', options: ['1 mg', '5 mg'], frequencies: ['12 hourly', 'Once daily'], adult: { dose: '5 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '30 mg', note: 'Psychosis: 5 mg twice a day, increased by 5 mg after a week. Anxiety: 1–2 mg twice a day (max 6 mg).' } }],
  },
  {
    name: 'Fluphenazine Decanoate', genericName: 'Fluphenazine Decanoate', categories: ['antipsychotics'],
    aliases: ['Modecate'],
    instructions: 'A long-acting injection: keep every appointment. Tell your doctor about stiffness, shaking or restlessness.',
    elderly: 'Test dose 6.25 mg; smaller maintenance doses.',
    routes: [{
      route: 'intramuscular', options: ['12.5 mg', '25 mg', '50 mg'], frequencies: ['Once only'],
      adult: { dose: '12.5 mg test dose', frequency: 'Once only', note: 'Then 12.5–100 mg every 2–5 weeks by deep IM injection into the gluteal muscle (depot).' },
      child: { avoid: true, avoidReason: 'Not for children.' },
    }],
  },
  {
    name: 'Risperidone', genericName: 'Risperidone', categories: ['antipsychotics'],
    aliases: ['Risperdal'],
    instructions: ANTIPSYCHOTIC_INSTRUCTIONS + ' Can increase weight: watch your diet.',
    renal: 'Halve the starting dose and increase slowly if eGFR is under 30.', elderly: '0.5 mg twice a day, up to 1–2 mg twice a day.', hepatic: 'Halve the starting dose.',
    routes: [{ route: 'oral', options: ['0.5 mg', '1 mg', '2 mg', '3 mg', '4 mg'], frequencies: ['12 hourly', 'Once daily'], adult: { dose: '2 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '16 mg', note: 'Schizophrenia: 2 mg on day 1, 4 mg on day 2; usual 4–6 mg a day.' } }],
  },
  {
    name: 'Olanzapine', genericName: 'Olanzapine', categories: ['antipsychotics'],
    aliases: ['Zyprexa'],
    instructions: ANTIPSYCHOTIC_INSTRUCTIONS + ' Often causes weight gain and raised blood sugar: have weight, sugar and cholesterol checked.',
    elderly: '5 mg a day.', hepatic: 'Start at 5 mg.',
    routes: [
      { route: 'oral', options: ['2.5 mg', '5 mg', '10 mg', '15 mg', '20 mg'], adult: { dose: '10 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '20 mg' } },
      { route: 'intramuscular', frequencies: ['Once only'], adult: { dose: '10 mg', frequency: 'Once only', maxDaily: '20 mg', note: 'Acute agitation: 5–10 mg; repeat after 2 hours if needed (max 3 injections a day). Not within 1 hour of IM benzodiazepine.' } },
    ],
  },
  {
    name: 'Quetiapine', genericName: 'Quetiapine', categories: ['antipsychotics'],
    aliases: ['Seroquel'],
    instructions: ANTIPSYCHOTIC_INSTRUCTIONS + ' Can make you dizzy on standing: get up slowly.',
    elderly: 'Start 25 mg a day; increase by 25–50 mg a day.', hepatic: 'Start 25 mg a day.',
    routes: [{ route: 'oral', options: ['25 mg', '50 mg', '100 mg', '200 mg', '300 mg'], frequencies: ['12 hourly', 'At night'], adult: { dose: '25 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '750 mg', note: 'Schizophrenia: day 1 50 mg, day 2 100 mg, day 3 200 mg, day 4 300 mg a day (in two doses); usual 300–450 mg a day.' } }],
  },
  {
    name: 'Aripiprazole', genericName: 'Aripiprazole', categories: ['antipsychotics'],
    aliases: ['Abilify'],
    instructions: ANTIPSYCHOTIC_INSTRUCTIONS + ' Tell your doctor about urges to gamble, shop or eat that you cannot control.',
    routes: [{ route: 'oral', options: ['5 mg', '10 mg', '15 mg', '30 mg'], adult: { dose: '10 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '30 mg' } }],
  },
  {
    name: 'Benzhexol', genericName: 'Trihexyphenidyl Hydrochloride', categories: ['antipsychotics'],
    aliases: ['Trihexyphenidyl', 'Artane'],
    instructions: 'Take with or after food. Can cause dry mouth, blurred vision and constipation. Can be misused: take only as prescribed.',
    elderly: 'Avoid if possible (confusion, urinary retention).',
    routes: [{
      route: 'oral', options: ['2 mg', '5 mg'], frequencies: ['12 hourly', '8 hourly', 'Once daily'],
      // Owner confirmed 21 Dec 2026: BNF starts at 1 mg a day for drug-induced parkinsonism (usual 5–15 mg a day in 3–4 doses); 2 mg twice a day is the common Nigerian starting regimen.
      adult: { dose: '2 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '15 mg', note: 'For drug-induced stiffness or tremor (extrapyramidal side-effects); review the need regularly.' },
    }],
  },
  {
    name: 'Lithium Carbonate', genericName: 'Lithium Carbonate', categories: ['antipsychotics', 'antidepressants'],
    aliases: ['Priadel', 'Lithium'],
    instructions: 'Take at the same time each night; keep to the same brand. Drink plenty of fluid and keep salt intake steady; avoid NSAIDs like ibuprofen. Get help for vomiting, diarrhoea, shaking, unsteadiness or confusion (toxicity). Blood levels are checked regularly.',
    renal: 'Avoid if possible in kidney impairment; if essential, reduce the dose and check levels closely.', elderly: 'Start 200 mg; aim for the lower level range.',
    routes: [{ route: 'oral', options: ['200 mg', '400 mg'], adult: { dose: '400 mg', frequency: 'At night', duration: 'Ongoing', note: 'Priadel: adjust to a 12-hour serum lithium of 0.4–1.0 mmol/L; brands are not interchangeable. Specialist initiation.' } }],
  },

  // ── Antidepressants ───────────────────────────────────────────────────
  {
    name: 'Amitriptyline', genericName: 'Amitriptyline Hydrochloride', categories: ['antidepressants', 'analgesics'],
    aliases: ['Tryptizol'],
    instructions: 'Take at night: it causes drowsiness. Can cause dry mouth, constipation and dizziness on standing. Dangerous in overdose: keep only the amount you need. No alcohol.',
    elderly: 'Start 10–25 mg at night; falls, confusion and urinary retention.', hepatic: 'Avoid in severe liver disease.',
    routes: [{
      route: 'oral', options: ['10 mg', '25 mg', '50 mg'], frequencies: ['At night', '12 hourly'],
      adult: { dose: '50 mg', frequency: 'At night', duration: 'Ongoing', maxDaily: '200 mg', note: 'Depression: 50–75 mg at night, increased gradually to 150 mg (200 mg in hospital). Not first-line (toxic in overdose).' },
      child: { avoid: true, avoidReason: 'Not for depression in children.' },
      byCategory: {
        analgesics: {
          adult: { dose: '10 mg', frequency: 'At night', duration: 'Ongoing', maxDaily: '75 mg', note: 'Neuropathic pain: 10 mg at night, increased gradually to 25–75 mg.' },
          child: { weight: { unit: 'mg', perKg: 0.2, maxPerDose: 10, round: 1 }, frequency: 'At night', minAgeMonths: 24, avoidReason: 'Not under 2 years.', note: 'Neuropathic pain: increase gradually if needed (max 1 mg/kg twice a day, 25 mg a dose).' },
          instructions: 'Take 1–2 hours before bed: it causes drowsiness. Pain relief builds up over 1–2 weeks. Dry mouth and constipation are common. Keep only the amount you need.',
        },
      },
    }],
  },
  {
    name: 'Imipramine', genericName: 'Imipramine Hydrochloride', categories: ['antidepressants'],
    aliases: ['Tofranil'],
    instructions: 'Can cause drowsiness, dry mouth and constipation. Dangerous in overdose: keep it locked away. No alcohol.',
    elderly: '10 mg a day to start; max 50 mg.', hepatic: 'Avoid in severe liver disease.',
    routes: [{
      route: 'oral', options: ['10 mg', '25 mg'], frequencies: ['8 hourly', 'At night'],
      adult: { dose: '25 mg', frequency: '8 hourly', duration: 'Ongoing', maxDaily: '200 mg', note: 'Depression: 75 mg a day in divided doses, increased gradually.' },
      child: {
        // Owner confirmed 21 Dec 2026: BNFc nocturnal enuresis 8–10 years 25–50 mg; the lower dose is used here.
        bands: [
          { minMonths: 72, maxMonths: 96, dose: '25 mg' },
          { minMonths: 96, maxMonths: 132, dose: '25 mg' },
          { minMonths: 132, maxMonths: 192, dose: '50 mg' },
        ],
        frequency: 'At night', duration: '3 months', minAgeMonths: 72, avoidReason: 'Only for bedwetting in children 6 years and over.', note: 'Nocturnal enuresis only; max 3 months, then withdraw gradually.',
      },
    }],
  },
  {
    name: 'Fluoxetine', genericName: 'Fluoxetine', categories: ['antidepressants'],
    aliases: ['Prozac'],
    instructions: SSRI_INSTRUCTIONS + ' Best taken in the morning.', elderly: SSRI_ELDERLY, hepatic: 'Lower dose or alternate days.',
    routes: [{
      route: 'oral', options: ['10 mg', '20 mg', '40 mg', '60 mg'], frequencies: ['In the morning', 'Once daily'],
      adult: { dose: '20 mg', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '60 mg' },
      child: { bands: [{ minMonths: 96, maxMonths: 192, dose: '10 mg' }], frequency: 'In the morning', minAgeMonths: 96, avoidReason: 'Depression in children under 8: specialist only.', note: 'Specialist initiation; after 1–2 weeks can go to 20 mg.' },
    }],
  },
  {
    name: 'Sertraline', genericName: 'Sertraline', categories: ['antidepressants'],
    aliases: ['Zoloft', 'Lustral'],
    instructions: SSRI_INSTRUCTIONS, elderly: SSRI_ELDERLY, hepatic: 'Lower dose or less often.',
    routes: [{ route: 'oral', options: ['25 mg', '50 mg', '100 mg'], adult: { dose: '50 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '200 mg', note: 'Safe after a heart attack; increase by 50 mg every week or more if needed.' } }],
  },
  {
    name: 'Escitalopram', genericName: 'Escitalopram', categories: ['antidepressants'],
    aliases: ['Cipralex', 'Lexapro'],
    instructions: SSRI_INSTRUCTIONS, elderly: SSRI_ELDERLY + ' Max 10 mg.', hepatic: '5 mg for 2 weeks, max 10 mg.',
    routes: [{ route: 'oral', options: ['5 mg', '10 mg', '20 mg'], adult: { dose: '10 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '20 mg', note: 'Can prolong QT.' } }],
  },
  {
    name: 'Citalopram', genericName: 'Citalopram', categories: ['antidepressants'],
    aliases: ['Cipramil'],
    instructions: SSRI_INSTRUCTIONS, elderly: SSRI_ELDERLY + ' Max 20 mg (QT).', hepatic: 'Max 20 mg.',
    routes: [{ route: 'oral', options: ['10 mg', '20 mg', '40 mg'], adult: { dose: '20 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '40 mg', note: 'Dose-related QT prolongation.' } }],
  },
  {
    name: 'Paroxetine', genericName: 'Paroxetine', categories: ['antidepressants'],
    aliases: ['Seroxat'],
    instructions: SSRI_INSTRUCTIONS + ' Take in the morning with food. Stopping suddenly causes strong withdrawal symptoms.',
    renal: 'eGFR under 30: use a lower dose.', elderly: SSRI_ELDERLY + ' Max 40 mg.', hepatic: 'Lower dose.',
    routes: [{ route: 'oral', options: ['10 mg', '20 mg', '40 mg'], adult: { dose: '20 mg', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '50 mg' } }],
  },
  {
    name: 'Venlafaxine', genericName: 'Venlafaxine', categories: ['antidepressants'],
    aliases: ['Efexor'],
    instructions: 'Take with food at the same times every day. It takes 2–4 weeks to work. Do not stop suddenly (strong withdrawal symptoms). Have your blood pressure checked.',
    renal: 'eGFR 30–89: reduce the dose by a quarter to a half; under 30: halve the dose.', hepatic: 'Halve the dose.',
    routes: [{ route: 'oral', options: ['37.5 mg', '75 mg', '150 mg', '75 mg MR'], frequencies: ['12 hourly', 'Once daily'], adult: { dose: '37.5 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '375 mg', note: 'Modified-release capsules are once daily.' } }],
  },
  {
    name: 'Duloxetine', genericName: 'Duloxetine', categories: ['antidepressants', 'analgesics'],
    aliases: ['Cymbalta'],
    instructions: 'Swallow whole, with or without food. Can cause nausea at first. Do not stop suddenly. Have your blood pressure checked.',
    renal: 'Avoid if eGFR is under 30.', hepatic: 'Avoid in liver disease.',
    routes: [{
      route: 'oral', options: ['30 mg', '60 mg'],
      adult: { dose: '60 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '120 mg' },
      byCategory: { analgesics: { adult: { dose: '60 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '120 mg', note: 'Diabetic neuropathic pain: 60 mg once a day; review after 2 months.' } } },
    }],
  },
  {
    name: 'Mirtazapine', genericName: 'Mirtazapine', categories: ['antidepressants'],
    aliases: ['Remeron'],
    instructions: 'Take at bedtime: it causes drowsiness. Can increase appetite and weight. Get help for sore throat or fever (rarely lowers white cells). No alcohol.',
    renal: 'Reduce the dose if eGFR is under 40.', elderly: 'Start 7.5–15 mg.', hepatic: 'Reduce the dose.',
    routes: [{ route: 'oral', options: ['15 mg', '30 mg', '45 mg'], adult: { dose: '15 mg', frequency: 'At night', duration: 'Ongoing', maxDaily: '45 mg' } }],
  },

  // ── Anticonvulsants ───────────────────────────────────────────────────
  {
    name: 'Phenytoin', genericName: 'Phenytoin Sodium', categories: ['anticonvulsants'],
    aliases: ['Epanutin', 'Dilantin'],
    instructions: ANTIEPILEPTIC_INSTRUCTIONS + ' Keep your teeth and gums clean (gum overgrowth). Many medicines interact: tell every prescriber. Blood levels may be checked.',
    elderly: 'Lower maintenance dose; check levels.', hepatic: 'Reduce the dose; check levels.',
    routes: [
      {
        route: 'oral', options: ['50 mg', '100 mg', '300 mg'], frequencies: ['Once daily', '12 hourly', 'At night'],
        adult: { dose: '300 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '500 mg', note: 'Maintenance 150–300 mg a day (3–4 mg/kg); adjust to levels (10–20 mg/L).' },
        child: { weight: { unit: 'mg', perKg: 2.5, maxPerDose: 150, maxPerDay: 300, round: 5 }, frequency: '12 hourly', note: 'Start 1.5–2.5 mg/kg twice a day; maintenance 2.5–5 mg/kg twice a day.' },
      },
      {
        route: 'intravenous', frequencies: ['Once only', '8 hourly'],
        adult: { dose: '20 mg/kg loading', frequency: 'Once only', weight: { unit: 'mg', perKg: 20, maxPerDose: 2000, round: 50 }, note: 'Status epilepticus: no faster than 50 mg a minute, then maintenance 100 mg 6–8 hourly.' },
        child: { weight: { unit: 'mg', perKg: 20, maxPerDose: 2000, round: 10 }, frequency: 'Once only', note: 'Loading dose: no faster than 1 mg/kg a minute (max 50 mg a minute).' },
        instructions: 'Dilute in sodium chloride 0.9% only (not glucose), through an in-line filter, with ECG and blood pressure monitored. Flush the line with saline before and after.',
      },
    ],
  },
  {
    name: 'Carbamazepine', genericName: 'Carbamazepine', categories: ['anticonvulsants', 'analgesics'],
    aliases: ['Tegretol'],
    instructions: ANTIEPILEPTIC_INSTRUCTIONS + ' Stop and get help at once for a rash, mouth ulcers, fever or bruising. Interacts with many medicines and stops the contraceptive pill working. People of Han Chinese or Thai origin need an HLA-B*1502 test first.',
    elderly: 'Start low (confusion, low sodium).', hepatic: 'Use with caution; check liver tests.',
    routes: [{
      route: 'oral', options: ['100 mg', '200 mg', '400 mg', '200 mg MR'], frequencies: ['12 hourly', '8 hourly'],
      adult: { dose: '200 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '1.6 g', note: 'Epilepsy: start 100–200 mg once or twice a day; increase slowly to 0.8–1.2 g a day.' },
      child: { weight: { unit: 'mg', perKg: 5, maxPerDose: 400, maxPerKgPerDay: 20, maxPerDay: 1000, round: 25 }, frequency: '12 hourly', note: 'Start 2.5 mg/kg twice a day; maintenance 5 mg/kg two or three times a day.' },
      byCategory: { analgesics: { adult: { dose: '100 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '1.6 g', note: 'Trigeminal neuralgia: 100 mg once or twice a day, increased gradually; usual 200 mg three or four times a day.' } } },
    }],
  },
  {
    name: 'Sodium Valproate', genericName: 'Sodium Valproate', categories: ['anticonvulsants'],
    aliases: ['Valproic Acid', 'Epilim', 'Depakine', 'Valproate'],
    instructions: 'Take with or after food; swallow modified-release and enteric-coated tablets whole. ' + ANTIEPILEPTIC_INSTRUCTIONS + ' Causes serious birth defects: girls and women who could become pregnant must not take it unless on a pregnancy prevention programme. Get help for vomiting, tummy pain, yellow eyes or unusual bruising.',
    hepatic: 'Avoid in liver disease.', renal: 'Reduce the dose if eGFR is under 10.',
    routes: [
      {
        route: 'oral', options: ['200 mg', '300 mg', '500 mg', '200 mg/5 mL'], frequencies: ['12 hourly', 'Once daily'],
        adult: { dose: '300 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '2.5 g', note: 'Start 600 mg a day in two doses; increase by 200 mg every 3 days to 1–2 g a day.' },
        child: { weight: { unit: 'mg', perKgPerDay: 20, maxPerKgPerDay: 60, maxPerDay: 2500, round: 25 }, frequency: '12 hourly', note: 'Start 10–15 mg/kg a day; usual 25–30 mg/kg a day.' },
      },
      {
        route: 'intravenous', frequencies: ['12 hourly', 'Once only'],
        adult: { dose: '400 mg', frequency: '12 hourly', duration: '3 days', maxDaily: '2.5 g', note: 'When oral is not possible: give the same daily dose as by mouth.' },
        instructions: 'Slow IV injection over 3–5 minutes or infusion.',
      },
    ],
  },
  {
    name: 'Levetiracetam', genericName: 'Levetiracetam', categories: ['anticonvulsants'],
    aliases: ['Keppra'],
    instructions: ANTIEPILEPTIC_INSTRUCTIONS + ' Can affect mood: tell your doctor about low mood, anger or thoughts of self-harm.',
    renal: 'eGFR 50–79: max 1 g twice a day; 30–49: max 750 mg twice a day; under 30: max 500 mg twice a day.',
    routes: [
      {
        route: 'oral', options: ['250 mg', '500 mg', '750 mg', '1 g', '100 mg/mL'], frequencies: ['12 hourly'],
        adult: { dose: '500 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '3 g', note: 'Start 250 mg twice a day; increase by 500 mg twice a day every 2–4 weeks.' },
        child: { weight: { unit: 'mg', perKg: 10, maxPerDose: 1500, maxPerKgPerDay: 60, maxPerDay: 3000, round: 25 }, frequency: '12 hourly', minAgeMonths: 6, avoidReason: 'Under 6 months: 7 mg/kg once a day to start (BNFc).' },
      },
      {
        route: 'intravenous', frequencies: ['12 hourly', 'Once only'],
        // Owner confirmed 21 Dec 2026: status-epilepticus dose (60 mg/kg, max 4.5 g, over 10 minutes) is in the note only; the default is maintenance.
        adult: { dose: '500 mg', frequency: '12 hourly', duration: '3 days', maxDaily: '3 g', note: 'Status epilepticus (second line): 60 mg/kg, max 4.5 g, over 10 minutes.' },
        child: { weight: { unit: 'mg', perKg: 10, maxPerDose: 1500, maxPerKgPerDay: 60, maxPerDay: 3000, round: 25 }, frequency: '12 hourly', minAgeMonths: 6, avoidReason: 'Under 6 months: specialist dosing.' },
        instructions: 'Infuse over 15 minutes, diluted in 100 mL sodium chloride 0.9%.',
      },
    ],
  },
  {
    name: 'Lamotrigine', genericName: 'Lamotrigine', categories: ['anticonvulsants'],
    aliases: ['Lamictal'],
    instructions: ANTIEPILEPTIC_INSTRUCTIONS + ' Get help at once for any rash, fever or flu-like illness in the first 8 weeks. The dose is increased slowly: follow the plan exactly.',
    hepatic: 'Halve the dose in moderate, quarter it in severe liver disease.',
    routes: [{ route: 'oral', options: ['25 mg', '50 mg', '100 mg', '200 mg'], frequencies: ['Once daily', '12 hourly'], adult: { dose: '25 mg', frequency: 'Once daily', duration: '14 days', maxDaily: '500 mg', note: 'Monotherapy: 25 mg a day for 14 days, 50 mg a day for 14 days, then up to 100–200 mg a day. Halve all doses with valproate.' } }],
  },
  {
    name: 'Topiramate', genericName: 'Topiramate', categories: ['anticonvulsants'],
    aliases: ['Topamax'],
    instructions: ANTIEPILEPTIC_INSTRUCTIONS + ' Drink plenty of fluid (kidney stones). Get help at once for eye pain or blurred vision. Can stop the contraceptive pill working.',
    renal: 'eGFR under 70: halve the dose.', hepatic: 'Use with caution.',
    routes: [{ route: 'oral', options: ['25 mg', '50 mg', '100 mg', '200 mg'], frequencies: ['At night', '12 hourly'], adult: { dose: '25 mg', frequency: 'At night', duration: '7 days', maxDaily: '400 mg', note: 'Increase by 25–50 mg every 1–2 weeks to 100–200 mg a day in two doses.' } }],
  },
  {
    name: 'Gabapentin', genericName: 'Gabapentin', categories: ['anticonvulsants', 'analgesics'],
    aliases: ['Neurontin'],
    instructions: 'Can cause drowsiness and dizziness: do not drive until you know how it affects you; no alcohol. Do not stop suddenly. Leave 2 hours between this and antacids. Can be misused: take only as prescribed.',
    renal: 'eGFR 50–79: 600–1800 mg a day; 30–49: 300–900 mg a day; 15–29: 150–600 mg a day; under 15: 150–300 mg a day.',
    elderly: 'Start low; dizziness and falls.',
    routes: [{
      route: 'oral', options: ['100 mg', '300 mg', '400 mg', '600 mg'], frequencies: ['8 hourly', 'At night', '12 hourly'],
      adult: { dose: '300 mg', frequency: '8 hourly', duration: 'Ongoing', maxDaily: '3.6 g', note: 'Start 300 mg once on day 1, twice on day 2, three times on day 3; then increase by 300 mg a day every 2–3 days.' },
      // Owner confirmed 21 Dec 2026: BNFc epilepsy 6–11 years: 10 mg/kg on day 1 rising to 25–35 mg/kg a day in three doses; caps chosen here.
      child: { weight: { unit: 'mg', perKg: 10, maxPerDose: 900, maxPerKgPerDay: 35, maxPerDay: 2400, round: 25 }, frequency: '8 hourly', minAgeMonths: 72, avoidReason: 'Not under 6 years.' },
      byCategory: { analgesics: { adult: { dose: '300 mg', frequency: '8 hourly', duration: 'Ongoing', maxDaily: '3.6 g', note: 'Neuropathic pain: titrate from 300 mg on day 1 as for epilepsy.' }, child: { avoid: true, avoidReason: 'Not licensed for neuropathic pain in children.' } } },
    }],
  },
  {
    name: 'Pregabalin', genericName: 'Pregabalin', categories: ['anticonvulsants', 'analgesics'],
    aliases: ['Lyrica'],
    instructions: 'Can cause drowsiness, dizziness and weight gain: do not drive until you know how it affects you; no alcohol. Do not stop suddenly. Can be misused: take only as prescribed.',
    renal: 'eGFR 30–60: 75–300 mg a day; 15–30: 25–150 mg a day; under 15: 25–75 mg a day.',
    elderly: 'Start 25–50 mg twice a day.',
    routes: [{
      route: 'oral', options: ['25 mg', '50 mg', '75 mg', '150 mg', '300 mg'], frequencies: ['12 hourly', '8 hourly', 'At night'],
      adult: { dose: '75 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '600 mg', note: 'Increase to 150 mg twice a day after 3–7 days, then up to 300 mg twice a day.' },
      child: { avoid: true, avoidReason: 'Not licensed under 18.' },
    }],
  },
  {
    name: 'Ethosuximide', genericName: 'Ethosuximide', categories: ['anticonvulsants'],
    aliases: ['Zarontin'],
    instructions: ANTIEPILEPTIC_INSTRUCTIONS + ' Get help for sore throat, fever or bruising.',
    routes: [{
      route: 'oral', options: ['250 mg', '250 mg/5 mL'], frequencies: ['12 hourly', 'Once daily'],
      adult: { dose: '250 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '2 g', note: 'Absence seizures: start 500 mg a day; increase by 250 mg every 4–7 days; usual 1–1.5 g a day.' },
      child: { weight: { unit: 'mg', perKg: 5, maxPerDose: 500, maxPerKgPerDay: 40, maxPerDay: 1500, round: 25 }, frequency: '12 hourly', minAgeMonths: 1, avoidReason: 'Neonates: specialist only.' },
    }],
  },

  // ── Muscle relaxants ──────────────────────────────────────────────────
  {
    name: 'Baclofen', genericName: 'Baclofen', categories: ['muscleTissue'],
    aliases: ['Lioresal'],
    instructions: 'Take with or after food. Can cause drowsiness: no alcohol. Do not stop suddenly (fits, hallucinations): the dose is reduced over 1–2 weeks.',
    renal: 'Use smaller doses (e.g. 5 mg a day) if eGFR is under 50; avoid in end-stage disease.', elderly: 'Start low; increase slowly.',
    routes: [{
      route: 'oral', options: ['5 mg', '10 mg', '25 mg'], frequencies: ['8 hourly'],
      adult: { dose: '5 mg', frequency: '8 hourly', duration: 'Ongoing', maxDaily: '100 mg', note: 'Increase gradually every 3 days; usual 20 mg three times a day.' },
      // Owner confirmed 21 Dec 2026: BNFc starts 300 micrograms/kg a day and builds to 0.75–2 mg/kg a day; the low maintenance dose is used.
      child: { weight: { unit: 'mg', perKgPerDay: 0.75, maxPerDay: 40, round: 1 }, frequency: '8 hourly', minAgeMonths: 12, avoidReason: 'Under 1 year: specialist only.' },
    }],
  },
  {
    name: 'Tizanidine', genericName: 'Tizanidine', categories: ['muscleTissue'],
    aliases: ['Zanaflex', 'Sirdalud'],
    instructions: 'Can cause drowsiness and low blood pressure: no alcohol. Do not take with ciprofloxacin or fluvoxamine. Liver blood tests are checked.',
    renal: 'eGFR under 25: 2 mg once a day, increase slowly.', hepatic: 'Avoid in severe liver disease.',
    routes: [{ route: 'oral', options: ['2 mg', '4 mg'], frequencies: ['8 hourly', '6 hourly', 'Once daily'], adult: { dose: '2 mg', frequency: '8 hourly', duration: '14 days', maxDaily: '36 mg', note: 'Start 2 mg a day; increase by 2 mg every 3–4 days; usual 24 mg a day in 3–4 doses.' }, child: { avoid: true, avoidReason: 'Not for children.' } }],
  },
  {
    name: 'Carisoprodol', genericName: 'Carisoprodol', categories: ['muscleTissue'],
    aliases: ['Soma'],
    instructions: 'Causes drowsiness: no alcohol or driving. For 2–3 weeks only: can be habit-forming.',
    hepatic: 'Avoid in liver disease.', elderly: 'Avoid if possible.',
    routes: [{ route: 'oral', options: ['250 mg', '350 mg'], adult: { dose: '350 mg', frequency: '8 hourly', duration: '14 days', maxDaily: '1.4 g', note: 'Acute painful muscle spasm; can also be given at bedtime.' }, child: { avoid: true, avoidReason: 'Not for children.' } }],
  },
  {
    name: 'Orphenadrine', genericName: 'Orphenadrine Citrate', categories: ['muscleTissue'],
    aliases: ['Norflex'],
    instructions: 'Can cause dry mouth, blurred vision and drowsiness. Avoid in glaucoma or difficulty passing urine.',
    elderly: 'Avoid if possible (confusion, urinary retention).',
    // Owner confirmed 21 Dec 2026: BNF lists orphenadrine for parkinsonism only; 100 mg twice a day is the muscle-relaxant dose in local practice.
    routes: [{ route: 'oral', adult: { dose: '100 mg', frequency: '12 hourly', duration: '7 days', maxDaily: '200 mg' }, child: { avoid: true, avoidReason: 'Not for children.' } }],
  },
  {
    name: 'Methocarbamol', genericName: 'Methocarbamol', categories: ['muscleTissue'],
    aliases: ['Robaxin'],
    instructions: 'Can cause drowsiness: no alcohol or driving. Urine may turn dark; this is harmless.',
    renal: 'Avoid the injection in kidney impairment (contains polyethylene glycol).', elderly: 'Half the dose (750 mg four times a day).', hepatic: 'Reduce the dose.',
    routes: [
      // Owner confirmed 21 Dec 2026: BNF gives 1.5 g four times a day (6 g a day); the old catalogue said 4 g a day.
      { route: 'oral', options: ['500 mg', '750 mg', '1.5 g'], adult: { dose: '1.5 g', frequency: '6 hourly', duration: '7 days', maxDaily: '6 g' }, child: { avoid: true, avoidReason: 'Not for children.' } },
      { route: 'intravenous', adult: { dose: '1 g', frequency: '8 hourly', duration: '3 days', maxDaily: '3 g', note: 'Max 3 days; then by mouth.' }, child: { avoid: true, avoidReason: 'Not for children.' }, instructions: 'Slow IV, no faster than 300 mg a minute; patient lying down.' },
    ],
  },
  {
    name: 'Chlorzoxazone', genericName: 'Chlorzoxazone', categories: ['muscleTissue'],
    aliases: ['Myoril', 'Relaxon'],
    instructions: 'Take with food. Can cause drowsiness. Urine may turn orange or red; this is harmless. Get help for yellow eyes or dark urine with tiredness (liver).',
    hepatic: 'Avoid in liver disease.',
    // Owner confirmed 21 Dec 2026: not in the BNF; dose from US labelling (250–750 mg three or four times a day). Often sold with paracetamol.
    routes: [{ route: 'oral', options: ['250 mg', '500 mg'], adult: { dose: '500 mg', frequency: '8 hourly', duration: '7 days', maxDaily: '3 g' }, child: { avoid: true, avoidReason: 'Not for children in this list.' } }],
  },
  {
    name: 'Tolperisone', genericName: 'Tolperisone', categories: ['muscleTissue'],
    aliases: ['Mydocalm'],
    instructions: 'Take after meals with water. Stop and get help for a rash, swelling or difficulty breathing (allergy).',
    renal: 'Use with caution; increase slowly.', hepatic: 'Use with caution.',
    // Owner confirmed 21 Dec 2026: not in the BNF; EMA-restricted to post-stroke spasticity (150 mg three times a day).
    routes: [{ route: 'oral', options: ['50 mg', '150 mg'], adult: { dose: '150 mg', frequency: '8 hourly', duration: '14 days', maxDaily: '450 mg' }, child: { avoid: true, avoidReason: 'Not for children.' } }],
  },
  {
    name: 'Eperisone', genericName: 'Eperisone Hydrochloride', categories: ['muscleTissue'],
    aliases: ['Myonal'],
    instructions: 'Take after meals. Can cause drowsiness and dizziness.',
    // Owner confirmed 21 Dec 2026: not in the BNF; dose from Japanese/Indian labelling (50 mg three times a day after meals).
    routes: [{ route: 'oral', adult: { dose: '50 mg', frequency: '8 hourly', duration: '14 days', maxDaily: '150 mg' }, child: { avoid: true, avoidReason: 'Not for children.' } }],
  },
  {
    name: 'Dantrolene', genericName: 'Dantrolene Sodium', categories: ['muscleTissue'],
    aliases: ['Dantrium'],
    instructions: 'Can cause drowsiness and weakness; avoid strong sunlight. Get help for yellow eyes or dark urine (liver).',
    hepatic: 'Avoid in liver disease.',
    routes: [
      { route: 'oral', options: ['25 mg', '100 mg'], frequencies: ['Once daily', '6 hourly', '8 hourly'], adult: { dose: '25 mg', frequency: 'Once daily', duration: '7 days', maxDaily: '400 mg', note: 'Chronic spasticity: increase weekly to 75 mg three times a day; max 100 mg four times a day.' }, child: { avoid: true, avoidReason: 'Oral dantrolene is not for children in this list.' } },
      {
        route: 'intravenous', frequencies: ['Once only'],
        adult: { dose: '2.5 mg/kg', frequency: 'Once only', weight: { unit: 'mg', perKg: 2.5, maxPerDose: 300, maxPerKgPerDay: 10, round: 20 }, note: 'Malignant hyperthermia: 2–3 mg/kg rapidly, then 1 mg/kg repeated to a total of 10 mg/kg.' },
        child: { weight: { unit: 'mg', perKg: 2.5, maxPerDose: 300, maxPerKgPerDay: 10, round: 20 }, frequency: 'Once only', note: 'Malignant hyperthermia: as for adults.' },
        instructions: 'Malignant hyperthermia: each 20 mg vial is mixed with 60 mL water for injection; give rapidly into a large vein. Stop all trigger agents.',
      },
    ],
  },
  // ── Batch 1 (Dec 2026): from the formulary's medicines with no dosing. Owner review: docs/dosing-review/batch-1.md
  {
    name: 'Temazepam', genericName: 'Temazepam', categories: ['sedatives'],
    instructions: BENZO_INSTRUCTIONS,
    renal: 'Start with a smaller dose in severe kidney impairment.', elderly: '10 mg (max 20 mg); high risk of falls, confusion and over-sedation.', hepatic: BENZO_HEPATIC,
    routes: [{
      route: 'oral', options: ['10 mg', '20 mg'], frequencies: ['At night', 'Once only'],
      adult: { dose: '10 mg', frequency: 'At night', duration: '7 days', maxDaily: '40 mg', note: 'Insomnia: 10–20 mg at bedtime (up to 40 mg in exceptional cases), short term only. Premedication: 10–20 mg 1 hour before surgery.' },
    }],
  },
  // ── Batch 2 (Dec 2026): docs/dosing-review/batch-2.md ───────────────────
  {
    name: 'Procyclidine', genericName: 'Procyclidine Hydrochloride', categories: ['others'],
    aliases: ['Kemadrin'],
    instructions: 'Can cause dry mouth, blurred vision, constipation and confusion. Do not stop suddenly after regular use.',
    elderly: 'Confusion is more likely: use the lowest dose.',
    routes: [
      { route: 'oral', options: ['2.5 mg', '5 mg'], frequencies: ['8 hourly'], adult: { dose: '2.5 mg', frequency: '8 hourly', maxDaily: '30 mg', note: 'Drug-induced parkinsonism: 2.5 mg three times a day, increased by 2.5–5 mg a day every 2–3 days; usually 10–30 mg a day.' } },
      { route: 'intramuscular', frequencies: ['Once only'], adult: { dose: '5 mg', frequency: 'Once only', maxDaily: '20 mg', note: 'Acute dystonia (e.g. after metoclopramide): 5–10 mg; repeat after 20 minutes if needed; max 20 mg a day.' } },
    ],
  },
  {
    name: 'Melatonin', genericName: 'Melatonin', categories: ['sedatives'],
    aliases: ['Circadin'],
    instructions: 'Take 1–2 hours before bedtime, after food; swallow modified-release tablets whole. Do not drive if drowsy.',
    renal: 'Use with care.', hepatic: 'Avoid in liver impairment (cleared slowly).',
    routes: [{ route: 'oral', options: ['2 mg', '3 mg', '5 mg'], adult: { dose: '2 mg', frequency: 'At night', duration: '13 weeks', note: 'Insomnia, 55 years and over: 2 mg modified-release for up to 13 weeks. Other uses and ages (unlicensed): enter the dose yourself.' } }],
  },
  {
    name: 'Oxcarbazepine', genericName: 'Oxcarbazepine', categories: ['anticonvulsants'],
    aliases: ['Trileptal'],
    instructions: ANTIEPILEPTIC_INSTRUCTIONS + ' Can lower sodium: report confusion, headache or drowsiness. Can stop hormonal contraception working.',
    renal: 'eGFR under 30: start at 300 mg once daily and increase slowly.', elderly: 'Check sodium.', hepatic: 'Severe impairment: use with care.',
    routes: [{ route: 'oral', options: ['150 mg', '300 mg', '600 mg'], frequencies: ['12 hourly'], adult: { dose: '300 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '2.4 g', note: 'Starting dose: 300 mg twice daily, increased by up to 600 mg a day at weekly intervals; usual 0.6–2.4 g a day. Already on it: continue the patient\'s own dose.' } }],
  },
  {
    name: 'Lacosamide', genericName: 'Lacosamide', categories: ['anticonvulsants'],
    aliases: ['Vimpat'],
    instructions: ANTIEPILEPTIC_INSTRUCTIONS + ' Dizziness is common. Report a slow or irregular heartbeat or fainting.',
    renal: 'eGFR under 30: max 250 mg a day; increase with care.', hepatic: 'Severe impairment: increase with care.',
    routes: (['oral', 'intravenous'] as const).map(route => ({
      route, options: ['50 mg', '100 mg', '150 mg', '200 mg'], frequencies: ['12 hourly'],
      adult: { dose: '50 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '600 mg', note: 'Starting dose (focal seizures): 50 mg twice daily, increased weekly by 50 mg twice daily; usual 100–200 mg twice daily (max 300 mg twice daily). IV: the same dose as by mouth, over 15–60 minutes. Already on it: continue the patient\'s own dose.' },
    })),
  },
];
