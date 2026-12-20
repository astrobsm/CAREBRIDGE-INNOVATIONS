/**
 * Gastro-intestinal medicines (categories: antacids, antiemetics, laxatives,
 * antidiarrheals; misoprostol also others, hyoscine butylbromide also analgesics).
 *
 * Sources: BNF 89–90 (chapter 1 Gastro-intestinal system; nausea and vomiting),
 * BNFc 2025–26, WHO Model List 2023 (sections 17.1–17.5), Nigeria Standard
 * Treatment Guidelines (diarrhoea, peptic ulcer, obstetric haemorrhage),
 * Nigeria Essential Medicines List 2020, WHO recommendations on misoprostol
 * (PPH prevention/treatment, induction of labour), MHRA / EMA advice on
 * metoclopramide and domperidone.
 */
import type { DrugRecord } from './types';

const PPI_INSTRUCTIONS = 'Take 30–60 minutes before breakfast (before the evening meal for a second dose). Swallow whole: do not crush or chew. Long-term use can lower magnesium and B12 and raise fracture risk: review the need regularly.';
const ANTACID_INSTRUCTIONS = 'Take between meals and at bedtime, or when symptoms come. Do not take within 2 hours of other medicines (it stops them being absorbed). Shake liquids well.';
const H2_INSTRUCTIONS = 'Can be taken with or without food; a single daily dose is best at bedtime.';

export const GI_DRUGS: DrugRecord[] = [
  // ── Proton pump inhibitors ───────────────────────────────────────────────
  {
    name: 'Omeprazole', genericName: 'Omeprazole', categories: ['antacids'],
    aliases: ['Losec', 'Omez'],
    instructions: PPI_INSTRUCTIONS + ' Capsules can be opened and the granules mixed with a little yoghurt or fruit juice.',
    hepatic: 'Severe liver disease: max 20 mg a day.',
    routes: [
      {
        route: 'oral', options: ['10 mg', '20 mg', '40 mg'], frequencies: ['Once daily', '12 hourly'],
        adult: { dose: '20 mg', frequency: 'Once daily', duration: '4 weeks', maxDaily: '80 mg', note: 'Ulcer healing 20–40 mg for 4–8 weeks; H. pylori eradication 20 mg 12 hourly for 14 days with two antibiotics.' },
        child: {
          weightBands: [
            { minKg: 5, maxKg: 10, dose: '5 mg' },
            { minKg: 10, maxKg: 20, dose: '10 mg' },
            { minKg: 20, maxKg: 300, dose: '20 mg' },
          ],
          frequency: 'Once daily', duration: '4 weeks', note: 'Dose may be doubled if needed (BNFc).',
        },
      },
      {
        route: 'intravenous', frequencies: ['Once daily', '12 hourly'],
        adult: { dose: '40 mg', frequency: 'Once daily', duration: '3 days', maxDaily: '80 mg', note: 'Upper GI bleed after endoscopy: 80 mg, then 8 mg an hour for 72 hours (specialist).' },
        child: { weight: { unit: 'mg', perKg: 0.5, maxPerDose: 20, round: 1 }, frequency: 'Once daily', note: 'May be increased to 2 mg/kg (max 40 mg) once daily.' },
        instructions: 'Slow IV injection over 5 minutes, or infusion over 20–30 minutes. Switch to tablets when eating.',
      },
    ],
  },
  {
    name: 'Pantoprazole', genericName: 'Pantoprazole', categories: ['antacids'],
    aliases: ['Protonix', 'Pantoloc'],
    instructions: PPI_INSTRUCTIONS,
    hepatic: 'Severe liver disease: max 20 mg a day.',
    routes: [
      {
        route: 'oral', options: ['20 mg', '40 mg'], frequencies: ['Once daily', '12 hourly'],
        adult: { dose: '40 mg', frequency: 'Once daily', duration: '4 weeks', maxDaily: '80 mg' },
        // Owner confirmed 21 Dec 2026: BNFc lists pantoprazole for 12–17 years only; omeprazole is the usual choice for younger children.
        child: { bands: [{ minMonths: 144, maxMonths: 192, dose: '40 mg' }], frequency: 'Once daily', minAgeMonths: 144, avoidReason: 'Under 12 years: use omeprazole.' },
      },
      {
        route: 'intravenous', frequencies: ['Once daily', '12 hourly'],
        adult: { dose: '40 mg', frequency: 'Once daily', duration: '3 days', maxDaily: '80 mg', note: 'Upper GI bleed after endoscopy: 80 mg, then 8 mg an hour for 72 hours (specialist).' },
        child: { avoid: true, avoidReason: 'IV pantoprazole is not licensed for children: use IV omeprazole.' },
        instructions: 'Slow IV injection over at least 2 minutes, or infusion over 15 minutes. Switch to tablets when eating.',
      },
    ],
  },
  {
    name: 'Esomeprazole', genericName: 'Esomeprazole', categories: ['antacids'],
    aliases: ['Nexium'],
    instructions: PPI_INSTRUCTIONS,
    hepatic: 'Severe liver disease: max 20 mg a day.',
    routes: [
      {
        route: 'oral', options: ['20 mg', '40 mg'], frequencies: ['Once daily', '12 hourly'],
        adult: { dose: '20 mg', frequency: 'Once daily', duration: '4 weeks', maxDaily: '80 mg', note: 'Erosive oesophagitis: 40 mg once daily for 4 weeks.' },
        child: {
          weightBands: [
            { minKg: 10, maxKg: 20, dose: '10 mg' },
            { minKg: 20, maxKg: 300, dose: '20 mg' },
          ],
          frequency: 'Once daily', duration: '4 weeks', minAgeMonths: 12, avoidReason: 'Under 1 year: use omeprazole.',
        },
      },
      {
        route: 'intravenous',
        adult: { dose: '40 mg', frequency: 'Once daily', duration: '3 days', maxDaily: '80 mg' },
        instructions: 'Slow IV injection over at least 3 minutes, or infusion over 10–30 minutes.',
      },
    ],
  },
  {
    name: 'Lansoprazole', genericName: 'Lansoprazole', categories: ['antacids'],
    aliases: ['Prevacid', 'Zoton'],
    instructions: PPI_INSTRUCTIONS + ' Orodispersible tablets can be left to melt on the tongue.',
    hepatic: 'Moderate to severe liver disease: halve the dose.',
    routes: [{
      route: 'oral', options: ['15 mg', '30 mg'], frequencies: ['Once daily', '12 hourly'],
      adult: { dose: '30 mg', frequency: 'Once daily', duration: '4 weeks', maxDaily: '60 mg' },
      child: {
        weightBands: [{ minKg: 30, maxKg: 300, dose: '30 mg' }],
        weight: { unit: 'mg', perKg: 1, maxPerDose: 15, round: 1, maxKg: 30 },
        frequency: 'Once daily', duration: '4 weeks',
      },
    }],
  },
  {
    name: 'Rabeprazole', genericName: 'Rabeprazole Sodium', categories: ['antacids'],
    aliases: ['Pariet'],
    instructions: PPI_INSTRUCTIONS,
    routes: [{
      route: 'oral', options: ['10 mg', '20 mg'], frequencies: ['Once daily', '12 hourly'],
      adult: { dose: '20 mg', frequency: 'Once daily', duration: '4 weeks', maxDaily: '40 mg' },
      child: { avoid: true, avoidReason: 'Not licensed for children: use omeprazole.' },
    }],
  },
  // ── H2-receptor antagonists ──────────────────────────────────────────────
  {
    name: 'Ranitidine', genericName: 'Ranitidine', categories: ['antacids'],
    aliases: ['Zantac'],
    // Owner confirmed 21 Dec 2026: ranitidine was withdrawn worldwide in 2020 (NDMA contamination); confirm whether NAFDAC-registered stock is still supplied, else remove.
    instructions: H2_INSTRUCTIONS + ' Ranitidine has been withdrawn in many countries: famotidine or a PPI is preferred.',
    renal: 'eGFR under 50: halve the dose (150 mg once daily).',
    routes: [
      { route: 'oral', options: ['150 mg', '300 mg'], frequencies: ['12 hourly', 'At night'], adult: { dose: '150 mg', frequency: '12 hourly', duration: '4 weeks', maxDaily: '300 mg' } },
      { route: 'intravenous', adult: { dose: '50 mg', frequency: '8 hourly', duration: '3 days', maxDaily: '200 mg' }, instructions: 'Slow IV injection over at least 2 minutes (diluted to 20 mL).' },
    ],
  },
  {
    name: 'Famotidine', genericName: 'Famotidine', categories: ['antacids'],
    aliases: ['Pepcid'],
    instructions: H2_INSTRUCTIONS,
    renal: 'eGFR under 50: halve the dose or give every 48 hours.',
    routes: [
      { route: 'oral', options: ['20 mg', '40 mg'], frequencies: ['12 hourly', 'At night'], adult: { dose: '20 mg', frequency: '12 hourly', duration: '4 weeks', maxDaily: '80 mg', note: 'Or 40 mg at night.' } },
      // Owner confirmed 21 Dec 2026: IV famotidine availability in Nigeria.
      { route: 'intravenous', adult: { dose: '20 mg', frequency: '12 hourly', duration: '3 days', maxDaily: '40 mg' }, instructions: 'Slow IV injection over at least 2 minutes.' },
    ],
  },
  {
    name: 'Cimetidine', genericName: 'Cimetidine', categories: ['antacids'],
    aliases: ['Tagamet'],
    instructions: H2_INSTRUCTIONS + ' Interacts with warfarin, phenytoin, theophylline and others: tell your doctor about all your medicines.',
    renal: 'eGFR under 30: 200 mg 8–12 hourly.',
    routes: [
      {
        route: 'oral', options: ['200 mg', '400 mg', '800 mg'], frequencies: ['12 hourly', 'At night', '6 hourly'],
        adult: { dose: '400 mg', frequency: '12 hourly', duration: '4 weeks', maxDaily: '2.4 g', note: 'Or 800 mg at night.' },
        child: { weight: { unit: 'mg', perKg: 5, maxPerDose: 400, maxPerDay: 1600, round: 10 }, frequency: '6 hourly', minAgeMonths: 1, avoidReason: 'Not for newborns in this list.' },
      },
      // Owner confirmed 21 Dec 2026: IV cimetidine availability in Nigeria.
      { route: 'intravenous', adult: { dose: '200 mg', frequency: '6 hourly', duration: '3 days', maxDaily: '2.4 g' }, instructions: 'Slow IV injection over at least 5 minutes (infusion preferred in heart disease).' },
    ],
  },
  // ── Other ulcer-healing and antacids ─────────────────────────────────────
  {
    name: 'Sucralfate', genericName: 'Sucralfate', categories: ['antacids'],
    aliases: ['Antepsin', 'Carafate'],
    instructions: 'Take 1 hour before meals and at bedtime, on an empty stomach. Leave 2 hours between sucralfate and other medicines (it binds them), and 30 minutes from antacids.',
    renal: 'Avoid in severe kidney disease (aluminium accumulates).',
    routes: [{
      route: 'oral', options: ['1 g', '1 g/5 mL'], frequencies: ['6 hourly', '12 hourly'],
      adult: { dose: '1 g', frequency: '6 hourly', duration: '6 weeks', maxDaily: '8 g', note: 'Ulcer prevention: 1 g 12 hourly.' },
    }],
  },
  {
    name: 'Misoprostol', genericName: 'Misoprostol', categories: ['antacids', 'others'],
    aliases: ['Misoprostol (Obstetric)', 'Cytotec'],
    instructions: 'Take with food. It causes miscarriage: women who could become pregnant must use reliable contraception. May cause diarrhoea and cramps.',
    routes: [
      {
        route: 'oral', options: ['200 micrograms'], frequencies: ['6 hourly', '12 hourly'],
        adult: { dose: '200 micrograms', frequency: '6 hourly', duration: '4 weeks', maxDaily: '800 micrograms', note: 'NSAID ulcer healing or prevention: 200 micrograms 2–4 times a day.' },
        child: { avoid: true, avoidReason: 'Not for children.' },
        byCategory: {
          others: {
            adult: { dose: '600 micrograms', frequency: 'Once only', duration: '1 day', note: 'Prevention of postpartum haemorrhage when oxytocin is not available (WHO).' },
            instructions: 'Obstetric use: given by the midwife or doctor immediately after delivery of the baby. Shivering and fever are common and pass.',
          },
        },
      },
      {
        route: 'sublingual', options: ['400 micrograms', '600 micrograms', '800 micrograms'],
        adult: { dose: '800 micrograms', frequency: 'Once only', duration: '1 day', maxDaily: '800 micrograms', note: 'Treatment of postpartum haemorrhage (WHO), with oxytocin and uterine massage.' },
        instructions: 'Place the tablets under the tongue and let them dissolve for 20 minutes; swallow what remains. Shivering and fever are common and pass.',
      },
      {
        // Owner confirmed 21 Dec 2026: confirm the practice's induction / uterine-evacuation protocol (WHO 2023 doses by gestation).
        route: 'vaginal', options: ['25 micrograms', '400 micrograms', '800 micrograms'], frequencies: ['6 hourly', 'Once only'],
        adult: { dose: '25 micrograms', frequency: '6 hourly', duration: '1 day', note: 'Induction of labour at term (WHO): 25 micrograms every 6 hours; never in a scarred uterus at term. Miscarriage management: 800 micrograms once (first trimester).' },
        instructions: 'Inserted high in the vagina by the midwife or doctor. Contractions and the baby\'s heart rate are monitored.',
      },
      {
        route: 'rectal', options: ['800 micrograms', '1000 micrograms'],
        adult: { dose: '800 micrograms', frequency: 'Once only', duration: '1 day', maxDaily: '1000 micrograms', note: 'Postpartum haemorrhage when the oral or sublingual route cannot be used.' },
        instructions: 'Inserted into the back passage by the midwife or doctor.',
      },
    ],
  },
  {
    name: 'Magnesium Trisilicate', genericName: 'Magnesium Trisilicate with Magnesium Carbonate', categories: ['antacids'],
    aliases: ['Magnesium Trisilicate Mixture', 'MMT'],
    instructions: ANTACID_INSTRUCTIONS + ' May loosen the stools.',
    renal: 'Avoid in severe kidney disease (magnesium accumulates).',
    maxDaily: 'Up to 4 doses a day',
    routes: [{
      route: 'oral', options: ['10 mL', '20 mL', '500 mg tablet'], frequencies: ['8 hourly', 'PRN', '6 hourly'],
      adult: { dose: '10 mL', frequency: '8 hourly', duration: '1 week' },
      child: { bands: [{ minMonths: 60, maxMonths: 144, dose: '5 mL' }, { minMonths: 144, maxMonths: 192, dose: '10 mL' }], frequency: '8 hourly', minAgeMonths: 60, avoidReason: 'Not for children under 5 years.' },
    }],
  },
  {
    name: 'Aluminium Hydroxide', genericName: 'Aluminium Hydroxide', categories: ['antacids'],
    aliases: ['Alu-Cap'],
    instructions: ANTACID_INSTRUCTIONS + ' Can cause constipation. As a phosphate binder, take with meals.',
    renal: 'Avoid long-term use in kidney failure (aluminium accumulates) except as a short-term phosphate binder on specialist advice.',
    maxDaily: 'Up to 4 doses a day',
    routes: [{
      route: 'oral', options: ['10 mL', '500 mg tablet'], frequencies: ['8 hourly', 'PRN', '6 hourly'],
      adult: { dose: '10 mL', frequency: '8 hourly', duration: '1 week' },
      child: { bands: [{ minMonths: 72, maxMonths: 144, dose: '5 mL' }, { minMonths: 144, maxMonths: 192, dose: '10 mL' }], frequency: '8 hourly', minAgeMonths: 72, avoidReason: 'Not for children under 6 years.' },
    }],
  },
  {
    name: 'Sodium Alginate (Gaviscon)', genericName: 'Sodium Alginate with Sodium Bicarbonate and Calcium Carbonate', categories: ['antacids'],
    aliases: ['Gaviscon', 'Gaviscon Advance', 'Sodium Alginate'],
    instructions: 'Take after meals and at bedtime. Leave 2 hours between it and other medicines. Contains sodium: caution in heart failure or a salt-restricted diet.',
    maxDaily: 'Up to 4 doses a day',
    routes: [{
      route: 'oral', options: ['10 mL', '20 mL', '2 tablets'], frequencies: ['8 hourly', '6 hourly', 'PRN'],
      adult: { dose: '10 mL', frequency: '8 hourly', duration: '2 weeks' },
      child: { bands: [{ minMonths: 72, maxMonths: 144, dose: '5 mL' }, { minMonths: 144, maxMonths: 192, dose: '10 mL' }], frequency: '8 hourly', note: 'Infants: Infant Gaviscon sachets with feeds (specialist).' },
    }],
  },
  {
    name: 'Simeticone', genericName: 'Simeticone (Activated Dimeticone)', categories: ['antacids'],
    aliases: ['Simethicone', 'Infacol', 'Activated Dimeticone'],
    instructions: 'Take after meals and at bedtime (babies: before each feed). Shake the bottle well.',
    routes: [{
      route: 'oral', options: ['40 mg', '80 mg', '125 mg'], frequencies: ['6 hourly', '8 hourly', 'PRN'],
      adult: { dose: '80 mg', frequency: '6 hourly', duration: '1 week', maxDaily: '500 mg' },
      child: { bands: [{ minMonths: 1, maxMonths: 24, dose: '20 mg' }, { minMonths: 24, maxMonths: 144, dose: '40 mg' }, { minMonths: 144, maxMonths: 192, dose: '80 mg' }], frequency: '6 hourly', note: 'Infant colic: 20 mg (0.5 mL) before each feed, up to 6 times a day.' },
    }],
  },
  // ── Antiemetics ──────────────────────────────────────────────────────────
  {
    name: 'Metoclopramide', genericName: 'Metoclopramide Hydrochloride', categories: ['antiemetics'],
    aliases: ['Maxolon', 'Plasil', 'Reglan'],
    instructions: 'Take 30 minutes before meals. No more than 5 days. Stop and get help at once for stiff muscles, a twisted neck or abnormal eye movements. Can cause drowsiness.',
    // Owner confirmed 21 Dec 2026: renal reduction wording (BNF: reduce dose in moderate-severe impairment; EMA: 50% if eGFR 15–60, 75% reduction under 15).
    renal: 'eGFR 15–60: halve the dose; under 15: a quarter of the dose (max 10 mg a day).',
    elderly: 'Use the lowest dose; higher risk of movement side effects.',
    hepatic: 'Severe liver disease: halve the dose.',
    routes: [
      {
        route: 'oral', options: ['10 mg', '5 mg/5 mL'],
        adult: { dose: '10 mg', frequency: '8 hourly', duration: '5 days', maxDaily: '30 mg', note: 'Under 60 kg: 0.5 mg/kg a day in 3 doses (max 30 mg).' },
        child: { weight: { unit: 'mg', perKg: 0.1, maxPerDose: 10, maxPerKgPerDay: 0.5, maxPerDay: 30, round: 0.5 }, frequency: '8 hourly', duration: '5 days', minAgeMonths: 12, avoidReason: 'Contraindicated under 1 year; second-line in children (dystonia), max 5 days.' },
      },
      {
        route: 'intravenous', frequencies: ['8 hourly'],
        adult: { dose: '10 mg', frequency: '8 hourly', duration: '5 days', maxDaily: '30 mg' },
        child: { weight: { unit: 'mg', perKg: 0.1, maxPerDose: 10, maxPerKgPerDay: 0.5, maxPerDay: 30, round: 0.5 }, frequency: '8 hourly', duration: '5 days', minAgeMonths: 12, avoidReason: 'Contraindicated under 1 year; second-line in children (dystonia), max 5 days.' },
        instructions: 'Slow IV injection over at least 3 minutes.',
      },
      {
        route: 'intramuscular',
        adult: { dose: '10 mg', frequency: '8 hourly', duration: '5 days', maxDaily: '30 mg' },
        child: { weight: { unit: 'mg', perKg: 0.1, maxPerDose: 10, maxPerKgPerDay: 0.5, maxPerDay: 30, round: 0.5 }, frequency: '8 hourly', duration: '5 days', minAgeMonths: 12, avoidReason: 'Contraindicated under 1 year; second-line in children (dystonia), max 5 days.' },
      },
    ],
  },
  {
    name: 'Ondansetron', genericName: 'Ondansetron', categories: ['antiemetics'],
    aliases: ['Zofran'],
    instructions: 'Can be taken with or without food; let orodispersible tablets melt on the tongue. Can cause constipation and headache. Tell your doctor if you have heart rhythm problems.',
    hepatic: 'Moderate to severe liver disease: max 8 mg a day.',
    routes: [
      {
        route: 'oral', options: ['4 mg', '8 mg'], frequencies: ['12 hourly', '8 hourly'],
        adult: { dose: '8 mg', frequency: '12 hourly', duration: '3 days', maxDaily: '24 mg' },
        // Owner confirmed 21 Dec 2026: oral ondansetron by weight band for vomiting in gastroenteritis is off-label in the BNFc; confirm local practice.
        child: { weightBands: [{ minKg: 8, maxKg: 15, dose: '2 mg' }, { minKg: 15, maxKg: 30, dose: '4 mg' }, { minKg: 30, maxKg: 300, dose: '8 mg' }], frequency: '12 hourly', duration: '3 days', minAgeMonths: 6, avoidReason: 'Not under 6 months by mouth.' },
      },
      {
        route: 'intravenous', options: ['4 mg', '8 mg'], frequencies: ['8 hourly', 'Once only'],
        adult: { dose: '4 mg', frequency: '8 hourly', duration: '2 days', maxDaily: '24 mg', note: 'Post-operative nausea: 4 mg at induction. A single IV dose is max 16 mg (QT).' },
        child: { weight: { unit: 'mg', perKg: 0.1, maxPerDose: 4, round: 0.5 }, frequency: '8 hourly', minAgeMonths: 1, avoidReason: 'Not for newborns in this list.' },
        instructions: 'Slow IV injection over at least 30 seconds (over 15 minutes for 8 mg or more).',
      },
      { route: 'intramuscular', adult: { dose: '4 mg', frequency: '8 hourly', duration: '2 days', maxDaily: '24 mg' } },
    ],
  },
  {
    name: 'Granisetron', genericName: 'Granisetron', categories: ['antiemetics'],
    aliases: ['Kytril'],
    instructions: 'Can cause constipation and headache. Take the first dose about 1 hour before chemotherapy.',
    routes: [
      { route: 'oral', options: ['1 mg', '2 mg'], frequencies: ['12 hourly', 'Once daily'], adult: { dose: '1 mg', frequency: '12 hourly', duration: '3 days', maxDaily: '9 mg', note: 'Or 2 mg once daily.' } },
      { route: 'intravenous', adult: { dose: '1 mg', frequency: 'Once daily', duration: '1 day', maxDaily: '9 mg' }, instructions: 'Slow IV injection over 30 seconds or infusion over 5 minutes.' },
    ],
  },
  {
    name: 'Domperidone', genericName: 'Domperidone', categories: ['antiemetics'],
    aliases: ['Motilium'],
    instructions: 'Take 15–30 minutes before meals. No more than 7 days. Get help for a fast or irregular heartbeat or fainting. Do not take with erythromycin, clarithromycin or ketoconazole.',
    hepatic: 'Avoid in moderate or severe liver disease.',
    elderly: 'Higher risk of heart rhythm problems: lowest dose.',
    routes: [{
      route: 'oral', options: ['10 mg', '5 mg/5 mL'],
      adult: { dose: '10 mg', frequency: '8 hourly', duration: '7 days', maxDaily: '30 mg' },
      child: { weight: { unit: 'mg', perKg: 0.25, maxPerDose: 10, maxPerKgPerDay: 0.75, maxPerDay: 30, round: 0.5 }, frequency: '8 hourly', duration: '7 days', note: '12 years and over and 35 kg or more: adult dose.' },
    }],
  },
  {
    name: 'Prochlorperazine', genericName: 'Prochlorperazine', categories: ['antiemetics'],
    aliases: ['Stemetil', 'Buccastem'],
    instructions: 'Can cause drowsiness: do not drive or drink alcohol. Get help for stiff muscles or abnormal movements.',
    elderly: 'Use lower doses (falls, low blood pressure).',
    routes: [
      {
        route: 'oral', options: ['5 mg', '10 mg'], frequencies: ['8 hourly', '12 hourly'],
        adult: { dose: '10 mg', frequency: '8 hourly', duration: '5 days', maxDaily: '30 mg', note: 'Vertigo: 5 mg 8 hourly.' },
        // Owner confirmed 21 Dec 2026: BNFc gives 250 micrograms/kg for 1–11 years (over 10 kg); restricted here to 12 years and over.
        child: { bands: [{ minMonths: 144, maxMonths: 192, dose: '5 mg' }], frequency: '8 hourly', minAgeMonths: 144, avoidReason: 'Not under 12 years in this list (dystonia risk).' },
      },
      { route: 'buccal', options: ['3 mg', '6 mg'], adult: { dose: '3 mg', frequency: '12 hourly', duration: '5 days', maxDaily: '12 mg' }, instructions: 'Place the tablet high between the upper lip and gum and let it dissolve; do not chew or swallow it.' },
      { route: 'intramuscular', adult: { dose: '12.5 mg', frequency: '8 hourly', duration: '2 days', maxDaily: '37.5 mg' }, child: { avoid: true, avoidReason: 'Injection not for children.' }, instructions: 'Deep IM injection.' },
    ],
  },
  {
    name: 'Cyclizine', genericName: 'Cyclizine', categories: ['antiemetics'],
    aliases: ['Valoid'],
    instructions: 'Can cause drowsiness, dry mouth and blurred vision: do not drive or drink alcohol.',
    elderly: 'More sensitive to confusion and urinary retention.',
    routes: [
      {
        route: 'oral', options: ['50 mg'],
        adult: { dose: '50 mg', frequency: '8 hourly', duration: '5 days', maxDaily: '150 mg' },
        child: { weight: { unit: 'mg', perKg: 1, maxPerDose: 50, round: 5 }, bands: [{ minMonths: 72, maxMonths: 144, dose: '25 mg' }, { minMonths: 144, maxMonths: 192, dose: '50 mg' }], frequency: '8 hourly', minAgeMonths: 1, avoidReason: 'Not for newborns.' },
      },
      {
        route: 'intravenous', adult: { dose: '50 mg', frequency: '8 hourly', duration: '2 days', maxDaily: '150 mg', note: 'Avoid in severe heart failure.' },
        child: { weight: { unit: 'mg', perKg: 1, maxPerDose: 25, round: 5 }, frequency: '8 hourly', minAgeMonths: 1, avoidReason: 'Not for newborns.' },
        instructions: 'Slow IV injection over 3–5 minutes.',
      },
      { route: 'intramuscular', adult: { dose: '50 mg', frequency: '8 hourly', duration: '2 days', maxDaily: '150 mg' } },
    ],
  },
  {
    name: 'Dimenhydrinate', genericName: 'Dimenhydrinate', categories: ['antiemetics'],
    aliases: ['Dramamine', 'Gravol'],
    // Owner confirmed 21 Dec 2026: not in the BNF; doses from the manufacturer's information.
    instructions: 'Causes drowsiness: do not drive or drink alcohol. For travel sickness, take 30 minutes before the journey.',
    routes: [
      {
        route: 'oral', options: ['50 mg'], frequencies: ['6 hourly', '8 hourly'],
        adult: { dose: '50 mg', frequency: '6 hourly', duration: '3 days', maxDaily: '400 mg' },
        child: { bands: [{ minMonths: 24, maxMonths: 72, dose: '12.5 mg' }, { minMonths: 72, maxMonths: 144, dose: '25 mg' }, { minMonths: 144, maxMonths: 192, dose: '50 mg' }], frequency: '8 hourly', minAgeMonths: 24, avoidReason: 'Not under 2 years.' },
      },
      { route: 'intramuscular', adult: { dose: '50 mg', frequency: '6 hourly', duration: '2 days', maxDaily: '400 mg' } },
      { route: 'intravenous', adult: { dose: '50 mg', frequency: '6 hourly', duration: '2 days', maxDaily: '400 mg' }, instructions: 'Dilute and give slowly over at least 2 minutes.' },
    ],
  },
  {
    name: 'Betahistine', genericName: 'Betahistine Dihydrochloride', categories: ['antiemetics'],
    aliases: ['Serc'],
    instructions: 'Take with food. Avoid in phaeochromocytoma; caution in asthma and peptic ulcer.',
    routes: [{ route: 'oral', options: ['8 mg', '16 mg'], adult: { dose: '16 mg', frequency: '8 hourly', duration: '1 month', maxDaily: '48 mg', note: "Ménière's disease and vertigo." }, child: { avoid: true, avoidReason: 'Not for children.' } }],
  },
  {
    name: 'Hyoscine Butylbromide', genericName: 'Hyoscine Butylbromide', categories: ['analgesics', 'antidiarrheals'],
    aliases: ['Buscopan', 'Scopolamine Butylbromide'],
    instructions: 'For stomach or bowel cramps. Swallow tablets whole. Can cause dry mouth and blurred vision; get help at once for a painful red eye. Avoid in glaucoma or an enlarged prostate.',
    routes: [
      {
        route: 'oral', options: ['10 mg', '20 mg'], frequencies: ['6 hourly', '8 hourly', 'PRN'],
        adult: { dose: '20 mg', frequency: '6 hourly', duration: '3 days', maxDaily: '80 mg' },
        child: { bands: [{ minMonths: 72, maxMonths: 144, dose: '10 mg', frequency: '8 hourly' }, { minMonths: 144, maxMonths: 192, dose: '20 mg' }], frequency: '6 hourly', minAgeMonths: 72, avoidReason: 'Tablets not under 6 years.' },
      },
      {
        route: 'intravenous', frequencies: ['8 hourly', 'Once only'],
        adult: { dose: '20 mg', frequency: '8 hourly', duration: '2 days', maxDaily: '100 mg', note: 'Can cause a fast heart rate: caution in heart disease (MHRA).' },
        instructions: 'Slow IV injection over at least 1 minute. Monitor the pulse in heart disease.',
      },
      { route: 'intramuscular', adult: { dose: '20 mg', frequency: '8 hourly', duration: '2 days', maxDaily: '100 mg' } },
    ],
  },
  // ── Laxatives ────────────────────────────────────────────────────────────
  {
    name: 'Lactulose', genericName: 'Lactulose', categories: ['laxatives'],
    aliases: ['Duphalac'],
    instructions: 'Takes 2–3 days to work. Drink plenty of fluids. Can be mixed with water or juice. Wind and bloating are common at first.',
    maxDaily: 'Up to 60 mL a day (more in liver encephalopathy)',
    routes: [{
      route: 'oral', options: ['10 mL', '15 mL', '20 mL', '30 mL'], frequencies: ['12 hourly', 'Once daily', '8 hourly'],
      adult: { dose: '15 mL', frequency: '12 hourly', duration: '1 week', note: 'Hepatic encephalopathy: 30–50 mL 8 hourly, adjusted to 2–3 soft stools a day.' },
      child: { bands: [{ minMonths: 1, maxMonths: 12, dose: '2.5 mL' }, { minMonths: 12, maxMonths: 60, dose: '5 mL' }, { minMonths: 60, maxMonths: 192, dose: '10 mL' }], frequency: '12 hourly', duration: '1 week' },
    }],
  },
  {
    name: 'Bisacodyl', genericName: 'Bisacodyl', categories: ['laxatives'],
    aliases: ['Dulcolax'],
    instructions: 'Tablets: take at night; they work in 6–12 hours. Swallow whole and do not take within 1 hour of milk or antacids. Not for long-term use without advice.',
    routes: [
      {
        route: 'oral', options: ['5 mg', '10 mg'], frequencies: ['At night'],
        adult: { dose: '10 mg', frequency: 'At night', duration: '3 days', maxDaily: '20 mg' },
        child: { bands: [{ minMonths: 48, maxMonths: 144, dose: '5 mg' }, { minMonths: 144, maxMonths: 192, dose: '10 mg' }], frequency: 'At night', minAgeMonths: 48, avoidReason: 'Tablets not under 4 years.' },
      },
      {
        route: 'rectal', options: ['5 mg', '10 mg'], frequencies: ['In the morning', 'Once only'],
        adult: { dose: '10 mg', frequency: 'In the morning', duration: '3 days', maxDaily: '10 mg' },
        child: { bands: [{ minMonths: 24, maxMonths: 120, dose: '5 mg' }, { minMonths: 120, maxMonths: 192, dose: '10 mg' }], frequency: 'In the morning', minAgeMonths: 24, avoidReason: 'Suppositories not under 2 years in this list.' },
        instructions: 'Push the suppository into the back passage against the bowel wall; it works in 20–60 minutes.',
      },
    ],
  },
  {
    name: 'Senna', genericName: 'Sennosides', categories: ['laxatives'],
    aliases: ['Senokot', 'Sennosides'],
    instructions: 'Take at night; works in 8–12 hours. May colour urine red-brown (harmless). Can cause cramps. Not for long-term use without advice.',
    routes: [{
      route: 'oral', options: ['7.5 mg', '15 mg', '7.5 mg/5 mL'], frequencies: ['At night'],
      adult: { dose: '15 mg', frequency: 'At night', duration: '1 week', maxDaily: '30 mg' },
      child: { bands: [{ minMonths: 24, maxMonths: 72, dose: '3.75 mg' }, { minMonths: 72, maxMonths: 144, dose: '7.5 mg' }, { minMonths: 144, maxMonths: 192, dose: '15 mg' }], frequency: 'At night', minAgeMonths: 24, avoidReason: 'Under 2 years: specialist advice.' },
    }],
  },
  {
    name: 'Glycerol Suppository', genericName: 'Glycerol', categories: ['laxatives'],
    aliases: ['Glycerin Suppository', 'Glycerine Suppository'],
    instructions: 'Moisten with water and push gently into the back passage; works in 15–30 minutes.',
    maxDaily: 'Up to 2 suppositories a day',
    routes: [{
      route: 'rectal', options: ['1 g', '2 g', '4 g'], frequencies: ['PRN', 'Once daily'],
      adult: { dose: '4 g suppository', frequency: 'PRN', duration: '3 days' },
      child: { bands: [{ minMonths: 1, maxMonths: 12, dose: '1 g suppository' }, { minMonths: 12, maxMonths: 144, dose: '2 g suppository' }, { minMonths: 144, maxMonths: 192, dose: '4 g suppository' }], frequency: 'PRN' },
    }],
  },
  {
    name: 'Liquid Paraffin', genericName: 'Liquid Paraffin (Mineral Oil)', categories: ['laxatives'],
    aliases: ['Mineral Oil'],
    instructions: 'Take during the day, not just before lying down (it can be breathed into the lungs). Not for long-term use (it lowers vitamin absorption); may leak from the back passage.',
    maxDaily: 'Up to 30 mL a day',
    routes: [{
      route: 'oral', options: ['10 mL', '15 mL', '30 mL'],
      adult: { dose: '10 mL', frequency: 'Once daily', duration: '1 week' },
      // Owner confirmed 21 Dec 2026: no longer in the BNFc; child doses from older editions.
      child: { bands: [{ minMonths: 36, maxMonths: 144, dose: '5 mL' }, { minMonths: 144, maxMonths: 192, dose: '10 mL' }], frequency: 'Once daily', minAgeMonths: 36, avoidReason: 'Not under 3 years (risk of breathing it into the lungs).' },
    }],
  },
  {
    name: 'Macrogol (Movicol)', genericName: 'Macrogol 3350 with Electrolytes', categories: ['laxatives'],
    aliases: ['Movicol', 'Polyethylene Glycol', 'Macrogol', 'Laxido'],
    instructions: 'Dissolve each sachet in 125 mL of water (paediatric sachet: 62.5 mL). Works in 1–3 days. Drink plenty of fluids.',
    maxDaily: 'Up to 3 sachets a day (8 a day for faecal impaction)',
    routes: [{
      route: 'oral', options: ['1 sachet', '2 sachets', '3 sachets'], frequencies: ['Once daily', '12 hourly', '8 hourly'],
      adult: { dose: '1 sachet', frequency: 'Once daily', duration: '2 weeks' },
      child: {
        bands: [
          { minMonths: 12, maxMonths: 72, dose: '1 paediatric sachet (6.9 g)' },
          { minMonths: 72, maxMonths: 144, dose: '2 paediatric sachets (6.9 g each)' },
          { minMonths: 144, maxMonths: 192, dose: '1 sachet' },
        ],
        frequency: 'Once daily', duration: '2 weeks', minAgeMonths: 12, avoidReason: 'Under 1 year: specialist advice.',
      },
    }],
  },
  {
    name: 'Docusate Sodium', genericName: 'Docusate Sodium', categories: ['laxatives'],
    aliases: ['Docusate', 'Dioctyl'],
    instructions: 'Softens the stools; works in 1–2 days. Drink plenty of fluids.',
    routes: [{
      route: 'oral', options: ['100 mg', '200 mg', '12.5 mg/5 mL'], frequencies: ['12 hourly', '8 hourly'],
      adult: { dose: '100 mg', frequency: '12 hourly', duration: '1 week', maxDaily: '500 mg' },
      child: { bands: [{ minMonths: 6, maxMonths: 24, dose: '12.5 mg' }, { minMonths: 24, maxMonths: 144, dose: '25 mg' }, { minMonths: 144, maxMonths: 192, dose: '100 mg', frequency: '12 hourly' }], frequency: '8 hourly', minAgeMonths: 6, avoidReason: 'Not under 6 months.' },
    }],
  },
  {
    name: 'Ispaghula Husk', genericName: 'Ispaghula Husk', categories: ['laxatives', 'antidiarrheals'],
    aliases: ['Fybogel', 'Psyllium', 'Metamucil'],
    instructions: 'Stir into a full glass (150 mL) of water and drink at once; drink plenty of fluid through the day. Not just before going to bed. Takes 2–3 days to work.',
    routes: [{
      route: 'oral', options: ['1 sachet (3.5 g)'], frequencies: ['12 hourly', 'Once daily'],
      adult: { dose: '1 sachet (3.5 g)', frequency: '12 hourly', duration: '2 weeks' },
      child: { bands: [{ minMonths: 72, maxMonths: 144, dose: 'Half a sachet' }, { minMonths: 144, maxMonths: 192, dose: '1 sachet (3.5 g)' }], frequency: '12 hourly', minAgeMonths: 72, avoidReason: 'Not under 6 years.' },
    }],
  },
  {
    name: 'Phosphate Enema', genericName: 'Sodium Phosphates Enema', categories: ['laxatives'],
    aliases: ['Fleet Enema', 'Fleet Phosphate Enema'],
    instructions: 'Lie on the left side with knees bent; insert the nozzle gently and squeeze in the contents. Hold for a few minutes if you can. Works in 2–5 minutes.',
    renal: 'Avoid if eGFR is under 30 (phosphate accumulates).',
    elderly: 'Caution: dehydration and electrolyte upset.',
    routes: [{
      route: 'rectal', options: ['1 enema (118 mL)'],
      adult: { dose: '1 enema (118 mL)', frequency: 'Once only', duration: '1 day' },
      child: { bands: [{ minMonths: 36, maxMonths: 84, dose: '45–65 mL' }, { minMonths: 84, maxMonths: 144, dose: '65–100 mL' }, { minMonths: 144, maxMonths: 192, dose: '100–118 mL' }], frequency: 'Once only', minAgeMonths: 36, avoidReason: 'Not under 3 years.' },
    }],
  },
  // ── Antidiarrhoeals ──────────────────────────────────────────────────────
  {
    name: 'ORS (Oral Rehydration Salts)', genericName: 'Oral Rehydration Salts (WHO low-osmolarity)', categories: ['antidiarrheals'],
    aliases: ['ORS', 'Oral Rehydration Salts', 'Oral Rehydration Solution'],
    instructions: 'Dissolve one sachet in exactly the volume of clean water on the pack (1 litre for WHO ORS). Give small, frequent sips after each loose stool; keep breastfeeding and eating. Make a fresh solution every 24 hours.',
    maxDaily: 'As needed',
    routes: [{
      route: 'oral', options: ['50–100 mL', '100–200 mL', '200–400 mL'], frequencies: ['PRN'],
      adult: { dose: '200–400 mL', frequency: 'PRN', duration: '3 days', note: 'After each loose stool. Some dehydration: 75 mL/kg over 4 hours (WHO plan B).' },
      child: {
        bands: [
          { minMonths: 1, maxMonths: 24, dose: '50–100 mL' },
          { minMonths: 24, maxMonths: 120, dose: '100–200 mL' },
          { minMonths: 120, maxMonths: 192, dose: '200–400 mL' },
        ],
        frequency: 'PRN', duration: '3 days', note: 'After each loose stool (WHO plan A). Give zinc as well.',
      },
    }],
  },
  {
    name: 'Loperamide', genericName: 'Loperamide Hydrochloride', categories: ['antidiarrheals'],
    aliases: ['Imodium'],
    instructions: 'Take 2 capsules first, then 1 after each loose stool; no more than 8 capsules in a day. Do not use for bloody diarrhoea or with fever. Stop and get help if your tummy swells.',
    routes: [{
      route: 'oral', options: ['2 mg', '4 mg'], frequencies: ['PRN', '8 hourly'],
      adult: { dose: '2 mg', frequency: 'PRN', duration: '2 days', maxDaily: '16 mg', note: 'Start with 4 mg, then 2 mg after each loose stool.' },
      child: { bands: [{ minMonths: 144, maxMonths: 192, dose: '2 mg' }], frequency: 'PRN', minAgeMonths: 144, avoidReason: 'Not under 12 years for acute diarrhoea (risk of ileus).' },
    }],
  },
  {
    name: 'Diphenoxylate-Atropine', genericName: 'Co-phenotrope (Diphenoxylate with Atropine)', categories: ['antidiarrheals'],
    aliases: ['Lomotil', 'Co-phenotrope'],
    instructions: 'Can cause drowsiness. Do not use for bloody diarrhoea or with fever. Keep away from children: overdose is dangerous.',
    routes: [{
      route: 'oral', options: ['1 tablet (2.5 mg)', '2 tablets (5 mg)'], frequencies: ['6 hourly', '8 hourly'],
      adult: { dose: '5 mg', frequency: '6 hourly', duration: '2 days', maxDaily: '20 mg', note: '5 mg = 2 tablets; reduce once controlled.' },
      child: {
        bands: [
          { minMonths: 48, maxMonths: 108, dose: '1 tablet (2.5 mg)', frequency: '8 hourly' },
          { minMonths: 108, maxMonths: 144, dose: '1 tablet (2.5 mg)' },
          { minMonths: 144, maxMonths: 192, dose: '2 tablets (5 mg)', frequency: '8 hourly' },
        ],
        frequency: '6 hourly', minAgeMonths: 48, avoidReason: 'Not under 4 years (opioid toxicity).',
      },
    }],
  },
  {
    name: 'Racecadotril', genericName: 'Racecadotril', categories: ['antidiarrheals'],
    aliases: ['Hidrasec', 'Tiorfan'],
    instructions: 'Take with oral rehydration solution. Sachets can be mixed with a little food, water or a feed. No more than 7 days.',
    routes: [{
      route: 'oral', options: ['100 mg', '10 mg sachet', '30 mg sachet'],
      adult: { dose: '100 mg', frequency: '8 hourly', duration: '5 days', maxDaily: '400 mg', note: 'First dose 100 mg at any time, then 100 mg 8 hourly before meals.' },
      child: { weight: { unit: 'mg', perKg: 1.5, maxPerDose: 100, maxPerKgPerDay: 6, round: 10 }, frequency: '8 hourly', duration: '5 days', minAgeMonths: 3, avoidReason: 'Not under 3 months.' },
    }],
  },
  // ── Batch 1 (Dec 2026): from the formulary's medicines with no dosing. Owner review: docs/dosing-review/batch-1.md
  {
    name: 'Droperidol', genericName: 'Droperidol', categories: ['antiemetics'],
    aliases: ['Xomolix', 'Droleptan'],
    instructions: 'Given in hospital, usually near the end of an operation. Not with other medicines that prolong the QT interval; check an ECG first if there is a heart-rhythm risk.',
    // Owner confirmed 21 Dec 2026: the 625 microgram limit in kidney or liver impairment and in older people.
    renal: 'Max 625 micrograms a dose.', hepatic: 'Max 625 micrograms a dose.', elderly: '625 micrograms a dose.',
    routes: [{
      route: 'intravenous', options: ['625 micrograms', '1.25 mg'], frequencies: ['Once only', '6 hourly'],
      adult: { dose: '625 micrograms', frequency: 'Once only', duration: '1 day', note: 'Post-operative nausea and vomiting: 625 micrograms, 30 minutes before the end of surgery; repeat every 6 hours if needed. 1.25 mg is the maximum single dose. QT prolongation: avoid with other QT-prolonging medicines.' },
      child: { weight: { unit: 'microgram', perKg: 20, maxPerDose: 1250, round: 10 }, frequency: 'Once only', minAgeMonths: 24, avoidReason: 'Not under 2 years.', note: '20–50 micrograms/kg (max 1.25 mg), 30 minutes before the end of surgery.' },
    }],
  },
  {
    name: 'Magnesium Hydroxide', genericName: 'Magnesium Hydroxide', categories: ['laxatives'],
    aliases: ['Milk of Magnesia', 'Cream of Magnesia'],
    instructions: 'Shake well. Take at bedtime with a glass of water; it works within a few hours. Do not take within 2 hours of other medicines.',
    renal: 'Avoid in severe kidney impairment (magnesium builds up).',
    routes: [{ route: 'oral', options: ['30 mL', '45 mL'], frequencies: ['At night', 'PRN'], adult: { dose: '30 mL', frequency: 'At night', duration: '3 days', note: 'Constipation: 30–45 mL (8% suspension) when needed.' } }],
  },
  {
    name: 'Sodium Picosulfate', genericName: 'Sodium Picosulfate', categories: ['laxatives'],
    aliases: ['Laxoberal', 'Dulcolax Pico'],
    instructions: 'Take at night; it works in 6–12 hours. Not for long-term use without advice. Bowel-cleansing sachets (Picolax) are a different product with their own instructions.',
    routes: [{ route: 'oral', options: ['5 mg', '10 mg', '5 mg/5 mL'], frequencies: ['At night'], adult: { dose: '5 mg', frequency: 'At night', duration: '3 days', note: '5–10 mg at night.' } }],
  },
  {
    name: 'Sodium Citrate Micro-enema', genericName: 'Sodium Citrate Micro-enema', categories: ['laxatives'],
    aliases: ['Microlax Enema', 'Microlax', 'Micralax', 'Micolette'],
    instructions: 'Lie on your left side; insert the nozzle fully, squeeze the tube and keep squeezing as you take it out. It works in 5–15 minutes.',
    routes: [{
      route: 'rectal', options: ['5 mL'], frequencies: ['Once only', 'PRN'],
      adult: { dose: '1 enema (5 mL)', frequency: 'Once only', duration: '1 day' },
      // Owner confirmed 21 Dec 2026: BNFc from 3 years.
      child: { bands: [{ minMonths: 36, maxMonths: 192, dose: '1 enema (5 mL)' }], frequency: 'Once only', minAgeMonths: 36, avoidReason: 'Under 3 years: check the BNFc.' },
    }],
  },
  // ── Batch 2 (Dec 2026): docs/dosing-review/batch-2.md ───────────────────
  {
    name: 'Mebeverine', genericName: 'Mebeverine Hydrochloride', categories: ['analgesics', 'antidiarrheals'],
    aliases: ['Colofac'],
    instructions: 'For bowel cramps (irritable bowel). Take 20 minutes before meals; swallow modified-release capsules whole.',
    routes: [{ route: 'oral', options: ['135 mg', '200 mg MR'], frequencies: ['8 hourly', '12 hourly'], adult: { dose: '135 mg', frequency: '8 hourly', note: '135 mg three times a day; or 200 mg modified-release twice daily.' } }],
  },
  {
    name: 'Dicycloverine', genericName: 'Dicycloverine Hydrochloride', categories: ['analgesics', 'antidiarrheals'],
    aliases: ['Dicyclomine', 'Merbentyl'],
    instructions: 'For bowel cramps. Can cause dry mouth, blurred vision and constipation. Avoid in glaucoma or an enlarged prostate.',
    routes: [{ route: 'oral', options: ['10 mg', '20 mg'], frequencies: ['8 hourly', '6 hourly'], adult: { dose: '10 mg', frequency: '8 hourly', maxDaily: '80 mg', note: '10–20 mg three times a day. The injection listed in the formulary is not a BNF preparation: not entered.' } }],
  },
];
