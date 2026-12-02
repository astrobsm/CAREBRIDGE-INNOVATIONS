/**
 * Cross-domain correlation rules: signs, vital-sign trends, results and
 * medicines read TOGETHER. Each rule fires only when the data it needs is in
 * the record, states its basis, and lists the readings it fired on. Quality
 * over count: every rule here is one a consultant would expect a registrar
 * to make at the bedside.
 *
 * Pure.
 */
import type { CaseCorrelation, Severity } from './types';
import { fmtWhen, normalRange, type VitalPoint, type VitalsAnalysis } from './vitalsTrend';

const HOUR = 3600_000;
const DAY = 24 * HOUR;

/** Laboratory series in canonical units, keyed by the engine's analyte key. */
export interface LabView {
  points: (key: string) => VitalPoint[];
  latest: (key: string) => VitalPoint | null;
  rangeHigh: (key: string) => number | undefined;
  rangeLow: (key: string) => number | undefined;
}

export function labView(series: { key: string; points: { t: number; value: number }[]; range?: { low?: number; high?: number } }[]): LabView {
  const by = new Map(series.map(s => [s.key, s]));
  const points = (key: string) => (by.get(key)?.points ?? []).map(p => ({ t: p.t, v: p.value })).sort((a, b) => a.t - b.t);
  return {
    points,
    latest: key => { const p = points(key); return p.length ? p[p.length - 1] : null; },
    rangeHigh: key => by.get(key)?.range?.high,
    rangeLow: key => by.get(key)?.range?.low,
  };
}

export interface CorrelationInput {
  ageYears: number | null;
  now: Date;
  vitals: VitalsAnalysis;
  labs: LabView;
  /** Current medicines, as written. */
  medications: string[];
  diabetic: boolean;
  /** Within 30 days of an operation (or one in progress). */
  postOp: { procedure: string; at: number } | null;
  immobile: boolean;
  /** Active wounds: label, and whether chronic / a diabetic foot. */
  wounds: { label: string; chronic: boolean; diabeticFoot: boolean }[];
  /** Documented leg signs (e.g. "Unilateral calf swelling — Clerking examination"). */
  legSigns: string[];
}

const listOf = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const fmt = (n: number, d = 1) => (Number.isInteger(n) ? String(n) : n.toFixed(d));
const lab = (label: string, unit: string, p: VitalPoint) => `${label} ${fmt(p.v)} ${unit} (${fmtWhen(p.t)})`;
const recent = (p: VitalPoint | null | undefined, now: Date, days: number) => !!p && now.getTime() - p.t <= days * DAY;

// ── Shared readings ─────────────────────────────────────────────────────

/** KDIGO 2012: creatinine rise ≥ 26.5 µmol/L within 48 h, or ≥ 1.5 × the lowest value in the previous 7 days. */
export function kdigoAki(cr: VitalPoint[]): { met: boolean; rise48?: number; ratio?: number; baseline?: VitalPoint; latest?: VitalPoint; stage?: 1 | 2 | 3 } {
  if (cr.length < 2) return { met: false };
  const last = cr[cr.length - 1];
  const prior = cr.slice(0, -1).filter(p => p.t <= last.t);
  const in48 = prior.filter(p => last.t - p.t <= 2 * DAY);
  const in7 = prior.filter(p => last.t - p.t <= 7 * DAY);
  const rise48 = in48.length ? last.v - Math.min(...in48.map(p => p.v)) : 0;
  const baseline = in7.length ? in7.reduce((a, b) => (b.v < a.v ? b : a)) : undefined;
  const ratio = baseline && baseline.v > 0 ? last.v / baseline.v : undefined;
  const met = rise48 >= 26.5 || (ratio != null && ratio >= 1.5);
  if (!met) return { met, rise48, ratio, baseline, latest: last };
  const stage: 1 | 2 | 3 = (ratio != null && ratio >= 3) || last.v >= 354 ? 3 : ratio != null && ratio >= 2 ? 2 : 1;
  return { met, rise48, ratio, baseline, latest: last, stage };
}

/** Nephrotoxic or AKI-relevant medicines named in the current list. */
export const NEPHROTOXIC: { re: RegExp; group: string }[] = [
  { re: /\b(ibuprofen|diclofenac|naproxen|ketorolac|piroxicam|meloxicam|celecoxib|etoricoxib|indometacin|indomethacin|aceclofenac|ketoprofen|nsaids?)\b/i, group: 'NSAID' },
  { re: /\b(gentamicin|amikacin|streptomycin|tobramycin|kanamycin|neomycin)\b/i, group: 'aminoglycoside' },
  { re: /\bvancomycin\b/i, group: 'vancomycin' },
  { re: /\b\w+pril\b/i, group: 'ACE inhibitor' },
  { re: /\b\w+sartan\b/i, group: 'ARB' },
  { re: /\b(contrast|iohexol|iopamidol|omnipaque|gadolinium)\b/i, group: 'contrast' },
  { re: /\b(amphotericin|colistin|polymyxin)\b/i, group: 'other nephrotoxic antimicrobial' },
];

export function nephrotoxicMeds(meds: string[]): string[] {
  const out: string[] = [];
  for (const m of meds) for (const { re, group } of NEPHROTOXIC) if (re.test(m)) { out.push(`${m} (${group})`); break; }
  return out;
}

const tachycardic = (i: CorrelationInput) => {
  const p = i.vitals.latest.pulse; const high = normalRange('pulse', i.ageYears).high ?? 100;
  return p && recent(p, i.now, 3) && p.v > (i.ageYears != null && i.ageYears < 16 ? high : 90) ? p : null;
};
const tachypnoeic = (i: CorrelationInput) => {
  const p = i.vitals.latest.rr; const high = normalRange('rr', i.ageYears).high ?? 20;
  return p && recent(p, i.now, 3) && p.v > (i.ageYears != null && i.ageYears < 16 ? high : 20) ? p : null;
};

// ── Rules ───────────────────────────────────────────────────────────────

/**
 * Sepsis concern: abnormal temperature + tachycardia or tachypnoea + a raised
 * marker (WBC > 12 or < 4 ×10⁹/L, CRP > 50 mg/L, lactate ≥ 2 mmol/L) or a
 * score (qSOFA ≥ 2, NEWS2 ≥ 5).
 */
export function sepsisConcern(i: CorrelationInput): CaseCorrelation | null {
  const t = i.vitals.latest.temperature;
  const tempAbn = t && recent(t, i.now, 3) && (t.v >= 38.0 || t.v < 36.0) ? t : null;
  const hr = tachycardic(i), rr = tachypnoeic(i);
  if (!tempAbn || (!hr && !rr)) return null;
  const wbc = i.labs.latest('wbc'), crp = i.labs.latest('crp'), lac = i.labs.latest('lactate');
  const markers: string[] = [];
  if (wbc && recent(wbc, i.now, 3) && (wbc.v > 12 || wbc.v < 4)) markers.push(lab('WBC', '×10^9/L', wbc));
  if (crp && recent(crp, i.now, 3) && crp.v > 50) markers.push(lab('CRP', 'mg/L', crp));
  if (lac && recent(lac, i.now, 2) && lac.v >= 2) markers.push(lab('Lactate', 'mmol/L', lac));
  const q = i.vitals.qsofa, n = i.vitals.news2?.latest;
  const scores: string[] = [];
  if (q && q.score >= 2) scores.push(`qSOFA ${q.score}`);
  if (n && n.score >= 5) scores.push(`NEWS2 ${n.score}`);
  if (!markers.length && !scores.length) return null;
  const sbp = i.vitals.latest.sbp;
  const shocked = (sbp && sbp.v <= 90) || (lac && lac.v >= 4) || (i.vitals.map && i.vitals.map.value < 65);
  const severity: Severity = shocked ? 'life-threatening' : scores.length || (lac && lac.v >= 2) ? 'critical' : 'significant';
  const evidence = [
    `Temperature ${tempAbn.v} °C (${fmtWhen(tempAbn.t)})`,
    ...(hr ? [`Pulse ${hr.v} bpm (${fmtWhen(hr.t)})`] : []),
    ...(rr ? [`RR ${rr.v}/min (${fmtWhen(rr.t)})`] : []),
    ...markers, ...scores,
    ...(sbp && sbp.v <= 100 ? [`SBP ${sbp.v} mmHg (${fmtWhen(sbp.t)})`] : []),
  ];
  return {
    id: 'sepsis', title: shocked ? 'Possible septic shock' : 'Sepsis concern', severity,
    narrative: `${tempAbn.v >= 38 ? 'Fever' : 'Hypothermia'} with ${[hr && 'tachycardia', rr && 'tachypnoea'].filter(Boolean).join(' and ')}${markers.length ? `, ${markers.length === 1 ? 'a raised' : 'raised'} ${listOf(markers.map(m => m.split(' ')[0].replace('Lactate', 'lactate')))}` : ''}${scores.length ? ` and ${listOf(scores)}` : ''} — the physiological response to infection. ${shocked ? 'Hypotension / raised lactate suggests circulatory failure.' : 'Treat as sepsis until proven otherwise and look for the source.'}`,
    evidence,
    basis: 'SIRS criteria (ACCP/SCCM); Sepsis-3 qSOFA; NEWS2 ≥ 5 (RCP 2017); NICE NG51 (2024) — antibiotics within 1 hour for high risk.',
    actions: [
      'Senior review now; sepsis bundle within 1 hour: blood cultures BEFORE antibiotics, lactate, IV access',
      'Empirical antibiotics per local protocol within 1 hour (check allergies; cover the likely source)',
      'IV fluid bolus if hypotensive or lactate > 2 mmol/L; reassess after each bolus',
      'Find the source: wound / surgical site, chest, urine, lines; examine and culture',
      'Malaria test (RDT or film) — every febrile patient in Nigeria',
      'Hourly observations, urine output monitoring (catheter if needed), repeat lactate',
    ],
  };
}

/** Falling haemoglobin with a rising pulse or shock index: bleeding / anaemia decompensation. */
export function bleedingConcern(i: CorrelationInput): CaseCorrelation | null {
  const hb = i.labs.points('hb');
  if (hb.length < 2) return null;
  const last = hb[hb.length - 1];
  const prior = hb.slice(0, -1).filter(p => last.t - p.t <= 7 * DAY);
  if (!prior.length) return null;
  const peak = prior.reduce((a, b) => (b.v > a.v ? b : a));
  const drop = peak.v - last.v;
  if (drop < 1.5) return null;
  const pulse = i.vitals.series.pulse ?? [];
  const hrNow = pulse.length ? pulse[pulse.length - 1] : null;
  const hrBefore = pulse.filter(p => hrNow && p.t >= hrNow.t - 3 * DAY)[0];
  const hrRise = hrNow && hrBefore && hrNow.v - hrBefore.v >= 15 ? { from: hrBefore, to: hrNow } : null;
  const hrHigh = tachycardic(i);
  const si = i.vitals.shockIndex && i.vitals.shockIndex.value >= 0.9 && (i.ageYears == null || i.ageYears >= 16) ? i.vitals.shockIndex : null;
  if (!hrRise && !hrHigh && !si) return null;
  const severity: Severity = (si && si.value >= 1.0) || last.v < 7 ? 'critical' : 'significant';
  return {
    id: 'bleeding', title: 'Falling haemoglobin with haemodynamic response — possible bleeding', severity,
    narrative: `Haemoglobin has fallen ${fmt(drop)} g/dL (${fmt(peak.v)} → ${fmt(last.v)} g/dL) while ${[hrRise && `the pulse rose ${hrRise.from.v} → ${hrRise.to.v} bpm`, !hrRise && hrHigh && `the pulse is ${hrHigh.v} bpm`, si && `the shock index is ${si.value.toFixed(2)}`].filter(Boolean).join(' and ')}. ${i.postOp ? `After ${i.postOp.procedure}, concealed or wound bleeding must be excluded.` : 'Look for a source of blood loss (GI, wound, haematoma) or haemolysis.'}`,
    evidence: [lab('Hb', 'g/dL', peak), lab('Hb', 'g/dL', last),
      ...(hrRise ? [`Pulse ${hrRise.from.v} → ${hrRise.to.v} bpm (${fmtWhen(hrRise.from.t)} → ${fmtWhen(hrRise.to.t)})`] : hrHigh ? [`Pulse ${hrHigh.v} bpm (${fmtWhen(hrHigh.t)})`] : []),
      ...(si ? [`Shock index ${si.value.toFixed(2)} (${fmtWhen(si.at)})`] : [])],
    basis: 'A fall of ≥ 1.5 g/dL with a compensatory tachycardia (shock index ≥ 0.9) indicates significant blood loss before hypotension (ATLS classes of haemorrhage); NICE NG24 restrictive transfusion thresholds.',
    actions: [
      'Examine the wound, drains, dressings and abdomen; check stool for melaena',
      'Repeat FBC now; group and crossmatch; clotting screen (PT/INR, APTT, fibrinogen) and platelets',
      'Review anticoagulants and antiplatelets (including prophylactic heparin) and hold if bleeding',
      'Transfuse by the clinical picture and restrictive thresholds (Hb < 7 g/dL, < 8 with cardiovascular disease — NICE NG24)',
      ...(i.postOp ? ['Inform the operating surgeon: return to theatre may be needed'] : []),
    ],
  };
}

/** KDIGO AKI, with its likely contributors in the record (hypotension, nephrotoxic medicines, sepsis). */
export function akiConcern(i: CorrelationInput): CaseCorrelation | null {
  const k = kdigoAki(i.labs.points('creatinine'));
  if (!k.met || !k.latest) return null;
  const nephro = nephrotoxicMeds(i.medications);
  const sbp = i.vitals.latest.sbp;
  const hypo = (sbp && recent(sbp, i.now, 3) && sbp.v < 100) || (i.vitals.map && i.vitals.map.value < 65);
  const severity: Severity = k.stage === 3 ? 'critical' : k.stage === 2 || nephro.length || hypo ? 'significant' : 'moderate';
  return {
    id: 'aki', title: `Acute kidney injury (KDIGO stage ${k.stage})${nephro.length ? ' on nephrotoxic medicines' : ''}${hypo ? ' with hypotension' : ''}`, severity,
    narrative: `Creatinine ${fmt(k.latest.v, 0)} µmol/L${k.baseline ? ` from a baseline of ${fmt(k.baseline.v, 0)} (${k.ratio!.toFixed(1)} ×)` : ''}${k.rise48 && k.rise48 >= 26.5 ? `, a rise of ${fmt(k.rise48, 0)} µmol/L within 48 h` : ''}.${hypo ? ' Low blood pressure is reducing renal perfusion.' : ''}${nephro.length ? ` Current medicines that injure or stress the kidney: ${nephro.join('; ')}.` : ''}`,
    evidence: [...(k.baseline ? [lab('Creatinine', 'µmol/L', k.baseline)] : []), lab('Creatinine', 'µmol/L', k.latest),
      ...(hypo && sbp ? [`SBP ${sbp.v} mmHg (${fmtWhen(sbp.t)})`] : []), ...nephro.map(m => `Current medicine: ${m}`)],
    basis: 'KDIGO 2012 AKI definition (≥ 26.5 µmol/L in 48 h or ≥ 1.5 × baseline in 7 days) and staging; NICE NG148 / "STOP AKI" (Sepsis, Toxins, Optimise BP, Prevent harm).',
    actions: [
      ...(nephro.length ? [`Stop or withhold nephrotoxic medicines where possible (${nephro.map(m => m.split(' (')[0]).join(', ')}); if an aminoglycoside or vancomycin must continue, dose by level and renal function`] : ['Review every medicine for renal dosing']),
      'Assess volume status; fluid balance chart and hourly urine output (target > 0.5 mL/kg/h)',
      'Urinalysis (blood, protein) and repeat U&E with potassium within 24 h; renal ultrasound if no clear cause or obstruction possible',
      ...(hypo ? ['Restore perfusion pressure (MAP ≥ 65 mmHg)'] : []),
      ...(i.medications.some(m => /\bmetformin\b/i.test(m)) ? ['Hold metformin while the kidney injury lasts (risk of lactic acidosis)'] : []),
      ...(k.stage === 3 ? ['Discuss with nephrology: dialysis indications (refractory K⁺, acidosis, fluid overload, uraemia)'] : []),
    ],
  };
}

/** Hyperkalaemia with impaired renal function. */
export function hyperkalaemiaAki(i: CorrelationInput): CaseCorrelation | null {
  const k = i.labs.latest('k');
  if (!k || k.v < 5.5) return null;
  const aki = kdigoAki(i.labs.points('creatinine'));
  const cr = i.labs.latest('creatinine');
  const crHigh = cr && cr.v > (i.labs.rangeHigh('creatinine') ?? 110);
  if (!aki.met && !crHigh) return null;
  const raising = i.medications.filter(m => /\b(\w+pril|\w+sartan|spironolactone|eplerenone|amiloride|triamterene|potassium|kcl|slow-k|trimethoprim|co-trimoxazole|septrin|heparin|tacrolimus|ciclosporin)\b/i.test(m));
  return {
    id: 'hyperkalaemia_aki', title: `Hyperkalaemia (K⁺ ${fmt(k.v)} mmol/L) with ${aki.met ? 'AKI' : 'impaired renal function'}`,
    severity: k.v >= 6.5 ? 'life-threatening' : k.v >= 6.0 ? 'critical' : 'significant',
    narrative: `Potassium ${fmt(k.v)} mmol/L with creatinine ${cr ? fmt(cr.v, 0) : '?'} µmol/L: the kidney is not clearing potassium, so it will keep rising until renal function or intake changes.${raising.length ? ` Potassium-raising medicines: ${raising.join('; ')}.` : ''}`,
    evidence: [lab('K⁺', 'mmol/L', k), ...(cr ? [lab('Creatinine', 'µmol/L', cr)] : []), ...raising.map(m => `Current medicine: ${m}`)],
    basis: 'UK Kidney Association clinical practice guideline: treatment of acute hyperkalaemia in adults (2023).',
    actions: [
      '12-lead ECG now; repeat potassium urgently (exclude a haemolysed sample)',
      ...(k.v >= 6.5 ? ['K⁺ ≥ 6.5 or ECG changes: IV calcium gluconate for cardiac protection, insulin–glucose shift and cardiac monitoring per local protocol'] : ['If ECG changes: IV calcium gluconate and insulin–glucose per local protocol']),
      ...(raising.length ? [`Stop potassium-raising medicines (${raising.join(', ')}) and potassium in IV fluids`] : ['Stop potassium supplements and potassium-containing fluids']),
      'Treat the AKI; recheck potassium 1–4-hourly until falling',
    ],
  };
}

/** Hypoglycaemia or poor glycaemic control in a diabetic patient or one with a diabetic-foot wound. */
export function glycaemicConcern(i: CorrelationInput): CaseCorrelation | null {
  const dfu = i.wounds.some(w => w.diabeticFoot);
  if (!i.diabetic && !dfu) return null;
  const pts = [...(i.vitals.series.glucose ?? []), ...i.labs.points('glucose')].sort((a, b) => a.t - b.t);
  const last = pts.length ? pts[pts.length - 1] : null;
  const a1c = i.labs.latest('hba1c');
  const high72 = pts.filter(p => last && p.t >= last.t - 3 * DAY && p.v > 11.1);
  if (last && last.v < 4.0) {
    return {
      id: 'hypoglycaemia', title: `Hypoglycaemia in a ${i.diabetic ? 'diabetic' : 'diabetic-foot'} patient`, severity: last.v <= 3.0 ? 'critical' : 'significant',
      narrative: `Glucose ${fmt(last.v)} mmol/L at ${fmtWhen(last.t)}. Hypoglycaemia on insulin or a sulfonylurea is common when intake falls (nil by mouth, sepsis, AKI reducing clearance).`,
      evidence: pts.slice(-4).map(p => `Glucose ${fmt(p.v)} mmol/L (${fmtWhen(p.t)})`),
      basis: 'JBDS-IP: the hospital management of hypoglycaemia in adults with diabetes (2022) — treat any value < 4.0 mmol/L.',
      actions: ['Treat now: 15–20 g fast-acting carbohydrate if able to swallow, else IV glucose per local protocol; recheck in 10–15 min',
        'Review insulin / sulfonylurea doses against intake and renal function', 'Capillary glucose at least 4-hourly (hourly if on IV insulin)'],
    };
  }
  const poorA1c = a1c && a1c.v >= 8.0;
  if (high72.length < 2 && !poorA1c) return null;
  const wound = dfu || i.wounds.some(w => w.chronic);
  return {
    id: 'glycaemic_control', title: `Poor glycaemic control${wound ? ' in a patient with a chronic / diabetic-foot wound' : ''}`, severity: wound ? 'significant' : 'moderate',
    narrative: `${high72.length >= 2 ? `${high72.length} glucose readings above 11.1 mmol/L in 72 h (max ${fmt(Math.max(...high72.map(p => p.v)))})` : ''}${high72.length >= 2 && poorA1c ? '; ' : ''}${poorA1c ? `HbA1c ${fmt(a1c!.v)}%` : ''}. Hyperglycaemia impairs neutrophil function and collagen synthesis${wound ? ': the wound will not heal or will become infected until glucose is controlled' : ''}.`,
    evidence: [...high72.slice(-4).map(p => `Glucose ${fmt(p.v)} mmol/L (${fmtWhen(p.t)})`), ...(poorA1c ? [lab('HbA1c', '%', a1c!)] : []), ...i.wounds.filter(w => w.chronic || w.diabeticFoot).map(w => `Wound: ${w.label}`)],
    basis: 'JBDS-IP inpatient glycaemic targets (6–10 mmol/L, acceptable 4–12); IWGDF/IDSA 2023 diabetic-foot guidance (glycaemic control as part of wound care).',
    actions: ['Capillary glucose before meals and at bedtime; adjust or start insulin per local protocol (variable-rate IV insulin if persistently > 12 and unwell)',
      'Check ketones if glucose > 14 mmol/L and unwell', ...(poorA1c ? [] : ['HbA1c if not done in the last 3 months']),
      'Involve the diabetes team / physician', ...(wound ? ['Optimise glucose before elective reconstruction (grafting / flap)'] : [])],
  };
}

/** Malnutrition risk: chronic wound with low albumin and / or weight loss. */
export function malnutritionRisk(i: CorrelationInput): CaseCorrelation | null {
  const chronic = i.wounds.filter(w => w.chronic);
  if (!chronic.length) return null;
  const alb = i.labs.latest('albumin');
  const lowAlb = alb && alb.v < 30 ? alb : null;
  const wt = i.vitals.series.weight ?? [];
  const loss = wt.length >= 2 ? (wt[0].v - wt[wt.length - 1].v) / wt[0].v * 100 : 0;
  const lost = loss >= 5;
  if (!lowAlb && !lost) return null;
  return {
    id: 'malnutrition', title: 'Malnutrition risk with a chronic wound', severity: lowAlb && lost ? 'significant' : 'moderate',
    narrative: `${chronic.map(w => w.label).join('; ')} with ${[lowAlb && `albumin ${fmt(lowAlb.v, 0)} g/L`, lost && `weight loss of ${loss.toFixed(1)}% (${wt[0].v} → ${wt[wt.length - 1].v} kg)`].filter(Boolean).join(' and ')}. Protein-energy deficit delays healing. Albumin also falls with inflammation, so read it with the CRP; weight loss is the stronger sign.`,
    evidence: [...chronic.map(w => `Wound: ${w.label}`), ...(lowAlb ? [lab('Albumin', 'g/L', lowAlb)] : []), ...(lost ? [`Weight ${wt[0].v} kg (${fmtWhen(wt[0].t)}) → ${wt[wt.length - 1].v} kg (${fmtWhen(wt[wt.length - 1].t)})`] : [])],
    basis: 'GLIM criteria (2019): weight loss > 5% is a phenotypic malnutrition criterion; NPIAP 2019 nutrition in pressure-injury healing; ESPEN.',
    actions: ['Nutrition screen (MUST in adults) and dietitian review; record weight weekly',
      'Energy 30–35 kcal/kg/day and protein 1.25–1.5 g/kg/day for wound healing (NPIAP), unless renal or hepatic limits apply',
      'Check zinc, vitamin C and haemoglobin; supplement only proven deficiency', 'Use the Nutrition plan for a 7-day meal plan with this patient'],
  };
}

/** Wound infection concern: an active wound with fever or raised inflammatory markers. */
export function woundInfectionConcern(i: CorrelationInput): CaseCorrelation | null {
  if (!i.wounds.length) return null;
  const t = i.vitals.latest.temperature;
  const fever = t && recent(t, i.now, 3) && t.v >= 38.0 ? t : null;
  const wbc = i.labs.latest('wbc'), crp = i.labs.latest('crp');
  const wbcHigh = wbc && recent(wbc, i.now, 7) && wbc.v > 11 ? wbc : null;
  const crpPts = i.labs.points('crp');
  const crpRising = crpPts.length >= 2 && crpPts[crpPts.length - 1].v > crpPts[crpPts.length - 2].v * 1.2 && crpPts[crpPts.length - 1].v > 10;
  const crpHigh = crp && recent(crp, i.now, 7) && (crp.v > 50 || crpRising) ? crp : null;
  if (!fever && !wbcHigh && !crpHigh) return null;
  const dfu = i.wounds.some(w => w.diabeticFoot);
  const signs = [fever && 'fever', wbcHigh && 'leucocytosis', crpHigh && (crpRising ? 'rising CRP' : 'raised CRP')].filter(Boolean) as string[];
  return {
    id: 'wound_infection', title: `Wound infection concern${dfu ? ' (diabetic foot)' : ''}`, severity: signs.length >= 2 ? 'significant' : 'moderate',
    narrative: `${i.wounds.map(w => w.label).join('; ')} with ${signs.join(', ')}. Systemic signs mean the wound has moved beyond local colonisation on the infection continuum: spreading or deep infection${dfu ? ' (and osteomyelitis)' : ''} must be excluded.`,
    evidence: [...i.wounds.map(w => `Wound: ${w.label}`), ...(fever ? [`Temperature ${fever.v} °C (${fmtWhen(fever.t)})`] : []),
      ...(wbcHigh ? [lab('WBC', '×10^9/L', wbcHigh)] : []), ...(crpHigh ? crpPts.slice(-3).map(p => lab('CRP', 'mg/L', p)) : [])],
    basis: 'International Wound Infection Institute (IWII) 2022 wound infection continuum; IWGDF/IDSA 2023 for diabetic-foot infection; LRINEC to screen for necrotising infection.',
    actions: ['Examine the wound now: spreading erythema (mark the edge), pus, crepitus, necrosis, pain out of proportion (necrotising infection: urgent surgical review)',
      'Deep tissue culture after debridement (not a surface swab); blood cultures if febrile',
      ...(dfu ? ['Probe-to-bone and plain X-ray of the foot; MRI or bone biopsy if osteomyelitis is suspected'] : []),
      'Debride non-viable tissue; antibiotics guided by culture and local protocol (empirical only for spreading or systemic infection)',
      ...(i.diabetic ? ['Tighten glycaemic control'] : [])],
  };
}

/** VTE concern: post-operative or immobile, with a leg sign or unexplained tachycardia with hypoxia. */
export function vteConcern(i: CorrelationInput): CaseCorrelation | null {
  if (!i.postOp && !i.immobile) return null;
  const hr = tachycardic(i);
  const sp = i.vitals.latest.spo2;
  const hypoxic = sp && recent(sp, i.now, 3) && sp.v < 94 ? sp : null;
  const cardioResp = hr && (hypoxic || tachypnoeic(i));
  if (!i.legSigns.length && !cardioResp) return null;
  const pe = !!cardioResp;
  const severity: Severity = pe && ((hypoxic && hypoxic.v < 90) || (i.vitals.latest.sbp && i.vitals.latest.sbp.v <= 90)) ? 'critical' : 'significant';
  return {
    id: 'vte', title: pe ? 'Possible pulmonary embolism' : 'Possible deep vein thrombosis', severity,
    narrative: `${i.postOp ? `After ${i.postOp.procedure} (${fmtWhen(i.postOp.at)})` : 'Immobile'}${i.legSigns.length ? ` with ${i.legSigns.join('; ')}` : ''}${pe ? `${i.legSigns.length ? ', and' : ' with'} tachycardia ${hr!.v} bpm${hypoxic ? ` and SpO2 ${hypoxic.v}%` : ' and tachypnoea'}` : ''}. Venous thromboembolism must be considered; sepsis, bleeding and atelectasis also cause these signs, so weigh them together.`,
    evidence: [...(i.postOp ? [`Operation: ${i.postOp.procedure} (${fmtWhen(i.postOp.at)})`] : ['Documented immobility']), ...i.legSigns,
      ...(hr ? [`Pulse ${hr.v} bpm (${fmtWhen(hr.t)})`] : []), ...(hypoxic ? [`SpO2 ${hypoxic.v}% (${fmtWhen(hypoxic.t)})`] : [])],
    basis: 'NICE NG158 (2020) venous thromboembolic diseases: two-level Wells score, D-dimer, proximal leg vein ultrasound / CTPA; NICE NG89 risk factors (surgery, immobility).',
    actions: [pe ? 'Two-level PE Wells score; CTPA if likely (or D-dimer if unlikely); ECG and chest X-ray' : 'Two-level DVT Wells score; proximal leg vein ultrasound (within 4 h) if likely, D-dimer if unlikely',
      'If imaging is delayed and there is no contraindication, interim therapeutic anticoagulation — weigh against post-operative bleeding risk with the surgeon',
      'Check that VTE prophylaxis was prescribed and given'],
  };
}

export const CORRELATION_RULES = [sepsisConcern, bleedingConcern, akiConcern, hyperkalaemiaAki, glycaemicConcern, malnutritionRisk, woundInfectionConcern, vteConcern];

const RANK: Record<Severity, number> = { normal: 0, minor: 1, moderate: 2, significant: 3, critical: 4, 'life-threatening': 5 };

export function runCaseCorrelations(i: CorrelationInput): CaseCorrelation[] {
  return CORRELATION_RULES.map(r => r(i)).filter((c): c is CaseCorrelation => !!c).sort((a, b) => RANK[b.severity] - RANK[a.severity]);
}
