/**
 * Cardiovascular medicines (categories: antihypertensives — the "Antihypertensives/Cardiac"
 * picker — and anticoagulants/antiplatelets; protamine also others).
 *
 * Sources: BNF 89–90 (Cardiovascular system: hypertension, heart failure,
 * angina, arrhythmias, lipids, anticoagulants, antiplatelets), BNFc 2025–26
 * (furosemide; propranolol for infantile haemangioma; amlodipine; enoxaparin),
 * WHO Model List 2023 (sections 12 and 10.2), Nigeria Standard Treatment
 * Guidelines (hypertension; hypertension in pregnancy; heart failure; VTE),
 * Nigeria Essential Medicines List 2020.
 * Aspirin lives in analgesics.ts (it is also an antiplatelet there).
 */
import type { DrugRecord } from './types';

const ACEI_INSTRUCTIONS = 'Take at the same time each day; take the first dose at bedtime in case it makes you dizzy. A dry cough is common: tell your doctor. Stop and get help at once for swelling of the lips, face or tongue. Not in pregnancy. Avoid potassium supplements and anti-inflammatory painkillers unless your doctor agrees. Blood tests for kidneys and potassium after starting.';
const ACEI_RENAL = 'Start low (half dose) if eGFR is under 30; check creatinine and potassium 1–2 weeks after starting or increasing.';
const ARB_INSTRUCTIONS = 'Take once a day at the same time, with or without food. May make you dizzy at first. Not in pregnancy. Avoid potassium supplements and anti-inflammatory painkillers unless your doctor agrees. Blood tests for kidneys and potassium after starting.';
const ARB_RENAL = 'Start low if eGFR is under 30; check creatinine and potassium 1–2 weeks after starting.';
const BB_INSTRUCTIONS = 'Take at the same time each day. Do not stop suddenly (can bring on chest pain or a fast heart). May cause tiredness, cold hands and vivid dreams. Not for people with asthma unless a specialist agrees. In diabetes it can hide the warning signs of a low sugar.';
const DIURETIC_INSTRUCTIONS = 'Take in the morning so you are not up at night to pass urine (a second dose no later than 2 pm). Can cause dizziness on standing: get up slowly. Blood tests for salts (sodium, potassium) and kidneys.';
const CCB_INSTRUCTIONS = 'Take at the same time each day, with or without food. Ankle swelling, flushing and headache are common at first. Avoid grapefruit juice.';
const STATIN_INSTRUCTIONS = 'Take once a day. Report unexplained muscle pain, tenderness or weakness at once. Avoid grapefruit juice. Not in pregnancy or breastfeeding.';
const DOAC_INSTRUCTIONS = 'Take exactly as prescribed, at the same times each day; do not miss doses (protection wears off within a day). Report bleeding, black stools, blood in urine or severe headache. Tell every doctor, dentist and pharmacist you take it; do not take aspirin or anti-inflammatory painkillers unless your doctor agrees. Carry an anticoagulant card.';

export const CARDIOVASCULAR_DRUGS: DrugRecord[] = [
  // ── Calcium-channel blockers ─────────────────────────────────────────────
  {
    name: 'Amlodipine', genericName: 'Amlodipine Besilate', categories: ['antihypertensives'],
    aliases: ['Norvasc', 'Amlodipine Besylate'],
    instructions: CCB_INSTRUCTIONS, elderly: 'Start at 2.5–5 mg.', hepatic: 'Start at 2.5 mg in liver disease.',
    routes: [{
      route: 'oral', options: ['2.5 mg', '5 mg', '10 mg'],
      adult: { dose: '5 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '10 mg' },
      // Owner confirmed 21 Dec 2026: BNFc 1 month–11 years 100–200 micrograms/kg once daily (max 400 micrograms/kg, max 10 mg); the starting dose is used.
      child: { weight: { unit: 'mg', perKg: 0.1, maxPerDose: 5, round: 0.5 }, frequency: 'Once daily', duration: 'Ongoing', note: 'Children: specialist initiation; increase every 1–2 weeks to max 400 micrograms/kg (max 10 mg) a day.' },
    }],
  },
  {
    name: 'Nifedipine', genericName: 'Nifedipine', categories: ['antihypertensives'],
    aliases: ['Adalat', 'Adalat Retard', 'Nifedipine Retard', 'Nifedipine LA'],
    instructions: 'Swallow modified-release tablets whole; do not bite, chew or put capsules under the tongue (can drop the blood pressure dangerously). ' + CCB_INSTRUCTIONS,
    elderly: 'Start low; watch for dizziness and falls.', hepatic: 'Reduce the dose in liver disease.',
    routes: [{
      route: 'oral', options: ['10 mg', '20 mg MR', '30 mg LA', '60 mg LA'], frequencies: ['12 hourly', 'Once daily'],
      adult: { dose: '20 mg MR', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '90 mg', note: 'Modified-release (retard) 20 mg 12 hourly, max 40 mg 12 hourly; once-daily LA 30–90 mg. Used in hypertension in pregnancy (Nigeria STG). Short-acting capsules are not for long-term use.' },
      // Owner confirmed 21 Dec 2026: the old catalogue's sublingual route was dropped on purpose (unpredictable falls in blood pressure; not recommended by BNF or WHO).
    }],
  },
  {
    name: 'Felodipine', genericName: 'Felodipine', categories: ['antihypertensives'],
    instructions: 'Swallow whole in the morning, with water, without food or after a light meal. ' + CCB_INSTRUCTIONS,
    elderly: 'Start at 2.5 mg.', hepatic: 'Start at 2.5 mg in liver disease.',
    routes: [{ route: 'oral', options: ['2.5 mg', '5 mg', '10 mg'], adult: { dose: '5 mg', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '20 mg' } }],
  },
  {
    name: 'Verapamil', genericName: 'Verapamil Hydrochloride', categories: ['antihypertensives'],
    aliases: ['Isoptin'],
    instructions: 'Take with or after food. Constipation is common. Do not take with beta-blockers unless your specialist agrees. Avoid grapefruit juice.',
    elderly: 'Start low.', hepatic: 'Reduce the dose in liver disease.',
    routes: [{ route: 'oral', options: ['40 mg', '80 mg', '120 mg', '240 mg MR'], frequencies: ['8 hourly', '12 hourly', 'Once daily'], adult: { dose: '80 mg', frequency: '8 hourly', duration: 'Ongoing', maxDaily: '480 mg', note: 'Not in heart failure or with a beta-blocker.' } }],
  },
  {
    name: 'Diltiazem', genericName: 'Diltiazem Hydrochloride', categories: ['antihypertensives'],
    instructions: 'Swallow whole, before or with food. Keep to the same brand of slow-release tablet. Ankle swelling and headache are common.',
    elderly: 'Start at 60 mg twice daily.', hepatic: 'Start low in liver disease.',
    routes: [{ route: 'oral', options: ['60 mg', '90 mg MR', '120 mg MR'], frequencies: ['8 hourly', '12 hourly'], adult: { dose: '60 mg', frequency: '8 hourly', duration: 'Ongoing', maxDaily: '360 mg' } }],
  },

  // ── ACE inhibitors ───────────────────────────────────────────────────────
  {
    name: 'Lisinopril', genericName: 'Lisinopril', categories: ['antihypertensives'],
    aliases: ['Zestril'],
    instructions: ACEI_INSTRUCTIONS, renal: ACEI_RENAL, elderly: 'Start at 2.5–5 mg.',
    routes: [{ route: 'oral', options: ['2.5 mg', '5 mg', '10 mg', '20 mg'], adult: { dose: '10 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '80 mg', note: 'Heart failure: start 2.5 mg.' } }],
  },
  {
    name: 'Enalapril', genericName: 'Enalapril Maleate', categories: ['antihypertensives'],
    aliases: ['Renitec'],
    instructions: ACEI_INSTRUCTIONS, renal: ACEI_RENAL, elderly: 'Start at 2.5 mg.',
    routes: [{ route: 'oral', options: ['2.5 mg', '5 mg', '10 mg', '20 mg'], frequencies: ['Once daily', '12 hourly'], adult: { dose: '5 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '40 mg', note: 'Heart failure: 2.5 mg, increased to 10–20 mg 12 hourly.' } }],
  },
  {
    name: 'Ramipril', genericName: 'Ramipril', categories: ['antihypertensives'],
    instructions: ACEI_INSTRUCTIONS, renal: ACEI_RENAL, elderly: 'Start at 1.25 mg.',
    routes: [{ route: 'oral', options: ['1.25 mg', '2.5 mg', '5 mg', '10 mg'], adult: { dose: '2.5 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '10 mg' } }],
  },
  {
    name: 'Captopril', genericName: 'Captopril', categories: ['antihypertensives'],
    instructions: ACEI_INSTRUCTIONS, renal: ACEI_RENAL, elderly: 'Start at 6.25 mg.',
    routes: [
      { route: 'oral', options: ['6.25 mg', '12.5 mg', '25 mg', '50 mg'], frequencies: ['12 hourly', '8 hourly'], adult: { dose: '12.5 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '150 mg' } },
      // Owner confirmed 21 Dec 2026: sublingual captopril kept from the old catalogue for hypertensive urgency; the BNF gives oral dosing only.
      { route: 'sublingual', adult: { dose: '25 mg', frequency: 'Once only', duration: '1 day', maxDaily: '50 mg', note: 'Urgency only; recheck blood pressure after 30–60 minutes. Aim to lower gradually.' }, instructions: 'Place under the tongue and let it dissolve. Lie down for 30 minutes; blood pressure is rechecked.' },
    ],
  },
  {
    name: 'Perindopril', genericName: 'Perindopril', categories: ['antihypertensives'],
    aliases: ['Coversyl', 'Perindopril Arginine', 'Perindopril Erbumine'],
    instructions: 'Take in the morning before breakfast. ' + ACEI_INSTRUCTIONS, renal: ACEI_RENAL, elderly: 'Start at 2 mg (erbumine) / 2.5 mg (arginine).',
    routes: [{ route: 'oral', options: ['2 mg', '4 mg', '5 mg', '8 mg', '10 mg'], adult: { dose: '4 mg', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '8 mg', note: 'Doses are for perindopril erbumine; arginine 5 mg ≈ erbumine 4 mg (max 10 mg).' } }],
  },

  // ── Angiotensin-II receptor blockers ─────────────────────────────────────
  {
    name: 'Losartan', genericName: 'Losartan Potassium', categories: ['antihypertensives'],
    aliases: ['Cozaar'],
    instructions: ARB_INSTRUCTIONS, renal: ARB_RENAL, elderly: 'Start at 25 mg if over 75.', hepatic: 'Start at 25 mg in liver disease.',
    routes: [{ route: 'oral', options: ['25 mg', '50 mg', '100 mg'], adult: { dose: '50 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '100 mg' } }],
  },
  {
    name: 'Valsartan', genericName: 'Valsartan', categories: ['antihypertensives'],
    aliases: ['Diovan'],
    instructions: ARB_INSTRUCTIONS, renal: ARB_RENAL, elderly: 'Start at 40 mg if over 75.',
    routes: [{ route: 'oral', options: ['40 mg', '80 mg', '160 mg', '320 mg'], adult: { dose: '80 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '320 mg' } }],
  },
  {
    name: 'Irbesartan', genericName: 'Irbesartan', categories: ['antihypertensives'],
    aliases: ['Aprovel'],
    instructions: ARB_INSTRUCTIONS, renal: ARB_RENAL, elderly: 'Start at 75 mg if over 75.',
    routes: [{ route: 'oral', options: ['75 mg', '150 mg', '300 mg'], adult: { dose: '150 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '300 mg' } }],
  },
  {
    name: 'Telmisartan', genericName: 'Telmisartan', categories: ['antihypertensives'],
    aliases: ['Micardis'],
    instructions: ARB_INSTRUCTIONS, renal: ARB_RENAL, hepatic: 'Max 40 mg a day in mild to moderate liver disease.',
    routes: [{ route: 'oral', options: ['20 mg', '40 mg', '80 mg'], adult: { dose: '40 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '80 mg' } }],
  },
  {
    name: 'Candesartan', genericName: 'Candesartan Cilexetil', categories: ['antihypertensives'],
    aliases: ['Atacand'],
    instructions: ARB_INSTRUCTIONS, renal: ARB_RENAL, hepatic: 'Start at 4 mg in liver disease.',
    routes: [{ route: 'oral', options: ['4 mg', '8 mg', '16 mg', '32 mg'], adult: { dose: '8 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '32 mg', note: 'Heart failure: start 4 mg.' } }],
  },
  {
    name: 'Olmesartan', genericName: 'Olmesartan Medoxomil', categories: ['antihypertensives'],
    aliases: ['Benicar', 'Olmetec'],
    instructions: ARB_INSTRUCTIONS + ' Report long-lasting diarrhoea with weight loss.', renal: ARB_RENAL,
    routes: [{ route: 'oral', options: ['10 mg', '20 mg', '40 mg'], adult: { dose: '20 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '40 mg' } }],
  },
  {
    name: 'Sacubitril-Valsartan', genericName: 'Sacubitril/Valsartan', categories: ['antihypertensives'],
    aliases: ['Entresto', 'Sacubitril/Valsartan'],
    instructions: 'Take twice a day with or without food. Do not take with an ACE inhibitor (stop the ACE inhibitor 36 hours before the first dose). Stop and get help at once for swelling of the face or tongue. Not in pregnancy.',
    renal: 'eGFR under 30: start 24/26 mg twice daily.', elderly: 'Start low.', hepatic: 'Avoid in severe liver disease.',
    routes: [{ route: 'oral', options: ['24/26 mg', '49/51 mg', '97/103 mg'], adult: { dose: '49/51 mg', frequency: '12 hourly', duration: 'Ongoing', note: 'Heart failure with reduced ejection fraction only; double every 2–4 weeks to 97/103 mg twice daily.' } }],
  },

  // ── Beta-blockers ────────────────────────────────────────────────────────
  {
    name: 'Atenolol', genericName: 'Atenolol', categories: ['antihypertensives'],
    aliases: ['Tenormin'],
    instructions: BB_INSTRUCTIONS, renal: 'eGFR 15–35: max 50 mg a day; under 15: max 25 mg a day (or 50 mg on alternate days).', elderly: 'Start low.',
    routes: [{ route: 'oral', options: ['25 mg', '50 mg', '100 mg'], adult: { dose: '50 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '100 mg' } }],
  },
  {
    name: 'Metoprolol', genericName: 'Metoprolol Tartrate', categories: ['antihypertensives'],
    aliases: ['Lopressor', 'Betaloc', 'Metoprolol Succinate'],
    instructions: BB_INSTRUCTIONS + ' Take with or just after food.', hepatic: 'Reduce the dose in severe liver disease.',
    routes: [
      { route: 'oral', options: ['25 mg', '50 mg', '100 mg'], frequencies: ['12 hourly', 'Once daily'], adult: { dose: '50 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '400 mg' } },
      { route: 'intravenous', adult: { dose: '5 mg', frequency: 'Once only', duration: '1 day', maxDaily: '15 mg', note: 'Arrhythmia: up to 5 mg at 1–2 mg a minute, repeated after 5 minutes to max 10–15 mg, with ECG monitoring.' }, instructions: 'Slow IV injection with ECG and blood pressure monitoring.' },
    ],
  },
  {
    name: 'Bisoprolol', genericName: 'Bisoprolol Fumarate', categories: ['antihypertensives'],
    aliases: ['Concor', 'Cardicor'],
    instructions: BB_INSTRUCTIONS + ' Take in the morning.', renal: 'Max 10 mg a day if eGFR is under 20.', hepatic: 'Max 10 mg a day in severe liver disease.',
    routes: [{ route: 'oral', options: ['1.25 mg', '2.5 mg', '5 mg', '10 mg'], adult: { dose: '5 mg', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '20 mg', note: 'Heart failure: start 1.25 mg, increase slowly to max 10 mg.' } }],
  },
  {
    name: 'Carvedilol', genericName: 'Carvedilol', categories: ['antihypertensives'],
    instructions: BB_INSTRUCTIONS + ' Take with food (less dizziness).', elderly: 'Start at 12.5 mg once daily for hypertension.',
    routes: [{ route: 'oral', options: ['3.125 mg', '6.25 mg', '12.5 mg', '25 mg'], frequencies: ['12 hourly', 'Once daily'], adult: { dose: '3.125 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '100 mg', note: 'Heart failure: double every 2 weeks to 25 mg twice daily (50 mg twice daily if over 85 kg). Hypertension: 12.5–25 mg once daily.' } }],
  },
  {
    name: 'Propranolol', genericName: 'Propranolol Hydrochloride', categories: ['antihypertensives'],
    aliases: ['Inderal'],
    instructions: BB_INSTRUCTIONS, hepatic: 'Start low in liver disease (portal hypertension: specialist).',
    routes: [
      {
        route: 'oral', options: ['10 mg', '40 mg', '80 mg', '160 mg MR'], frequencies: ['12 hourly', '8 hourly', 'Once daily'],
        adult: { dose: '40 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '320 mg', note: 'Anxiety / tremor: 10–40 mg 8 hourly; migraine prophylaxis 40 mg 8 hourly.' },
        // Owner confirmed 21 Dec 2026: BNFc infantile haemangioma: 1 mg/kg/day in 2 doses, after 1 week 2 mg/kg/day, after another week 3 mg/kg/day maintenance; the starting step is suggested.
        child: {
          weight: { unit: 'mg', perKgPerDay: 1, maxPerKgPerDay: 3, maxPerDose: 40, round: 0.5 },
          frequency: '12 hourly', duration: '6 months', minAgeMonths: 1,
          avoidReason: 'Infantile haemangioma: start from 5 weeks of age, under specialist supervision.',
          note: 'Infantile haemangioma: give with or just after a feed; withhold if the baby is not feeding or vomiting (risk of low sugar). Increase weekly to 3 mg/kg/day.',
        },
      },
      { route: 'intravenous', adult: { dose: '1 mg', frequency: 'Once only', duration: '1 day', maxDaily: '10 mg', note: 'Arrhythmia / thyrotoxic crisis: 1 mg over 1 minute, repeated every 2 minutes to max 10 mg, with ECG monitoring.' }, instructions: 'Slow IV injection with ECG and blood pressure monitoring; atropine at hand.' },
    ],
  },
  {
    name: 'Labetalol', genericName: 'Labetalol Hydrochloride', categories: ['antihypertensives'],
    aliases: ['Trandate'],
    instructions: 'Take with food. Can cause dizziness on standing: get up slowly. Do not stop suddenly. Scalp tingling is common at first.',
    hepatic: 'Avoid in liver disease (rare liver injury).', elderly: 'Start low.',
    routes: [
      { route: 'oral', options: ['100 mg', '200 mg', '400 mg'], frequencies: ['12 hourly', '8 hourly'], adult: { dose: '100 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '2.4 g', note: 'Hypertension in pregnancy: 100–200 mg 12 hourly, increased as needed (8 hourly).' } },
      {
        route: 'intravenous', options: ['20 mg', '40 mg', '50 mg', '80 mg'],
        adult: { dose: '20 mg', frequency: 'Once only', duration: '1 day', maxDaily: '300 mg', note: 'Severe hypertension / pre-eclampsia: 20 mg over 2 minutes, then 40 mg, then 80 mg every 10 minutes to a total of 300 mg; or infusion 20 mg/hour, doubled every 30 minutes (max 160 mg/hour).' },
        instructions: 'Patient lying down (left side in pregnancy); blood pressure and pulse every 5–10 minutes.',
      },
    ],
  },

  // ── Diuretics ────────────────────────────────────────────────────────────
  {
    name: 'Hydrochlorothiazide', genericName: 'Hydrochlorothiazide', categories: ['antihypertensives'],
    instructions: DIURETIC_INSTRUCTIONS + ' Can raise blood sugar and uric acid (gout).', renal: 'Ineffective if eGFR is under 30; avoid.', elderly: 'Start at 12.5 mg; watch sodium.',
    routes: [{ route: 'oral', options: ['12.5 mg', '25 mg', '50 mg'], adult: { dose: '25 mg', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '50 mg' } }],
  },
  {
    name: 'Bendroflumethiazide', genericName: 'Bendroflumethiazide', categories: ['antihypertensives'],
    aliases: ['Bendrofluazide'],
    instructions: DIURETIC_INSTRUCTIONS + ' Can raise blood sugar and uric acid (gout).', renal: 'Ineffective if eGFR is under 30; avoid.', elderly: 'Watch sodium and potassium.',
    routes: [{ route: 'oral', options: ['2.5 mg', '5 mg'], adult: { dose: '2.5 mg', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '5 mg' } }],
  },
  {
    name: 'Chlortalidone', genericName: 'Chlortalidone', categories: ['antihypertensives'],
    aliases: ['Chlorthalidone', 'Hygroton'],
    instructions: DIURETIC_INSTRUCTIONS, renal: 'Ineffective if eGFR is under 30; avoid.', elderly: 'Start at 12.5 mg; watch sodium.',
    routes: [{ route: 'oral', options: ['12.5 mg', '25 mg', '50 mg'], adult: { dose: '25 mg', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '50 mg' } }],
  },
  {
    name: 'Indapamide', genericName: 'Indapamide', categories: ['antihypertensives'],
    aliases: ['Natrilix'],
    instructions: DIURETIC_INSTRUCTIONS + ' Swallow the slow-release tablet whole.', renal: 'Avoid if eGFR is under 30.', elderly: 'Watch sodium and potassium.',
    routes: [{ route: 'oral', options: ['1.5 mg MR', '2.5 mg'], adult: { dose: '2.5 mg', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '2.5 mg', note: 'Or 1.5 mg modified-release once daily.' } }],
  },
  {
    name: 'Furosemide', genericName: 'Furosemide', categories: ['antihypertensives'],
    aliases: ['Frusemide', 'Lasix'],
    instructions: DIURETIC_INSTRUCTIONS + ' Weigh yourself daily if you have heart failure; report a gain of 2 kg in 3 days.',
    renal: 'Larger doses are needed when eGFR is low; avoid in anuria. High IV doses: infuse no faster than 4 mg a minute (ear damage).', elderly: 'Start at 20 mg; watch for dehydration and falls.',
    routes: [
      {
        route: 'oral', options: ['20 mg', '40 mg', '80 mg', '500 mg'], frequencies: ['In the morning', '12 hourly'],
        adult: { dose: '40 mg', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '600 mg', note: 'Oedema 20–40 mg; resistant oedema 80–120 mg. Give a second dose no later than 2 pm.' },
        child: { weight: { unit: 'mg', perKg: 1, maxPerDose: 40, maxPerKgPerDay: 4, maxPerDay: 80, round: 2.5 }, frequency: '12 hourly', duration: 'Ongoing' },
      },
      {
        route: 'intravenous', options: ['20 mg', '40 mg', '80 mg', '250 mg'], frequencies: ['Once daily', '12 hourly', 'Once only'],
        adult: { dose: '40 mg', frequency: 'Once daily', duration: '3 days', maxDaily: '1.5 g', note: 'Acute pulmonary oedema: 40–80 mg slow IV. Doses above 120 mg as an infusion at no more than 4 mg a minute.' },
        // Owner confirmed 21 Dec 2026: BNFc IV 1 month–11 years 0.5–1 mg/kg repeated 8 hourly as needed (max 2 mg/kg, max 40 mg a dose); the 1 mg/kg step is used.
        child: { weight: { unit: 'mg', perKg: 1, maxPerDose: 40, maxPerKgPerDay: 6, round: 1 }, frequency: '12 hourly' },
        instructions: 'Slow IV injection over 1–2 minutes (no faster than 4 mg a minute). Monitor urine output and potassium.',
      },
      { route: 'intramuscular', adult: { dose: '20 mg', frequency: 'Once only', duration: '1 day', maxDaily: '80 mg', note: 'Only when oral and IV routes are not possible.' } },
    ],
  },
  {
    name: 'Bumetanide', genericName: 'Bumetanide', categories: ['antihypertensives'],
    aliases: ['Burinex'],
    instructions: DIURETIC_INSTRUCTIONS, renal: 'Larger doses may be needed when eGFR is low.', elderly: 'Start at 0.5 mg.',
    routes: [{ route: 'oral', options: ['1 mg', '5 mg'], adult: { dose: '1 mg', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '5 mg', note: '1 mg bumetanide ≈ 40 mg furosemide.' } }],
  },
  {
    name: 'Spironolactone', genericName: 'Spironolactone', categories: ['antihypertensives'],
    aliases: ['Aldactone'],
    instructions: 'Take with food, once a day in the morning. Avoid potassium supplements and salt substitutes. Can cause breast tenderness or enlargement. Blood tests for potassium and kidneys after starting.',
    renal: 'Avoid if eGFR is under 30 or potassium is over 5.0 mmol/L; check potassium closely if under 45.', elderly: 'Start at 25 mg; watch potassium.',
    routes: [{
      route: 'oral', options: ['25 mg', '50 mg', '100 mg'], frequencies: ['In the morning', 'Once daily', '12 hourly'],
      adult: { dose: '25 mg', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '400 mg', note: 'Heart failure 25–50 mg; resistant hypertension 25–50 mg; ascites 100–400 mg.' },
      // Owner confirmed 21 Dec 2026: BNFc oedema 1–3 mg/kg/day in 1–2 doses; the 1 mg/kg/day starting dose is used.
      child: { weight: { unit: 'mg', perKgPerDay: 1, maxPerKgPerDay: 3, maxPerDay: 100, round: 6.25 }, frequency: 'Once daily', duration: 'Ongoing', note: 'Children: oedema / heart failure, specialist.' },
    }],
  },
  {
    name: 'Amiloride', genericName: 'Amiloride Hydrochloride', categories: ['antihypertensives'],
    aliases: ['Co-amilozide', 'Moduretic'],
    instructions: 'Take in the morning. Avoid potassium supplements and salt substitutes. Blood tests for potassium and kidneys.',
    renal: 'Avoid if eGFR is under 30 (high potassium).', elderly: 'Watch potassium.',
    routes: [{ route: 'oral', options: ['5 mg', '10 mg'], adult: { dose: '5 mg', frequency: 'In the morning', duration: 'Ongoing', maxDaily: '20 mg' } }],
  },

  // ── Other antihypertensives ──────────────────────────────────────────────
  {
    name: 'Methyldopa', genericName: 'Methyldopa', categories: ['antihypertensives'],
    aliases: ['Aldomet'],
    instructions: 'Can cause drowsiness at first: do not drive until you know how it affects you. Do not stop suddenly. Urine may darken on standing. Tell your doctor about fever, yellow eyes or unusual tiredness.',
    renal: 'Start at a lower dose; lengthen the interval if eGFR is under 30.', elderly: 'Max 2 g a day; watch for sedation and low mood.', hepatic: 'Avoid in active liver disease.',
    routes: [{ route: 'oral', options: ['250 mg', '500 mg'], frequencies: ['8 hourly', '12 hourly'], adult: { dose: '250 mg', frequency: '8 hourly', duration: 'Ongoing', maxDaily: '3 g', note: 'First line in hypertension in pregnancy (Nigeria STG): 250 mg 8–12 hourly, increased every 2 days. Switch within 2 days after delivery (risk of depression).' } }],
  },
  {
    name: 'Hydralazine', genericName: 'Hydralazine Hydrochloride', categories: ['antihypertensives'],
    aliases: ['Apresoline'],
    instructions: 'Take with food. Headache and a fast heart beat are common at first. Report joint pains, rash or fever (lupus-like reaction).',
    renal: 'Reduce the dose if eGFR is under 30.', hepatic: 'Reduce the dose in liver disease.',
    routes: [
      { route: 'oral', options: ['25 mg', '50 mg'], frequencies: ['12 hourly', '8 hourly', '6 hourly'], adult: { dose: '25 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '300 mg', note: 'Hypertension: max 50 mg 12 hourly; heart failure (with a nitrate): up to 75 mg 6 hourly.' } },
      {
        route: 'intravenous', options: ['5 mg', '10 mg'],
        adult: { dose: '5 mg', frequency: 'Once only', duration: '1 day', maxDaily: '20 mg', note: 'Severe hypertension in pregnancy: 5 mg slow IV, repeated every 20–30 minutes to max 20 mg; or infusion 200–300 micrograms a minute.' },
        instructions: 'Slow IV injection over several minutes; blood pressure every 5–10 minutes; fetal heart monitored in pregnancy.',
      },
    ],
  },
  {
    name: 'Doxazosin', genericName: 'Doxazosin Mesilate', categories: ['antihypertensives'],
    aliases: ['Cardura'],
    instructions: 'Take the first dose at bedtime (can cause faintness). Get up slowly from lying or sitting. Tell the eye surgeon before cataract surgery.',
    elderly: 'Watch for dizziness and falls.',
    routes: [{ route: 'oral', options: ['1 mg', '2 mg', '4 mg'], adult: { dose: '1 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '16 mg', note: 'Increase after 1–2 weeks to 2–4 mg; benign prostatic hyperplasia max 8 mg.' } }],
  },

  // ── Anti-anginal, heart failure, arrhythmia, lipids ──────────────────────
  {
    name: 'Glyceryl Trinitrate', genericName: 'Glyceryl Trinitrate', categories: ['antihypertensives'],
    aliases: ['GTN', 'Nitroglycerin', 'Glyceryl Trinitrate Spray'],
    instructions: 'Sit down before using. Spray or place one tablet under the tongue. If the pain is not gone after 5 minutes, take a second dose; if still there 5 minutes later, call for emergency help. Headache and flushing are common. Do not take with sildenafil or tadalafil. Tablets lose strength 8 weeks after opening.',
    routes: [{ route: 'sublingual', options: ['400 micrograms (1 spray)', '500 micrograms (tablet)'], frequencies: ['PRN', 'Once only'], adult: { dose: '400 micrograms', frequency: 'PRN', duration: 'Ongoing', note: 'Angina: 1–2 sprays (or one 500 microgram tablet) under the tongue; repeat after 5 minutes if needed.' } }],
  },
  {
    name: 'Isosorbide Mononitrate', genericName: 'Isosorbide Mononitrate', categories: ['antihypertensives'],
    aliases: ['ISMN', 'Imdur', 'Elantan'],
    instructions: 'Take the second dose in the early afternoon (8 am and 2 pm), so there is a nitrate-free period overnight. Headache is common at first. Do not take with sildenafil or tadalafil. Swallow slow-release tablets whole in the morning.',
    routes: [{ route: 'oral', options: ['10 mg', '20 mg', '60 mg MR'], frequencies: ['12 hourly', 'In the morning'], adult: { dose: '20 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '120 mg', note: 'Doses at 8 am and 2 pm (asymmetric). Modified-release 60 mg each morning.' } }],
  },
  {
    name: 'Isosorbide Dinitrate', genericName: 'Isosorbide Dinitrate', categories: ['antihypertensives'],
    aliases: ['Isordil'],
    instructions: 'Leave a nitrate-free period overnight (last dose by early evening). Headache is common at first. Do not take with sildenafil or tadalafil.',
    routes: [
      { route: 'oral', options: ['10 mg', '20 mg', '30 mg'], frequencies: ['8 hourly', '12 hourly'], adult: { dose: '10 mg', frequency: '8 hourly', duration: 'Ongoing', maxDaily: '240 mg', note: 'Heart failure with hydralazine: 20–40 mg 8 hourly.' } },
      { route: 'sublingual', options: ['5 mg'], adult: { dose: '5 mg', frequency: 'PRN', duration: 'Ongoing', note: 'Angina attack: 5 mg under the tongue.' }, instructions: 'Sit down and let the tablet dissolve under the tongue. Get emergency help if pain lasts more than 15 minutes.' },
    ],
  },
  {
    name: 'Digoxin', genericName: 'Digoxin', categories: ['antihypertensives'],
    aliases: ['Lanoxin'],
    instructions: 'Take once a day at the same time. Report sickness, loss of appetite, blurred or yellow vision, confusion or a slow pulse (signs of too much). Keep to the same brand.',
    renal: 'Reduce the dose (62.5–125 micrograms a day) if eGFR is under 50; check levels.', elderly: '62.5–125 micrograms a day.',
    routes: [
      { route: 'oral', options: ['62.5 micrograms', '125 micrograms', '250 micrograms'], adult: { dose: '125 micrograms', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '250 micrograms', note: 'Rapid AF control: 0.75–1.5 mg in divided doses over 24 hours (loading), then 125–250 micrograms daily. Check potassium.' } },
      { route: 'intravenous', adult: { dose: '500 micrograms', frequency: 'Once only', duration: '1 day', maxDaily: '1 mg', note: 'Emergency loading: 0.75–1 mg infused over at least 2 hours (in divided doses), with ECG monitoring.' }, instructions: 'Infuse over at least 2 hours; ECG monitoring.' },
    ],
  },
  {
    name: 'Amiodarone', genericName: 'Amiodarone Hydrochloride', categories: ['antihypertensives'],
    aliases: ['Cordarone'],
    instructions: 'Protect your skin from the sun (it causes sunburn and a blue-grey skin colour). Report breathlessness, cough, visual change or tiredness. Blood tests for thyroid and liver every 6 months. Interacts with warfarin, digoxin and many other medicines.',
    elderly: 'Watch for slow heart rate and thyroid problems.', hepatic: 'Avoid in severe liver disease.',
    routes: [
      { route: 'oral', options: ['100 mg', '200 mg'], frequencies: ['8 hourly', '12 hourly', 'Once daily'], adult: { dose: '200 mg', frequency: '8 hourly', duration: '7 days', maxDaily: '600 mg', note: 'Loading: 200 mg 8 hourly for 1 week, 12 hourly for 1 week, then 200 mg once daily (or less).' } },
      { route: 'intravenous', adult: { dose: '300 mg', frequency: 'Once only', duration: '1 day', maxDaily: '1.2 g', note: '300 mg in 5% glucose over 20–60 minutes, then up to 900 mg over 24 hours. Cardiac arrest (shock-refractory VF/VT): 300 mg bolus.' }, instructions: 'In 5% glucose only, through a central line if possible (phlebitis); ECG monitoring.' },
    ],
  },
  {
    name: 'Atorvastatin', genericName: 'Atorvastatin', categories: ['antihypertensives'],
    aliases: ['Lipitor'],
    instructions: STATIN_INSTRUCTIONS, hepatic: 'Avoid in active liver disease; check liver tests before and at 3 and 12 months.',
    routes: [{ route: 'oral', options: ['10 mg', '20 mg', '40 mg', '80 mg'], adult: { dose: '20 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '80 mg', note: 'Primary prevention 20 mg; established cardiovascular disease 80 mg.' } }],
  },
  {
    name: 'Simvastatin', genericName: 'Simvastatin', categories: ['antihypertensives'],
    aliases: ['Zocor'],
    instructions: 'Take at night. ' + STATIN_INSTRUCTIONS + ' Many interactions (clarithromycin, fluconazole, amlodipine): check before adding a medicine.',
    renal: 'eGFR under 30: start at 10 mg.', hepatic: 'Avoid in active liver disease.',
    routes: [{ route: 'oral', options: ['10 mg', '20 mg', '40 mg'], adult: { dose: '40 mg', frequency: 'At night', duration: 'Ongoing', maxDaily: '80 mg', note: '80 mg only rarely (myopathy risk); max 20 mg with amlodipine.' } }],
  },
  {
    name: 'Rosuvastatin', genericName: 'Rosuvastatin', categories: ['antihypertensives'],
    aliases: ['Crestor'],
    instructions: STATIN_INSTRUCTIONS,
    renal: 'eGFR 30–60: start 5 mg, max 20 mg; avoid if under 30.', hepatic: 'Avoid in active liver disease.',
    routes: [{ route: 'oral', options: ['5 mg', '10 mg', '20 mg', '40 mg'], adult: { dose: '10 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '40 mg' } }],
  },

  // ── Anticoagulants ───────────────────────────────────────────────────────
  {
    name: 'Enoxaparin', genericName: 'Enoxaparin Sodium', categories: ['anticoagulants'],
    aliases: ['Clexane', 'Lovenox'],
    instructions: 'Injected under the skin of the tummy, alternating sides. Do not expel the air bubble or rub the site afterwards. Bruising at the site is common. Report bleeding, black stools or unusual bruising.',
    renal: 'eGFR under 30: prophylaxis 20 mg once daily; treatment 1 mg/kg once daily.', elderly: 'Check kidney function first.',
    maxDaily: 'Prophylaxis 40 mg; treatment 1.5 mg/kg (or 1 mg/kg twice) a day',
    routes: [{
      route: 'subcutaneous', options: ['20 mg', '40 mg', '60 mg', '80 mg', '100 mg', '1 mg/kg', '1.5 mg/kg'], frequencies: ['Once daily', '12 hourly'],
      // Prophylaxis (the usual surgical use) is the default suggestion; treatment (1.5 mg/kg once daily) is chosen deliberately from the doses.
      adult: { dose: '40 mg', frequency: 'Once daily', duration: '7 days', note: 'VTE prophylaxis 40 mg once daily (start 12 hours before or 6–12 hours after surgery). Treatment of DVT/PE: 1.5 mg/kg once daily (or 1 mg/kg 12 hourly); check platelets.' },
      // Owner confirmed 21 Dec 2026: BNFc prophylaxis 2 months–17 years 500 micrograms/kg 12 hourly (max 40 mg a dose); used here.
      child: { weight: { unit: 'mg', perKg: 0.5, maxPerDose: 40, round: 1 }, frequency: '12 hourly', minAgeMonths: 2, avoidReason: 'Under 2 months: neonatal / specialist dosing (750 micrograms/kg).', note: 'Prophylaxis dose. Treatment: 1 mg/kg 12 hourly, monitored with anti-Xa.' },
    }],
  },
  {
    name: 'Heparin', genericName: 'Unfractionated Heparin', categories: ['anticoagulants'],
    aliases: ['Heparin Sodium', 'Unfractionated Heparin'],
    instructions: 'Report bleeding, black stools or unusual bruising. Platelet count checked if on it more than 4 days.',
    renal: 'Preferred over enoxaparin if eGFR is under 30.', maxDaily: 'Titrate to APTT',
    routes: [
      { route: 'subcutaneous', options: ['5000 units'], frequencies: ['12 hourly', '8 hourly'], adult: { dose: '5000 units', frequency: '12 hourly', duration: '7 days', note: 'VTE prophylaxis 5000 units 8–12 hourly.' }, instructions: 'Injected under the skin of the tummy; do not rub the site.' },
      {
        route: 'intravenous', options: ['5000 units', '80 units/kg'],
        adult: { dose: '5000 units', frequency: 'Once only', duration: '1 day', weight: { unit: 'units', perKg: 80, maxPerDose: 10000, round: 500 }, note: 'Loading dose (80 units/kg, or 5000 units), then infusion 18 units/kg/hour adjusted to APTT (ratio 1.5–2.5), checked 6 hours after each change.' },
        instructions: 'Loading dose by slow IV injection, then continuous infusion by pump; APTT 6 hours after starting and after each change.',
      },
    ],
  },
  {
    name: 'Fondaparinux', genericName: 'Fondaparinux Sodium', categories: ['anticoagulants'],
    aliases: ['Arixtra'],
    instructions: 'Injected under the skin of the tummy once a day. Report bleeding or unusual bruising.',
    renal: 'Prophylaxis: eGFR 20–50 1.5 mg once daily; avoid if under 20.', elderly: 'Check kidney function first.',
    routes: [{ route: 'subcutaneous', options: ['2.5 mg', '5 mg', '7.5 mg', '10 mg'], adult: { dose: '2.5 mg', frequency: 'Once daily', duration: '7 days', maxDaily: '10 mg', note: 'Prophylaxis 2.5 mg starting 6 hours after surgery. Treatment by weight: under 50 kg 5 mg, 50–100 kg 7.5 mg, over 100 kg 10 mg.' } }],
  },
  {
    name: 'Warfarin', genericName: 'Warfarin Sodium', categories: ['anticoagulants'],
    aliases: ['Coumadin', 'Marevan'],
    instructions: 'Take once a day at the same time (usually 6 pm), exactly the dose in your anticoagulant book; the colour of the tablet shows its strength. Keep every INR blood test. Report bleeding gums, nosebleeds, blood in urine, black stools or bad bruising. Do not take aspirin, ibuprofen, diclofenac or herbal remedies unless your doctor agrees. Many antibiotics and antimalarials change the effect: tell every doctor, dentist and pharmacist. Keep the amount of green leafy vegetables steady; limit alcohol. Not in pregnancy.',
    hepatic: 'Avoid in severe liver disease (INR already raised).', elderly: 'Lower loading doses; INR checked closely.',
    maxDaily: 'Titrate to INR',
    routes: [{
      route: 'oral', options: ['1 mg', '3 mg', '5 mg'],
      adult: { dose: '5 mg', frequency: 'Once daily', duration: 'Ongoing', note: 'Start 5–10 mg on day 1 (lower if elderly, under 50 kg, liver disease or heart failure); then by INR. Target INR 2.5 for most; 3.5 for mechanical mitral valves.' },
    }],
  },
  {
    name: 'Rivaroxaban', genericName: 'Rivaroxaban', categories: ['anticoagulants'],
    aliases: ['Xarelto'],
    instructions: 'The 15 mg and 20 mg tablets must be taken with food. ' + DOAC_INSTRUCTIONS,
    renal: 'eGFR 15–49: AF 15 mg once daily; avoid if under 15.', hepatic: 'Avoid in liver disease with coagulopathy.',
    routes: [{ route: 'oral', options: ['2.5 mg', '10 mg', '15 mg', '20 mg'], frequencies: ['Once daily', '12 hourly'], adult: { dose: '20 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '30 mg', note: 'AF 20 mg once daily. DVT/PE: 15 mg 12 hourly for 21 days, then 20 mg once daily. Post-op prophylaxis (hip/knee) 10 mg once daily.' } }],
  },
  {
    name: 'Apixaban', genericName: 'Apixaban', categories: ['anticoagulants'],
    aliases: ['Eliquis'],
    instructions: DOAC_INSTRUCTIONS,
    renal: 'AF: 2.5 mg 12 hourly if eGFR 15–29 (or two of: age 80+, weight 60 kg or less, creatinine 133 µmol/L or more); avoid if under 15.', elderly: 'See the dose-reduction criteria.',
    routes: [{ route: 'oral', options: ['2.5 mg', '5 mg', '10 mg'], adult: { dose: '5 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '20 mg', note: 'AF 5 mg 12 hourly. DVT/PE: 10 mg 12 hourly for 7 days, then 5 mg 12 hourly. Post-op prophylaxis 2.5 mg 12 hourly.' } }],
  },
  {
    name: 'Dabigatran', genericName: 'Dabigatran Etexilate', categories: ['anticoagulants'],
    aliases: ['Pradaxa'],
    instructions: 'Swallow the capsule whole with water; do not open it. Keep capsules in the original pack. ' + DOAC_INSTRUCTIONS,
    renal: 'eGFR 30–50: consider 110 mg 12 hourly; avoid if under 30.', elderly: '80 and over: 110 mg 12 hourly.',
    routes: [{ route: 'oral', options: ['75 mg', '110 mg', '150 mg'], adult: { dose: '150 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '300 mg' } }],
  },
  {
    name: 'Edoxaban', genericName: 'Edoxaban', categories: ['anticoagulants'],
    aliases: ['Lixiana'],
    instructions: DOAC_INSTRUCTIONS,
    renal: 'eGFR 15–50: 30 mg once daily; avoid if under 15.', elderly: 'Weight 60 kg or less: 30 mg once daily.',
    routes: [{ route: 'oral', options: ['30 mg', '60 mg'], adult: { dose: '60 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '60 mg', note: 'DVT/PE: after at least 5 days of heparin.' } }],
  },

  // ── Antiplatelets ────────────────────────────────────────────────────────
  {
    name: 'Clopidogrel', genericName: 'Clopidogrel', categories: ['anticoagulants'],
    aliases: ['Plavix'],
    instructions: 'Take once a day, with or without food. Do not stop without asking your doctor (surgeons usually stop it 7 days before an operation). Report bleeding or black stools. Tell dentists you take it.',
    hepatic: 'Avoid in severe liver disease.',
    routes: [{ route: 'oral', options: ['75 mg', '300 mg', '600 mg'], frequencies: ['Once daily', 'Once only'], adult: { dose: '75 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '600 mg', note: 'Acute coronary syndrome: 300 mg loading dose (600 mg before PCI), then 75 mg daily.' } }],
  },
  {
    name: 'Ticagrelor', genericName: 'Ticagrelor', categories: ['anticoagulants'],
    aliases: ['Brilinta', 'Brilique'],
    instructions: 'Take twice a day, with or without food. Breathlessness is common and usually settles. Do not stop without asking your doctor. Report bleeding.',
    hepatic: 'Avoid in severe liver disease.',
    routes: [{ route: 'oral', options: ['60 mg', '90 mg', '180 mg'], adult: { dose: '90 mg', frequency: '12 hourly', duration: '12 months', maxDaily: '180 mg', note: 'Loading 180 mg, then 90 mg 12 hourly with aspirin 75 mg.' } }],
  },
  {
    name: 'Dipyridamole', genericName: 'Dipyridamole', categories: ['anticoagulants'],
    aliases: ['Persantin'],
    instructions: 'Take with or before food. Headache is common at first. Swallow modified-release capsules whole; discard 6 weeks after opening the bottle.',
    routes: [{ route: 'oral', options: ['25 mg', '100 mg', '200 mg MR'], frequencies: ['12 hourly', '8 hourly'], adult: { dose: '200 mg MR', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '600 mg', note: 'Standard tablets 300–600 mg a day in 3–4 doses.' } }],
  },
  {
    name: 'Protamine Sulphate', genericName: 'Protamine Sulfate', categories: ['anticoagulants', 'others'],
    aliases: ['Protamine', 'Protamine Sulfate'],
    instructions: 'Given by slow IV injection in hospital to reverse heparin; may cause flushing or a fall in blood pressure.',
    routes: [{ route: 'intravenous', options: ['10 mg', '25 mg', '50 mg'], adult: { dose: '25 mg', frequency: 'Once only', duration: '1 day', maxDaily: '50 mg', note: '1 mg per 100 units of heparin given in the last 15 minutes (less if longer ago); max 50 mg a dose. Only partly reverses enoxaparin (1 mg per 1 mg enoxaparin).' } }],
  },
  // ── Batch 1 (Dec 2026): from the formulary's medicines with no dosing. Owner review: docs/dosing-review/batch-1.md
  {
    name: 'Dalteparin', genericName: 'Dalteparin Sodium', categories: ['anticoagulants'],
    aliases: ['Fragmin'],
    instructions: 'Injected under the skin of the tummy, alternating sides. Do not expel the air bubble or rub the site afterwards. Bruising at the site is common. Report bleeding, black stools or unusual bruising.',
    renal: 'eGFR under 30: check anti-Xa levels and reduce the dose if needed (or use unfractionated heparin).', elderly: 'Check kidney function first.',
    routes: [{
      // Surgical VTE prophylaxis is the default; treatment (200 units/kg once daily) is chosen deliberately.
      route: 'subcutaneous', options: ['2500 units', '5000 units'], frequencies: ['Once daily'],
      adult: { dose: '5000 units', frequency: 'Once daily', duration: '7 days', note: 'VTE prophylaxis: 5000 units once daily is the standard prophylactic dose (NICE NG89); moderate risk 2500 units 1–2 hours before surgery, then once daily; high risk 5000 units the evening before surgery, then every evening. Treatment of DVT/PE: 200 units/kg once daily (max 18,000 units); check platelets.' },
    }],
  },
  {
    name: 'Tinzaparin', genericName: 'Tinzaparin Sodium', categories: ['anticoagulants'],
    aliases: ['Innohep'],
    instructions: 'Injected under the skin of the tummy, alternating sides. Do not expel the air bubble or rub the site afterwards. Bruising at the site is common. Report bleeding, black stools or unusual bruising.',
    // Owner confirmed 21 Dec 2026: renal wording (conservative, 7 Dec: caution under eGFR 30 with anti-Xa monitoring).
    renal: 'eGFR under 30: use with caution and monitor anti-Xa levels.', elderly: 'Check kidney function first.',
    routes: [{
      route: 'subcutaneous', options: ['3500 units', '4500 units'], frequencies: ['Once daily'],
      adult: { dose: '3500 units', frequency: 'Once daily', duration: '7 days', note: 'VTE prophylaxis, general surgery: 3500 units 2 hours before surgery, then once daily. High risk (e.g. orthopaedic): 50 units/kg 12 hours before surgery, then once daily. Treatment of DVT/PE: 175 units/kg once daily.' },
    }],
  },
  {
    name: 'Prasugrel', genericName: 'Prasugrel', categories: ['anticoagulants'],
    aliases: ['Efient', 'Effient'],
    instructions: 'Take once a day with aspirin, with or without food. Do not stop without asking your cardiologist (surgeons usually stop it 7 days before an operation, agreed with the cardiologist). Report bleeding or black stools.',
    hepatic: 'Avoid in severe liver disease.',
    elderly: '75 years and over: usually not recommended; if used, 5 mg once daily.',
    routes: [{
      route: 'oral', options: ['5 mg', '10 mg', '60 mg'], frequencies: ['Once daily', 'Once only'],
      adult: { dose: '10 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '60 mg', weightBands: [{ minKg: 0, maxKg: 60, dose: '5 mg' }], note: 'Acute coronary syndrome with PCI: 60 mg loading dose, then 10 mg once daily (5 mg if under 60 kg or 75 years and over). Not after a stroke or TIA.' },
    }],
  },
  {
    name: 'Nebivolol', genericName: 'Nebivolol', categories: ['antihypertensives'],
    aliases: ['Nebilet', 'Bystolic'],
    instructions: BB_INSTRUCTIONS,
    renal: 'Start at 2.5 mg once daily.', elderly: 'Start at 2.5 mg once daily.', hepatic: 'Avoid.',
    routes: [{ route: 'oral', options: ['2.5 mg', '5 mg', '10 mg'], adult: { dose: '5 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '10 mg', note: 'Hypertension: 5 mg once daily (start 2.5 mg in older people or kidney impairment). Heart failure: start 1.25 mg, increase slowly to max 10 mg.' } }],
  },
  {
    name: 'Lercanidipine', genericName: 'Lercanidipine Hydrochloride', categories: ['antihypertensives'],
    aliases: ['Zanidip'],
    instructions: 'Take at least 15 minutes before a meal, at the same time each day. Ankle swelling, flushing and headache are common at first. Avoid grapefruit juice.',
    // Owner confirmed 21 Dec 2026: renal and hepatic wording (conservative, 7 Dec).
    renal: 'Avoid in severe kidney impairment (eGFR under 30).', hepatic: 'Avoid in severe liver disease.',
    routes: [{ route: 'oral', options: ['10 mg', '20 mg'], adult: { dose: '10 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '20 mg', note: 'Increase to 20 mg after at least 2 weeks if needed.' } }],
  },
  {
    name: 'Clonidine', genericName: 'Clonidine Hydrochloride', categories: ['antihypertensives'],
    aliases: ['Catapres'],
    instructions: 'Do not stop suddenly: blood pressure can rise dangerously; it is reduced slowly over 2–4 weeks. Causes drowsiness and a dry mouth: do not drive if affected; avoid alcohol.',
    renal: 'Use with caution; start low.', elderly: 'Start low; watch for dizziness on standing and drowsiness.',
    routes: [{
      route: 'oral', options: ['25 micrograms', '50 micrograms', '100 micrograms', '300 micrograms'], frequencies: ['8 hourly', '12 hourly'],
      adult: { dose: '50 micrograms', frequency: '8 hourly', duration: 'Ongoing', maxDaily: '1.2 mg', note: 'Hypertension: 50–100 micrograms 3 times a day, increased every 2–3 days; usual maximum 1.2 mg a day. Rarely a first choice.' },
    }],
  },
  {
    name: 'Prazosin', genericName: 'Prazosin', categories: ['antihypertensives'],
    aliases: ['Minipress', 'Hypovase'],
    instructions: 'The first dose can make you faint: take it at bedtime, lying down. Get up slowly from sitting or lying.',
    renal: 'Moderate to severe kidney impairment: start 500 micrograms once daily and increase with caution.', elderly: 'Start low; high risk of falls from low blood pressure on standing.',
    routes: [{
      route: 'oral', options: ['500 micrograms', '1 mg', '2 mg', '5 mg'], frequencies: ['12 hourly', '8 hourly'],
      adult: { dose: '500 micrograms', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '20 mg', note: 'Hypertension: 500 micrograms 2–3 times a day for 3–7 days, then 1 mg 2–3 times a day, increased gradually; max 20 mg a day. Enlarged prostate (the urology list): 500 micrograms twice daily, up to 2 mg twice daily.' },
    }],
  },
  {
    name: 'Pravastatin', genericName: 'Pravastatin Sodium', categories: ['antihypertensives'],
    aliases: ['Pravachol', 'Lipostat'],
    instructions: STATIN_INSTRUCTIONS + ' Best taken at night.',
    renal: 'Moderate to severe kidney impairment: start at 10 mg.', hepatic: 'Avoid in active liver disease.',
    routes: [{ route: 'oral', options: ['10 mg', '20 mg', '40 mg'], adult: { dose: '40 mg', frequency: 'At night', duration: 'Ongoing', maxDaily: '40 mg', note: 'High cholesterol: 10–40 mg at night. Preventing heart attack and stroke: 40 mg at night. Fewer drug interactions than simvastatin or atorvastatin.' } }],
  },
  {
    name: 'Ezetimibe', genericName: 'Ezetimibe', categories: ['antihypertensives'],
    aliases: ['Ezetrol', 'Zetia'],
    instructions: 'Take once a day, with or without food, usually alongside a statin. Report unexplained muscle pain.',
    hepatic: 'Avoid in moderate to severe liver disease.',
    routes: [{ route: 'oral', options: ['10 mg'], adult: { dose: '10 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '10 mg' } }],
  },
  // ── Batch 2 (Dec 2026): docs/dosing-review/batch-2.md ───────────────────
  {
    name: 'Eplerenone', genericName: 'Eplerenone', categories: ['antihypertensives'],
    aliases: ['Inspra'],
    instructions: 'Take once a day at the same time. Avoid potassium supplements and salt substitutes; potassium and kidney blood tests are checked before, after 1 week and regularly. Report muscle weakness or a slow pulse.',
    // Owner confirmed 21 Dec 2026: kidney wording (BNF heart failure: eGFR 30–60 start 25 mg on alternate days; avoid under 30).
    renal: 'eGFR 30–60: start 25 mg on alternate days; avoid if eGFR is under 30. Stop if potassium is over 6 mmol/L.', hepatic: 'Avoid in severe liver impairment.',
    routes: [{ route: 'oral', options: ['25 mg', '50 mg'], adult: { dose: '25 mg', frequency: 'Once daily', duration: 'Ongoing', maxDaily: '50 mg', note: 'Heart failure: 25 mg once daily, increased to 50 mg within 4 weeks if potassium allows.' } }],
  },
  {
    name: 'Nicorandil', genericName: 'Nicorandil', categories: ['antihypertensives'],
    aliases: ['Ikorel'],
    instructions: 'Take twice a day. Headache is common at first. Report any ulcer of the mouth, skin, anus, bowel or eye at once: nicorandil ulcers heal only when it is stopped. Not with sildenafil, tadalafil or similar.',
    routes: [{ route: 'oral', options: ['5 mg', '10 mg', '20 mg', '30 mg'], frequencies: ['12 hourly'], adult: { dose: '10 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '60 mg', note: 'Start 5 mg twice daily if prone to headache. Usual 10–20 mg twice daily (max 30 mg twice daily). Think of nicorandil in any wound or ulcer that will not heal.' } }],
  },
  {
    name: 'Ivabradine', genericName: 'Ivabradine', categories: ['antihypertensives'],
    aliases: ['Procoralan'],
    instructions: 'Take twice a day with meals. Brief flashes of light in the vision are common at first. Report palpitations, dizziness or a slow pulse. Avoid grapefruit juice.',
    renal: 'eGFR under 15: use with care.', elderly: '75 and over: start 2.5 mg twice daily.', hepatic: 'Avoid in severe liver impairment.',
    routes: [{ route: 'oral', options: ['2.5 mg', '5 mg', '7.5 mg'], frequencies: ['12 hourly'], adult: { dose: '5 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '15 mg', note: 'Increase to 7.5 mg twice daily if needed; reduce if the resting heart rate stays under 50.' } }],
  },
  {
    name: 'Ranolazine', genericName: 'Ranolazine', categories: ['antihypertensives'],
    aliases: ['Ranexa'],
    instructions: 'Swallow whole, twice a day, with or without food. Avoid grapefruit. Tell your doctor about dizziness, nausea or constipation.',
    // Owner confirmed 21 Dec 2026: kidney and liver wording is conservative (BNF: caution eGFR 30–80, avoid under 30; avoid moderate–severe hepatic impairment).
    renal: 'eGFR 30–80: increase slowly; avoid if eGFR is under 30.', elderly: 'Increase slowly.', hepatic: 'Avoid in moderate or severe liver impairment.',
    routes: [{ route: 'oral', options: ['375 mg', '500 mg', '750 mg'], frequencies: ['12 hourly'], adult: { dose: '375 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '1.5 g', note: 'Increase after 2–4 weeks to 500 mg, then 750 mg twice daily.' } }],
  },
  {
    name: 'Terazosin', genericName: 'Terazosin', categories: ['antihypertensives'],
    aliases: ['Hytrin'],
    instructions: 'Take the first dose at bedtime (it can make you faint); get up slowly. Dizziness on standing is common at first. Tell any eye surgeon you take it.',
    elderly: 'Falls from low blood pressure on standing.',
    routes: [{ route: 'oral', options: ['1 mg', '2 mg', '5 mg', '10 mg'], adult: { dose: '1 mg', frequency: 'At night', duration: 'Ongoing', maxDaily: '20 mg', note: 'Starting dose for both uses. High blood pressure: usually 2–10 mg once daily (max 20 mg). Benign prostatic enlargement: increase to 5–10 mg once daily (max 10 mg).' } }],
  },
  {
    name: 'Cilostazol', genericName: 'Cilostazol', categories: ['anticoagulants'],
    aliases: ['Pletal'],
    instructions: 'Take twice a day, 30 minutes before or 2 hours after breakfast and the evening meal. Headache, diarrhoea and palpitations are common; report chest pain. Tell the surgeon before any operation (it affects platelets).',
    renal: 'Avoid if eGFR is 25 or under.', hepatic: 'Avoid in moderate or severe liver impairment.',
    routes: [{ route: 'oral', options: ['50 mg', '100 mg'], adult: { dose: '100 mg', frequency: '12 hourly', duration: 'Ongoing', maxDaily: '200 mg', note: 'Intermittent claudication. 50 mg twice daily with strong CYP3A4 or CYP2C19 inhibitors. Review after 3 months: stop if no benefit.' } }],
  },
  {
    name: 'Dipyridamole-Aspirin MR', genericName: 'Dipyridamole with Aspirin', categories: ['anticoagulants'],
    aliases: ['Dipyridamole/Aspirin', 'Aggrenox', 'Asasantin Retard'],
    instructions: 'Swallow whole with food, twice a day. Headache is common at first. Keep the capsules in the original container. Tell the surgeon before any operation.',
    renal: 'Avoid in severe kidney impairment.', hepatic: 'Avoid in severe liver impairment.',
    routes: [{ route: 'oral', adult: { dose: '1 capsule (200/25 mg)', frequency: '12 hourly', duration: 'Ongoing', maxDaily: 'Max 2 capsules a day', note: 'Secondary prevention after stroke or TIA.' } }],
  },
  {
    name: 'Idarucizumab', genericName: 'Idarucizumab', categories: ['anticoagulants', 'others'],
    aliases: ['Praxbind'],
    instructions: 'Given in hospital: two 2.5 g vials one straight after the other (each as an infusion over 5–10 minutes or a bolus). Reverses dabigatran only.',
    routes: [{ route: 'intravenous', frequencies: ['Once only'], adult: { dose: '5 g', frequency: 'Once only', note: 'Dabigatran reversal for emergency surgery or life-threatening bleeding: 5 g (2 × 2.5 g). A second 5 g may be considered if bleeding recurs with prolonged clotting times.' } }],
  },
];
