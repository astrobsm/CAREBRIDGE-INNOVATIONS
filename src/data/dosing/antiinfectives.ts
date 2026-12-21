/**
 * Anti-infectives: antibiotics, anti-TB drugs, antifungals and antivirals
 * (categories: antibiotics, antituberculosis, antifungals; metronidazole and
 * tinidazole also antiparasitics; doxycycline and clindamycin also
 * antimalarials; co-trimoxazole also antiretrovirals; antifungal creams also
 * topicalAgents; antivirals under others).
 *
 * Sources: BNF 89–90 (Infections), BNFc 2025–26, WHO Model List 2023 and the
 * WHO AWaRe antibiotic book (2022), WHO consolidated TB guidelines (2022,
 * modules 4 and 5), Nigeria NTBLCP guidelines, Nigeria Standard Treatment
 * Guidelines, Nigeria Essential Medicines List 2020.
 */
import type { DrugRecord } from './types';

const EMPTY_STOMACH = 'Take on an empty stomach, 1 hour before or 2 hours after food.';
const FINISH = 'Space the doses evenly through the day and finish the course even if you feel better.';
const PENICILLIN = 'Do not take if you are allergic to penicillin. Stop and get help at once for a rash, swelling of the face or breathing difficulty.';
const QUINOLONE = 'Do not take milk, yoghurt, antacids, iron, zinc or calcium within 2 hours before or 4 hours after a dose. Drink plenty of water. Stop and get advice for tendon pain or swelling (especially the heel), and for tingling or numbness. Can cause dizziness; avoid strong sunlight.';
const QUINOLONE_RENAL = 'eGFR under 30: halve the dose (or double the interval).';
const AMINOGLYCOSIDE_RENAL = 'Nephrotoxic and ototoxic: check creatinine before and during; extend the interval and use levels if eGFR is under 60; avoid once-daily dosing if under 20.';
const BETALACTAM_RENAL = 'Reduce the dose or lengthen the interval if eGFR is under 30.';
const RIFAMPICIN_COMMON = 'Take on an empty stomach, 30–60 minutes before food. It colours urine, tears and sweat orange-red (harmless; it can stain soft contact lenses). It reduces the effect of hormonal contraceptives (use another method) and of many medicines, including warfarin, antiretrovirals, steroids and diabetes tablets: tell every doctor and pharmacist you take it. Report yellow eyes, dark urine, vomiting or flu-like illness.';
const NEVER_ALONE = 'Never alone — add to another active antibiotic (e.g. for staphylococcal implant/biofilm infection); used alone, bacteria become resistant within days.';

export const ANTIINFECTIVE_DRUGS: DrugRecord[] = [
  // ── Penicillins ────────────────────────────────────────────────────────
  {
    name: 'Amoxicillin', genericName: 'Amoxicillin', categories: ['antibiotics'], aliases: ['Amoxil', 'Amoxycillin'],
    instructions: `Can be taken with or without food. ${FINISH} ${PENICILLIN}`, renal: 'eGFR under 30: max 500 mg 12 hourly (reduce the dose).',
    routes: [{
      route: 'oral', options: ['250 mg', '500 mg', '1 g', '125 mg/5 mL', '250 mg/5 mL'], frequencies: ['8 hourly', '12 hourly'],
      adult: { dose: '500 mg', frequency: '8 hourly', duration: '5 days', maxDaily: '3 g', note: 'Severe infection: 1 g 8 hourly.' },
      // Owner confirmed 21 Dec 2026: 15 mg/kg 8 hourly is the usual dose; pneumonia (WHO) or severe infection uses up to 30 mg/kg 8 hourly (max 1 g a dose).
      child: { weight: { unit: 'mg', perKg: 15, maxPerDose: 1000, maxPerKgPerDay: 90, maxPerDay: 3000, round: 25 }, frequency: '8 hourly', duration: '5 days', note: 'Severe infection or pneumonia: up to 30 mg/kg 8 hourly (max 1 g a dose).' },
    }],
  },
  {
    name: 'Amoxicillin-Clavulanate', genericName: 'Co-Amoxiclav', categories: ['antibiotics'], aliases: ['Co-Amoxiclav', 'Augmentin', 'Amoxiclav'],
    instructions: `Take at the start of a meal (less stomach upset, better absorption). ${FINISH} ${PENICILLIN} Report yellow eyes or skin.`,
    renal: 'eGFR under 30: 12 hourly (oral 375–625 mg; IV 1.2 g then 600 mg 12 hourly).', hepatic: 'Cholestatic jaundice risk: avoid if it followed co-amoxiclav before.',
    routes: [
      {
        route: 'oral', options: ['375 mg', '625 mg', '1 g', '228 mg/5 mL', '457 mg/5 mL'], frequencies: ['8 hourly', '12 hourly'],
        adult: { dose: '625 mg', frequency: '8 hourly', duration: '7 days', maxDaily: '3 g', note: '1 g tablets are 12 hourly.' },
        // Owner confirmed 21 Dec 2026: the children's dose is the AMOXICILLIN component (BNFc gives mL of 125/31 or 250/62 suspension by age).
        child: { weight: { unit: 'mg', perKg: 12.5, maxPerDose: 500, maxPerKgPerDay: 45, round: 12.5 }, frequency: '8 hourly', duration: '7 days', note: 'Dose shown is the amoxicillin component: give the matching volume of the suspension you stock.' },
      },
      {
        route: 'intravenous', options: ['600 mg', '1.2 g'], frequencies: ['8 hourly'],
        adult: { dose: '1.2 g', frequency: '8 hourly', duration: '5 days', maxDaily: '3.6 g' },
        child: { weight: { unit: 'mg', perKg: 30, maxPerDose: 1200, round: 50 }, frequency: '8 hourly', duration: '5 days' },
        instructions: 'Slow IV injection over 3–4 minutes or infusion over 30–40 minutes. Switch to tablets when eating and improving.',
      },
    ],
  },
  {
    name: 'Ampicillin', genericName: 'Ampicillin', categories: ['antibiotics'],
    instructions: `${EMPTY_STOMACH} ${FINISH} ${PENICILLIN}`, renal: BETALACTAM_RENAL,
    routes: [
      {
        route: 'oral', options: ['250 mg', '500 mg'], adult: { dose: '500 mg', frequency: '6 hourly', duration: '5 days', maxDaily: '4 g' },
        child: { bands: [{ minMonths: 1, maxMonths: 24, dose: '125 mg' }, { minMonths: 24, maxMonths: 120, dose: '250 mg' }, { minMonths: 120, maxMonths: 192, dose: '500 mg' }], frequency: '6 hourly', duration: '5 days' },
      },
      {
        route: 'intravenous', options: ['500 mg', '1 g', '2 g'], adult: { dose: '1 g', frequency: '6 hourly', duration: '5 days', maxDaily: '12 g', note: 'Listeria meningitis or endocarditis: 2 g 4 hourly.' },
        child: { weight: { unit: 'mg', perKg: 25, maxPerDose: 1000, maxPerKgPerDay: 200, round: 25 }, frequency: '6 hourly', duration: '5 days', note: 'Severe infection: 50 mg/kg (max 2 g) 6 hourly.' },
        instructions: 'Slow IV injection over 3–5 minutes, or infusion.',
      },
      {
        route: 'intramuscular', adult: { dose: '500 mg', frequency: '6 hourly', duration: '5 days', maxDaily: '4 g' },
        child: { weight: { unit: 'mg', perKg: 25, maxPerDose: 500, round: 25 }, frequency: '6 hourly', duration: '5 days' },
      },
    ],
  },
  {
    name: 'Ampicillin-Cloxacillin', genericName: 'Ampiclox', categories: ['antibiotics'], aliases: ['Ampiclox'],
    instructions: `${EMPTY_STOMACH} ${FINISH} ${PENICILLIN}`, renal: BETALACTAM_RENAL,
    routes: [
      {
        // Owner, 20 Dec 2026: no suggested children's dose for Ampiclox (the doctor enters it);
        // the 1 g injection stays for severe infection, max 4 g a day.
        route: 'oral', options: ['250 mg', '500 mg', '125 mg/5 mL'], adult: { dose: '500 mg', frequency: '6 hourly', duration: '5 days', maxDaily: '4 g' },
      },
      { route: 'intramuscular', options: ['500 mg', '1 g'], adult: { dose: '500 mg', frequency: '6 hourly', duration: '5 days', maxDaily: '4 g', note: 'Severe infection: 1 g 6 hourly (max 4 g a day).' } },
      { route: 'intravenous', options: ['500 mg', '1 g'], adult: { dose: '500 mg', frequency: '6 hourly', duration: '5 days', maxDaily: '4 g', note: 'Severe infection: 1 g 6 hourly (max 4 g a day).' } },
    ],
  },
  {
    name: 'Flucloxacillin', genericName: 'Flucloxacillin', categories: ['antibiotics'], aliases: ['Floxapen'],
    instructions: `${EMPTY_STOMACH} ${FINISH} ${PENICILLIN} Report yellow eyes or skin (a rare liver reaction that can appear weeks after the course).`,
    renal: 'eGFR under 10: max 1 g 8 hourly.', elderly: 'Higher risk of the liver reaction: keep courses short.',
    routes: [
      {
        route: 'oral', options: ['250 mg', '500 mg', '1 g', '125 mg/5 mL'], adult: { dose: '500 mg', frequency: '6 hourly', duration: '7 days', maxDaily: '4 g', note: 'Severe skin infection: 1 g 6 hourly.' },
        child: {
          weight: { unit: 'mg', perKg: 12.5, maxPerDose: 500, maxPerKgPerDay: 100, round: 25 },
          bands: [{ minMonths: 1, maxMonths: 24, dose: '125 mg' }, { minMonths: 24, maxMonths: 120, dose: '250 mg' }, { minMonths: 120, maxMonths: 192, dose: '500 mg' }],
          frequency: '6 hourly', duration: '7 days', note: 'Severe infection: 25 mg/kg 6 hourly (max 1 g).',
        },
      },
      {
        route: 'intravenous', options: ['500 mg', '1 g', '2 g'], adult: { dose: '1 g', frequency: '6 hourly', duration: '5 days', maxDaily: '8 g', note: 'Osteomyelitis or endocarditis: 2 g 6 hourly.' },
        child: { weight: { unit: 'mg', perKg: 25, maxPerDose: 2000, maxPerKgPerDay: 200, round: 25 }, frequency: '6 hourly', duration: '5 days', note: 'Severe infection: 50 mg/kg 6 hourly (max 2 g).' },
        instructions: 'Slow IV injection over 3–4 minutes or infusion. Switch to capsules when improving.',
      },
      { route: 'intramuscular', adult: { dose: '500 mg', frequency: '6 hourly', duration: '5 days', maxDaily: '2 g' }, child: { weight: { unit: 'mg', perKg: 12.5, maxPerDose: 500, round: 25 }, frequency: '6 hourly', duration: '5 days' } },
    ],
  },
  {
    name: 'Cloxacillin', genericName: 'Cloxacillin', categories: ['antibiotics'], aliases: ['Orbenin'],
    instructions: `${EMPTY_STOMACH} ${FINISH} ${PENICILLIN}`, renal: BETALACTAM_RENAL,
    routes: [
      { route: 'oral', adult: { dose: '500 mg', frequency: '6 hourly', duration: '7 days', maxDaily: '4 g' }, child: { weight: { unit: 'mg', perKg: 12.5, maxPerDose: 500, round: 25 }, frequency: '6 hourly', duration: '7 days' } },
      { route: 'intravenous', adult: { dose: '1 g', frequency: '6 hourly', duration: '5 days', maxDaily: '8 g' }, child: { weight: { unit: 'mg', perKg: 25, maxPerDose: 2000, round: 25 }, frequency: '6 hourly', duration: '5 days' } },
    ],
  },
  {
    name: 'Benzylpenicillin', genericName: 'Benzylpenicillin Sodium', categories: ['antibiotics'], aliases: ['Crystalline Penicillin', 'Penicillin G', 'X-Pen'],
    instructions: `${FINISH} ${PENICILLIN}`, renal: 'eGFR under 10: max 1.2 g 6 hourly.',
    routes: [
      {
        route: 'intravenous', options: ['600 mg', '1.2 g', '2.4 g'], adult: { dose: '1.2 g', frequency: '6 hourly', duration: '5 days', maxDaily: '14.4 g', note: 'Meningitis, endocarditis, gas gangrene: 2.4 g 4 hourly.' },
        child: { weight: { unit: 'mg', perKg: 25, maxPerDose: 1200, maxPerKgPerDay: 300, round: 25 }, frequency: '6 hourly', duration: '5 days', note: 'Severe infection: 50 mg/kg (max 2.4 g) 4–6 hourly.' },
        instructions: 'Slow IV injection or infusion. 600 mg = 1 million units.',
      },
      { route: 'intramuscular', adult: { dose: '600 mg', frequency: '6 hourly', duration: '5 days', maxDaily: '2.4 g' }, child: { weight: { unit: 'mg', perKg: 25, maxPerDose: 600, round: 25 }, frequency: '6 hourly', duration: '5 days' } },
    ],
  },
  {
    name: 'Benzathine Benzylpenicillin', genericName: 'Benzathine Benzylpenicillin', categories: ['antibiotics'], aliases: ['Penadur', 'Benzathine Penicillin', 'Bicillin'],
    instructions: `Deep intramuscular injection only (never IV). ${PENICILLIN} The injection is painful: it can be mixed with lidocaine.`,
    routes: [{
      route: 'intramuscular', options: ['1.2 million units', '2.4 million units'], frequencies: ['Once only', 'Weekly'],
      adult: { dose: '2.4 million units', frequency: 'Once only', note: 'Early syphilis: once. Rheumatic fever prophylaxis: 1.2 million units every 3–4 weeks.' },
      child: { weightBands: [{ minKg: 3, maxKg: 30, dose: '600,000 units' }, { minKg: 30, maxKg: 300, dose: '1.2 million units' }], frequency: 'Once only', note: 'Rheumatic fever prophylaxis: repeat every 3–4 weeks.' },
    }],
  },
  {
    name: 'Phenoxymethylpenicillin', genericName: 'Phenoxymethylpenicillin', categories: ['antibiotics'], aliases: ['Penicillin V', 'Pen V'],
    instructions: `${EMPTY_STOMACH} ${FINISH} ${PENICILLIN}`,
    routes: [{
      route: 'oral', options: ['250 mg', '500 mg', '125 mg/5 mL'], adult: { dose: '500 mg', frequency: '6 hourly', duration: '10 days', maxDaily: '4 g', note: 'Sore throat: 10 days. Sickle cell prophylaxis: 250 mg 12 hourly.' },
      child: { bands: [{ minMonths: 1, maxMonths: 12, dose: '62.5 mg' }, { minMonths: 12, maxMonths: 72, dose: '125 mg' }, { minMonths: 72, maxMonths: 144, dose: '250 mg' }, { minMonths: 144, maxMonths: 192, dose: '500 mg' }], frequency: '6 hourly', duration: '10 days' },
    }],
  },
  {
    name: 'Piperacillin-Tazobactam', genericName: 'Piperacillin with Tazobactam', categories: ['antibiotics'], aliases: ['Piptaz', 'Tazocin'],
    instructions: `Hospital use: infuse over 30 minutes. ${PENICILLIN}`, renal: 'eGFR 20–40: max 4.5 g 8 hourly; under 20: 4.5 g 12 hourly.',
    routes: [{
      route: 'intravenous', options: ['2.25 g', '4.5 g'], frequencies: ['8 hourly', '6 hourly'],
      adult: { dose: '4.5 g', frequency: '8 hourly', duration: '7 days', maxDaily: '18 g', note: 'Severe or neutropenic sepsis: 6 hourly.' },
      child: { weight: { unit: 'mg', perKg: 90, maxPerDose: 4500, round: 50 }, frequency: '8 hourly', duration: '7 days', minAgeMonths: 1, avoidReason: 'Newborns: neonatal formulary.' },
    }],
  },
  {
    name: 'Ampicillin-Sulbactam', genericName: 'Ampicillin with Sulbactam', categories: ['antibiotics'], aliases: ['Unasyn', 'Sultamicillin'],
    instructions: `${PENICILLIN} ${FINISH}`, renal: BETALACTAM_RENAL,
    routes: [
      // Owner confirmed 21 Dec 2026: not in the BNF; doses from the WHO AWaRe book / manufacturer.
      { route: 'intravenous', options: ['1.5 g', '3 g'], adult: { dose: '3 g', frequency: '6 hourly', duration: '5 days', maxDaily: '12 g' }, child: { weight: { unit: 'mg', perKg: 50, maxPerDose: 3000, round: 50 }, frequency: '6 hourly', duration: '5 days', minAgeMonths: 1, avoidReason: 'Newborns: neonatal formulary.' } },
      { route: 'oral', options: ['375 mg', '750 mg'], adult: { dose: '750 mg', frequency: '12 hourly', duration: '7 days', maxDaily: '1.5 g' }, child: { weight: { unit: 'mg', perKg: 25, maxPerDose: 750, round: 25 }, frequency: '12 hourly', duration: '7 days' } },
    ],
  },

  // ── Cephalosporins ────────────────────────────────────────────────────
  {
    name: 'Cefalexin', genericName: 'Cefalexin', categories: ['antibiotics'], aliases: ['Cephalexin', 'Keflex'],
    instructions: `Can be taken with or without food. ${FINISH} Tell us if you have had a serious reaction to penicillin.`, renal: 'eGFR under 15: max 500 mg 12 hourly.',
    routes: [{
      route: 'oral', options: ['250 mg', '500 mg', '125 mg/5 mL', '250 mg/5 mL'], frequencies: ['8 hourly', '12 hourly', '6 hourly'],
      adult: { dose: '500 mg', frequency: '8 hourly', duration: '7 days', maxDaily: '4 g' },
      child: { weight: { unit: 'mg', perKg: 12.5, maxPerDose: 1000, maxPerKgPerDay: 100, round: 25 }, frequency: '8 hourly', duration: '7 days', note: 'Severe infection: 25 mg/kg 8 hourly (max 1 g).' },
    }],
  },
  {
    name: 'Cefadroxil', genericName: 'Cefadroxil', categories: ['antibiotics'], aliases: ['Duricef'],
    instructions: `Can be taken with or without food. ${FINISH}`, renal: BETALACTAM_RENAL,
    routes: [{ route: 'oral', adult: { dose: '500 mg', frequency: '12 hourly', duration: '7 days', maxDaily: '2 g' }, child: { weight: { unit: 'mg', perKg: 15, maxPerDose: 1000, round: 25 }, frequency: '12 hourly', duration: '7 days' } }],
  },
  {
    name: 'Cefuroxime', genericName: 'Cefuroxime', categories: ['antibiotics'], aliases: ['Zinnat', 'Zinacef', 'Cefuroxime Axetil'],
    instructions: `Take tablets with or after food (food helps absorption). ${FINISH}`, renal: 'IV: eGFR 10–20, 750 mg 12 hourly; under 10, 750 mg once daily.',
    routes: [
      {
        route: 'oral', options: ['250 mg', '500 mg', '125 mg/5 mL'], adult: { dose: '500 mg', frequency: '12 hourly', duration: '7 days', maxDaily: '1 g' },
        child: { weight: { unit: 'mg', perKg: 15, maxPerDose: 250, round: 25 }, frequency: '12 hourly', duration: '7 days', minAgeMonths: 3, avoidReason: 'Tablets/suspension not under 3 months.' },
      },
      {
        route: 'intravenous', options: ['750 mg', '1.5 g'], adult: { dose: '750 mg', frequency: '8 hourly', duration: '5 days', maxDaily: '6 g', note: 'Severe infection or surgical prophylaxis: 1.5 g.' },
        child: { weight: { unit: 'mg', perKg: 20, maxPerDose: 750, round: 25 }, frequency: '8 hourly', duration: '5 days', note: 'Severe infection: 50–60 mg/kg (max 1.5 g) 8 hourly.' },
      },
    ],
  },
  {
    name: 'Ceftriaxone', genericName: 'Ceftriaxone', categories: ['antibiotics'], aliases: ['Rocephin'],
    instructions: 'Never give in the same line as calcium-containing fluids (Ringer’s lactate, Hartmann’s). Tell us about any rash or diarrhoea.',
    renal: 'eGFR under 10: max 2 g a day.',
    routes: [
      {
        route: 'intravenous', options: ['1 g', '2 g'], frequencies: ['Once daily', '12 hourly'],
        adult: { dose: '1 g', frequency: 'Once daily', duration: '5 days', maxDaily: '4 g', note: 'Severe infection: 2 g once daily (meningitis 2 g 12 hourly).' },
        child: {
          weightBands: [{ minKg: 50, maxKg: 400, dose: '1 g' }],
          weight: { unit: 'mg', perKg: 50, maxPerDose: 4000, maxPerKgPerDay: 80, maxPerDay: 4000, round: 50 },
          frequency: 'Once daily', duration: '5 days', note: 'Severe infection: 80 mg/kg once daily (meningitis 100 mg/kg, max 4 g). 50 kg and over: adult dose.',
        },
        instructions: 'Slow IV injection over 5 minutes or infusion over 30 minutes (infusion for doses over 1 g in children). Never with calcium-containing fluids in the same line.',
      },
      {
        route: 'intramuscular', options: ['500 mg', '1 g'], adult: { dose: '1 g', frequency: 'Once daily', duration: '5 days', maxDaily: '4 g' },
        child: { weightBands: [{ minKg: 50, maxKg: 400, dose: '1 g' }], weight: { unit: 'mg', perKg: 50, maxPerDose: 1000, maxPerKgPerDay: 80, round: 50 }, frequency: 'Once daily', duration: '5 days' },
        instructions: 'Deep IM injection, dissolved in 1% lidocaine (never give the lidocaine mixture IV). More than 1 g: split between two sites.',
      },
    ],
  },
  {
    name: 'Cefotaxime', genericName: 'Cefotaxime', categories: ['antibiotics'], aliases: ['Claforan'],
    instructions: 'Hospital use. Tell us about any rash or diarrhoea.', renal: 'eGFR under 5: halve the dose.',
    routes: [{
      route: 'intravenous', options: ['1 g', '2 g'], frequencies: ['12 hourly', '8 hourly', '6 hourly'],
      adult: { dose: '1 g', frequency: '12 hourly', duration: '5 days', maxDaily: '12 g', note: 'Severe infection or meningitis: 2 g 6–8 hourly.' },
      child: { weight: { unit: 'mg', perKg: 50, maxPerDose: 2000, maxPerDay: 12000, round: 50 }, frequency: '8 hourly', duration: '5 days' },
    }],
  },
  {
    name: 'Ceftazidime', genericName: 'Ceftazidime', categories: ['antibiotics'], aliases: ['Fortum'],
    instructions: 'Hospital use. Tell us about any rash or diarrhoea.', renal: 'eGFR 31–50: 1 g 12 hourly; 16–30: 1 g once daily; under 15: 500 mg once daily.',
    routes: [
      { route: 'intravenous', options: ['1 g', '2 g'], adult: { dose: '2 g', frequency: '8 hourly', duration: '7 days', maxDaily: '6 g' }, child: { weight: { unit: 'mg', perKg: 25, maxPerDose: 2000, maxPerKgPerDay: 150, round: 50 }, frequency: '8 hourly', duration: '7 days', note: 'Severe infection: 50 mg/kg (max 2 g) 8 hourly.' } },
      { route: 'intramuscular', adult: { dose: '1 g', frequency: '8 hourly', duration: '7 days', maxDaily: '3 g' }, child: { weight: { unit: 'mg', perKg: 25, maxPerDose: 1000, round: 50 }, frequency: '8 hourly', duration: '7 days' } },
    ],
  },
  {
    name: 'Cefepime', genericName: 'Cefepime', categories: ['antibiotics'], aliases: ['Maxipime'],
    instructions: 'Hospital use. Report confusion or twitching (more likely in kidney disease).', renal: 'eGFR 30–60: 2 g once daily or 1 g 12 hourly; lower below 30 (neurotoxicity).',
    routes: [{ route: 'intravenous', adult: { dose: '2 g', frequency: '12 hourly', duration: '7 days', maxDaily: '6 g', note: 'Severe or febrile neutropenia: 2 g 8 hourly.' }, child: { weight: { unit: 'mg', perKg: 50, maxPerDose: 2000, round: 50 }, frequency: '12 hourly', duration: '7 days', minAgeMonths: 2, avoidReason: 'Not under 2 months.' } }],
  },
  {
    name: 'Cefixime', genericName: 'Cefixime', categories: ['antibiotics'], aliases: ['Suprax'],
    instructions: `Can be taken with or without food. ${FINISH}`, renal: 'eGFR under 20: max 200 mg a day.',
    routes: [{
      route: 'oral', options: ['200 mg', '400 mg', '100 mg/5 mL'], frequencies: ['Once daily', '12 hourly'],
      adult: { dose: '400 mg', frequency: 'Once daily', duration: '7 days', maxDaily: '400 mg', note: 'Typhoid: 200 mg 12 hourly for 14 days.' },
      child: { weight: { unit: 'mg', perKg: 8, maxPerDose: 400, maxPerDay: 400, round: 10 }, frequency: 'Once daily', duration: '7 days', minAgeMonths: 6, avoidReason: 'Not under 6 months.', note: 'Typhoid: 10 mg/kg 12 hourly (max 200 mg a dose).' },
    }],
  },
  {
    name: 'Cefpodoxime', genericName: 'Cefpodoxime', categories: ['antibiotics'], aliases: ['Orelox'],
    instructions: `Take tablets with food. ${FINISH}`, renal: 'eGFR under 40: once daily.',
    routes: [{ route: 'oral', adult: { dose: '200 mg', frequency: '12 hourly', duration: '7 days', maxDaily: '400 mg' }, child: { weight: { unit: 'mg', perKg: 4, maxPerDose: 100, round: 5 }, frequency: '12 hourly', duration: '7 days', minAgeMonths: 6, avoidReason: 'Not under 6 months in this list.' } }],
  },

  // ── Carbapenems, glycopeptides, oxazolidinones ───────────────────────
  {
    name: 'Meropenem', genericName: 'Meropenem', categories: ['antibiotics'], aliases: ['Meronem'],
    instructions: 'Hospital use; reserve antibiotic (culture-guided). Lowers valproate levels sharply: do not combine.', renal: 'eGFR 26–50: 12 hourly; 10–25: half dose 12 hourly; under 10: half dose once daily.',
    routes: [{
      route: 'intravenous', options: ['500 mg', '1 g', '2 g'], adult: { dose: '1 g', frequency: '8 hourly', duration: '7 days', maxDaily: '6 g', note: 'Meningitis: 2 g 8 hourly.' },
      child: { weightBands: [{ minKg: 50, maxKg: 400, dose: '1 g' }], weight: { unit: 'mg', perKg: 20, maxPerDose: 1000, round: 50 }, frequency: '8 hourly', duration: '7 days', minAgeMonths: 3, avoidReason: 'Under 3 months: neonatal / infant formulary.', note: 'Severe infection: 40 mg/kg (max 2 g) 8 hourly.' },
    }],
  },
  {
    name: 'Imipenem-Cilastatin', genericName: 'Imipenem with Cilastatin', categories: ['antibiotics'], aliases: ['Tienam', 'Imipenem'],
    instructions: 'Hospital use; reserve antibiotic. Can cause fits at high doses or in kidney failure.', renal: 'Reduce the dose if eGFR is under 90 (fits); avoid under 15 unless dialysed.',
    routes: [{ route: 'intravenous', adult: { dose: '500 mg', frequency: '6 hourly', duration: '7 days', maxDaily: '4 g' }, child: { weight: { unit: 'mg', perKg: 15, maxPerDose: 500, round: 25 }, frequency: '6 hourly', duration: '7 days', minAgeMonths: 3, avoidReason: 'Under 3 months: neonatal / infant formulary.' } }],
  },
  {
    name: 'Ertapenem', genericName: 'Ertapenem', categories: ['antibiotics'], aliases: ['Invanz'],
    instructions: 'Hospital use; reserve antibiotic. Once a day.', renal: 'eGFR under 30: 500 mg once daily.',
    routes: [{ route: 'intravenous', adult: { dose: '1 g', frequency: 'Once daily', duration: '7 days', maxDaily: '1 g' }, child: { weight: { unit: 'mg', perKg: 15, maxPerDose: 500, round: 25 }, frequency: '12 hourly', duration: '7 days', minAgeMonths: 3, avoidReason: 'Not under 3 months.' } }],
  },
  {
    name: 'Vancomycin', genericName: 'Vancomycin', categories: ['antibiotics'], aliases: ['Vancocin'],
    instructions: 'Infuse slowly (at least 60 minutes for 1 g; no faster than 10 mg a minute) to avoid flushing ("red man" reaction). Trough level before the 4th dose (aim 10–20 mg/L; 15–20 for bone or deep infection).',
    renal: 'Nephrotoxic: dose by levels; lengthen the interval if eGFR is under 60.',
    routes: [
      {
        route: 'intravenous', options: ['500 mg', '750 mg', '1 g', '1.5 g'], frequencies: ['12 hourly', '8 hourly'],
        adult: { dose: '1 g', frequency: '12 hourly', duration: '7 days', maxDaily: '4 g', weight: { unit: 'mg', perKg: 15, maxPerDose: 2000, round: 250 }, note: 'Seriously ill: loading dose 25–30 mg/kg (max 2 g). Adjust by trough levels.' },
        child: { weight: { unit: 'mg', perKg: 15, maxPerDose: 2000, maxPerKgPerDay: 60, round: 25 }, frequency: '6 hourly', duration: '7 days', note: '12 years and over: 15–20 mg/kg 8–12 hourly. Adjust by levels.' },
      },
      {
        route: 'oral', options: ['125 mg', '500 mg'], adult: { dose: '125 mg', frequency: '6 hourly', duration: '10 days', maxDaily: '2 g', note: 'Oral vancomycin is ONLY for C. difficile colitis (not absorbed).' },
        child: { weight: { unit: 'mg', perKg: 10, maxPerDose: 125, round: 5 }, frequency: '6 hourly', duration: '10 days' },
        instructions: 'For C. difficile diarrhoea only. Swallow capsules whole; finish the 10-day course.',
      },
    ],
  },
  {
    name: 'Linezolid', genericName: 'Linezolid', categories: ['antibiotics', 'antituberculosis'], aliases: ['Zyvox'],
    instructions: 'Can be taken with or without food. Avoid large amounts of tyramine-rich food (aged cheese, fermented soy, yeast extract) and decongestants. Blood counts weekly; report tingling, numbness or blurred vision. Usually no longer than 28 days.',
    routes: [
      {
        route: 'oral', adult: { dose: '600 mg', frequency: '12 hourly', duration: '14 days', maxDaily: '1.2 g' },
        child: { weight: { unit: 'mg', perKg: 10, maxPerDose: 600, round: 25 }, frequency: '8 hourly', duration: '14 days', note: '12 years and over: 600 mg 12 hourly.' },
        byCategory: { antituberculosis: { adult: { dose: '600 mg', frequency: 'Once daily', duration: '6 months', maxDaily: '600 mg', note: 'Drug-resistant TB regimens (BPaLM): specialist programme only.' }, child: { weight: { unit: 'mg', perKg: 15, maxPerDose: 600, round: 25 }, frequency: 'Once daily' } } },
      },
      { route: 'intravenous', adult: { dose: '600 mg', frequency: '12 hourly', duration: '14 days', maxDaily: '1.2 g' }, child: { weight: { unit: 'mg', perKg: 10, maxPerDose: 600, round: 25 }, frequency: '8 hourly', duration: '14 days' } },
    ],
  },

  // ── Aminoglycosides ──────────────────────────────────────────────────
  {
    name: 'Gentamicin', genericName: 'Gentamicin', categories: ['antibiotics'], aliases: ['Garamycin'],
    instructions: 'Hospital use. Kidney function and levels are checked; report ringing in the ears, dizziness or reduced hearing.',
    renal: AMINOGLYCOSIDE_RENAL, elderly: 'Higher risk of kidney and ear damage: use levels; consider 5 mg/kg.',
    routes: [
      {
        route: 'intravenous', options: ['80 mg', '120 mg', '160 mg', '240 mg', '5 mg/kg', '7 mg/kg'], frequencies: ['Once daily', '8 hourly'],
        adult: {
          dose: '7 mg/kg', frequency: 'Once daily', duration: '5 days',
          // Owner confirmed 21 Dec 2026: 7 mg/kg once daily (Hartford) per the owner's brief; many units use 5 mg/kg. Obese patients: dose on ideal or adjusted body weight (cap here = 80 kg).
          weight: { unit: 'mg', perKg: 7, maxPerDose: 560, round: 20 },
          note: 'Once-daily dosing: level 6–14 hours after the first dose (Hartford nomogram). Multiple-daily: 1–1.7 mg/kg 8 hourly. Use ideal body weight in obesity.',
        },
        child: { weight: { unit: 'mg', perKg: 7, maxPerDose: 560, round: 5 }, frequency: 'Once daily', duration: '5 days', note: 'Trough level before the second dose (under 1 mg/L).' },
        instructions: 'Infuse over 20–30 minutes (once-daily dose) or slow IV over 3 minutes. Check levels and kidney function.',
      },
      {
        route: 'intramuscular', options: ['80 mg', '120 mg'], frequencies: ['Once daily', '8 hourly'],
        adult: { dose: '5 mg/kg', frequency: 'Once daily', duration: '5 days', weight: { unit: 'mg', perKg: 5, maxPerDose: 400, round: 20 } },
        child: { weight: { unit: 'mg', perKg: 7, maxPerDose: 560, round: 5 }, frequency: 'Once daily', duration: '5 days' },
      },
    ],
  },
  {
    name: 'Amikacin', genericName: 'Amikacin', categories: ['antibiotics'], aliases: ['Amikin'],
    instructions: 'Hospital use. Kidney function and levels are checked; report ringing in the ears, dizziness or reduced hearing.', renal: AMINOGLYCOSIDE_RENAL,
    routes: [
      { route: 'intravenous', options: ['250 mg', '500 mg', '15 mg/kg'], adult: { dose: '15 mg/kg', frequency: 'Once daily', duration: '7 days', maxDaily: '1.5 g', weight: { unit: 'mg', perKg: 15, maxPerDose: 1500, round: 50 } }, child: { weight: { unit: 'mg', perKg: 15, maxPerDose: 1500, round: 10 }, frequency: 'Once daily', duration: '7 days' } },
      { route: 'intramuscular', adult: { dose: '15 mg/kg', frequency: 'Once daily', duration: '7 days', maxDaily: '1.5 g', weight: { unit: 'mg', perKg: 15, maxPerDose: 1500, round: 50 } }, child: { weight: { unit: 'mg', perKg: 15, maxPerDose: 1500, round: 10 }, frequency: 'Once daily', duration: '7 days' } },
    ],
  },
  {
    name: 'Streptomycin', genericName: 'Streptomycin', categories: ['antituberculosis', 'antibiotics'],
    instructions: 'Deep IM injection. Report ringing in the ears, dizziness, unsteadiness or reduced hearing. Kidney function is checked.',
    renal: AMINOGLYCOSIDE_RENAL, elderly: 'Over 60: 500–750 mg a day.',
    routes: [{
      route: 'intramuscular', options: ['750 mg', '1 g'], adult: { dose: '1 g', frequency: 'Once daily', duration: '2 months', maxDaily: '1 g', weight: { unit: 'mg', perKg: 15, maxPerDose: 1000, round: 50 } },
      child: { weight: { unit: 'mg', perKg: 15, maxPerDose: 1000, round: 25 }, frequency: 'Once daily', duration: '2 months' },
      byCategory: { antibiotics: { adult: { dose: '1 g', frequency: 'Once daily', duration: '7 days', maxDaily: '1 g', weight: { unit: 'mg', perKg: 15, maxPerDose: 1000, round: 50 }, note: 'Brucellosis (with doxycycline), plague, tularaemia.' } } },
    }],
  },

  // ── Quinolones ───────────────────────────────────────────────────────
  {
    name: 'Ciprofloxacin', genericName: 'Ciprofloxacin', categories: ['antibiotics'], aliases: ['Ciprotab', 'Cipro', 'Ciproxin'],
    instructions: QUINOLONE, renal: QUINOLONE_RENAL, elderly: 'Higher risk of tendon rupture (especially with steroids) and confusion.',
    routes: [
      {
        route: 'oral', options: ['250 mg', '500 mg', '750 mg'], adult: { dose: '500 mg', frequency: '12 hourly', duration: '7 days', maxDaily: '1.5 g', note: 'Uncomplicated cystitis: 3 days. Typhoid: 7–14 days.' },
        child: { weight: { unit: 'mg', perKg: 10, maxPerDose: 750, maxPerKgPerDay: 40, round: 25 }, frequency: '12 hourly', duration: '7 days', note: 'Only when the benefit outweighs the risk to joints (e.g. resistant typhoid, pseudomonas).' },
      },
      {
        route: 'intravenous', options: ['200 mg', '400 mg'], adult: { dose: '400 mg', frequency: '12 hourly', duration: '5 days', maxDaily: '1.2 g', note: 'Severe or pseudomonal: 400 mg 8 hourly.' },
        child: { weight: { unit: 'mg', perKg: 10, maxPerDose: 400, round: 10 }, frequency: '12 hourly', duration: '5 days' },
        instructions: 'Infuse over 60 minutes into a large vein. Switch to tablets as soon as possible (well absorbed).',
      },
    ],
  },
  {
    name: 'Levofloxacin', genericName: 'Levofloxacin', categories: ['antibiotics', 'antituberculosis'], aliases: ['Tavanic'],
    instructions: QUINOLONE, renal: 'eGFR 20–50: usual first dose, then half; under 20: a quarter.', elderly: 'Higher risk of tendon rupture.',
    routes: [
      {
        route: 'oral', options: ['250 mg', '500 mg', '750 mg'], frequencies: ['Once daily', '12 hourly'],
        adult: { dose: '500 mg', frequency: 'Once daily', duration: '7 days', maxDaily: '1 g', note: 'Severe pneumonia: 500 mg 12 hourly.' },
        child: { avoid: true, avoidReason: 'Not for children except drug-resistant TB (specialist).' },
        byCategory: {
          antituberculosis: {
            // Owner confirmed 21 Dec 2026: WHO 2022 DR-TB weight bands (under 46 kg 750 mg; 46 kg and over 1 g).
            adult: { dose: '750 mg', frequency: 'Once daily', duration: '6 months', maxDaily: '1 g', weightBands: [{ minKg: 30, maxKg: 46, dose: '750 mg' }, { minKg: 46, maxKg: 300, dose: '1 g' }], note: 'Drug-resistant TB: programme regimen only.' },
            child: { weight: { unit: 'mg', perKg: 17.5, maxPerDose: 1000, round: 25 }, frequency: 'Once daily', note: 'Drug-resistant TB: 15–20 mg/kg once daily (specialist).' },
          },
        },
      },
      { route: 'intravenous', adult: { dose: '500 mg', frequency: 'Once daily', duration: '5 days', maxDaily: '1 g' }, child: { avoid: true, avoidReason: 'Not for children except drug-resistant TB (specialist).' }, instructions: 'Infuse 500 mg over at least 60 minutes.' },
    ],
  },
  {
    name: 'Ofloxacin', genericName: 'Ofloxacin', categories: ['antibiotics'], aliases: ['Tarivid'],
    instructions: QUINOLONE, renal: QUINOLONE_RENAL,
    routes: [
      { route: 'oral', options: ['200 mg', '400 mg'], adult: { dose: '400 mg', frequency: '12 hourly', duration: '7 days', maxDaily: '800 mg' }, child: { avoid: true, avoidReason: 'Not for children in this list.' } },
      { route: 'intravenous', adult: { dose: '400 mg', frequency: '12 hourly', duration: '5 days', maxDaily: '800 mg' }, child: { avoid: true, avoidReason: 'Not for children in this list.' } },
    ],
  },
  {
    name: 'Moxifloxacin', genericName: 'Moxifloxacin', categories: ['antibiotics', 'antituberculosis'], aliases: ['Avelox'],
    instructions: `${QUINOLONE} Can affect heart rhythm: tell us about palpitations or fainting.`, hepatic: 'Avoid in severe liver disease.',
    routes: [
      {
        route: 'oral', adult: { dose: '400 mg', frequency: 'Once daily', duration: '7 days', maxDaily: '400 mg' }, child: { avoid: true, avoidReason: 'Not for children except drug-resistant TB (specialist).' },
        byCategory: { antituberculosis: { adult: { dose: '400 mg', frequency: 'Once daily', duration: '6 months', maxDaily: '400 mg', note: 'Drug-resistant TB (BPaLM): programme regimen only.' }, child: { weight: { unit: 'mg', perKg: 12.5, maxPerDose: 400, round: 25 }, frequency: 'Once daily', note: '10–15 mg/kg once daily (specialist).' } } },
      },
      { route: 'intravenous', adult: { dose: '400 mg', frequency: 'Once daily', duration: '7 days', maxDaily: '400 mg' }, child: { avoid: true, avoidReason: 'Not for children in this list.' }, instructions: 'Infuse over 60 minutes.' },
    ],
  },

  // ── Nitroimidazoles ──────────────────────────────────────────────────
  {
    name: 'Metronidazole', genericName: 'Metronidazole', categories: ['antibiotics', 'antiparasitics'], aliases: ['Flagyl'],
    instructions: 'Take with or after food; swallow tablets whole with water (they taste bitter). Do not drink alcohol during the course and for 48 hours after (severe sickness). It can cause a metallic taste and darker urine.',
    hepatic: 'Severe liver disease: one third of the dose.',
    routes: [
      {
        route: 'oral', options: ['200 mg', '400 mg', '500 mg', '200 mg/5 mL'], adult: { dose: '400 mg', frequency: '8 hourly', duration: '7 days', maxDaily: '4 g' },
        child: { weight: { unit: 'mg', perKg: 7.5, maxPerDose: 400, round: 25 }, frequency: '8 hourly', duration: '7 days' },
        byCategory: {
          antiparasitics: {
            adult: { dose: '800 mg', frequency: '8 hourly', duration: '5 days', maxDaily: '2.4 g', note: 'Amoebic dysentery: 800 mg 8 hourly for 5 days (liver abscess 5–10 days), then a luminal agent. Giardiasis: 400 mg 8 hourly for 5 days. Trichomoniasis: 2 g once.' },
            child: { bands: [{ minMonths: 12, maxMonths: 36, dose: '200 mg' }, { minMonths: 36, maxMonths: 84, dose: '200 mg', frequency: '6 hourly' }, { minMonths: 84, maxMonths: 120, dose: '400 mg' }, { minMonths: 120, maxMonths: 192, dose: '800 mg' }], frequency: '8 hourly', duration: '5 days', minAgeMonths: 12, avoidReason: 'Under 1 year: dose by weight on specialist advice.' },
          },
        },
      },
      {
        route: 'intravenous', adult: { dose: '500 mg', frequency: '8 hourly', duration: '5 days', maxDaily: '1.5 g' },
        child: { weight: { unit: 'mg', perKg: 7.5, maxPerDose: 500, round: 25 }, frequency: '8 hourly', duration: '5 days' },
        instructions: 'Infuse over 20–30 minutes. Switch to tablets when eating (well absorbed).',
      },
      {
        route: 'rectal', adult: { dose: '1 g', frequency: '8 hourly', duration: '3 days', maxDaily: '3 g' },
        child: { bands: [{ minMonths: 12, maxMonths: 60, dose: '250 mg' }, { minMonths: 60, maxMonths: 120, dose: '500 mg' }, { minMonths: 120, maxMonths: 192, dose: '1 g' }], frequency: '8 hourly', duration: '3 days', minAgeMonths: 12, avoidReason: 'Under 1 year: use IV or oral.' },
        instructions: 'Suppository into the back passage. No alcohol during and for 48 hours after.',
      },
    ],
  },
  {
    name: 'Tinidazole', genericName: 'Tinidazole', categories: ['antibiotics', 'antiparasitics'], aliases: ['Fasigyn'],
    instructions: 'Take with or after food. Do not drink alcohol during the course and for 72 hours after.',
    routes: [{
      route: 'oral', options: ['500 mg', '1 g', '2 g'], frequencies: ['Once only', 'Once daily'],
      adult: { dose: '2 g', frequency: 'Once only', maxDaily: '2 g', note: 'Giardiasis, trichomoniasis: single 2 g dose. Amoebic dysentery: 2 g once daily for 3 days.' },
      child: { weight: { unit: 'mg', perKg: 50, maxPerDose: 2000, round: 50 }, frequency: 'Once only', minAgeMonths: 12, avoidReason: 'Not under 1 year.' },
    }],
  },

  // ── Macrolides, lincosamides, tetracyclines, others ───────────────────
  {
    name: 'Azithromycin', genericName: 'Azithromycin', categories: ['antibiotics'], aliases: ['Zithromax', 'Azithral'],
    instructions: 'Once a day. Capsules 1 hour before or 2 hours after food; tablets and suspension with or without food. Not within 2 hours of antacids. Tell us about palpitations or fainting.',
    hepatic: 'Avoid in severe liver disease.',
    routes: [
      {
        route: 'oral', options: ['250 mg', '500 mg', '1 g', '200 mg/5 mL'], frequencies: ['Once daily', 'Once only'],
        adult: { dose: '500 mg', frequency: 'Once daily', duration: '3 days', maxDaily: '500 mg', note: 'Chlamydia: 1 g once. Typhoid: 1 g once daily for 7 days (resistant strains).' },
        child: { weight: { unit: 'mg', perKg: 10, maxPerDose: 500, round: 10 }, frequency: 'Once daily', duration: '3 days', minAgeMonths: 6, avoidReason: 'Not under 6 months in this list.' },
      },
      { route: 'intravenous', adult: { dose: '500 mg', frequency: 'Once daily', duration: '3 days', maxDaily: '500 mg' }, child: { weight: { unit: 'mg', perKg: 10, maxPerDose: 500, round: 10 }, frequency: 'Once daily', duration: '3 days', minAgeMonths: 6, avoidReason: 'Not under 6 months.' }, instructions: 'Infuse over 60 minutes (never as a bolus).' },
    ],
  },
  {
    name: 'Clarithromycin', genericName: 'Clarithromycin', categories: ['antibiotics'], aliases: ['Klacid'],
    instructions: 'Take with or without food. Many interactions (statins, warfarin, some heart and HIV medicines): tell us everything you take. Tell us about palpitations or fainting.',
    renal: 'eGFR under 30: halve the dose.',
    routes: [
      { route: 'oral', options: ['250 mg', '500 mg', '125 mg/5 mL'], adult: { dose: '500 mg', frequency: '12 hourly', duration: '7 days', maxDaily: '1 g' }, child: { weight: { unit: 'mg', perKg: 7.5, maxPerDose: 500, round: 12.5 }, frequency: '12 hourly', duration: '7 days', minAgeMonths: 1, avoidReason: 'Newborns: neonatal formulary.' } },
      { route: 'intravenous', adult: { dose: '500 mg', frequency: '12 hourly', duration: '5 days', maxDaily: '1 g' }, child: { weight: { unit: 'mg', perKg: 7.5, maxPerDose: 500, round: 12.5 }, frequency: '12 hourly', duration: '5 days' }, instructions: 'Infuse over 60 minutes into a large vein.' },
    ],
  },
  {
    name: 'Erythromycin', genericName: 'Erythromycin', categories: ['antibiotics'], aliases: ['Erythrocin'],
    instructions: 'Take before or with food as the label says (forms differ). Can upset the stomach. Many interactions: tell us what else you take.',
    routes: [
      {
        route: 'oral', options: ['250 mg', '500 mg', '125 mg/5 mL'], adult: { dose: '500 mg', frequency: '6 hourly', duration: '7 days', maxDaily: '4 g' },
        child: { weight: { unit: 'mg', perKg: 12.5, maxPerDose: 500, round: 25 }, bands: [{ minMonths: 1, maxMonths: 24, dose: '125 mg' }, { minMonths: 24, maxMonths: 96, dose: '250 mg' }, { minMonths: 96, maxMonths: 192, dose: '500 mg' }], frequency: '6 hourly', duration: '7 days' },
      },
      // Owner confirmed 21 Dec 2026: BNF IV 12.5 mg/kg 6 hourly (max 4 g a day); the fixed 1 g is the 80 kg equivalent.
      { route: 'intravenous', adult: { dose: '1 g', frequency: '6 hourly', duration: '5 days', maxDaily: '4 g', weight: { unit: 'mg', perKg: 12.5, maxPerDose: 1000, round: 50 } }, child: { weight: { unit: 'mg', perKg: 12.5, maxPerDose: 1000, round: 25 }, frequency: '6 hourly', duration: '5 days' }, instructions: 'Infuse over 20–60 minutes (painful, irritant).' },
    ],
  },
  {
    name: 'Clindamycin', genericName: 'Clindamycin', categories: ['antibiotics', 'antimalarials'], aliases: ['Dalacin'],
    instructions: 'Swallow capsules with a full glass of water. Stop and contact us at once if you get diarrhoea, especially watery or bloody (C. difficile).',
    hepatic: 'Severe liver disease: reduce the dose.',
    routes: [
      {
        route: 'oral', options: ['150 mg', '300 mg', '450 mg'], adult: { dose: '300 mg', frequency: '6 hourly', duration: '7 days', maxDaily: '1.8 g', note: 'Severe infection: 450 mg 6 hourly.' },
        child: { weight: { unit: 'mg', perKg: 6, maxPerDose: 450, round: 25 }, frequency: '6 hourly', duration: '7 days' },
        byCategory: {
          antimalarials: {
            adult: { dose: '450 mg', frequency: '8 hourly', duration: '7 days', maxDaily: '1.35 g', note: 'With quinine for falciparum malaria (when doxycycline is unsuitable, e.g. pregnancy or children).' },
            child: { weight: { unit: 'mg', perKg: 7, maxPerDose: 450, round: 25 }, frequency: '8 hourly', duration: '7 days' },
          },
        },
      },
      {
        route: 'intravenous', options: ['300 mg', '600 mg', '900 mg'], frequencies: ['8 hourly', '6 hourly'],
        adult: { dose: '600 mg', frequency: '8 hourly', duration: '5 days', maxDaily: '4.8 g', note: 'Necrotising fasciitis / toxin suppression: 900 mg 8 hourly (with a penicillin).' },
        child: { weight: { unit: 'mg', perKg: 6.25, maxPerDose: 600, maxPerKgPerDay: 40, round: 25 }, frequency: '6 hourly', duration: '5 days' },
        instructions: 'Infuse over 10–60 minutes (never as a bolus). Report diarrhoea at once.',
      },
    ],
  },
  {
    name: 'Doxycycline', genericName: 'Doxycycline', categories: ['antibiotics', 'antimalarials'], aliases: ['Vibramycin'],
    instructions: 'Swallow with a full glass of water, sitting or standing upright, and not at bedtime (it can burn the gullet). Avoid milk, antacids, iron and zinc within 2 hours. It makes skin burn easily in the sun. Not in pregnancy.',
    routes: [
      {
        route: 'oral', options: ['100 mg', '200 mg'], frequencies: ['12 hourly', 'Once daily'],
        adult: { dose: '100 mg', frequency: '12 hourly', duration: '7 days', maxDaily: '200 mg', note: 'Many infections: 200 mg on day 1, then 100 mg a day; 100 mg 12 hourly for severe infection.' },
        child: { bands: [{ minMonths: 144, maxMonths: 192, dose: '100 mg' }], frequency: '12 hourly', duration: '7 days', minAgeMonths: 144, avoidReason: 'Not under 12 years (stains teeth), except for serious infection on specialist advice.' },
        byCategory: {
          antimalarials: {
            adult: { dose: '100 mg', frequency: '12 hourly', duration: '7 days', maxDaily: '200 mg', note: 'With quinine (or after IV artesunate) for falciparum malaria. Prophylaxis for visitors: 100 mg once daily from 2 days before until 4 weeks after.' },
            child: { bands: [{ minMonths: 144, maxMonths: 192, dose: '100 mg' }], frequency: '12 hourly', duration: '7 days', minAgeMonths: 144, avoidReason: 'Not under 12 years (stains teeth): use clindamycin with quinine.' },
          },
        },
      },
      // Owner confirmed 21 Dec 2026: IV doxycycline is rarely stocked in Nigeria; kept from the old catalogue.
      { route: 'intravenous', adult: { dose: '100 mg', frequency: '12 hourly', duration: '5 days', maxDaily: '200 mg' }, child: { avoid: true, avoidReason: 'Not under 12 years.' }, instructions: 'Slow infusion over 1–2 hours; protect from light.' },
    ],
  },
  {
    name: 'Tetracycline', genericName: 'Tetracycline', categories: ['antibiotics'],
    instructions: 'Take on an empty stomach (1 hour before food) with a full glass of water, sitting upright. Avoid milk, antacids, iron and zinc within 2 hours. Not in pregnancy.',
    renal: 'Avoid if eGFR is under 30 (use doxycycline).',
    routes: [{ route: 'oral', adult: { dose: '500 mg', frequency: '6 hourly', duration: '7 days', maxDaily: '2 g' }, child: { bands: [{ minMonths: 144, maxMonths: 192, dose: '250 mg' }], frequency: '6 hourly', duration: '7 days', minAgeMonths: 144, avoidReason: 'Not under 12 years (stains teeth).' } }],
  },
  {
    name: 'Chloramphenicol', genericName: 'Chloramphenicol', categories: ['antibiotics'], aliases: ['Chloromycetin'],
    instructions: 'Reserve antibiotic (typhoid, meningitis when others fail). Blood counts twice a week; report sore throat, fever, bruising or unusual tiredness. Capsules on an empty stomach.',
    hepatic: 'Reduce the dose in liver disease.',
    routes: [
      {
        route: 'intravenous', adult: { dose: '1 g', frequency: '6 hourly', duration: '10 days', maxDaily: '4 g', weight: { unit: 'mg', perKg: 12.5, maxPerDose: 1000, round: 50 }, note: '50 mg/kg a day in 4 doses; meningitis up to 100 mg/kg a day (reduce when better).' },
        child: { weight: { unit: 'mg', perKg: 12.5, maxPerDose: 1000, round: 25 }, frequency: '6 hourly', duration: '10 days', minAgeMonths: 1, avoidReason: 'Newborns: grey baby syndrome — neonatal formulary only.' },
      },
      { route: 'oral', adult: { dose: '500 mg', frequency: '6 hourly', duration: '10 days', maxDaily: '4 g' }, child: { weight: { unit: 'mg', perKg: 12.5, maxPerDose: 500, round: 25 }, frequency: '6 hourly', duration: '10 days', minAgeMonths: 1, avoidReason: 'Newborns: grey baby syndrome.' } },
    ],
  },
  {
    name: 'Co-trimoxazole', genericName: 'Sulfamethoxazole-Trimethoprim', categories: ['antibiotics', 'antiretrovirals'], aliases: ['Septrin', 'Bactrim', 'Cotrimoxazole', 'Sulfamethoxazole-Trimethoprim'],
    instructions: 'Take with a full glass of water and drink plenty. Stop and get help at once for any rash, mouth ulcers, sore throat or fever (rare severe reactions). Do not take if allergic to sulfonamides ("sulfa").',
    renal: 'eGFR 15–30: halve the dose; avoid under 15.', elderly: 'Higher risk of serious skin and blood reactions; watch potassium.',
    routes: [
      {
        route: 'oral', options: ['480 mg', '960 mg', '240 mg/5 mL'], frequencies: ['12 hourly', 'Once daily'],
        adult: { dose: '960 mg', frequency: '12 hourly', duration: '7 days', maxDaily: '1.92 g' },
        child: { bands: [{ minMonths: 1.5, maxMonths: 6, dose: '120 mg' }, { minMonths: 6, maxMonths: 72, dose: '240 mg' }, { minMonths: 72, maxMonths: 144, dose: '480 mg' }, { minMonths: 144, maxMonths: 192, dose: '960 mg' }], frequency: '12 hourly', duration: '7 days', minAgeMonths: 1.5, avoidReason: 'Not under 6 weeks (kernicterus risk).' },
        byCategory: {
          antiretrovirals: {
            adult: { dose: '960 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '960 mg', note: 'HIV prophylaxis (PCP, toxoplasma, malaria, bacterial infection) per national guidelines.' },
            child: { bands: [{ minMonths: 1.5, maxMonths: 6, dose: '120 mg' }, { minMonths: 6, maxMonths: 60, dose: '240 mg' }, { minMonths: 60, maxMonths: 168, dose: '480 mg' }, { minMonths: 168, maxMonths: 192, dose: '960 mg' }], frequency: 'Once daily', duration: 'Ongoing', minAgeMonths: 1.5, avoidReason: 'From 6 weeks (HIV-exposed infants).' },
            instructions: 'One dose every day, long-term, to prevent infections. Drink plenty of water. Stop and get help at once for any rash or mouth ulcers.',
          },
        },
      },
      { route: 'intravenous', adult: { dose: '960 mg', frequency: '12 hourly', duration: '5 days', maxDaily: '1.92 g', note: 'PCP treatment: 120 mg/kg a day in 2–4 doses (specialist).' }, child: { weight: { unit: 'mg', perKg: 18, maxPerDose: 960, round: 10 }, frequency: '12 hourly', duration: '5 days', minAgeMonths: 1.5, avoidReason: 'Not under 6 weeks.' }, instructions: 'Dilute and infuse over 60–90 minutes.' },
    ],
  },
  {
    name: 'Nitrofurantoin', genericName: 'Nitrofurantoin', categories: ['antibiotics'], aliases: ['Macrobid', 'Macrodantin', 'Furadantin'],
    instructions: 'Take with food or milk. It may colour urine dark yellow or brown. Stop and get advice for cough, breathlessness or tingling.',
    renal: 'Avoid if eGFR is under 45 (a short course is acceptable at 30–44 when nothing else suits).', elderly: 'Watch for lung and nerve side effects on longer courses.',
    routes: [{
      route: 'oral', options: ['50 mg', '100 mg', '100 mg MR'], frequencies: ['12 hourly', '6 hourly'],
      adult: { dose: '100 mg MR', frequency: '12 hourly', duration: '3 days', maxDaily: '400 mg', note: 'Uncomplicated cystitis in women: 3 days; men 7 days. Standard capsules: 50 mg 6 hourly.' },
      child: { weight: { unit: 'mg', perKg: 0.75, maxPerDose: 50, round: 5 }, frequency: '6 hourly', duration: '3 days', minAgeMonths: 3, avoidReason: 'Not under 3 months.' },
    }],
  },
  {
    name: 'Trimethoprim', genericName: 'Trimethoprim', categories: ['antibiotics'],
    instructions: 'Can be taken with or without food. Drink plenty of fluids. Tell us about a rash or sore throat.', renal: 'eGFR 15–30: halve the dose after 3 days; avoid under 15.',
    routes: [{ route: 'oral', options: ['100 mg', '200 mg'], adult: { dose: '200 mg', frequency: '12 hourly', duration: '3 days', maxDaily: '400 mg', note: 'Cystitis: women 3 days, men 7 days.' }, child: { weight: { unit: 'mg', perKg: 4, maxPerDose: 200, round: 5 }, frequency: '12 hourly', duration: '3 days', minAgeMonths: 3, avoidReason: 'Not under 3 months in this list.' } }],
  },
  {
    name: 'Fosfomycin', genericName: 'Fosfomycin Trometamol', categories: ['antibiotics'], aliases: ['Monurol'],
    instructions: 'Dissolve the sachet in half a glass of water and drink at once, on an empty stomach, preferably at bedtime after emptying the bladder.',
    routes: [{ route: 'oral', adult: { dose: '3 g', frequency: 'Once only', maxDaily: '3 g', note: 'Uncomplicated cystitis in women.' }, child: { bands: [{ minMonths: 144, maxMonths: 192, dose: '3 g' }], frequency: 'Once only', minAgeMonths: 144, avoidReason: 'Not under 12 years.' } }],
  },

  // ── Anti-TB ──────────────────────────────────────────────────────────
  {
    name: 'Rifampicin', genericName: 'Rifampicin', categories: ['antituberculosis', 'antibiotics'], aliases: ['Rifampin', 'Rifadin'],
    instructions: RIFAMPICIN_COMMON, hepatic: 'Liver tests before and during; avoid or reduce in liver disease.',
    routes: [
      {
        route: 'oral', options: ['150 mg', '300 mg', '450 mg', '600 mg'], frequencies: ['Once daily', '12 hourly'],
        adult: { dose: '600 mg', frequency: 'Once daily', duration: '6 months', maxDaily: '600 mg', weightBands: [{ minKg: 30, maxKg: 50, dose: '450 mg' }, { minKg: 50, maxKg: 300, dose: '600 mg' }], note: 'TB: as part of the fixed-dose combination (RHZE then RH) where possible.' },
        child: { weight: { unit: 'mg', perKg: 15, maxPerDose: 600, round: 25 }, frequency: 'Once daily', duration: '6 months', note: 'TB: 10–20 mg/kg once daily (WHO); use the child fixed-dose combination where possible.' },
        byCategory: {
          antibiotics: {
            // Owner confirmed 21 Dec 2026: BNF gives 600–1200 mg a day in 2–4 doses for serious staphylococcal infection; 450 mg 12 hourly follows bone, joint and implant infection practice.
            adult: { dose: '450 mg', frequency: '12 hourly', maxDaily: '1.2 g', note: 'Add-on for staphylococcal implant, bone or biofilm infection, once the other antibiotic has cleared any bacteraemia. Course set by the infection (often 6–12 weeks).' },
            child: { weight: { unit: 'mg', perKg: 10, maxPerDose: 600, round: 25 }, frequency: '12 hourly', minAgeMonths: 1, avoidReason: 'Newborns: neonatal formulary.' },
            instructions: `${NEVER_ALONE} ${RIFAMPICIN_COMMON}`,
          },
        },
      },
      {
        route: 'intravenous', options: ['300 mg', '450 mg', '600 mg'], frequencies: ['Once daily', '12 hourly'],
        adult: { dose: '600 mg', frequency: 'Once daily', maxDaily: '600 mg', weightBands: [{ minKg: 30, maxKg: 50, dose: '450 mg' }, { minKg: 50, maxKg: 300, dose: '600 mg' }], note: 'TB when unable to swallow; switch to oral as soon as possible.' },
        child: { weight: { unit: 'mg', perKg: 15, maxPerDose: 600, round: 25 }, frequency: 'Once daily' },
        instructions: 'Infuse over 2–3 hours. Colours urine and tears orange-red. Many drug interactions.',
        byCategory: {
          antibiotics: {
            adult: { dose: '450 mg', frequency: '12 hourly', maxDaily: '1.2 g', note: 'Add-on for serious staphylococcal infection.' },
            child: { weight: { unit: 'mg', perKg: 10, maxPerDose: 600, round: 25 }, frequency: '12 hourly' },
            instructions: `${NEVER_ALONE} Infuse over 2–3 hours. Colours urine and tears orange-red. Many drug interactions.`,
          },
        },
      },
    ],
  },
  {
    name: 'Isoniazid', genericName: 'Isoniazid', categories: ['antituberculosis'], aliases: ['INH'],
    instructions: 'Take on an empty stomach, 1 hour before food, once a day. Take with pyridoxine (vitamin B6) to prevent nerve damage. Avoid alcohol. Report yellow eyes, dark urine, or tingling in the hands or feet.',
    hepatic: 'Liver tests in liver disease or heavy alcohol use.',
    routes: [{
      route: 'oral', options: ['100 mg', '300 mg'], adult: { dose: '300 mg', frequency: 'Once daily', duration: '6 months', maxDaily: '300 mg', weight: { unit: 'mg', perKg: 5, maxPerDose: 300, round: 50 }, note: 'TB preventive therapy: 300 mg daily for 6 months, with pyridoxine 25 mg.' },
      child: { weight: { unit: 'mg', perKg: 10, maxPerDose: 300, round: 25 }, frequency: 'Once daily', duration: '6 months', note: '7–15 mg/kg (WHO); with pyridoxine.' },
    }],
  },
  {
    name: 'Pyrazinamide', genericName: 'Pyrazinamide', categories: ['antituberculosis'],
    instructions: 'Take once a day with or without food. Report joint pain, yellow eyes or dark urine. Can bring on gout.', renal: 'eGFR under 30: three times a week.', hepatic: 'Liver tests; avoid in severe liver disease.',
    routes: [{
      route: 'oral', options: ['400 mg', '500 mg'], adult: { dose: '2 g', frequency: 'Once daily', duration: '2 months', maxDaily: '2 g', weightBands: [{ minKg: 30, maxKg: 50, dose: '1.5 g' }, { minKg: 50, maxKg: 300, dose: '2 g' }] },
      child: { weight: { unit: 'mg', perKg: 35, maxPerDose: 2000, round: 50 }, frequency: 'Once daily', duration: '2 months', note: '30–40 mg/kg (WHO).' },
    }],
  },
  {
    name: 'Ethambutol', genericName: 'Ethambutol', categories: ['antituberculosis'], aliases: ['Myambutol'],
    instructions: 'Take once a day with or without food. Have your eyesight checked before starting; stop and report at once any blurred vision or change in colour vision.',
    renal: 'eGFR under 30: 15–25 mg/kg three times a week; check levels.',
    routes: [{
      route: 'oral', options: ['100 mg', '400 mg'], adult: { dose: '1.2 g', frequency: 'Once daily', duration: '2 months', maxDaily: '1.6 g', weight: { unit: 'mg', perKg: 15, maxPerDose: 1600, round: 100 } },
      child: { weight: { unit: 'mg', perKg: 20, maxPerDose: 1600, round: 50 }, frequency: 'Once daily', duration: '2 months', note: '15–25 mg/kg (WHO).' },
    }],
  },
  {
    name: 'RHZE (Fixed Dose)', genericName: 'Rifampicin/Isoniazid/Pyrazinamide/Ethambutol 150/75/400/275 mg', categories: ['antituberculosis'], aliases: ['RHZE', 'Rifafour', '4FDC'],
    instructions: 'Swallow all the tablets together once a day on an empty stomach (1 hour before breakfast), every day for the 2-month intensive phase. Colours urine and tears orange-red; reduces hormonal contraceptives and many medicines. Take pyridoxine with it. Report yellow eyes, vomiting, blurred vision or tingling.',
    renal: 'eGFR under 30: separate drugs needed (pyrazinamide and ethambutol 3 times a week) — specialist.', hepatic: 'Liver tests before starting.',
    routes: [{
      route: 'oral', adult: { dose: '4 tablets', frequency: 'Once daily', duration: '2 months', maxDaily: 'Up to 5 tablets', weightBands: [{ minKg: 25, maxKg: 40, dose: '2 tablets' }, { minKg: 40, maxKg: 55, dose: '3 tablets' }, { minKg: 55, maxKg: 71, dose: '4 tablets' }, { minKg: 71, maxKg: 300, dose: '5 tablets' }], note: 'Intensive phase, then RH for 4 months.' },
      // Owner confirmed 21 Dec 2026: children under 25 kg use the dispersible child FDC (RHZ 75/50/150) plus ethambutol 100 mg, per NTBLCP weight bands.
      child: { weightBands: [{ minKg: 4, maxKg: 8, dose: '1 tablet RHZ 75/50/150 (dispersible) + ethambutol 100 mg' }, { minKg: 8, maxKg: 12, dose: '2 tablets RHZ 75/50/150 (dispersible) + ethambutol 200 mg' }, { minKg: 12, maxKg: 16, dose: '3 tablets RHZ 75/50/150 (dispersible) + ethambutol 300 mg' }, { minKg: 16, maxKg: 25, dose: '4 tablets RHZ 75/50/150 (dispersible) + ethambutol 400 mg' }, { minKg: 25, maxKg: 40, dose: '2 tablets' }, { minKg: 40, maxKg: 300, dose: '3 tablets' }], frequency: 'Once daily', duration: '2 months', note: 'Dissolve dispersible tablets in a little water.' },
    }],
  },
  {
    name: 'RH (Fixed Dose)', genericName: 'Rifampicin/Isoniazid 150/75 mg', categories: ['antituberculosis'], aliases: ['RH', 'Rifinah', '2FDC'],
    instructions: 'Swallow the tablets together once a day on an empty stomach (1 hour before breakfast) for the 4-month continuation phase. Colours urine and tears orange-red; reduces hormonal contraceptives and many medicines. Take pyridoxine with it.',
    hepatic: 'Liver tests if symptoms.',
    routes: [{
      route: 'oral', adult: { dose: '4 tablets', frequency: 'Once daily', duration: '4 months', maxDaily: 'Up to 5 tablets', weightBands: [{ minKg: 25, maxKg: 40, dose: '2 tablets' }, { minKg: 40, maxKg: 55, dose: '3 tablets' }, { minKg: 55, maxKg: 71, dose: '4 tablets' }, { minKg: 71, maxKg: 300, dose: '5 tablets' }] },
      // Owner confirmed 21 Dec 2026: child RH 75/50 dispersible bands per NTBLCP.
      child: { weightBands: [{ minKg: 4, maxKg: 8, dose: '1 tablet RH 75/50 (dispersible)' }, { minKg: 8, maxKg: 12, dose: '2 tablets RH 75/50 (dispersible)' }, { minKg: 12, maxKg: 16, dose: '3 tablets RH 75/50 (dispersible)' }, { minKg: 16, maxKg: 25, dose: '4 tablets RH 75/50 (dispersible)' }, { minKg: 25, maxKg: 40, dose: '2 tablets' }, { minKg: 40, maxKg: 300, dose: '3 tablets' }], frequency: 'Once daily', duration: '4 months' },
    }],
  },
  {
    name: 'Rifapentine', genericName: 'Rifapentine', categories: ['antituberculosis'], aliases: ['Priftin', '3HP'],
    instructions: 'Once a WEEK with isoniazid (3HP) for 12 weeks, with food. Colours urine and tears orange-red; reduces hormonal contraceptives and many medicines (not with most protease inhibitors). Report flu-like illness, dizziness or rash.',
    // Owner confirmed 21 Dec 2026: WHO 3HP weight bands (TB preventive treatment), from 2 years.
    routes: [{
      route: 'oral', adult: { dose: '900 mg', frequency: 'Weekly', duration: '12 weeks', maxDaily: '900 mg', weightBands: [{ minKg: 30, maxKg: 32.1, dose: '600 mg' }, { minKg: 32.1, maxKg: 50, dose: '750 mg' }, { minKg: 50, maxKg: 300, dose: '900 mg' }] },
      child: { weightBands: [{ minKg: 10, maxKg: 14.1, dose: '300 mg' }, { minKg: 14.1, maxKg: 25.1, dose: '450 mg' }, { minKg: 25.1, maxKg: 32.1, dose: '600 mg' }, { minKg: 32.1, maxKg: 50, dose: '750 mg' }, { minKg: 50, maxKg: 300, dose: '900 mg' }], frequency: 'Weekly', duration: '12 weeks', minAgeMonths: 24, avoidReason: 'Not under 2 years.' },
    }],
  },

  // ── Antifungals ──────────────────────────────────────────────────────
  {
    name: 'Fluconazole', genericName: 'Fluconazole', categories: ['antifungals'], aliases: ['Diflucan'],
    instructions: 'Can be taken with or without food. Interacts with warfarin, some diabetes tablets, statins and phenytoin: tell us what you take.', renal: 'eGFR under 50: halve the dose after the first (except single-dose thrush).',
    routes: [
      {
        route: 'oral', options: ['50 mg', '150 mg', '200 mg', '400 mg'], frequencies: ['Once daily', 'Once only'],
        adult: { dose: '50 mg', frequency: 'Once daily', duration: '7 days', maxDaily: '800 mg', note: 'Vaginal thrush: 150 mg once. Oesophageal or invasive candidiasis: 200–400 mg daily. Cryptococcal meningitis: specialist regimen.' },
        child: { weight: { unit: 'mg', perKg: 3, maxPerDose: 100, round: 5 }, frequency: 'Once daily', duration: '7 days', note: 'Mucosal candidiasis: 6 mg/kg on day 1, then 3 mg/kg. Invasive: 6–12 mg/kg (max 800 mg).' },
      },
      // Owner confirmed 21 Dec 2026: IV default is the invasive candidiasis dose (400 mg on day 1 then 200–400 mg).
      { route: 'intravenous', adult: { dose: '400 mg', frequency: 'Once daily', duration: '14 days', maxDaily: '800 mg' }, child: { weight: { unit: 'mg', perKg: 6, maxPerDose: 800, round: 10 }, frequency: 'Once daily', duration: '14 days' }, instructions: 'Infuse no faster than 10 mL a minute.' },
    ],
  },
  {
    name: 'Itraconazole', genericName: 'Itraconazole', categories: ['antifungals'], aliases: ['Sporanox'],
    instructions: 'Capsules: take right after a full meal. Liquid: on an empty stomach. Many interactions. Report breathlessness, ankle swelling or yellow eyes.',
    hepatic: 'Liver tests on courses over a month.',
    routes: [{ route: 'oral', options: ['100 mg', '200 mg'], frequencies: ['Once daily', '12 hourly'], adult: { dose: '200 mg', frequency: 'Once daily', duration: '7 days', maxDaily: '400 mg', note: 'Tinea: 100–200 mg daily for 1–2 weeks; histoplasmosis / sporotrichosis: 200 mg 12 hourly (specialist).' }, child: { weight: { unit: 'mg', perKg: 5, maxPerDose: 200, round: 25 }, frequency: 'Once daily', duration: '7 days', minAgeMonths: 12, avoidReason: 'Not under 1 year.' } }],
  },
  {
    name: 'Ketoconazole', genericName: 'Ketoconazole', categories: ['antifungals', 'topicalAgents'], aliases: ['Nizoral'],
    instructions: 'Tablets: take with food; no alcohol; liver tests before and during — stop and report yellow eyes, dark urine or tiredness. Many interactions. Cream or shampoo: see the route instructions.',
    hepatic: 'Tablets contraindicated in liver disease.',
    routes: [
      // Owner confirmed 21 Dec 2026: oral ketoconazole is withdrawn for fungal infection in the UK/EU (liver toxicity); still sold in Nigeria. Prefer itraconazole or terbinafine.
      { route: 'oral', adult: { dose: '200 mg', frequency: 'Once daily', duration: '14 days', maxDaily: '400 mg', note: 'Second-line only: serious liver toxicity.' }, child: { avoid: true, avoidReason: 'Not for children (liver toxicity).' } },
      { route: 'topical', adult: { dose: 'Apply thinly', frequency: '12 hourly', duration: '2 weeks', note: '2% cream; shampoo for seborrhoeic dermatitis / pityriasis versicolor.' }, child: { bands: [{ minMonths: 1, maxMonths: 192, dose: 'Apply thinly' }], frequency: '12 hourly', duration: '2 weeks' }, instructions: 'Apply thinly to the rash and 2 cm around it; continue 1–2 weeks after it clears. Shampoo: leave on 3–5 minutes, then rinse.' },
    ],
  },
  {
    name: 'Voriconazole', genericName: 'Voriconazole', categories: ['antifungals'], aliases: ['Vfend'],
    instructions: 'Tablets 1 hour before or after food. Avoid strong sunlight (skin reactions); may blur vision — do not drive at night. Many interactions.', renal: 'IV: avoid if eGFR is under 50 (the vehicle accumulates); use oral.', hepatic: 'Halve the maintenance dose in liver disease.',
    routes: [
      { route: 'oral', adult: { dose: '200 mg', frequency: '12 hourly', duration: '14 days', maxDaily: '800 mg', note: 'Day 1: 400 mg 12 hourly. Under 40 kg: 100 mg 12 hourly (200 mg on day 1). Specialist.' }, child: { weight: { unit: 'mg', perKg: 9, maxPerDose: 350, round: 25 }, frequency: '12 hourly', duration: '14 days', minAgeMonths: 24, avoidReason: 'Not under 2 years.' } },
      { route: 'intravenous', adult: { dose: '4 mg/kg', frequency: '12 hourly', duration: '7 days', weight: { unit: 'mg', perKg: 4, maxPerDose: 400, round: 10 }, note: 'Load 6 mg/kg 12 hourly for 2 doses.' }, child: { weight: { unit: 'mg', perKg: 8, maxPerDose: 400, round: 10 }, frequency: '12 hourly', duration: '7 days', minAgeMonths: 24, avoidReason: 'Not under 2 years.' } },
    ],
  },
  {
    name: 'Amphotericin B', genericName: 'Amphotericin B (conventional)', categories: ['antifungals'], aliases: ['Fungizone', 'Amphotericin'],
    instructions: 'Hospital use. Infuse over 4–6 hours in 5% glucose only (never saline); protect from light. Give 500 mL–1 L of saline before each dose. Check potassium, magnesium and creatinine daily. Fever and rigors during the infusion are common.',
    renal: 'Nephrotoxic: hydrate; consider liposomal amphotericin if eGFR falls.',
    routes: [{
      // Owner confirmed 21 Dec 2026: conventional amphotericin 0.7–1 mg/kg a day (cryptococcal induction 1 mg/kg); test dose 1 mg first. Liposomal is 3–4 mg/kg.
      route: 'intravenous', adult: { dose: '1 mg/kg', frequency: 'Once daily', duration: '14 days', weight: { unit: 'mg', perKg: 1, maxPerDose: 100, maxPerKgPerDay: 1.5, round: 5 } },
      child: { weight: { unit: 'mg', perKg: 1, maxPerDose: 100, maxPerKgPerDay: 1.5, round: 1 }, frequency: 'Once daily', duration: '14 days' },
    }],
  },
  {
    name: 'Griseofulvin', genericName: 'Griseofulvin', categories: ['antifungals'], aliases: ['Fulcin', 'Grisovin'],
    instructions: 'Take with or after a fatty meal (helps absorption). Avoid alcohol. Women: avoid pregnancy during and for 1 month after; men: do not father a child during and for 6 months after. Reduces hormonal contraceptives.',
    routes: [{ route: 'oral', options: ['125 mg', '250 mg', '500 mg'], adult: { dose: '500 mg', frequency: 'Once daily', duration: '6 weeks', maxDaily: '1 g', note: 'Scalp ringworm: at least 6–8 weeks; nails months.' }, child: { weight: { unit: 'mg', perKg: 10, maxPerDose: 500, round: 25 }, frequency: 'Once daily', duration: '6 weeks', minAgeMonths: 1, avoidReason: 'Newborns: not used.', note: 'Tinea capitis: up to 20 mg/kg (max 1 g).' } }],
  },
  {
    name: 'Terbinafine', genericName: 'Terbinafine', categories: ['antifungals', 'topicalAgents'], aliases: ['Lamisil'],
    instructions: 'Tablets: with or without food, once a day. Report loss of taste, yellow eyes, dark urine or a rash. Cream: apply thinly to the rash and 2 cm around it.',
    renal: 'eGFR under 50: halve the oral dose.', hepatic: 'Avoid oral terbinafine in liver disease.',
    routes: [
      {
        route: 'oral', adult: { dose: '250 mg', frequency: 'Once daily', duration: '2 weeks', maxDaily: '250 mg', note: 'Tinea pedis 2–6 weeks; fingernails 6 weeks; toenails 12 weeks.' },
        child: { weightBands: [{ minKg: 10, maxKg: 20, dose: '62.5 mg' }, { minKg: 20, maxKg: 40, dose: '125 mg' }, { minKg: 40, maxKg: 300, dose: '250 mg' }], frequency: 'Once daily', duration: '4 weeks', minAgeMonths: 12, avoidReason: 'Not under 1 year.' },
      },
      { route: 'topical', adult: { dose: 'Apply thinly', frequency: 'Once daily', duration: '1 week', note: '1% cream once or twice daily for 1–2 weeks.' }, child: { bands: [{ minMonths: 12, maxMonths: 192, dose: 'Apply thinly' }], frequency: 'Once daily', duration: '1 week', minAgeMonths: 12, avoidReason: 'Cream not under 1 year.' }, instructions: 'Clean and dry the skin; apply thinly to the rash and 2 cm around it. Wash hands after.' },
    ],
  },
  {
    name: 'Clotrimazole', genericName: 'Clotrimazole', categories: ['antifungals', 'topicalAgents'], aliases: ['Canesten', 'Clotrimazole Cream', 'Clotrimazole 1% cream'],
    instructions: 'Cream: clean and dry the skin, apply thinly to the rash and around it; continue for 2 weeks after it clears. Pessary: insert high into the vagina at bedtime.',
    routes: [
      { route: 'topical', options: ['1% cream'], adult: { dose: 'Apply thinly', frequency: '12 hourly', duration: '2 weeks', note: '1% cream 2–3 times a day.' }, child: { bands: [{ minMonths: 1, maxMonths: 192, dose: 'Apply thinly' }], frequency: '12 hourly', duration: '2 weeks' } },
      { route: 'vaginal', options: ['100 mg pessary', '200 mg pessary', '500 mg pessary'], adult: { dose: '500 mg pessary', frequency: 'Once only', note: 'At night. Or 200 mg nightly for 3 nights.' }, child: { avoid: true, avoidReason: 'Pessaries are not for children.' }, instructions: 'Insert one pessary high into the vagina at bedtime with the applicator. Can weaken latex condoms.' },
      // Owner confirmed 21 Dec 2026: clotrimazole troches (10 mg) for oral thrush are hard to find in Nigeria; kept from the old catalogue.
      { route: 'oral', adult: { dose: '10 mg lozenge', frequency: '4 hourly', duration: '7 days', note: '5 times a day, dissolved slowly in the mouth.' }, instructions: 'Let the lozenge dissolve slowly in the mouth; do not chew or swallow it whole.' },
    ],
  },
  {
    name: 'Miconazole', genericName: 'Miconazole', categories: ['antifungals', 'topicalAgents'], aliases: ['Daktarin', 'Miconazole Oral Gel', 'Miconazole Cream'],
    instructions: 'Oral gel: hold in the mouth as long as possible after food, then swallow; continue 7 days after symptoms clear. Raises warfarin levels a lot (even the gel): tell us if you take it. Cream: apply to the rash and around it.',
    routes: [
      { route: 'topical', options: ['2% cream'], adult: { dose: 'Apply thinly', frequency: '12 hourly', duration: '2 weeks' }, child: { bands: [{ minMonths: 1, maxMonths: 192, dose: 'Apply thinly' }], frequency: '12 hourly', duration: '2 weeks' } },
      {
        route: 'oral', options: ['2.5 mL oral gel (24 mg/mL)'], adult: { dose: '2.5 mL oral gel', frequency: '6 hourly', duration: '7 days', note: 'Oral thrush.' },
        child: { bands: [{ minMonths: 4, maxMonths: 24, dose: '1.25 mL oral gel' }, { minMonths: 24, maxMonths: 192, dose: '2.5 mL oral gel' }], frequency: '6 hourly', duration: '7 days', minAgeMonths: 4, avoidReason: 'Not under 4 months (choking risk): use nystatin.' },
        instructions: 'After food, smear on the sore areas or hold in the mouth, then swallow. In babies, put small amounts on the inside of the cheek. Interacts strongly with warfarin.',
      },
      { route: 'vaginal', options: ['100 mg pessary', '200 mg pessary', '2% vaginal cream'], adult: { dose: '200 mg pessary', frequency: 'At night', duration: '3 days' }, child: { avoid: true, avoidReason: 'Pessaries are not for children.' }, instructions: 'Insert one pessary high into the vagina at bedtime.' },
    ],
  },
  {
    name: 'Nystatin', genericName: 'Nystatin', categories: ['antifungals', 'topicalAgents'], aliases: ['Mycostatin', 'Nystatin Oral Suspension'],
    instructions: 'Oral suspension: after food, swish round the mouth and hold as long as possible before swallowing; continue for 48 hours after the thrush clears. Remove dentures and treat them too.',
    routes: [
      { route: 'oral', options: ['1 mL (100,000 units)', '5 mL (500,000 units)', '500,000 units tablet'], adult: { dose: '1 mL (100,000 units)', frequency: '6 hourly', duration: '7 days', note: 'Oral thrush. Intestinal candidiasis: 500,000 units 6 hourly.' }, child: { bands: [{ minMonths: 1, maxMonths: 192, dose: '1 mL (100,000 units)' }], frequency: '6 hourly', duration: '7 days' } },
      { route: 'topical', adult: { dose: 'Apply thinly', frequency: '8 hourly', duration: '2 weeks', note: 'Skin candidiasis (e.g. nappy area).' }, child: { bands: [{ minMonths: 1, maxMonths: 192, dose: 'Apply thinly' }], frequency: '8 hourly', duration: '2 weeks' }, instructions: 'Apply thinly to the clean, dry area; continue a week after it clears.' },
    ],
  },

  {
    name: 'Econazole', genericName: 'Econazole Nitrate', categories: ['antifungals', 'topicalAgents'], aliases: ['Pevaryl', 'Ecostatin'],
    instructions: 'Cream: apply to the rash and around it; continue 2 weeks after it clears. Pessary: insert high into the vagina at bedtime.',
    routes: [
      { route: 'topical', adult: { dose: 'Apply thinly', frequency: '12 hourly', duration: '2 weeks' }, child: { bands: [{ minMonths: 1, maxMonths: 192, dose: 'Apply thinly' }], frequency: '12 hourly', duration: '2 weeks' } },
      { route: 'vaginal', options: ['150 mg pessary'], adult: { dose: '150 mg pessary', frequency: 'At night', duration: '3 days' }, child: { avoid: true, avoidReason: 'Pessaries are not for children.' }, instructions: 'Insert one pessary high into the vagina at bedtime for 3 nights.' },
    ],
  },
  {
    name: 'Selenium Sulfide Shampoo', genericName: 'Selenium Sulfide 2.5%', categories: ['antifungals', 'topicalAgents'], aliases: ['Selsun'],
    instructions: 'Pityriasis versicolor: apply to the affected skin, leave for 10 minutes, then rinse off; repeat as directed. Keep out of the eyes; do not use on broken skin.',
    routes: [{ route: 'topical', adult: { dose: '1 application', frequency: 'Once daily', duration: '1 week' }, child: { bands: [{ minMonths: 60, maxMonths: 192, dose: '1 application' }], frequency: 'Once daily', duration: '1 week', minAgeMonths: 60, avoidReason: 'Not under 5 years.' } }],
  },
  {
    name: 'Flucytosine', genericName: 'Flucytosine', categories: ['antifungals'], aliases: ['Ancotil', '5-FC'],
    instructions: 'Hospital use, with amphotericin or fluconazole for cryptococcal meningitis. Blood counts and kidney function twice a week.',
    renal: 'eGFR 20–40: 50 mg/kg 12 hourly; 10–20: once daily; check levels.',
    // Owner confirmed 21 Dec 2026: WHO 2022 cryptococcal regimen (100 mg/kg/day in 4 doses for 1–2 weeks); oral tablets may be hard to source in Nigeria.
    routes: [{ route: 'oral', adult: { dose: '25 mg/kg', frequency: '6 hourly', duration: '14 days', weight: { unit: 'mg', perKg: 25, maxPerDose: 2500, round: 250 } }, child: { weight: { unit: 'mg', perKg: 25, maxPerDose: 2500, round: 50 }, frequency: '6 hourly', duration: '14 days' } }],
  },

  // ── Antivirals ───────────────────────────────────────────────────────
  {
    name: 'Aciclovir', genericName: 'Aciclovir', categories: ['others', 'topicalAgents'], aliases: ['Acyclovir', 'Zovirax', 'Aciclovir Cream'],
    instructions: 'Start as soon as symptoms begin. Tablets with or without food; drink plenty of water. Cream: apply to the sores 5 times a day for 5 days.',
    renal: 'Reduce if eGFR is under 25 (oral: 200 mg 12 hourly for herpes simplex, 800 mg 8–12 hourly for zoster; IV: 12–24 hourly).', elderly: 'Keep well hydrated (kidney crystals, confusion).',
    routes: [
      {
        route: 'oral', options: ['200 mg', '400 mg', '800 mg'], frequencies: ['8 hourly', '4 hourly'],
        adult: { dose: '400 mg', frequency: '8 hourly', duration: '5 days', maxDaily: '4 g', note: 'Shingles: 800 mg five times a day for 7 days. Genital herpes: 400 mg 8 hourly for 5 days.' },
        // Owner confirmed 21 Dec 2026: BNFc gives herpes simplex as 5 doses a day (1 month–1 year 100 mg; 2–17 years 200 mg); the chart cannot schedule 5 a day, so 6 hourly is suggested.
        child: { bands: [{ minMonths: 1, maxMonths: 24, dose: '100 mg' }, { minMonths: 24, maxMonths: 192, dose: '200 mg' }], frequency: '6 hourly', duration: '5 days' },
      },
      {
        route: 'intravenous', adult: { dose: '5 mg/kg', frequency: '8 hourly', duration: '5 days', weight: { unit: 'mg', perKg: 5, maxPerDose: 1000, round: 25 }, note: 'Encephalitis or immunocompromised zoster: 10 mg/kg 8 hourly (ideal body weight).' },
        // Owner confirmed 21 Dec 2026: BNFc 3 months–11 years 250 mg/m² 8 hourly (about 10 mg/kg); expressed per kg here.
        child: { weight: { unit: 'mg', perKg: 10, maxPerDose: 800, round: 25 }, frequency: '8 hourly', duration: '5 days', minAgeMonths: 3, avoidReason: 'Under 3 months: neonatal formulary.' },
        instructions: 'Infuse over 60 minutes; keep the patient well hydrated.',
      },
      // Owner confirmed 21 Dec 2026: cream is "five times a day"; 4 hourly (while awake) is the nearest chart frequency.
      { route: 'topical', options: ['5% cream'], adult: { dose: 'Apply thinly', frequency: '4 hourly', duration: '5 days', note: 'Five times a day while awake.' }, child: { bands: [{ minMonths: 1, maxMonths: 192, dose: 'Apply thinly' }], frequency: '4 hourly', duration: '5 days' }, instructions: 'Apply to the cold sore 5 times a day for 5 days, starting at the first tingle. Wash hands after.' },
    ],
  },
  {
    name: 'Valaciclovir', genericName: 'Valaciclovir', categories: ['others'], aliases: ['Valtrex'],
    instructions: 'Start as soon as symptoms begin. With or without food; drink plenty of water.', renal: 'Reduce if eGFR is under 50.',
    routes: [{ route: 'oral', options: ['500 mg', '1 g'], adult: { dose: '1 g', frequency: '8 hourly', duration: '7 days', maxDaily: '3 g', note: 'Shingles: 1 g 8 hourly for 7 days. Herpes simplex: 500 mg 12 hourly for 5 days.' }, child: { bands: [{ minMonths: 144, maxMonths: 192, dose: '500 mg' }], frequency: '12 hourly', duration: '5 days', minAgeMonths: 144, avoidReason: 'Not under 12 years in this list.' } }],
  },
  {
    name: 'Oseltamivir', genericName: 'Oseltamivir', categories: ['others'], aliases: ['Tamiflu'],
    instructions: 'Start within 48 hours of flu symptoms. Take with food to reduce sickness.', renal: 'eGFR 10–30: 30 mg 12 hourly.',
    routes: [{ route: 'oral', adult: { dose: '75 mg', frequency: '12 hourly', duration: '5 days', maxDaily: '150 mg' }, child: { weightBands: [{ minKg: 3, maxKg: 15.1, dose: '30 mg' }, { minKg: 15.1, maxKg: 23.1, dose: '45 mg' }, { minKg: 23.1, maxKg: 40.1, dose: '60 mg' }, { minKg: 40.1, maxKg: 300, dose: '75 mg' }], frequency: '12 hourly', duration: '5 days', minAgeMonths: 12, avoidReason: 'Under 1 year: 3 mg/kg 12 hourly (specialist).' } }],
  },
  // ── Batch 1 (Dec 2026): from the formulary's medicines with no dosing. Owner review: docs/dosing-review/batch-1.md
  {
    name: 'Cefazolin', genericName: 'Cefazolin', categories: ['antibiotics'], aliases: ['Cephazolin', 'Cefazolin Sodium', 'Kefzol', 'Ancef'],
    instructions: 'Tell the team about any penicillin or cephalosporin allergy before it is given.',
    // Owner confirmed 21 Dec 2026: renal threshold for repeated doses (SmPC); a single prophylactic dose needs no change.
    renal: 'A single prophylactic dose needs no change. Repeated (treatment) doses: lengthen the interval if eGFR is under 55.',
    routes: [{
      // Surgical prophylaxis (this practice's usual use) is the default; treatment (1–2 g 8 hourly) is chosen from the doses.
      route: 'intravenous', options: ['1 g', '2 g', '3 g'], frequencies: ['Once only', '8 hourly'],
      adult: { dose: '2 g', frequency: 'Once only', duration: '1 day', weightBands: [{ minKg: 120, maxKg: 500, dose: '3 g' }], note: 'Surgical prophylaxis: within 60 minutes before the incision; repeat after 4 hours if still operating, or after heavy blood loss. 3 g if 120 kg or more. Treatment: 1–2 g every 8 hours.' },
      child: { weight: { unit: 'mg', perKg: 30, maxPerDose: 2000, round: 25 }, frequency: 'Once only', note: 'Surgical prophylaxis: 30 mg/kg (max 2 g) before the incision.' },
    }],
  },
  {
    name: 'Cefoxitin', genericName: 'Cefoxitin', categories: ['antibiotics'], aliases: ['Mefoxin'],
    instructions: 'Tell the team about any penicillin or cephalosporin allergy before it is given.',
    // Owner confirmed 21 Dec 2026: renal threshold for repeated doses (SmPC).
    renal: 'A single prophylactic dose needs no change. Repeated (treatment) doses: lengthen the interval if eGFR is under 50.',
    routes: [{
      route: 'intravenous', options: ['1 g', '2 g'], frequencies: ['Once only', '8 hourly', '6 hourly'],
      adult: { dose: '2 g', frequency: 'Once only', duration: '1 day', note: 'Surgical prophylaxis (bowel and abdominal surgery): before the incision; repeat after 2 hours if still operating. Treatment: 1–2 g every 6–8 hours.' },
      child: { weight: { unit: 'mg', perKg: 40, maxPerDose: 2000, round: 25 }, frequency: 'Once only', note: 'Surgical prophylaxis: 40 mg/kg (max 2 g) before the incision.' },
    }],
  },
  {
    name: 'Cefaclor', genericName: 'Cefaclor', categories: ['antibiotics'], aliases: ['Distaclor', 'Ceclor'],
    instructions: `Can be taken with or without food. ${FINISH} Do not take if you have had a serious reaction to a penicillin or cephalosporin.`,
    routes: [{
      route: 'oral', options: ['250 mg', '500 mg', '125 mg/5 mL', '250 mg/5 mL'], frequencies: ['8 hourly'],
      adult: { dose: '250 mg', frequency: '8 hourly', duration: '7 days', maxDaily: '4 g', note: 'Severe infection: 500 mg 8 hourly (max 4 g a day).' },
      // Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation): BNFc age bands accepted.
      child: {
        bands: [
          { minMonths: 1, maxMonths: 12, dose: '62.5 mg' },
          { minMonths: 12, maxMonths: 60, dose: '125 mg' },
          { minMonths: 60, maxMonths: 144, dose: '250 mg' },
          { minMonths: 144, maxMonths: 192, dose: '250 mg' },
        ],
        frequency: '8 hourly', duration: '7 days', note: 'Severe infection: the dose may be doubled (max 1 g a day under 12 years).',
      },
    }],
  },
  {
    name: 'Procaine Benzylpenicillin', genericName: 'Procaine Benzylpenicillin', categories: ['antibiotics'],
    aliases: ['Procaine Penicillin', 'Procaine Penicillin G'],
    instructions: `${PENICILLIN} Deep injection into a muscle only: never into a vein.`,
    renal: BETALACTAM_RENAL,
    routes: [{
      route: 'intramuscular', options: ['600 mg', '1.2 g'], frequencies: ['Once daily'],
      // Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation): adult 1.2 g (1.2 million units) once daily and child 50 mg/kg (50,000 units/kg) once daily, after the WHO Model Formulary and Pocket Book (not a BNF drug), accepted.
      adult: { dose: '1.2 g (1.2 million units)', frequency: 'Once daily', duration: '10 days', note: '1 mg ≈ 1000 units. Course length depends on the infection (syphilis regimens differ).' },
      child: { weight: { unit: 'mg', perKg: 50, maxPerDose: 1200, round: 25 }, frequency: 'Once daily', duration: '7 days', note: '50 mg/kg (50,000 units/kg) once daily, deep IM.' },
      instructions: 'Deep injection into the upper outer buttock (thigh in small children). Never into a vein.',
    }],
  },
  {
    name: 'Minocycline', genericName: 'Minocycline', categories: ['antibiotics'], aliases: ['Minocin'],
    instructions: 'Swallow whole with a full glass of water, sitting or standing (it can burn the gullet). Do not take antacids, iron, zinc or calcium within 2–3 hours. Can cause dizziness; stop and get advice for a rash, joint pain, skin darkening or yellow eyes.',
    // Owner confirmed 21 Dec 2026: renal and hepatic wording (conservative, 7 Dec).
    renal: 'Use with caution; avoid in severe kidney impairment.',
    hepatic: 'Use with caution; avoid in severe liver disease.',
    routes: [{
      route: 'oral', options: ['50 mg', '100 mg'], frequencies: ['12 hourly', 'Once daily'],
      adult: { dose: '100 mg', frequency: '12 hourly', duration: '7 days', maxDaily: '200 mg', note: 'Acne (the skin list): 100 mg once daily for at least 3 months; no longer a first choice for acne (lupus-like and liver reactions).' },
      child: { bands: [{ minMonths: 144, maxMonths: 192, dose: '100 mg' }], frequency: '12 hourly', duration: '7 days', minAgeMonths: 144, avoidReason: 'Not under 12 years (stains growing teeth).' },
    }],
  },
  {
    name: 'Teicoplanin', genericName: 'Teicoplanin', categories: ['antibiotics'], aliases: ['Targocid'],
    instructions: 'Given in hospital. Report a rash, ringing in the ears or reduced hearing.',
    renal: 'Loading doses unchanged. From day 4: eGFR 30–80, halve the dose; under 30, a third of the dose (or the full dose every 2 or 3 days).',
    routes: [{
      route: 'intravenous', options: ['400 mg', '600 mg', '800 mg'], frequencies: ['Once daily', '12 hourly'],
      // Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation): 6 mg/kg by weight, capped at 800 mg a dose (the cap is a practice cap, not a BNF figure).
      adult: { dose: '6 mg/kg', frequency: 'Once daily', duration: '7 days', weight: { unit: 'mg', perKg: 6, maxPerDose: 800, round: 50 }, note: 'Skin, soft-tissue and other complicated infections: loading 6 mg/kg every 12 hours for 3 doses, then 6 mg/kg once daily (max 800 mg a dose: practice cap). Bone and joint infection: 12 mg/kg, with trough levels.' },
    }],
  },
  // ── Batch 2 (Dec 2026): docs/dosing-review/batch-2.md ───────────────────
  {
    name: 'Tedizolid', genericName: 'Tedizolid Phosphate', categories: ['antibiotics'],
    aliases: ['Sivextro'],
    instructions: 'Take once a day at the same time, with or without food. Finish the 6-day course.',
    routes: [
      { route: 'oral', adult: { dose: '200 mg', frequency: 'Once daily', duration: '6 days', note: 'Acute bacterial skin and skin-structure infection (the licensed use), on microbiology advice.' } },
      { route: 'intravenous', adult: { dose: '200 mg', frequency: 'Once daily', duration: '6 days', note: 'Infuse over 1 hour. Switch to tablets when possible (same dose).' } },
    ],
  },
  {
    name: 'Tigecycline', genericName: 'Tigecycline', categories: ['antibiotics'],
    aliases: ['Tygacil'],
    instructions: 'Given in hospital as an infusion over 30–60 minutes. Nausea and vomiting are common.',
    hepatic: 'Severe liver impairment (Child-Pugh C): 100 mg first, then 25 mg every 12 hours.',
    routes: [{
      route: 'intravenous', options: ['50 mg', '100 mg'], frequencies: ['12 hourly'],
      adult: { dose: '50 mg', frequency: '12 hourly', duration: '5 days', note: 'Loading: 100 mg for the first dose, then 50 mg every 12 hours for 5–14 days (complicated skin and soft-tissue or intra-abdominal infection). Reserve for resistant organisms (higher mortality than comparators in trials).' },
      child: { avoid: true, avoidReason: 'Children: specialist (microbiology) advice only — no dose entered.' },
    }],
  },
  {
    name: 'Fidaxomicin', genericName: 'Fidaxomicin', categories: ['antibiotics'],
    aliases: ['Dificlir'],
    instructions: 'Take 12 hours apart, with or without food; finish the 10-day course. Wash hands with soap and water (alcohol gel does not kill C. difficile spores).',
    routes: [{ route: 'oral', adult: { dose: '200 mg', frequency: '12 hourly', duration: '10 days', note: 'Clostridioides difficile infection (its only use).' } }],
  },
  {
    name: 'Oxytetracycline', genericName: 'Oxytetracycline', categories: ['antibiotics'],
    instructions: EMPTY_STOMACH + ' Swallow with a full glass of water, sitting up. No milk, antacids, iron or zinc within 2 hours. Avoid strong sunlight. ' + FINISH,
    renal: 'Avoid in kidney impairment (can make it worse): use doxycycline.',
    routes: [{
      route: 'oral', options: ['250 mg', '500 mg'], frequencies: ['6 hourly'],
      adult: { dose: '500 mg', frequency: '6 hourly', duration: '7 days', maxDaily: '2 g', note: '250–500 mg four times a day. Acne (500 mg twice daily) is a different dose: enter it yourself.' },
      child: { bands: [{ minMonths: 144, maxMonths: 192, dose: '250 mg' }], frequency: '6 hourly', duration: '7 days', minAgeMonths: 144, avoidReason: 'Under 12 years: avoid (stains growing teeth).', note: '12–17 years: 250–500 mg four times a day.' },
    }],
  },
  {
    name: 'Cefoperazone-Sulbactam', genericName: 'Cefoperazone with Sulbactam', categories: ['antibiotics'],
    aliases: ['Cefoperazone/Sulbactam', 'Sulperazone', 'Sulperazon'],
    instructions: 'Injection in hospital. No alcohol during and for 3 days after (flushing, vomiting). Can lower vitamin K: watch for bleeding (check the INR if on warfarin or poorly nourished). Not if allergic to cephalosporins or after a severe penicillin allergy.',
    // Decided 7 Dec 2026 (owner accepted Claude's recommendation): the pharmacy stocks the 1:1 product; 2 g (combined) every 12 hours. Not a BNF drug — doses from the manufacturer's SPC (Sulperazon).
    renal: 'Sulbactam builds up: CrCl 15–30 mL/min, max 1 g sulbactam every 12 hours; under 15, max 500 mg sulbactam every 12 hours.',
    hepatic: 'Cefoperazone is cleared in bile: with liver disease or biliary obstruction, max 2 g cefoperazone a day unless levels are monitored.',
    routes: (['intravenous', 'intramuscular'] as const).map(route => ({
      route, options: ['1 g', '2 g'], frequencies: ['12 hourly'],
      adult: { dose: '2 g', frequency: '12 hourly', duration: '7 days', maxDaily: '8 g', note: '1:1 product (2 g = cefoperazone 1 g + sulbactam 1 g): 2–4 g a day in 2 divided doses; severe infection up to 8 g a day (sulbactam max 4 g a day).' },
    })),
  },
  {
    name: 'Caspofungin', genericName: 'Caspofungin', categories: ['antifungals'],
    aliases: ['Cancidas'],
    instructions: 'Given in hospital as a 1-hour infusion once a day.',
    hepatic: 'Moderate liver impairment: 35 mg once daily after the 70 mg first dose.',
    routes: [{
      route: 'intravenous', options: ['50 mg', '70 mg'], frequencies: ['Once daily'],
      adult: { dose: '50 mg', frequency: 'Once daily', duration: '14 days', note: '70 mg on day 1, then 50 mg once daily (70 mg once daily if over 80 kg). Candidaemia: continue for at least 14 days after the last positive blood culture.' },
    }],
  },
];
