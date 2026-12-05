/**
 * Core domains: ASA suggestion, kidney, cardiac (with ECG and lipids),
 * bleeding (with the clotting profile), VTE (with D-dimer) and anaemia. Pure.
 * Every threshold carries its citation id (citations.ts).
 */
import { calculateCapriniScore, type CapriniInput } from '../../calculators/engine/calculationEngine';
import { hbCutoff, vitalRange, postConceptionalWeeks } from './ageBands';
import { akiStage, calcLdl, ddimerCutoff, isthDic, rcri } from './calculators';
import { DomainBuilder, describe, fmt, missingLab, ng45Needs, type Ctx } from './context';
import { qtDrugs, hasAntiplatelet } from './medicines';
import { confirmedDoppler, confirmedEcg } from './readings';
import type { DomainResult } from './types';

// ── ASA physical status (suggestion) ─────────────────────────────────────

export function suggestAsa(c: Ctx): { asa: 1 | 2 | 3 | 4 | 5; emergency: boolean; reasons: string[] } {
  const i = c.i; const r: Array<[number, string]> = [];
  const hba1c = c.lab('hba1c'); const sbp = i.vitals.sbp?.value ?? null;
  const pcw = postConceptionalWeeks(i.patient.ageDays, i.patient.gestationAtBirthWeeks);
  // IV
  const miDays = daysSince(i.cardiac.recentMi?.date, c.now);
  if (miDays != null && miDays < 90) r.push([4, 'MI within 3 months']);
  const pciDays = daysSince(i.cardiac.pci?.date, c.now);
  if (pciDays != null && pciDays < 90) r.push([4, 'Coronary stent within 3 months']);
  if (c.has('severeValve')) r.push([4, 'Severe valve disease']);
  if (c.has('sepsis')) r.push([4, 'Sepsis']);
  if (c.has('ckd') && !c.has('dialysis') && (c.renal.egfr ?? 99) < 15) r.push([4, 'End-stage kidney disease not on regular dialysis']);
  if (c.has('heartFailure') && c.i.functional.metsAtLeast4 === false) r.push([4, 'Heart failure with poor functional capacity (severely reduced EF to be confirmed)']);
  // III
  if (c.has('diabetes') && hba1c != null && hba1c > 8.5) r.push([3, `Poorly controlled diabetes (HbA1c ${hba1c}%)`]);
  if (c.has('hypertension') && sbp != null && sbp >= 160) r.push([3, `Poorly controlled hypertension (SBP ${sbp})`]);
  if (c.has('copd')) r.push([3, 'COPD']);
  if (c.bmi != null && c.bmi >= 40) r.push([3, `BMI ${c.bmi} (≥40)`]);
  if (c.has('dialysis')) r.push([3, 'ESRD on regular dialysis']);
  if (c.has('alcoholExcess')) r.push([3, 'Alcohol dependence / abuse']);
  if (c.has('cirrhosis')) r.push([3, 'Liver cirrhosis / active hepatitis']);
  if (c.has('heartFailure')) r.push([3, 'Heart failure (moderately reduced EF)']);
  if ((miDays != null && miDays >= 90) || c.has('cerebrovascular') || c.has('ihd')) r.push([3, 'History of MI, stroke/TIA or coronary disease (>3 months)']);
  if (c.child && c.has('insulinTreated')) r.push([3, 'Insulin-dependent diabetes (child)']);
  if (c.child && c.has('malnutrition')) r.push([3, 'Malnutrition (child)']);
  if (pcw != null && pcw < 60 && (i.patient.gestationAtBirthWeeks ?? 40) < 37) r.push([3, `Ex-premature infant, post-conceptional age ${pcw} weeks (<60)`]);
  if (i.patient.ageDays != null && i.patient.ageDays < 42 && (i.patient.gestationAtBirthWeeks ?? 40) >= 37) r.push([3, 'Full-term infant under 6 weeks']);
  if (c.has('osa') && i.stopBang && c.child) r.push([3, 'Obstructive sleep apnoea (child: severe = III, mild/moderate = II)']);
  // II
  if (c.has('smoker')) r.push([2, 'Current smoker']);
  if (i.patient.pregnant) r.push([2, 'Pregnancy']);
  if (c.bmi != null && c.bmi > 30 && c.bmi < 40) r.push([2, `Obesity (BMI ${c.bmi})`]);
  if (c.has('diabetes') && !(hba1c != null && hba1c > 8.5)) r.push([2, 'Diabetes, controlled or control not known']);
  if (c.has('hypertension') && !(sbp != null && sbp >= 160)) r.push([2, 'Hypertension, controlled']);
  if (c.has('asthma')) r.push([2, 'Asthma / mild lung disease']);
  if (c.has('epilepsy')) r.push([2, 'Epilepsy (well controlled)']);
  if (c.has('congenitalHeart')) r.push([2, 'Congenital heart disease (II if asymptomatic; higher if symptomatic)']);
  if (c.has('hiv')) r.push([2, 'HIV (not in the ASA examples; II if well controlled is a judgement — III if advanced)']);
  if (c.has('sickleCell')) r.push([2, 'Sickle cell disease (not in the ASA examples; II–III by severity is a judgement)']);
  if (c.has('ckd') && !c.has('dialysis')) r.push([2, 'Chronic kidney disease']);
  const asa = (r.length ? Math.max(...r.map(x => x[0])) : 1) as 1 | 2 | 3 | 4;
  return { asa, emergency: i.procedure.urgency === 'emergency' || i.procedure.urgency === 'urgent', reasons: r.filter(x => x[0] === asa).map(x => x[1]).concat(r.filter(x => x[0] !== asa).map(x => `${x[1]} (ASA ${x[0]})`)) };
}

export function daysSince(date: string | null | undefined, now: string): number | null {
  if (!date) return null;
  const t = new Date(date).getTime();
  return Number.isFinite(t) ? Math.floor((new Date(now).getTime() - t) / 86_400_000) : null;
}

export function asaDomain(c: Ctx): DomainResult {
  const a = suggestAsa(c);
  const b = new DomainBuilder('asa', 'ASA physical status (suggested)', c.bandLabel);
  b.value(`ASA ${a.asa}${a.emergency ? 'E' : ''}`, 'Suggestion — the anaesthetist assigns the class');
  for (const x of a.reasons) b.why(x);
  if (!a.reasons.length) b.why('No systemic disease recorded.');
  b.find(a.asa >= 3 ? 'precaution' : 'info', `Suggested ASA ${a.asa}${a.emergency ? 'E' : ''} from the recorded conditions (ASA 2020 examples).`, ['asa2020']);
  if (a.asa >= 4) b.rec('ASA IV: senior anaesthetic review; consider HDU/ICU after surgery.', ['asa2020']);
  return b.done();
}

// ── Kidney ───────────────────────────────────────────────────────────────

export function renalDomain(c: Ctx, asa: number): DomainResult {
  const b = new DomainBuilder('renal', 'Kidney function (eGFR)', c.child ? `${c.bandLabel} — bedside Schwartz` : `${c.bandLabel} — CKD-EPI 2021`);
  const cr = c.lab('creatinine'); const p = c.i.procedure;
  if (cr == null) {
    const need = ng45Needs('renal', p.grade, asa, { age: c.ageYears, cardiorenal: c.has('ckd') || c.has('heartFailure'), diabetes: c.has('diabetes'), akiRisk: c.has('ckd') || c.has('diabetes') || c.has('heartFailure') || (c.ageYears ?? 0) >= 65 });
    b.miss(missingLab('creatinine', 'For eGFR, drug dosing and AKI risk.'));
    if (need !== 'no') b.find('precaution', `No creatinine result: kidney function test ${need === 'yes' ? 'is recommended' : 'should be considered'} for this operation and ASA (NICE NG45).`, ['ng45']);
    return b.done();
  }
  b.why(describe(c, 'creatinine'));
  if (c.isStale('creatinine')) b.find('precaution', 'The creatinine is out of date: repeat before surgery.', ['localStaleness']);
  for (const n of c.renal.note) b.why(n);
  const e = c.renal.egfr;
  if (c.child && c.heightCm == null) b.miss({ key: 'heightCm', label: 'Height (cm)', why: 'Bedside Schwartz needs height.' });
  if (e == null) return b.done();
  b.value(`eGFR ${fmt(e, 0)} mL/min/1.73 m²${c.renal.stage ? ` (${c.renal.stage})` : ''}`, c.renal.method ?? undefined);
  b.r.cites.push(c.child ? 'schwartz2009' : 'ckdepi2021', 'kdigo2024');
  if (c.renal.crcl != null) b.why(`Cockcroft–Gault creatinine clearance ${fmt(c.renal.crcl, 0)} mL/min (actual weight) — use for drug dosing.`);
  if (c.older) b.why('Older patient: creatinine over-estimates kidney function when muscle mass is low — dose renally cleared drugs by Cockcroft–Gault CrCl, not eGFR alone; consider cystatin C (KDIGO 2024 Rec 1.2.2.1).');
  const base = c.i.creatinineBaseline?.value;
  if (base && cr) {
    const s = akiStage(cr, base);
    if (s > 0) b.find(p.urgency === 'elective' ? 'postpone' : 'precaution', `Creatinine ${fmt(cr, 0)} vs baseline ${fmt(base, 0)} µmol/L: acute kidney injury stage ${s} (KDIGO). Postpone elective surgery; find and treat the cause.`, ['kdigoAki2012']);
  }
  if (c.has('dialysis')) {
    b.find('precaution', 'On dialysis: dialyse the day before surgery, check potassium on the day, avoid the fistula arm for lines and BP.', ['asa2020']);
  } else if (e < 15) {
    b.find('postpone', `eGFR ${fmt(e, 0)} (G5) and not on dialysis: kidney failure — nephrology before elective surgery (ASA IV).`, ['kdigo2024', 'asa2020']);
  } else if (e < 30) {
    b.find((p.grade === 'major' || p.grade === 'complex') ? 'optimise' : 'precaution', `eGFR ${fmt(e, 0)} (G4): severe reduction — nephrology input before major surgery; renal doses; avoid nephrotoxins.`, ['kdigo2024']);
  } else if (e < 60) {
    b.find('precaution', `eGFR ${fmt(e, 0)} (${c.renal.stage}): moderately reduced — avoid NSAIDs, aminoglycosides and IV contrast where possible; keep well hydrated; adjust renally cleared drugs.`, ['kdigo2024']);
  } else {
    b.find('info', `eGFR ${fmt(e, 0)}: no kidney-related restriction.`, ['kdigo2024']);
  }
  if (e < 60) {
    b.rec('Avoid nephrotoxins peri-operatively (NSAIDs, aminoglycosides, IV contrast); avoid hypotension and dehydration (minimise fasting; IV fluids if fasting long).', ['kdigo2024']);
    b.rec('Recheck creatinine and potassium on post-operative day 1 (and day 2–3 after major surgery).', ['kdigoAki2012']);
    b.mon('Creatinine and potassium day 1 (and 2–3 after major surgery); urine output.');
    if (c.meds.classes.has('metformin') && e < 30) b.rec('Metformin is contraindicated below eGFR 30: stop.', ['cpoc2021dm']);
  }
  if (c.child) b.rec('Child: weight-based doses throughout; renal-adjust by Schwartz eGFR.', ['schwartz2009', 'bnfc']);
  return b.done();
}

// ── Cardiac ──────────────────────────────────────────────────────────────

export function cardiacDomain(c: Ctx, asa: number): DomainResult {
  const i = c.i; const p = i.procedure;
  const b = new DomainBuilder('cardiac', 'Cardiac risk', c.bandLabel);
  const elevated = p.cvRisk !== 'low';
  if (!c.child) {
    const rc = rcri({
      highRiskSurgery: !!(p.upperAbdominal || p.intrathoracic || /aort|bypass|vascular/i.test(p.name)), ihd: c.has('ihd'), heartFailure: c.has('heartFailure'),
      cerebrovascular: c.has('cerebrovascular'), insulin: c.has('insulinTreated') || c.meds.classes.has('insulin'), creatinineUmolL: c.lab('creatinine'),
    });
    b.value(`RCRI ${rc.score}`, `ESC surgical risk: ${p.cvRisk}`);
    b.why(`RCRI items: ${rc.items.length ? rc.items.join('; ') : 'none'} (Lee 1999).`);
    b.r.cites.push('lee1999', 'esc2022');
    if (rc.score >= 3) b.find('precaution', `RCRI ${rc.score}: high cardiac risk (≥3 items).`, ['lee1999']);
    else if (rc.score >= 1 && elevated) b.find('precaution', `RCRI ${rc.score} with ${p.cvRisk}-risk surgery.`, ['lee1999', 'esc2022']);
  } else {
    b.notValid('RCRI and ESC risk tools are adult tools — not applied to children.');
    b.value('Paediatric assessment');
  }
  // Functional capacity
  const f = i.functional;
  const poorFc = f.metsAtLeast4 === false || (f.dasi != null && f.dasi <= 34);
  if (!c.child) {
    if (f.metsAtLeast4 == null && f.dasi == null) b.miss({ key: 'functional.metsAtLeast4', label: 'Can climb two flights of stairs (≥4 METs)?', why: 'Functional capacity adjusts cardiac risk (ESC 2022 IIa B).' });
    else b.why(poorFc ? `Poor functional capacity (${f.dasi != null ? `DASI ${f.dasi}` : 'cannot climb two flights / <4 METs'}).` : 'Functional capacity ≥4 METs.');
  }
  // Recent MI / PCI
  const miDays = daysSince(i.cardiac.recentMi?.date, c.now);
  if (miDays != null && miDays < 60) b.find('postpone', `Myocardial infarction ${miDays} days ago: delay elective non-cardiac surgery at least 60 days after MI (ACC/AHA 2024); cardiology review.`, ['accaha2024', 'esc2022']);
  const pciDays = daysSince(i.cardiac.pci?.date, c.now);
  if (pciDays != null) {
    const months = pciDays / 30.44; const need = i.cardiac.pci?.acs ? 12 : 6;
    if (months < need) b.find(months < 1 ? 'postpone' : 'optimise', `Coronary stent ${Math.round(months)} months ago (${i.cardiac.pci?.acs ? 'after ACS' : 'elective PCI'}): delay elective surgery until ${need} months (ESC 2022 I A); do not stop antiplatelets without cardiology.`, ['esc2022']);
  }
  // Blood pressure
  const sbp = i.vitals.sbp?.value; const dbp = i.vitals.dbp?.value;
  if (sbp != null && dbp != null) {
    if (c.child) {
      const vr = vitalRange(c.band);
      if (sbp > vr.sbp[1] + 20) b.find('optimise', `BP ${sbp}/${dbp} is well above the ${vr.label} range (${vr.sbp[0]}–${vr.sbp[1]} systolic): repeat with the right cuff size; paediatric review before elective surgery.`, ['apls']);
      b.why(`Child BP judged against ${vr.label}: SBP ${vr.sbp[0]}–${vr.sbp[1]}.`);
    } else if (sbp >= 180 || dbp >= 110) {
      b.find('optimise', `BP ${sbp}/${dbp} (≥180/110): defer elective surgery and control BP (ESC 2022 narrative: "advisable"); stage 1–2 hypertension alone is not a reason to defer (III C).`, ['esc2022']);
    } else if (sbp >= 140 || dbp >= 90) {
      b.find('info', `BP ${sbp}/${dbp}: stage 1–2 hypertension — do not defer surgery for this alone (ESC 2022 III C); avoid large peri-operative swings, especially hypotension (I A).`, ['esc2022']);
    }
  } else b.miss({ key: 'vital:sbp', label: 'Blood pressure', why: 'BP ≥180/110 changes the plan.' });
  // HF / valve / symptoms
  if ((c.has('heartFailure') || c.has('severeValve') || i.cardiac.murmur || i.cardiac.symptomsUnexplained) && (elevated || p.grade !== 'minor')) {
    b.find('optimise', `${[c.has('heartFailure') && 'heart failure', c.has('severeValve') && 'severe valve disease', i.cardiac.murmur && 'murmur', i.cardiac.symptomsUnexplained && 'unexplained cardiac symptoms'].filter(Boolean).join(', ')}: echocardiogram and cardiology review before intermediate/high-risk surgery (ESC 2022 I B).`, ['esc2022']);
  }
  if (poorFc && p.cvRisk === 'high') b.find('optimise', 'Poor functional capacity before high-risk surgery: echocardiography and NT-proBNP (ESC 2022 I B).', ['esc2022']);
  // Biomarkers
  const bnp = c.lab('bnp'); const nt = c.lab('ntprobnp');
  const riskPopulation = !c.child && ((c.ageYears ?? 0) >= 65 || c.has('ihd') || c.has('heartFailure') || c.has('cerebrovascular') || c.has('pad') || c.has('diabetes') || c.has('hypertension') || c.has('ckd'));
  if (bnp != null || nt != null) {
    const high = (bnp != null && bnp >= 92) || (nt != null && nt >= 300);
    b.why(bnp != null ? describe(c, 'bnp') : describe(c, 'ntprobnp'));
    if (high) b.find('precaution', 'Raised natriuretic peptide (BNP ≥92 / NT-proBNP ≥300 pg/mL): higher peri-operative cardiac risk — consider echo; measure hs-troponin before and at 24 and 48 h after surgery.', ['accaha2024', 'esc2022']);
  } else if (riskPopulation && elevated) {
    b.rec('Consider NT-proBNP/BNP and hs-troponin (before, 24 h and 48 h after) — known CVD, risk factors or age ≥65 before intermediate/high-risk surgery (ESC 2022 IIa B / I B).', ['esc2022']);
  }
  // ECG: indication and findings
  const ecg = confirmedEcg(i.ecg);
  const ecgNeededEsc = riskPopulation && elevated;
  const ng = ng45Needs('ecg', p.grade, asa, { age: c.ageYears, cardiorenal: c.has('ihd') || c.has('heartFailure') || c.has('ckd'), diabetes: c.has('diabetes'), akiRisk: false });
  const ecgAge = i.ecg?.at ? daysSince(i.ecg.at, c.now) : null;
  if (!ecg) {
    if (ecgNeededEsc || ng === 'yes') b.find('precaution', `Pre-operative ECG ${ecgNeededEsc ? 'recommended (ESC 2022 I C: CV disease, risk factors or age ≥65, before intermediate/high-risk surgery)' : 'indicated for this grade and ASA (NICE NG45)'} — none confirmed on file.`, ['esc2022', 'ng45']);
    else if (ng === 'consider') b.rec('Consider a pre-operative ECG (NICE NG45).', ['ng45']);
    if (i.ecg && !ecg) b.why('An assisted ECG reading exists but no field has been confirmed — it is not used.');
  } else {
    if (ecgAge != null && ecgAge > 365) b.find('precaution', `The ECG is ${ecgAge} days old (NICE NG45: within 12 months) — repeat.`, ['ng45']);
    b.why(`ECG (${ecg.origin === 'assisted' ? 'assisted reading, confirmed by clinician' : ecg.origin === 'machine' ? 'machine interpretation entered' : 'measured by clinician'}${ecg.at ? `, ${ecg.at.slice(0, 10)}` : ''}): ${[ecg.rate && `rate ${ecg.rate}`, ecg.rhythm && `rhythm ${ecg.rhythm}`, ecg.qtcMs && `QTc ${ecg.qtcMs} ms${ecg.qtcMethod ? ` (${ecg.qtcMethod})` : ''}`, ecg.avBlock && ecg.avBlock !== 'none' && `AV block ${ecg.avBlock}`].filter(Boolean).join(', ') || ecg.machineText || 'see reading'}.`);
    if (ecg.rhythm === 'af' || ecg.rhythm === 'flutter') {
      const newAf = ecg.newFinding !== false && !c.has('arrhythmia');
      const fast = (ecg.rate ?? 0) >= 110;
      b.find(newAf || fast ? 'optimise' : 'precaution', `${newAf ? 'New ' : ''}atrial ${ecg.rhythm === 'af' ? 'fibrillation' : 'flutter'}${fast ? ` with rate ${ecg.rate}` : ''}: rate control to resting HR <110, start anticoagulation by stroke risk, echo — ${newAf ? 'defer elective surgery for assessment' : 'continue rate control and plan anticoagulant interruption'} (ESC 2022).`, ['esc2022']);
    }
    if (ecg.avBlock === 'complete' || ecg.avBlock === 'mobitz2') b.find('postpone', `${ecg.avBlock === 'complete' ? 'Complete' : 'Mobitz II'} heart block: pacing indication — defer surgery and refer to cardiology for a pacemaker (ESC 2022, Rec Table 23, IIa C); temporary pacing only if surgery is urgent.`, ['esc2022']);
    if (ecg.bundleBranchBlock === 'bifascicular') b.find('precaution', 'Bifascicular block: prophylactic pacing not indicated, but have transcutaneous pacing available (ESC 2022).', ['esc2022']);
    if (ecg.acuteIschaemia) b.find('postpone', 'Acute ischaemia / injury pattern on the ECG: postpone elective surgery; urgent troponin and cardiology review.', ['esc2022']);
    if (ecg.lvhStrain) b.find('precaution', 'LVH with strain: echocardiogram before intermediate/high-risk surgery; control blood pressure.', ['esc2022']);
    if (ecg.oldInfarct && !c.has('ihd')) b.find('precaution', 'Q waves suggesting an old infarct with no recorded coronary disease: count as ischaemic heart disease (RCRI) and consider echo.', ['lee1999']);
    if (ecg.qtcMs != null) {
      const qt = qtDrugs(c.meds);
      if (ecg.qtcMs > 500) {
        b.find('optimise', `QTc ${ecg.qtcMs} ms (>500): high torsades risk — correct K⁺ (aim ≥4.0) and Mg²⁺, stop or replace QT-prolonging drugs${qt.length ? ` (${qt.join(', ')})` : ''}; avoid ondansetron, droperidol and haloperidol for PONV (FDA 2012), use alternatives; cardiology input.`, ['drew2010', 'fda2012ondansetron']);
      } else if (ecg.qtcMs >= 470) {
        b.find('precaution', `QTc ${ecg.qtcMs} ms (borderline-prolonged): check K⁺/Mg²⁺; avoid adding QT drugs${qt.length ? ` (already on ${qt.join(', ')})` : ''}; if ondansetron is used, single dose ≤4 mg with ECG monitoring.`, ['drew2010', 'fda2012ondansetron']);
      }
    }
    if (ecg.rhythm === 'cannot_determine' || (!ecg.rhythm && !ecg.machineText)) b.why('Rhythm not confirmed from the ECG.');
  }
  // Lipids — never a reason to postpone.
  const tc = c.lab('tc'); const hdl = c.lab('hdl'); const tg = c.lab('tg');
  let ldl = c.lab('ldl'); let nonHdl = c.lab('nonHdl'); let ldlMethod = 'reported';
  if (ldl == null && tc != null && hdl != null && tg != null) { const l = calcLdl(tc, hdl, tg); ldl = l.value; ldlMethod = l.method ? `calculated (${l.method})` : 'not calculable (TG >9 mmol/L)'; }
  if (nonHdl == null && tc != null && hdl != null) nonHdl = Math.round((tc - hdl) * 100) / 100;
  if (tc != null || ldl != null || tg != null) {
    b.why(`Lipids: TC ${fmt(tc, 2)}, LDL-C ${fmt(ldl, 2)} (${ldlMethod}), HDL-C ${fmt(hdl, 2)}, TG ${fmt(tg, 2)}, non-HDL ${fmt(nonHdl, 2)} mmol/L — a long-term risk factor, not a reason to postpone surgery.`);
    b.r.cites.push('friedewald1972');
    if (tg != null && tg > 10) b.find('precaution', `Triglycerides ${fmt(tg, 1)} mmol/L (>10): pancreatitis risk; caution with propofol infusions and lipid emulsions; check for diabetes/alcohol; treat after surgery.`, ['escLipid2019']);
    const statinIndication = c.has('ihd') || c.has('cerebrovascular') || c.has('pad') || (c.has('diabetes') && (c.ageYears ?? 0) >= 40) || (ldl != null && ldl >= 4.9);
    if (c.meds.classes.has('statin')) b.rec('Continue the statin through surgery (ESC 2022 I B).', ['esc2022']);
    else if (statinIndication) b.rec('Statin indicated (atherosclerotic disease, diabetes ≥40 or LDL-C ≥4.9): consider starting peri-operatively (ESC 2022 IIa C), especially for vascular surgery; review at follow-up.', ['esc2022']);
    if (!c.child) b.rec('Address the lipid profile at follow-up as part of long-term cardiovascular risk.', ['escLipid2019']);
  }
  if (c.child && c.has('congenitalHeart')) {
    b.find('precaution', 'Congenital heart disease: paediatric cardiology/anaesthesia review; endocarditis prophylaxis only for the highest-risk lesions (AHA 2021 Table 3) — for procedures on infected skin or musculoskeletal tissue include an anti-staphylococcal/streptococcal agent (AHA 2007).', ['aha2021ie']);
  }
  if (!c.child && (c.ageYears ?? 0) >= 65) b.why('Age ≥65 counts as a cardiovascular risk factor for ECG and biomarker testing (ESC 2022).');
  return b.done();
}

// ── Bleeding (with clotting profile) ─────────────────────────────────────

export function bleedingDomain(c: Ctx): DomainResult {
  const i = c.i; const p = i.procedure; const neur = p.anaesthesia === 'neuraxial';
  const deepBlock = p.anaesthesia === 'peripheral_block';
  const b = new DomainBuilder('bleeding', 'Bleeding risk and clotting', c.bandLabel);
  b.value(`Procedure bleeding risk: ${p.bleedingRisk.replace('_', '/')}`, 'CHEST 2022 class');
  b.r.cites.push('chest2022');
  const neonatal = c.band === 'neonate' || c.band === 'infant_lt6m';
  if (neonatal) b.why('Infant under 6 months: PT and APTT are physiologically longer than adult values — judged with age-specific ranges (Andrew 1987/1988); INR and APTT ratio up to about 1.6 may be normal.');
  const thr = (t: number) => (neonatal ? Math.max(t, 1.6) : t);
  // Platelets
  const plt = c.lab('plt');
  if (plt == null) b.miss(missingLab('plt', 'Platelet count for surgery and neuraxial thresholds.'));
  else {
    b.why(describe(c, 'plt'));
    if (c.isStale('plt')) b.find('precaution', 'Platelet count out of date: repeat.', ['localStaleness']);
    if (plt < 50 && p.bleedingRisk !== 'minimal') b.find('postpone', `Platelets ${plt} ×10⁹/L: below 50 for surgery — find the cause; platelet transfusion to >50 if surgery cannot wait (BSH 2017 1C; AABB/ICTMG 2025).`, ['bsh2017plt', 'aabb2025plt']);
    else if (plt < 100 && /neuro|intracran|spinal|posterior eye|vitreo/i.test(p.name)) b.find('postpone', `Platelets ${plt}: neurosurgery / posterior eye needs >100 (BSH 2017 1C).`, ['bsh2017plt']);
    if (neur && plt < 80) b.find(plt < 70 ? 'optimise' : 'precaution', `Platelets ${plt}: neuraxial block needs ≥80 ×10⁹/L (BSH 2017 2C; ≥70 accepted in obstetrics, SOAP 2021) — use another technique or correct first.`, ['bsh2017plt', 'soap2021']);
    if (plt > 1000) b.find('precaution', `Platelets ${plt}: extreme thrombocytosis — haematology (bleeding and thrombosis risk).`, []);
  }
  // INR / PT
  const inr = c.lab('inr'); const pt = c.lab('pt'); const ptc = c.lab('ptControl');
  if (inr != null) {
    b.why(describe(c, 'inr'));
    if (c.isStale('inr')) b.find('precaution', c.onAnticoagulant ? 'On an anticoagulant: the INR must be from the day before or the day of surgery.' : 'INR out of date: repeat.', ['localStaleness', 'chest2022']);
    if (neur && inr > thr(1.4)) b.find('optimise', `INR ${inr}: neuraxial block needs a normalised INR (≤1.4, ASRA) — use general anaesthesia or correct first (catheter removal needs INR <1.5).`, ['asra2018']);
    if (inr >= thr(1.5) && p.bleedingRisk !== 'minimal') {
      const cause = c.meds.classes.has('warfarin') ? 'on warfarin' : c.has('liverDisease') || c.has('cirrhosis') ? 'liver disease' : 'no anticoagulant recorded';
      b.find(inr >= thr(2.0) ? 'postpone' : 'optimise', `INR ${inr} (${cause}): correct before surgery — ${c.meds.classes.has('warfarin') ? 'stop warfarin 5 days before; oral vitamin K 1–5 mg if still raised the day before; urgent reversal with PCC + IV vitamin K 5–10 mg' : 'vitamin K 10 mg IV/oral; FFP 15 mL/kg or PCC only for urgent surgery or active bleeding'}.`, ['vitK', 'chest2022']);
      if (cause === 'liver disease') b.rec('In liver disease the INR poorly predicts bleeding; avoid prophylactic FFP to "fix the number" — check fibrinogen and platelets; haematology input before major surgery.', ['bshCoag2008']);
    }
  } else if (pt != null && ptc != null) {
    b.why(`PT ${pt} s (control ${ptc} s): prolonged by ${fmt(pt - ptc, 1)} s.`);
  } else if (c.onAnticoagulant || neur || p.bleedingRisk === 'high' || c.has('liverDisease')) {
    b.miss(missingLab('inr', 'Needed: anticoagulant, neuraxial block, high-bleeding-risk surgery or liver disease.'));
  }
  // APTT
  const aptt = c.lab('aptt'); const apc = c.lab('apttControl');
  const ratio = c.lab('apttRatio') ?? (aptt != null && apc ? Math.round((aptt / apc) * 100) / 100 : aptt != null ? Math.round((aptt / 30) * 100) / 100 : null);
  if (ratio != null) {
    b.why(`APTT ${aptt != null ? `${aptt} s` : ''}${apc ? ` (control ${apc} s)` : aptt != null && c.lab('apttRatio') == null ? ' (ratio against 30 s: control not recorded)' : ''} — ratio ${ratio}.`);
    const explained = c.meds.classes.has('ufh') || c.meds.classes.has('lmwh') || c.meds.classes.has('dabigatran') || c.has('bleedingDisorder') || c.has('liverDisease');
    if (ratio > thr(1.5) && !explained) b.find('optimise', `APTT ratio ${ratio} with no explanation (no heparin or known disorder): repeat on a fresh sample (exclude heparin contamination); mixing study, factor VIII/IX/XI, von Willebrand screen and lupus anticoagulant — haematology before surgery.`, ['bshCoag2008']);
    else if (ratio > thr(1.2) && !explained) b.find('precaution', `APTT ratio ${ratio} mildly prolonged: repeat; investigate if it persists or the bleeding history is positive.`, ['bshCoag2008']);
    if (neur && ratio > thr(1.2) && (c.meds.classes.has('ufh'))) b.find('precaution', 'On unfractionated heparin: neuraxial block 4–6 h after a prophylactic SC dose with a normal APTT (ASRA).', ['asra2018']);
  }
  // Fibrinogen
  const fib = c.lab('fibrinogen');
  if (fib != null) {
    b.why(describe(c, 'fibrinogen'));
    if (fib < 1.0) b.find('postpone', `Fibrinogen ${fib} g/L (<1.0): consumption or liver failure — find the cause; cryoprecipitate / fibrinogen concentrate if surgery cannot wait.`, ['isthDic2001']);
    else if (fib < 1.5 && p.bleedingRisk === 'high') b.find('optimise', `Fibrinogen ${fib} g/L (<1.5) before high-bleeding-risk surgery: replace (cryoprecipitate / fibrinogen concentrate) and plan blood products.`, ['bshCoag2008']);
  }
  const bt = c.lab('bleedingTime');
  if (bt != null) { b.why(`Bleeding time ${bt} min (a poorly reproducible test; ISTH prefers a structured bleeding history).`); if (bt > 9) b.find('precaution', `Bleeding time ${bt} min: consider a platelet function disorder or aspirin/NSAID effect; take a bleeding history.`, ['isthBat2010']); }
  // DIC
  const dd = c.lab('ddimer');
  const ptProl = pt != null && ptc != null ? pt - ptc : inr != null && ptc != null ? null : inr != null ? (inr - 1) * 12 : null;
  const dicContext = c.has('sepsis') || c.has('malignancy') || c.has('liverDisease') || c.has('activeInfection');
  const dic = isthDic({ plt, ddimerMgL: dd, ptProlongationS: ptProl, fibrinogen: fib });
  if (dic) {
    b.why(`ISTH overt DIC score ${dic.score}/8${pt == null || ptc == null ? ' (PT prolongation estimated from INR × 12 s: control not recorded)' : ''}; D-dimer bands are a local convention (≥ upper limit = 2, >4× = 3).`);
    if (dic.overt) b.find(dicContext ? 'postpone' : 'optimise', `ISTH DIC score ${dic.score} (≥5): compatible with overt DIC${dicContext ? ' in the setting of sepsis / malignancy / liver disease' : ''} — treat the cause; haematology; postpone elective surgery (source control for sepsis proceeds with product support).`, ['isthDic2001'], true);
  }
  // Bleeding history
  const h = i.bleeding;
  const pos = [h.surgicalOrDentalBleeding && 'bleeding after surgery or dental extraction', h.easyBruising && 'easy bruising', h.heavyMenses && 'heavy menstrual bleeding', h.familyBleedingDisorder && 'family history of a bleeding disorder'].filter(Boolean) as string[];
  if (pos.length) b.find('optimise', `Positive bleeding history (${pos.join(', ')}): haematology screen (FBC, PT, APTT, fibrinogen, von Willebrand screen) before elective surgery (BCSH 2008; ISTH-BAT).`, ['bshCoag2008', 'isthBat2010']);
  if ([h.surgicalOrDentalBleeding, h.easyBruising, h.familyBleedingDisorder].every(v => v == null)) b.miss({ key: 'bleeding.history', label: 'Bleeding history (ISTH-BAT style questions)', why: 'A structured bleeding history predicts bleeding better than routine clotting tests.' });
  if (h.herbalMedicines) b.rec(`Herbal medicines (${h.herbalMedicines}): stop 1–2 weeks before surgery.`, ['isthBat2010']);
  if (c.onAnticoagulant || hasAntiplatelet(c.meds)) b.find('precaution', `On ${[...c.meds.classes].filter(x => ['warfarin', 'apixaban', 'rivaroxaban', 'edoxaban', 'dabigatran', 'lmwh', 'ufh', 'aspirin', 'clopidogrel', 'ticagrelor', 'prasugrel'].includes(x)).join(', ')}: interruption plan in the Medicines card (CHEST 2022; ASRA for blocks).`, ['chest2022', 'asra2018']);
  if (deepBlock && (c.onAnticoagulant || (plt != null && plt < 80))) b.rec('Deep / non-compressible plexus blocks follow the neuraxial rules (ASRA 5th ed.); superficial compressible blocks may be acceptable.', ['asra2018']);
  if (p.bleedingRisk === 'high' || p.bloodLossOver500) b.rec('Group and save / cross-match by expected blood loss; consider tranexamic acid if no contraindication.', ['munoz2017']);
  return b.done();
}

// ── VTE ──────────────────────────────────────────────────────────────────

export function capriniInputFor(c: Ctx): CapriniInput {
  const i = c.i; const p = i.procedure; const x = i.capriniExtras;
  return {
    age: Math.floor(c.ageYears ?? 0),
    minorSurgery: p.grade === 'minor',
    majorSurgeryOver45min: p.grade !== 'minor' && (p.durationMin ?? 60) > 45,
    bmiOver30: (c.bmi != null && c.bmi > 30) || c.has('obesity'),
    varicoseVeins: c.has('varicoseVeins'), pregnancy: !!i.patient.pregnant, ocpOrHrt: c.has('ocpHrt') || c.meds.classes.has('ocpHrt'),
    sepsis: c.has('sepsis'), lungDisease: c.has('copd'), chf: c.has('heartFailure'),
    cancer: c.has('malignancy'), onChemotherapy: c.has('chemotherapy'),
    previousDVTorPE: c.has('previousVte'), thrombophilia: c.has('thrombophilia'),
    centralVenousAccess: c.has('centralLine'), bedriddenOver72h: c.has('immobile'),
    ...Object.fromEntries(Object.entries(x).filter(([, v]) => typeof v === 'boolean')),
  } as CapriniInput;
}

export function vteDomain(c: Ctx): DomainResult {
  const i = c.i; const p = i.procedure;
  const b = new DomainBuilder('vte', 'VTE risk (DVT / PE)', c.bandLabel);
  const age = c.ageYears ?? null;
  const highBleed = p.bleedingRisk === 'high' || (c.lab('plt') ?? 999) < 50;
  if (age != null && age < 16) {
    b.notValid('Caprini is not validated in children (derived and validated in adults) — not applied.');
    b.value('Paediatric risk-factor review');
    const rf = [c.has('centralLine') && 'central venous catheter', c.has('immobile') && 'immobility', c.has('ocpHrt') && 'oestrogen', (c.has('obesity')) && 'obesity', c.has('previousVte') && 'previous VTE', c.has('thrombophilia') && 'thrombophilia', c.has('malignancy') && 'malignancy', c.has('sepsis') && 'sepsis', p.lowerLimb && p.grade !== 'minor' && 'major lower-limb surgery'].filter(Boolean) as string[];
    b.why(`Risk factors present: ${rf.join(', ') || 'none recorded'}. Most children need no pharmacological prophylaxis.`);
    if (age >= 12 && rf.length >= 2) b.find('precaution', `Adolescent with ${rf.length} VTE risk factors: individual thrombosis vs bleeding assessment; early mobilisation and mechanical prophylaxis; pharmacological prophylaxis only after senior / paediatric haematology review (ASH/ISTH 2026 paediatric prophylaxis).`, ['ashPaedProph2026']);
    else b.find('info', 'Early mobilisation and hydration; no routine pharmacological prophylaxis in children (ASH/ISTH 2026).', ['ashPaedProph2026']);
  } else if (age != null) {
    const r = calculateCapriniScore(capriniInputFor(c));
    b.value(`Caprini ${r.score}`, r.riskLevel);
    b.r.cites.push('caprini2005');
    if (age < 18) b.why('Age 16–17: Caprini applied as for adults (NICE NG89 covers 16 and over); the admission tools use the paediatric review under 18 — check.');
    b.why(`${r.riskPercentage}. Plastic-surgery cohorts (Pannucci 2011): risk rises steeply above 8.`);
    if (r.score >= 5) {
      b.find('precaution', `Caprini ${r.score} (high): ${highBleed ? 'mechanical prophylaxis (IPC) now; add LMWH once bleeding risk allows' : 'LMWH (or UFH) plus mechanical prophylaxis; consider extended prophylaxis (up to 28 days) after major/cancer surgery'} (ACCP 2012; ASH 2019 Rec 1, 4, 7).`, ['caprini2005', 'ash2019']);
    } else if (r.score >= 3) {
      b.find('precaution', `Caprini ${r.score} (moderate): ${highBleed ? 'mechanical prophylaxis (IPC)' : 'LMWH, low-dose UFH or IPC'} (ACCP 2012 2B; ASH 2019).`, ['caprini2005', 'ash2019']);
    } else if (r.score >= 1) b.find('info', `Caprini ${r.score} (low): mechanical prophylaxis (IPC) and early mobilisation.`, ['caprini2005']);
    else b.find('info', 'Caprini 0: early mobilisation only.', ['caprini2005']);
    if (c.has('sickleCell')) b.why('Sickle cell disease raises VTE risk beyond the Caprini score: lean to prophylaxis by surgical risk.');
    if (p.anaesthesia === 'neuraxial' && r.score >= 3) b.rec('Neuraxial timing: last prophylactic LMWH ≥12 h before the block; first dose ≥12 h after the block and ≥4 h after catheter removal (ASRA).', ['asra2018']);
    if (c.renal.crcl != null && c.renal.crcl < 30) b.rec(`CrCl ${fmt(c.renal.crcl, 0)} mL/min: reduce LMWH (e.g. enoxaparin 20 mg daily) or use UFH.`, ['ash2019']);
  } else b.miss({ key: 'patient.age', label: 'Date of birth', why: 'Caprini and every age threshold need the age.' });

  // D-dimer
  const dd = c.labDatum('ddimer');
  const cutoff = ddimerCutoff(age);
  if (dd) {
    const raised = dd.value > cutoff;
    b.why(`${describe(c, 'ddimer')}; cut-off ${cutoff} mg/L FEU${age != null && age > 50 ? ` (age-adjusted: ${Math.floor(age)} × 10 µg/L)` : ''}.`);
    b.r.cites.push('esc2019pe', 'ng158', 'ddimerUnits');
    b.why('D-dimer only rules OUT DVT/PE when the Wells probability is "unlikely"; it is not a screening test for pre-operative VTE risk and is raised by recent surgery, pregnancy, age, infection, malignancy and sickle crisis.');
    if (raised) b.find('optimise', `D-dimer ${dd.value} mg/L FEU is above the ${age != null && age > 50 ? 'age-adjusted ' : ''}cut-off (${cutoff}): assess with the two-level Wells score; if DVT/PE "likely", or symptoms, image (compression ultrasound / CTPA) before elective surgery — do not simply proceed (NICE NG158).`, ['ng158', 'esc2019pe']);
    else if (i.vteSigns) b.find('precaution', `Normal D-dimer: excludes VTE only if the Wells score is "unlikely" — if "likely", image regardless (NICE NG158).`, ['ng158']);
  }
  if (i.vteSigns) b.find('optimise', 'Clinical signs of DVT/PE: two-level Wells score and imaging (compression ultrasound / CTPA) before elective surgery; interim anticoagulation if imaging is delayed (NICE NG158).', ['ng158']);
  const dop = confirmedDoppler(i.doppler);
  if (dop && (dop.right?.dvt || dop.left?.dvt)) b.find('postpone', 'Venous duplex shows DVT: treat (anticoagulate) and postpone elective surgery; for urgent surgery plan anticoagulation interruption with haematology (IVC filter only if surgery cannot wait and anticoagulation must stop).', ['ng158', 'chest2022']);
  b.mon('Daily VTE check (calf pain/swelling, breathlessness); mobilise from day 0–1.');
  return b.done();
}

// ── Anaemia ──────────────────────────────────────────────────────────────

export function anaemiaDomain(c: Ctx, asa: number): DomainResult {
  const i = c.i; const p = i.procedure;
  const cut = hbCutoff(c.band, i.patient.sex, i.patient.pregnant);
  const b = new DomainBuilder('anaemia', 'Anaemia and blood', cut.label);
  const hb = c.lab('hb');
  if (hb == null) {
    const need = ng45Needs('fbc', p.grade, asa, { age: c.ageYears, cardiorenal: c.has('ckd') || c.has('heartFailure'), diabetes: false, akiRisk: false });
    b.miss(missingLab('hb', 'Full blood count.'));
    if (need !== 'no' || c.has('sickleCell') || p.bloodLossOver500) b.find('precaution', 'No haemoglobin on file: full blood count needed before this operation (NICE NG45; Muñoz 2017 for expected blood loss >500 mL).', ['ng45', 'munoz2017']);
    return b.done();
  }
  b.why(describe(c, 'hb'));
  if (cut.note) b.why(cut.note);
  b.value(`Hb ${hb} g/dL`, hb < cut.severeBelow ? 'Severe anaemia' : hb < cut.anaemiaBelow ? 'Anaemia' : 'Not anaemic');
  b.r.cites.push(cut.cite);
  if (c.isStale('hb')) b.find('precaution', 'Haemoglobin out of date: repeat FBC.', ['localStaleness']);
  const scd = c.has('sickleCell') && /SS|S-?β0|SB0|SC/i.test(i.sickle.genotype?.value ?? 'SS');
  if (scd) b.why('Sickle cell disease: transfusion decisions are in the Sickle cell card.');
  if (hb < cut.severeBelow && !scd) b.find(p.grade === 'minor' && p.anaesthesia === 'local' ? 'optimise' : 'postpone', `Severe anaemia (Hb ${hb} < ${cut.severeBelow}): find the cause and treat before elective surgery; transfuse only if symptomatic or surgery is urgent (restrictive threshold 7 g/dL, 8 with cardiovascular disease — AABB 2023).`, ['who2024hb', 'aabb2023rbc']);
  else if (hb < cut.anaemiaBelow && !scd) {
    const major = p.grade === 'major' || p.grade === 'complex' || p.bloodLossOver500;
    b.find(major ? 'optimise' : 'precaution', `Anaemia (Hb ${hb} < ${cut.anaemiaBelow}, ${cut.label})${major ? ': before surgery with expected blood loss >500 mL investigate (ferritin, TSAT, CRP, B12/folate) and treat — IV iron if surgery is within 4–6 weeks; postpone major elective surgery until treated, target Hb ≥13 g/dL (Muñoz 2017)' : ': investigate and treat; not a reason alone to delay minor surgery'}.`, ['munoz2017', 'who2024hb']);
  }
  const fer = c.lab('ferritin'); const tsat = c.lab('tsat'); const crp = c.lab('crp');
  if (fer != null) {
    b.why(describe(c, 'ferritin'));
    if (fer < 30) b.find('precaution', `Ferritin ${fer} µg/L (<30): absolute iron deficiency — oral iron (alternate days) if >6 weeks to surgery, IV iron if sooner (Muñoz 2017).`, ['munoz2017']);
    else if (fer < 100 && ((crp ?? 0) > 5 || (tsat ?? 100) < 20)) b.find('precaution', `Ferritin ${fer} with ${(crp ?? 0) > 5 ? `CRP ${crp}` : `TSAT ${tsat}%`}: iron deficiency likely (inflammation masks it) — IV iron is preferred (Muñoz 2017).`, ['munoz2017']);
  } else if (hb < cut.anaemiaBelow) b.miss(missingLab('ferritin', 'Iron status of the anaemia (with TSAT and CRP).'));
  if (c.has('g6pd')) b.rec('G6PD deficiency: avoid oxidant drugs (e.g. dapsone, primaquine, nitrofurantoin, rasburicase, high-dose aspirin, methylene blue, prilocaine — methaemoglobinaemia); watch for haemolysis after surgery.', []);
  if (c.child) b.why(`Child: thresholds are WHO 2024 by age (${cut.label}).`);
  return b.done();
}
