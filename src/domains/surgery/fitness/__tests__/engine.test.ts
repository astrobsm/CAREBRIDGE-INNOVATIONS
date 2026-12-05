import { describe, expect, it } from 'vitest';
import { assessFitness } from '../engine';
import type { DomainId, FitnessAssessment, FitnessInputs } from '../types';
import { base, daysAgo, has, meds, proc, withLabs, years } from './fixtures';

const dom = (a: FitnessAssessment, id: DomainId) => a.domains.find(d => d.id === id)!;
const texts = (a: FitnessAssessment, id: DomainId) => dom(a, id).findings.map(f => f.text).join('\n');
const recs = (a: FitnessAssessment, id: DomainId) => dom(a, id).recommendations.join('\n');
const at = (i: FitnessInputs, ageYears: number, sex: 'male' | 'female' = 'male'): FitnessInputs => ({ ...i, patient: { ...i.patient, ageDays: years(ageYears), sex } });

describe('baseline', () => {
  it('a healthy 40-year-old for intermediate surgery may proceed', () => {
    const a = assessFitness(base());
    expect(a.verdict).toBe('proceed');
    expect(a.numbers.egfr).toBeGreaterThan(90);
    expect(a.missingEssential).toEqual([]);
  });
  it('every finding cites a known source', async () => {
    const { CITATIONS } = await import('../citations');
    const a = assessFitness(withLabs(base({ conditions: has('diabetes', 'hypertension', 'sickleCell', 'hiv') }), { hba1c: 9.5, inr: 1.6 }));
    for (const d of a.domains) for (const f of d.findings) for (const c of f.cites) expect(CITATIONS[c], `${d.id}: ${c}`).toBeTruthy();
  });
  it('missing essentials are listed, not guessed', () => {
    const i = base();
    const a = assessFitness({ ...i, patient: { ...i.patient, ageDays: null, weightKg: null }, vitals: {}, labs: {} });
    expect(a.missingEssential).toEqual(expect.arrayContaining(['Date of birth', 'Weight', 'Blood pressure']));
  });
  it('stale results are flagged with their age', () => {
    const i = withLabs(base(), { hb: 13.5 }, 120);
    const a = assessFitness(i);
    expect(dom(a, 'anaemia').explanation.join(' ')).toMatch(/STALE|120 days/i);
  });
  it('routine bloods go out of date after 14 days (practice decision, 5 Dec 2026)', async () => {
    const { LAB_META } = await import('../context');
    for (const k of ['hb', 'plt', 'inr', 'aptt', 'creatinine', 'urea', 'na', 'k'] as const) expect(LAB_META[k].staleDays, k).toBe(14);
    expect(LAB_META.inr.staleDaysOnAnticoagulant).toBe(1);
    expect(LAB_META.hba1c.staleDays).toBe(90);
    expect(texts(assessFitness(withLabs(base(), { hb: 13.5 }, 20)), 'anaemia')).toMatch(/out of date/i);
    expect(texts(assessFitness(withLabs(base(), { hb: 13.5 }, 10)), 'anaemia')).not.toMatch(/out of date/i);
  });
});

describe('clotting profile and D-dimer', () => {
  it('INR 1.6 before a neuraxial block → optimise (ASRA ≤1.4) with correction advice', () => {
    const a = assessFitness(withLabs(base({ procedure: proc({ anaesthesia: 'neuraxial' }) }), { inr: 1.6 }));
    expect(dom(a, 'bleeding').level).toBe('optimise');
    expect(texts(a, 'bleeding')).toMatch(/≤1\.4/);
    expect(texts(a, 'bleeding')).toMatch(/vitamin K/i);
    expect(a.verdict).toBe('optimise');
  });
  it('platelets 60 under a spinal → not neuraxial; platelets 40 → postpone', () => {
    const a = assessFitness(withLabs(base({ procedure: proc({ anaesthesia: 'neuraxial' }) }), { plt: 60 }));
    expect(['optimise', 'postpone']).toContain(dom(a, 'bleeding').level);
    expect(assessFitness(withLabs(base(), { plt: 40 })).verdict).toBe('postpone');
  });
  it('unexplained prolonged APTT → optimise (investigate)', () => {
    const a = assessFitness(withLabs(base(), { aptt: 55, apttControl: 30 }));
    expect(dom(a, 'bleeding').level).toBe('optimise');
    expect(texts(a, 'bleeding')).toMatch(/APTT/);
  });
  it('a DIC pattern scores ISTH overt DIC and postpones elective surgery', () => {
    const a = assessFitness(withLabs(base(), { plt: 45, ddimer: 9, inr: 1.7, fibrinogen: 0.8 }));
    expect(a.numbers.isthDic).toBeGreaterThanOrEqual(5);
    expect(texts(a, 'bleeding')).toMatch(/DIC/);
    expect(a.verdict).toBe('postpone');
  });
  it('D-dimer at age 70: 0.8 mg/L FEU is raised (cut-off 0.7), 0.6 is normal', () => {
    const raised = assessFitness(withLabs(at(base(), 70), { ddimer: 0.8 }));
    expect(dom(raised, 'vte').level).toBe('optimise');
    expect(texts(raised, 'vte')).toMatch(/age-adjusted/);
    expect(texts(raised, 'vte')).toMatch(/Wells/);
    const normal = assessFitness(withLabs(at(base(), 70), { ddimer: 0.6 }));
    expect(texts(normal, 'vte')).not.toMatch(/above/);
    // The same 0.6 at age 40 is raised (fixed 0.5 cut-off).
    expect(texts(assessFitness(withLabs(base(), { ddimer: 0.6 })), 'vte')).toMatch(/above/);
  });
});

describe('ECG and lipids', () => {
  it('confirmed ECG findings drive the cardiac recommendation (complete heart block → postpone)', () => {
    const a = assessFitness(base({ ecg: { origin: 'assisted', at: daysAgo(2), rhythm: 'sinus', avBlock: 'complete', confirm: { rhythm: 'confirmed', avBlock: 'confirmed' } } }));
    expect(dom(a, 'cardiac').level).toBe('postpone');
  });
  it('an unconfirmed assisted reading is NOT used', () => {
    const a = assessFitness(base({ ecg: { origin: 'assisted', at: daysAgo(2), avBlock: 'complete', qtcMs: 540, confirm: { avBlock: 'draft', qtcMs: 'draft' } } }));
    expect(dom(a, 'cardiac').level).toBe('info');
    const rejected = assessFitness(base({ ecg: { origin: 'assisted', at: daysAgo(2), avBlock: 'complete', confirm: { avBlock: 'rejected' } } }));
    expect(dom(rejected, 'cardiac').level).toBe('info');
  });
  it('QTc >500 on ondansetron/haloperidol → optimise, names the QT drugs and advises against ondansetron', () => {
    const a = assessFitness(base({ medications: meds('Ondansetron 4 mg', 'Haloperidol 1 mg'), ecg: { origin: 'manual', at: daysAgo(1), qtcMs: 520, qtcMethod: 'Fridericia' } }));
    expect(dom(a, 'cardiac').level).toBe('optimise');
    expect(texts(a, 'cardiac')).toMatch(/ondansetron/i);
    expect(texts(a, 'cardiac')).toMatch(/haloperidol/i);
  });
  it('lipids: Friedewald LDL calculated; TG >10 flagged; lipids never postpone', () => {
    const a = assessFitness(withLabs(base(), { tc: 6.0, hdl: 1.0, tg: 2.2 }));
    expect(dom(a, 'cardiac').explanation.join(' ')).toMatch(/Friedewald/);
    expect(dom(a, 'cardiac').level).toBe('info');
    const high = assessFitness(withLabs(base(), { tc: 9, hdl: 0.7, tg: 12 }));
    expect(texts(high, 'cardiac')).toMatch(/Triglycerides 12/);
    expect(['proceed', 'proceed_with_precautions']).toContain(high.verdict);
    expect(dom(high, 'cardiac').explanation.join(' ')).toMatch(/not calculable/);
  });
  it('ECG indicated but missing for an older patient having major surgery', () => {
    const a = assessFitness(at(base({ procedure: proc({ grade: 'major', cvRisk: 'intermediate' }), conditions: has('hypertension') }), 70));
    expect(texts(a, 'cardiac')).toMatch(/Pre-operative ECG/);
  });
});

describe('Doppler and WIfI (diabetic foot)', () => {
  const foot = (over: Partial<FitnessInputs> = {}) => base({ conditions: has('diabetes', 'diabeticFoot'), procedure: proc({ name: 'Debridement of foot ulcer', foot: true, lowerLimb: true }), ...over });
  it('ABI 0.6 with toe pressure 25 (confirmed) → severe ischaemia → optimise (revascularisation assessment)', () => {
    const a = assessFitness(foot({ foot: { wound: 2, infection: 1 }, doppler: { origin: 'manual', at: daysAgo(5), right: { abi: 0.6, toePressureMmHg: 25 } } }));
    expect(dom(a, 'perfusion').level).toBe('optimise');
    expect(texts(a, 'perfusion')).toMatch(/revasc/i);
    expect(a.numbers.wifiStage).toBe(4);
  });
  it('ABI 1.4 with a normal TBI: non-compressible, ABI not relied on, perfusion adequate', () => {
    const a = assessFitness(foot({ foot: { wound: 1, infection: 1 }, doppler: { origin: 'manual', at: daysAgo(5), right: { brachialMmHg: 130, dpMmHg: 182, ptMmHg: 185, toePressureMmHg: 100 } } }));
    expect(dom(a, 'perfusion').explanation.join(' ') + texts(a, 'perfusion')).toMatch(/non-compressible/i);
    expect(['info', 'precaution']).toContain(dom(a, 'perfusion').level);
  });
  it('an unconfirmed assisted Doppler is not used', () => {
    const a = assessFitness(foot({ foot: { wound: 2, infection: 1 }, doppler: { origin: 'assisted', right: { abi: 0.3, toePressureMmHg: 10 }, confirm: { right: 'draft' } } }));
    expect(texts(a, 'perfusion')).not.toMatch(/revasc/i);
    expect(a.numbers.wifiStage).toBeUndefined();
  });
  it('an infected foot needing source control proceeds despite severe ischaemia', () => {
    const a = assessFitness(foot({ procedure: proc({ name: 'Incision and drainage, foot abscess', foot: true, lowerLimb: true, sourceControl: true, urgency: 'urgent' }), foot: { wound: 2, infection: 3 }, doppler: { origin: 'manual', at: daysAgo(2), right: { abi: 0.5, toePressureMmHg: 20 } } }));
    expect(dom(a, 'perfusion').level).toBe('precaution');
    expect(texts(a, 'perfusion')).toMatch(/must NOT be delayed/);
    expect(['proceed', 'proceed_with_precautions']).toContain(a.verdict);
  });
  it('DVT on the venous Doppler feeds the VTE card', () => {
    const a = assessFitness(foot({ doppler: { origin: 'manual', at: daysAgo(2), left: { dvt: true } } }));
    expect(dom(a, 'vte').level).toBe('postpone');
  });
});

describe('age: paediatric and older patients', () => {
  it('a neonate: Caprini and RCRI not applied, neonatal ranges, weight-based', () => {
    const i = base({ patient: { ageDays: 10, sex: 'female', weightKg: { value: 3.2, source: 'record', at: daysAgo(1) } }, labs: { hb: { value: 15, source: 'record', at: daysAgo(1) } } });
    const a = assessFitness(i);
    expect(a.ageBand).toMatch(/[Nn]eonate/);
    expect(a.numbers.caprini).toBeUndefined();
    expect(a.numbers.rcri).toBeUndefined();
    expect(dom(a, 'vte').notValidated.join(' ')).toMatch(/Caprini/);
    expect(dom(a, 'paediatric').applicable).toBe(true);
  });
  it('a 3-year-old: WHO Hb cut-off 11, APLS vitals, Holliday–Segar fluids, paediatric doses', () => {
    const i = withLabs(base({ patient: { ageDays: years(3), sex: 'male', weightKg: { value: 14, source: 'record', at: daysAgo(1) }, heightCm: { value: 95, source: 'record', at: daysAgo(1) } } }), { hb: 10.5 });
    const a = assessFitness(i);
    expect(dom(a, 'anaemia').ageBand).toMatch(/24–59|2–4/);
    expect(dom(a, 'anaemia').level).not.toBe('info');
    expect(recs(a, 'paediatric')).toMatch(/paracetamol/i);
    expect(dom(a, 'paediatric').explanation.join(' ') + recs(a, 'paediatric')).toMatch(/Holliday|mL\/h/);
    expect(dom(a, 'renal').grade).toBe('Bedside Schwartz 2009');
  });
  it('an adolescent (15) uses adult Hb cut-offs but Caprini is not validated under 16', () => {
    const a = assessFitness(at(base(), 15));
    expect(a.numbers.caprini).toBeUndefined();
    expect(dom(a, 'vte').notValidated.join(' ')).toMatch(/Caprini/);
  });
  it('a 70-year-old: older-adult band and the ECG/frailty prompts', () => {
    const a = assessFitness(at(base({ procedure: proc({ grade: 'major', cvRisk: 'intermediate' }) }), 70));
    expect(a.ageBand).toMatch(/65/);
    expect(dom(a, 'frailty').applicable).toBe(true);
    expect(dom(a, 'frailty').missing.map(m => m.key).join(' ')).toMatch(/cfs/i);
  });
  it('an 85-year-old with CFS 6 and dementia: optimise (CGA), delirium plan, capacity', () => {
    const a = assessFitness(at(base({ conditions: has('dementia'), functional: { cfs: 6, capacity: 'unknown' }, procedure: proc({ grade: 'major' }) }), 85, 'female'));
    expect(dom(a, 'frailty').level).toBe('optimise');
    expect(texts(a, 'frailty') + recs(a, 'frailty')).toMatch(/delirium/i);
    expect(texts(a, 'frailty') + recs(a, 'frailty')).toMatch(/capacity/i);
  });
  it('an ex-premature infant at 50 weeks post-conceptional age: apnoea precaution, overnight monitoring', () => {
    // Born at 30 weeks, now 20 weeks old → PCA 50 weeks.
    const a = assessFitness(base({ patient: { ageDays: 140, sex: 'male', gestationAtBirthWeeks: 30, weightKg: { value: 5, source: 'record', at: daysAgo(1) } }, labs: { hb: { value: 11, source: 'record', at: daysAgo(1) } } }));
    expect(dom(a, 'respiratory').level).not.toBe('info');
    expect(texts(a, 'respiratory') + recs(a, 'respiratory')).toMatch(/apnoea/i);
  });
});

describe('nutrition', () => {
  it('severe malnutrition (GLIM) before major elective surgery → optimise 7–14 days (ESPEN)', () => {
    const i = base({ procedure: proc({ grade: 'major', name: 'Free flap reconstruction', freeFlap: true }), patient: { ...base().patient, weightKg: { value: 50, source: 'record', at: daysAgo(1) } }, nutrition: { weightLossPercent: 16, weightLossMonths: 6, intakePercent: 40, reducedIntakeDays: 14 } });
    const a = assessFitness(withLabs(i, { albumin: 28 }));
    expect(dom(a, 'nutrition').level).toBe('optimise');
    expect(texts(a, 'nutrition')).toMatch(/14 days|7/);
  });
  it('the same patient for urgent debridement: do not delay — feed in parallel', () => {
    const i = base({ procedure: proc({ grade: 'intermediate', name: 'Debridement of necrotising wound', sourceControl: true, urgency: 'urgent' }), patient: { ...base().patient, weightKg: { value: 50, source: 'record', at: daysAgo(1) } }, nutrition: { weightLossPercent: 16, weightLossMonths: 6, intakePercent: 40, reducedIntakeDays: 14 } });
    const a = assessFitness(i);
    expect(dom(a, 'nutrition').level).toBe('precaution');
    expect(texts(a, 'nutrition')).toMatch(/not delayed|do not delay/);
  });
  it('low albumin with a high CRP is read as inflammation, not malnutrition', () => {
    const a = assessFitness(withLabs(base(), { albumin: 26, crp: 120 }));
    expect(dom(a, 'nutrition').explanation.join(' ') + texts(a, 'nutrition')).toMatch(/inflamma/i);
  });
  it('protein: CKD G4 not on dialysis 0.8–1.0 g/kg; haemodialysis 1.0–1.2 g/kg and no fluid target', () => {
    const ckd = assessFitness(withLabs(at(base({ conditions: has('ckd') }), 60), { creatinine: 300 }));
    expect(ckd.mealPlan?.proteinG?.low).toBeCloseTo(0.8 * 75, -1);
    expect(ckd.mealPlan?.proteinG?.high).toBeCloseTo(1.0 * 75, -1);
    const hd = assessFitness(withLabs(at(base({ conditions: has('ckd', 'dialysis') }), 60), { creatinine: 700 }));
    expect(hd.mealPlan?.proteinG?.low).toBeCloseTo(1.0 * 75, -1);
    expect(hd.mealPlan?.proteinG?.high).toBeCloseTo(1.2 * 75, -1);
    expect(hd.mealPlan?.fluidMl).toBeNull();
  });
  it('obesity: targets on the adjusted body weight', () => {
    const i = base({ patient: { ...base().patient, weightKg: { value: 130, source: 'record', at: daysAgo(1) }, heightCm: { value: 170, source: 'record', at: daysAgo(1) } } });
    const a = assessFitness(i);
    expect(a.mealPlan?.basis.join(' ')).toMatch(/adjusted/i);
    expect(a.mealPlan!.proteinG!.high).toBeLessThan(1.5 * 130);
  });
  it('a child with MUAC in the SAM range → optimise, refer', () => {
    const a = assessFitness(base({ patient: { ageDays: years(2), sex: 'female', weightKg: { value: 8, source: 'record', at: daysAgo(1) }, heightCm: { value: 80, source: 'record', at: daysAgo(1) } }, nutrition: { muacCm: 11.0 }, labs: { hb: { value: 11.5, source: 'record', at: daysAgo(1) } } }));
    expect(dom(a, 'nutrition').level).toBe('optimise');
    expect(texts(a, 'nutrition')).toMatch(/SAM|severe acute malnutrition/i);
  });
  it('refeeding risk: thiamine, cautious calories, daily K/PO4/Mg (NICE CG32)', () => {
    const i = base({ patient: { ...base().patient, weightKg: { value: 45, source: 'record', at: daysAgo(1) } }, nutrition: { weightLossPercent: 16, weightLossMonths: 4, reducedIntakeDays: 12, intakePercent: 10 } });
    const a = assessFitness(withLabs(i, { phosphate: 0.6, k: 3.3 }));
    const all = texts(a, 'nutrition') + recs(a, 'nutrition') + (dom(a, 'nutrition').monitoring ?? []).join(' ');
    expect(all).toMatch(/refeeding/i);
    expect(all).toMatch(/thiamine/i);
    expect(a.monitoring.join(' ')).toMatch(/PO₄/);
  });
});

describe('sickle cell disease', () => {
  const scd = (genotype: string, hb: number, p = proc({ grade: 'intermediate', anaesthesia: 'general' })) =>
    assessFitness(withLabs(base({ conditions: has('sickleCell'), sickle: { genotype: { value: genotype, source: 'record' } }, procedure: p }), { hb }));
  it('HbSS, Hb 7.5, intermediate surgery under GA → transfuse to about 10 g/dL and involve haematology', () => {
    const a = scd('SS', 7.5);
    expect(dom(a, 'sickle').level).toBe('optimise');
    expect(texts(a, 'sickle') + recs(a, 'sickle')).toMatch(/10 g\/dL/);
    expect(texts(a, 'sickle') + recs(a, 'sickle')).toMatch(/haematolog/i);
    expect(dom(a, 'sickle').cites).toEqual(expect.arrayContaining(['taps2013']));
  });
  it('HbAS (trait): no pre-operative transfusion', () => {
    const a = scd('AS', 13);
    expect(dom(a, 'sickle').level).toBe('info');
    expect(texts(a, 'sickle') + recs(a, 'sickle')).not.toMatch(/transfuse to/i);
  });
  it('HbSS for a minor procedure under local anaesthesia: no transfusion, precautions only', () => {
    const a = scd('SS', 7.5, proc({ grade: 'minor', anaesthesia: 'local', bleedingRisk: 'minimal' }));
    expect(['info', 'precaution']).toContain(dom(a, 'sickle').level);
  });
});

describe('HIV', () => {
  const hiv = (over: Partial<FitnessInputs>, labs: Record<string, number>) => assessFitness(withLabs(base({ conditions: has('hiv'), ...over }), labs as never));
  it('undetectable viral load and CD4 450 → proceed', () => {
    const a = hiv({ hiv: { onArt: true, regimen: 'TLD', adherenceGood: true }, medications: meds('Tenofovir/lamivudine/dolutegravir') }, { cd4: 450, viralLoad: 20 });
    expect(dom(a, 'hiv').level).toBe('info');
    expect(recs(a, 'hiv')).toMatch(/ART|antiretroviral/i);
  });
  it('CD4 90 with a detectable viral load before an elective free flap → optimise', () => {
    const a = hiv({ procedure: proc({ grade: 'major', name: 'Free flap', freeFlap: true }), hiv: { onArt: true } }, { cd4: 90, viralLoad: 15000 });
    expect(dom(a, 'hiv').level).toBe('optimise');
    expect(a.verdict).toBe('optimise');
  });
  it('ritonavir with midazolam and fentanyl: interaction flags', () => {
    const a = hiv({ hiv: { onArt: true }, medications: meds('Lopinavir/ritonavir', 'Midazolam', 'Fentanyl') }, { cd4: 500, viralLoad: 20 });
    const t = texts(a, 'hiv');
    expect(t).toMatch(/midazolam/i);
    expect(t).toMatch(/fentanyl/i);
    expect(dom(a, 'hiv').level).not.toBe('info');
  });
  it('tenofovir (TDF) with an NSAID at eGFR ~50: flag', () => {
    const a = hiv({ hiv: { onArt: true }, medications: meds('Tenofovir disoproxil fumarate', 'Diclofenac') }, { cd4: 500, viralLoad: 20, creatinine: 145 });
    expect(a.numbers.egfr).toBeLessThan(60);
    expect(texts(a, 'hiv')).toMatch(/NSAID|diclofenac/i);
  });
});

describe('urgency', () => {
  it('an emergency turns deferrable optimise/postpone findings into "correct in parallel"', () => {
    const a = assessFitness(withLabs(base({ procedure: proc({ urgency: 'emergency' }) }), { hb: 7.0 }));
    expect(a.verdict).not.toBe('postpone');
    expect(a.urgencyNote).toMatch(/parallel/);
  });
});
