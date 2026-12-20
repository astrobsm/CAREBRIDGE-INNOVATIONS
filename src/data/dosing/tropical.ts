/**
 * Antimalarials, antiparasitics (anthelmintics, antiprotozoals, scabicides)
 * and antiretrovirals (categories: antimalarials, antiparasitics,
 * antiretrovirals; permethrin and benzyl benzoate also topicalAgents;
 * nitazoxanide also antidiarrheals). Metronidazole, tinidazole, doxycycline,
 * clindamycin and co-trimoxazole are in antiinfectives.ts (tagged into these
 * categories there).
 *
 * Sources: BNF 89–90 (Malaria; Helminth infections; HIV infection), BNFc
 * 2025–26, WHO Guidelines for Malaria (2023–24) and WHO Model List 2023
 * (sections 6.1–6.5), Nigeria National Guidelines for Diagnosis and Treatment
 * of Malaria (NMEP, 2020), Nigeria National Guidelines for HIV Prevention,
 * Treatment and Care (NASCP, 2020), Nigeria Standard Treatment Guidelines,
 * Nigeria Essential Medicines List (2020).
 */
import type { DrugRecord } from './types';

const ACT_INSTRUCTIONS = 'Finish the whole 3-day course even if you feel better. If you vomit within 30 minutes, repeat the dose; within 30–60 minutes, repeat half. Come back if the fever has not settled after 3 days.';
const ARV_INSTRUCTIONS = 'Take at the same time every day, with or without food; never miss, stop or share doses. If you miss a dose, take it when you remember unless the next dose is due within 12 hours. Keep clinic visits for viral load checks.';
const DTG_SEPARATE = ' Take it 2 hours before or 6 hours after antacids, or iron, calcium, zinc or magnesium supplements (or with a meal if taking iron or calcium together).';
const TDF_RENAL = 'Tenofovir (TDF): avoid fixed-dose combinations if eGFR is under 50; check creatinine at baseline and yearly.';
/** The top of the children's age range (16 years), in months. */
const ADULT_TO = 192;
/** WHO malaria guidelines: artesunate-mefloquine once daily for 3 days, by weight. */
const ASMQ_BANDS = [
  { minKg: 5, maxKg: 9, dose: '1 tablet (25/55 mg)' },
  { minKg: 9, maxKg: 18, dose: '2 tablets (25/55 mg)' },
  { minKg: 18, maxKg: 30, dose: '1 tablet (100/220 mg)' },
  { minKg: 30, maxKg: 400, dose: '2 tablets (200/440 mg)' },
];

const AL_BANDS = [
  { minKg: 5, maxKg: 15, dose: '1 tablet (20/120 mg)' },
  { minKg: 15, maxKg: 25, dose: '2 tablets (40/240 mg)' },
  { minKg: 25, maxKg: 35, dose: '3 tablets (60/360 mg)' },
  { minKg: 35, maxKg: 400, dose: '4 tablets (80/480 mg)' },
];

export const TROPICAL_DRUGS: DrugRecord[] = [
  // ── Antimalarials ────────────────────────────────────────────────────────
  {
    name: 'Artemether-Lumefantrine', genericName: 'Artemether-Lumefantrine', categories: ['antimalarials'],
    aliases: ['Coartem', 'Lonart', 'Amatem', 'Artemether/Lumefantrine'],
    instructions: 'Take with food or a milky drink (fat helps absorption). ' + ACT_INSTRUCTIONS,
    maxDaily: 'Max 4 tablets (80/480 mg) a dose, 6 doses a course',
    routes: [{
      route: 'oral', options: ['1 tablet (20/120 mg)', '2 tablets', '3 tablets', '4 tablets (80/480 mg)'], frequencies: ['12 hourly'],
      adult: {
        dose: '4 tablets (80/480 mg)', frequency: '12 hourly', duration: '3 days', weightBands: AL_BANDS,
        note: '6 doses: the first two 8 hours apart on day 1 (0 and 8 h), then 12 hourly on days 2 and 3.',
      },
      child: {
        weightBands: AL_BANDS, frequency: '12 hourly', duration: '3 days',
        note: 'Dispersible tablets for young children. 6 doses: 0 and 8 hours on day 1, then 12 hourly on days 2 and 3. Not under 5 kg.',
      },
    }],
  },
  {
    name: 'Artesunate', genericName: 'Artesunate', categories: ['antimalarials'],
    aliases: ['Artesun', 'Artesunate Injection'],
    instructions: 'Severe malaria: injection at 0, 12 and 24 hours, then once daily until the patient can take tablets (at least 24 hours of injections), then a full 3-day ACT course.',
    maxDaily: 'By weight (2.4 mg/kg a dose; 3 mg/kg under 20 kg)',
    routes: [
      {
        route: 'intravenous', frequencies: ['12 hourly', 'Once daily'],
        adult: {
          dose: '2.4 mg/kg', frequency: '12 hourly', duration: '1 day',
          // Owner confirmed 21 Dec 2026: WHO sets no maximum dose; a 300 mg cap (125 kg) and 10 mg rounding are used here.
          weight: { unit: 'mg', perKg: 2.4, maxPerDose: 300, round: 10 },
          note: 'At 0, 12 and 24 hours, then once daily until oral treatment is possible; then a full ACT course.',
        },
        child: {
          weight: [
            { unit: 'mg', perKg: 3, maxPerDose: 60, round: 5, maxKg: 20 },
            { unit: 'mg', perKg: 2.4, maxPerDose: 300, round: 10, minKg: 20 },
          ],
          frequency: '12 hourly', duration: '1 day',
          note: '3 mg/kg under 20 kg (WHO). At 0, 12 and 24 hours, then once daily until oral treatment is possible.',
        },
        instructions: 'Reconstitute with the bicarbonate diluent, then dilute with sodium chloride 0.9% (10 mg/mL for IV); give slowly over 1–2 minutes. Use within 1 hour of mixing.',
      },
      {
        route: 'intramuscular', frequencies: ['12 hourly', 'Once daily'],
        adult: { dose: '2.4 mg/kg', frequency: '12 hourly', duration: '1 day', weight: { unit: 'mg', perKg: 2.4, maxPerDose: 300, round: 10 }, note: 'At 0, 12 and 24 hours, then once daily.' },
        child: {
          weight: [
            { unit: 'mg', perKg: 3, maxPerDose: 60, round: 5, maxKg: 20 },
            { unit: 'mg', perKg: 2.4, maxPerDose: 300, round: 10, minKg: 20 },
          ],
          frequency: '12 hourly', duration: '1 day',
        },
        instructions: 'Dilute to 20 mg/mL and inject into the front of the thigh. Use within 1 hour of mixing.',
      },
      {
        route: 'rectal', options: ['50 mg', '100 mg', '200 mg'], frequencies: ['Once only'],
        adult: { dose: '400 mg', frequency: 'Once only', duration: '1 day', note: 'Pre-referral only, when injection is not possible; refer at once.' },
        child: {
          weightBands: [
            { minKg: 5, maxKg: 9, dose: '50 mg' },
            { minKg: 9, maxKg: 20, dose: '100 mg' },
            { minKg: 20, maxKg: 30, dose: '200 mg' },
            { minKg: 30, maxKg: 40, dose: '300 mg' },
            { minKg: 40, maxKg: 400, dose: '400 mg' },
          ],
          frequency: 'Once only', duration: '1 day', note: 'Pre-referral (about 10 mg/kg) for children under 6 years who cannot take tablets; refer at once.',
        },
        instructions: 'Insert the suppository; hold the buttocks together for 10 minutes. If it comes out within 30 minutes, insert another. Go to hospital straight away.',
      },
      {
        route: 'oral', options: ['50 mg', '100 mg'],
        adult: { dose: '200 mg', frequency: 'Once daily', duration: '3 days', note: 'Never alone: only with a partner drug (e.g. amodiaquine) as an ACT.' },
        child: { weight: { unit: 'mg', perKg: 4, maxPerDose: 200, round: 25 }, frequency: 'Once daily', duration: '3 days', note: 'Only with a partner drug.' },
        instructions: 'Never take artesunate tablets on their own: always with the partner medicine prescribed. Finish the 3-day course.',
      },
    ],
  },
  {
    name: 'Artemether Injection', genericName: 'Artemether', categories: ['antimalarials'],
    aliases: ['Paluther', 'Gvither', 'Artemether'],
    instructions: 'Severe malaria when artesunate is not available. Switch to a full 3-day oral ACT course as soon as the patient can swallow.',
    routes: [{
      route: 'intramuscular', frequencies: ['Once only', 'Once daily'],
      // Owner confirmed 21 Dec 2026: the loading dose (3.2 mg/kg) is suggested; from day 2 the prescriber changes it to 1.6 mg/kg once daily.
      adult: { dose: '3.2 mg/kg', frequency: 'Once only', duration: '1 day', weight: { unit: 'mg', perKg: 3.2, maxPerDose: 320, round: 10 }, note: 'Loading 3.2 mg/kg, then 1.6 mg/kg once daily until oral treatment is possible. Artesunate is preferred (WHO).' },
      child: { weight: { unit: 'mg', perKg: 3.2, maxPerDose: 320, round: 5 }, frequency: 'Once only', duration: '1 day', note: 'Loading 3.2 mg/kg, then 1.6 mg/kg once daily.' },
      instructions: 'Oily injection: deep IM into the front of the thigh; use a 1 mL syringe for small doses.',
    }],
  },
  {
    name: 'Dihydroartemisinin-Piperaquine', genericName: 'Dihydroartemisinin-Piperaquine', categories: ['antimalarials'],
    aliases: ['P-Alaxin', 'Eurartesim', 'Duo-Cotecxin', 'DHA-PPQ'],
    instructions: 'Take with water on an empty stomach: no food for 3 hours before and 3 hours after each dose. ' + ACT_INSTRUCTIONS + ' Can affect the heart rhythm: tell the doctor about heart disease or other heart-rhythm medicines.',
    routes: [{
      route: 'oral', options: ['1 tablet (40/320 mg)', '2 tablets', '3 tablets', '4 tablets'],
      adult: {
        dose: '3 tablets (120/960 mg)', frequency: 'Once daily', duration: '3 days',
        weightBands: [
          { minKg: 36, maxKg: 60, dose: '3 tablets (120/960 mg)' },
          { minKg: 60, maxKg: 80, dose: '4 tablets (160/1280 mg)' },
          { minKg: 80, maxKg: 400, dose: '5 tablets (200/1600 mg)' },
        ],
      },
      child: {
        weightBands: [
          { minKg: 5, maxKg: 8, dose: '½ tablet (20/160 mg)' },
          { minKg: 8, maxKg: 11, dose: '¾ tablet (30/240 mg)' },
          { minKg: 11, maxKg: 17, dose: '1 tablet (40/320 mg)' },
          { minKg: 17, maxKg: 25, dose: '1½ tablets (60/480 mg)' },
          { minKg: 25, maxKg: 36, dose: '2 tablets (80/640 mg)' },
          { minKg: 36, maxKg: 60, dose: '3 tablets (120/960 mg)' },
          { minKg: 60, maxKg: 80, dose: '4 tablets (160/1280 mg)' },
        ],
        frequency: 'Once daily', duration: '3 days',
      },
    }],
  },
  {
    name: 'Artesunate-Amodiaquine', genericName: 'Artesunate-Amodiaquine', categories: ['antimalarials'],
    aliases: ['Coarsucam', 'Camoquin Plus', 'ASAQ'],
    instructions: 'Take with or after food. ' + ACT_INSTRUCTIONS + ' Not with efavirenz or zidovudine. Report yellow eyes, sore throat or unusual tiredness.',
    hepatic: 'Avoid in liver disease (amodiaquine).',
    routes: [{
      route: 'oral',
      adult: {
        dose: '2 tablets (200/540 mg)', frequency: 'Once daily', duration: '3 days',
        weightBands: [
          { minKg: 18, maxKg: 36, dose: '1 tablet (100/270 mg)' },
          { minKg: 36, maxKg: 400, dose: '2 tablets (200/540 mg)' },
        ],
      },
      child: {
        weightBands: [
          { minKg: 4.5, maxKg: 9, dose: '1 tablet (25/67.5 mg)' },
          { minKg: 9, maxKg: 18, dose: '1 tablet (50/135 mg)' },
          { minKg: 18, maxKg: 36, dose: '1 tablet (100/270 mg)' },
          { minKg: 36, maxKg: 400, dose: '2 tablets (100/270 mg)' },
        ],
        frequency: 'Once daily', duration: '3 days',
      },
    }],
  },
  {
    name: 'Pyronaridine-Artesunate', genericName: 'Pyronaridine-Artesunate', categories: ['antimalarials'],
    aliases: ['Pyramax', 'Artesunate-Pyronaridine'],
    instructions: 'Take with or without food, once a day. ' + ACT_INSTRUCTIONS,
    hepatic: 'Avoid in liver disease; not for a repeat course within 2 months.',
    routes: [{
      route: 'oral',
      adult: {
        dose: '3 tablets (540/180 mg)', frequency: 'Once daily', duration: '3 days',
        weightBands: [
          { minKg: 20, maxKg: 24, dose: '1 tablet (180/60 mg)' },
          { minKg: 24, maxKg: 45, dose: '2 tablets (360/120 mg)' },
          { minKg: 45, maxKg: 65, dose: '3 tablets (540/180 mg)' },
          { minKg: 65, maxKg: 400, dose: '4 tablets (720/240 mg)' },
        ],
      },
      child: {
        weightBands: [
          { minKg: 5, maxKg: 8, dose: '1 sachet granules (60/20 mg)' },
          { minKg: 8, maxKg: 15, dose: '2 sachets granules (120/40 mg)' },
          { minKg: 15, maxKg: 20, dose: '3 sachets granules (180/60 mg)' },
          { minKg: 20, maxKg: 24, dose: '1 tablet (180/60 mg)' },
          { minKg: 24, maxKg: 45, dose: '2 tablets (360/120 mg)' },
        ],
        frequency: 'Once daily', duration: '3 days',
      },
    }],
  },
  {
    name: 'Quinine', genericName: 'Quinine', categories: ['antimalarials'],
    aliases: ['Quinine Sulphate', 'Quinine Dihydrochloride'],
    instructions: 'Tablets: take with food and finish 7 days. Ringing in the ears, nausea and blurred vision are common. Low blood sugar can occur: eat regularly; glucose is checked while on the drip.',
    renal: 'Severe kidney failure, or after 48 hours of IV treatment: reduce the IV dose by one-third (5–7 mg/kg).',
    maxDaily: '1.8 g',
    routes: [
      {
        route: 'intravenous', frequencies: ['8 hourly'],
        adult: {
          dose: '10 mg/kg', frequency: '8 hourly', duration: '2 days', maxDaily: '1.8 g',
          weight: { unit: 'mg', perKg: 10, maxPerDose: 700, maxPerDay: 1800, round: 10 },
          note: 'Loading 20 mg/kg over 4 hours unless quinine or mefloquine was given in the last 12–24 hours. Switch to tablets (or an ACT) when able.',
        },
        child: { weight: { unit: 'mg', perKg: 10, maxPerDose: 700, maxPerDay: 1800, round: 10 }, frequency: '8 hourly', duration: '2 days', note: 'Loading 20 mg/kg over 4 hours (as for adults). Monitor blood glucose.' },
        instructions: 'Dilute in 5–10 mL/kg of 5% glucose and infuse over 4 hours; never as a bolus. Check blood glucose 4 hourly.',
      },
      {
        route: 'oral', options: ['300 mg', '600 mg'],
        adult: { dose: '600 mg', frequency: '8 hourly', duration: '7 days', maxDaily: '1.8 g', note: 'With doxycycline or clindamycin for 7 days.' },
        child: { weight: { unit: 'mg', perKg: 10, maxPerDose: 600, maxPerDay: 1800, round: 50 }, frequency: '8 hourly', duration: '7 days', note: 'With clindamycin in children.' },
      },
    ],
  },
  {
    name: 'Chloroquine', genericName: 'Chloroquine Phosphate', categories: ['antimalarials'],
    aliases: ['Nivaquine'],
    instructions: 'Take with food. Not for falciparum malaria in Nigeria (resistance). Itching is common in Africans and is not an allergy. Long-term use needs eye checks.',
    renal: 'Reduce the dose if eGFR is under 10.',
    routes: [{
      route: 'oral', options: ['150 mg base', '300 mg base'], frequencies: ['Once daily', 'Weekly'],
      adult: { dose: '600 mg base', frequency: 'Once daily', duration: '3 days', note: 'Non-falciparum malaria: 10 mg base/kg on days 1 and 2, 5 mg/kg on day 3 (total 25 mg/kg). Prophylaxis (where still useful): 300 mg base weekly.' },
      // Owner confirmed 21 Dec 2026: day 3 is half the dose; the suggestion is the day 1–2 dose.
      child: { weight: { unit: 'mg', perKg: 10, maxPerDose: 600, round: 25 }, frequency: 'Once daily', duration: '3 days', note: 'Day 3: 5 mg/kg.' },
    }],
  },
  {
    name: 'Mefloquine', genericName: 'Mefloquine', categories: ['antimalarials'],
    aliases: ['Lariam'],
    instructions: 'Take once a week on the same day, after food, with plenty of water. Start 2–3 weeks before travel and continue for 4 weeks after return. Stop and get advice for anxiety, low mood, nightmares or confusion.',
    routes: [{
      route: 'oral', frequencies: ['Weekly'],
      adult: { dose: '250 mg', frequency: 'Weekly', duration: 'Ongoing', maxDaily: '250 mg', note: 'Prophylaxis only. Avoid with a history of depression, psychiatric illness or epilepsy.' },
      child: {
        weightBands: [
          { minKg: 5, maxKg: 16, dose: '62.5 mg (¼ tablet)' },
          { minKg: 16, maxKg: 25, dose: '125 mg (½ tablet)' },
          { minKg: 25, maxKg: 45, dose: '187.5 mg (¾ tablet)' },
          { minKg: 45, maxKg: 400, dose: '250 mg' },
        ],
        frequency: 'Weekly', duration: 'Ongoing', note: 'Not under 5 kg.',
      },
    }],
  },
  {
    name: 'Sulfadoxine-Pyrimethamine', genericName: 'Sulfadoxine-Pyrimethamine', categories: ['antimalarials'],
    aliases: ['Fansidar', 'Maloxine'],
    instructions: 'Swallow the tablets together with water. Do not take with co-trimoxazole. Stop and get help at once for any rash, mouth ulcers or peeling skin.',
    renal: 'Avoid in severe kidney impairment.',
    routes: [{
      route: 'oral', frequencies: ['Once only'],
      adult: { dose: '3 tablets (1500/75 mg)', frequency: 'Once only', duration: '1 day', maxDaily: 'Max 3 tablets a dose', note: 'IPTp: 3 tablets under direct observation at each antenatal visit from 13 weeks, at least 1 month apart. Not with co-trimoxazole; folic acid 0.4 mg can continue (avoid 5 mg).' },
      child: {
        bands: [
          { minMonths: 3, maxMonths: 12, dose: '½ tablet (250/12.5 mg)' },
          { minMonths: 12, maxMonths: 60, dose: '1 tablet (500/25 mg)' },
        ],
        frequency: 'Once only', duration: '1 day', minAgeMonths: 3, avoidReason: 'Not under 3 months.',
        note: 'Seasonal malaria chemoprevention (with amodiaquine), monthly in the rainy season.',
      },
    }],
  },
  {
    name: 'Amodiaquine', genericName: 'Amodiaquine', categories: ['antimalarials'],
    aliases: ['Camoquin'],
    instructions: 'Take with or after food. For seasonal chemoprevention: with sulfadoxine-pyrimethamine on day 1, then amodiaquine alone on days 2 and 3.',
    hepatic: 'Avoid in liver disease.',
    routes: [{
      route: 'oral',
      adult: { dose: '600 mg', frequency: 'Once daily', duration: '3 days', note: 'Only in combination (with artesunate or SP).' },
      child: {
        bands: [
          { minMonths: 3, maxMonths: 12, dose: '76.5 mg' },
          { minMonths: 12, maxMonths: 60, dose: '153 mg' },
        ],
        frequency: 'Once daily', duration: '3 days', minAgeMonths: 3, avoidReason: 'Not under 3 months.',
        note: 'Seasonal malaria chemoprevention doses (with SP on day 1).',
      },
    }],
  },
  {
    name: 'Proguanil', genericName: 'Proguanil Hydrochloride', categories: ['antimalarials'],
    aliases: ['Paludrine'],
    instructions: 'Take after food at the same time each day. Start 1 week before travel and continue 4 weeks after return. Mouth ulcers can occur.',
    renal: 'eGFR 20–59: 100 mg daily; 10–19: 50 mg every other day; under 10: 50 mg weekly.',
    routes: [{
      route: 'oral',
      adult: { dose: '200 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '200 mg', note: 'Prophylaxis, usually with chloroquine.' },
      child: {
        bands: [
          { minMonths: 3, maxMonths: 12, dose: '25 mg' },
          { minMonths: 12, maxMonths: 48, dose: '50 mg' },
          { minMonths: 48, maxMonths: 96, dose: '75 mg' },
          { minMonths: 96, maxMonths: 156, dose: '100 mg' },
          { minMonths: 156, maxMonths: ADULT_TO, dose: '200 mg' },
        ],
        frequency: 'Once daily', duration: 'Ongoing', minAgeMonths: 3, avoidReason: 'Not under 12 weeks in this list.',
      },
    }],
  },
  {
    name: 'Atovaquone-Proguanil', genericName: 'Atovaquone-Proguanil', categories: ['antimalarials'],
    aliases: ['Malarone'],
    instructions: 'Take with food or a milky drink at the same time each day. Prophylaxis: start 1–2 days before travel and continue for 7 days after return.',
    renal: 'Avoid for prophylaxis if eGFR is under 30.',
    routes: [{
      route: 'oral', options: ['1 tablet (250/100 mg)', '4 tablets (1 g/400 mg)'],
      adult: { dose: '1 tablet (250/100 mg)', frequency: 'Once daily', duration: 'Ongoing', note: 'Treatment of uncomplicated malaria: 4 tablets once daily for 3 days.' },
      child: {
        weightBands: [
          { minKg: 11, maxKg: 21, dose: '1 paediatric tablet (62.5/25 mg)' },
          { minKg: 21, maxKg: 31, dose: '2 paediatric tablets' },
          { minKg: 31, maxKg: 41, dose: '3 paediatric tablets' },
          { minKg: 41, maxKg: 400, dose: '1 tablet (250/100 mg)' },
        ],
        frequency: 'Once daily', duration: 'Ongoing', note: 'Prophylaxis doses; not under 11 kg.',
      },
    }],
  },
  {
    name: 'Primaquine', genericName: 'Primaquine', categories: ['antimalarials'],
    instructions: 'Take with food. G6PD status must be known first: stop and get help for dark urine, yellow eyes or breathlessness. Not in pregnancy.',
    routes: [{
      route: 'oral', options: ['7.5 mg', '15 mg'],
      adult: { dose: '15 mg', frequency: 'Once daily', duration: '14 days', note: 'P. vivax / ovale radical cure: 0.25–0.5 mg/kg daily for 14 days (BNF: vivax 30 mg daily). Falciparum transmission-blocking: single 0.25 mg/kg dose.' },
      // Owner confirmed 21 Dec 2026: rounding to 2.5 mg assumes split 7.5 mg tablets or a compounded liquid.
      child: { weight: { unit: 'mg', perKg: 0.25, maxPerDose: 15, round: 2.5 }, frequency: 'Once daily', duration: '14 days', minAgeMonths: 6, avoidReason: 'Not under 6 months (WHO).' },
    }],
  },
  // ── Antiparasitics ───────────────────────────────────────────────────────
  {
    name: 'Albendazole', genericName: 'Albendazole', categories: ['antiparasitics'],
    aliases: ['Zentel'],
    instructions: 'Chew or swallow; can be taken with food (a fatty meal helps for tissue infections). Not in the first trimester of pregnancy.',
    routes: [{
      route: 'oral', options: ['200 mg', '400 mg'], frequencies: ['Once only', '12 hourly'],
      adult: { dose: '400 mg', frequency: 'Once only', duration: '1 day', maxDaily: '800 mg', note: 'Hydatid disease / neurocysticercosis: 15 mg/kg/day (max 400 mg 12 hourly) for weeks, specialist.' },
      child: {
        bands: [
          { minMonths: 12, maxMonths: 24, dose: '200 mg' },
          { minMonths: 24, maxMonths: ADULT_TO, dose: '400 mg' },
        ],
        frequency: 'Once only', duration: '1 day', minAgeMonths: 12, avoidReason: 'Not under 1 year.',
      },
    }],
  },
  {
    name: 'Mebendazole', genericName: 'Mebendazole', categories: ['antiparasitics'],
    aliases: ['Vermox'],
    instructions: 'Chew or swallow, with or without food. Threadworm: treat the whole household, repeat after 2 weeks, wash hands and cut nails short.',
    routes: [{
      route: 'oral', options: ['100 mg', '500 mg'], frequencies: ['12 hourly', 'Once only'],
      adult: { dose: '100 mg', frequency: '12 hourly', duration: '3 days', maxDaily: '500 mg', note: 'Single 500 mg dose for mass deworming; threadworm 100 mg once, repeated after 2 weeks.' },
      child: { bands: [{ minMonths: 12, maxMonths: ADULT_TO, dose: '100 mg' }], frequency: '12 hourly', duration: '3 days', minAgeMonths: 12, avoidReason: 'Not under 1 year in this list (BNFc allows threadworm treatment from 6 months).' },
    }],
  },
  {
    name: 'Ivermectin', genericName: 'Ivermectin', categories: ['antiparasitics'],
    aliases: ['Mectizan', 'Stromectol'],
    instructions: 'Take on an empty stomach with water (no food for 2 hours before and after). In onchocerciasis, itching and swelling may flare for a few days.',
    routes: [{
      route: 'oral', options: ['3 mg', '6 mg', '12 mg'], frequencies: ['Once only', 'Weekly'],
      adult: {
        dose: '12 mg', frequency: 'Once only', duration: '1 day',
        // Owner confirmed 21 Dec 2026: no official maximum; a 24 mg cap and 3 mg rounding (tablet strength) are used.
        weight: { unit: 'mg', perKg: 0.2, maxPerDose: 24, round: 3 },
        note: '200 micrograms/kg once (strongyloidiasis: daily for 2 days; scabies: repeat after 7–14 days; onchocerciasis 150 micrograms/kg).',
      },
      child: { weight: { unit: 'mg', perKg: 0.2, maxPerDose: 24, round: 3 }, frequency: 'Once only', duration: '1 day', minAgeMonths: 24, avoidReason: 'Not under 2 years or under 15 kg.' },
    }],
  },
  {
    name: 'Praziquantel', genericName: 'Praziquantel', categories: ['antiparasitics'],
    aliases: ['Biltricide'],
    instructions: 'Swallow the tablets whole with water during a meal. Can cause drowsiness: do not drive that day.',
    routes: [{
      route: 'oral', options: ['600 mg'], frequencies: ['Once only', '8 hourly'],
      adult: { dose: '40 mg/kg', frequency: 'Once only', duration: '1 day', weight: { unit: 'mg', perKg: 40, maxPerDose: 3600, round: 300 }, note: 'Schistosomiasis 40 mg/kg once; tapeworm 5–10 mg/kg once; neurocysticercosis specialist.' },
      child: { weight: { unit: 'mg', perKg: 40, maxPerDose: 3600, round: 150 }, frequency: 'Once only', duration: '1 day', minAgeMonths: 24, avoidReason: 'Not under 2 years in this list.' },
    }],
  },
  {
    name: 'Levamisole', genericName: 'Levamisole', categories: ['antiparasitics'],
    aliases: ['Ketrax'],
    instructions: 'Take as a single dose, with or without food.',
    routes: [{
      route: 'oral', options: ['40 mg', '50 mg', '150 mg'],
      adult: { dose: '150 mg', frequency: 'Once only', duration: '1 day', maxDaily: '150 mg' },
      child: { weight: { unit: 'mg', perKg: 2.5, maxPerDose: 150, round: 10 }, frequency: 'Once only', duration: '1 day', minAgeMonths: 12, avoidReason: 'Not under 1 year.' },
    }],
  },
  {
    name: 'Niclosamide', genericName: 'Niclosamide', categories: ['antiparasitics'],
    aliases: ['Yomesan'],
    instructions: 'Chew the tablets thoroughly after a light breakfast and swallow with a little water. For pork tapeworm, take a laxative 2 hours later.',
    routes: [{
      route: 'oral', options: ['500 mg', '1 g', '2 g'],
      adult: { dose: '2 g', frequency: 'Once only', duration: '1 day', maxDaily: '2 g' },
      child: {
        bands: [
          { minMonths: 1, maxMonths: 24, dose: '500 mg' },
          { minMonths: 24, maxMonths: 72, dose: '1 g' },
          { minMonths: 72, maxMonths: ADULT_TO, dose: '2 g' },
        ],
        frequency: 'Once only', duration: '1 day',
      },
    }],
  },
  {
    name: 'Pyrantel Pamoate', genericName: 'Pyrantel', categories: ['antiparasitics'],
    aliases: ['Combantrin', 'Pyrantel'],
    instructions: 'Single dose, with or without food. Threadworm: repeat after 2 weeks and treat the household.',
    routes: [{
      route: 'oral',
      adult: { dose: '750 mg', frequency: 'Once only', duration: '1 day', weight: { unit: 'mg', perKg: 10, maxPerDose: 1000, round: 125 }, maxDaily: '1 g' },
      child: { weight: { unit: 'mg', perKg: 10, maxPerDose: 1000, round: 62.5 }, frequency: 'Once only', duration: '1 day', minAgeMonths: 6, avoidReason: 'Not under 6 months.' },
    }],
  },
  {
    name: 'Diethylcarbamazine', genericName: 'Diethylcarbamazine Citrate', categories: ['antiparasitics'],
    aliases: ['DEC', 'Banocide'],
    // Owner confirmed 21 Dec 2026: avoid where onchocerciasis or loiasis may coexist (severe reactions); Nigeria's mass programmes use ivermectin + albendazole.
    instructions: 'Take after food. Fever, headache and itching are common in the first days as the worms die.',
    renal: 'Reduce the dose in kidney impairment.',
    routes: [{
      route: 'oral',
      adult: { dose: '6 mg/kg', frequency: 'Once only', duration: '1 day', weight: { unit: 'mg', perKg: 6, maxPerDose: 600, round: 50 }, note: 'Lymphatic filariasis: single 6 mg/kg dose (with albendazole); not where onchocerciasis or loiasis is present.' },
      child: { weight: { unit: 'mg', perKg: 6, maxPerDose: 600, round: 25 }, frequency: 'Once only', duration: '1 day', minAgeMonths: 24, avoidReason: 'Not under 2 years.' },
    }],
  },
  {
    name: 'Nitazoxanide', genericName: 'Nitazoxanide', categories: ['antiparasitics', 'antidiarrheals'],
    aliases: ['Alinia', 'Nizonide'],
    instructions: 'Take with food. Urine may turn bright yellow: this is harmless.',
    routes: [{
      route: 'oral',
      adult: { dose: '500 mg', frequency: '12 hourly', duration: '3 days', maxDaily: '1 g' },
      child: {
        bands: [
          { minMonths: 12, maxMonths: 48, dose: '100 mg' },
          { minMonths: 48, maxMonths: 144, dose: '200 mg' },
          { minMonths: 144, maxMonths: ADULT_TO, dose: '500 mg' },
        ],
        frequency: '12 hourly', duration: '3 days', minAgeMonths: 12, avoidReason: 'Not under 1 year.',
      },
    }],
  },
  {
    name: 'Secnidazole', genericName: 'Secnidazole', categories: ['antiparasitics'],
    aliases: ['Flagentyl'],
    instructions: 'Single dose at the start of a meal. No alcohol for 48 hours after.',
    routes: [{
      route: 'oral',
      adult: { dose: '2 g', frequency: 'Once only', duration: '1 day', maxDaily: '2 g' },
      child: { weight: { unit: 'mg', perKg: 30, maxPerDose: 2000, round: 250 }, frequency: 'Once only', duration: '1 day', minAgeMonths: 12, avoidReason: 'Not under 1 year.' },
    }],
  },
  {
    name: 'Diloxanide Furoate', genericName: 'Diloxanide Furoate', categories: ['antiparasitics'],
    aliases: ['Furamide'],
    // Owner confirmed 21 Dec 2026: availability in Nigeria (luminal amoebicide after metronidazole).
    instructions: 'Take with food. Wind is common. Usually given after metronidazole to clear amoebic cysts from the bowel.',
    routes: [{
      route: 'oral',
      adult: { dose: '500 mg', frequency: '8 hourly', duration: '10 days', maxDaily: '1.5 g' },
      child: { weight: { unit: 'mg', perKg: 7, maxPerDose: 500, round: 25 }, frequency: '8 hourly', duration: '10 days', minAgeMonths: 1, avoidReason: 'Not for neonates.' },
    }],
  },
  {
    name: 'Permethrin', genericName: 'Permethrin', categories: ['antiparasitics', 'topicalAgents'],
    aliases: ['Lyclear', 'Permethrin Cream'],
    instructions: 'Scabies: apply the 5% cream to cool, dry skin over the whole body from the neck down (also the scalp and face in children and older people), including between fingers and toes and under nails; wash off after 8–12 hours; repeat after 7 days. Treat everyone in the household at the same time; wash bedding and clothes. Itching can last 2–4 weeks.',
    routes: [{
      route: 'topical', options: ['5% cream', '1% lotion'], frequencies: ['Once only (repeat after 7 days)'],
      adult: { dose: '1 application (5% cream)', frequency: 'Once only (repeat after 7 days)', duration: '1 day', note: 'Head lice: 1% lotion for 10 minutes, then rinse.' },
      child: { bands: [{ minMonths: 2, maxMonths: ADULT_TO, dose: '1 application (5% cream)' }], frequency: 'Once only (repeat after 7 days)', duration: '1 day', minAgeMonths: 2, avoidReason: 'Under 2 months: under medical supervision only.' },
    }],
  },
  {
    name: 'Benzyl Benzoate', genericName: 'Benzyl Benzoate', categories: ['antiparasitics', 'topicalAgents'],
    aliases: ['Ascabiol', 'Benzyl Benzoate Emulsion'],
    instructions: 'Apply the emulsion over the whole body from the neck down; leave for 24 hours, then wash off; repeat once. It stings briefly; keep away from the eyes. Treat the household at the same time.',
    routes: [{
      route: 'topical', options: ['25% emulsion'], frequencies: ['Once daily', 'Once only (repeat after 7 days)'],
      adult: { dose: '1 application (25%)', frequency: 'Once daily', duration: '2 days' },
      // Owner confirmed 21 Dec 2026: dilute to 12.5% for children 2–12 years (WHO); not under 2 months.
      child: { bands: [{ minMonths: 2, maxMonths: ADULT_TO, dose: '1 application (diluted to 12.5% for 2–12 years)' }], frequency: 'Once daily', duration: '2 days', minAgeMonths: 2, avoidReason: 'Not under 2 months.' },
    }],
  },
  // ── Antiretrovirals ──────────────────────────────────────────────────────
  {
    name: 'TLD (Tenofovir/Lamivudine/Dolutegravir)', genericName: 'TDF/3TC/DTG', categories: ['antiretrovirals'],
    aliases: ['TLD', 'Tenofovir/Lamivudine/Dolutegravir'],
    instructions: ARV_INSTRUCTIONS + DTG_SEPARATE,
    renal: TDF_RENAL,
    routes: [{
      route: 'oral',
      adult: { dose: '1 tablet (300/300/50 mg)', frequency: 'Once daily', duration: 'Ongoing', maxDaily: 'Max 1 tablet a day', note: 'First-line (Nigeria). With rifampicin: add dolutegravir 50 mg 12 hours later, during and for 2 weeks after TB treatment.' },
      child: { weightBands: [{ minKg: 30, maxKg: 400, dose: '1 tablet (300/300/50 mg)' }], frequency: 'Once daily', duration: 'Ongoing', note: 'Children 30 kg and over; lighter children: ABC/3TC with paediatric dolutegravir.' },
    }],
  },
  {
    name: 'TLE (Tenofovir/Lamivudine/Efavirenz)', genericName: 'TDF/3TC/EFV', categories: ['antiretrovirals'],
    aliases: ['TLE', 'Tenofovir/Lamivudine/Efavirenz'],
    instructions: 'Take at bedtime on an empty stomach. Dizziness and vivid dreams are common in the first weeks. ' + ARV_INSTRUCTIONS,
    renal: TDF_RENAL,
    routes: [{
      route: 'oral', frequencies: ['At night'],
      adult: { dose: '1 tablet (300/300/400 mg)', frequency: 'At night', duration: 'Ongoing', note: 'Alternative first-line where dolutegravir is not suitable.' },
      child: { weightBands: [{ minKg: 35, maxKg: 400, dose: '1 tablet (300/300/400 mg)' }], frequency: 'At night', duration: 'Ongoing' },
    }],
  },
  {
    name: 'Tenofovir/Lamivudine', genericName: 'TDF/3TC', categories: ['antiretrovirals'],
    aliases: ['Tenofovir Disoproxil/Lamivudine'],
    instructions: ARV_INSTRUCTIONS + ' Also treats hepatitis B: do not stop suddenly (hepatitis can flare).',
    renal: TDF_RENAL,
    routes: [{
      route: 'oral',
      adult: { dose: '1 tablet (300/300 mg)', frequency: 'Once daily', duration: 'Ongoing', note: 'Backbone with dolutegravir or a boosted PI; hepatitis B treatment.' },
      child: { weightBands: [{ minKg: 30, maxKg: 400, dose: '1 tablet (300/300 mg)' }], frequency: 'Once daily', duration: 'Ongoing' },
    }],
  },
  {
    name: 'Tenofovir/Emtricitabine', genericName: 'TDF/FTC', categories: ['antiretrovirals'],
    aliases: ['Truvada'],
    instructions: ARV_INSTRUCTIONS + ' PrEP: protection starts after 7 daily doses; continue for 28 days after the last exposure. PEP: start within 72 hours and take for 28 days.',
    renal: TDF_RENAL,
    routes: [{
      route: 'oral',
      adult: { dose: '1 tablet (300/200 mg)', frequency: 'Once daily', duration: '28 days', note: 'PEP: 28 days with dolutegravir; PrEP: ongoing.' },
      child: { weightBands: [{ minKg: 35, maxKg: 400, dose: '1 tablet (300/200 mg)' }], frequency: 'Once daily', duration: '28 days' },
    }],
  },
  {
    name: 'Dolutegravir', genericName: 'Dolutegravir', categories: ['antiretrovirals'],
    aliases: ['Tivicay', 'pDTG'],
    instructions: ARV_INSTRUCTIONS + DTG_SEPARATE + ' Paediatric 10 mg tablets: disperse in 5–20 mL of water.',
    routes: [{
      route: 'oral', options: ['10 mg dispersible', '50 mg'], frequencies: ['Once daily', '12 hourly'],
      adult: { dose: '50 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '100 mg', note: '50 mg 12 hourly with rifampicin or known integrase resistance.' },
      child: {
        weightBands: [
          { minKg: 3, maxKg: 6, dose: '5 mg (½ × 10 mg dispersible)' },
          { minKg: 6, maxKg: 10, dose: '15 mg (1½ × 10 mg dispersible)' },
          { minKg: 10, maxKg: 14, dose: '20 mg (2 × 10 mg dispersible)' },
          { minKg: 14, maxKg: 20, dose: '25 mg (2½ × 10 mg dispersible)' },
          { minKg: 20, maxKg: 400, dose: '50 mg' },
        ],
        frequency: 'Once daily', duration: 'Ongoing', minAgeMonths: 1, avoidReason: 'Not under 4 weeks of age.',
      },
    }],
  },
  {
    name: 'Efavirenz', genericName: 'Efavirenz', categories: ['antiretrovirals'],
    aliases: ['Stocrin'],
    instructions: 'Take at bedtime on an empty stomach (food increases side effects). Dizziness and vivid dreams usually settle in 2–4 weeks. ' + ARV_INSTRUCTIONS,
    routes: [{
      route: 'oral', options: ['200 mg', '400 mg', '600 mg'], frequencies: ['At night'],
      adult: { dose: '600 mg', frequency: 'At night', duration: 'Ongoing', maxDaily: '600 mg', note: '400 mg is the WHO-preferred adult dose in combinations (EFV400).' },
      child: {
        weightBands: [
          { minKg: 10, maxKg: 15, dose: '200 mg' },
          { minKg: 15, maxKg: 20, dose: '250 mg' },
          { minKg: 20, maxKg: 25, dose: '300 mg' },
          { minKg: 25, maxKg: 32.5, dose: '350 mg' },
          { minKg: 32.5, maxKg: 40, dose: '400 mg' },
          { minKg: 40, maxKg: 400, dose: '600 mg' },
        ],
        frequency: 'At night', duration: 'Ongoing', minAgeMonths: 36, avoidReason: 'Not under 3 years or under 10 kg.',
      },
    }],
  },
  {
    name: 'Nevirapine', genericName: 'Nevirapine', categories: ['antiretrovirals'],
    aliases: ['Viramune'],
    instructions: 'Start with one dose a day for 14 days, then twice a day. Stop and come in at once for a rash, fever, mouth ulcers or yellow eyes. ' + ARV_INSTRUCTIONS,
    hepatic: 'Avoid in moderate–severe liver disease; check liver tests in the first 18 weeks.',
    routes: [{
      route: 'oral', options: ['200 mg', '50 mg/5 mL'], frequencies: ['Once daily', '12 hourly'],
      adult: { dose: '200 mg', frequency: 'Once daily', duration: '14 days', maxDaily: '400 mg', note: 'Lead-in 200 mg once daily for 14 days, then 200 mg 12 hourly.' },
      // Infant prophylaxis (birth–6 weeks) follows the national PMTCT guideline; children's treatment doses are specialist.
    }],
  },
  {
    name: 'Atazanavir/Ritonavir', genericName: 'ATV/r', categories: ['antiretrovirals'],
    aliases: ['Atazanavir'],
    instructions: 'Take with food. Yellow eyes are common and usually harmless, but report them. Take antacids at least 2 hours apart; avoid omeprazole-type medicines. ' + ARV_INSTRUCTIONS,
    hepatic: 'Avoid in severe liver disease.',
    routes: [{
      route: 'oral',
      adult: { dose: '1 tablet (300/100 mg)', frequency: 'Once daily', duration: 'Ongoing', maxDaily: 'Max 1 tablet a day', note: 'Second-line. Not with rifampicin.' },
      child: { weightBands: [{ minKg: 25, maxKg: 400, dose: '1 tablet (300/100 mg)' }], frequency: 'Once daily', duration: 'Ongoing' },
    }],
  },
  {
    name: 'Lopinavir/Ritonavir', genericName: 'LPV/r', categories: ['antiretrovirals'],
    aliases: ['Kaletra', 'Aluvia'],
    instructions: 'Tablets: swallow whole, with or without food; do not crush. Pellets: mix with soft food. Diarrhoea is common. ' + ARV_INSTRUCTIONS,
    routes: [{
      route: 'oral', options: ['200/50 mg', '100/25 mg', '40/10 mg pellets'],
      adult: { dose: '400/100 mg (2 tablets)', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '800 mg', note: 'Double the dose (or add extra ritonavir) with rifampicin.' },
      child: {
        weightBands: [
          { minKg: 10, maxKg: 14, dose: '2 × 100/25 mg tablets in the morning, 1 in the evening' },
          { minKg: 14, maxKg: 25, dose: '2 × 100/25 mg tablets' },
          { minKg: 25, maxKg: 35, dose: '3 × 100/25 mg tablets' },
          { minKg: 35, maxKg: 400, dose: '400/100 mg (2 × 200/50 mg)' },
        ],
        // Owner confirmed 21 Dec 2026: under 10 kg use pellets or solution per the national paediatric weight-band chart.
        frequency: '12 hourly', duration: 'Ongoing',
      },
    }],
  },
  {
    name: 'Darunavir/Ritonavir', genericName: 'DRV/r', categories: ['antiretrovirals'],
    aliases: ['Darunavir', 'Prezista'],
    instructions: 'Take with food. Tell the doctor if you are allergic to sulfonamide ("sulfa") medicines. ' + ARV_INSTRUCTIONS,
    routes: [{
      route: 'oral', frequencies: ['Once daily', '12 hourly'],
      adult: { dose: '800 mg darunavir + 100 mg ritonavir', frequency: 'Once daily', duration: 'Ongoing', note: 'With PI resistance: 600/100 mg 12 hourly. Not with rifampicin.' },
      child: { weightBands: [{ minKg: 40, maxKg: 400, dose: '800 mg darunavir + 100 mg ritonavir' }], frequency: 'Once daily', duration: 'Ongoing', minAgeMonths: 36, avoidReason: 'Not under 3 years; under 40 kg needs specialist dosing.' },
    }],
  },
  {
    name: 'Abacavir/Lamivudine', genericName: 'ABC/3TC', categories: ['antiretrovirals'],
    aliases: ['Kivexa', 'Epzicom'],
    instructions: 'Stop and come in at once for fever with a rash, vomiting, stomach pain, cough or breathlessness (abacavir allergy); never restart abacavir after this. Dispersible tablets: disperse in water. ' + ARV_INSTRUCTIONS,
    routes: [{
      route: 'oral', options: ['600/300 mg', '120/60 mg dispersible'],
      adult: { dose: '1 tablet (600/300 mg)', frequency: 'Once daily', duration: 'Ongoing', maxDaily: 'Max 1 tablet a day' },
      child: {
        weightBands: [
          { minKg: 3, maxKg: 6, dose: '1 tablet (120/60 mg dispersible)' },
          { minKg: 6, maxKg: 10, dose: '1½ tablets (120/60 mg)' },
          { minKg: 10, maxKg: 14, dose: '2 tablets (120/60 mg)' },
          { minKg: 14, maxKg: 20, dose: '2½ tablets (120/60 mg)' },
          { minKg: 20, maxKg: 25, dose: '3 tablets (120/60 mg)' },
          { minKg: 25, maxKg: 400, dose: '1 tablet (600/300 mg)' },
        ],
        frequency: 'Once daily', duration: 'Ongoing', minAgeMonths: 1, avoidReason: 'Not under 4 weeks.',
      },
    }],
  },
  {
    name: 'Zidovudine/Lamivudine', genericName: 'AZT/3TC', categories: ['antiretrovirals'],
    aliases: ['Combivir', 'Duovir'],
    instructions: 'Report tiredness or breathlessness (anaemia): blood counts are checked. ' + ARV_INSTRUCTIONS,
    renal: 'eGFR under 50: give the components separately at adjusted doses.',
    routes: [{
      route: 'oral', options: ['300/150 mg', '60/30 mg dispersible'],
      adult: { dose: '1 tablet (300/150 mg)', frequency: '12 hourly', duration: 'Ongoing', maxDaily: 'Max 2 tablets a day', note: 'Avoid if haemoglobin is under 8 g/dL.' },
      child: {
        weightBands: [
          { minKg: 3, maxKg: 6, dose: '1 tablet (60/30 mg)' },
          { minKg: 6, maxKg: 10, dose: '1½ tablets (60/30 mg)' },
          { minKg: 10, maxKg: 14, dose: '2 tablets (60/30 mg)' },
          { minKg: 14, maxKg: 20, dose: '2½ tablets (60/30 mg)' },
          { minKg: 20, maxKg: 25, dose: '3 tablets (60/30 mg)' },
          { minKg: 25, maxKg: 400, dose: '1 tablet (300/150 mg)' },
        ],
        frequency: '12 hourly', duration: 'Ongoing',
      },
    }],
  },
  {
    name: 'Zidovudine/Lamivudine/Nevirapine', genericName: 'AZT/3TC/NVP', categories: ['antiretrovirals'],
    aliases: ['Duovir-N'],
    instructions: 'Stop and come in at once for a rash, fever or yellow eyes. ' + ARV_INSTRUCTIONS,
    hepatic: 'Avoid in moderate–severe liver disease.',
    routes: [{
      route: 'oral',
      adult: { dose: '1 tablet (300/150/200 mg)', frequency: '12 hourly', duration: 'Ongoing', note: 'Only after the 14-day nevirapine lead-in; older regimen (move to TLD).' },
    }],
  },
  {
    name: 'Raltegravir', genericName: 'Raltegravir', categories: ['antiretrovirals'],
    aliases: ['Isentress'],
    instructions: ARV_INSTRUCTIONS + ' Take antacids at least 2 hours apart.',
    routes: [{
      route: 'oral', options: ['400 mg', '100 mg chewable'],
      adult: { dose: '400 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '1.6 g', note: '800 mg 12 hourly with rifampicin.' },
      // Owner confirmed 21 Dec 2026: chewable tablets about 6 mg/kg 12 hourly (max 300 mg chewable) per BNFc.
      child: { weight: { unit: 'mg', perKg: 6, maxPerDose: 300, round: 25 }, frequency: '12 hourly', duration: 'Ongoing', minAgeMonths: 1, avoidReason: 'Neonates: specialist dosing.' },
    }],
  },
  {
    name: 'Ritonavir', genericName: 'Ritonavir', categories: ['antiretrovirals'],
    aliases: ['Norvir'],
    instructions: 'Take with food. Only as a booster with another protease inhibitor. Many drug interactions: tell every prescriber you take it.',
    routes: [{
      route: 'oral',
      adult: { dose: '100 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '200 mg', note: 'Booster: 100 mg with the partner protease inhibitor (12 hourly with twice-daily ones).' },
    }],
  },
  // ── Batch 2 (Dec 2026): docs/dosing-review/batch-2.md ───────────────────
  {
    name: 'Artesunate-Mefloquine', genericName: 'Artesunate-Mefloquine', categories: ['antimalarials'],
    aliases: ['ASMQ', 'Artesunate/Mefloquine'],
    instructions: 'Take with or after food. ' + ACT_INSTRUCTIONS + ' Mefloquine can cause dizziness, vivid dreams, anxiety or low mood: report these. Not after epilepsy or serious mental illness.',
    routes: [{
      route: 'oral', options: ['1 tablet (100/220 mg)', '2 tablets (200/440 mg)'],
      adult: { dose: '2 tablets (200/440 mg)', frequency: 'Once daily', duration: '3 days', weightBands: ASMQ_BANDS },
      child: { weightBands: ASMQ_BANDS, frequency: 'Once daily', duration: '3 days', note: 'Paediatric tablets (25/55 mg) under 18 kg. Not under 5 kg.' },
    }],
  },
  {
    name: 'Biktarvy', genericName: 'Bictegravir/Emtricitabine/Tenofovir Alafenamide', categories: ['antiretrovirals'],
    aliases: ['Bictegravir/Emtricitabine/TAF', 'BIC/FTC/TAF'],
    instructions: ARV_INSTRUCTIONS + DTG_SEPARATE,
    // Owner confirmed 21 Dec 2026: kidney and liver wording is conservative (BNF: avoid if eGFR under 30; avoid in severe hepatic impairment).
    renal: 'Avoid if eGFR is under 30.', hepatic: 'Avoid in severe liver impairment.',
    routes: [{ route: 'oral', adult: { dose: '1 tablet (50/200/25 mg)', frequency: 'Once daily', duration: 'Ongoing', maxDaily: 'Max 1 tablet a day', note: 'Not with rifampicin.' } }],
  },
  {
    name: 'Triumeq', genericName: 'Dolutegravir/Abacavir/Lamivudine', categories: ['antiretrovirals'],
    aliases: ['DTG/ABC/3TC'],
    instructions: 'Stop and come in at once for fever with a rash, vomiting, stomach pain, cough or breathlessness (abacavir allergy); never restart abacavir after this. ' + ARV_INSTRUCTIONS + DTG_SEPARATE,
    // Owner confirmed 21 Dec 2026: kidney threshold for the fixed-dose tablet (older SPC: avoid if CrCl under 50; newer: under 30) — the stricter one is entered.
    renal: 'Avoid if eGFR is under 50 (fixed-dose lamivudine): use the separate medicines.', hepatic: 'Avoid in moderate or severe liver impairment (abacavir).',
    routes: [{ route: 'oral', adult: { dose: '1 tablet (50/600/300 mg)', frequency: 'Once daily', duration: 'Ongoing', maxDaily: 'Max 1 tablet a day', note: 'Only if HLA-B*5701 negative. With rifampicin: add dolutegravir 50 mg 12 hours later.' } }],
  },
  {
    name: 'Delstrigo', genericName: 'Doravirine/Lamivudine/Tenofovir Disoproxil', categories: ['antiretrovirals'],
    aliases: ['Doravirine/Lamivudine/TDF', 'DOR/3TC/TDF'],
    instructions: ARV_INSTRUCTIONS,
    renal: TDF_RENAL,
    routes: [{ route: 'oral', adult: { dose: '1 tablet (100/300/300 mg)', frequency: 'Once daily', duration: 'Ongoing', maxDaily: 'Max 1 tablet a day', note: 'Not with rifampicin, carbamazepine or phenytoin (strong enzyme inducers).' } }],
  },
  {
    name: 'Abacavir', genericName: 'Abacavir', categories: ['antiretrovirals'],
    aliases: ['Ziagen', 'ABC'],
    instructions: 'Stop and come in at once for fever with a rash, vomiting, stomach pain, cough or breathlessness (abacavir allergy); never restart abacavir after this. ' + ARV_INSTRUCTIONS,
    hepatic: 'Mild impairment: reduce the dose (oral solution); avoid in moderate or severe impairment.',
    routes: [{ route: 'oral', options: ['300 mg', '600 mg'], frequencies: ['Once daily', '12 hourly'], adult: { dose: '600 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '600 mg', note: 'Or 300 mg twice daily. Only if HLA-B*5701 negative; always with other antiretrovirals.' } }],
  },
  {
    name: 'Emtricitabine', genericName: 'Emtricitabine', categories: ['antiretrovirals'],
    aliases: ['Emtriva', 'FTC'],
    instructions: ARV_INSTRUCTIONS,
    renal: 'Lengthen the interval: eGFR 30–49, 200 mg every 48 hours; 15–29, every 72 hours; under 15, every 96 hours.',
    routes: [{ route: 'oral', adult: { dose: '200 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '200 mg', note: 'Capsules; always with other antiretrovirals.' } }],
  },
  {
    name: 'Rilpivirine', genericName: 'Rilpivirine', categories: ['antiretrovirals'],
    aliases: ['Edurant'],
    instructions: 'Take once a day WITH A MEAL (a drink alone is not enough). Never with omeprazole or any other PPI (it stops working); ranitidine-type medicines only 12 hours before or 4 hours after; antacids 2 hours before or 4 hours after. ' + ARV_INSTRUCTIONS,
    routes: [{ route: 'oral', adult: { dose: '25 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '25 mg', note: 'Always with other antiretrovirals. Not with rifampicin, carbamazepine or phenytoin.' } }],
  },
  {
    name: 'Entecavir', genericName: 'Entecavir', categories: ['others'],
    aliases: ['Baraclude'],
    instructions: 'Take on an empty stomach (2 hours after or 2 hours before food), at the same time every day. Do not stop without advice: hepatitis can flare.',
    // Owner confirmed 21 Dec 2026: kidney wording is general (BNF gives a table of reduced doses for eGFR under 50).
    renal: 'eGFR under 50: reduce the dose or lengthen the interval (BNF table).',
    routes: [{ route: 'oral', options: ['0.5 mg', '1 mg'], adult: { dose: '0.5 mg', frequency: 'Once daily', duration: 'Ongoing', note: 'Chronic hepatitis B, nucleoside-naive. 1 mg once daily if lamivudine-refractory or decompensated liver disease.' } }],
  },
];
