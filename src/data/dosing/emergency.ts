/**
 * Others: IV fluids, emergency and resuscitation drugs, anaesthesia and
 * theatre adjuncts, local anaesthetics, obstetric uterotonics, electrolytes,
 * tetanus and rabies prophylaxis, urology and antidotes (category: others;
 * adrenaline also antihistamines/allergy, potassium also vitamins/minerals).
 *
 * Sources: BNF 89–90 (chapters 9, 15, 16 and the emergency treatment of
 * poisoning), BNFc 2025–26, Resuscitation Council UK (anaphylaxis 2021; ALS /
 * PLS 2021), NICE NG29 / CG174 (IV fluids), WHO Model List 2023 (sections 1,
 * 4, 19, 22, 26), Nigeria Standard Treatment Guidelines (emergencies,
 * obstetrics, tetanus, rabies), Nigeria Essential Medicines List 2020.
 */
import type { DrugRecord } from './types';

const HOSPITAL_ONLY = 'Given in hospital by trained staff, with the patient monitored.';
const FLUID_INSTRUCTIONS = 'Rate and volume are set by the doctor. Check fluid balance, urine output and electrolytes at least daily; stop or slow the drip if the patient becomes breathless or swollen.';
const LOCAL_ANAESTHETIC_INSTRUCTIONS = 'Aspirate before injecting and inject slowly: never into a vein. Watch for tingling lips, ringing in the ears, dizziness or fits (toxicity): stop and call for help; lipid emulsion 20% must be available.';
const VACCINE_INSTRUCTIONS = 'Keep the card and come back for every remaining dose on the dates given. A sore arm or mild fever for a day is common.';

export const EMERGENCY_DRUGS: DrugRecord[] = [
  // ── IV fluids ─────────────────────────────────────────────────────────
  {
    name: 'Sodium Chloride 0.9%', genericName: 'Sodium Chloride 0.9% (Normal Saline)', categories: ['others'],
    aliases: ['Normal Saline', 'NS', '0.9% Saline'],
    instructions: FLUID_INSTRUCTIONS, renal: 'Watch for fluid overload and high chloride in kidney impairment.', elderly: 'Smaller volumes; watch for heart failure.',
    routes: [{
      route: 'intravenous', options: ['500 mL', '1000 mL'], frequencies: ['8 hourly', '6 hourly', '12 hourly', 'Once only'],
      adult: { dose: '1000 mL', frequency: '8 hourly', duration: '1 day', note: '1 L over 8 hours = 125 mL/hour. Resuscitation: 500 mL over under 15 minutes, then reassess.' },
      child: { weight: { unit: 'mL', perKg: 10, maxPerDose: 500, round: 10 }, frequency: 'Once only', note: 'Fluid bolus over under 10 minutes, then reassess. Maintenance by Holliday–Segar: 100 mL/kg/day for the first 10 kg, 50 for the next 10, 20 above (use 0.9% saline with 5% glucose).' },
    }],
  },
  {
    name: 'Ringer Lactate', genericName: 'Compound Sodium Lactate', categories: ['others'],
    aliases: ["Hartmann's Solution", 'Hartmanns', 'Lactated Ringers', "Ringer's Lactate", 'Compound Sodium Lactate'],
    instructions: FLUID_INSTRUCTIONS,
    renal: 'Contains potassium (5 mmol/L): caution in severe kidney failure or high potassium.',
    routes: [{
      route: 'intravenous', options: ['500 mL', '1000 mL'], frequencies: ['8 hourly', '6 hourly', '12 hourly', 'Once only'],
      adult: { dose: '1000 mL', frequency: '8 hourly', duration: '1 day', note: '1 L over 8 hours = 125 mL/hour. Burns (Parkland): 4 mL/kg × % burn in the first 24 hours, half in the first 8 hours from the time of the burn.' },
      child: { weight: { unit: 'mL', perKg: 10, maxPerDose: 500, round: 10 }, frequency: 'Once only', note: 'Fluid bolus over under 10 minutes, then reassess. Burns: Parkland volume plus maintenance fluid.' },
    }],
  },
  {
    name: 'Dextrose 5%', genericName: 'Glucose 5%', categories: ['others'],
    aliases: ['5% Dextrose', 'Glucose 5%', 'D5W'],
    instructions: FLUID_INSTRUCTIONS + ' Not for resuscitation.',
    elderly: 'Risk of low sodium: check electrolytes.',
    routes: [{
      route: 'intravenous', options: ['500 mL', '1000 mL'], frequencies: ['8 hourly', '12 hourly'],
      adult: { dose: '1000 mL', frequency: '8 hourly', duration: '1 day', note: 'Free water only: can cause low sodium. Never as a fluid bolus.' },
      child: { avoid: true, avoidReason: 'Hypotonic: not for children as maintenance (low sodium); use 0.9% saline with 5% glucose.' },
    }],
  },
  {
    name: 'Dextrose Saline', genericName: 'Glucose 4.3% with Sodium Chloride 0.18%', categories: ['others'],
    aliases: ['4.3% Dextrose in 0.18% Saline', 'Dextrose 4.3% Saline 0.18%'],
    instructions: FLUID_INSTRUCTIONS + ' Not for resuscitation.',
    elderly: 'Risk of low sodium: check electrolytes.',
    routes: [{
      route: 'intravenous', options: ['500 mL', '1000 mL'], frequencies: ['8 hourly', '12 hourly'],
      adult: { dose: '1000 mL', frequency: '8 hourly', duration: '1 day', note: 'Maintenance only (about 30 mmol sodium per litre); add potassium as needed.' },
      child: { avoid: true, avoidReason: 'Hypotonic: not for children (risk of low sodium and brain swelling); use 0.9% saline with 5% glucose.' },
    }],
  },
  {
    name: 'Dextrose 10%', genericName: 'Glucose 10%', categories: ['others'],
    aliases: ['10% Dextrose', 'Glucose 10%'],
    instructions: 'Hypoglycaemia: recheck the blood glucose 10–15 minutes after; give food by mouth once awake.',
    routes: [{
      route: 'intravenous', options: ['100 mL', '150 mL', '500 mL'], frequencies: ['Once only', '8 hourly'],
      adult: { dose: '150 mL', frequency: 'Once only', note: 'Hypoglycaemia: 150–200 mL over 15 minutes; repeat if glucose is still under 4 mmol/L.' },
      child: { weight: { unit: 'mL', perKg: 2, maxPerDose: 150, round: 1 }, frequency: 'Once only', note: 'Hypoglycaemia: 2 mL/kg, then recheck; follow with a glucose infusion.' },
    }],
  },
  {
    name: 'Dextrose 50%', genericName: 'Glucose 50%', categories: ['others'],
    aliases: ['50% Dextrose', 'Glucose 50%'],
    instructions: 'Hypoglycaemia: give into a large vein and flush (irritant). Recheck glucose after 10–15 minutes; give food once awake.',
    routes: [{
      route: 'intravenous', options: ['25 mL', '50 mL'], frequencies: ['Once only'],
      adult: { dose: '50 mL', frequency: 'Once only', note: '25 g glucose into a large vein; 10% glucose is preferred (less vein damage). With insulin for high potassium: 50 mL with 10 units soluble insulin over 15 minutes.' },
      child: { avoid: true, avoidReason: 'Do not use 50% in children: use 10% glucose 2 mL/kg.' },
    }],
  },
  {
    name: 'Sodium Chloride 3%', genericName: 'Hypertonic Sodium Chloride 3%', categories: ['others'],
    aliases: ['Hypertonic Saline 3%'],
    instructions: HOSPITAL_ONLY + ' Sodium is checked every 2–4 hours.',
    routes: [{
      route: 'intravenous', options: ['150 mL', '250 mL'], frequencies: ['Once only'],
      // Owner confirmed 21 Dec 2026: hyponatraemia bolus per the European guideline (150 mL over 20 minutes, up to 3 times); not a BNF dose.
      adult: { dose: '150 mL', frequency: 'Once only', note: 'Severe symptomatic hyponatraemia or raised intracranial pressure: 150 mL over 20 minutes, repeat up to twice; raise sodium no more than 10 mmol/L in 24 hours.' },
    }],
  },
  {
    name: 'Gelatin Colloid', genericName: 'Succinylated Gelatin 4%', categories: ['others'],
    aliases: ['Gelofusine', 'Haemaccel', 'Polygeline'],
    instructions: FLUID_INSTRUCTIONS + ' Watch for allergic reactions in the first minutes.',
    routes: [{
      route: 'intravenous', options: ['500 mL'], frequencies: ['Once only'],
      adult: { dose: '500 mL', frequency: 'Once only', note: 'Short-term plasma volume expansion while blood is arranged; crystalloids are first choice.' },
      child: { weight: { unit: 'mL', perKg: 10, maxPerDose: 500, round: 10 }, frequency: 'Once only' },
    }],
  },
  {
    name: 'Human Albumin 20%', genericName: 'Albumin Solution 20%', categories: ['others'],
    aliases: ['Albumin 20%', 'Human Albumin'],
    instructions: HOSPITAL_ONLY + ' Watch for breathlessness (fluid overload).',
    routes: [{
      // Owner confirmed 21 Dec 2026: dosing depends on the indication (hypoalbuminaemia with oedema, paracentesis, burns after 24 hours); 100 mL daily is a starting point only.
      route: 'intravenous', options: ['50 mL', '100 mL'], frequencies: ['Once daily', 'Once only'],
      adult: { dose: '100 mL', frequency: 'Once daily', duration: '3 days', note: 'Large-volume paracentesis: 100 mL (20 g) per 3 L drained. Often followed by furosemide in oedema.' },
    }],
  },
  {
    name: 'Mannitol', genericName: 'Mannitol 20%', categories: ['others'],
    aliases: ['Mannitol 20%'],
    instructions: HOSPITAL_ONLY + ' Urine output, sodium and osmolality are watched; a catheter is usually needed.',
    renal: 'Contraindicated in anuria; give a test dose if urine output is poor.', maxDaily: '2 g/kg a day',
    routes: [{
      route: 'intravenous', options: ['100 mL', '250 mL', '500 mL'], frequencies: ['Once only', '8 hourly', '6 hourly'],
      adult: { dose: '0.5 g/kg (2.5 mL/kg of 20%)', frequency: 'Once only', weight: { unit: 'mL', perKg: 2.5, maxPerDose: 500, round: 10 }, note: 'Raised intracranial pressure: 0.25–1 g/kg over 30–60 minutes; may repeat 6–8 hourly.' },
      child: { weight: { unit: 'mL', perKg: 2.5, maxPerDose: 500, round: 5 }, frequency: 'Once only', note: 'Over 30–60 minutes.' },
    }],
  },

  // ── Emergency and resuscitation ───────────────────────────────────────
  {
    name: 'Adrenaline', genericName: 'Epinephrine', categories: ['others', 'antihistamines'],
    aliases: ['Adrenaline (Epinephrine)', 'Epinephrine', 'EpiPen'],
    instructions: 'Anaphylaxis: inject into the outer thigh (through clothing if needed); lie flat with legs raised (sit up if breathless); call for help; repeat after 5 minutes if no better. Carry two auto-injectors if prescribed.',
    routes: [
      {
        route: 'intramuscular', options: ['150 micrograms', '300 micrograms', '500 micrograms'], frequencies: ['PRN (repeat after 5 minutes if no improvement)', 'Once only'],
        adult: { dose: '500 micrograms', frequency: 'PRN (repeat after 5 minutes if no improvement)', note: 'Anaphylaxis: 0.5 mL of 1 in 1000 (1 mg/mL) into the anterolateral thigh.' },
        child: {
          bands: [
            { minMonths: 1, maxMonths: 6, dose: '100 micrograms' },
            { minMonths: 6, maxMonths: 72, dose: '150 micrograms' },
            { minMonths: 72, maxMonths: 144, dose: '300 micrograms' },
            { minMonths: 144, maxMonths: 192, dose: '500 micrograms' },
          ],
          frequency: 'PRN (repeat after 5 minutes if no improvement)', note: '1 in 1000 (1 mg/mL): 0.15 mL = 150 micrograms. 12 years and over: 300 micrograms if small or prepubertal.',
        },
      },
      {
        route: 'intravenous', options: ['1 mg', '100 micrograms'], frequencies: ['PRN (every 3–5 minutes in cardiac arrest)', 'Once only (continuous infusion)'],
        adult: { dose: '1 mg', frequency: 'PRN (every 3–5 minutes in cardiac arrest)', note: 'Cardiac arrest: 10 mL of 1 in 10,000. Refractory anaphylaxis: infusion by specialists only (never 1 in 1000 IV).' },
        child: { weight: { unit: 'microgram', perKg: 10, maxPerDose: 1000, round: 10 }, frequency: 'PRN (every 3–5 minutes in cardiac arrest)', note: 'Cardiac arrest: 0.1 mL/kg of 1 in 10,000.' },
        instructions: 'IV adrenaline is for cardiac arrest or by specialists with monitoring; use 1 in 10,000 only.',
      },
    ],
  },
  {
    name: 'Atropine', genericName: 'Atropine Sulphate', categories: ['others'],
    aliases: ['Atropine Sulfate'],
    instructions: HOSPITAL_ONLY + ' Causes dry mouth, fast heart rate and blurred vision.',
    routes: [
      {
        route: 'intravenous', options: ['300 micrograms', '500 micrograms', '600 micrograms', '1 mg'], frequencies: ['PRN (every 3–5 minutes)', 'Once only'],
        adult: { dose: '500 micrograms', frequency: 'PRN (every 3–5 minutes)', maxDaily: '3 mg', note: 'Symptomatic bradycardia: 500 micrograms, repeat to a total of 3 mg. Organophosphate poisoning needs far larger doses (specialist).' },
        child: { weight: { unit: 'microgram', perKg: 20, maxPerDose: 600, round: 10 }, frequency: 'PRN (every 3–5 minutes)', note: 'Bradycardia: 20 micrograms/kg (max 600 micrograms).' },
      },
      {
        route: 'intramuscular', frequencies: ['Once only'],
        adult: { dose: '600 micrograms', frequency: 'Once only', maxDaily: '3 mg', note: 'Premedication: 300–600 micrograms 30–60 minutes before induction.' },
        child: { weight: { unit: 'microgram', perKg: 20, maxPerDose: 600, round: 10 }, frequency: 'Once only' },
      },
    ],
  },
  {
    name: 'Naloxone', genericName: 'Naloxone Hydrochloride', categories: ['others'],
    aliases: ['Narcan'],
    instructions: 'Acts for a shorter time than most opioids: keep watching breathing and sedation for at least 2 hours; repeat doses or an infusion may be needed.',
    maxDaily: '10 mg (then reconsider the diagnosis)',
    routes: [
      {
        route: 'intravenous', options: ['100 micrograms', '200 micrograms', '400 micrograms'], frequencies: ['PRN (repeat every 2–3 minutes)', 'Once only'],
        adult: { dose: '400 micrograms', frequency: 'PRN (repeat every 2–3 minutes)', maxDaily: '10 mg', note: 'Opioid overdose: 400 micrograms, then 800 micrograms, repeat to 10 mg. Postoperative respiratory depression: 100–200 micrograms.' },
        // Owner, 21 Dec 2026: the child's IV default is the postoperative dose (BNFc 1 microgram/kg); the overdose dose is in the note.
        // The 100 microgram cap is the adult postoperative dose (it binds only over 100 kg).
        child: { weight: { unit: 'microgram', perKg: 1, maxPerDose: 100, round: 1 }, frequency: 'PRN (repeat every 2–3 minutes)', note: 'Postoperative respiratory depression: 1 microgram/kg, repeated every 2–3 minutes. Opioid overdose: 100 micrograms/kg instead (max 2 mg a dose).' },
      },
      { route: 'intramuscular', frequencies: ['PRN (repeat every 2–3 minutes)'], adult: { dose: '400 micrograms', frequency: 'PRN (repeat every 2–3 minutes)', maxDaily: '10 mg' }, child: { weight: { unit: 'microgram', perKg: 100, maxPerDose: 2000, round: 10 }, frequency: 'PRN (repeat every 2–3 minutes)' } },
      { route: 'subcutaneous', frequencies: ['PRN (repeat every 2–3 minutes)'], adult: { dose: '400 micrograms', frequency: 'PRN (repeat every 2–3 minutes)', maxDaily: '10 mg' } },
      { route: 'intranasal', frequencies: ['PRN (repeat every 2–3 minutes)'], adult: { dose: '1.8 mg', frequency: 'PRN (repeat every 2–3 minutes)', note: 'Nasal spray: one spray into one nostril; next dose in the other nostril.' }, child: { avoid: true, avoidReason: 'Nasal naloxone is licensed from 14 years.' } },
    ],
  },
  {
    name: 'Flumazenil', genericName: 'Flumazenil', categories: ['others'],
    aliases: ['Anexate'],
    instructions: HOSPITAL_ONLY + ' Can cause fits in people who take benzodiazepines regularly or have taken a tricyclic overdose. Sedation can return: keep watching.',
    routes: [{
      route: 'intravenous', options: ['200 micrograms', '100 micrograms'], frequencies: ['PRN (100 micrograms every 60 seconds)', 'Once only'],
      // Owner confirmed 21 Dec 2026: BNF max 1 mg in total (2 mg in intensive care); the old catalogue said 5 mg.
      adult: { dose: '200 micrograms', frequency: 'PRN (100 micrograms every 60 seconds)', maxDaily: '1 mg', note: 'Reversal of benzodiazepine sedation: 200 micrograms over 15 seconds, then 100 micrograms every 60 seconds; usual 300–600 micrograms; max 1 mg (2 mg in ICU).' },
      child: { weight: { unit: 'microgram', perKg: 10, maxPerDose: 200, maxPerDay: 1000, round: 10 }, frequency: 'PRN (100 micrograms every 60 seconds)', minAgeMonths: 1, avoidReason: 'Neonates: specialist only.' },
    }],
  },
  {
    name: 'Dopamine', genericName: 'Dopamine Hydrochloride', categories: ['others'],
    aliases: ['Intropin'],
    instructions: HOSPITAL_ONLY + ' By syringe pump into a large or central vein; check the drip site often (tissue damage if it leaks).',
    renal: 'Low doses do not protect the kidneys.', maxDaily: 'Titrate (usually up to 20 micrograms/kg/minute)',
    routes: [{
      route: 'intravenous', options: ['2.5 micrograms/kg/minute', '5 micrograms/kg/minute', '10 micrograms/kg/minute'], frequencies: ['Once only (continuous infusion)'],
      adult: { dose: '5 micrograms/kg/minute', frequency: 'Once only (continuous infusion)', note: 'Start 2–5 micrograms/kg/minute; titrate to blood pressure and urine output.' },
    }],
  },
  {
    name: 'Dobutamine', genericName: 'Dobutamine', categories: ['others'],
    aliases: ['Dobutrex'],
    instructions: HOSPITAL_ONLY + ' By syringe pump with ECG and blood pressure monitoring.',
    maxDaily: 'Titrate (usually 2.5–10, up to 20 micrograms/kg/minute)',
    routes: [{
      route: 'intravenous', options: ['2.5 micrograms/kg/minute', '5 micrograms/kg/minute', '10 micrograms/kg/minute'], frequencies: ['Once only (continuous infusion)'],
      adult: { dose: '2.5 micrograms/kg/minute', frequency: 'Once only (continuous infusion)', note: 'Cardiogenic shock / low output: titrate 2.5–10 micrograms/kg/minute.' },
    }],
  },
  {
    name: 'Noradrenaline', genericName: 'Norepinephrine', categories: ['others'],
    aliases: ['Norepinephrine', 'Levophed'],
    instructions: HOSPITAL_ONLY + ' Through a central line (a large peripheral vein only briefly in an emergency), with arterial or frequent blood pressure monitoring.',
    maxDaily: 'Titrate to mean arterial pressure',
    routes: [{
      route: 'intravenous', options: ['0.05 micrograms/kg/minute', '0.1 micrograms/kg/minute'], frequencies: ['Once only (continuous infusion)'],
      adult: { dose: '0.05 micrograms/kg/minute', frequency: 'Once only (continuous infusion)', note: 'Septic shock: start 0.05–0.1 micrograms/kg/minute; titrate to MAP 65 mmHg.' },
    }],
  },
  {
    name: 'Ephedrine', genericName: 'Ephedrine Hydrochloride', categories: ['others'],
    instructions: HOSPITAL_ONLY + ' Used by the anaesthetist for low blood pressure under anaesthesia.',
    routes: [{
      route: 'intravenous', options: ['3 mg', '6 mg'], frequencies: ['PRN (repeat every 3–4 minutes)'],
      adult: { dose: '6 mg', frequency: 'PRN (repeat every 3–4 minutes)', maxDaily: '30 mg', note: 'Hypotension under spinal or general anaesthesia: 3–6 mg (max 9 mg) repeated; max 30 mg.' },
      child: { weight: { unit: 'microgram', perKg: 100, maxPerDose: 6000, maxPerDay: 30000, round: 100 }, frequency: 'PRN (repeat every 3–4 minutes)', note: 'BNFc: 100–150 micrograms/kg repeated.' },
    }],
  },

  // ── Anaesthesia and theatre ───────────────────────────────────────────
  {
    name: 'Lidocaine', genericName: 'Lidocaine Hydrochloride (plain)', categories: ['others'],
    aliases: ['Lignocaine', 'Xylocaine', 'Lidocaine Plain', 'Lignocaine Plain'],
    instructions: LOCAL_ANAESTHETIC_INSTRUCTIONS,
    elderly: 'Use smaller volumes.', hepatic: 'Reduce the total dose.',
    routes: [{
      route: 'infiltration', options: ['1%', '2%'], frequencies: ['Once only'],
      adult: { dose: 'Up to 200 mg (20 mL of 1%)', frequency: 'Once only', weight: { unit: 'mg', perKg: 3, maxPerDose: 200, round: 10 }, maxDaily: '200 mg', note: 'Max 3 mg/kg (200 mg) plain. 1% = 10 mg/mL; 2% = 20 mg/mL. Do not repeat within 90 minutes.' },
      child: { weight: { unit: 'mg', perKg: 3, maxPerDose: 200, round: 5 }, frequency: 'Once only', note: '1% = 10 mg/mL: 0.3 mL/kg is the maximum.' },
    }],
  },
  {
    name: 'Lidocaine with Adrenaline', genericName: 'Lidocaine Hydrochloride with Adrenaline 1:200,000', categories: ['others'],
    aliases: ['Lignocaine with Adrenaline', 'Xylocaine with Adrenaline', 'Lidocaine with Epinephrine'],
    instructions: LOCAL_ANAESTHETIC_INSTRUCTIONS + ' Wait 10–25 minutes for full vasoconstriction (less bleeding).',
    routes: [{
      route: 'infiltration', options: ['1% with 1:200,000', '1% with 1:100,000', '2% with 1:80,000'], frequencies: ['Once only'],
      // Owner confirmed 21 Dec 2026: safe in fingers, toes and the penis in healthy patients per current evidence (WALANT); the owner may prefer plain lidocaine there. Child maximum 7 mg/kg is extrapolated from the adult figure.
      adult: { dose: 'Up to 500 mg (50 mL of 1%)', frequency: 'Once only', weight: { unit: 'mg', perKg: 7, maxPerDose: 500, round: 10 }, maxDaily: '500 mg', note: 'Max 7 mg/kg (500 mg) with adrenaline. Avoid in digital vascular disease, uncontrolled hypertension or thyrotoxicosis.' },
      child: { weight: { unit: 'mg', perKg: 7, maxPerDose: 500, round: 5 }, frequency: 'Once only', note: '1% = 10 mg/mL: 0.7 mL/kg is the maximum.' },
    }],
  },
  {
    name: 'Bupivacaine', genericName: 'Bupivacaine Hydrochloride', categories: ['others'],
    aliases: ['Marcaine', 'Bupivacaine Heavy'],
    instructions: LOCAL_ANAESTHETIC_INSTRUCTIONS + ' More cardiotoxic than lidocaine; never for IV regional anaesthesia (Bier block).',
    elderly: 'Use smaller volumes.',
    routes: [{
      route: 'infiltration', options: ['0.25%', '0.5%'], frequencies: ['Once only'],
      adult: { dose: 'Up to 150 mg (30 mL of 0.5%)', frequency: 'Once only', weight: { unit: 'mg', perKg: 2, maxPerDose: 150, round: 5 }, maxDaily: '400 mg', note: 'Max 2 mg/kg (150 mg) in any 4 hours; max 400 mg a day. 0.5% = 5 mg/mL.' },
      // Owner confirmed 21 Dec 2026: BNFc allows up to 2.5 mg/kg; the more cautious 2 mg/kg is used.
      child: { weight: { unit: 'mg', perKg: 2, maxPerDose: 150, round: 2.5 }, frequency: 'Once only', note: '0.25% = 2.5 mg/mL: 0.8 mL/kg is the maximum.' },
    }],
  },
  {
    name: 'Ketamine', genericName: 'Ketamine', categories: ['others'],
    aliases: ['Ketalar'],
    instructions: HOSPITAL_ONLY + ' Only by an anaesthetist or trained clinician with airway equipment. Vivid dreams on waking are common (midazolam reduces them). No driving for 24 hours.',
    routes: [
      {
        route: 'intravenous', frequencies: ['Once only'],
        adult: { dose: '2 mg/kg', frequency: 'Once only', weight: { unit: 'mg', perKg: 2, maxPerDose: 200, round: 10 }, note: 'Induction: 1–4.5 mg/kg over at least 60 seconds. Analgesia / sedation: 0.25–0.5 mg/kg.' },
        child: { weight: { unit: 'mg', perKg: 2, maxPerDose: 200, round: 5 }, frequency: 'Once only', minAgeMonths: 1, avoidReason: 'Neonates: specialist only.', note: 'Induction 1–2 mg/kg.' },
      },
      {
        route: 'intramuscular', frequencies: ['Once only'],
        // Owner confirmed 21 Dec 2026: BNF IM induction 6.5–13 mg/kg; 4 mg/kg is the usual emergency-department sedation dose and is used here.
        adult: { dose: '4 mg/kg', frequency: 'Once only', weight: { unit: 'mg', perKg: 4, maxPerDose: 500, round: 10 }, note: 'Sedation 4 mg/kg; surgical anaesthesia up to 10 mg/kg.' },
        child: { weight: { unit: 'mg', perKg: 4, maxPerDose: 500, round: 5 }, frequency: 'Once only', minAgeMonths: 12, avoidReason: 'Under 1 year: specialist only.' },
      },
    ],
  },
  {
    name: 'Propofol', genericName: 'Propofol', categories: ['others'],
    aliases: ['Diprivan'],
    instructions: HOSPITAL_ONLY + ' Only by an anaesthetist or trained clinician with airway equipment. Stings on injection. No driving for 24 hours.',
    elderly: 'Lower, slower induction doses.',
    routes: [{
      route: 'intravenous', frequencies: ['Once only', 'Once only (continuous infusion)'],
      adult: { dose: '2 mg/kg', frequency: 'Once only', weight: { unit: 'mg', perKg: 2, maxPerDose: 250, round: 10 }, note: 'Induction: 1.5–2.5 mg/kg titrated (20–40 mg every 10 seconds). Maintenance by infusion 4–12 mg/kg/hour.' },
      child: { weight: { unit: 'mg', perKg: 2.5, maxPerDose: 200, round: 5 }, frequency: 'Once only', minAgeMonths: 1, avoidReason: 'Neonates: specialist only.' },
    }],
  },
  {
    name: 'Suxamethonium', genericName: 'Suxamethonium Chloride', categories: ['others'],
    aliases: ['Succinylcholine', 'Scoline'],
    instructions: HOSPITAL_ONLY + ' Anaesthetist only. Contraindicated in burns or major crush injury older than 24–48 hours, spinal cord injury, high potassium and a family history of malignant hyperthermia.',
    routes: [{
      route: 'intravenous', frequencies: ['Once only'],
      // Owner confirmed 21 Dec 2026: BNF 1–1.5 mg/kg; 1.5 mg/kg (cap 150 mg) is the rapid-sequence dose.
      adult: { dose: '1.5 mg/kg', frequency: 'Once only', weight: { unit: 'mg', perKg: 1.5, maxPerDose: 150, round: 5 }, note: 'Rapid-sequence intubation.' },
      child: { weight: { unit: 'mg', perKg: 2, maxPerDose: 150, round: 1 }, frequency: 'Once only', note: '1 month–11 years 2 mg/kg; 12–17 years 1 mg/kg.' },
    }],
  },
  {
    name: 'Atracurium', genericName: 'Atracurium Besilate', categories: ['others'],
    aliases: ['Tracrium'],
    instructions: HOSPITAL_ONLY + ' Anaesthetist only, with ventilation.',
    routes: [{
      route: 'intravenous', frequencies: ['Once only'],
      adult: { dose: '0.5 mg/kg', frequency: 'Once only', weight: { unit: 'mg', perKg: 0.5, maxPerDose: 60, round: 5 }, note: 'Intubation 300–600 micrograms/kg; maintenance 100–200 micrograms/kg as needed.' },
      child: { weight: { unit: 'mg', perKg: 0.5, maxPerDose: 60, round: 1 }, frequency: 'Once only', minAgeMonths: 1, avoidReason: 'Neonates: specialist only.' },
    }],
  },
  {
    name: 'Neostigmine', genericName: 'Neostigmine Metilsulfate', categories: ['others'],
    aliases: ['Prostigmin'],
    instructions: HOSPITAL_ONLY + ' Given with glycopyrronium or atropine to prevent a slow heart rate.',
    renal: 'Reduce the dose.',
    routes: [
      {
        route: 'intravenous', frequencies: ['Once only'],
        adult: { dose: '2.5 mg', frequency: 'Once only', weight: { unit: 'microgram', perKg: 50, maxPerDose: 5000, round: 100 }, maxDaily: '5 mg', note: 'Reversal of non-depolarising block: 50–100 micrograms/kg (max 5 mg) with glycopyrronium.' },
        child: { weight: { unit: 'microgram', perKg: 50, maxPerDose: 2500, round: 10 }, frequency: 'Once only', note: 'With glycopyrronium 10 micrograms/kg.' },
      },
      {
        route: 'intramuscular', frequencies: ['4 hourly', 'Once only'],
        // Owner confirmed 21 Dec 2026: myasthenia gravis 1–2.5 mg at intervals (total 5–20 mg a day); the old catalogue said max 5 mg.
        adult: { dose: '1 mg', frequency: '4 hourly', duration: '2 days', maxDaily: '20 mg', note: 'Myasthenia gravis when oral therapy is not possible.' },
      },
    ],
  },
  {
    name: 'Glycopyrronium', genericName: 'Glycopyrronium Bromide', categories: ['others'],
    aliases: ['Glycopyrrolate', 'Robinul'],
    instructions: HOSPITAL_ONLY,
    routes: [{
      route: 'intravenous', frequencies: ['Once only'],
      adult: { dose: '400 micrograms', frequency: 'Once only', weight: { unit: 'microgram', perKg: 10, maxPerDose: 500, round: 50 }, note: 'With neostigmine for reversal (10–15 micrograms/kg); premedication 200–400 micrograms.' },
      child: { weight: { unit: 'microgram', perKg: 10, maxPerDose: 400, round: 5 }, frequency: 'Once only' },
    }],
  },
  {
    name: 'Pyridostigmine', genericName: 'Pyridostigmine Bromide', categories: ['others'],
    aliases: ['Mestinon'],
    instructions: 'Take at the same times every day; the dose is adjusted to your strength. Get help for difficulty swallowing or breathing, or for cramps, sweating and diarrhoea (too much).',
    renal: 'Reduce the dose.',
    routes: [{
      route: 'oral', options: ['60 mg'], frequencies: ['6 hourly', '8 hourly', '4 hourly'],
      // Owner confirmed 21 Dec 2026: BNF total 0.3–1.2 g a day in divided doses; the old catalogue said max 360 mg.
      adult: { dose: '60 mg', frequency: '6 hourly', duration: 'Ongoing', maxDaily: '1.2 g', note: 'Myasthenia gravis: 30–120 mg at intervals through the day.' },
    }],
  },
  {
    name: 'Tranexamic Acid', genericName: 'Tranexamic Acid', categories: ['others'],
    aliases: ['Cyklokapron', 'TXA'],
    instructions: 'Stop and get help for a painful swollen leg, chest pain or breathlessness (clots). Tablets can be taken with or without food.',
    renal: 'Reduce the dose if eGFR is under 60 (BNF table); avoid if under 10 for repeated doses.',
    routes: [
      {
        route: 'intravenous', options: ['500 mg', '1 g'], frequencies: ['Once only', '8 hourly'],
        adult: { dose: '1 g', frequency: 'Once only', maxDaily: '4 g', note: 'At induction for surgery with expected blood loss. Trauma (within 3 hours): 1 g over 10 minutes, then 1 g over 8 hours. Postpartum haemorrhage: 1 g, repeat after 30 minutes if needed.' },
        child: { weight: { unit: 'mg', perKg: 15, maxPerDose: 1000, round: 50 }, frequency: 'Once only', note: 'Slow IV over 10 minutes.' },
        instructions: 'Slow IV injection over at least 10 minutes (no faster than 100 mg a minute).',
      },
      {
        route: 'oral', options: ['500 mg', '1 g'], frequencies: ['8 hourly'],
        adult: { dose: '1 g', frequency: '8 hourly', duration: '5 days', maxDaily: '4 g', note: 'Heavy menstrual bleeding: 1 g three times a day for up to 4 days. Epistaxis or dental bleeding: 1 g 8 hourly.' },
        child: { weight: { unit: 'mg', perKg: 15, maxPerDose: 1000, maxPerDay: 3000, round: 50 }, frequency: '8 hourly', duration: '5 days' },
      },
    ],
  },

  // ── Obstetric ─────────────────────────────────────────────────────────
  {
    name: 'Oxytocin', genericName: 'Oxytocin', categories: ['others'],
    aliases: ['Syntocinon', 'Pitocin'],
    instructions: HOSPITAL_ONLY + ' Contractions, fetal heart and blood pressure are monitored; large doses can cause water retention.',
    routes: [
      { route: 'intramuscular', options: ['5 units', '10 units'], frequencies: ['Once only'], adult: { dose: '10 units', frequency: 'Once only', note: 'Third stage of labour / PPH prevention: 10 units IM after delivery of the baby.' } },
      {
        route: 'intravenous', options: ['5 units', '40 units in 500 mL'], frequencies: ['Once only', 'Once only (continuous infusion)'],
        adult: { dose: '5 units', frequency: 'Once only', note: 'PPH: 5 units slow IV, then 40 units in 500 mL at 125 mL/hour. Induction or augmentation of labour by the obstetric protocol only.' },
        instructions: 'Slow IV injection (over at least 1 minute) or infusion by pump.',
      },
    ],
  },
  {
    name: 'Ergometrine', genericName: 'Ergometrine Maleate', categories: ['others'],
    aliases: ['Ergonovine'],
    instructions: HOSPITAL_ONLY + ' Not for women with high blood pressure, pre-eclampsia or heart disease. Can cause nausea and vomiting.',
    routes: [
      { route: 'intramuscular', options: ['200 micrograms', '500 micrograms'], frequencies: ['Once only'], adult: { dose: '500 micrograms', frequency: 'Once only', maxDaily: '1 mg', note: 'Postpartum haemorrhage: 500 micrograms; can repeat once.' } },
      { route: 'intravenous', frequencies: ['Once only'], adult: { dose: '250 micrograms', frequency: 'Once only', maxDaily: '1 mg', note: 'Emergency PPH only: slowly over 1 minute.' } },
    ],
  },

  // ── Electrolytes ──────────────────────────────────────────────────────
  {
    name: 'Potassium Chloride', genericName: 'Potassium Chloride', categories: ['others', 'vitamins'],
    aliases: ['Slow-K', 'Sando-K', 'KCl'],
    instructions: 'Swallow tablets whole with plenty of water, sitting up, with or after food. Potassium blood levels are checked.',
    renal: 'High risk of high potassium: check potassium before and during; avoid if eGFR is under 30 unless potassium is low.',
    routes: [
      {
        route: 'oral', options: ['600 mg (8 mmol)', '1.2 g (16 mmol)'], frequencies: ['12 hourly', '8 hourly'],
        adult: { dose: '1.2 g (16 mmol)', frequency: '12 hourly', duration: '5 days', note: 'Hypokalaemia: 2–4 g (25–50 mmol) a day in divided doses; recheck potassium.' },
        child: { weight: { unit: 'mmol', perKgPerDay: 1, maxPerDay: 50, round: 1 }, frequency: '12 hourly', duration: '5 days', note: 'Hypokalaemia: 1–2 mmol/kg a day in divided doses.' },
      },
      {
        route: 'intravenous', options: ['20 mmol in 1000 mL', '40 mmol in 1000 mL'], frequencies: ['8 hourly', '12 hourly'],
        adult: { dose: '20 mmol in 1000 mL sodium chloride 0.9%', frequency: '8 hourly', duration: '1 day', note: 'NEVER as a bolus or undiluted. Max 10 mmol an hour on a ward (20 mmol an hour only with ECG monitoring); max 40 mmol/L in a peripheral vein.' },
        instructions: 'Ready-mixed bags only, by infusion pump. Never give potassium as an injection.',
      },
    ],
  },
  {
    name: 'Sodium Bicarbonate', genericName: 'Sodium Bicarbonate', categories: ['others'],
    aliases: ['Sodium Bicarbonate 8.4%', 'Bicarbonate'],
    instructions: 'Tablets: take with water, away from other medicines by 2 hours. Injection: hospital only, guided by blood gases.',
    renal: 'Sodium load: watch for fluid overload.',
    routes: [
      {
        route: 'oral', options: ['500 mg', '1 g'], frequencies: ['8 hourly', '12 hourly'],
        // Owner confirmed 21 Dec 2026: BNF metabolic acidosis of CKD: 1–1.5 g twice a day or up to 4.8 g a day; 1 g three times a day is a mid-range choice.
        adult: { dose: '1 g', frequency: '8 hourly', duration: 'Ongoing', maxDaily: '4.8 g', note: 'Metabolic acidosis of chronic kidney disease: adjust to the serum bicarbonate.' },
      },
      {
        route: 'intravenous', options: ['50 mL of 8.4%', '100 mL of 8.4%'], frequencies: ['Once only'],
        adult: { dose: '50 mL of 8.4% (50 mmol)', frequency: 'Once only', note: 'Severe metabolic acidosis or hyperkalaemia with acidosis: guided by blood gases; into a large vein (irritant).' },
        child: { weight: { unit: 'mmol', perKg: 1, maxPerDose: 50, round: 1 }, frequency: 'Once only', note: '8.4% = 1 mmol/mL; dilute to 4.2% for infants.' },
      },
    ],
  },

  // ── Tetanus and rabies prophylaxis ────────────────────────────────────
  {
    name: 'Tetanus Toxoid', genericName: 'Tetanus and Diphtheria Vaccine (Td, adsorbed)', categories: ['others'],
    aliases: ['Td Vaccine', 'Tetanus Diphtheria Vaccine', 'TT', 'Tetanus toxoid-containing vaccine'],
    instructions: VACCINE_INSTRUCTIONS,
    routes: [{
      route: 'intramuscular', options: ['0.5 mL'], frequencies: ['Once only'],
      adult: { dose: '0.5 mL', frequency: 'Once only', note: 'Tetanus-prone wound: a booster if the last dose was over 10 years ago (5 years for a dirty wound); unimmunised: course of 3 doses (0, 1 month, 6 months).' },
      child: { bands: [{ minMonths: 84, maxMonths: 192, dose: '0.5 mL' }], frequency: 'Once only', minAgeMonths: 84, avoidReason: 'Under 7 years: give a DTP-containing (pentavalent/hexavalent) vaccine per the national schedule.' },
      instructions: 'Deltoid muscle. ' + VACCINE_INSTRUCTIONS,
    }],
  },
  {
    name: 'Tetanus Immunoglobulin (Human)', genericName: 'Human Tetanus Immunoglobulin', categories: ['others'],
    aliases: ['Tetanus Immunoglobulin', 'HTIG', 'TIG'],
    instructions: 'Given with the tetanus vaccine (different arm) for a high-risk wound in someone not fully immunised.',
    routes: [{
      route: 'intramuscular', options: ['250 units', '500 units'], frequencies: ['Once only'],
      adult: { dose: '250 units', frequency: 'Once only', note: 'Tetanus-prone wound: 250 units; 500 units if over 24 hours old, heavy contamination or burns. Treatment of tetanus: 5000–10,000 units IV (specialist).' },
      child: { bands: [{ minMonths: 1, maxMonths: 192, dose: '250 units' }], frequency: 'Once only', note: 'Same dose as adults.' },
    }],
  },
  {
    name: 'Anti-Tetanus Serum (Equine)', genericName: 'Equine Tetanus Antitoxin', categories: ['others'],
    aliases: ['ATS', 'Anti-Tetanus Serum', 'Tetanus Antitoxin'],
    instructions: 'A test dose is given first; adrenaline must be ready (allergic reactions are common). Human tetanus immunoglobulin is preferred when available.',
    routes: [{
      route: 'intramuscular', options: ['1500 units'], frequencies: ['Once only'],
      // Owner confirmed 21 Dec 2026: equine ATS is not in the BNF; 1500 units after a negative test dose follows the Nigeria STG. Children receive the same dose.
      adult: { dose: '1500 units', frequency: 'Once only', note: 'Only when human tetanus immunoglobulin is unavailable; give the tetanus vaccine at a different site.' },
      child: { bands: [{ minMonths: 1, maxMonths: 192, dose: '1500 units' }], frequency: 'Once only' },
    }],
  },
  {
    name: 'Rabies Vaccine', genericName: 'Rabies Vaccine (cell-culture)', categories: ['others'],
    aliases: ['Anti-Rabies Vaccine', 'Verorab'],
    instructions: VACCINE_INSTRUCTIONS + ' Wash the bite wound with soap and running water for 15 minutes as soon as possible.',
    routes: [{
      route: 'intramuscular', options: ['1 mL', '0.5 mL'], frequencies: ['Once only'],
      adult: { dose: '1 mL', frequency: 'Once only', note: 'Post-exposure: doses on days 0, 3, 7 and 14 (add day 28 if immunosuppressed). Deltoid (anterolateral thigh in infants), never the buttock.' },
      child: { bands: [{ minMonths: 1, maxMonths: 192, dose: '1 mL' }], frequency: 'Once only', note: 'Same dose as adults.' },
    }],
  },
  {
    name: 'Rabies Immunoglobulin (Human)', genericName: 'Human Rabies Immunoglobulin', categories: ['others'],
    aliases: ['Rabies Immunoglobulin', 'HRIG', 'RIG'],
    instructions: 'Infiltrated into and around the bite wound(s) on day 0, with the first dose of rabies vaccine at a different site.',
    routes: [{
      route: 'infiltration', frequencies: ['Once only'],
      // Owner confirmed 21 Dec 2026: 20 units/kg has no BNF ceiling; 3000 units is used only as a sanity cap.
      adult: { dose: '20 units/kg', frequency: 'Once only', weight: { unit: 'units', perKg: 20, maxPerDose: 3000, round: 50 }, note: 'Category III exposure: as much as possible into and around the wounds; any remainder IM away from the vaccine site.' },
      child: { weight: { unit: 'units', perKg: 20, maxPerDose: 3000, round: 10 }, frequency: 'Once only' },
    }],
  },

  // ── Antidotes ─────────────────────────────────────────────────────────
  {
    name: 'Activated Charcoal', genericName: 'Activated Charcoal', categories: ['others'],
    aliases: ['Charcoal'],
    instructions: 'Shake well and drink it all (can be flavoured with juice). Only if fully awake with a safe airway; within 1 hour of the poison for most drugs.',
    routes: [{
      route: 'oral', options: ['25 g', '50 g'], frequencies: ['Once only', '4 hourly'],
      adult: { dose: '50 g', frequency: 'Once only', note: 'Not for iron, lithium, alcohols, acids or alkalis, or petroleum products.' },
      child: { weight: { unit: 'mg', perKg: 1000, maxPerDose: 50000, round: 5000 }, frequency: 'Once only', note: '1 g/kg (max 50 g).' },
    }],
  },
  {
    name: 'Acetylcysteine', genericName: 'Acetylcysteine', categories: ['others', 'antioxidants'],
    aliases: ['N-Acetylcysteine', 'NAC', 'Parvolex', 'Fluimucil'],
    instructions: HOSPITAL_ONLY + ' Watch for flushing, rash or wheeze in the first hour (the infusion is slowed or paused).',
    routes: [{
      route: 'intravenous', frequencies: ['Once only (continuous infusion)'],
      // Owner confirmed 21 Dec 2026: the three-bag 21-hour regimen (150 mg/kg over 1 h, 50 mg/kg over 4 h, 100 mg/kg over 16 h) is shown; some centres use the 12-hour SNAP regimen. Weight capped at 110 kg.
      adult: { dose: '150 mg/kg', frequency: 'Once only (continuous infusion)', weight: { unit: 'mg', perKg: 150, maxPerDose: 16500, round: 100 }, note: 'Paracetamol overdose: 150 mg/kg over 1 hour, then 50 mg/kg over 4 hours, then 100 mg/kg over 16 hours (weight capped at 110 kg).' },
      child: { weight: { unit: 'mg', perKg: 150, maxPerDose: 16500, round: 10 }, frequency: 'Once only (continuous infusion)', note: 'Same regimen; smaller diluent volumes (BNFc).' },
    }, {
      // Oral NAC (effervescent tablets / sachets): antioxidant and mucolytic use. Owner confirmed 21 Dec 2026: Fluimucil as the brand stocked.
      route: 'oral', options: ['200 mg', '600 mg'], frequencies: ['Once daily', '12 hourly', '8 hourly'],
      adult: { dose: '600 mg', frequency: 'Once daily', duration: '1 month', maxDaily: '1200 mg', note: 'Antioxidant support: 600 mg once or twice a day. Mucolytic: 200 mg 8 hourly or 600 mg once a day. NOT the treatment of paracetamol overdose (that is the IV regimen).' },
      child: { bands: [{ minMonths: 24, maxMonths: 72, dose: '100 mg' }, { minMonths: 72, maxMonths: 168, dose: '200 mg' }, { minMonths: 168, maxMonths: 192, dose: '600 mg' }], frequency: '12 hourly', duration: '1 week', minAgeMonths: 24, avoidReason: 'Oral mucolytics are not for children under 2 years.', note: 'Mucolytic doses.' },
      instructions: 'Dissolve the effervescent tablet or sachet in half a glass of water and drink it at once, after food. Smells of sulphur (harmless). Can cause nausea or heartburn; take care in asthma (can trigger wheeze).',
      byCategory: {
        antioxidants: {
          adult: { dose: '600 mg', frequency: 'Once daily', duration: '1 month', maxDaily: '1200 mg', note: 'Antioxidant support: 600 mg once or twice a day. Not for paracetamol overdose (use the IV regimen).' },
        },
      },
    }],
  },

  // ── Urology ───────────────────────────────────────────────────────────
  {
    name: 'Tamsulosin', genericName: 'Tamsulosin Hydrochloride', categories: ['others'],
    aliases: ['Flomax'],
    instructions: 'Take once a day after the same meal (usually breakfast); swallow whole. Can make you dizzy on standing: get up slowly. Tell any eye surgeon you take it (cataract surgery).',
    elderly: 'Falls from low blood pressure on standing.',
    routes: [{ route: 'oral', options: ['400 micrograms'], adult: { dose: '400 micrograms', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '400 micrograms', note: 'Benign prostatic enlargement; also used for 2–4 weeks to help pass ureteric stones (unlicensed).' }, child: { avoid: true, avoidReason: 'Not for children.' } }],
  },
  {
    name: 'Finasteride', genericName: 'Finasteride', categories: ['others'],
    aliases: ['Proscar'],
    instructions: 'Take once a day with or without food. Takes 6 months to work fully. Women who are or may become pregnant must not handle crushed or broken tablets. Report breast lumps or low mood.',
    routes: [{ route: 'oral', options: ['5 mg'], adult: { dose: '5 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '5 mg' }, child: { avoid: true, avoidReason: 'Not for children.' } }],
  },
  {
    name: 'Oxybutynin', genericName: 'Oxybutynin Hydrochloride', categories: ['others'],
    aliases: ['Ditropan'],
    instructions: 'Can cause dry mouth, constipation and blurred vision; avoid in glaucoma. Used for bladder spasm (including with a catheter).',
    elderly: 'Start 2.5 mg twice a day; can cause confusion.',
    routes: [{
      route: 'oral', options: ['2.5 mg', '5 mg'], frequencies: ['12 hourly', '8 hourly'],
      adult: { dose: '5 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '20 mg' },
      child: { bands: [{ minMonths: 60, maxMonths: 144, dose: '2.5 mg' }, { minMonths: 144, maxMonths: 192, dose: '5 mg' }], frequency: '12 hourly', minAgeMonths: 60, avoidReason: 'Not under 5 years.' },
    }],
  },
  // ── Batch 1 (Dec 2026): from the formulary's medicines with no dosing. Owner review: docs/dosing-review/batch-1.md
  {
    name: 'Plasma-Lyte 148', genericName: 'Plasma-Lyte 148', categories: ['others'],
    aliases: ['Plasmalyte', 'Plasma-Lyte A'],
    instructions: FLUID_INSTRUCTIONS,
    renal: 'Contains potassium (5 mmol/L): caution in severe kidney failure or high potassium.',
    routes: [{
      route: 'intravenous', options: ['500 mL', '1000 mL'], frequencies: ['8 hourly', '6 hourly', '12 hourly', 'Once only'],
      adult: { dose: '1000 mL', frequency: '8 hourly', duration: '1 day', note: "1 L over 8 hours = 125 mL/hour. A balanced crystalloid like Hartmann's: for resuscitation, replacement and burns (Parkland) volumes." },
      child: { weight: { unit: 'mL', perKg: 10, maxPerDose: 500, round: 10 }, frequency: 'Once only', note: 'Fluid bolus over under 10 minutes, then reassess.' },
    }],
  },
  {
    name: 'Rocuronium', genericName: 'Rocuronium Bromide', categories: ['others'],
    aliases: ['Esmeron', 'Zemuron'],
    instructions: HOSPITAL_ONLY + ' Anaesthetist only, with ventilation. Sugammadex reverses it.',
    renal: 'Longer action: use the lower maintenance doses and monitor the block.', hepatic: 'Longer action: monitor the block.',
    routes: [{
      route: 'intravenous', options: ['0.6 mg/kg', '1 mg/kg'], frequencies: ['Once only'],
      // Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation): 0.6 mg/kg, cap 100 mg (practice cap).
      adult: { dose: '0.6 mg/kg', frequency: 'Once only', weight: { unit: 'mg', perKg: 0.6, maxPerDose: 100, round: 5 }, note: 'Intubation 600 micrograms/kg; maintenance 150 micrograms/kg as needed. Rapid sequence induction 1–1.2 mg/kg (unlicensed). Cap 100 mg: practice cap, not a BNF figure; dose obese patients by ideal/adjusted body weight per local anaesthetic practice.' },
      child: { weight: { unit: 'mg', perKg: 0.6, maxPerDose: 100, round: 1 }, frequency: 'Once only', minAgeMonths: 1, avoidReason: 'Neonates: specialist only.', note: 'Intubation 600 micrograms/kg; maintenance 150 micrograms/kg.' },
    }],
  },
  {
    name: 'Vecuronium', genericName: 'Vecuronium Bromide', categories: ['others'],
    aliases: ['Norcuron'],
    instructions: HOSPITAL_ONLY + ' Anaesthetist only, with ventilation. Sugammadex or neostigmine reverses it.',
    renal: 'Longer action: monitor the block.', hepatic: 'Longer action: monitor the block.',
    routes: [{
      route: 'intravenous', options: ['0.1 mg/kg'], frequencies: ['Once only'],
      // Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation): 0.1 mg/kg, cap 10 mg (practice cap). No child dose entered.
      adult: { dose: '0.1 mg/kg', frequency: 'Once only', weight: { unit: 'mg', perKg: 0.1, maxPerDose: 10, round: 1 }, note: 'Intubation 80–100 micrograms/kg; maintenance 20–30 micrograms/kg as needed. Cap 10 mg: practice cap, not a BNF figure; dose obese patients by ideal/adjusted body weight per local anaesthetic practice.' },
    }],
  },
  {
    name: 'Sugammadex', genericName: 'Sugammadex', categories: ['others'],
    aliases: ['Bridion'],
    instructions: HOSPITAL_ONLY + ' Anaesthetist only. Reverses rocuronium or vecuronium (not atracurium or suxamethonium). Hormonal contraception: use extra precautions for 7 days (counts as a missed pill).',
    renal: 'Avoid if eGFR is under 30.',
    routes: [{
      route: 'intravenous', options: ['2 mg/kg', '4 mg/kg', '16 mg/kg'], frequencies: ['Once only'],
      // Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation): 2 mg/kg, cap 400 mg (practice cap); actual body weight per the SPC.
      adult: { dose: '2 mg/kg', frequency: 'Once only', weight: { unit: 'mg', perKg: 2, maxPerDose: 400, round: 10 }, note: 'Routine reversal (2 twitches on train-of-four): 2 mg/kg. Deep block (1–2 post-tetanic counts): 4 mg/kg. Immediate reversal after rocuronium 1.2 mg/kg: 16 mg/kg. Cap 400 mg: practice cap, not a BNF figure; dose on actual body weight (SPC).' },
      child: { weight: { unit: 'mg', perKg: 2, maxPerDose: 400, round: 5 }, frequency: 'Once only', minAgeMonths: 24, avoidReason: 'Under 2 years: specialist only.', note: 'Routine reversal 2 mg/kg (2–17 years).' },
    }],
  },
  {
    name: 'Ropivacaine', genericName: 'Ropivacaine Hydrochloride', categories: ['others'],
    aliases: ['Naropin'],
    instructions: LOCAL_ANAESTHETIC_INSTRUCTIONS + ' Less cardiotoxic than bupivacaine, but the same toxicity precautions apply.',
    elderly: 'Use smaller volumes.',
    routes: [{
      route: 'infiltration', options: ['0.2%', '0.75%', '1%'], frequencies: ['Once only'],
      // Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation): 3 mg/kg, max 200 mg (the BNF surgical-infiltration maximum). No child dose entered.
      adult: { dose: 'Up to 200 mg', frequency: 'Once only', weight: { unit: 'mg', perKg: 3, maxPerDose: 200, round: 5 }, note: 'Infiltration: 2–200 mg (as 2 mg/mL to 7.5 mg/mL); max 200 mg (BNF). 0.75% = 7.5 mg/mL; 0.2% = 2 mg/mL.' },
    }],
  },
  {
    name: 'Levobupivacaine', genericName: 'Levobupivacaine', categories: ['others'],
    aliases: ['Chirocaine'],
    instructions: LOCAL_ANAESTHETIC_INSTRUCTIONS + ' Same toxicity precautions as bupivacaine; never for IV regional anaesthesia (Bier block).',
    elderly: 'Use smaller volumes.',
    routes: [{
      route: 'infiltration', options: ['0.25%', '0.5%'], frequencies: ['Once only'],
      // Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation): 2 mg/kg, absolute cap 150 mg a single dose (BNF); 400 mg in 24 hours. No child dose entered.
      adult: { dose: 'Up to 150 mg (60 mL of 0.25%)', frequency: 'Once only', weight: { unit: 'mg', perKg: 2, maxPerDose: 150, round: 5 }, maxDaily: '400 mg', note: 'Max 150 mg as a single dose; max 400 mg in 24 hours. 0.25% = 2.5 mg/mL.' },
    }],
  },
  {
    name: 'Calcium Chloride', genericName: 'Calcium Chloride', categories: ['others'],
    aliases: ['Calcium Chloride 10%', 'Calcium Chloride Dihydrate'],
    instructions: HOSPITAL_ONLY + ' Into a large (ideally central) vein: very irritant if it leaks. Not in the same line as sodium bicarbonate.',
    routes: [{
      route: 'intravenous', options: ['10 mL of 10%'], frequencies: ['Once only'],
      adult: { dose: '10 mL of 10% (6.8 mmol)', frequency: 'Once only', duration: '1 day', note: 'Cardiac arrest with high potassium, low calcium or calcium-channel-blocker overdose; repeat if needed. For high potassium with ECG changes outside an arrest, calcium gluconate 10% (30 mL) is usual through a peripheral vein.' },
      // Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation): child 0.2 mL/kg of 10% (max 10 mL), after APLS, accepted.
      child: { weight: { unit: 'mL', perKg: 0.2, maxPerDose: 10, round: 0.5 }, frequency: 'Once only', note: '0.2 mL/kg of 10% (max 10 mL), slowly, into a large vein.' },
    }],
  },
  {
    name: 'Hyoscine Hydrobromide', genericName: 'Hyoscine Hydrobromide', categories: ['others'],
    aliases: ['Scopolamine', 'Scopolamine Hydrobromide'],
    instructions: HOSPITAL_ONLY + ' Dries secretions; causes drowsiness, a dry mouth and blurred vision. Avoid in glaucoma.',
    elderly: 'Avoid if possible (confusion).',
    routes: (['intramuscular', 'subcutaneous'] as const).map(route => ({
      route, options: ['200 micrograms', '400 micrograms', '600 micrograms'], frequencies: ['Once only'],
      // No child dose entered.
      adult: { dose: '200 micrograms', frequency: 'Once only', duration: '1 day', note: 'Premedication: 200–600 micrograms 30–60 minutes before induction.' },
    })),
  },
  // ── Batch 2 (Dec 2026): docs/dosing-review/batch-2.md ───────────────────
  {
    name: 'Thiopental', genericName: 'Thiopental Sodium', categories: ['others'],
    aliases: ['Thiopentone', 'Thiopentone Sodium', 'Pentothal'],
    instructions: HOSPITAL_ONLY + ' Anaesthetist only, with airway equipment ready. Very irritant: inject into a large, free-flowing vein (injection into an artery or the tissues causes severe damage). Contraindicated in porphyria.',
    // Decided 7 Dec 2026 (owner accepted Claude's recommendation): up to 4 mg/kg, max 500 mg kept.
    // Owner confirmed 21 Dec 2026: kidney and liver wording is conservative (reduce the dose in severe impairment).
    renal: 'Severe impairment: reduce the dose.', elderly: 'Smaller, slower doses.', hepatic: 'Reduce the dose in severe liver disease.',
    routes: [{
      route: 'intravenous', options: ['100 mg', '150 mg'], frequencies: ['Once only'],
      adult: { dose: '100 mg', frequency: 'Once only', note: 'Induction: 100–150 mg (2.5% solution) over 10–15 seconds; after 30–60 seconds a further 100–150 mg if needed, by response; or up to 4 mg/kg (max 500 mg). Smaller doses in older, frail or hypovolaemic patients.' },
    }],
  },
  {
    name: 'Etomidate', genericName: 'Etomidate', categories: ['others'],
    aliases: ['Hypnomidate', 'Etomidate-Lipuro'],
    instructions: HOSPITAL_ONLY + ' Anaesthetist only. Pain on injection and involuntary movements are common. Suppresses cortisol production even after one dose: no repeat doses or infusions; caution in sepsis.',
    elderly: '150–200 micrograms/kg.', hepatic: 'Reduce the dose in cirrhosis.',
    routes: [{
      route: 'intravenous', options: ['0.15 mg/kg', '0.3 mg/kg'], frequencies: ['Once only'],
      adult: { dose: '0.3 mg/kg', frequency: 'Once only', weight: { unit: 'mg', perKg: 0.3, maxPerDose: 60, round: 1 }, note: 'Induction: 150–300 micrograms/kg over 30–60 seconds; total max 60 mg (SPC). Older people: 150–200 micrograms/kg.' },
      // Decided 7 Dec 2026 (owner accepted Claude's recommendation): children's induction dose 150–300 micrograms/kg from 1 month (BNFc).
      child: { weight: { unit: 'mg', perKg: 0.3, maxPerDose: 60, round: 0.1 }, frequency: 'Once only', minAgeMonths: 1, avoidReason: 'Neonates: specialist only.', note: 'Induction 150–300 micrograms/kg.' },
    }],
  },
  {
    name: 'Cisatracurium', genericName: 'Cisatracurium Besilate', categories: ['others'],
    aliases: ['Nimbex', 'Cisatracurium Besylate'],
    instructions: HOSPITAL_ONLY + ' Anaesthetist only, with ventilation. Reversed by neostigmine (not by sugammadex).',
    routes: [{
      route: 'intravenous', options: ['0.15 mg/kg'], frequencies: ['Once only'],
      adult: { dose: '0.15 mg/kg', frequency: 'Once only', weight: { unit: 'mg', perKg: 0.15, maxPerDose: 15, round: 0.5 }, note: 'Intubation 150 micrograms/kg; maintenance 30 micrograms/kg about every 20 minutes. Broken down in the blood (Hofmann elimination): no change in kidney or liver impairment. Cap 15 mg: practice cap, not a BNF figure; dose obese patients by ideal/adjusted body weight per local anaesthetic practice.' },
      child: { weight: { unit: 'mg', perKg: 0.15, maxPerDose: 15, round: 0.1 }, frequency: 'Once only', minAgeMonths: 1, avoidReason: 'Neonates: specialist only.', note: 'Intubation 150 micrograms/kg. Cap 15 mg: practice cap, not a BNF figure.' },
    }],
  },
  {
    name: 'Neostigmine-Glycopyrronium', genericName: 'Neostigmine Metilsulfate with Glycopyrronium Bromide', categories: ['others'],
    aliases: ['Neostigmine/Glycopyrronium', 'Neostigmine/Glycopyrrolate'],
    instructions: HOSPITAL_ONLY + ' Anaesthetist only. Each mL: neostigmine 2.5 mg with glycopyrronium 500 micrograms.',
    renal: 'Neostigmine builds up: use with care.',
    routes: [{
      route: 'intravenous', options: ['1 mL', '2 mL'], frequencies: ['Once only'],
      adult: { dose: '0.02 mL/kg', frequency: 'Once only', weight: { unit: 'mL', perKg: 0.02, maxPerDose: 2, round: 0.1 }, note: 'Reversal of non-depolarising block: 1–2 mL (neostigmine 2.5–5 mg with glycopyrronium 0.5–1 mg) over 10–30 seconds; max 2 mL.' },
      // Decided 7 Dec 2026 (owner accepted Claude's recommendation): children 0.02 mL/kg, max 2 mL (BNFc).
      child: { weight: { unit: 'mL', perKg: 0.02, maxPerDose: 2, round: 0.1 }, frequency: 'Once only', note: '0.02 mL/kg (neostigmine 50 micrograms/kg with glycopyrronium 10 micrograms/kg); max 2 mL.' },
    }],
  },
  {
    name: 'Methylthioninium Chloride', genericName: 'Methylthioninium Chloride', categories: ['others'],
    aliases: ['Methylene Blue', 'Proveblue'],
    instructions: HOSPITAL_ONLY + ' Turns urine and skin blue-green. Contraindicated in G6PD deficiency (haemolysis; common in Nigeria — ask or test first). Risk of serotonin syndrome with SSRIs, SNRIs or MAOIs.',
    // Owner confirmed 21 Dec 2026: kidney wording is conservative (SPC: use with care in severe impairment).
    renal: 'Severe impairment: use with care; consider the lower dose.',
    routes: [{
      route: 'intravenous', options: ['1 mg/kg', '2 mg/kg'], frequencies: ['Once only'],
      adult: { dose: '1 mg/kg', frequency: 'Once only', weight: { unit: 'mg', perKg: 1, maxPerDose: 100, round: 5 }, note: 'Drug-induced methaemoglobinaemia: 1–2 mg/kg over 5 minutes; repeat after 1 hour if needed (max 7 mg/kg in total). Cap 100 mg: practice cap, not a BNF figure. Surgical dye uses (sentinel node, fistula) are different: not entered.' },
    }],
  },
  {
    name: 'Solifenacin', genericName: 'Solifenacin Succinate', categories: ['others'],
    aliases: ['Vesicare'],
    instructions: 'Swallow whole with water, once a day. Dry mouth and constipation are common. Get help for a painful red eye or if you cannot pass urine.',
    renal: 'eGFR under 30: max 5 mg a day.', elderly: 'Anticholinergic: can worsen confusion — review.', hepatic: 'Moderate impairment: max 5 mg a day; avoid in severe.',
    routes: [{ route: 'oral', options: ['5 mg', '10 mg'], adult: { dose: '5 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '10 mg', note: 'Overactive bladder. Increase to 10 mg once daily if needed.' } }],
  },
  {
    name: 'Mirabegron', genericName: 'Mirabegron', categories: ['others'],
    aliases: ['Betmiga', 'Myrbetriq'],
    instructions: 'Swallow whole, once a day, with or without food. Blood pressure is checked before and during treatment.',
    renal: 'eGFR 15–29: 25 mg once daily; avoid if under 15.', hepatic: 'Moderate impairment: 25 mg once daily; avoid in severe.',
    routes: [{ route: 'oral', options: ['25 mg', '50 mg'], adult: { dose: '50 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '50 mg', note: 'Overactive bladder. Not in severe uncontrolled high blood pressure (180/110 or more).' } }],
  },
];
