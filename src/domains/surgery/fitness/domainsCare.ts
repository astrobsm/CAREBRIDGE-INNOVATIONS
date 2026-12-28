/**
 * Care domains: nutrition (and the meal-plan targets), wound-healing
 * expectations, medicines, fasting and the post-operative plan. Pure.
 *
 * The nutrition rules reuse the nutrition engine (GLIM, MUST, refeeding risk,
 * wound-protocol targets, Holliday–Segar) rather than re-implementing them.
 */
import { calculateAdjustedBodyWeight } from '../../calculators/engine/calculationEngine';
import { assessRefeedingRisk, diagnoseGlim, screenMust, woundNutritionTargets } from '../../nutrition/engine';
import { isOlder } from './ageBands';
import { DomainBuilder, describe, fmt, type Ctx } from './context';
import { periopMedicineAdvice } from './medicines';
import { confirmedDoppler } from './readings';
import type { DomainResult, MealPlanTargets } from './types';

// ── Nutrition ────────────────────────────────────────────────────────────

export interface NutritionStatus { severe: boolean; moderate: boolean; refeedingHigh: boolean; label: string; espenHighRisk: string[] }

export function nutritionDomain(c: Ctx): { domain: DomainResult; status: NutritionStatus; targets: MealPlanTargets | null } {
  const i = c.i; const n = i.nutrition; const p = i.procedure;
  const b = new DomainBuilder('nutrition', 'Nutrition (and wound healing)', c.bandLabel);
  const status: NutritionStatus = { severe: false, moderate: false, refeedingHigh: false, label: 'Not assessed', espenHighRisk: [] };
  const alb = c.lab('albumin'); const crp = c.lab('crp'); const pre = c.lab('prealbumin');
  const inflamed = crp != null && crp > 10;
  const liverRenal = c.has('liverDisease') || c.has('cirrhosis') || (c.renal.egfr ?? 99) < 30;
  if (c.weightKg == null) b.miss({ key: 'weightKg', label: 'Weight (kg)', why: 'BMI, nutrition targets and doses.' });
  if (c.heightCm == null && !c.child) b.miss({ key: 'heightCm', label: 'Height (cm)', why: 'BMI and adjusted body weight.' });
  // ── Children: WHO z-scores, MUAC, STRONGkids ──
  if (c.child) {
    b.notValid('GLIM, MUST and NRS-2002 are adult tools — not applied to children (WHO z-scores, MUAC and STRONGkids are used).');
    const months = (c.i.patient.ageDays ?? 0) / 30.44;
    const muacSam = n.muacCm != null && months >= 6 && months < 60 && n.muacCm < 11.5;
    const muacMam = n.muacCm != null && months >= 6 && months < 60 && n.muacCm >= 11.5 && n.muacCm < 12.5;
    const z = n.whz ?? n.bmiForAgeZ ?? null;
    if (muacSam || (z != null && z < -3) || n.bilateralOedema) {
      status.severe = true; status.label = 'Severe acute malnutrition';
      b.find('optimise', `Severe acute malnutrition (${[muacSam && `MUAC ${n.muacCm} cm (<11.5)`, z != null && z < -3 && `z-score ${z} (< −3)`, n.bilateralOedema && 'bilateral pitting oedema'].filter(Boolean).join(', ')}): nutritional rehabilitation (WHO protocol, F-75 then F-100 / RUTF) before elective surgery; urgent surgery proceeds with nutrition support and refeeding precautions (WHO 2023).`, ['whoSam2023']);
    } else if (muacMam || (z != null && z < -2)) {
      status.moderate = true; status.label = 'Moderate acute malnutrition';
      b.find('precaution', `Moderate acute malnutrition (${muacMam ? `MUAC ${n.muacCm} cm` : `z-score ${z}`}): dietitian, supplementary feeding; plot growth.`, ['whoSam2023']);
    } else if (z != null || n.muacCm != null) status.label = 'No acute malnutrition on WHO criteria';
    if (z == null && n.muacCm == null) b.miss({ key: 'nutrition.whz', label: 'Weight-for-height / BMI-for-age z-score or MUAC', why: 'WHO malnutrition criteria.' });
    if (n.strongKids != null) {
      b.why(`STRONGkids ${n.strongKids} (${n.strongKids >= 4 ? 'high' : n.strongKids >= 1 ? 'medium' : 'low'} risk).`);
      if (n.strongKids >= 4) b.find('precaution', 'STRONGkids high risk: doctor and dietitian review; weigh twice a week.', []);
    } else b.miss({ key: 'nutrition.strongKids', label: 'STRONGkids score (admission risk tools)', why: 'Paediatric nutrition screen.' });
    b.mon('Children: weigh daily (fluids) and plot growth weekly.');
  } else {
    // ── Adults: MUST / MNA-SF, GLIM, ESPEN high metabolic risk ──
    const wl = n.weightLossPercent ?? null;
    const must = n.mustScore ?? screenMust({ bmi: c.bmi, weightLossPercent3to6m: wl, acuteDiseaseEffect: (n.reducedIntakeDays ?? 0) > 5 ? true : null }).value?.total ?? null;
    if (must != null) b.why(`MUST ${must} (${must >= 2 ? 'high' : must === 1 ? 'medium' : 'low'} risk)${n.mustScore == null ? ' — calculated from BMI and weight loss' : ''}.`);
    if (isOlder(c.band)) {
      if (n.mnaSf != null) { b.why(`MNA-SF ${n.mnaSf} (${n.mnaSf <= 7 ? 'malnourished' : n.mnaSf <= 11 ? 'at risk' : 'normal'}).`); if (n.mnaSf <= 7) status.moderate = true; }
      else b.miss({ key: 'nutrition.mnaSf', label: 'MNA-SF (65 and over)', why: 'Validated nutrition screen for older adults.' });
      if (n.calfCm != null && n.calfCm < 31) b.why(`Calf circumference ${n.calfCm} cm (<31): low muscle mass / sarcopenia likely.`);
    }
    const inflammation = c.has('sepsis') || c.has('activeInfection') || inflamed ? 'acute' : c.has('malignancy') || c.has('hiv') || c.has('ckd') ? 'chronic' : 'none';
    const glim = diagnoseGlim({
      ageYears: c.ageYears, weightLossPercent: wl, weightLossOverMonths: n.weightLossMonths ?? (wl != null ? 6 : null), bmi: c.bmi,
      muscleMass: n.reducedMuscle ? 'moderate_deficit' : (n.calfCm != null && n.calfCm < 31) ? 'moderate_deficit' : n.reducedMuscle === false ? 'normal' : null,
      intakePercentOfRequirement: n.intakePercent ?? null, reducedIntakeDays: n.reducedIntakeDays ?? null, chronicGiMalabsorption: n.giSymptoms ?? null,
      inflammation, screeningPositive: must != null ? must >= 1 || (n.mnaSf != null && n.mnaSf <= 11) : null,
    }).value;
    if (glim?.diagnosed) {
      const sev = glim.severity === 'stage2_severe';
      status.severe = status.severe || sev; status.moderate = true; status.label = sev ? 'Severe malnutrition (GLIM stage 2)' : 'Moderate malnutrition (GLIM stage 1)';
      b.why(`GLIM: phenotypic — ${glim.phenotypic.join(', ') || '—'}; aetiologic — ${glim.aetiologic.join(', ') || '—'}.`);
    } else if (glim?.diagnosed === false) status.label = 'No malnutrition on GLIM';
    b.r.cites.push('glim2019');
    // ESPEN 2025 "high metabolic risk"
    if (wl != null && wl > 10 && (n.weightLossMonths ?? 6) <= 6) status.espenHighRisk.push(`weight loss ${wl}% in 6 months`);
    if (c.bmi != null && c.bmi < 18.5) status.espenHighRisk.push(`BMI ${c.bmi}`);
    if (alb != null && alb < 30 && !liverRenal) status.espenHighRisk.push(`albumin ${alb} g/L`);
    if (status.espenHighRisk.length) status.severe = true;
    if (status.severe) {
      const major = p.grade === 'major' || p.grade === 'complex';
      b.find(major ? 'optimise' : 'precaution', `${status.label === 'Not assessed' ? 'Severe nutritional risk' : status.label}${status.espenHighRisk.length ? ` (ESPEN high metabolic risk: ${status.espenHighRisk.join(', ')})` : ''}: ${major ? 'nutrition support BEFORE elective major surgery even if it delays surgery — usually 10–14 days, at least 7 (ESPEN 2025 Rec 20): oral supplements first, then tube feeding, parenteral only if the gut cannot be used' : 'start oral nutritional supplements now; dietitian'}. Urgent or source-control surgery is not delayed: proceed and feed early.`, ['espen2025']);
    } else if (status.moderate || (must ?? 0) >= 1) b.find('precaution', `${status.moderate ? status.label : `MUST ${must}`}: dietitian review; oral nutritional supplements before and after surgery (ESPEN 2025 Rec 24).`, ['espen2025']);
    if (c.bmi != null && c.bmi >= 30) b.why(`BMI ${c.bmi}: obesity raises SSI and dehiscence risk; protein targets use adjusted body weight; do not start a weight-loss diet just before surgery.`);
  }
  // Albumin / prealbumin with CRP — interpreted together.
  if (alb != null) {
    b.why(describe(c, 'albumin'));
    if (alb < 30) b.why(inflamed ? `Albumin ${alb} g/L with CRP ${crp} mg/L: low albumin mostly reflects inflammation (a negative acute-phase protein) and illness severity — it predicts complications but is not a measure of intake; judge nutrition on intake and weight.` : `Albumin ${alb} g/L with ${crp == null ? 'no CRP' : `CRP ${crp}`}${liverRenal ? ' — liver or kidney disease also lowers it' : ': with no inflammation this supports protein-energy malnutrition (ESPEN high metabolic risk if <30 g/L)'}; higher risk of poor healing and SSI.`);
    if (crp == null && alb < 35) b.miss({ key: 'lab:crp', label: 'CRP', why: 'Inflammation confounds albumin and prealbumin.' });
  } else b.miss({ key: 'lab:albumin', label: 'Albumin (with CRP)', why: 'Nutrition and healing risk.' });
  if (pre != null) b.why(`Prealbumin ${pre} mg/L${inflamed ? ' — falls with inflammation; interpret with CRP' : ''} (half-life ~2 days; trend weekly at most).`);
  const lymph = c.lab('lymph'); if (lymph != null && lymph < 1.2) b.why(`Lymphocytes ${lymph} ×10⁹/L (<1.2): non-specific marker of malnutrition / immune suppression.`);
  const zinc = c.lab('zinc'); if (zinc != null && zinc < 70) b.rec(`Zinc ${zinc} mcg/dL (<70): zinc replacement for 10–14 days (deficiency only; no megadoses).`, ['epuap2019']);
  const vd = c.lab('vitaminD'); if (vd != null && vd < 20) b.rec(`25-OH vitamin D ${vd} ng/mL (<20): replace.`, ['espen2025']);
  // Refeeding (NICE CG32)
  if (!c.child) {
    const rf = assessRefeedingRisk({ bmi: c.bmi, weightLossPercent3to6m: n.weightLossPercent ?? null, littleOrNoIntakeDays: n.reducedIntakeDays ?? null,
      labs: { potassium: c.lab('k'), phosphate: c.lab('phosphate'), magnesium: c.lab('magnesium') },
      alcoholOrDrugHistory: c.has('alcoholExcess') || c.meds.classes.has('insulin') || c.meds.classes.has('diuretic') || c.has('chemotherapy') || null }).value;
    if (rf && (rf.level === 'high' || rf.level === 'extreme')) {
      status.refeedingHigh = true;
      b.find('precaution', `High refeeding risk (NICE CG32: ${[...rf.majorCriteria, ...rf.minorCriteria].join('; ')}): thiamine 200–300 mg daily and vitamin B co strong before and for 10 days after feeding starts; start at ${rf.level === 'extreme' ? 5 : 10} kcal/kg/day and build up over 4–7 days; replace K, PO₄ and Mg.`, ['cg32']);
      b.mon('Refeeding: K⁺, PO₄ and Mg²⁺ daily for the first 3 days of feeding (then 3 times a week until stable); fluid balance; ECG if electrolytes fall.');
    }
  } else if (status.severe) { status.refeedingHigh = true; b.mon('Severe malnutrition in a child: refeeding precautions — K⁺, PO₄, Mg²⁺ daily for 3 days when feeding starts.'); }
  // Targets → meal planner
  const targets = mealPlanTargets(c, status);
  if (targets) {
    b.value(targets.energyKcal ? `${targets.energyKcal.low}–${targets.energyKcal.high} kcal · ${targets.proteinG ? `${targets.proteinG.low}–${targets.proteinG.high} g protein` : 'protein —'}/day` : 'Targets need weight', status.label);
    for (const x of targets.basis) b.why(x);
  }
  b.rec('Minimise fasting; early oral feeding after surgery (clear fluids within hours, diet as tolerated — ESPEN 2025 / ERAS).', ['espen2025']);
  if ((p.grade === 'major' || p.grade === 'complex') && !(c.has('diabetes') && (c.lab('hba1c') ?? 0) > 8.5) && !c.child) b.rec('Pre-operative carbohydrate loading (evening before and up to 2 h before) if not diabetic or well controlled (ESPEN 2025 Rec 3).', ['espen2025']);
  if ((status.severe || status.moderate) && (p.grade === 'major' || p.grade === 'complex') && c.has('malignancy')) b.rec('Immunonutrition (arginine, omega-3, nucleotides) for 5–7 days before major cancer surgery in malnourished patients (ESPEN 2025 Rec 19/25).', ['espen2025']);
  b.rec('Start tube feeding if oral intake will be below 50% of needs for more than 7 days, or the patient cannot eat for 5 days or more (ESPEN 2025 Rec 9/28).', ['espen2025']);
  if (status.severe || status.moderate) b.rec('Continue oral nutritional supplements after discharge with dietitian follow-up (ESPEN 2025 Rec 33 — no fixed duration; review at each visit).', ['espen2025']);
  b.mon('Weight weekly (daily if fluid shifts); food and fluid intake chart; re-screen (MUST / MNA-SF / STRONGkids) weekly while an inpatient.');
  if (alb != null || pre != null) b.mon('Albumin / prealbumin trend only with CRP; prealbumin no more than weekly.');
  b.mon('Dietitian review if intake <50% for 3 days, weight falling, wound not healing, or on tube/parenteral feeding.');
  return { domain: b.done(), status, targets };
}

/** Energy / protein / fluid targets for the meal planner. */
export function mealPlanTargets(c: Ctx, status: NutritionStatus): MealPlanTargets | null {
  const i = c.i; const n = i.nutrition; const w = c.weightKg;
  if (w == null || c.ageYears == null) return null;
  const basis: string[] = []; const restrictions: string[] = [];
  const wound = !!n.largeWound || c.has('pressureInjury') || c.has('footUlcer') || c.has('diabeticFoot') || c.has('lowerLimbWound') || /debrid|graft|flap|ulcer|burn|wound/i.test(i.procedure.name);
  const indication: MealPlanTargets['indication'] = wound ? 'wound_healing' : status.severe || status.moderate ? 'preop_optimisation' : 'postop';
  if (c.has('diabetes')) restrictions.push('diabetic');
  if ((c.renal.egfr ?? 99) < 30 || c.has('dialysis')) restrictions.push('renal');
  if (i.allergies.length) restrictions.push(`allergies: ${i.allergies.join(', ')}`);
  if (c.has('sickleCell')) restrictions.push('sickle cell: generous fluids, folate');
  // Weight basis: adjusted body weight in obesity.
  let dosingW = w;
  if (!c.child && c.bmi != null && c.bmi >= 30 && c.heightCm && i.patient.sex) {
    const adj = calculateAdjustedBodyWeight(w, c.heightCm, i.patient.sex);
    if (adj) { dosingW = adj; basis.push(`BMI ${c.bmi}: adjusted body weight ${adj} kg used (actual ${w} kg).`); }
  }
  const t = woundNutritionTargets({ ageYears: c.ageYears, weightKg: dosingW, largeOrDeepWound: !!n.largeWound, ckdNonDialysis: (c.renal.egfr ?? 99) < 30 && !c.has('dialysis'),
    ...((c.renal.egfr ?? 99) < 30 && !c.has('dialysis') ? { ckdStage4to5: true } : {}) });
  let energy = t.energy.value; let protein = t.protein.value; let fluid = t.fluid.value;
  if (!wound && !c.child && !status.severe) {
    energy = { low: Math.round(25 * dosingW), high: Math.round(30 * dosingW) };
    protein = { low: Math.round(1.2 * dosingW), high: Math.round(1.5 * dosingW) };
    fluid = { low: Math.round(30 * dosingW), high: Math.round(35 * dosingW) };
    basis.push(`ESPEN 2025 peri-operative targets: 25–30 kcal/kg, protein 1.2–1.5 g/kg, fluid 30–35 mL/kg (${dosingW} kg).`);
  } else if (!c.child) basis.push(`Wound-healing / malnutrition targets (EPUAP 2019, practice wound protocol): 30–35 kcal/kg, protein 1.25–1.5 g/kg${n.largeWound ? ' (up to 2.0 for large or deep wounds)' : ''}, fluid about 1 mL/kcal (${dosingW} kg).`);
  else basis.push(`Child: protein 1.5–2.5 g/kg, fluid by Holliday–Segar (${dosingW} kg); energy from age-based needs + 10–20% — dietitian.`);
  if (!c.child && (c.renal.egfr ?? 99) < 30 && !c.has('dialysis')) {
    protein = { low: Math.round(0.8 * dosingW), high: Math.round(1.0 * dosingW) };
    basis.push('CKD G4–5 not on dialysis: protein 0.8–1.0 g/kg (KDIGO 2024 0.8 g/kg; up to 1.0 for wound healing with dietitian/nephrology).');
  }
  if (!c.child && c.has('dialysis')) {
    protein = { low: Math.round(1.0 * dosingW), high: Math.round(1.2 * dosingW) };
    basis.push('On maintenance dialysis: protein 1.0–1.2 g/kg (KDOQI 2020); fluid restricted to urine output + 500 mL.');
    fluid = null;
  }
  if (c.has('heartFailure')) basis.push('Heart failure: fluid allowance individualised (often restricted).');
  return { energyKcal: energy ?? null, proteinG: protein ?? null, fluidMl: fluid ?? null, basis, restrictions, indication };
}

// ── Wound-healing expectations ───────────────────────────────────────────

export function woundDomain(c: Ctx, nutrition: NutritionStatus): DomainResult {
  const i = c.i; const p = i.procedure;
  const b = new DomainBuilder('wound', 'Wound-healing expectations', c.bandLabel);
  const f: string[] = []; let score = 0;
  const add = (pts: number, t: string) => { score += pts; f.push(t); };
  const a1c = c.lab('hba1c'); const glu = c.lab('glucose');
  if (c.has('diabetes')) add(a1c != null && a1c > 8.5 ? 2 : 1, `diabetes${a1c != null ? ` (HbA1c ${a1c}%)` : ''} — hyperglycaemia impairs neutrophil function and collagen`);
  else if (glu != null && glu > 11) add(1, `hyperglycaemia (glucose ${glu})`);
  if (c.has('smoker')) add(2, 'smoking — vasoconstriction and hypoxia (flap and graft loss)');
  if (nutrition.severe) add(2, 'severe malnutrition'); else if (nutrition.moderate) add(1, 'malnutrition');
  const alb = c.lab('albumin'); if (alb != null && alb < 30) add(1, `albumin ${alb} g/L`);
  const hb = c.lab('hb'); if (hb != null && hb < 9) add(1, `anaemia (Hb ${hb}) — less oxygen delivery`);
  if (c.has('steroidUse') || c.meds.classes.has('steroid')) add(2, 'corticosteroids — inhibit inflammation and collagen synthesis');
  if (c.has('immunosuppressed') || c.meds.classes.has('immunosuppressant')) add(1, 'immunosuppression');
  if (c.has('hiv')) { const cd4 = c.lab('cd4'); const vl = c.lab('viralLoad'); add(cd4 != null && cd4 < 200 ? 2 : (vl != null && vl >= 200 ? 1 : 0), `HIV${cd4 != null ? ` (CD4 ${cd4})` : ''}${vl != null && vl >= 200 ? ', detectable viral load' : ''}`); }
  if (c.has('sickleCell')) add(1, 'sickle cell disease — microvascular occlusion; slower healing, leg ulcers');
  if (c.has('radiotherapySite')) add(2, 'previous radiotherapy to the site — fibrosis, poor blood supply');
  if (c.bmi != null && c.bmi >= 40) add(2, `BMI ${c.bmi} — SSI, seroma and dehiscence`); else if (c.bmi != null && c.bmi >= 30) add(1, `BMI ${c.bmi} — SSI and dehiscence`);
  if (c.has('activeInfection') || c.has('sepsis')) add(2, 'active infection');
  const dop = confirmedDoppler(i.doppler);
  const ischaemic = c.has('pad') || [dop?.right, dop?.left].some(l => l && ((l.abi != null && !l.nonCompressible && l.abi < 0.9) || (l.toePressureMmHg != null && l.toePressureMmHg < 30) || (l.tcpo2MmHg != null && l.tcpo2MmHg < 30)));
  if (ischaemic && (p.lowerLimb || p.foot)) add(3, 'limb ischaemia — perfusion-limited healing');
  else if (c.has('pad')) add(1, 'peripheral arterial disease');
  if ((c.renal.egfr ?? 99) < 30) add(1, 'advanced kidney disease (uraemia)');
  if (c.has('cirrhosis') || c.has('liverDisease')) add(1, 'liver disease');
  const zinc = c.lab('zinc'); if (zinc != null && zinc < 70) add(1, `zinc deficiency (${zinc} mcg/dL)`);
  const vd = c.lab('vitaminD'); if (vd != null && vd < 20) add(0, `vitamin D deficiency (${vd} ng/mL)`);
  if (i.nutrition.reducedMuscle || (i.nutrition.calfCm != null && i.nutrition.calfCm < 31)) add(1, 'sarcopenia');
  if (c.older) add((c.ageYears ?? 0) >= 80 ? 2 : 1, 'older age — slower epithelialisation, fragile skin, pressure areas');
  const expectation = score >= 6 ? 'high risk of delayed healing, dehiscence or SSI' : score >= 3 ? 'healing likely delayed; raised SSI risk' : 'normal healing expected';
  b.value(expectation[0].toUpperCase() + expectation.slice(1), `${f.length} factor${f.length === 1 ? '' : 's'}`);
  b.why(f.length ? `Factors: ${f.join('; ')}.` : 'No recorded factor that impairs healing.');
  b.why('Expectation score: a weighted count of recorded factors (practice convention, not a validated score) — read the factors, not the number.');
  b.r.cites.push('who2018ssi', 'ng125');
  if (score >= 6) b.find('precaution', `High risk of poor healing (${f.slice(0, 4).join('; ')}${f.length > 4 ? '…' : ''}): correct what can be corrected before elective surgery; consider staged closure, tension-free technique, drains and NPWT; closer wound review.`, ['who2018ssi', 'ng125']);
  else if (score >= 3) b.find('precaution', 'Healing likely slower than usual: optimise the modifiable factors and plan earlier wound reviews.', ['who2018ssi']);
  if (ischaemic && (p.foot || p.lowerLimb)) b.why('Perfusion-limited: debridement, minor amputation or graft is unlikely to heal without revascularisation (IWGDF 2023).');
  if (c.child) b.why('Children usually heal faster than adults; plan for scar maturation and growth (contractures across joints, hypertrophic or keloid scarring — common in pigmented skin; silicone and pressure therapy, follow-up through growth).');
  if (c.older) b.why('Older skin: thin and fragile — atraumatic dressings, avoid adhesive trauma, pressure-area care.');
  b.rec('SSI prevention (WHO 2018; NICE NG125): shower with soap the day before or on the day; no shaving (clippers on the day only if hair must go); antibiotic prophylaxis within 60–120 min before incision where indicated, re-dose for long cases; normothermia; glucose control; do not stop immunosuppressants routinely.', ['who2018ssi', 'ng125']);
  if (c.has('smoker')) b.rec('Stop smoking now — ≥4 weeks before flaps or grafts makes a large difference to healing.', ['whoTobacco2020']);
  b.mon('Wound review at 48–72 h (earlier if pain, fever or discharge); measure and photograph chronic wounds weekly (wound monitor trend).');
  return b.done();
}

// ── Medicines ────────────────────────────────────────────────────────────

export function medicinesDomain(c: Ctx): DomainResult {
  const i = c.i; const p = i.procedure;
  const b = new DomainBuilder('medicines', 'Medicines and allergies', c.bandLabel);
  b.value(`${i.medications.length} current medicine${i.medications.length === 1 ? '' : 's'}`, i.allergies.length ? `Allergies: ${i.allergies.join(', ')}` : 'No allergy recorded');
  if (!i.medications.length) b.miss({ key: 'medications', label: 'Current medicines', why: 'Anticoagulants, antiplatelets, diabetes drugs, steroids and ART change the plan.' });
  const advice = periopMedicineAdvice(c.meds, { bleedingRisk: p.bleedingRisk, crcl: c.renal.crcl, neuraxial: p.anaesthesia === 'neuraxial' || p.anaesthesia === 'peripheral_block', grade: p.grade });
  for (const a of advice) b.rec(a.text, a.cites);
  const antithrombotic = ['warfarin', 'apixaban', 'rivaroxaban', 'edoxaban', 'dabigatran', 'clopidogrel', 'ticagrelor', 'prasugrel'].some(x => c.meds.classes.has(x as never));
  if (antithrombotic) b.find('precaution', 'Antithrombotic interruption needs a dated plan (when to stop, when to restart) given to the patient in writing.', ['chest2022']);
  if (c.meds.classes.has('sglt2i')) b.find('precaution', 'SGLT2 inhibitor: hold before surgery (euglycaemic ketoacidosis risk).', ['sglt2uk2025']);
  if (!i.allergies.length) b.miss({ key: 'allergies', label: 'Allergies (or "no known drug allergy")', why: 'Antibiotic prophylaxis, latex, chlorhexidine, iodine.' });
  if (i.allergies.some(a => /latex/i.test(a))) b.find('precaution', 'Latex allergy: latex-free theatre, first on the list.', []);
  if (i.allergies.some(a => /penicillin/i.test(a))) b.rec('Penicillin allergy: choose prophylaxis accordingly (clarify the reaction).', ['ng125']);
  if (i.allergies.some(a => /chlorhex/i.test(a))) b.rec('Chlorhexidine allergy: povidone-iodine skin preparation; avoid chlorhexidine-coated lines.', ['ng125']);
  return b.done();
}

// ── Fasting ──────────────────────────────────────────────────────────────

export function fastingDomain(c: Ctx): DomainResult {
  const p = c.i.procedure;
  const b = new DomainBuilder('fasting', 'Fasting instructions', c.child ? 'Child (ESAIC 2022)' : 'Adult (ASA 2023 / ESPEN 2025)');
  if (p.anaesthesia === 'local') {
    b.value('Local anaesthetic only');
    b.rec('Local anaesthetic without sedation: fasting usually not needed — follow the local policy (fast as for GA if sedation or conversion to GA is possible).', ['asaFasting2023']);
  } else if (c.child) {
    b.value('6 – 4 – 3 – 1 h');
    b.rec('Solids and light meal: stop 6 h before; formula / cow\'s milk: 4 h; breast milk: 3 h; clear fluids (water, dilute juice): encourage up to 1 h before (ESAIC 2022).', ['esaic2022paed']);
  } else {
    b.value('Solids 6 h · clear fluids 2 h');
    b.rec('Solids / milk: stop 6 h before anaesthesia; clear fluids (water, clear carbohydrate drinks, black tea/coffee) up to 2 h before — do not fast longer than needed (ASA 2023; ESPEN 2025 Rec 2).', ['asaFasting2023', 'espen2025']);
  }
  if (c.has('sickleCell')) b.find('precaution', 'Sickle cell disease: start IV fluids when fasting starts (avoid dehydration).', ['nhlbi2014']);
  if (c.has('diabetes')) b.rec('Diabetes: first on the list; glucose check on arrival; hypoglycaemia treatment with clear glucose drinks is allowed.', ['cpoc2021dm']);
  if (c.meds.classes.has('glp1')) b.find('precaution', 'GLP-1 agonist: delayed gastric emptying — consider a full stomach (ultrasound / rapid sequence) despite fasting.', ['sglt2uk2025', 'ada2025']);
  return b.done();
}

// ── Post-operative expectations ──────────────────────────────────────────

export interface PostOpPlan { levelOfCare: string; lengthOfStay: string; lines: string[] }

export function postOpDomain(c: Ctx, ctx: { asa: number; rcri: number | null; osaHigh: boolean; nutrition: NutritionStatus; targets: MealPlanTargets | null; monitoring: string[] }): DomainResult {
  const i = c.i; const p = i.procedure;
  const b = new DomainBuilder('postop', 'Post-operative expectations and care', c.bandLabel);
  const pcwPrem = c.child && (i.patient.gestationAtBirthWeeks ?? 40) < 37 && (c.i.patient.ageDays ?? 9999) < 60 * 7;
  let care = 'Ward';
  if (ctx.asa >= 4 || (p.grade === 'complex' && (ctx.rcri ?? 0) >= 2) || p.cvRisk === 'high') care = 'HDU / ICU bed booked';
  else if (p.freeFlap) care = 'Flap-monitoring bed (HDU / step-down)';
  else if (ctx.osaHigh || pcwPrem) care = 'Monitored bed overnight (continuous SpO₂)';
  else if (p.grade === 'minor' && (p.anaesthesia === 'local' || p.anaesthesia === 'local_sedation' || p.anaesthesia === 'peripheral_block')) care = 'Day case';
  let los = p.grade === 'minor' ? 'Same day' : p.grade === 'intermediate' ? '1–2 days' : p.grade === 'major' ? '3–5 days' : '5–10 days';
  if ((c.older && (i.functional.cfs ?? 0) >= 5) || ctx.nutrition.severe) los += ' (longer: frailty / malnutrition)';
  if (care !== 'Day case' && p.grade === 'minor') los = 'Overnight';
  b.value(care, `Likely stay: ${los}`);
  const renalLow = (c.renal.egfr ?? 99) < 60;
  const analgesia = [
    c.child ? 'Weight-based paracetamol regularly' : 'Paracetamol 1 g 6-hourly (15 mg/kg if under 50 kg)',
    renalLow || c.has('sickleCell') && i.sickle.nephropathy || c.onAnticoagulant ? 'avoid NSAIDs (kidney / bleeding)' : 'NSAID short course if no contraindication',
    'local anaesthetic infiltration or a nerve block where possible',
    renalLow ? 'opioid only as rescue — prefer oxycodone or fentanyl over morphine in reduced eGFR; avoid pethidine' : 'opioid only as rescue (avoid pethidine)',
  ];
  if (c.older) analgesia.push('older patient: lower opioid doses, laxative, delirium watch');
  b.rec(`Multimodal analgesia: ${analgesia.join('; ')}.`, ['kdigo2024']);
  b.rec(`Mobilise ${p.freeFlap ? 'per the flap protocol (usually day 1–2)' : 'from day 0–1'}; VTE prophylaxis as in the VTE card.`, ['ash2019']);
  if (p.grade !== 'minor') b.rec('Drains: remove when output <30–50 mL/24 h; first dressing review 48–72 h unless soaked; sutures out 5–7 days (face), 10–14 days (trunk/limbs), longer over joints or with poor healing.', ['ng125']);
  b.rec(`Follow-up: wound review ${p.grade === 'minor' ? 'at 7–10 days' : 'at 1 week and 2 weeks'}; clinic at 4–6 weeks.`, []);
  if (c.has('sickleCell')) b.rec('Sickle cell: oxygen, fluids, incentive spirometry and early mobilisation; watch for acute chest syndrome and delayed haemolytic transfusion reaction (days 3–14).', ['nhlbi2014']);
  if (c.older) b.rec('Delirium watch (4AT daily), early mobilisation, continence without routine catheters, discharge planning and social support from admission.', ['cg103', 'cpocFrailty2021']);
  // Nutrition plan and monitoring paragraph
  const t = ctx.targets;
  const nut = t && t.energyKcal
    ? `Nutrition: energy ${t.energyKcal.low}–${t.energyKcal.high} kcal/day, protein ${t.proteinG ? `${t.proteinG.low}–${t.proteinG.high} g/day` : 'per dietitian'}, fluid ${t.fluidMl ? `${t.fluidMl.low}–${t.fluidMl.high} mL/day` : 'individualised'}${t.restrictions.length ? `; ${t.restrictions.join('; ')}` : ''}. Early oral feeding; oral supplements if intake <75% of target${ctx.nutrition.refeedingHigh ? '; refeeding precautions with daily K/PO₄/Mg for 3 days' : ''}; tube feeding if intake <50% for more than 7 days (ESPEN 2025).`
    : 'Nutrition: early oral feeding; record weight to set targets.';
  b.rec(nut, ['espen2025']);
  b.rec('Going home (home care): wound care and dressing changes taught to the patient/family; signs to return (fever, spreading redness, pus, wound opening, calf swelling, breathlessness, uncontrolled pain); medicines with a written restart plan; who to call.', []);
  for (const m of ctx.monitoring) b.mon(m);
  return b.done();
}
