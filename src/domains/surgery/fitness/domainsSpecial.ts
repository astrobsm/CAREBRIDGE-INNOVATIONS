/**
 * Patient-group domains: sickle cell disease, HIV, glycaemic control,
 * respiratory / OSA, electrolytes, frailty and the older patient, the child,
 * and limb perfusion (Doppler / WIfI). Pure.
 */
import { hollidaySegarMl } from '../../nutrition/engine/woundTargets';
import { postConceptionalWeeks, vitalRange } from './ageBands';
import { ariscat, fiFromIwgdf, stopBang, wifiIschaemia, wifiStage, type WifiGrade } from './calculators';
import { DomainBuilder, describe, fmt, missingLab, type Ctx } from './context';
import { daysSince } from './domainsCore';
import { hivInteractions } from './medicines';
import { confirmedDoppler } from './readings';
import type { DomainResult, DopplerLeg } from './types';

// ── Sickle cell ──────────────────────────────────────────────────────────

export type SickleGenotype = 'SS' | 'SB0' | 'SC' | 'SB+' | 'AS' | 'other';

export function normaliseGenotype(g: string | null | undefined): SickleGenotype | null {
  if (!g) return null;
  const s = g.toUpperCase().replace(/HB|\s|-/g, '').replace('Β', 'B').replace('THAL', '');
  if (s === 'SS') return 'SS';
  if (/^S?B0$|^SB0/.test(s) || s === 'SBETA0') return 'SB0';
  if (/^SB\+$|SBETA\+/.test(s)) return 'SB+';
  if (s === 'SC') return 'SC';
  if (s === 'AS' || s === 'SA') return 'AS';
  return 'other';
}

export function sickleDomain(c: Ctx): DomainResult {
  const i = c.i; const p = i.procedure; const s = i.sickle;
  const geno = normaliseGenotype(s.genotype?.value) ?? (c.has('sickleCell') ? 'SS' : null);
  const applicable = geno != null && geno !== 'other';
  const b = new DomainBuilder('sickle', 'Sickle cell disease', c.bandLabel, applicable);
  if (!applicable) return b.done();
  b.value(`Genotype ${geno === 'SB0' ? 'HbSβ⁰' : geno === 'SB+' ? 'HbSβ⁺' : `Hb${geno}`}`, s.genotype ? `${s.genotype.sourceLabel ?? s.genotype.source}${s.genotype.at ? `, ${s.genotype.at.slice(0, 10)}` : ''}` : 'Genotype assumed HbSS from the diagnosis — confirm');
  if (!s.genotype) b.miss({ key: 'sickle.genotype', label: 'Haemoglobin genotype (electrophoresis / HPLC)', why: 'Transfusion advice depends on the genotype.' });
  if (geno === 'AS') {
    b.find('info', 'Sickle cell TRAIT (HbAS): generally low peri-operative risk — no pre-operative transfusion; avoid severe dehydration, hypoxia and prolonged tourniquet ischaemia. Do not over-treat.', ['bshScd2017']);
    return b.done();
  }
  const hb = c.lab('hb'); const hbs = c.lab('hbsPercent');
  const ga = p.anaesthesia === 'general' || p.anaesthesia === 'neuraxial';
  const minorLa = p.grade === 'minor' && (p.anaesthesia === 'local' || p.anaesthesia === 'local_sedation' || p.anaesthesia === 'peripheral_block');
  const highRisk = p.grade === 'complex' || p.cvRisk === 'high' || p.intrathoracic;
  if (hb != null) b.why(describe(c, 'hb'));
  if (s.steadyStateHb != null) b.why(`Steady-state Hb ${s.steadyStateHb} g/dL.`);
  if (hbs != null) b.why(describe(c, 'hbsPercent'));
  const cites = ['bshScd2017', 'taps2013', 'ash2020scd', 'nhlbi2014'];
  if (minorLa) {
    b.find('precaution', 'Minor surgery under local / regional anaesthesia: pre-operative transfusion usually not needed — keep warm, hydrated and oxygenated.', ['bshScd2017']);
  } else if (geno === 'SS' || geno === 'SB0') {
    if (hb == null) b.miss(missingLab('hb', 'Transfusion decision before GA.'));
    else if (highRisk) b.find('optimise', `HbSS/Sβ⁰ before high-risk surgery: exchange transfusion to HbS <30% (Hb about 10 g/dL), planned with haematology (BSH 2016/17 1C).`, cites);
    else if (ga && hb < 9) b.find('optimise', `HbSS/Sβ⁰, Hb ${hb} g/dL before ${p.grade} surgery under ${p.anaesthesia === 'general' ? 'GA' : 'neuraxial'}: simple (top-up) transfusion to Hb about 10 g/dL (TAPS; BSH 1A; NHLBI) — do not exceed 10–11 g/dL (hyperviscosity); haematology before surgery.`, cites);
    else if (ga) b.find('optimise', `HbSS/Sβ⁰, Hb ${hb} g/dL (≥9): partial exchange transfusion (HbS <60%, Hb about 10) rather than top-up, to avoid hyperviscosity (TAPS; ASH 2020) — haematology before surgery.`, cites);
  } else if (geno === 'SC' || geno === 'SB+') {
    b.find(p.grade === 'major' || p.grade === 'complex' ? 'optimise' : 'precaution', `${geno === 'SC' ? 'HbSC' : 'HbSβ⁺'}: individualise with haematology — often partial exchange before major or high-risk surgery (BSH 1C; NHLBI); top-up transfusion can cause hyperviscosity because Hb is higher.`, ['bshScd2017', 'nhlbi2014']);
  }
  if (!minorLa) b.rec('Blood bank: extended phenotype-matched red cells (Rh C/E and Kell), sickle-negative' + (s.alloantibodies ? '; ALLOANTIBODIES on record — alert the blood bank early, allow time to find blood' : '') + '.', ['ash2020scd']);
  const crisisDays = daysSince(s.recentCrisis?.date, c.now);
  if (crisisDays != null && crisisDays < 28) b.find('postpone', `Painful crisis / acute chest ${crisisDays} days ago: postpone elective surgery until recovered (practice convention, at least 4 weeks — owner to confirm).`, ['localStaleness']);
  if (s.priorStroke || s.tcdAbnormal) b.find('precaution', `${s.priorStroke ? 'Previous stroke' : 'Abnormal TCD'}: usually on a chronic transfusion programme — haematology plans the timing; avoid hypotension and hypocarbia.`, ['ash2020scd']);
  if (s.pulmonaryHypertension) b.find('precaution', 'Pulmonary hypertension (raised TR jet): high anaesthetic risk — cardiology / senior anaesthetist.', ['nhlbi2014']);
  if (s.nephropathy) b.rec('Sickle nephropathy: avoid NSAIDs or limit to a short course with monitoring; keep well hydrated.', ['nhlbi2014']);
  if (c.child) { b.why('Child: same transfusion principles with paediatric thresholds.'); if (s.tcdAbnormal == null && !s.priorStroke) b.miss({ key: 'sickle.tcdAbnormal', label: 'Transcranial Doppler / stroke history', why: 'Children with HbSS: TCD screening status.' }); }
  b.rec('Peri-operative care: IV fluids from the start of fasting (minimal fasting); supplemental oxygen, SpO₂ ≥96% or at baseline; keep warm; avoid acidosis and venous stasis; effective multimodal analgesia.', ['nhlbi2014', 'bshScd2017']);
  b.rec('Tourniquet: relative contraindication — use only when essential, after a risk–benefit decision, with exsanguination and the shortest time (evidence: case series and expert opinion only).', ['nhlbi2014']);
  b.rec('Incentive spirometry and early mobilisation to prevent acute chest syndrome; VTE prophylaxis by surgical risk.', ['nhlbi2014']);
  b.rec('Functional asplenia: confirm penicillin prophylaxis and pneumococcal / meningococcal / Hib immunisation.', ['nhlbi2014']);
  if (s.hydroxyurea) b.rec('Hydroxyurea: usually continued peri-operatively; check counts (cytopenia) — it can slow leg-ulcer healing.', ['nhlbi2014']);
  if (s.penicillinProphylaxis == null) b.miss({ key: 'sickle.penicillinProphylaxis', label: 'Penicillin prophylaxis / immunisation status', why: 'Functional asplenia.' });
  b.mon('Watch for acute chest syndrome (fever, chest pain, hypoxia, new infiltrate), painful crisis, priapism and stroke signs; SpO₂ continuously for 24 h after GA.');
  if (!minorLa) b.mon('Delayed haemolytic transfusion reaction: falling Hb, pain, dark urine 3–14 days (up to 21) after transfusion.');
  return b.done();
}

// ── HIV ──────────────────────────────────────────────────────────────────

export function hivDomain(c: Ctx): DomainResult {
  const i = c.i; const h = i.hiv; const p = i.procedure;
  const b = new DomainBuilder('hiv', 'HIV', c.bandLabel, c.has('hiv'));
  if (!c.has('hiv')) return b.done();
  const cd4 = c.lab('cd4'); const vl = c.lab('viralLoad');
  b.value(`CD4 ${cd4 ?? '—'} · VL ${vl == null ? '—' : vl < 50 ? '<50 (undetectable)' : vl}`, h.onArt ? 'On ART' : h.onArt === false ? 'NOT on ART' : 'ART status not recorded');
  if (cd4 != null) b.why(describe(c, 'cd4')); else b.miss(missingLab('cd4', 'CD4 within 12 months (NYSDOH).'));
  if (vl != null) b.why(describe(c, 'viralLoad')); else b.miss(missingLab('viralLoad', 'Viral load within 6 months (NYSDOH).'));
  if (h.onArt == null) b.miss({ key: 'hiv.onArt', label: 'On antiretroviral therapy?', why: 'ART continuity and interactions.' });
  const controlled = h.onArt !== false && vl != null && vl < 200 && cd4 != null && cd4 > 200 && !c.isStale('viralLoad') && !c.isStale('cd4');
  const cites = ['nysdohPeriop'];
  if (controlled) b.find('info', 'Well-controlled HIV (on ART, VL <200, CD4 >200): outcomes close to people without HIV — manage as usual (NYSDOH A2). HIV is never a reason to refuse surgery.', cites);
  else if ((vl != null && vl >= 200) || (cd4 != null && cd4 <= 200) || h.onArt === false) {
    const major = p.grade === 'major' || p.grade === 'complex';
    b.find(major ? 'optimise' : 'precaution', `${[cd4 != null && cd4 <= 200 && `CD4 ${cd4} (≤200)`, vl != null && vl >= 200 && `viral load ${vl} (≥200)`, h.onArt === false && 'not on ART'].filter(Boolean).join(', ')}: higher risk of SSI, poor healing and pneumonia — consult the HIV clinician; start/restart ART, treat opportunistic infections and malnutrition before elective ${major ? 'major ' : ''}surgery where possible (NYSDOH A3). Never delay emergency surgery.`, cites);
    if (cd4 != null && cd4 < 200 && !h.cotrimoxazole && !c.meds.classes.has('cotrimoxazole')) b.rec('CD4 <200: confirm cotrimoxazole prophylaxis.', ['whoHiv2021']);
  } else if (c.isStale('viralLoad') || c.isStale('cd4')) b.find('precaution', 'CD4 / viral load out of date (VL 6 months, CD4 12 months): repeat; do not delay urgent surgery.', cites);
  if (h.opportunisticInfection) b.find('optimise', 'Active opportunistic infection / AIDS-defining illness: treat before elective surgery.', cites);
  if (c.has('activeTb')) b.find('postpone', 'Active tuberculosis: postpone elective surgery until treated / non-infectious; airborne precautions for urgent surgery.', ['whoHiv2021']);
  if (c.has('hepB') || c.has('hepC')) b.rec('Hepatitis B/C co-infection: check liver function, albumin and clotting; do not stop TDF/3TC (HBV flare).', cites);
  const egfr = c.renal.egfr;
  if (c.meds.classes.has('tdf') && egfr != null && egfr < 60) b.find('precaution', `Tenofovir disoproxil with eGFR ${fmt(egfr, 0)}: review the dose / switch with the HIV clinician; avoid nephrotoxins.`, ['liverpoolHiv']);
  for (const x of hivInteractions(c.meds, { egfr, plannedGa: p.anaesthesia === 'general' || p.anaesthesia === 'local_sedation' })) b.find(x.severity === 'avoid' ? 'precaution' : 'info', x.text, x.cites, false);
  if (!h.regimen && !c.meds.byClass.boostedPi && !c.meds.byClass.dolutegravir && !c.meds.byClass.efavirenz && !c.meds.byClass.tdf) b.miss({ key: 'hiv.regimen', label: 'ART regimen', why: 'Interactions with anaesthetic and analgesic drugs.' });
  b.rec('Do not stop ART: give the morning dose with a sip of water; plan doses while nil by mouth (liquid / dispersible forms, timing) and restart as soon as eating.', cites);
  b.rec('Check every peri-operative drug in the University of Liverpool HIV Drug Interactions checker.', ['liverpoolHiv']);
  b.rec('Standard (universal) precautions; staff needlestick: wash, report, PEP as soon as possible — ideally within 2 h, no later than 72 h.', ['hivPep']);
  b.rec('Confidential: HIV status stays within the care team; it is excluded from shareable/patient-facing exports unless the clinician includes it (NDPA 2023 sensitive data).', ['ndpa2023']);
  if (c.child) b.rec('Child: weight-based ART doses; the same interaction rules apply.', ['liverpoolHiv']);
  return b.done();
}

// ── Glycaemic ────────────────────────────────────────────────────────────

export function glycaemicDomain(c: Ctx): DomainResult {
  const i = c.i; const p = i.procedure;
  const dm = c.has('diabetes') || c.meds.classes.has('insulin') || c.meds.classes.has('metformin') || c.meds.classes.has('sulfonylurea') || c.meds.classes.has('sglt2i');
  const steroid = c.has('steroidUse') || c.meds.classes.has('steroid');
  const b = new DomainBuilder('glycaemic', 'Diabetes, glucose and steroids', c.bandLabel);
  const a1c = c.lab('hba1c'); const glu = c.lab('glucose');
  if (dm) {
    if (a1c == null) { b.miss(missingLab('hba1c', 'HbA1c within 3 months (NICE NG45).')); b.find('precaution', 'Diabetes with no HbA1c in the last 3 months: request one (NICE NG45).', ['ng45']); }
    else {
      b.why(describe(c, 'hba1c')); b.value(`HbA1c ${a1c}% (${Math.round((a1c - 2.15) * 10.929)} mmol/mol)`);
      if (c.isStale('hba1c')) b.find('precaution', 'HbA1c older than 3 months: repeat (NICE NG45).', ['ng45']);
      if (a1c > 8.5) b.find(p.grade === 'minor' && p.anaesthesia === 'local' ? 'precaution' : 'optimise', `HbA1c ${a1c}% (>8.5% / 69 mmol/mol): optimise glycaemic control before elective surgery — refer to the diabetes team (CPOC 2021; ADA: aim <8%).`, ['cpoc2021dm', 'ada2025']);
      else if (a1c > 8.0) b.find('precaution', `HbA1c ${a1c}%: above the ADA <8% aim; CPOC accepts ≤8.5% — proceed with careful peri-operative glucose management.`, ['ada2025', 'cpoc2021dm']);
    }
    b.rec('Peri-operative capillary glucose target 6–10 mmol/L (up to 12 acceptable; CPOC) / 100–180 mg/dL (ADA); first on the list; VRIII if more than one meal will be missed.', ['cpoc2021dm', 'ada2025']);
    b.mon('Capillary glucose before surgery, hourly in theatre and recovery, then 4–6-hourly (hourly on VRIII); ketones if on an SGLT2 inhibitor or glucose >12.');
    if (c.child) b.rec('Child with diabetes: plan with the paediatric diabetes team; first on the morning list; IV dextrose-containing maintenance with insulin.', ['cpoc2021dm']);
  }
  if (glu != null) {
    b.why(describe(c, 'glucose'));
    if (glu < 4) b.find('precaution', `Glucose ${glu} mmol/L: hypoglycaemia — treat and recheck before induction.`, ['cpoc2021dm']);
    else if (glu > 20) b.find('postpone', `Glucose ${glu} mmol/L (>20): check ketones / exclude DKA or HHS; postpone elective surgery until controlled (practice convention).`, ['cpoc2021dm', 'localElectrolytes']);
    else if (glu > 12) b.find('precaution', `Glucose ${glu} mmol/L (>12): check ketones; correct with insulin before surgery (CPOC).`, ['cpoc2021dm']);
    else if (!dm && glu >= 11.1) b.find('precaution', `Random glucose ${glu} mmol/L with no diabetes recorded: possible undiagnosed diabetes — HbA1c.`, ['ada2025']);
  } else if (dm) b.miss(missingLab('glucose', 'Capillary glucose on the day.'));
  if (steroid) {
    b.find('precaution', 'Long-term steroids (≥5 mg prednisolone or equivalent for ≥4 weeks): adrenal suppression — continue the usual dose; hydrocortisone 100 mg IV at induction, then 200 mg/24 h for major surgery, doubling the usual dose for 48 h after minor/intermediate (Woodcock 2020). Steroids also slow wound healing and raise glucose.', ['woodcock2020']);
    b.mon('Glucose 4–6-hourly while on peri-operative steroid cover.');
  }
  if (!dm && !steroid && glu == null) b.r.applicable = false;
  return b.done();
}

// ── Respiratory / airway ─────────────────────────────────────────────────

export function respiratoryDomain(c: Ctx): DomainResult {
  const i = c.i; const p = i.procedure;
  const b = new DomainBuilder('respiratory', 'Respiratory, airway and OSA', c.bandLabel);
  const spo2 = i.vitals.spo2?.value ?? null;
  const ga = p.anaesthesia === 'general' || p.anaesthesia === 'neuraxial' || p.anaesthesia === 'local_sedation';
  if (!c.child) {
    if (c.ageYears != null && ga) {
      const a = ariscat({ ageYears: c.ageYears, spo2, respiratoryInfectionLastMonth: c.has('recentUrti'), hbGdl: c.lab('hb'), upperAbdominal: !!p.upperAbdominal, intrathoracic: !!p.intrathoracic, durationMin: p.durationMin ?? null, emergency: p.urgency === 'emergency' });
      b.value(`ARISCAT ${a.score}`, `${a.band} pulmonary risk`);
      if (a.missing.length) b.why(`ARISCAT missing: ${a.missing.join(', ')} (counted as 0).`);
      b.r.cites.push('ariscat2010');
      if (a.band !== 'low') b.find('precaution', `ARISCAT ${a.score} (${a.band} risk of pulmonary complications): lung-protective ventilation, regional/opioid-sparing analgesia, incentive spirometry and early mobilisation.`, ['ariscat2010']);
    }
    const sb = stopBang({ ...i.stopBang, hypertension: c.has('hypertension'), bmi: c.bmi, ageYears: c.ageYears, male: i.patient.sex == null ? null : i.patient.sex === 'male' });
    b.why(`STOP-Bang ${sb.score}/8 (${sb.answered}/8 answered) — ${sb.band} OSA risk.`);
    b.r.cites.push('stopbang');
    if (sb.answered < 8) b.miss({ key: 'stopBang', label: 'STOP-Bang questions (snoring, tiredness, observed apnoea, neck >40 cm)', why: 'OSA risk.' });
    if (sb.band === 'high' || c.has('osa')) b.find('precaution', `${c.has('osa') ? 'Known OSA' : `STOP-Bang ${sb.score} (high risk)`}: bring CPAP; opioid-sparing analgesia; avoid heavy sedation; monitored bed with continuous SpO₂ the first night; not for day case if poorly controlled.`, ['stopbang']);
  } else {
    b.notValid('ARISCAT and STOP-Bang are adult tools — not applied to children.');
    const pcw = postConceptionalWeeks(i.patient.ageDays, i.patient.gestationAtBirthWeeks);
    const prem = (i.patient.gestationAtBirthWeeks ?? 40) < 37 || c.has('prematurity');
    if (pcw != null) b.why(`Post-conceptional age ${pcw} weeks (born at ${i.patient.gestationAtBirthWeeks} weeks).`);
    else if (prem && (c.ageYears ?? 99) < 1.5) b.miss({ key: 'patient.gestationAtBirthWeeks', label: 'Gestation at birth (weeks)', why: 'Post-conceptional age for apnoea risk.' });
    if (prem && pcw != null && pcw < 60) b.find('precaution', `Ex-premature infant at ${pcw} weeks post-conceptional age (<60): risk of post-operative apnoea — not a day case; overnight apnoea and SpO₂ monitoring; caffeine per local protocol; regional/awake technique where possible (Coté 1995).`, ['cote1995']);
    else if (!prem && (i.patient.ageDays ?? 9999) < 46 * 7 - 40 * 7) b.find('precaution', 'Term infant under 46 weeks post-conceptional age: overnight apnoea monitoring after GA.', ['cote1995']);
    if (c.has('recentUrti')) b.find(p.urgency === 'elective' ? 'optimise' : 'precaution', 'Upper respiratory tract infection within the last 2 weeks: about twice the risk of peri-operative respiratory adverse events — defer elective surgery 2 weeks unless minor; if proceeding, senior anaesthetist, avoid airway instrumentation where possible (von Ungern-Sternberg 2010).', ['vonUngern2010']);
    if (c.has('osa')) b.find('precaution', 'OSA / adenotonsillar hypertrophy: monitored bed overnight, opioid-sparing analgesia.', ['stopbang']);
    if (c.has('asthma')) b.rec('Asthma: continue preventers; bronchodilator before induction; defer if there is a current exacerbation.', ['vonUngern2010']);
    const vr = vitalRange(c.band);
    const rr = i.vitals.rr?.value; const hr = i.vitals.hr?.value;
    if (rr != null && (rr > vr.rr[1] + 10 || rr < vr.rr[0] - 5)) b.find('precaution', `Respiratory rate ${rr} outside the ${vr.label} range (${vr.rr[0]}–${vr.rr[1]}): review before surgery.`, ['apls']);
    if (hr != null && (hr > vr.hr[1] + 20 || hr < vr.hr[0] - 20)) b.find('precaution', `Heart rate ${hr} outside the ${vr.label} range (${vr.hr[0]}–${vr.hr[1]}).`, ['apls']);
  }
  if (spo2 != null) {
    b.why(`SpO₂ ${spo2}% on air (vital signs${i.vitals.spo2?.at ? `, ${i.vitals.spo2.at.slice(0, 10)}` : ''}).`);
    if (spo2 <= 90) b.find('optimise', `SpO₂ ${spo2}%: find and treat the cause before elective surgery.`, ['ariscat2010']);
    else if (spo2 < 94) b.find('precaution', `SpO₂ ${spo2}%: below normal — chest review.`, ['ariscat2010']);
  } else b.miss({ key: 'vital:spo2', label: 'SpO₂', why: 'ARISCAT and oxygenation.' });
  if (!c.child && c.has('recentUrti')) b.find('precaution', 'Respiratory infection in the last month (ARISCAT +17): consider deferring elective surgery under GA.', ['ariscat2010']);
  if (c.has('copd') || c.has('asthma')) b.rec('Bring inhalers; optimise bronchodilators; defer for an exacerbation.', ['ariscat2010']);
  if (c.has('smoker')) b.find('precaution', 'Current smoker: stop now — at least 4 weeks before surgery improves wound healing and lung complications (WHO 2020; ESC 2022 I B); nicotine replacement is safe.', ['whoTobacco2020', 'esc2022']);
  if (p.headNeck) b.rec('Head and neck surgery: airway plan (shared airway, possible difficult intubation) with the anaesthetist.', []);
  return b.done();
}

// ── Electrolytes ─────────────────────────────────────────────────────────

export function electrolytesDomain(c: Ctx): DomainResult {
  const b = new DomainBuilder('electrolytes', 'Electrolytes', c.bandLabel);
  const k = c.lab('k'); const na = c.lab('na'); const mg = c.lab('magnesium'); const po4 = c.lab('phosphate');
  const el = c.i.procedure.urgency === 'elective';
  if (k == null && na == null) { b.miss(missingLab('k', 'Potassium and sodium (with creatinine).')); return b.done(); }
  b.r.cites.push('localElectrolytes');
  if (k != null) {
    b.why(describe(c, 'k'));
    if (c.band === 'neonate') b.why('Neonate: heel-prick samples often haemolyse — confirm a high K⁺ on a free-flowing sample.');
    if (k < 3.0 || k > 6.0) b.find(el ? 'postpone' : 'precaution', `K⁺ ${k} mmol/L: ${k < 3 ? 'below 3.0' : 'above 6.0'} — correct and recheck before elective surgery (accepted practice; no formal guideline); ECG.`, ['localElectrolytes', 'esc2022']);
    else if (k < 3.5 || k > 5.5) b.find('precaution', `K⁺ ${k} mmol/L: correct in good time (ESC 2022); check magnesium.`, ['esc2022']);
  }
  if (na != null) {
    b.why(describe(c, 'na'));
    if (na < 125 || na > 155) b.find(el ? 'postpone' : 'precaution', `Na⁺ ${na} mmol/L: correct slowly and find the cause before elective surgery (accepted practice; owner to confirm thresholds).`, ['localElectrolytes']);
    else if (na < 130 || na > 150) b.find('precaution', `Na⁺ ${na} mmol/L: investigate; avoid hypotonic fluids.`, ['localElectrolytes']);
  }
  if (mg != null && mg < 0.6) b.find('precaution', `Magnesium ${mg} mmol/L: replace (arrhythmia, refeeding).`, ['esc2022', 'cg32']);
  if (po4 != null && po4 < 0.6) b.find('precaution', `Phosphate ${po4} mmol/L: replace; check refeeding risk.`, ['cg32']);
  return b.done();
}

// ── Frailty and the older patient ────────────────────────────────────────

export function frailtyDomain(c: Ctx): DomainResult {
  const i = c.i; const f = i.functional; const p = i.procedure;
  const applies = c.older || f.cfs != null || c.has('dementia');
  const b = new DomainBuilder('frailty', 'Frailty, cognition and the older patient', c.bandLabel, applies);
  if (!applies) return b.done();
  if (f.cfs == null) { b.miss({ key: 'functional.cfs', label: 'Clinical Frailty Scale (1–9)', why: 'CPOC/BGS 2021 Rec 3: everyone over 65.' }); b.find('precaution', 'Record the Clinical Frailty Scale (CPOC/BGS 2021 Rec 3; ESC 2022 frailty screen at ≥70 before intermediate/high-risk surgery).', ['cpocFrailty2021', 'esc2022']); }
  else {
    b.value(`CFS ${f.cfs}`, f.cfs >= 5 ? 'Living with frailty' : f.cfs === 4 ? 'Very mild frailty' : 'Not frail');
    b.r.cites.push('rockwoodCfs');
    if (f.cfs >= 5) b.find(p.grade === 'minor' && p.anaesthesia === 'local' ? 'precaution' : 'optimise', `CFS ${f.cfs} (≥5): comprehensive geriatric assessment and optimisation before surgery, a documented cognitive assessment, and shared decision-making about benefit vs burden (CPOC/BGS 2021 Rec 4–5).`, ['cpocFrailty2021']);
    if (f.cfs >= 7) b.find('precaution', `CFS ${f.cfs}: severe frailty — discuss goals, treatment escalation plan and realistic outcomes; consider non-operative options.`, ['cpocFrailty2021']);
  }
  const deliriumRisk = (c.ageYears ?? 0) >= 65 || c.has('dementia') || c.has('sepsis');
  if (deliriumRisk) {
    b.find('precaution', `Delirium risk (${[(c.ageYears ?? 0) >= 65 && 'age ≥65', c.has('dementia') && 'dementia / cognitive impairment', c.has('sepsis') && 'severe illness', c.has('sensoryImpairment') && 'sensory impairment'].filter(Boolean).join(', ')}): multicomponent prevention — orientation, glasses and hearing aids, sleep, hydration, mobilisation, avoid catheters; avoid benzodiazepines and pethidine; minimise anticholinergics (NICE CG103; ESAIC 2024).`, ['cg103', 'esaic2024delirium']);
    b.mon('4AT daily after surgery (≥4 = possible delirium).');
  }
  if (f.fourAT != null) {
    if (f.fourAT >= 4) b.find(p.urgency === 'elective' ? 'postpone' : 'precaution', `4AT ${f.fourAT} (≥4): possible delirium now — find and treat the cause before elective surgery.`, ['the4at']);
    else if (f.fourAT >= 1) b.find('precaution', `4AT ${f.fourAT}: possible cognitive impairment — formal cognitive assessment; involve family.`, ['the4at']);
  }
  const anticho = c.meds.byClass.anticholinergic ?? []; const benzo = c.meds.byClass.benzodiazepine ?? [];
  if (anticho.length || benzo.length) b.rec(`Review ${[...anticho, ...benzo].join(', ')}: anticholinergic / sedative burden raises delirium and falls risk (STOPP).`, ['cg103']);
  if (i.medications.length >= 5) b.rec(`Polypharmacy (${i.medications.length} medicines): pharmacist or geriatric medicine review (CPOC/BGS 2021).`, ['cpocFrailty2021']);
  if (f.capacity === 'lacks') b.find('precaution', 'Lacks capacity for this decision: best-interests process with family/representative; record advance wishes.', ['cpocFrailty2021']);
  else if (f.capacity === 'unknown' && (c.has('dementia') || (f.fourAT ?? 0) >= 4)) b.find('precaution', 'Decision-making capacity not yet assessed in a patient with cognitive impairment: assess capacity for this decision before consent; involve family/representative; record advance wishes.', ['cpocFrailty2021']);
  else if (f.capacity == null && c.older) b.miss({ key: 'functional.capacity', label: 'Decision-making capacity', why: 'Consent and shared decision-making.' });
  if (c.has('falls')) b.rec('History of falls: falls precautions after surgery; review sedatives and antihypertensives.', ['cpocFrailty2021']);
  if (c.older) {
    b.rec('Older patient: keep warm (hypothermia), pressure-area care from admission, early mobilisation, continence (avoid routine catheters), discharge planning and social support from the start.', ['cpocFrailty2021']);
    b.why('Cardiac and pulmonary risk rise with age (ESC 2022: age ≥65 is a risk factor; ARISCAT adds points over 50 and 80).');
    if (c.renal.crcl != null) b.why(`Dose renally cleared drugs by Cockcroft–Gault CrCl ${fmt(c.renal.crcl, 0)} mL/min.`);
  }
  return b.done();
}

// ── The child ────────────────────────────────────────────────────────────

export function paediatricDomain(c: Ctx): DomainResult {
  const i = c.i; const p = i.procedure;
  const b = new DomainBuilder('paediatric', 'Child: weight, fluids, analgesia, consent', c.bandLabel, c.child);
  if (!c.child) return b.done();
  const w = c.weightKg;
  if (w == null) { b.find('precaution', 'Weight in kg is mandatory for a child: weigh before any drug or fluid is prescribed.', ['bnfc']); b.miss({ key: 'weightKg', label: 'Weight (kg)', why: 'Every dose and fluid volume in a child.' }); }
  else {
    const wa = i.patient.weightKg?.at ? daysSince(i.patient.weightKg.at, c.now) : null;
    if (wa != null && wa > 30) b.find('precaution', `Weight is ${wa} days old: re-weigh (children grow; doses depend on it).`, ['bnfc']);
    b.value(`${w} kg`);
    const mf = hollidaySegarMl(w);
    b.rec(`Maintenance fluid (Holliday–Segar): ${mf} mL/day ≈ ${Math.round(mf / 24)} mL/h — isotonic crystalloid (e.g. 0.9% saline / Hartmann\'s with 5% glucose as needed); restrict to 70% if at risk of ADH excess (NICE NG29).`, ['nice29']);
    const para = Math.round(15 * w); const paraMax = Math.min(60 * w, 4000);
    if (c.band === 'neonate') b.rec('Paracetamol in neonates: use the neonatal dose by post-menstrual age (lower maximum) — check the BNFc.', ['bnfc']);
    else b.rec(`Paracetamol ${para} mg (15 mg/kg) 6-hourly; maximum ${Math.round(paraMax)} mg/day (60 mg/kg/day, not over 4 g).`, ['bnfc']);
    if ((c.ageYears ?? 0) >= 0.25 && w > 5) {
      const ibu = Math.round(10 * w); const ibuMax = Math.min(30 * w, 2400);
      b.rec(`Ibuprofen ${Math.round(5 * w)}–${ibu} mg (5–10 mg/kg) 6–8-hourly with food; maximum ${Math.round(ibuMax)} mg/day (30 mg/kg/day) — avoid with renal impairment, dehydration, sickle nephropathy, bleeding risk or uncontrolled asthma.`, ['bnfc']);
    }
  }
  b.rec(`Pain assessment: ${(c.ageYears ?? 0) < 4 ? 'FLACC (2 months to 7 years)' : (c.ageYears ?? 0) < 8 ? 'Wong-Baker FACES or FLACC' : 'numeric rating scale 0–10'}.`, []);
  b.rec('Consent from a parent or legal guardian, with the child\'s own assent in words they understand; a competent adolescent\'s view carries weight.', []);
  if (c.has('safeguardingConcern') || (p.name && /burn|scald|fracture/i.test(p.name) && (c.ageYears ?? 99) < 5)) b.find('precaution', 'Safeguarding: the history or injury pattern needs a safeguarding check (consistent mechanism? delay in presentation?) — involve the named safeguarding lead before discharge.', []);
  b.rec('Fasting by age (ESAIC 2022): solids 6 h, formula/other milk 4 h, breast milk 3 h, clear fluids up to 1 h.', ['esaic2022paed']);
  b.rec('Parent present at induction where possible; play specialist; topical anaesthetic cream for cannulation.', []);
  return b.done();
}

// ── Limb perfusion (Doppler, WIfI) ───────────────────────────────────────

function legFindings(name: string, l: DopplerLeg): { worst: 'normal' | 'pad' | 'severe' | 'unknown'; lines: string[]; ischaemia: WifiGrade | null } {
  const lines: string[] = []; let worst: 'normal' | 'pad' | 'severe' | 'unknown' = 'unknown';
  const set = (w: typeof worst) => { const r = { unknown: 0, normal: 1, pad: 2, severe: 3 }; if (r[w] > r[worst]) worst = w; };
  const ankle = Math.min(...[l.dpMmHg, l.ptMmHg].filter((v): v is number => v != null && v > 0));
  if (l.abi != null) {
    lines.push(`${name}: ABI ${l.abi}${l.nonCompressible ? ' (non-compressible — ABI unreliable; use toe pressure / TBI)' : ''}`);
    if (!l.nonCompressible) { if (l.abi < 0.4) set('severe'); else if (l.abi < 0.9) set('pad'); else set('normal'); }
  }
  if (Number.isFinite(ankle) && ankle < 50) { lines.push(`${name}: ankle pressure ${ankle} mmHg (<50)`); set('severe'); }
  if (l.tbi != null) { lines.push(`${name}: TBI ${l.tbi}${l.tbi < 0.7 ? ' (<0.70 abnormal)' : ''}`); set(l.tbi < 0.7 ? 'pad' : 'normal'); }
  if (l.toePressureMmHg != null) { lines.push(`${name}: toe pressure ${l.toePressureMmHg} mmHg`); if (l.toePressureMmHg < 30) set('severe'); }
  if (l.tcpo2MmHg != null) { lines.push(`${name}: TcPO₂ ${l.tcpo2MmHg} mmHg${l.tcpo2MmHg < 25 ? ' (<25: healing unlikely)' : ''}`); if (l.tcpo2MmHg < 30) set('severe'); }
  const wf = Object.entries(l.waveforms ?? {});
  if (wf.length) {
    lines.push(`${name} waveforms: ${wf.map(([s, w]) => `${s} ${w}`).join(', ')}`);
    if (wf.some(([, w]) => w === 'monophasic' || w === 'absent')) set('severe'); else set('normal');
  }
  if (l.stenosis) lines.push(`${name}: ${l.stenosis}`);
  const ischaemia = wifiIschaemia({ abi: l.abi, anklePressure: Number.isFinite(ankle) ? ankle : null, toePressure: l.toePressureMmHg, tcpo2: l.tcpo2MmHg, nonCompressible: !!l.nonCompressible });
  return { worst, lines, ischaemia };
}

export function perfusionDomain(c: Ctx): DomainResult {
  const i = c.i; const p = i.procedure;
  const indicated = c.has('pad') || c.has('diabeticFoot') || c.has('footUlcer') || c.has('lowerLimbWound') || !!p.foot || (!!p.lowerLimb && (p.amputation || /debrid|graft|flap/i.test(p.name)));
  const dop = confirmedDoppler(i.doppler);
  const b = new DomainBuilder('perfusion', 'Limb perfusion (Doppler, WIfI)', c.bandLabel, indicated || !!i.doppler);
  if (!b.r.applicable) return b.done();
  if (!dop) {
    if (i.doppler) b.why('A Doppler report was captured but no field has been confirmed — it is not used.');
    b.miss({ key: 'doppler', label: 'Arterial Doppler / duplex (ABI, TBI or toe pressure, waveforms)', why: 'IWGDF 2023 Rec 5: exclude PAD before a non-emergency invasive foot procedure.' });
    b.find(p.sourceControl ? 'precaution' : 'precaution', 'Diabetic foot / lower-limb procedure without a confirmed perfusion study: pedal Doppler waveforms with ABI and TBI before non-emergency foot surgery (IWGDF 2023 Rec 2, 4, 5). Absent foot pulses or monophasic signals need vascular assessment.', ['iwgdf2023']);
    return b.done();
  }
  const legs = ([['Right', dop.right], ['Left', dop.left]] as const).filter(([, l]) => !!l).map(([n, l]) => ({ n, ...legFindings(n, l!) }));
  for (const l of legs) for (const line of l.lines) b.why(line);
  if (dop.conclusion) b.why(`Reporter's conclusion: ${dop.conclusion}`);
  b.r.cites.push('iwgdf2023', 'esc2024pad');
  const severe = legs.some(l => l.worst === 'severe');
  const pad = legs.some(l => l.worst === 'pad');
  const iGrades = legs.map(l => l.ischaemia).filter((g): g is WifiGrade => g != null);
  const ig = iGrades.length ? (Math.max(...iGrades) as WifiGrade) : null;
  const w = i.foot.wound; const inf = i.foot.infection;
  if (ig != null && w != null && inf != null) {
    const st = wifiStage(w as WifiGrade, ig, fiFromIwgdf(inf));
    b.value(`WIfI W${w} I${ig} fI${fiFromIwgdf(inf)} — stage ${st.stage}`, `1-year amputation risk ${st.amputationRisk}; benefit of revascularisation ${st.revascBenefit}`);
    b.why(`WIfI (Mills 2014): amputation risk ${st.amputationRisk}, likely benefit of revascularisation ${st.revascBenefit} (assuming infection is controlled first).`);
    b.r.cites.push('wifi2014');
    if (st.revascBenefit === 'high' || st.revascBenefit === 'moderate') b.rec(`WIfI suggests ${st.revascBenefit} benefit from revascularisation: vascular surgery opinion.`, ['wifi2014']);
  } else {
    if (ig != null) b.value(`WIfI ischaemia grade I${ig}`);
    if (w == null) b.miss({ key: 'foot.wound', label: 'WIfI wound grade (0–3)', why: 'WIfI stage.' });
    if (inf == null) b.miss({ key: 'foot.infection', label: 'IWGDF/IDSA infection grade (1–4)', why: 'WIfI stage; severe infection needs urgent surgery.' });
  }
  const infected = (inf ?? 1) >= 3 || !!p.sourceControl;
  if (severe) {
    if (infected) {
      b.find('precaution', 'Severe ischaemia WITH foot infection: urgent drainage / debridement of the infected diabetic foot must NOT be delayed — do it now and get an urgent vascular opinion in parallel (IWGDF 2023 Rec 14; IWGDF/IDSA 2023).', ['iwgdf2023', 'iwgdfInfection2023'], false);
    } else {
      b.find('optimise', 'Severe ischaemia (toe pressure <30 or TcPO₂ <30 mmHg, ankle <50 mmHg, ABI <0.4, or monophasic/absent waveforms): OPTIMISE BEFORE SURGERY — urgent vascular imaging and revascularisation assessment; debridement, minor amputation or a graft is unlikely to heal without it (IWGDF 2023 Rec 7, 8, 13).', ['iwgdf2023']);
    }
  } else if (pad) b.find('precaution', 'Peripheral arterial disease (ABI <0.9 or TBI <0.70): healing may be slow — vascular opinion; consider revascularisation if the wound does not shrink 50% in 4 weeks (IWGDF 2023 Rec 12, 15).', ['iwgdf2023']);
  else if (legs.length) b.find('info', 'No significant arterial insufficiency on the confirmed study (ABI 0.9–1.3, TBI ≥0.70, triphasic/biphasic waveforms make PAD less likely — IWGDF 2023 Rec 2/4).', ['iwgdf2023']);
  if (legs.some(l => l.lines.some(x => /non-compressible/.test(x))) && !legs.some(l => l.ischaemia != null)) b.miss({ key: 'doppler.toe', label: 'Toe pressure / TBI or TcPO₂', why: 'ABI is unreliable in calcified, non-compressible vessels.' });
  if (p.tourniquet && (severe || pad)) b.rec('Avoid a tourniquet on an ischaemic limb or over a bypass graft.', ['iwgdf2023']);
  if (p.amputation) b.rec('Amputation level: choose by perfusion at the level (TcPO₂ / toe or ankle pressure, bleeding at the cut edge) and function; consider revascularisation first if it would allow a more distal level.', ['iwgdf2023', 'wifi2014']);
  if (dop.right?.dvt || dop.left?.dvt) b.why('Venous duplex: DVT — see the VTE card.');
  return b.done();
}
