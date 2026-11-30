/**
 * Internal medicine condition templates, part 1 (specialty audit batch 4a,
 * 30 Nov 2026): long-term conditions and their optimisation before surgery —
 * hypertension, diabetes (with the perioperative VRIII plan), chronic kidney
 * disease, heart failure, asthma / COPD, sickle cell disease before surgery,
 * HIV care, the anticoagulated patient, thyroid dysfunction, epilepsy and
 * chronic liver disease / hepatitis B.
 *
 * Templates read the medicine history modules and examinations
 * (clerking/modulesMedicine.ts, examinationMedicine.ts) by question id and
 * ask only their own few prefixed fields. Vital signs and comorbidities come
 * from facts.vitals / facts.comorbid. Items the owner must confirm are marked
 * CHECK and listed in the audit report.
 */
import type { ConditionContext, ConditionTemplate, TemplateLine } from './types';
import { comp, counselAll, CX, exSel, followUp, FU, fuCheck, fuMeasure, inv, med, monitor, numQ, P, problem, proc, refer, sel, YNU } from './kit';

export const push = (out: TemplateLine[], l: TemplateLine | null | false | undefined) => { if (l) out.push(l); };
export const hasPmh = (c: ConditionContext, id: string) => !!c.facts.comorbid?.includes(id);
export const egfrLow = (c: ConditionContext, below: number) => c.facts.labs.egfr != null && c.facts.labs.egfr < below;

// Shared items: same id AND same name / label as elsewhere (conditionFollowUp test).
export const AKI = comp('aki', 'Acute kidney injury', 'urgent', 'first 72 h', ['Urine output under 0.5 mL/kg/h for 6 h', 'Rising creatinine / urea'], 'Fluid status, stop nephrotoxins (NSAIDs, aminoglycosides), catheter; renal referral per KDIGO');
export const CV_EVENT = comp('cardiovascular_event', 'Myocardial infarction or stroke', 'emergency', 'any time', ['Chest pain, sweating, breathlessness', 'Sudden weakness, facial droop, speech loss'], 'Emergency: ECG / CT head; ACS or stroke pathway');
export const BP_FU = fuMeasure('bp_systolic', 'Blood pressure (systolic)', 'mmHg');
export const HB_FU = fuMeasure('hb_followup', 'Haemoglobin', 'g/dL');
export const SMOKING_FU = fuCheck('smoking_status', 'Smoking', ['Never', 'Stopped', 'Still smoking']);
export const HYPO = comp('hypoglycaemia', 'Hypoglycaemia', 'emergency', 'any time on insulin / sulfonylurea, or when fasting', ['Sweating, shaking, confusion, fits', 'Capillary glucose under 4 mmol/L'], 'Hypoglycaemia protocol: oral glucose if alert, IV 10–20% glucose or glucagon if not; recheck in 15 min; find the cause');
const EGFR_FU = fuMeasure('egfr_followup', 'eGFR', 'mL/min/1.73m²');
const POTASSIUM_FU = fuMeasure('potassium_followup', 'Potassium', 'mmol/L');

// ── 1. Hypertension ──────────────────────────────────────────────────────
export const HYPERTENSION: ConditionTemplate = {
  id: 'hypertension', label: 'Hypertension — clinic and before surgery (NICE NG136)', group: 'Internal medicine', prefix: 'htn_',
  synonyms: ['hypertension', 'high blood pressure', 'HTN', 'high BP', 'blood pressure review'],
  complaintIds: ['raised_bp'],
  suggestFor: ['preop_medical', 'headache', 'kidney_disease'],
  history: {
    id: 'cond_hypertension', title: 'Hypertension — readings and risk',
    questions: [
      sel('htn_abpm', 'Out-of-clinic readings (ABPM / home average)', ['Not done', 'Average under 135/85', 'Average 135/85–149/94 (stage 1)', 'Average 150/95 or more (stage 2)', 'Unknown']),
      sel('htn_secondary', 'Clues to a secondary cause', ['None', 'Under 40 years', 'Low potassium', 'Episodes of headache, sweating, palpitations', 'Kidney disease / renal bruit', 'Snoring with daytime sleepiness', 'Resistant to 3 drugs']),
    ],
  },
  exam: {
    id: 'cond_hypertension_exam', title: 'Hypertension — target-organ damage',
    questions: [
      exSel('htn_ex_urine', 'Urine dipstick / ACR', ['Not done', 'Normal', 'Protein / blood', 'ACR 3 mg/mmol or more']),
      exSel('htn_ex_emergency', 'Signs of a hypertensive emergency', ['None', 'Papilloedema / retinal haemorrhages', 'Confusion / fits', 'Chest pain / pulmonary oedema', 'Rising creatinine'], { redFlags: ['Papilloedema / retinal haemorrhages', 'Confusion / fits', 'Chest pain / pulmonary oedema', 'Rising creatinine'] }),
    ],
  },
  classification: { name: 'Stage 1 (clinic 140/90, ABPM 135/85), stage 2 (160/100, ABPM 150/95), severe (clinic systolic 180 or diastolic 120)', source: 'NICE NG136 Hypertension in adults (2019, updated 2023); ESH 2023.' },
  sources: [
    'NICE NG136. Hypertension in adults: diagnosis and management (2019, updated 2023).',
    'Hartle A et al. The measurement of adult blood pressure and management of hypertension before elective surgery: AAGBI / BHS joint guideline. Anaesthesia 2016;71:326-337.',
    'Mancia G et al. 2023 ESH Guidelines for the management of arterial hypertension. J Hypertens 2023;41:1874-2071.',
  ],
  hardRules: () => ['Do not cancel elective surgery for a primary-care-documented BP under 160/100, or a clinic BP under 180/110 (AAGBI / BHS 2016).'],
  plan: c => {
    const L = P.conditions.hypertension;
    const sbp = c.facts.vitals?.sbp ?? c.num('pmx_bp') ?? null, dbp = c.facts.vitals?.dbp ?? c.num('pmx_bp_dia') ?? null;
    const severe = (sbp != null && sbp >= 180) || (dbp != null && dbp >= 120);
    const emergency = severe && (c.is('htn_ex_emergency', 'Papilloedema / retinal haemorrhages', 'Confusion / fits', 'Chest pain / pulmonary oedema', 'Rising creatinine') || c.is('hrt_htn_symptoms', 'Yes'));
    const preop = c.is('pm_urgency', 'Elective', 'Expedited (days–weeks)');
    const out: TemplateLine[] = [
      problem('htn', `Hypertension${sbp != null ? `: ${sbp}/${dbp ?? '?'} mmHg` : ''}${emergency ? ' — HYPERTENSIVE EMERGENCY' : severe ? ' — SEVERE' : ''}`, { patient: L.name, urgency: emergency ? 'urgent' : severe ? 'soon' : 'routine' }),
      inv('htn_bloods', 'U&E / eGFR, HbA1c, lipids', 'Target-organ damage and cardiovascular risk (NICE NG136)', { testId: 'eucr' }),
      inv('htn_urine', 'Urine ACR and dipstick for blood', 'Kidney damage', { testId: 'urinalysis' }),
      inv('htn_ecg', '12-lead ECG', 'Left ventricular hypertrophy, AF', { testId: 'ecg' }),
      monitor('htn_fundi', 'Fundoscopy'),
      ...counselAll('htn', L.counselling),
      followUp('htn_review', 'In 4 weeks, then every 3–6 months', 'BP review and titration to target (under 140/90 clinic; under 150/90 at 80 and over)', 28, { patient: 'A blood pressure check' }),
    ];
    if (emergency) out.push(refer('htn_emergency', 'Hypertensive emergency: admit for monitored, controlled BP reduction (IV labetalol or GTN per indication; lower mean arterial pressure by no more than 25% in the first hours)', 'NICE NG136; ESC 2023', { urgency: 'urgent' }));
    else if (severe) out.push(proc('htn_severe', 'Clinic BP 180/120 or more without emergency signs: repeat within 7 days or start treatment now; same-day referral if signs appear', 'NICE NG136', { urgency: 'soon' }));
    if (!emergency) {
      // NICE NG136 step 1 for Black African / African-Caribbean adults: a calcium-channel blocker; ARB in preference to ACE inhibitor when a RAS blocker is added.
      out.push(med('htn_ccb', { drug: 'Amlodipine', dose: '5 mg (increase to 10 mg)', route: 'oral', frequency: 'once daily', duration: 'long term', cautions: ['Ankle swelling is common.', 'Diabetes or CKD with albuminuria: add an ARB (losartan) first or early.'] },
        { why: 'NICE NG136 step 1 for Black African adults', patient: L.options.medicine }));
      out.push(proc('htn_steps', 'Step 2: add an ARB (losartan) or a thiazide-like diuretic (indapamide); step 3: CCB + ARB + thiazide-like; step 4: spironolactone if K under 4.5, after checking adherence', 'NICE NG136'));
    }
    if (c.is('htn_secondary', 'Under 40 years', 'Low potassium', 'Episodes of headache, sweating, palpitations', 'Kidney disease / renal bruit', 'Resistant to 3 drugs')) out.push(refer('htn_secondary_ref', 'Investigate for a secondary cause (renal ultrasound, aldosterone–renin ratio, metanephrines) with a physician', 'Secondary hypertension clues'));
    // CHECK: practice policy for ACE inhibitor / ARB on the morning of surgery (most units withhold; continue CCB and beta-blocker).
    if (preop) out.push(proc('htn_preop', `Before elective surgery: ${severe ? 'DEFER — BP 180/110 or more; optimise first' : 'proceed; continue antihypertensives (beta-blocker and CCB on the morning), withhold ACE inhibitor / ARB and diuretic on the morning per local practice'}`, 'AAGBI / BHS 2016', { urgency: severe ? 'soon' : 'routine' }));
    return out;
  },
  anticipatedComplications: [CV_EVENT, comp('htn_emergency', 'Hypertensive emergency', 'emergency', 'any time, especially after stopping drugs', ['Severe headache, blurred vision, confusion, fits', 'Chest pain, breathlessness'], 'Admit for controlled BP reduction'), AKI],
  followUp: {
    items: [BP_FU, fuCheck('htn_drug_adherence', 'Takes the BP medicines every day', ['Yes', 'Misses some', 'Stopped']), FU.weight, SMOKING_FU],
    reviewIntervalDays: 28,
    dischargeCriteria: ['BP at target on a stable regimen: hand over to long-term review every 6–12 months (primary care / medical clinic)'],
  },
};

// ── 2. Diabetes ──────────────────────────────────────────────────────────
export const DIABETES: ConditionTemplate = {
  id: 'diabetes', label: 'Diabetes — control, complications and perioperative plan (NICE NG28, CPOC)', group: 'Internal medicine', prefix: 'dmp_',
  synonyms: ['diabetes', 'diabetes mellitus', 'type 2 diabetes', 'type 1 diabetes', 'sugar', 'VRIII', 'sliding scale', 'diabetes before surgery'],
  complaintIds: ['diabetes_review', 'high_sugar'],
  suggestFor: ['preop_medical', 'foot_ulcer', 'hot_diabetic_foot'],
  history: {
    id: 'cond_diabetes', title: 'Diabetes — type and surgery plan',
    questions: [
      sel('dmp_type', 'Diabetes type', ['Type 1', 'Type 2', 'Other / unsure']),
      sel('dmp_starve', 'Expected starvation around surgery', ['Not having surgery', 'One missed meal or less', 'More than one missed meal']),
    ],
  },
  exam: {
    id: 'cond_diabetes_exam', title: 'Diabetes — glucose and kidney',
    questions: [
      numQ('dmp_ex_hba1c', 'HbA1c', 'mmol/mol'),
      exSel('dmp_ex_acr', 'Urine ACR', ['Not done', 'Under 3 mg/mmol', '3–30 mg/mmol', 'Over 30 mg/mmol']),
    ],
  },
  classification: { name: 'HbA1c targets: 48 mmol/mol (6.5%) on lifestyle / one drug, 53 mmol/mol (7%) on drugs causing hypoglycaemia; over 69 mmol/mol (8.5%) — optimise before elective surgery', source: 'NICE NG28 (2015, updated 2022); CPOC Guideline for perioperative care for people with diabetes (2021, updated 2023).' },
  sources: [
    'NICE NG28. Type 2 diabetes in adults: management (2015, updated 2022); NICE NG17 Type 1 diabetes in adults.',
    'Centre for Perioperative Care (CPOC). Guideline for perioperative care for people with diabetes mellitus undergoing elective and emergency surgery (2021, updated 2023).',
    'American Diabetes Association. Standards of Care in Diabetes — 2025. Diabetes Care 2025;48(Suppl 1).',
  ],
  hardRules: c => {
    const out = ['Never omit basal insulin in type 1 diabetes, even when nil by mouth (DKA risk).', 'Stop SGLT2 inhibitors 3 days before surgery (euglycaemic DKA); check ketones if unwell.'];
    if (c.is('dmp_starve', 'More than one missed meal')) out.push('More than one missed meal: variable-rate IV insulin infusion with glucose-containing fluid, target 6–10 mmol/L (acceptable 4–12).');
    return out;
  },
  plan: c => {
    const L = P.conditions.diabetes;
    const hba1c = c.num('dmp_ex_hba1c') ?? c.num('pmx_hba1c') ?? (c.facts.labs.hba1c != null ? Math.round((c.facts.labs.hba1c - 2.15) * 10.929) : null);
    const poor = hba1c != null && hba1c > 69;
    const surgery = c.has('pm_operation_risk') || c.is('dmp_starve', 'One missed meal or less', 'More than one missed meal');
    const insulin = c.is('en_regimen', 'Basal insulin', 'Premixed insulin (Mixtard)', 'Basal-bolus insulin') || c.is('dmp_type', 'Type 1');
    const out: TemplateLine[] = [
      problem('dm', `Diabetes${c.is('dmp_type', 'Type 1') ? ' type 1' : c.is('dmp_type', 'Type 2') ? ' type 2' : ''}${hba1c != null ? `: HbA1c ${hba1c} mmol/mol` : ''}${poor ? ' — POORLY CONTROLLED' : ''}`, { patient: L.name, urgency: poor && surgery ? 'soon' : 'routine' }),
      inv('dm_hba1c', 'HbA1c, U&E / eGFR, lipids, urine ACR', 'Control and complications (NICE NG28)', { testId: 'glucose_hba1c' }),
      proc('dm_annual', 'Annual review: feet (monofilament, pulses), eyes (retinal screening), kidneys (eGFR, ACR), BP, lipids (statin), smoking', 'NICE NG28 care processes'),
      ...counselAll('dm', L.counselling),
      followUp('dm_review', 'Every 3 months until at target, then every 6 months', 'HbA1c, BP, feet, medicines', 90, { patient: 'A diabetes check' }),
    ];
    if (!insulin) out.push(med('dm_metformin', { drug: 'Metformin', dose: '500 mg, increasing to 1 g', route: 'oral', frequency: 'twice daily with meals', duration: 'long term',
      cautions: [egfrLow(c, 30) ? 'eGFR under 30: STOP metformin.' : egfrLow(c, 45) ? 'eGFR 30–45: maximum 1 g a day.' : 'Check eGFR at least yearly.', 'Withhold on the day of surgery if eGFR under 60 or contrast is given; sick-day rule: stop when vomiting / dehydrated.'] },
    { why: 'First-line for type 2 diabetes (NICE NG28); add an SGLT2 inhibitor (empagliflozin / dapagliflozin) for heart failure, CKD or cardiovascular disease', patient: L.options.tablets }));
    if (poor) out.push(proc('dm_intensify', 'HbA1c over 69 mmol/mol: intensify treatment (add or titrate drugs, structured education); defer elective surgery until it is lower if safe to wait (CPOC)', 'CPOC 2021; NICE NG28', { urgency: 'soon' }));
    if (surgery) {
      out.push(proc('dm_periop_list', 'Put first on the morning list; check capillary glucose on arrival and at least hourly in theatre and recovery; target 6–10 mmol/L (4–12 acceptable)', 'CPOC 2021', { urgency: 'soon' }));
      out.push(proc('dm_periop_drugs', 'Day before / day of surgery: SGLT2 inhibitor stopped 3 days before; sulfonylurea omitted on the day; metformin continued unless eGFR under 60 / contrast / more than one missed meal; once-daily basal insulin at 80% of the dose the evening before; premixed insulin halved on the morning', 'CPOC 2021', { urgency: 'soon' }));
      if (c.is('dmp_starve', 'More than one missed meal') || poor || (insulin && c.is('pm_operation_risk', 'Intermediate (intraperitoneal, orthopaedic, head and neck, most reconstructive)', 'High (major vascular, major abdominal / oesophageal, long free-flap surgery)')))
        out.push(med('dm_vriii', { drug: 'Insulin Regular (soluble) 50 units in 50 mL sodium chloride 0.9% — variable-rate IV insulin infusion', dose: 'by the local VRIII scale (hourly glucose)', route: 'IV', frequency: 'continuous', duration: 'until eating and drinking, then back to usual treatment with the first meal (stop the VRIII 30–60 min after subcutaneous insulin)',
          cautions: ['Run with glucose 5% in sodium chloride 0.45% with potassium chloride 0.15% (or 0.3%) at the maintenance rate; check potassium daily.', 'Continue basal (long-acting) insulin at 80%.', 'Hypoglycaemia protocol at the bedside.'] },
        { why: 'More than one missed meal, poor control or insulin-treated major surgery (CPOC 2021)', urgency: 'soon' }));
    }
    if (c.is('en_complications', 'Feet (numbness, ulcer, amputation)') || c.is('enx_feet', 'Loss of protective sensation', 'Absent foot pulses', 'Deformity / callus', 'Active ulcer — see the wound examination')) out.push(refer('dm_foot', 'High-risk foot: foot protection service; heel protection while in bed', 'NICE NG19'));
    return out;
  },
  anticipatedComplications: [HYPO, comp('dm_dka_hhs', 'Diabetic ketoacidosis / hyperosmolar state', 'emergency', 'illness, missed insulin, surgery, SGLT2 inhibitor', ['Vomiting, abdominal pain, deep breathing', 'Ketones 3 mmol/L or more, or very high glucose with drowsiness'], 'DKA / HHS template: fluids, fixed-rate insulin, potassium'), CX.woundInfection, AKI],
  followUp: {
    items: [FU.glucose, FU.hba1c, FU.weight, BP_FU, fuCheck('dm_feet_checked', 'Feet examined (sensation, pulses, skin)', ['Normal', 'At risk', 'Ulcer'])],
    reviewIntervalDays: 90,
    dischargeCriteria: ['Long-term condition: never discharged; hand over to the diabetes clinic / primary care once at target with annual reviews in place'],
  },
};

// ── 3. Chronic kidney disease ────────────────────────────────────────────
export const CKD: ConditionTemplate = {
  id: 'ckd', label: 'Chronic kidney disease (KDIGO 2024, NICE NG203)', group: 'Internal medicine', prefix: 'ckdm_',
  synonyms: ['CKD', 'chronic kidney disease', 'chronic renal failure', 'kidney disease', 'renal impairment'],
  complaintIds: ['kidney_disease'],
  suggestFor: ['preop_medical', 'raised_bp'],
  history: {
    id: 'cond_ckd', title: 'CKD — duration',
    questions: [sel('ckdm_duration', 'Reduced eGFR or albuminuria for over 3 months', YNU)],
  },
  exam: {
    id: 'cond_ckd_exam', title: 'CKD — stage',
    questions: [
      numQ('ckdm_ex_acr', 'Urine ACR', 'mg/mmol'),
      exSel('ckdm_ex_us', 'Renal ultrasound', ['Not done', 'Normal size', 'Small kidneys', 'Hydronephrosis', 'Polycystic', 'Asymmetric']),
    ],
  },
  classification: { name: 'KDIGO G1–G5 (eGFR) and A1–A3 (ACR under 3, 3–30, over 30 mg/mmol)', source: 'KDIGO 2024 Clinical Practice Guideline for the Evaluation and Management of CKD. Kidney Int 2024;105(4S).' },
  sources: [
    'KDIGO 2024 Clinical Practice Guideline for the Evaluation and Management of Chronic Kidney Disease.',
    'NICE NG203. Chronic kidney disease: assessment and management (2021).',
  ],
  hardRules: () => ['Avoid NSAIDs, herbal medicines and other nephrotoxins; adjust every drug for eGFR.'],
  plan: c => {
    const L = P.conditions.ckd;
    const egfr = c.facts.labs.egfr ?? c.num('pmx_egfr') ?? null;
    const acr = c.num('ckdm_ex_acr');
    const g = egfr == null ? null : egfr >= 90 ? 'G1' : egfr >= 60 ? 'G2' : egfr >= 45 ? 'G3a' : egfr >= 30 ? 'G3b' : egfr >= 15 ? 'G4' : 'G5';
    const a = acr == null ? null : acr < 3 ? 'A1' : acr <= 30 ? 'A2' : 'A3';
    const k = c.num('cc_potassium') ?? c.facts.labs.k ?? null;
    const out: TemplateLine[] = [
      problem('ckd', `Chronic kidney disease${g ? ` ${g}` : ''}${a ? ` ${a}` : ''}`, { patient: L.name, urgency: g === 'G5' || (k != null && k >= 6) ? 'urgent' : 'routine' }),
      inv('ckd_bloods', 'U&E, eGFR, potassium, bicarbonate, calcium, phosphate, FBC (anaemia), HbA1c, lipids', 'Stage and complications', { testId: 'eucr' }),
      inv('ckd_urine', 'Urine ACR and dipstick; renal ultrasound if progressive, haematuria or obstruction suspected', 'KDIGO 2024', { testId: 'urinalysis' }),
      med('ckd_arb', { drug: 'Losartan', dose: '25–50 mg (titrate)', route: 'oral', frequency: 'once daily', duration: 'long term', cautions: ['Check potassium and creatinine 1–2 weeks after starting; accept a creatinine rise up to 30%.', 'Stop on sick days (vomiting, diarrhoea, fever).', c.facts.pregnancy === 'confirmed' || c.facts.pregnancy === 'possible' ? 'PREGNANCY: do not use.' : 'Not in pregnancy.'] },
        { why: 'ACR 3 mg/mmol or more with diabetes, or over 30 without, or hypertension (KDIGO 2024); add an SGLT2 inhibitor (dapagliflozin / empagliflozin) if eGFR 20 or more', patient: L.options.medicine }),
      ...counselAll('ckd', L.counselling),
      followUp('ckd_review', g === 'G4' || g === 'G5' ? 'Every 1–3 months' : 'Every 6–12 months', 'eGFR, ACR, BP, potassium, drugs', g === 'G4' || g === 'G5' ? 30 : 180, { patient: 'A kidney check' }),
    ];
    if (egfr != null && (egfr < 30 || (acr != null && acr > 70))) out.push(refer('ckd_nephro', 'Nephrology referral (eGFR under 30, ACR over 70, or a 5-year kidney failure risk over 5%); plan for kidney replacement therapy early in G4–G5', 'NICE NG203', { urgency: 'soon' }));
    if (k != null && k >= 6) out.push(proc('ckd_k', `Potassium ${k} mmol/L: ECG and hyperkalaemia treatment now (see AKI template)`, 'UK Kidney Association hyperkalaemia guideline 2023', { urgency: 'urgent' }));
    if (c.has('pm_operation_risk')) out.push(proc('ckd_periop', 'Before surgery: potassium and creatinine within 24 h; avoid hypotension and dehydration (IV fluids while nil by mouth); avoid NSAIDs and gentamicin; dose-adjust antibiotics and LMWH; dialysis patients: dialyse the day before, avoid the fistula arm', 'KDIGO; CPOC', { urgency: 'soon' }));
    return out;
  },
  anticipatedComplications: [AKI, comp('hyperkalaemia', 'Hyperkalaemia', 'emergency', 'any time (drugs, AKI, surgery)', ['Potassium 6 mmol/L or more', 'Peaked T waves, broad QRS, weakness'], 'Calcium gluconate, insulin–glucose, salbutamol; stop the cause; dialysis if refractory'), CV_EVENT],
  followUp: {
    items: [EGFR_FU, POTASSIUM_FU, BP_FU, fuMeasure('acr_followup', 'Urine ACR', 'mg/mmol'), HB_FU],
    reviewIntervalDays: 180,
    dischargeCriteria: ['Long-term condition: shared care with nephrology / primary care; never discharged without a monitoring plan'],
  },
};

// ── 4. Heart failure ─────────────────────────────────────────────────────
export const HEART_FAILURE: ConditionTemplate = {
  id: 'heart_failure', label: 'Heart failure (NICE NG106, ESC 2021 / 2023)', group: 'Internal medicine', prefix: 'hfm_',
  synonyms: ['heart failure', 'CCF', 'cardiac failure', 'HFrEF', 'HFpEF', 'cardiomyopathy'],
  complaintIds: ['heart_failure_symptoms'],
  suggestFor: ['preop_medical', 'breathlessness', 'chronic_breathlessness', 'generalised_swelling'],
  history: {
    id: 'cond_heart_failure', title: 'Heart failure — cause and weight',
    questions: [
      sel('hfm_cause', 'Likely cause', ['Hypertensive', 'Ischaemic', 'Rheumatic valve disease', 'Dilated / peripartum cardiomyopathy', 'Alcohol / toxin', 'Anaemia / thyroid (high output)', 'Unknown']),
      numQ('hfm_dry_weight', 'Usual (dry) weight', 'kg'),
    ],
  },
  exam: {
    id: 'cond_heart_failure_exam', title: 'Heart failure — tests',
    questions: [exSel('hfm_ex_bnp', 'BNP / NT-proBNP', ['Not done', 'Normal (NT-proBNP under 400)', 'Raised (400–2000)', 'High (over 2000)'])],
  },
  classification: { name: 'HFrEF (EF 40% or less), HFmrEF (41–49%), HFpEF (50% or more); NYHA I–IV', source: 'McDonagh TA et al. 2021 ESC Guidelines for heart failure (2023 focused update). Eur Heart J 2021;42:3599-3726. NICE NG106 (2018).' },
  sources: [
    'NICE NG106. Chronic heart failure in adults: diagnosis and management (2018).',
    'McDonagh TA et al. 2021 ESC Heart Failure Guidelines and 2023 focused update.',
    'Halvorsen S et al. 2022 ESC Guidelines on cardiovascular assessment and management of patients undergoing non-cardiac surgery. Eur Heart J 2022;43:3826-3924.',
  ],
  hardRules: c => {
    const out: string[] = [];
    if (c.has('pm_operation_risk')) out.push('Decompensated heart failure: postpone elective surgery until compensated (ESC 2022).');
    return out;
  },
  plan: c => {
    const L = P.conditions.heart_failure;
    const ef = c.num('cvx_ef');
    const reduced = (ef != null && ef <= 40) || c.is('cvx_echo', 'Reduced ejection fraction (under 40%)');
    const congested = c.is('cvx_oedema_grade', 'To knees', 'Thighs / sacrum', 'Anasarca with ascites') || c.is('rsx_crackles', 'Fine, bibasal, end-inspiratory (oedema / fibrosis)') || c.is('hrt_nyha', 'IV — breathless at rest');
    const out: TemplateLine[] = [
      problem('hf', `Heart failure${reduced ? ' with reduced ejection fraction' : ef != null ? ` (EF ${ef}%)` : ''}${congested ? ' — CONGESTED' : ''}`, { patient: L.name, urgency: congested ? 'urgent' : 'soon' }),
      inv('hf_echo', 'Echocardiogram (EF, valves, pericardium); NT-proBNP if available', 'Diagnosis and phenotype (NICE NG106)', { testId: 'ultrasound' }),
      inv('hf_bloods', 'U&E, FBC, TFT, LFT, HbA1c, lipids, iron studies', 'Cause and drug safety', { testId: 'eucr' }),
      inv('hf_ecg', '12-lead ECG and chest X-ray', 'Rhythm, ischaemia, LVH; congestion', { testId: 'ecg' }),
      monitor('hf_weight', 'Daily weight and fluid balance; renal function and potassium after each drug change'),
      ...counselAll('hf', L.counselling),
      followUp('hf_review', 'In 2 weeks, then monthly while titrating', 'Symptoms, weight, BP, potassium, drug titration', 14, { patient: 'A heart check' }),
    ];
    if (congested) out.push(med('hf_furosemide', { drug: 'Furosemide', dose: '40–80 mg (higher if already on it)', route: 'IV', frequency: 'once or twice daily', duration: 'until euvolaemic, then the lowest oral dose', cautions: ['Daily U&E while on IV diuretic.', 'Target weight loss 0.5–1 kg a day.'] }, { why: 'Congestion', urgency: 'urgent', patient: L.options.water }));
    if (reduced) out.push(proc('hf_pillars', 'HFrEF — start all four pillars and titrate: ACE inhibitor / ARB (or sacubitril–valsartan), beta-blocker (bisoprolol or carvedilol), spironolactone, SGLT2 inhibitor (dapagliflozin / empagliflozin)', 'ESC 2021; NICE NG106', { urgency: 'soon' }));
    if (c.is('hfm_cause', 'Rheumatic valve disease') || c.is('cvx_echo', 'Severe valve disease')) out.push(refer('hf_valve', 'Cardiology / cardiothoracic referral for valve disease; benzathine penicillin secondary prophylaxis for rheumatic heart disease', 'WHF / ESC valve guidelines', { urgency: 'soon' }));
    if (c.has('pm_operation_risk')) out.push(proc('hf_periop', 'Before surgery: euvolaemic and stable on treatment; NT-proBNP and echo if not done; careful fluids; hold diuretic / ACE inhibitor on the morning per anaesthetist; continue beta-blocker', 'ESC 2022 non-cardiac surgery', { urgency: 'soon' }));
    return out;
  },
  anticipatedComplications: [comp('hf_decompensation', 'Acute decompensated heart failure', 'emergency', 'any time (infection, missed drugs, salt / fluid, arrhythmia)', ['Breathless lying flat, weight up 2 kg in 3 days', 'Crackles, raised JVP, oedema'], 'Sit up, oxygen to target, IV furosemide, find the trigger; urgent medical review'), AKI, comp('hyperkalaemia', 'Hyperkalaemia', 'emergency', 'any time (drugs, AKI, surgery)', ['Potassium 6 mmol/L or more', 'Peaked T waves, broad QRS, weakness'], 'Calcium gluconate, insulin–glucose, salbutamol; stop the cause; dialysis if refractory')],
  followUp: {
    items: [FU.weight, BP_FU, POTASSIUM_FU, EGFR_FU, fuCheck('hf_nyha', 'NYHA class', ['I', 'II', 'III', 'IV'])],
    reviewIntervalDays: 14,
    dischargeCriteria: ['Stable on maximum tolerated treatment, euvolaemic, NYHA I–II: cardiology / heart failure clinic follow-up every 3–6 months'],
  },
};

// ── 5. Asthma / COPD ─────────────────────────────────────────────────────
export const ASTHMA_COPD: ConditionTemplate = {
  id: 'asthma_copd', label: 'Asthma / COPD — attack, control and before surgery (GINA 2024, GOLD 2025)', group: 'Internal medicine', prefix: 'awd_',
  synonyms: ['asthma', 'COPD', 'chronic bronchitis', 'emphysema', 'wheeze', 'asthma attack'],
  complaintIds: ['asthma_attack'],
  suggestFor: ['preop_medical', 'chronic_breathlessness', 'cough'],
  history: {
    id: 'cond_asthma_copd', title: 'Asthma / COPD — diagnosis',
    questions: [sel('awd_dx', 'Diagnosis', ['Asthma', 'COPD', 'Asthma–COPD overlap', 'Not yet confirmed'])],
  },
  exam: {
    id: 'cond_asthma_copd_exam', title: 'Asthma / COPD — spirometry',
    questions: [exSel('awd_ex_spiro', 'Spirometry', ['Not done', 'Normal', 'Obstructive, reversible (12% and 200 mL)', 'Obstructive, FEV1/FVC under 0.7 after bronchodilator (COPD)'])],
  },
  classification: { name: 'Attack severity: moderate / acute severe / life-threatening (BTS / GINA); COPD GOLD groups A / B / E', source: 'GINA 2024 report; GOLD 2025 report; BTS / SIGN British guideline on the management of asthma (2019).' },
  sources: [
    'Global Initiative for Asthma (GINA). Global Strategy for Asthma Management and Prevention (2024).',
    'Global Initiative for Chronic Obstructive Lung Disease (GOLD) 2025 report.',
    'NICE NG80 (asthma, 2017 / 2024 BTS–NICE–SIGN) and NG115 (COPD, 2018).',
  ],
  hardRules: c => {
    const out = ['Asthma: never treat with a reliever (SABA) alone — every patient needs an inhaled steroid (GINA 2024).'];
    if (c.is('awd_dx', 'COPD', 'Asthma–COPD overlap') || c.is('rs_home_oxygen', 'Yes')) out.push('COPD / CO₂ retention: target SpO₂ 88–92% until the blood gas is known (BTS oxygen guideline).');
    return out;
  },
  plan: c => {
    const L = P.conditions.asthma_copd;
    const copd = c.is('awd_dx', 'COPD', 'Asthma–COPD overlap');
    const lifeThreat = c.is('rsx_asthma_severity', 'Life-threatening (PEF under 33%, SpO₂ under 92%, silent chest, cyanosis, exhaustion, confusion)');
    const severe = lifeThreat || c.is('rsx_asthma_severity', 'Acute severe (PEF 33–50%, RR 25 or more, HR 110 or more, cannot complete sentences)') || c.is('rsx_speech', 'Words only', 'Cannot speak');
    const attack = severe || c.is('rsx_asthma_severity', 'Moderate (PEF over 50%)') || c.is('rs_reliever_use', 'Not helping now');
    const out: TemplateLine[] = [
      problem('aw', `${copd ? 'COPD' : 'Asthma'}${attack ? ' — EXACERBATION' : ''}${lifeThreat ? ' — LIFE-THREATENING' : severe ? ' — ACUTE SEVERE' : ''}`, { patient: L.name, urgency: severe ? 'urgent' : attack ? 'soon' : 'routine' }),
      ...counselAll('aw', L.counselling),
    ];
    if (attack) {
      out.push(med('aw_salbutamol', { drug: 'Salbutamol', dose: '5 mg nebulised (or 4–10 puffs by spacer)', route: 'inhaled', frequency: 'every 20 min for the first hour, then as needed', duration: 'during the attack', cautions: ['Drive nebulisers with oxygen in asthma; with air plus nasal oxygen in COPD.'] }, { why: 'Acute bronchospasm', urgency: 'urgent' }));
      if (severe || copd) out.push(med('aw_ipratropium', { drug: 'Ipratropium', dose: '500 micrograms nebulised', route: 'inhaled', frequency: 'every 4–6 hours', duration: 'during the attack', cautions: [] }, { why: 'Acute severe asthma / COPD exacerbation', urgency: 'urgent' }));
      out.push(med('aw_pred', { drug: 'Prednisolone', dose: '40–50 mg', route: 'oral', frequency: 'once daily', duration: '5 days', cautions: [c.facts.diabetes ? 'Diabetes: monitor glucose 4 times a day.' : 'Monitor glucose if diabetic.'] }, { why: 'Exacerbation (GINA / GOLD)', urgency: 'urgent' }));
      out.push(monitor('aw_obs', `Oxygen to SpO₂ ${copd ? '88–92%' : '93–95%'}; PEF before and 15–30 min after bronchodilator; arterial gas if SpO₂ under 92% or life-threatening features`, { urgency: 'urgent' }));
      if (severe) out.push(med('aw_mag', { drug: 'Magnesium Sulphate', dose: '2 g (8 mmol) over 20 minutes', route: 'IV', frequency: 'once', duration: 'single dose', cautions: ['Not a repeated dose without senior review.'] }, { why: 'Acute severe / life-threatening asthma not responding to nebulisers', urgency: 'urgent' }));
      if (lifeThreat) out.push(refer('aw_icu', 'Life-threatening asthma: senior / anaesthetic / ICU review now (possible intubation)', 'BTS / SIGN', { urgency: 'urgent' }));
      if (copd && c.is('resp_sputum', 'Yellow / green')) out.push(med('aw_abx', { drug: 'Amoxicillin (or Doxycycline)', dose: '500 mg (doxycycline 200 mg then 100 mg)', route: 'oral', frequency: 'three times daily (doxycycline once daily)', duration: '5 days', cautions: [c.facts.penicillinAllergy ? 'PENICILLIN ALLERGY: use doxycycline or clarithromycin.' : 'Check allergies.'] }, { why: 'COPD exacerbation with purulent sputum (NICE NG114)' }));
    }
    out.push(proc('aw_maintenance', copd ? 'COPD maintenance: LAMA + LABA inhaler; add an inhaled steroid if eosinophils 300 or more or frequent exacerbations; pulmonary rehabilitation; stop smoking and indoor smoke exposure; influenza and pneumococcal vaccines' : 'Asthma maintenance: inhaled steroid–formoterol (budesonide–formoterol) as needed and as maintenance (MART); check inhaler technique and adherence at every visit; written action plan', copd ? 'GOLD 2025' : 'GINA 2024', { patient: L.options.inhalers }));
    if (c.has('pm_operation_risk')) out.push(proc('aw_periop', 'Before surgery: well controlled (no wheeze, PEF over 80% of best); continue inhalers on the morning; steroid cover if on oral steroids; postpone elective surgery during an exacerbation', 'GINA 2024; GOLD 2025', { urgency: 'soon' }));
    out.push(followUp('aw_review', attack ? 'Within 2 working days of the attack' : 'In 3 months', 'Control, inhaler technique, action plan', attack ? 2 : 90, { patient: 'A chest check' }));
    return out;
  },
  anticipatedComplications: [comp('aw_respiratory_failure', 'Respiratory failure', 'emergency', 'during an attack', ['Exhaustion, silent chest, confusion, rising CO₂', 'SpO₂ falling despite oxygen'], 'ICU / anaesthetic review; non-invasive ventilation for COPD with acidosis'), comp('aw_pneumothorax', 'Pneumothorax', 'emergency', 'during an attack', ['Sudden worse breathlessness, one-sided reduced air entry'], 'Chest X-ray; needle / drain'), comp('aw_pneumonia', 'Chest infection', 'urgent', 'after an exacerbation', ['Fever, purulent sputum, crackles'], 'Chest X-ray; antibiotics per CURB-65')],
  followUp: {
    items: [fuMeasure('pefr', 'Peak flow', 'L/min'), fuCheck('inhaler_technique', 'Inhaler technique checked', ['Good', 'Corrected', 'Poor']), FU.adherence, SMOKING_FU],
    reviewIntervalDays: 90,
    dischargeCriteria: ['Well controlled for 3 months on the lowest effective treatment, with a written action plan: yearly review'],
  },
};

// ── 6. Sickle cell disease before surgery ────────────────────────────────
export const SICKLE_PERIOP: ConditionTemplate = {
  id: 'sickle_cell_periop', label: 'Sickle cell disease — before and after surgery (BSH, TAPS)', group: 'Internal medicine', prefix: 'scp_',
  synonyms: ['sickle cell surgery', 'sickle cell anaesthesia', 'SCD pre-op', 'HbSS surgery', 'preoperative transfusion'],
  complaintIds: [],
  suggestFor: ['preop_medical', 'sickle_pain_crisis', 'sickle_acute'],
  history: {
    id: 'cond_sickle_cell_periop', title: 'Sickle cell disease — surgery',
    questions: [
      sel('scp_genotype', 'Genotype', ['HbSS', 'HbSβ0-thalassaemia', 'HbSC', 'HbSβ+-thalassaemia', 'Unknown']),
      sel('scp_risk', 'Surgical risk', ['Low (minor, superficial, short)', 'Medium (most limb, abdominal, reconstructive)', 'High (long free flap, major abdominal, thoracic, intracranial)']),
      sel('scp_tourniquet', 'Tourniquet planned', ['No', 'Yes', 'Undecided']),
    ],
  },
  exam: {
    id: 'cond_sickle_cell_periop_exam', title: 'Sickle cell disease — pre-operative bloods',
    questions: [
      numQ('scp_ex_hb', 'Haemoglobin', 'g/dL'),
      numQ('scp_ex_hbs', 'HbS percentage (if exchange done)', '%'),
    ],
  },
  classification: { name: 'Genotype and surgical risk decide transfusion (HbSS / HbSβ0 medium-risk: top-up to Hb 10 g/dL)', source: 'Howard J et al. TAPS trial. Lancet 2013;381:930-938; BSH guideline on red cell transfusion in sickle cell disease (Davis BA et al. Br J Haematol 2017;176:179-191).' },
  sources: [
    'Howard J et al. The Transfusion Alternatives Preoperatively in Sickle Cell Disease (TAPS) study. Lancet 2013;381:930-938.',
    'Davis BA et al. Guidelines on red cell transfusion in sickle cell disease. Part II. Br J Haematol 2017;176:192-209 (BSH).',
    'NICE CG143. Sickle cell disease: managing acute painful episodes in hospital (2012).',
    'Association of Anaesthetists. Peri-operative care of people with sickle cell disease (2021).',
  ],
  hardRules: () => ['Avoid hypoxia, hypothermia, dehydration and acidosis from the night before surgery until fully mobile.', 'Plan in advance with haematology: cross-match with extended phenotype (C, E, Kell)-matched, sickle-negative blood.'],
  plan: c => {
    const L = P.conditions.sickle_cell_periop;
    const ss = c.is('scp_genotype', 'HbSS', 'HbSβ0-thalassaemia') || c.is('sk_genotype', 'HbSS', 'HbS β-thalassaemia');
    const risk = c.a('scp_risk');
    const hb = c.num('scp_ex_hb') ?? c.num('hmx_hb') ?? c.facts.labs.hb ?? null;
    const out: TemplateLine[] = [
      problem('scp', `Sickle cell disease${ss ? ' (HbSS / HbSβ0)' : ''} for surgery${hb != null ? `: Hb ${hb} g/dL` : ''}`, { patient: L.name, urgency: 'soon' }),
      inv('scp_bloods', 'FBC, reticulocytes, U&E, LFT, group and save with extended phenotype; HbS % if exchanged', 'Pre-operative baseline', { testId: 'fbc_preop' }),
      proc('scp_care', 'Peri-operative bundle: IV fluids from the start of fasting; oxygen to keep SpO₂ 95% or more; active warming; good analgesia (avoid pethidine); incentive spirometry and early mobilisation; LMWH prophylaxis', 'Association of Anaesthetists 2021; BSH 2017', { urgency: 'soon', patient: L.options.care }),
      ...counselAll('scp', L.counselling),
    ];
    if (ss && risk === 'Medium (most limb, abdominal, reconstructive)') out.push(proc('scp_topup', 'Pre-operative top-up transfusion to Hb 10 g/dL (TAPS: fewer serious complications). If baseline Hb over 9 g/dL, discuss partial exchange with haematology', 'TAPS 2013; BSH 2017', { urgency: 'soon', patient: L.options.transfusion }));
    if (risk === 'High (long free flap, major abdominal, thoracic, intracranial)') out.push(refer('scp_exchange', 'High-risk surgery: haematology for exchange transfusion (HbS under 30%) before surgery', 'BSH 2017', { urgency: 'soon' }));
    if (c.is('scp_genotype', 'HbSC', 'HbSβ+-thalassaemia')) out.push(proc('scp_hbsc', 'HbSC / HbSβ+: transfusion decided individually with haematology (top-up raises viscosity; partial exchange if needed)', 'BSH 2017'));
    // CHECK: tourniquet policy. BSH / Association of Anaesthetists: not absolutely contraindicated; use only when essential, with exsanguination, the shortest time, after transfusion / with good oxygenation and warmth.
    if (c.is('scp_tourniquet', 'Yes', 'Undecided')) out.push(proc('scp_tq', 'Tourniquet: avoid where possible; if essential — optimise first (transfusion as above, warm, well oxygenated, hydrated), exsanguinate well, shortest possible time and pressure; document', 'Association of Anaesthetists 2021 (CHECK practice policy)', { urgency: 'soon' }));
    out.push(monitor('scp_post', 'After surgery: SpO₂, temperature, pain and respiratory rate 4-hourly for 72 h; any fever, chest pain or new hypoxia — chest X-ray for acute chest syndrome'));
    return out;
  },
  anticipatedComplications: [comp('acute_chest_syndrome', 'Acute chest syndrome', 'emergency', 'days 1–3 after surgery or a crisis', ['Fever, chest pain, cough, falling SpO₂', 'New infiltrate on chest X-ray'], 'Oxygen, antibiotics (cephalosporin + macrolide), incentive spirometry, transfusion / exchange with haematology'), comp('sickle_vaso_occlusive', 'Painful (vaso-occlusive) crisis', 'urgent', 'after surgery', ['New bone, joint or abdominal pain'], 'Analgesia within 30 minutes, fluids, oxygen if hypoxic'), CX.vte, comp('transfusion_reaction', 'Transfusion reaction (including delayed haemolysis)', 'urgent', 'during and up to 2 weeks after transfusion', ['Fever, rigors, dark urine, falling Hb, jaundice'], 'Stop the transfusion; haematology; direct antiglobulin test and antibody screen')],
  followUp: {
    items: [HB_FU, fuMeasure('spo2_followup', 'SpO₂ on air', '%'), FU.pain, FU.temperature],
    reviewIntervalDays: 1,
    dischargeCriteria: ['Mobile, pain controlled on oral analgesia, SpO₂ at baseline, afebrile; haematology clinic follow-up booked'],
  },
};

// ── 8. HIV care ──────────────────────────────────────────────────────────
export const HIV_CARE: ConditionTemplate = {
  id: 'hiv_care', label: 'HIV on ART / advanced HIV disease (WHO 2021)', group: 'Internal medicine', prefix: 'hivc_',
  synonyms: ['HIV', 'RVD', 'retroviral disease', 'AIDS', 'advanced HIV disease', 'ART'],
  complaintIds: ['hiv_unwell'],
  suggestFor: ['preop_medical', 'fever_prolonged', 'lymph_nodes_general'],
  history: {
    id: 'cond_hiv_care', title: 'HIV — WHO stage',
    questions: [sel('hivc_stage', 'WHO clinical stage', ['1', '2', '3', '4', 'Unknown'])],
  },
  exam: {
    id: 'cond_hiv_care_exam', title: 'HIV — tests',
    questions: [exSel('hivc_ex_hepb', 'Hepatitis B surface antigen', ['Not done', 'Negative', 'Positive'])],
  },
  classification: { name: 'Advanced HIV disease: CD4 under 200 cells/mm³ or WHO stage 3–4 (all children under 5)', source: 'WHO Consolidated guidelines on HIV prevention, testing, treatment, service delivery and monitoring (2021).' },
  sources: [
    'WHO. Consolidated guidelines on HIV prevention, testing, treatment, service delivery and monitoring (2021).',
    'WHO. Guidelines for diagnosing, preventing and managing cryptococcal disease among adults, adolescents and children living with HIV (2022).',
    'Federal Ministry of Health Nigeria. National Guidelines for HIV Prevention, Treatment and Care (2020).',
  ],
  hardRules: c => {
    const out = ['Never stop ART for surgery or admission; give it with sips of water and check drug interactions (dolutegravir with polyvalent cations; rifampicin).'];
    if (c.is('ifx_crag', 'Positive') || c.is('nmx_csf', 'Cryptococcal antigen / India ink positive')) out.push('Cryptococcal meningitis: defer ART for 4–6 weeks after starting antifungal treatment (WHO 2022).');
    return out;
  },
  plan: c => {
    const L = P.conditions.hiv_care;
    const cd4low = c.is('hv_cd4', '100–199', 'Under 100') || c.is('hivc_stage', '3', '4');
    const notOnArt = c.is('hv_status', 'Positive — not on ART / defaulted');
    const failing = c.is('hv_vl', 'Unsuppressed (over 1000)');
    const out: TemplateLine[] = [
      problem('hiv', `HIV${notOnArt ? ' — NOT ON ART' : ''}${cd4low ? ' — ADVANCED HIV DISEASE' : ''}${failing ? ' — VIRAL LOAD NOT SUPPRESSED' : ''}`, { patient: L.name, urgency: cd4low || notOnArt ? 'soon' : 'routine' }),
      inv('hiv_baseline', 'CD4 count, viral load, FBC, U&E / creatinine, LFT, HBsAg, glucose; TB screen (symptoms, chest X-ray, GeneXpert)', 'WHO 2021 baseline / monitoring', { testId: 'fbc' }),
      ...counselAll('hiv', L.counselling),
      followUp('hiv_vl', 'At 6 and 12 months on ART, then yearly', 'Viral load and adherence', 180, { patient: 'A check of your treatment and blood tests' }),
    ];
    if (cd4low) out.push(proc('hiv_ahd', 'Advanced HIV package: serum CrAg (CD4 under 200), urine TB-LAM, cotrimoxazole prophylaxis, TB preventive treatment once TB excluded, rapid ART', 'WHO 2021', { urgency: 'soon' }));
    if (notOnArt) out.push(med('hiv_tld', { drug: 'Tenofovir–Lamivudine–Dolutegravir (TLD)', dose: '1 tablet (300/300/50 mg)', route: 'oral', frequency: 'once daily', duration: 'lifelong',
      cautions: ['Start the same day or within 7 days once ready (WHO rapid ART), except TB meningitis (start at 4–8 weeks) and cryptococcal meningitis (4–6 weeks).', 'On rifampicin: dolutegravir 50 mg twice daily.', egfrLow(c, 50) ? 'eGFR under 50: tenofovir needs adjustment — ART clinic.' : 'Check creatinine at baseline.'] },
    { why: 'WHO 2021 preferred first-line ART', urgency: 'soon' }));
    if (failing) out.push(proc('hiv_eac', 'Viral load over 1000: enhanced adherence counselling for 3 months, repeat viral load; switch regimen if still unsuppressed (ART clinic)', 'WHO 2021', { urgency: 'soon' }));
    out.push(refer('hiv_clinic', 'Link to / continue with the ART clinic (comprehensive HIV care centre)', 'National HIV guidelines'));
    if (c.has('pm_operation_risk')) out.push(proc('hiv_periop', 'Surgery: proceed when well (CD4 and viral load do not decide fitness on their own); continue ART; standard precautions; post-exposure prophylaxis pathway for any staff exposure', 'WHO; national guidelines'));
    return out;
  },
  anticipatedComplications: [comp('hiv_oi', 'Opportunistic infection (TB, cryptococcus, PCP)', 'urgent', 'CD4 under 200, or the first months of ART (IRIS)', ['Fever, cough, headache, confusion, breathlessness'], 'Screen (CrAg, TB-LAM, GeneXpert, chest X-ray); treat; ART clinic'), comp('hiv_iris', 'Immune reconstitution inflammatory syndrome', 'urgent', 'weeks 2–12 after starting ART', ['Fever, worse lymph nodes, worse TB or meningitis symptoms after starting ART'], 'Continue ART; treat the infection; steroids for TB-IRIS per specialist'), CX.sepsis],
  followUp: {
    items: [fuCheck('art_adherence', 'ART taken every day', ['Yes', 'Misses some', 'Stopped']), fuMeasure('viral_load', 'Viral load', 'copies/mL'), fuMeasure('cd4_followup', 'CD4 count', 'cells/mm³'), FU.weight],
    reviewIntervalDays: 90,
    dischargeCriteria: ['Long-term: stable on ART with a suppressed viral load — ART clinic follow-up (multi-month dispensing)'],
  },
};

// ── 9. Anticoagulation / bridging ────────────────────────────────────────
export const ANTICOAG_BRIDGING: ConditionTemplate = {
  id: 'anticoagulation_bridging', label: 'Anticoagulated or on antiplatelets — before and after surgery (bridging)', group: 'Internal medicine', prefix: 'acb_',
  synonyms: ['bridging', 'warfarin before surgery', 'stop warfarin', 'DOAC before surgery', 'rivaroxaban surgery', 'apixaban surgery', 'anticoagulation surgery', 'clopidogrel surgery'],
  complaintIds: [],
  suggestFor: ['preop_medical'],
  history: {
    id: 'cond_anticoagulation_bridging', title: 'Anticoagulant / antiplatelet — indication and drug',
    questions: [
      sel('acb_drug', 'Drug', ['Warfarin', 'Rivaroxaban', 'Apixaban', 'Dabigatran', 'Edoxaban', 'LMWH (treatment dose)', 'Aspirin alone', 'Clopidogrel / ticagrelor (± aspirin)']),
      sel('acb_indication', 'Indication', ['AF', 'Mechanical mitral valve', 'Mechanical aortic valve', 'VTE in the last 3 months', 'VTE over 3 months ago', 'Coronary stent', 'Other']),
      sel('acb_bleed_risk', 'Bleeding risk of the operation', ['Low (minor skin, dental, cataract)', 'High (major surgery, neuraxial block, free flap)']),
    ],
  },
  exam: {
    id: 'cond_anticoagulation_bridging_exam', title: 'Anticoagulation — tests',
    questions: [numQ('acb_ex_inr', 'INR', ''), numQ('acb_ex_crcl', 'Creatinine clearance', 'mL/min')],
  },
  classification: { name: 'Thrombotic risk (mechanical mitral valve, recent VTE, CHA₂DS₂-VASc 7 or more) vs procedural bleeding risk', source: 'Douketis JD et al. BRIDGE. N Engl J Med 2015;373:823-833; ACC 2017 expert consensus on periprocedural anticoagulation; ESC 2022 non-cardiac surgery; ACCP 2022 perioperative antithrombotic guideline.' },
  sources: [
    'Douketis JD et al. Perioperative bridging anticoagulation in patients with atrial fibrillation (BRIDGE). N Engl J Med 2015;373:823-833.',
    'Douketis JD et al. Perioperative management of antithrombotic therapy: an American College of Chest Physicians guideline. Chest 2022;162:e207-e243.',
    'Halvorsen S et al. 2022 ESC Guidelines on non-cardiac surgery. Eur Heart J 2022;43:3826-3924.',
  ],
  hardRules: c => {
    const out = ['Do not stop dual antiplatelet therapy within 6 months of a coronary stent (12 months after ACS) without the cardiologist.'];
    if (c.is('acb_indication', 'AF')) out.push('AF alone: do not bridge with heparin (BRIDGE: more bleeding, no fewer strokes).');
    return out;
  },
  plan: c => {
    const L = P.conditions.anticoagulation_bridging;
    const drug = String(c.a('acb_drug') ?? '');
    const high = c.is('acb_bleed_risk', 'High (major surgery, neuraxial block, free flap)');
    const crcl = c.num('acb_ex_crcl');
    const bridge = c.is('acb_indication', 'Mechanical mitral valve', 'VTE in the last 3 months');
    const out: TemplateLine[] = [
      problem('acb', `${drug || 'Anticoagulant / antiplatelet'} before surgery${bridge ? ' — BRIDGING NEEDED' : ''}`, { patient: L.name, urgency: 'soon' }),
      inv('acb_bloods', 'FBC, U&E (creatinine clearance), INR / clotting screen', 'Timing of the last dose and renal function', { testId: 'fbc_preop' }),
      ...counselAll('acb', L.counselling),
    ];
    if (drug === 'Warfarin') {
      out.push(proc('acb_warfarin', 'Warfarin: last dose 5 days before surgery (day −6); INR on day −1 — vitamin K 1–2 mg oral if INR 1.5 or more; restart the evening of surgery or next day at the usual dose if haemostasis secure', 'ACCP 2022', { urgency: 'soon', patient: L.options.stop }));
      if (bridge) out.push(med('acb_lmwh', { drug: 'Enoxaparin', dose: '1 mg/kg (treatment dose)', route: 'SC', frequency: 'twice daily', duration: 'from day −3 to the last dose 24 h before surgery; restart 48–72 h after high-bleeding-risk surgery (24 h after low) until INR in range',
        cautions: [crcl != null && crcl < 30 ? 'Creatinine clearance under 30: once daily or unfractionated heparin.' : 'Adjust for creatinine clearance under 30.', 'Check platelets.'] }, { why: 'Mechanical mitral valve or VTE in the last 3 months: bridge (ACCP 2022)', urgency: 'soon' }));
    } else if (/Rivaroxaban|Apixaban|Edoxaban/.test(drug)) out.push(proc('acb_doac', `${drug}: last dose ${high ? '2 days' : '1 day'} before surgery (skip 2 / 4 doses); no bridging; restart ${high ? '48–72 h' : '24 h'} after surgery when haemostasis is secure`, 'ACCP 2022 (PAUSE)', { urgency: 'soon', patient: L.options.stop }));
    else if (drug === 'Dabigatran') out.push(proc('acb_dabi', `Dabigatran: last dose ${crcl != null && crcl < 50 ? (high ? '4 days' : '2 days') : high ? '2 days' : '1 day'} before surgery (renal function decides); restart 24–72 h after`, 'ACCP 2022 (PAUSE)', { urgency: 'soon', patient: L.options.stop }));
    else if (drug === 'Aspirin alone') out.push(proc('acb_aspirin', 'Aspirin for secondary prevention: continue through most surgery; stop 7 days before only if bleeding would be catastrophic (intracranial, some free flaps) — surgeon and physician decide', 'ESC 2022'));
    else if (drug.startsWith('Clopidogrel')) out.push(refer('acb_dapt', 'P2Y12 inhibitor: discuss with cardiology; if stoppable, clopidogrel / ticagrelor 5 days before, prasugrel 7; continue aspirin', 'ESC 2022', { urgency: 'soon' }));
    out.push(proc('acb_vte', 'After surgery, until the anticoagulant is back in range: prophylactic LMWH per VTE risk', 'NICE NG89'));
    return out;
  },
  anticipatedComplications: [comp('periop_bleeding', 'Bleeding after surgery', 'urgent', 'first 72 h after restarting', ['Wound oozing, haematoma, falling Hb'], 'Hold the anticoagulant; pressure / return to theatre; reversal if severe'), comp('thromboembolism_off_anticoag', 'Thromboembolism while anticoagulation is stopped', 'emergency', 'the days off treatment', ['Stroke symptoms, leg swelling, breathlessness, valve sounds change'], 'Emergency imaging; restart treatment-dose anticoagulation when safe'), CX.vte],
  followUp: {
    items: [fuMeasure('inr_followup', 'INR', ''), fuCheck('anticoag_restarted', 'Anticoagulant restarted as planned', ['Yes', 'Not yet', 'Stopped by decision'])],
    reviewIntervalDays: 3,
    dischargeCriteria: ['Back on the usual anticoagulant in range with a secure wound'],
  },
};

// ── 10. Thyroid dysfunction ──────────────────────────────────────────────
/** Burch–Wartofsky point scale: entered score, else null (calculated from the full scale by the clinician). */
export const THYROID_MEDICAL: ConditionTemplate = {
  id: 'thyroid_medical', label: 'Thyroid dysfunction — overactive, underactive, storm', group: 'Internal medicine', prefix: 'thm_',
  synonyms: ['hyperthyroidism', 'thyrotoxicosis', 'Graves disease', 'hypothyroidism', 'myxoedema', 'thyroid storm'],
  complaintIds: ['thyroid_function'],
  suggestFor: ['palpitations', 'preop_medical'],
  history: {
    id: 'cond_thyroid_medical', title: 'Thyroid — direction',
    questions: [sel('thm_direction', 'Thyroid state', ['Overactive', 'Underactive', 'Not yet known'])],
  },
  exam: {
    id: 'cond_thyroid_medical_exam', title: 'Thyroid — results',
    questions: [numQ('thm_ex_tsh', 'TSH', 'mU/L'), numQ('thm_ex_ft4', 'Free T4', 'pmol/L')],
  },
  classification: { name: 'Thyroid storm: Burch–Wartofsky 45 or more (25–44 impending)', source: 'Burch HB, Wartofsky L. Endocrinol Metab Clin North Am 1993;22:263-277; ATA 2016 hyperthyroidism guideline; NICE NG145 (2019).' },
  sources: [
    'Ross DS et al. 2016 American Thyroid Association guidelines for hyperthyroidism and other causes of thyrotoxicosis. Thyroid 2016;26:1343-1421.',
    'NICE NG145. Thyroid disease: assessment and management (2019).',
    'Burch HB, Wartofsky L. Life-threatening thyrotoxicosis: thyroid storm. Endocrinol Metab Clin North Am 1993;22:263-277.',
  ],
  hardRules: c => (c.is('thm_direction', 'Overactive') ? ['No elective surgery until euthyroid (thyroid storm risk).'] : []),
  plan: c => {
    const L = P.conditions.thyroid_medical;
    const over = c.is('thm_direction', 'Overactive') || c.is('enx_tfts', 'TSH suppressed, high free T4 / T3');
    const under = c.is('thm_direction', 'Underactive') || c.is('enx_tfts', 'TSH high, low free T4');
    const bw = c.num('enx_burch');
    const storm = (bw != null && bw >= 45) || c.is('th_storm', 'Yes');
    const out: TemplateLine[] = [
      problem('thm', `${storm ? 'THYROID STORM' : over ? 'Hyperthyroidism' : under ? 'Hypothyroidism' : 'Possible thyroid dysfunction'}`, { patient: L.name, urgency: storm ? 'urgent' : 'routine' }),
      inv('thm_tft', 'TSH, free T4 (± free T3); TSH-receptor antibodies if overactive; FBC and LFT before antithyroid drugs', 'Diagnosis and baseline', { testId: 'thyroid' }),
      ...counselAll('thm', L.counselling),
    ];
    if (storm) out.push(refer('thm_storm', 'Thyroid storm: HDU / ICU — propylthiouracil 200 mg 4-hourly (or carbimazole), then Lugol’s iodine 1 hour later; propranolol (IV 1 mg or oral 40–80 mg 6-hourly); hydrocortisone 100 mg 8-hourly; cooling and fluids; treat the trigger', 'ATA 2016', { urgency: 'urgent' }));
    else if (over) {
      out.push(med('thm_carbimazole', { drug: 'Carbimazole', dose: '20–40 mg (then titrate down)', route: 'oral', frequency: 'once daily', duration: '12–18 months (Graves), review every 4–6 weeks', cautions: ['Sore throat, mouth ulcers or fever: stop and check FBC at once (agranulocytosis).', c.facts.pregnancy === 'confirmed' || c.facts.pregnancy === 'possible' ? 'PREGNANCY: propylthiouracil in the first trimester.' : 'Not in early pregnancy (use propylthiouracil).'] }, { why: 'Hyperthyroidism (NICE NG145)', patient: L.options.tablets }));
      out.push(med('thm_propranolol', { drug: 'Propranolol', dose: '40 mg', route: 'oral', frequency: 'three times daily', duration: 'until euthyroid', cautions: ['Not in asthma (use a calcium-channel blocker such as diltiazem).'] }, { why: 'Symptom control' }));
    } else if (under) out.push(med('thm_levo', { drug: 'Levothyroxine', dose: c.facts.elderly || hasPmh(c, 'heart_disease') ? '25 micrograms, increase slowly' : '1.6 micrograms/kg (often 75–100 micrograms)', route: 'oral', frequency: 'once daily on an empty stomach', duration: 'lifelong', cautions: ['Separate from iron and calcium by 4 hours.', 'Older patients / heart disease: start low, go slow.'] }, { why: 'Hypothyroidism (NICE NG145)', patient: L.options.tablets }));
    out.push(followUp('thm_review', 'In 6–8 weeks', 'Thyroid function and dose adjustment', 49, { patient: 'A thyroid blood test' }));
    return out;
  },
  anticipatedComplications: [comp('thyroid_storm', 'Thyroid storm', 'emergency', 'infection, surgery, stopping treatment', ['Fever, very fast heart / AF, agitation, vomiting, heart failure'], 'HDU / ICU: PTU, iodine, propranolol, hydrocortisone, cooling'), comp('agranulocytosis', 'Agranulocytosis on antithyroid drugs', 'emergency', 'first 3 months', ['Sore throat, mouth ulcers, fever'], 'Stop the drug; urgent FBC; antibiotics if neutropenic'), comp('af_new', 'Atrial fibrillation', 'urgent', 'while overactive', ['Irregular pulse, palpitations'], 'ECG; rate control; anticoagulation by CHA₂DS₂-VASc')],
  followUp: {
    items: [fuMeasure('tsh_followup', 'TSH', 'mU/L'), FU.weight, FU.adherence],
    reviewIntervalDays: 49,
    dischargeCriteria: ['Euthyroid on stable treatment: yearly thyroid function (primary care)'],
  },
};

// ── 11. Epilepsy ─────────────────────────────────────────────────────────
export const EPILEPSY: ConditionTemplate = {
  id: 'epilepsy', label: 'Seizures — first fit, epilepsy and status epilepticus (NICE NG217)', group: 'Internal medicine', prefix: 'epi_',
  synonyms: ['epilepsy', 'seizure', 'fits', 'convulsions', 'status epilepticus', 'first seizure'],
  complaintIds: ['seizure'],
  suggestFor: ['preop_medical', 'confusion'],
  history: {
    id: 'cond_epilepsy', title: 'Seizure — witness account',
    questions: [sel('epi_witness', 'Witness account obtained / video', ['Yes', 'No']), sel('epi_driving', 'Drives a vehicle / motorcycle', YNU)],
  },
  exam: {
    id: 'cond_epilepsy_exam', title: 'Seizure — glucose and tests',
    questions: [numQ('epi_ex_minutes', 'Minutes the current seizure has lasted', 'min')],
  },
  classification: { name: 'ILAE 2017 seizure types; status epilepticus: 5 minutes or more, or repeated without recovery', source: 'NICE NG217 Epilepsies in children, young people and adults (2022); ILAE 2017.' },
  sources: [
    'NICE NG217. Epilepsies in children, young people and adults (2022).',
    'Fisher RS et al. Operational classification of seizure types by the ILAE (2017).',
    'MHRA. Valproate: new safety and educational materials (2023–2024).',
  ],
  hardRules: c => {
    const out = ['Check capillary glucose in every fitting or post-ictal patient.'];
    if (c.facts.sex === 'female' && c.facts.ageYears != null && c.facts.ageYears >= 12 && c.facts.ageYears <= 55) out.push('Sodium valproate: do not start in a woman or girl who could become pregnant unless no alternative and a pregnancy prevention programme is in place (MHRA).');
    return out;
  },
  plan: c => {
    const L = P.conditions.epilepsy;
    const mins = c.num('epi_ex_minutes');
    const status = (mins != null && mins >= 5) || c.is('nmx_seizure_now', 'Over 5 minutes / repeated without recovery (status epilepticus)') || c.is('nm_seizure_duration', 'Over 5 minutes', 'Repeated without recovering in between', 'Still fitting');
    const first = c.is('nm_seizure_context', 'First ever fit');
    const out: TemplateLine[] = [
      problem('epi', `${status ? 'STATUS EPILEPTICUS' : first ? 'First seizure' : 'Epilepsy / seizure'}`, { patient: L.name, urgency: status ? 'urgent' : first ? 'soon' : 'routine' }),
      inv('epi_bloods', 'Glucose, U&E, calcium, magnesium, FBC; malaria test if febrile; drug levels if relevant', 'Provoked causes', { testId: 'eucr' }),
      inv('epi_ecg', '12-lead ECG', 'Cardiac cause of collapse (long QT, heart block)', { testId: 'ecg' }),
      ...counselAll('epi', L.counselling),
    ];
    if (status) {
      out.push(med('epi_benzo', { drug: 'Lorazepam (or Diazepam / Midazolam)', dose: 'lorazepam 4 mg IV (diazepam 10 mg IV / 10–20 mg rectal; midazolam 10 mg buccal)', route: 'IV / buccal / rectal', frequency: 'at 5 minutes; repeat once after 5–10 minutes', duration: 'acute', cautions: ['Watch breathing; have bag-valve-mask ready.'] }, { why: 'Status epilepticus (NICE NG217)', urgency: 'urgent' }));
      out.push(med('epi_second', { drug: 'Levetiracetam (or Phenytoin / Sodium Valproate)', dose: 'levetiracetam 60 mg/kg (max 4.5 g) over 10 min; phenytoin 20 mg/kg (max 50 mg/min, ECG monitored)', route: 'IV', frequency: 'once', duration: 'loading dose', cautions: ['If still fitting 30 min after the second-line drug: anaesthetic / ICU (RSI).'] }, { why: 'Established status after two benzodiazepine doses', urgency: 'urgent' }));
    }
    if (first) out.push(refer('epi_first', 'First seizure: neurology / first-fit review within 2 weeks; CT head (urgent if focal signs, head injury, anticoagulated, HIV, persistent confusion); EEG and MRI as advised', 'NICE NG217', { urgency: 'soon' }));
    if (c.is('epi_driving', 'Yes')) out.push(proc('epi_drive', 'Advise not to drive (or ride) until cleared — usually 6 months seizure-free after a first unprovoked seizure, 12 months for epilepsy (FRSC / DVLA standard)', 'NICE NG217'));
    if (c.has('pm_operation_risk')) out.push(proc('epi_periop', 'Surgery: give antiseizure medicines on time on the morning; IV levetiracetam / valproate / phenytoin if nil by mouth; avoid drugs that lower the seizure threshold (tramadol, pethidine)', 'NICE NG217'));
    out.push(followUp('epi_review', 'In 4–6 weeks', 'Seizure diary, adherence, side effects', 35, { patient: 'A review of your seizures and medicines' }));
    return out;
  },
  anticipatedComplications: [comp('status_epilepticus', 'Status epilepticus', 'emergency', 'any time (missed doses, infection, alcohol)', ['Seizure over 5 minutes or repeated without waking'], 'Benzodiazepine at 5 min, second dose, then levetiracetam / phenytoin; ICU'), comp('aspiration', 'Aspiration / injury during a seizure', 'urgent', 'during a seizure', ['Cough, fever, breathlessness after a fit; head or tongue injury'], 'Chest X-ray, antibiotics if pneumonia; treat injuries')],
  followUp: {
    items: [fuMeasure('seizure_count', 'Seizures since the last visit', ''), FU.adherence],
    reviewIntervalDays: 35,
    dischargeCriteria: ['Seizure-free on treatment: neurology / medical clinic yearly'],
  },
};

// ── 12. Chronic liver disease / hepatitis B ──────────────────────────────
export function childPugh(c: ConditionContext): { score: number; cls: 'A' | 'B' | 'C' } | null {
  const bili = c.num('abm_bilirubin'), alb = c.num('abm_albumin'), inr = c.num('abm_inr');
  if (bili == null || alb == null || inr == null) return null;
  let s = 0;
  s += bili < 34 ? 1 : bili <= 50 ? 2 : 3;
  s += alb > 35 ? 1 : alb >= 28 ? 2 : 3;
  s += inr < 1.7 ? 1 : inr <= 2.3 ? 2 : 3;
  s += c.is('abm_ascites', 'Tense') ? 3 : c.is('abm_ascites', 'Moderate (shifting dullness)', 'Mild (ultrasound only)') ? 2 : 1;
  s += c.is('abm_encephalopathy', 'Grade 3 (stuporous, rousable)', 'Grade 4 (coma)') ? 3 : c.is('abm_encephalopathy', 'Grade 1 (sleep reversal, mild confusion)', 'Grade 2 (drowsy, disoriented, flap)') ? 2 : 1;
  return { score: s, cls: s <= 6 ? 'A' : s <= 9 ? 'B' : 'C' };
}

export const LIVER_DISEASE: ConditionTemplate = {
  id: 'liver_disease', label: 'Chronic liver disease / hepatitis B (EASL, Baveno VII)', group: 'Internal medicine', prefix: 'cld_',
  synonyms: ['hepatitis B', 'chronic hepatitis', 'cirrhosis', 'liver cirrhosis', 'ascites', 'chronic liver disease'],
  complaintIds: ['liver_disease'],
  suggestFor: ['jaundice', 'abdominal_swelling', 'preop_medical'],
  history: {
    id: 'cond_liver_disease', title: 'Liver disease — hepatitis B markers',
    questions: [sel('cld_hbeag', 'HBeAg', ['Not done', 'Positive', 'Negative']), sel('cld_vl', 'HBV DNA', ['Not done', 'Under 2000 IU/mL', '2000 IU/mL or more'])],
  },
  exam: {
    id: 'cond_liver_disease_exam', title: 'Liver disease — ALT, AFP and imaging',
    questions: [numQ('cld_ex_alt', 'ALT', 'U/L'), exSel('cld_ex_us', 'Liver ultrasound', ['Not done', 'Normal', 'Coarse / nodular liver (cirrhosis)', 'Focal lesion', 'Splenomegaly / ascites']), exSel('cld_ex_afp', 'AFP', ['Not done', 'Normal', 'Raised'])],
  },
  classification: { name: 'Child–Pugh A / B / C and MELD; Baveno VII compensated / decompensated cirrhosis', source: 'Pugh RNH et al. Br J Surg 1973;60:646; EASL 2017 hepatitis B guidelines; de Franchis R et al. Baveno VII. J Hepatol 2022;76:959-974.' },
  sources: [
    'EASL 2017 Clinical Practice Guidelines on the management of hepatitis B virus infection. J Hepatol 2017;67:370-398.',
    'WHO. Guidelines for the prevention, diagnosis, care and treatment of people with chronic hepatitis B infection (2024).',
    'EASL 2018 Clinical Practice Guidelines for decompensated cirrhosis. J Hepatol 2018;69:406-460.',
    'de Franchis R et al. Baveno VII. J Hepatol 2022;76:959-974.',
  ],
  hardRules: c => {
    const out = ['Avoid NSAIDs, herbal medicines, sedatives and aminoglycosides in cirrhosis.'];
    const cp = childPugh(c);
    if (cp?.cls === 'C' || c.is('abm_child_pugh', 'C (10–15)')) out.push('Child–Pugh C: avoid elective surgery (high peri-operative mortality).');
    return out;
  },
  plan: c => {
    const L = P.conditions.liver_disease;
    const cp = childPugh(c);
    const cls = cp?.cls ?? (c.is('abm_child_pugh', 'C (10–15)') ? 'C' : c.is('abm_child_pugh', 'B (7–9)') ? 'B' : c.is('abm_child_pugh', 'A (5–6)') ? 'A' : null);
    const hbv = c.is('hp_hbv', 'HBsAg positive', 'Both') || c.is('abm_hepb', 'HBsAg positive', 'Both positive');
    const cirrhosis = c.is('cld_ex_us', 'Coarse / nodular liver (cirrhosis)') || cls != null;
    const sbp = c.is('abm_ascites_tap', 'Neutrophils 250/mm³ or more (SBP)');
    const enceph = c.is('abm_encephalopathy', 'Grade 2 (drowsy, disoriented, flap)', 'Grade 3 (stuporous, rousable)', 'Grade 4 (coma)');
    const ascites = c.is('abm_ascites', 'Moderate (shifting dullness)', 'Tense');
    const out: TemplateLine[] = [
      problem('cld', `Chronic liver disease${hbv ? ' — hepatitis B' : ''}${cirrhosis ? ' with cirrhosis' : ''}${cls ? `, Child–Pugh ${cls}${cp ? ` (${cp.score})` : ''}` : ''}${sbp ? ' — SBP' : ''}${enceph ? ' — ENCEPHALOPATHY' : ''}`, { patient: L.name, urgency: sbp || enceph ? 'urgent' : 'soon' }),
      inv('cld_bloods', 'LFT, albumin, INR, FBC (platelets), U&E, glucose; HBsAg, HBeAg, HBV DNA, anti-HCV, HIV; AFP', 'Severity and cause (EASL)', { testId: 'lft_albumin' }),
      inv('cld_us', 'Liver ultrasound with Doppler', 'Cirrhosis, HCC, portal hypertension', { testId: 'ultrasound' }),
      ...counselAll('cld', L.counselling),
      followUp('cld_hcc', 'Every 6 months', 'HCC surveillance: ultrasound ± AFP (cirrhosis, or hepatitis B with family history of HCC / over 40)', 180, { patient: 'A liver scan and blood test' }),
    ];
    if (hbv) out.push(proc('cld_tdf', 'Hepatitis B: start tenofovir (TDF 300 mg daily) if cirrhosis, or HBV DNA 2000 IU/mL or more with raised ALT, or family history of HCC (WHO 2024 widened criteria); test and vaccinate household and sexual contacts', 'WHO 2024; EASL 2017', { urgency: 'soon', patient: L.options.antiviral }));
    if (ascites) out.push(med('cld_spiro', { drug: 'Spironolactone (± Furosemide)', dose: '100 mg (+ furosemide 40 mg), increasing stepwise to 400 / 160 mg', route: 'oral', frequency: 'once daily', duration: 'long term', cautions: ['Salt restriction (no added salt); no fluid restriction unless sodium under 125.', 'Check U&E and sodium weekly at first.'] }, { why: 'Ascites (EASL 2018)' }));
    if (c.is('abm_ascites', 'Tense')) out.push(proc('cld_tap', 'Therapeutic paracentesis; give 8 g albumin per litre removed when more than 5 L', 'EASL 2018', { urgency: 'soon' }));
    if (sbp) out.push(med('cld_sbp', { drug: 'Ceftriaxone (or Cefotaxime) + Human Albumin 20%', dose: 'ceftriaxone 2 g daily; albumin 1.5 g/kg on day 1 and 1 g/kg on day 3', route: 'IV', frequency: 'daily', duration: '5–7 days', cautions: ['Then secondary prophylaxis (ciprofloxacin / co-trimoxazole).'] }, { why: 'Spontaneous bacterial peritonitis (EASL 2018)', urgency: 'urgent' }));
    if (enceph) out.push(med('cld_lactulose', { drug: 'Lactulose', dose: '20–30 mL', route: 'oral / NG', frequency: 'two to four times daily, to 2–3 soft stools a day', duration: 'until resolved, then prophylaxis', cautions: ['Find the trigger: infection, bleeding, constipation, sedatives, electrolytes.'] }, { why: 'Hepatic encephalopathy', urgency: 'urgent' }));
    if (cirrhosis) out.push(proc('cld_varices', 'Varices screen: endoscopy unless liver stiffness under 20 kPa and platelets over 150 (Baveno VII); carvedilol for clinically significant portal hypertension', 'Baveno VII'));
    if (c.has('pm_operation_risk')) out.push(proc('cld_periop', `Surgery: Child–Pugh ${cls ?? 'not yet calculated'} — A: proceed with care; B: optimise and only if necessary; C: avoid elective surgery. Correct clotting only if bleeding; avoid hepatotoxic and renally toxic drugs`, 'AASLD / EASL', { urgency: 'soon' }));
    return out;
  },
  anticipatedComplications: [comp('variceal_bleed', 'Variceal bleeding', 'emergency', 'any time with portal hypertension', ['Vomiting blood, black stool, collapse'], 'Upper GI bleed template: terlipressin, antibiotics, endoscopy'), comp('hepatic_encephalopathy', 'Hepatic encephalopathy', 'urgent', 'infection, bleeding, constipation, sedatives', ['Confusion, sleep reversal, flap'], 'Lactulose, treat the trigger'), comp('sbp', 'Spontaneous bacterial peritonitis', 'emergency', 'with ascites', ['Fever, abdominal pain, worsening confusion or kidneys'], 'Diagnostic tap; cephalosporin and albumin'), AKI],
  followUp: {
    items: [FU.weight, fuMeasure('bilirubin_followup', 'Bilirubin', 'µmol/L'), fuCheck('ascites_followup', 'Ascites', ['None', 'Mild', 'Moderate / tense']), FU.adherence],
    reviewIntervalDays: 90,
    dischargeCriteria: ['Long-term: hepatology / medical clinic every 3–6 months with 6-monthly HCC surveillance'],
  },
};

export const MEDICINE_CHRONIC_TEMPLATES: ConditionTemplate[] = [HYPERTENSION, DIABETES, CKD, HEART_FAILURE, ASTHMA_COPD, SICKLE_PERIOP, HIV_CARE, ANTICOAG_BRIDGING, THYROID_MEDICAL, EPILEPSY, LIVER_DISEASE];
