/**
 * Respiratory and allergy medicines (categories: bronchodilators,
 * inhaled_steroids, antihistamines; promethazine also antiemetics and
 * sedatives, hydroxyzine also sedatives, montelukast also antihistamines).
 *
 * Sources: BNF 89–90 (chapter 3 Respiratory system; antihistamines), BNFc
 * 2025–26, BTS/SIGN asthma guideline 2024 and GINA 2024 (inhaler doses), WHO
 * Model List 2023 (sections 3 and 25), Nigeria Standard Treatment Guidelines
 * (asthma, allergic rhinitis), Nigeria Essential Medicines List 2020, MHRA
 * advice on promethazine, cough and cold medicines in children, and
 * montelukast neuropsychiatric effects.
 */
import type { DrugRecord } from './types';

const INHALER_TECHNIQUE = 'Inhaler technique: shake the inhaler, breathe out fully, seal your lips round the mouthpiece (or spacer), press once as you start to breathe in slowly and deeply, then hold your breath for 10 seconds. Wait 30 seconds between puffs. Children should use a spacer.';
const ICS_INSTRUCTIONS = 'Use it every day, even when well: it prevents attacks and takes 1–2 weeks to work fully. Rinse your mouth with water and spit after each use (prevents thrush and a hoarse voice). ' + INHALER_TECHNIQUE;
const LABA_INSTRUCTIONS = 'In asthma, always use it with a steroid inhaler, never on its own. Not for relief of a sudden attack. ' + INHALER_TECHNIQUE;
const SEDATING_AH = 'Causes drowsiness (it may last into the next day): do not drive or drink alcohol.';
const NON_SEDATING_AH = 'Take once a day, with or without food. Usually does not cause drowsiness; if it does, do not drive.';
const COUGH_CHILD = { bands: [{ minMonths: 144, maxMonths: 192, dose: '5 mL' }], frequency: '8 hourly', minAgeMonths: 72, avoidReason: 'Cough and cold medicines are not for children under 6 (MHRA).' };

export const RESPIRATORY_DRUGS: DrugRecord[] = [
  // ── Bronchodilators ──────────────────────────────────────────────────────
  {
    name: 'Salbutamol', genericName: 'Salbutamol (Albuterol)', categories: ['bronchodilators'],
    aliases: ['Albuterol', 'Ventolin', 'Salbutamol/Albuterol'],
    instructions: 'Reliever: use when wheezy or breathless. If you need it more than 3 times a week, or it lasts less than 4 hours, see your doctor. Can cause a fast heartbeat and shaky hands.',
    maxDaily: 'Inhaled: up to 8 puffs a day when well; oral 32 mg',
    routes: [
      {
        route: 'inhalation', options: ['100 micrograms (1 puff)', '200 micrograms (2 puffs)', '2.5 mg nebulised', '5 mg nebulised'], frequencies: ['PRN', '4 hourly', '6 hourly'],
        adult: { dose: '200 micrograms (2 puffs)', frequency: 'PRN', note: 'Acute severe asthma: 5 mg nebulised (oxygen-driven), repeated every 15–30 minutes as needed.' },
        child: {
          bands: [
            { minMonths: 1, maxMonths: 24, dose: '2.5 mg nebulised' },
            { minMonths: 24, maxMonths: 192, dose: '200 micrograms (2 puffs) via spacer' },
          ],
          frequency: 'PRN', note: 'Acute attack: 2–10 puffs via spacer, or 2.5 mg nebulised (under 5 years) / 2.5–5 mg (5 years and over), repeated as needed.',
        },
        instructions: 'Reliever: use when wheezy or breathless. ' + INHALER_TECHNIQUE + ' If you need it more than 3 times a week, see your doctor.',
      },
      {
        route: 'oral', options: ['2 mg', '4 mg', '2 mg/5 mL'], frequencies: ['8 hourly', '6 hourly'],
        adult: { dose: '4 mg', frequency: '8 hourly', duration: '5 days', maxDaily: '32 mg', note: 'Inhaled salbutamol is preferred: tablets and syrup work less well and cause more side effects.' },
        child: { bands: [{ minMonths: 24, maxMonths: 72, dose: '1 mg' }, { minMonths: 72, maxMonths: 144, dose: '2 mg' }, { minMonths: 144, maxMonths: 192, dose: '4 mg' }], frequency: '8 hourly', minAgeMonths: 24, avoidReason: 'Not under 2 years by mouth: use the inhaler with a spacer.' },
        instructions: 'Take with or without food. Can cause shaky hands and a fast heartbeat. The inhaler is better than tablets or syrup.',
      },
    ],
  },
  {
    name: 'Ipratropium', genericName: 'Ipratropium Bromide', categories: ['bronchodilators'],
    aliases: ['Atrovent', 'Ipratropium Bromide'],
    instructions: 'Use the nebuliser with a mouthpiece if you have glaucoma; keep the mist and spray out of your eyes. Can cause a dry mouth.',
    routes: [{
      route: 'inhalation', options: ['20 micrograms (1 puff)', '40 micrograms (2 puffs)', '250 micrograms nebulised', '500 micrograms nebulised'], frequencies: ['6 hourly', '8 hourly', '4 hourly'],
      adult: { dose: '500 micrograms nebulised', frequency: '6 hourly', duration: '3 days', maxDaily: '2 mg', note: 'Inhaler: 20–40 micrograms 3–4 times a day.' },
      child: {
        bands: [
          { minMonths: 1, maxMonths: 60, dose: '125 micrograms nebulised' },
          { minMonths: 60, maxMonths: 144, dose: '250 micrograms nebulised' },
          { minMonths: 144, maxMonths: 192, dose: '500 micrograms nebulised' },
        ],
        frequency: '6 hourly', note: 'Acute asthma: may be given every 20–30 minutes for the first 2 hours.',
      },
    }],
  },
  {
    name: 'Aminophylline', genericName: 'Aminophylline', categories: ['bronchodilators'],
    aliases: ['Phyllocontin'],
    instructions: 'Narrow safety margin: blood levels may be checked. Many medicines (ciprofloxacin, erythromycin, cimetidine) raise its level; smoking lowers it. Get help for vomiting, palpitations or fits.',
    hepatic: 'Reduce the dose in liver disease and heart failure (slower clearance).',
    elderly: 'Lower doses; check levels.',
    routes: [
      {
        route: 'intravenous', frequencies: ['Once only'],
        adult: {
          dose: '5 mg/kg loading', frequency: 'Once only', duration: '1 day',
          weight: { unit: 'mg', perKg: 5, maxPerDose: 500, round: 25 },
          note: 'Loading over at least 20 minutes (omit if already on theophylline/aminophylline), then 0.5 mg/kg an hour by infusion, adjusted to levels.',
        },
        child: { weight: { unit: 'mg', perKg: 5, maxPerDose: 500, round: 5 }, frequency: 'Once only', minAgeMonths: 1, avoidReason: 'Newborns: neonatal formulary.', note: 'Then 1 mg/kg an hour (1–11 months: lower) by infusion; specialist.' },
        instructions: 'Loading dose by slow IV infusion over at least 20 minutes, with the heart rate monitored. Not if already taking theophylline.',
      },
      {
        route: 'oral', options: ['100 mg', '225 mg MR', '350 mg MR'], frequencies: ['12 hourly'],
        adult: { dose: '225 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '900 mg' },
        instructions: 'Swallow modified-release tablets whole; take at the same times each day; do not switch brands.',
      },
    ],
  },
  {
    name: 'Theophylline', genericName: 'Theophylline', categories: ['bronchodilators'],
    aliases: ['Uniphyllin', 'Nuelin'],
    instructions: 'Swallow modified-release tablets whole; take at the same times each day and do not switch brands. Many medicines (ciprofloxacin, erythromycin) raise its level; smoking lowers it. Get help for vomiting, palpitations or fits.',
    hepatic: 'Reduce the dose in liver disease and heart failure.',
    elderly: 'Lower doses; check levels.',
    routes: [{ route: 'oral', options: ['200 mg MR', '300 mg MR', '400 mg MR'], frequencies: ['12 hourly'], adult: { dose: '200 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '900 mg', note: 'Increase after 1 week to 300–400 mg 12 hourly by levels (10–20 mg/L).' } }],
  },
  {
    name: 'Formoterol', genericName: 'Formoterol Fumarate', categories: ['bronchodilators'],
    aliases: ['Eformoterol', 'Foradil', 'Oxis'],
    instructions: LABA_INSTRUCTIONS,
    routes: [{
      route: 'inhalation', options: ['12 micrograms', '24 micrograms'], frequencies: ['12 hourly'],
      adult: { dose: '12 micrograms', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '48 micrograms' },
      child: { bands: [{ minMonths: 72, maxMonths: 192, dose: '12 micrograms' }], frequency: '12 hourly', minAgeMonths: 72, avoidReason: 'Not under 6 years.' },
    }],
  },
  {
    name: 'Salmeterol', genericName: 'Salmeterol', categories: ['bronchodilators'],
    aliases: ['Serevent'],
    instructions: LABA_INSTRUCTIONS,
    routes: [{
      route: 'inhalation', options: ['25 micrograms (1 puff)', '50 micrograms'], frequencies: ['12 hourly'],
      adult: { dose: '50 micrograms', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '100 micrograms' },
      child: { bands: [{ minMonths: 48, maxMonths: 192, dose: '50 micrograms' }], frequency: '12 hourly', minAgeMonths: 48, avoidReason: 'Not under 4 years.' },
    }],
  },
  {
    name: 'Tiotropium', genericName: 'Tiotropium Bromide', categories: ['bronchodilators'],
    aliases: ['Spiriva'],
    instructions: 'Inhale once a day at the same time. HandiHaler: put the capsule in the device, do not swallow it. Keep the powder or spray out of your eyes (glaucoma). Can cause a dry mouth.',
    renal: 'eGFR under 50: monitor for antimuscarinic side effects (it accumulates).',
    routes: [{
      route: 'inhalation', options: ['18 micrograms (HandiHaler)', '5 micrograms (2 puffs Respimat)'],
      adult: { dose: '18 micrograms', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '18 micrograms', note: 'Respimat: 5 micrograms (2 puffs) once daily.' },
      child: { avoid: true, avoidReason: 'Specialist use only in children (asthma, 6 years and over, Respimat).' },
    }],
  },
  {
    name: 'Montelukast', genericName: 'Montelukast', categories: ['bronchodilators', 'antihistamines'],
    aliases: ['Singulair'],
    instructions: 'Take in the evening, with or without food; chew the chewable tablets. Tell your doctor about mood changes, nightmares, sleep problems or agitation (MHRA). Not for a sudden attack.',
    routes: [{
      route: 'oral', options: ['4 mg', '5 mg', '10 mg'], frequencies: ['At night'],
      adult: { dose: '10 mg', frequency: 'At night', duration: 'Ongoing', maxDaily: '10 mg' },
      child: { bands: [{ minMonths: 6, maxMonths: 72, dose: '4 mg' }, { minMonths: 72, maxMonths: 180, dose: '5 mg' }, { minMonths: 180, maxMonths: 192, dose: '10 mg' }], frequency: 'At night', minAgeMonths: 6, avoidReason: 'Not under 6 months.' },
    }],
  },
  // ── Nasal ───────────────────────────────────────────────────────────────
  {
    name: 'Xylometazoline Nasal Drops', genericName: 'Xylometazoline Hydrochloride', categories: ['bronchodilators'],
    aliases: ['Otrivin', 'Otrivine', 'Xylometazoline'],
    instructions: 'No more than 7 days: longer use causes rebound blockage. Blow your nose first; tilt the head back for drops.',
    routes: [{
      route: 'nasal', options: ['0.1% spray', '0.05% paediatric drops'], frequencies: ['8 hourly', '12 hourly'],
      adult: { dose: '0.1%: 1–2 sprays each nostril', frequency: '8 hourly', duration: '5 days' },
      child: {
        bands: [{ minMonths: 72, maxMonths: 144, dose: '0.05%: 1 spray each nostril' }, { minMonths: 144, maxMonths: 192, dose: '0.1%: 1–2 sprays each nostril' }],
        frequency: '12 hourly', duration: '5 days', minAgeMonths: 72, avoidReason: 'Not under 6 years (MHRA).',
      },
    }],
  },
  {
    name: 'Sodium Chloride 0.9% Nasal Drops', genericName: 'Sodium Chloride 0.9% (Nasal)', categories: ['bronchodilators'],
    aliases: ['Saline Nasal Drops', 'Normal Saline Nasal Drops'],
    instructions: 'Safe at any age. For babies: put 1–2 drops in each nostril a few minutes before feeds, then gently clear the nose.',
    routes: [{
      route: 'nasal', frequencies: ['PRN', '6 hourly'],
      adult: { dose: '2–3 drops each nostril', frequency: 'PRN', duration: '5 days' },
      child: { bands: [{ minMonths: 1, maxMonths: 192, dose: '1–2 drops each nostril' }], frequency: 'PRN', duration: '5 days' },
    }],
  },
  {
    name: 'Fluticasone Nasal Spray', genericName: 'Fluticasone Propionate (Nasal)', categories: ['antihistamines', 'inhaled_steroids'],
    aliases: ['Flixonase', 'Fluticasone Propionate Nasal Spray'],
    instructions: 'Use every day: takes a few days to work fully. Shake, blow your nose, then spray pointing slightly away from the middle of the nose; sniff gently.',
    routes: [{
      route: 'nasal', frequencies: ['Once daily', '12 hourly'],
      adult: { dose: '2 sprays (100 micrograms) each nostril', frequency: 'Once daily', duration: '1 month', maxDaily: '400 micrograms' },
      child: { bands: [{ minMonths: 48, maxMonths: 144, dose: '1 spray (50 micrograms) each nostril' }, { minMonths: 144, maxMonths: 192, dose: '2 sprays (100 micrograms) each nostril' }], frequency: 'Once daily', duration: '1 month', minAgeMonths: 48, avoidReason: 'Not under 4 years.' },
    }],
  },
  // ── Inhaled steroids and combinations ────────────────────────────────────
  {
    name: 'Beclometasone', genericName: 'Beclometasone Dipropionate', categories: ['inhaled_steroids'],
    aliases: ['Beclomethasone', 'Clenil', 'Qvar', 'Becotide'],
    instructions: ICS_INSTRUCTIONS,
    routes: [{
      route: 'inhalation', options: ['50 micrograms', '100 micrograms', '200 micrograms', '250 micrograms'], frequencies: ['12 hourly'],
      // Owner confirmed 21 Dec 2026: maximum is for Clenil (standard-particle); Qvar (extra-fine) is about twice as potent, max 800 micrograms a day.
      adult: { dose: '200 micrograms', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '2000 micrograms', note: 'Clenil doses; Qvar is twice as potent (halve the dose).' },
      child: { bands: [{ minMonths: 24, maxMonths: 144, dose: '100 micrograms' }, { minMonths: 144, maxMonths: 192, dose: '200 micrograms' }], frequency: '12 hourly', duration: 'Ongoing', minAgeMonths: 24, avoidReason: 'Under 2 years: specialist advice.', note: 'Max 400 micrograms a day under 12 (Clenil) without specialist advice.' },
    }],
  },
  {
    name: 'Budesonide', genericName: 'Budesonide', categories: ['inhaled_steroids'],
    aliases: ['Pulmicort'],
    instructions: ICS_INSTRUCTIONS,
    routes: [{
      route: 'inhalation', options: ['100 micrograms', '200 micrograms', '400 micrograms', '500 micrograms nebulised', '1 mg nebulised', '2 mg nebulised (croup)'], frequencies: ['12 hourly', 'Once daily', 'Once only'],
      adult: { dose: '200 micrograms', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '1600 micrograms', note: 'Nebulised: 1–2 mg 12 hourly.' },
      child: {
        bands: [
          { minMonths: 6, maxMonths: 60, dose: '500 micrograms nebulised' },
          { minMonths: 60, maxMonths: 144, dose: '100 micrograms' },
          { minMonths: 144, maxMonths: 192, dose: '200 micrograms' },
        ],
        frequency: '12 hourly', duration: 'Ongoing', note: 'Croup: 2 mg nebulised once (or dexamethasone by mouth).',
      },
    }],
  },
  {
    name: 'Fluticasone', genericName: 'Fluticasone Propionate (Inhaled)', categories: ['inhaled_steroids'],
    aliases: ['Flixotide'],
    instructions: ICS_INSTRUCTIONS,
    routes: [{
      route: 'inhalation', options: ['50 micrograms', '125 micrograms', '250 micrograms'], frequencies: ['12 hourly'],
      // Owner confirmed 21 Dec 2026: legacy catalogue max 2000 micrograms a day; BTS treats over 500 micrograms a day as high dose (specialist).
      adult: { dose: '100 micrograms', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '2000 micrograms', note: 'Fluticasone is twice as potent as beclometasone (Clenil).' },
      child: { bands: [{ minMonths: 48, maxMonths: 144, dose: '50 micrograms' }, { minMonths: 144, maxMonths: 192, dose: '100 micrograms' }], frequency: '12 hourly', duration: 'Ongoing', minAgeMonths: 48, avoidReason: 'Not under 4 years.' },
    }],
  },
  {
    name: 'Seretide (Fluticasone/Salmeterol)', genericName: 'Fluticasone Propionate with Salmeterol', categories: ['inhaled_steroids', 'bronchodilators'],
    aliases: ['Seretide', 'Fluticasone-Salmeterol', 'Fluticasone/Salmeterol'],
    instructions: ICS_INSTRUCTIONS + ' Not for a sudden attack: keep your reliever inhaler.',
    maxDaily: 'Max 500/50 micrograms twice a day',
    routes: [{
      route: 'inhalation', options: ['100/50 micrograms', '250/50 micrograms', '500/50 micrograms', '125/25 micrograms: 2 puffs'], frequencies: ['12 hourly'],
      adult: { dose: '250/50 micrograms (1 inhalation)', frequency: '12 hourly', duration: 'Ongoing' },
      child: { bands: [{ minMonths: 48, maxMonths: 192, dose: '100/50 micrograms (1 inhalation)' }], frequency: '12 hourly', duration: 'Ongoing', minAgeMonths: 48, avoidReason: 'Not under 4 years.' },
    }],
  },
  {
    name: 'Symbicort (Budesonide/Formoterol)', genericName: 'Budesonide with Formoterol', categories: ['inhaled_steroids', 'bronchodilators'],
    aliases: ['Symbicort', 'Budesonide-Formoterol', 'Budesonide/Formoterol'],
    instructions: ICS_INSTRUCTIONS + ' If prescribed as maintenance and reliever (MART), take 1 extra inhalation when needed; no more than 12 in a day.',
    maxDaily: 'Max 12 inhalations a day (MART)',
    routes: [{
      route: 'inhalation', options: ['80/4.5 micrograms', '160/4.5 micrograms', '320/9 micrograms'], frequencies: ['12 hourly', 'PRN'],
      adult: { dose: '160/4.5 micrograms: 2 inhalations', frequency: '12 hourly', duration: 'Ongoing' },
      child: { bands: [{ minMonths: 72, maxMonths: 144, dose: '80/4.5 micrograms: 2 inhalations' }, { minMonths: 144, maxMonths: 192, dose: '160/4.5 micrograms: 1–2 inhalations' }], frequency: '12 hourly', duration: 'Ongoing', minAgeMonths: 72, avoidReason: 'Not under 6 years.' },
    }],
  },
  // ── Cough preparations ───────────────────────────────────────────────────
  {
    name: 'Simple Linctus', genericName: 'Citric Acid Monohydrate Linctus', categories: ['bronchodilators'],
    aliases: ['Simple Linctus Paediatric'],
    instructions: 'Soothes a dry or tickly cough. Contains sugar: rinse the mouth after use in children.',
    routes: [{
      route: 'oral', options: ['5 mL'], frequencies: ['8 hourly', '6 hourly'],
      adult: { dose: '5 mL', frequency: '8 hourly', duration: '5 days' },
      child: { bands: [{ minMonths: 1, maxMonths: 144, dose: '5 mL (paediatric linctus)' }, { minMonths: 144, maxMonths: 192, dose: '5 mL' }], frequency: '8 hourly', duration: '5 days' },
    }],
  },
  {
    name: 'Dextromethorphan', genericName: 'Dextromethorphan Hydrobromide', categories: ['bronchodilators'],
    aliases: ['Robitussin Dry Cough'],
    instructions: 'For a dry cough only. Can cause drowsiness. Do not take with antidepressants (serotonin syndrome) or MAOIs.',
    routes: [{ route: 'oral', options: ['15 mg', '30 mg'], frequencies: ['8 hourly', '6 hourly'], adult: { dose: '15 mg', frequency: '6 hourly', duration: '5 days', maxDaily: '120 mg' }, child: { ...COUGH_CHILD, bands: [{ minMonths: 72, maxMonths: 144, dose: '7.5 mg' }, { minMonths: 144, maxMonths: 192, dose: '15 mg' }] } }],
  },
  {
    name: 'Guaifenesin', genericName: 'Guaifenesin (Guaiphenesin)', categories: ['bronchodilators'],
    aliases: ['Guaiphenesin', 'Benylin Chesty Cough'],
    instructions: 'Expectorant for a chesty cough. Drink plenty of water to help loosen phlegm.',
    routes: [{ route: 'oral', options: ['100 mg/5 mL', '200 mg'], frequencies: ['6 hourly', '4 hourly'], adult: { dose: '200 mg', frequency: '6 hourly', duration: '5 days', maxDaily: '2.4 g' }, child: { ...COUGH_CHILD, bands: [{ minMonths: 72, maxMonths: 144, dose: '100 mg' }, { minMonths: 144, maxMonths: 192, dose: '200 mg' }] } }],
  },
  {
    name: 'Bromhexine', genericName: 'Bromhexine Hydrochloride', categories: ['bronchodilators'],
    aliases: ['Bisolvon'],
    // Owner confirmed 21 Dec 2026: not in the BNF; dosing from the manufacturer's information (widely sold in Nigeria).
    instructions: 'Loosens phlegm. Take after food. Drink plenty of water.',
    routes: [{ route: 'oral', options: ['8 mg', '4 mg/5 mL'], frequencies: ['8 hourly'], adult: { dose: '8 mg', frequency: '8 hourly', duration: '5 days', maxDaily: '48 mg' }, child: { ...COUGH_CHILD, bands: [{ minMonths: 72, maxMonths: 144, dose: '4 mg' }, { minMonths: 144, maxMonths: 192, dose: '8 mg' }] } }],
  },
  {
    name: 'Ambroxol', genericName: 'Ambroxol Hydrochloride', categories: ['bronchodilators'],
    aliases: ['Mucosolvan'],
    // Owner confirmed 21 Dec 2026: not in the BNF; dosing from the manufacturer's information.
    instructions: 'Loosens phlegm. Take after food with plenty of water. Stop and get help for a rash or blistering.',
    routes: [{ route: 'oral', options: ['30 mg', '15 mg/5 mL'], frequencies: ['8 hourly', '12 hourly'], adult: { dose: '30 mg', frequency: '8 hourly', duration: '5 days', maxDaily: '120 mg' }, child: { ...COUGH_CHILD, bands: [{ minMonths: 72, maxMonths: 144, dose: '15 mg' }, { minMonths: 144, maxMonths: 192, dose: '30 mg' }] } }],
  },
  {
    name: 'Carbocisteine', genericName: 'Carbocisteine', categories: ['bronchodilators'],
    aliases: ['Mucodyne', 'Carbocysteine'],
    instructions: 'Loosens thick phlegm (COPD, bronchiectasis). Avoid with an active stomach ulcer.',
    routes: [{ route: 'oral', options: ['375 mg', '750 mg', '250 mg/5 mL'], frequencies: ['8 hourly', '12 hourly'], adult: { dose: '750 mg', frequency: '8 hourly', duration: '1 month', maxDaily: '2.25 g', note: 'Reduce to 750 mg 12 hourly once better.' }, child: { avoid: true, avoidReason: 'Not for children under 16 in this list.' } }],
  },
  // ── Antihistamines ───────────────────────────────────────────────────────
  {
    name: 'Chlorpheniramine', genericName: 'Chlorphenamine Maleate', categories: ['antihistamines'],
    aliases: ['Chlorphenamine', 'Piriton', 'Chlorpheniramine Maleate'],
    instructions: SEDATING_AH,
    elderly: 'More sensitive to drowsiness and confusion.',
    routes: [
      {
        route: 'oral', options: ['4 mg', '2 mg/5 mL'], frequencies: ['6 hourly', '8 hourly', 'At night'],
        adult: { dose: '4 mg', frequency: '6 hourly', duration: '5 days', maxDaily: '24 mg' },
        child: {
          bands: [
            { minMonths: 12, maxMonths: 24, dose: '1 mg', frequency: '12 hourly' },
            { minMonths: 24, maxMonths: 72, dose: '1 mg' },
            { minMonths: 72, maxMonths: 144, dose: '2 mg' },
            { minMonths: 144, maxMonths: 192, dose: '4 mg' },
          ],
          frequency: '6 hourly', duration: '5 days', minAgeMonths: 12, avoidReason: 'Not under 1 year.',
        },
      },
      {
        route: 'intravenous', options: ['10 mg'], frequencies: ['Once only', '6 hourly'],
        adult: { dose: '10 mg', frequency: 'Once only', maxDaily: '40 mg', note: 'Allergic reaction or anaphylaxis (after adrenaline): may repeat up to 4 times in 24 hours.' },
        child: { bands: [{ minMonths: 6, maxMonths: 72, dose: '2.5 mg' }, { minMonths: 72, maxMonths: 144, dose: '5 mg' }, { minMonths: 144, maxMonths: 192, dose: '10 mg' }], frequency: 'Once only', minAgeMonths: 6, avoidReason: 'Not under 6 months.' },
        instructions: 'Slow IV injection over 1 minute. Causes drowsiness.',
      },
      {
        route: 'intramuscular', options: ['10 mg'], frequencies: ['Once only', '6 hourly'],
        adult: { dose: '10 mg', frequency: 'Once only', maxDaily: '40 mg' },
        child: { bands: [{ minMonths: 6, maxMonths: 72, dose: '2.5 mg' }, { minMonths: 72, maxMonths: 144, dose: '5 mg' }, { minMonths: 144, maxMonths: 192, dose: '10 mg' }], frequency: 'Once only', minAgeMonths: 6, avoidReason: 'Not under 6 months.' },
      },
    ],
  },
  {
    name: 'Loratadine', genericName: 'Loratadine', categories: ['antihistamines'],
    aliases: ['Clarityn', 'Claritin'],
    instructions: NON_SEDATING_AH,
    hepatic: 'Severe liver disease: 10 mg every other day.',
    routes: [{
      route: 'oral', options: ['10 mg', '5 mg/5 mL'],
      adult: { dose: '10 mg', frequency: 'Once daily', duration: '2 weeks', maxDaily: '10 mg' },
      child: {
        weightBands: [{ minKg: 1, maxKg: 31, dose: '5 mg' }, { minKg: 31, maxKg: 300, dose: '10 mg' }],
        bands: [{ minMonths: 24, maxMonths: 144, dose: '5 mg' }, { minMonths: 144, maxMonths: 192, dose: '10 mg' }],
        frequency: 'Once daily', duration: '2 weeks', minAgeMonths: 24, avoidReason: 'Not under 2 years.',
      },
    }],
  },
  {
    name: 'Cetirizine', genericName: 'Cetirizine Hydrochloride', categories: ['antihistamines'],
    aliases: ['Zyrtec', 'Piriteze'],
    instructions: NON_SEDATING_AH,
    // Owner confirmed 21 Dec 2026: BNF renal advice (eGFR 30–49: 5 mg daily; 10–29: 5 mg every other day).
    renal: 'eGFR 30–49: 5 mg once daily; under 30: 5 mg every other day; avoid if under 10.',
    routes: [{
      route: 'oral', options: ['10 mg', '5 mg/5 mL'], frequencies: ['Once daily', '12 hourly'],
      adult: { dose: '10 mg', frequency: 'Once daily', duration: '2 weeks', maxDaily: '10 mg' },
      child: {
        bands: [
          { minMonths: 24, maxMonths: 72, dose: '2.5 mg' },
          { minMonths: 72, maxMonths: 144, dose: '5 mg' },
          { minMonths: 144, maxMonths: 192, dose: '10 mg', frequency: 'Once daily' },
        ],
        frequency: '12 hourly', duration: '2 weeks', minAgeMonths: 24, avoidReason: 'Under 2 years: specialist dosing only.',
      },
    }],
  },
  {
    name: 'Fexofenadine', genericName: 'Fexofenadine Hydrochloride', categories: ['antihistamines'],
    aliases: ['Telfast', 'Allegra'],
    instructions: 'Take with water, not fruit juice (grapefruit, orange or apple juice lower its effect). Leave 2 hours between it and antacids. Usually non-drowsy.',
    renal: 'Use with caution in severe kidney disease.',
    routes: [{
      route: 'oral', options: ['30 mg', '120 mg', '180 mg'], frequencies: ['Once daily', '12 hourly'],
      adult: { dose: '120 mg', frequency: 'Once daily', duration: '2 weeks', maxDaily: '180 mg', note: 'Urticaria: 180 mg once daily.' },
      child: { bands: [{ minMonths: 72, maxMonths: 144, dose: '30 mg', frequency: '12 hourly' }, { minMonths: 144, maxMonths: 192, dose: '120 mg' }], frequency: 'Once daily', minAgeMonths: 72, avoidReason: 'Not under 6 years.' },
    }],
  },
  {
    name: 'Desloratadine', genericName: 'Desloratadine', categories: ['antihistamines'],
    aliases: ['Aerius', 'Neoclarityn'],
    instructions: NON_SEDATING_AH,
    routes: [{
      route: 'oral', options: ['5 mg', '2.5 mg/5 mL'],
      adult: { dose: '5 mg', frequency: 'Once daily', duration: '2 weeks', maxDaily: '5 mg' },
      child: { bands: [{ minMonths: 12, maxMonths: 72, dose: '1.25 mg' }, { minMonths: 72, maxMonths: 144, dose: '2.5 mg' }, { minMonths: 144, maxMonths: 192, dose: '5 mg' }], frequency: 'Once daily', minAgeMonths: 12, avoidReason: 'Not under 1 year.' },
    }],
  },
  {
    name: 'Levocetirizine', genericName: 'Levocetirizine Dihydrochloride', categories: ['antihistamines'],
    aliases: ['Xyzal'],
    instructions: NON_SEDATING_AH,
    renal: 'eGFR 30–49: 5 mg every other day; 10–29: 5 mg every 3 days; avoid if under 10.',
    routes: [{
      route: 'oral', options: ['5 mg', '2.5 mg/5 mL'], frequencies: ['Once daily', '12 hourly'],
      adult: { dose: '5 mg', frequency: 'Once daily', duration: '2 weeks', maxDaily: '5 mg' },
      child: { bands: [{ minMonths: 24, maxMonths: 72, dose: '1.25 mg', frequency: '12 hourly' }, { minMonths: 72, maxMonths: 192, dose: '5 mg' }], frequency: 'Once daily', minAgeMonths: 24, avoidReason: 'Not under 2 years.' },
    }],
  },
  {
    name: 'Promethazine', genericName: 'Promethazine Hydrochloride', categories: ['antihistamines', 'antiemetics', 'sedatives'],
    aliases: ['Phenergan', 'Promethazine Hydrochloride'],
    instructions: SEDATING_AH,
    elderly: 'Avoid if possible (confusion, falls); if used, lowest dose.',
    routes: [
      {
        route: 'oral', options: ['10 mg', '25 mg', '5 mg/5 mL'], frequencies: ['At night', '8 hourly', '12 hourly'],
        adult: { dose: '25 mg', frequency: 'At night', duration: '5 days', maxDaily: '100 mg', note: 'Allergy: 10–20 mg 2–3 times a day, or 25 mg at night.' },
        child: {
          bands: [{ minMonths: 24, maxMonths: 60, dose: '5 mg' }, { minMonths: 60, maxMonths: 120, dose: '10 mg' }, { minMonths: 120, maxMonths: 192, dose: '10 mg' }],
          frequency: '12 hourly', duration: '5 days', minAgeMonths: 24, avoidReason: 'Not under 2 years (fatal breathing depression).',
        },
        byCategory: {
          antiemetics: {
            adult: { dose: '25 mg', frequency: '8 hourly', duration: '3 days', maxDaily: '100 mg', note: 'Travel sickness: 25 mg the night before or 1–2 hours before the journey.' },
            child: {
              bands: [{ minMonths: 24, maxMonths: 60, dose: '5 mg' }, { minMonths: 60, maxMonths: 120, dose: '10 mg' }, { minMonths: 120, maxMonths: 192, dose: '12.5 mg' }],
              frequency: '8 hourly', duration: '3 days', minAgeMonths: 24, avoidReason: 'Not under 2 years (fatal breathing depression).',
            },
          },
          sedatives: {
            adult: { dose: '25 mg', frequency: 'At night', duration: '5 days', maxDaily: '50 mg' },
            // Owner confirmed 21 Dec 2026: BNFc sedation doses (2–4 y 15–20 mg; 5–9 y 20–25 mg; 10–17 y 25–50 mg) — use for short-term sedation only.
            child: {
              bands: [{ minMonths: 24, maxMonths: 60, dose: '15 mg' }, { minMonths: 60, maxMonths: 120, dose: '20 mg' }, { minMonths: 120, maxMonths: 192, dose: '25 mg' }],
              frequency: 'At night', duration: '3 days', minAgeMonths: 24, avoidReason: 'Not under 2 years (fatal breathing depression).',
            },
            instructions: 'Take 30 minutes before bed. ' + SEDATING_AH,
          },
        },
      },
      {
        route: 'intramuscular', options: ['12.5 mg', '25 mg', '50 mg'], frequencies: ['8 hourly', 'Once only'],
        adult: { dose: '25 mg', frequency: '8 hourly', duration: '2 days', maxDaily: '100 mg' },
        child: { bands: [{ minMonths: 60, maxMonths: 120, dose: '6.25 mg' }, { minMonths: 120, maxMonths: 192, dose: '12.5 mg' }], frequency: '8 hourly', minAgeMonths: 60, avoidReason: 'Injection not under 5 years.' },
        instructions: 'Deep IM injection. Causes drowsiness.',
      },
      {
        route: 'intravenous', options: ['12.5 mg', '25 mg'],
        adult: { dose: '25 mg', frequency: '8 hourly', duration: '2 days', maxDaily: '100 mg', note: 'Deep IM is preferred.' },
        child: { avoid: true, avoidReason: 'IV promethazine is not for children.' },
        instructions: 'Dilute and give slowly into a large vein: it badly damages tissue if it leaks or enters an artery. Deep IM is preferred.',
      },
    ],
  },
  {
    name: 'Diphenhydramine', genericName: 'Diphenhydramine Hydrochloride', categories: ['antihistamines', 'sedatives'],
    aliases: ['Benadryl', 'Nytol'],
    // Owner confirmed 21 Dec 2026: not in the BNF as an antihistamine (UK OTC sleep aid only); doses from the manufacturer's information.
    instructions: SEDATING_AH,
    elderly: 'Avoid (confusion, urinary retention, falls).',
    routes: [
      {
        route: 'oral', options: ['25 mg', '50 mg', '12.5 mg/5 mL'], frequencies: ['6 hourly', '8 hourly', 'At night'],
        adult: { dose: '25 mg', frequency: '6 hourly', duration: '5 days', maxDaily: '300 mg' },
        child: { bands: [{ minMonths: 72, maxMonths: 144, dose: '12.5 mg' }, { minMonths: 144, maxMonths: 192, dose: '25 mg' }], frequency: '6 hourly', minAgeMonths: 72, avoidReason: 'Not under 6 years (MHRA).' },
        byCategory: { sedatives: { adult: { dose: '50 mg', frequency: 'At night', duration: '1 week', maxDaily: '50 mg' }, child: { avoid: true, avoidReason: 'Not to be used as a sleep aid in children.' } } },
      },
      { route: 'intramuscular', adult: { dose: '25 mg', frequency: '6 hourly', duration: '2 days', maxDaily: '300 mg' } },
      { route: 'intravenous', adult: { dose: '25 mg', frequency: '6 hourly', duration: '2 days', maxDaily: '300 mg' }, instructions: 'Slow IV injection.' },
    ],
  },
  {
    name: 'Hydroxyzine', genericName: 'Hydroxyzine Hydrochloride', categories: ['antihistamines', 'sedatives'],
    aliases: ['Atarax', 'Ucerax'],
    instructions: SEDATING_AH + ' Tell your doctor if you have heart rhythm problems.',
    renal: 'eGFR under 50: halve the dose.',
    elderly: 'Max 50 mg a day; avoid if possible.',
    routes: [
      {
        route: 'oral', options: ['10 mg', '25 mg', '10 mg/5 mL'], frequencies: ['At night', '8 hourly', '6 hourly'],
        adult: { dose: '25 mg', frequency: 'At night', duration: '1 week', maxDaily: '100 mg', note: 'Itch: 25 mg at night, increased to 25 mg 3–4 times a day.' },
        child: { bands: [{ minMonths: 6, maxMonths: 72, dose: '5 mg' }, { minMonths: 72, maxMonths: 192, dose: '15 mg' }], frequency: 'At night', duration: '1 week', minAgeMonths: 6, avoidReason: 'Not under 6 months.', note: 'Under 40 kg: max 2 mg/kg a day.' },
        byCategory: { sedatives: { adult: { dose: '25 mg', frequency: '6 hourly', duration: '1 week', maxDaily: '100 mg', note: 'Anxiety (short-term): 50–100 mg a day in divided doses.' } } },
      },
      // Owner confirmed 21 Dec 2026: IM hydroxyzine is not in the BNF; confirm availability in Nigeria.
      { route: 'intramuscular', adult: { dose: '25 mg', frequency: '6 hourly', duration: '2 days', maxDaily: '100 mg' }, instructions: 'Deep IM injection only (never IV or under the skin).' },
    ],
  },
  {
    name: 'Cyproheptadine', genericName: 'Cyproheptadine Hydrochloride', categories: ['antihistamines'],
    aliases: ['Periactin'],
    // Owner confirmed 21 Dec 2026: widely used in Nigeria as an "appetite stimulant" — not a recommended indication.
    instructions: SEDATING_AH + ' May increase appetite and weight.',
    elderly: 'Avoid if possible (confusion).',
    routes: [{
      route: 'oral', options: ['4 mg', '2 mg/5 mL'], frequencies: ['8 hourly', '12 hourly'],
      adult: { dose: '4 mg', frequency: '8 hourly', duration: '1 week', maxDaily: '32 mg' },
      child: { bands: [{ minMonths: 24, maxMonths: 84, dose: '2 mg' }, { minMonths: 84, maxMonths: 192, dose: '4 mg' }], frequency: '8 hourly', minAgeMonths: 24, avoidReason: 'Not under 2 years.', note: '2–6 years max 12 mg a day; 7–14 years max 16 mg a day.' },
    }],
  },
  {
    name: 'Ketotifen', genericName: 'Ketotifen Fumarate', categories: ['antihistamines'],
    aliases: ['Zaditen'],
    // Owner confirmed 21 Dec 2026: oral ketotifen is not in the BNF; doses from the manufacturer's information.
    instructions: 'Takes several weeks to work fully; keep using it regularly. Can cause drowsiness and increased appetite.',
    routes: [{
      route: 'oral', options: ['1 mg', '1 mg/5 mL'],
      adult: { dose: '1 mg', frequency: '12 hourly', duration: '1 month', maxDaily: '4 mg' },
      child: { bands: [{ minMonths: 36, maxMonths: 192, dose: '1 mg' }], frequency: '12 hourly', duration: '1 month', minAgeMonths: 36, avoidReason: 'Not under 3 years.' },
    }],
  },
  // ── Batch 2 (Dec 2026): docs/dosing-review/batch-2.md ───────────────────
  {
    name: 'Bilastine', genericName: 'Bilastine', categories: ['antihistamines'],
    aliases: ['Ilaxten'],
    instructions: 'Take once a day on an empty stomach: 1 hour before or 2 hours after food or fruit juice. Usually does not cause drowsiness.',
    routes: [{
      route: 'oral', adult: { dose: '20 mg', frequency: 'Once daily', maxDaily: '20 mg' },
      // Decided 7 Dec 2026 (owner accepted Claude's recommendation): 6–11 years 10 mg (only if 20 kg or more).
      child: { bands: [{ minMonths: 72, maxMonths: 144, dose: '10 mg' }, { minMonths: 144, maxMonths: 192, dose: '20 mg' }], frequency: 'Once daily', minAgeMonths: 72, avoidReason: 'Not under 6 years.', note: '6–11 years: only if 20 kg or more (10 mg orodispersible tablet or oral solution).' },
    }],
  },
  {
    name: 'Rupatadine', genericName: 'Rupatadine', categories: ['antihistamines'],
    aliases: ['Rupafin'],
    instructions: NON_SEDATING_AH + ' Avoid grapefruit juice.',
    routes: [{
      route: 'oral', adult: { dose: '10 mg', frequency: 'Once daily', maxDaily: '10 mg' },
      child: { bands: [{ minMonths: 144, maxMonths: 192, dose: '10 mg' }], frequency: 'Once daily', minAgeMonths: 144, avoidReason: 'Tablets not under 12 years (the oral solution for 2–11 years is dosed by weight: not entered).' },
    }],
  },
  {
    name: 'Mometasone Nasal Spray', genericName: 'Mometasone Furoate (Nasal)', categories: ['antihistamines', 'inhaled_steroids'],
    aliases: ['Mometasone Nasal', 'Nasonex'],
    instructions: 'Use every day: takes a few days to work fully. Shake, blow your nose, then spray pointing slightly away from the middle of the nose; sniff gently.',
    routes: (['nasal', 'intranasal'] as const).map(route => ({
      route, frequencies: ['Once daily', '12 hourly'],
      adult: { dose: '2 sprays (100 micrograms) each nostril', frequency: 'Once daily', duration: '1 month', maxDaily: '400 micrograms', note: 'Reduce to 1 spray each nostril once controlled; max 4 sprays each nostril a day. Nasal polyps: 2 sprays each nostril twice daily.' },
      child: { bands: [{ minMonths: 36, maxMonths: 144, dose: '1 spray (50 micrograms) each nostril' }, { minMonths: 144, maxMonths: 192, dose: '2 sprays (100 micrograms) each nostril' }], frequency: 'Once daily', duration: '1 month', minAgeMonths: 36, avoidReason: 'Not under 3 years.' },
    })),
  },
  {
    name: 'Azelastine Nasal Spray', genericName: 'Azelastine Hydrochloride (Nasal)', categories: ['antihistamines'],
    aliases: ['Azelastine Nasal', 'Rhinolast'],
    instructions: 'Spray with the head upright (do not tilt it back). A bitter taste is common. Can cause slight drowsiness.',
    routes: (['nasal', 'intranasal'] as const).map(route => ({
      route, frequencies: ['12 hourly'],
      adult: { dose: '1 spray (140 micrograms) each nostril', frequency: '12 hourly', duration: '1 month' },
      // Decided 7 Dec 2026 (owner accepted Claude's recommendation): children 6 years and over.
      child: { bands: [{ minMonths: 72, maxMonths: 192, dose: '1 spray (140 micrograms) each nostril' }], frequency: '12 hourly', duration: '1 month', minAgeMonths: 72, avoidReason: 'Not under 6 years.' },
    })),
  },
  {
    name: 'Benzydamine Mouthwash', genericName: 'Benzydamine Hydrochloride 0.15%', categories: ['others'],
    aliases: ['Benzydamine Mouthwash/Spray', 'Difflam', 'Difflam Oral Rinse'],
    instructions: 'Rinse or gargle 15 mL for about 30 seconds, then spit it out (do not swallow). Dilute with an equal amount of water if it stings. Numbness of the mouth is common.',
    routes: [{
      route: 'oral', frequencies: ['PRN', '4 hourly'],
      adult: { dose: '15 mL (rinse and spit)', frequency: 'PRN', duration: '7 days', note: 'Every 1.5–3 hours as needed, usually for up to 7 days. The spray is dosed differently (4–8 sprays): enter it yourself.' },
      child: { bands: [{ minMonths: 156, maxMonths: 192, dose: '15 mL (rinse and spit)' }], frequency: 'PRN', duration: '7 days', minAgeMonths: 156, avoidReason: 'Mouthwash not under 13 years (the spray is dosed by age).' },
    }],
  },
];
