/**
 * Medical Scribe: vital-sign trend maths, NEWS2 / qSOFA, the cross-domain
 * correlation rules, the App engine on synthetic cases, the investigations →
 * engine mapping, the Claude payload's de-identification, Claude reply
 * validation and merge, the report letter and the address book.
 */
import { describe, it, expect } from 'vitest';
import {
  analyseVitals, changeOver, directionOf, feverPattern, flagOf, news2Series, normalRange, slopePerDay,
  NEWS2_ASSUMPTION, NEWS2_UNDER16, QSOFA_ASSUMPTION, type VitalPoint,
} from '../scribe/report/vitalsTrend';
import {
  akiConcern, bleedingConcern, glycaemicConcern, hyperkalaemiaAki, kdigoAki, labView, malnutritionRisk, nephrotoxicMeds,
  sepsisConcern, vteConcern, woundInfectionConcern, type CorrelationInput,
} from '../scribe/report/correlations';
import { analyseCase, classifyAction } from '../scribe/report/analyseCase';
import {
  buildCasePrompt, mergeClaudeCase, relativiseText, requestClaudeCaseAnalysis, SCRIBE_SYSTEM_PROMPT, validateClaudeCase,
} from '../scribe/report/claudeCase';
import {
  buildLetterBody, buildLetterPrompt, closingFor, cleanLetterBody, DEFAULT_SECTIONS, emptyAddressee, reLine, requestClaudeLetter,
  salutationFor, substitutePlaceholders, type LetterForm,
} from '../scribe/report/letter';
import { ADDRESS_BOOK_KEY, deleteAddressee, letterProfileKey, listAddressees, loadLetterProfile, memoryStore, saveAddressee, saveLetterProfile } from '../scribe/report/letterStore';
import { extractionFromRecords, labRequestsAsInvestigations } from '../../clinician-assistant/services/recordExtraction';
import { emptyPatient } from '../../clinician-assistant/services/engine/types';
import type { VitalSigns } from '../../../types';
import { NOW, at, inv, postOpBleed, septicDiabeticFoot, vitals, wellOutpatient } from './medicalScribeFixtures';

const H = 3600_000, D = 24 * H;
const pts = (vals: number[], stepH = 12, end = NOW.getTime()): VitalPoint[] => vals.map((v, i) => ({ t: end - (vals.length - 1 - i) * stepH * H, v }));

// ── Vital-sign maths ─────────────────────────────────────────────────────

describe('vital-sign trend maths', () => {
  it('least-squares slope is per day', () => {
    expect(slopePerDay(pts([80, 90, 100], 24))).toBeCloseTo(10, 5);
    expect(slopePerDay(pts([100, 95, 90, 85], 12))).toBeCloseTo(-10, 5);
    expect(slopePerDay(pts([80]))).toBeNull();
  });

  it('change over 24 h / 72 h / the whole record, from the earliest reading in the window', () => {
    const p = pts([80, 84, 92, 100, 110], 24); // 4 days
    expect(changeOver(p, D)).toMatchObject({ from: 100, to: 110, abs: 10, pct: 10 });
    expect(changeOver(p, 3 * D)).toMatchObject({ from: 84, abs: 26 });
    expect(changeOver(p, null)).toMatchObject({ from: 80, abs: 30, pct: 37.5 });
    expect(changeOver(pts([80]), null)).toBeNull();
  });

  it('direction uses a per-parameter threshold over the last 72 h', () => {
    expect(directionOf('pulse', pts([80, 84, 88], 24)).direction).toBe('stable'); // +8 < 10
    expect(directionOf('pulse', pts([80, 86, 94], 24)).direction).toBe('rising');
    expect(directionOf('sbp', pts([130, 120, 108], 24)).direction).toBe('falling');
    expect(directionOf('temperature', pts([37.0, 37.2, 37.3], 12)).direction).toBe('stable');
    expect(directionOf('spo2', pts([97])).direction).toBe('insufficient');
    // Weight: 2% of the first value (78 kg → 1.56 kg)
    expect(directionOf('weight', pts([78, 77], 48)).direction).toBe('stable');
    expect(directionOf('weight', pts([78, 75], 48)).direction).toBe('falling');
  });

  it('age-appropriate ranges: adult and paediatric bands', () => {
    expect(normalRange('pulse', 40)).toMatchObject({ low: 60, high: 100 });
    expect(normalRange('pulse', 3)).toMatchObject({ low: 95, high: 140 });
    expect(normalRange('pulse', 0.5)).toMatchObject({ low: 110, high: 160 });
    expect(normalRange('rr', 8)).toMatchObject({ low: 20, high: 25 });
    // PALS hypotension threshold 70 + 2 × age
    expect(normalRange('sbp', 5).low).toBe(80);
    expect(flagOf(78, normalRange('sbp', 5))).toBe('critical_low');
    expect(flagOf(120, normalRange('pulse', 3))).toBe('normal'); // normal for a 3-year-old
    expect(flagOf(120, normalRange('pulse', 40))).toBe('high');
    expect(flagOf(90, normalRange('sbp', 40))).toBe('critical_low');
    expect(flagOf(93, normalRange('spo2', 40))).toBe('low');
    expect(flagOf(91, normalRange('spo2', 40))).toBe('critical_low');
  });

  it('fever patterns: single spike, persistent, swinging', () => {
    expect(feverPattern(pts([37.0, 38.3, 37.2, 37.0])).pattern).toBe('single_spike');
    expect(feverPattern(pts([38.2, 38.4, 38.1, 38.6])).pattern).toBe('persistent');
    expect(feverPattern(pts([38.9, 37.0, 39.2, 36.9, 38.8], 8)).pattern).toBe('swinging');
    expect(feverPattern(pts([36.8, 37.1])).pattern).toBe('none');
  });

  it('MAP, pulse pressure and shock index from the latest set', () => {
    const v = analyseVitals([vitals(1, { pulse: 120, bloodPressureSystolic: 100, bloodPressureDiastolic: 60 })], { ageYears: 50, now: NOW, admitted: true });
    expect(v.map?.value).toBe(73);
    expect(v.shockIndex?.value).toBe(1.2);
    expect(v.scores.some(s => /Shock index 1\.20.*high/.test(s.text))).toBe(true);
    expect(v.alerts.some(a => /Shock index/.test(a.text))).toBe(true);
    const ok = analyseVitals([vitals(1, { pulse: 70, bloodPressureSystolic: 120, bloodPressureDiastolic: 80 })], { ageYears: 50, now: NOW, admitted: false });
    expect(ok.shockIndex?.value).toBe(0.58);
    expect(ok.alerts.some(a => /Shock index/.test(a.text))).toBe(false);
  });

  it('persistent tachycardia and a falling systolic pressure', () => {
    const sets = [
      vitals(30, { pulse: 88, bloodPressureSystolic: 130, bloodPressureDiastolic: 80 }),
      vitals(12, { pulse: 108, bloodPressureSystolic: 116, bloodPressureDiastolic: 72 }),
      vitals(2, { pulse: 118, bloodPressureSystolic: 104, bloodPressureDiastolic: 66 }),
    ];
    const v = analyseVitals(sets, { ageYears: 50, now: NOW, admitted: true });
    expect(v.alerts.some(a => /Persistent tachycardia: 2 consecutive/.test(a.text))).toBe(true);
    expect(v.alerts.some(a => /Falling systolic BP: 130 → 104/.test(a.text))).toBe(true);
  });

  it('desaturation, hypoglycaemia and weight loss', () => {
    const v = analyseVitals([
      vitals(200, { weight: 80 }),
      vitals(2, { oxygenSaturation: 89, bloodGlucose: 2.8, weight: 71 }),
    ], { ageYears: 60, now: NOW, admitted: true });
    expect(v.alerts.find(a => /Desaturation/.test(a.text))?.severity).toBe('critical');
    expect(v.alerts.find(a => /Hypoglycaemia/.test(a.text))?.severity).toBe('critical');
    expect(v.alerts.find(a => /Weight loss 11\.\d%/.test(a.text))?.severity).toBe('significant');
  });

  it('flags the data gaps', () => {
    const v = analyseVitals([vitals(40, { temperature: 37, pulse: 80 })], { ageYears: 40, now: NOW, admitted: true });
    expect(v.gaps.join(' | ')).toMatch(/No vital signs in the last 24 h/);
    expect(v.gaps.join(' | ')).toMatch(/Respiratory rate never recorded/);
    expect(v.gaps.join(' | ')).toMatch(/Only one set/);
    expect(analyseVitals([], { ageYears: 40, now: NOW, admitted: true }).gaps).toContain('No vital signs recorded for an admitted patient');
  });
});

describe('NEWS2 and qSOFA from stored vital signs', () => {
  const full = (h: number, o: Partial<VitalSigns>) => vitals(h, { temperature: 37, pulse: 80, respiratoryRate: 16, bloodPressureSystolic: 120, bloodPressureDiastolic: 75, oxygenSaturation: 97, ...o });

  it('scores complete sets, assuming air and alert, and says so', () => {
    const sets = [full(30, {}), full(2, { respiratoryRate: 24, pulse: 115, oxygenSaturation: 93, temperature: 38.6 })];
    expect(news2Series(sets).map(p => p.score)).toEqual([0, 2 + 2 + 2 + 1]);
    const v = analyseVitals(sets, { ageYears: 45, now: NOW, admitted: true });
    expect(v.news2?.latest.score).toBe(7);
    expect(v.news2?.direction).toBe('rising');
    expect(v.assumptions).toContain(NEWS2_ASSUMPTION);
    expect(v.alerts.some(a => /^NEWS2 7/.test(a.text))).toBe(true);
  });

  it('flags a single-parameter red score', () => {
    const v = analyseVitals([full(1, { respiratoryRate: 26 })], { ageYears: 45, now: NOW, admitted: true });
    expect(v.news2?.latest.red).toEqual(['RR 26']);
    expect(v.alerts.some(a => /red score/.test(a.text))).toBe(true);
  });

  it('is not used under 16 (RCP 2017), and the reason is stated', () => {
    const v = analyseVitals([full(1, { respiratoryRate: 30, pulse: 140 })], { ageYears: 10, now: NOW, admitted: true });
    expect(v.news2).toBeNull();
    expect(v.assumptions).toContain(NEWS2_UNDER16);
    expect(v.qsofa).toBeNull();
  });

  it('needs every NEWS2 parameter in one set', () => {
    const v = analyseVitals([vitals(1, { temperature: 37, pulse: 80, bloodPressureSystolic: 120, bloodPressureDiastolic: 70 })], { ageYears: 45, now: NOW, admitted: false });
    expect(v.news2).toBeNull();
    expect(v.gaps.join(' ')).toMatch(/NEWS2 cannot be calculated/);
  });

  it('qSOFA from RR and SBP with the mentation caveat', () => {
    const v = analyseVitals([full(1, { respiratoryRate: 24, bloodPressureSystolic: 98 })], { ageYears: 45, now: NOW, admitted: true });
    expect(v.qsofa?.score).toBe(2);
    expect(v.assumptions).toContain(QSOFA_ASSUMPTION);
  });
});

// ── Correlation rules ───────────────────────────────────────────────────

type S = { key: string; pts: Array<[number, number]> };
function input(o: { sets?: VitalSigns[]; labs?: S[]; meds?: string[]; diabetic?: boolean; postOp?: boolean; immobile?: boolean; wounds?: CorrelationInput['wounds']; legSigns?: string[]; age?: number }): CorrelationInput {
  const series = (o.labs ?? []).map(s => ({ key: s.key, points: s.pts.map(([h, v]) => ({ t: at(h).getTime(), value: v })), range: s.key === 'creatinine' ? { low: 60, high: 110 } : undefined }));
  return {
    ageYears: o.age ?? 55, now: NOW,
    vitals: analyseVitals(o.sets ?? [], { ageYears: o.age ?? 55, now: NOW, admitted: true }),
    labs: labView(series), medications: o.meds ?? [], diabetic: !!o.diabetic,
    postOp: o.postOp ? { procedure: 'Abdominoplasty', at: at(40).getTime() } : null, immobile: !!o.immobile,
    wounds: o.wounds ?? [], legSigns: o.legSigns ?? [],
  };
}
const febrile = [vitals(2, { temperature: 38.8, pulse: 118, respiratoryRate: 24, bloodPressureSystolic: 104, bloodPressureDiastolic: 64, oxygenSaturation: 96 })];

describe('correlation rules (fire with the data, silent without)', () => {
  it('sepsis concern', () => {
    const c = sepsisConcern(input({ sets: febrile, labs: [{ key: 'wbc', pts: [[3, 18]] }, { key: 'crp', pts: [[3, 180]] }] }));
    expect(c?.title).toBe('Sepsis concern');
    expect(c?.severity).toBe('critical'); // qSOFA 2 (RR 24, SBP ≤ 100? no: 104) → NEWS2 ≥ 5
    expect(c?.evidence.join(' ')).toMatch(/WBC 18/);
    expect(sepsisConcern(input({ sets: febrile }))?.title).toBe('Sepsis concern'); // NEWS2 alone suffices
    const calm = [vitals(2, { temperature: 38.4, pulse: 96, respiratoryRate: 18, bloodPressureSystolic: 124, bloodPressureDiastolic: 80, oxygenSaturation: 98 })];
    expect(sepsisConcern(input({ sets: calm }))).toBeNull(); // fever + tachycardia, no marker, no score
    expect(sepsisConcern(input({ labs: [{ key: 'wbc', pts: [[3, 18]] }] }))).toBeNull(); // no vitals
  });

  it('possible septic shock when hypotensive', () => {
    const shocked = [vitals(1, { temperature: 39, pulse: 130, respiratoryRate: 28, bloodPressureSystolic: 84, bloodPressureDiastolic: 50, oxygenSaturation: 94 })];
    expect(sepsisConcern(input({ sets: shocked }))?.severity).toBe('life-threatening');
  });

  it('bleeding: falling Hb with a rising pulse', () => {
    const sets = [vitals(30, { pulse: 84, bloodPressureSystolic: 120, bloodPressureDiastolic: 76 }), vitals(2, { pulse: 112, bloodPressureSystolic: 104, bloodPressureDiastolic: 66 })];
    const c = bleedingConcern(input({ sets, labs: [{ key: 'hb', pts: [[40, 12.6], [3, 9.8]] }], postOp: true }));
    expect(c?.title).toMatch(/possible bleeding/);
    expect(c?.narrative).toMatch(/After Abdominoplasty/);
    expect(bleedingConcern(input({ labs: [{ key: 'hb', pts: [[40, 12.6], [3, 9.8]] }] }))).toBeNull(); // no haemodynamic change
    expect(bleedingConcern(input({ sets, labs: [{ key: 'hb', pts: [[40, 12.6], [3, 12.0]] }] }))).toBeNull(); // drop < 1.5
  });

  it('AKI by KDIGO, with nephrotoxic medicines named', () => {
    expect(kdigoAki([{ t: 0, v: 80 }, { t: 36 * H, v: 110 }]).met).toBe(true); // +30 in 48 h
    expect(kdigoAki([{ t: 0, v: 80 }, { t: 5 * D, v: 125 }]).met).toBe(true); // 1.56 × in 7 days
    expect(kdigoAki([{ t: 0, v: 80 }, { t: 5 * D, v: 100 }]).met).toBe(false);
    expect(kdigoAki([{ t: 0, v: 80 }, { t: 2 * D, v: 250 }]).stage).toBe(3);
    const c = akiConcern(input({ labs: [{ key: 'creatinine', pts: [[70, 88], [5, 172]] }], meds: ['Gentamicin 240 mg IV', 'Paracetamol 1 g'] }));
    expect(c?.title).toBe('Acute kidney injury (KDIGO stage 1) on nephrotoxic medicines'); // 172 / 88 = 1.95 ×
    expect(c?.actions[0]).toMatch(/Gentamicin/);
    expect(nephrotoxicMeds(['Ibuprofen 400 mg', 'Lisinopril 10 mg', 'Losartan', 'Vancomycin', 'Amoxicillin'])).toHaveLength(4);
    expect(akiConcern(input({ labs: [{ key: 'creatinine', pts: [[70, 88], [5, 95]] }] }))).toBeNull();
  });

  it('hyperkalaemia with AKI', () => {
    const labs: S[] = [{ key: 'creatinine', pts: [[70, 88], [5, 172]] }, { key: 'k', pts: [[5, 6.2]] }];
    const c = hyperkalaemiaAki(input({ labs, meds: ['Lisinopril 10 mg'] }));
    expect(c?.severity).toBe('critical');
    expect(c?.actions.join(' ')).toMatch(/ECG now/);
    expect(hyperkalaemiaAki(input({ labs: [{ key: 'k', pts: [[5, 6.2]] }, { key: 'creatinine', pts: [[5, 80]] }] }))).toBeNull(); // normal renal function
    expect(hyperkalaemiaAki(input({ labs: [{ key: 'creatinine', pts: [[70, 88], [5, 172]] }, { key: 'k', pts: [[5, 5.0]] }] }))).toBeNull();
  });

  it('glycaemia: hypoglycaemia or poor control in a diabetic', () => {
    expect(glycaemicConcern(input({ diabetic: true, sets: [vitals(2, { bloodGlucose: 3.2 })] }))?.id).toBe('hypoglycaemia');
    const poor = glycaemicConcern(input({ diabetic: true, sets: [vitals(30, { bloodGlucose: 14 }), vitals(2, { bloodGlucose: 16 })], wounds: [{ label: 'DFU', chronic: true, diabeticFoot: true }] }));
    expect(poor?.id).toBe('glycaemic_control');
    expect(poor?.severity).toBe('significant');
    expect(glycaemicConcern(input({ sets: [vitals(30, { bloodGlucose: 14 }), vitals(2, { bloodGlucose: 16 })] }))).toBeNull(); // not diabetic, no DFU
    expect(glycaemicConcern(input({ diabetic: true, sets: [vitals(2, { bloodGlucose: 7 })] }))).toBeNull();
  });

  it('malnutrition risk with a chronic wound', () => {
    const w = [{ label: 'Sacral pressure injury', chronic: true, diabeticFoot: false }];
    expect(malnutritionRisk(input({ wounds: w, labs: [{ key: 'albumin', pts: [[5, 24]] }] }))?.severity).toBe('moderate');
    expect(malnutritionRisk(input({ wounds: w, labs: [{ key: 'albumin', pts: [[5, 24]] }], sets: [vitals(300, { weight: 70 }), vitals(2, { weight: 64 })] }))?.severity).toBe('significant');
    expect(malnutritionRisk(input({ labs: [{ key: 'albumin', pts: [[5, 24]] }] }))).toBeNull(); // no chronic wound
    expect(malnutritionRisk(input({ wounds: w, labs: [{ key: 'albumin', pts: [[5, 36]] }] }))).toBeNull();
  });

  it('wound infection concern', () => {
    const w = [{ label: 'Left forefoot ulcer', chronic: true, diabeticFoot: true }];
    const c = woundInfectionConcern(input({ wounds: w, sets: [vitals(2, { temperature: 38.5 })], labs: [{ key: 'crp', pts: [[60, 40], [4, 150]] }] }));
    expect(c?.title).toBe('Wound infection concern (diabetic foot)');
    expect(c?.actions.join(' ')).toMatch(/Probe-to-bone/);
    expect(woundInfectionConcern(input({ sets: [vitals(2, { temperature: 38.5 })] }))).toBeNull(); // no wound
    expect(woundInfectionConcern(input({ wounds: w, sets: [vitals(2, { temperature: 37 })], labs: [{ key: 'crp', pts: [[4, 8]] }] }))).toBeNull();
  });

  it('VTE concern: post-op or immobile, with a leg sign or tachycardia + hypoxia', () => {
    expect(vteConcern(input({ postOp: true, legSigns: ['Calf swelling — Ward round'] }))?.title).toBe('Possible deep vein thrombosis');
    const pe = vteConcern(input({ immobile: true, sets: [vitals(2, { pulse: 118, oxygenSaturation: 91 })] }));
    expect(pe?.title).toBe('Possible pulmonary embolism');
    expect(vteConcern(input({ legSigns: ['Calf swelling — Ward round'] }))).toBeNull(); // no risk context
    expect(vteConcern(input({ postOp: true, sets: [vitals(2, { pulse: 80, oxygenSaturation: 98 })] }))).toBeNull();
  });
});

// ── The App engine on whole cases ───────────────────────────────────────

describe('analyseCase (App engine)', () => {
  it('septic diabetic-foot patient with AKI on gentamicin', () => {
    const a = analyseCase(septicDiabeticFoot());
    expect(a.engine).toBe('app');
    const ids = a.correlations.map(c => c.id);
    expect(ids).toEqual(expect.arrayContaining(['sepsis', 'aki', 'hyperkalaemia_aki', 'glycaemic_control', 'wound_infection', 'malnutrition']));
    expect(a.correlations[0].id).toBe('sepsis');
    expect(a.criticalAlerts.length).toBeGreaterThan(0);
    expect(a.criticalAlerts[0].title).toMatch(/Sepsis/);
    expect(['critical', 'life-threatening']).toContain(a.overallSeverity);
    expect(a.headline).toMatch(/^58-year-old man admitted \(day 3\) with .*: sepsis concern/i);
    expect(a.headline).toMatch(/act now\.$/);
    expect(a.recommendations.immediate.length).toBeGreaterThan(0);
    expect(a.recommendations.immediate.join(' ')).toMatch(/blood cultures/i);
    expect(a.recommendations.investigations.join(' ')).toMatch(/culture|ECG|Urinalysis/i);
    expect(a.correlations.find(c => c.id === 'aki')!.evidence.join(' ')).toMatch(/Gentamicin/);
    // Labs: abnormal first, creatinine from the investigations (converted, trended)
    expect(a.labs.rows[0].flag).not.toBe('normal');
    const cr = a.labs.rows.find(r => r.key === 'creatinine')!;
    expect(cr.latest).toBe('172');
    expect(cr.points).toHaveLength(2);
    // Vitals: NEWS2 with its assumption; pulse rising
    expect(a.vitals.rows.find(r => r.key === 'pulse')!.direction).toBe('rising');
    expect(a.vitals.scores.some(s => /^NEWS2 \d+/.test(s.text))).toBe(true);
    expect(a.assumptions).toContain(NEWS2_ASSUMPTION);
    expect(a.snapshot.allergies).toMatch(/Penicillin/);
    expect(a.snapshot.wounds[0]).toMatch(/Left forefoot ulcer/);
    expect(a.sources.map(s => s.label)).toEqual(expect.arrayContaining(['Vital signs', 'Laboratory results', 'Prescriptions', 'Admission', 'Wound monitor']));
    // Every correlation carries evidence and a basis
    for (const c of a.correlations.filter(x => !x.id.startsWith('lab:'))) { expect(c.evidence.length, c.id).toBeGreaterThan(0); expect(c.basis, c.id).toBeTruthy(); }
  });

  it('post-op patient with a falling Hb and rising pulse', () => {
    const a = analyseCase(postOpBleed());
    expect(a.correlations.map(c => c.id)).toContain('bleeding');
    expect(a.correlations.find(c => c.id === 'bleeding')!.narrative).toMatch(/Abdominoplasty/);
    expect(a.problems.some(p => /possible bleeding/.test(p.title) && /not yet on the problem list/.test(p.status))).toBe(true);
    expect(a.labs.rows.find(r => r.key === 'hb')!.trend).toMatch(/down/);
    expect(a.headline).toMatch(/woman admitted/);
  });

  it('well outpatient: no alerts, no correlations, a calm headline', () => {
    const a = analyseCase(wellOutpatient());
    expect(a.criticalAlerts).toEqual([]);
    expect(a.correlations).toEqual([]);
    expect(a.overallSeverity).toBe('normal');
    expect(a.headline).toMatch(/seen as an outpatient .*no acute physiological or laboratory concern/);
    expect(a.snapshot.setting).toBe('Outpatient');
    expect(a.snapshot.allergies).toMatch(/No known drug allergy/);
    expect(a.differentials).toEqual([]); // no structured clerking
    expect(a.recommendations.immediate).toEqual([]);
  });

  it('classifies action lines into the recommendation groups', () => {
    expect(classifyAction('Dietitian review')).toBe('referrals');
    expect(classifyAction('Deep tissue culture after debridement')).toBe('investigations');
    expect(classifyAction('Hourly observations, urine output monitoring')).toBe('monitoring');
    expect(classifyAction('Stop the NSAID')).toBe('management');
  });
});

// ── Investigations → engine extraction ──────────────────────────────────

describe('investigations and lab requests → the lab engine', () => {
  const ctx = emptyPatient();
  it('maps investigation results with the engine dictionary, latest per analyte, units converted', () => {
    const r = extractionFromRecords(ctx, [], [
      inv(48, [['Serum Creatinine', 1.0, 'mg/dL'], ['Potassium', 4.2, 'mmol/L']]),
      inv(4, [['Creatinine', 1.9, 'mg/dL'], ['Mystery marker', 3, 'U']]),
    ]);
    const cr = r.extraction.analytes.filter(a => a.key === 'creatinine');
    expect(cr).toHaveLength(1);
    expect(cr[0].value).toBeCloseTo(168, 0); // 1.9 mg/dL → µmol/L
    expect(r.extraction.analytes.find(a => a.key === 'k')?.value).toBe(4.2);
    expect(r.unmapped.map(u => u.testName)).toEqual(['Mystery marker']);
    expect(r.takenAt.creatinine).toBe(at(4).getTime());
  });

  it('combines lab requests and investigations, the later value winning', () => {
    const labRequests = [{ id: 'l1', patientId: 'p1', hospitalId: 'h1', tests: [{ id: 't', name: 'Haemoglobin', category: 'haematology', specimen: 'blood', result: '10.1', unit: 'g/dL' }], priority: 'routine', status: 'completed', requestedBy: 'x', requestedAt: at(2), completedAt: at(1) }] as never;
    const r = extractionFromRecords(ctx, labRequests, [inv(30, [['Haemoglobin', 12.5, 'g/dL']])]);
    expect(r.extraction.analytes.find(a => a.key === 'hb')?.value).toBe(10.1);
    expect(labRequestsAsInvestigations(labRequests)[0].results![0]).toMatchObject({ parameterName: 'Haemoglobin', value: '10.1' });
  });
});

// ── Claude: de-identification, validation, merge ────────────────────────

describe('Claude case analysis', () => {
  const rec = septicDiabeticFoot();
  const app = analyseCase(rec);

  it('the prompt carries no name, hospital number, phone, email, address or date of birth', () => {
    const prompt = buildCasePrompt(rec, app);
    for (const banned of ['Chinedu', 'Okonkwo', 'Ifeanyi', 'Adaeze', 'AH/2026/0147', '08031234567', '07069876543', '08051112222', 'chinedu.okonkwo@example.com', '12 Zik Avenue', 'Uwani', '1968-03-14', '14/03/1968', '14 Mar 1968']) {
      expect(prompt, banned).not.toContain(banned);
    }
    expect(prompt).not.toMatch(/\b\d{1,2} (Nov|Dec) \d{2}:\d{2}\b/); // absolute times relativised
    expect(prompt).toMatch(/day \d+ \d{2}:\d{2}/);
    expect(prompt).toMatch(/"age_years": 58/);
    expect(prompt).toMatch(/Gentamicin/);
    expect(prompt).toMatch(/"app_analysis"/);
  });

  it('relativises the App analysis dates', () => {
    const day0 = new Date(2026, 10, 29).getTime();
    expect(relativiseText('Pulse 124 bpm (2 Dec 06:00)', day0, NOW)).toBe('Pulse 124 bpm (day 3 06:00)');
    expect(relativiseText('since 29 Nov 2026', day0, NOW)).toBe('since day 0');
  });

  const good = {
    headline: 'Septic shock is imminent from an infected diabetic foot with AKI.',
    overall_severity: 'critical',
    critical_alerts: [{ title: 'Sepsis concern from the foot', detail: 'Start the sepsis bundle', severity: 'critical', evidence: ['T 39.1 at day 3 06:00'] }],
    problems: [{ title: 'Infected DFU', status: 'active', trajectory: 'worsening', evidence: ['CRP 212'] }],
    symptoms_and_signs: [{ text: 'Systemic signs', evidence: [] }],
    vitals_interpretation: [{ text: 'Rising pulse', evidence: ['P 124'], severity: 'significant' }],
    labs_interpretation: [{ text: 'Creatinine doubled', evidence: ['172'], severity: 'significant' }],
    correlations: [{ title: 'Sepsis with AKI', severity: 'critical', narrative: 'Septic AKI', evidence: ['x'], basis: 'KDIGO', actions: ['Stop gentamicin'] }],
    differentials: [{ diagnosis: 'Osteomyelitis', likelihood: 'possible', for: ['chronic DFU'], against: [], undocumented: ['probe to bone'], dangerous: false }],
    recommendations: { immediate: ['Blood cultures then antibiotics within 1 h'], investigations: ['Foot X-ray'], management: ['Stop gentamicin'], monitoring: ['Hourly obs'], referrals: [] },
    data_gaps: ['No lactate repeat'], assumptions: [], uncertainty: ['Osteomyelitis would change the duration of antibiotics'],
  };

  it('accepts a good reply, keeps the App tables, and merges back every App alert it left out', () => {
    const v = validateClaudeCase(JSON.stringify(good));
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    const m = mergeClaudeCase(app, v.value, NOW);
    expect(m.engine).toBe('claude');
    expect(m.headline).toBe(good.headline);
    expect(m.vitals.rows).toBe(app.vitals.rows);
    expect(m.labs.rows).toBe(app.labs.rows);
    expect(m.vitals.statements[0].text).toBe('Rising pulse');
    // "Sepsis concern" is covered by Claude's "Sepsis concern from the foot"; the others come back from the App
    const fromApp = m.criticalAlerts.filter(a => a.origin === 'from App rules');
    expect(fromApp.length).toBe(app.criticalAlerts.length - 1);
    expect(m.criticalAlerts.some(a => a.title === 'Sepsis concern' && a.origin === 'from App rules')).toBe(false);
    expect(m.uncertainty).toEqual(good.uncertainty);
    expect(m.dataGaps).toEqual(expect.arrayContaining(['No lactate repeat', ...app.dataGaps]));
  });

  it('a reply with no alerts at all gets every App critical alert back', () => {
    const v = validateClaudeCase({ ...good, critical_alerts: [] });
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    const m = mergeClaudeCase(app, v.value, NOW);
    expect(m.criticalAlerts).toHaveLength(app.criticalAlerts.length);
    expect(m.criticalAlerts.every(a => a.origin === 'from App rules')).toBe(true);
    expect(['critical', 'life-threatening']).toContain(m.overallSeverity);
  });

  it('drops malformed items and rejects a reply without the essentials', () => {
    const v = validateClaudeCase({ ...good, critical_alerts: [{ title: 'x', severity: 'catastrophic' }, 'junk', good.critical_alerts[0]] });
    expect(v.ok && v.value.criticalAlerts.length).toBe(1);
    expect(v.ok && v.value.dropped).toBe(2);
    expect(validateClaudeCase('not json').ok).toBe(false);
    expect(validateClaudeCase({ ...good, headline: '' }).ok).toBe(false);
    expect(validateClaudeCase({ ...good, overall_severity: 'bad' }).ok).toBe(false);
    expect(validateClaudeCase({ ...good, recommendations: undefined }).ok).toBe(false);
  });

  it('request: success, malformed reply and a network failure all leave a usable analysis', async () => {
    let sent: { system?: string; prompt: string; maxTokens?: number } | null = null;
    const ok = await requestClaudeCaseAnalysis(rec, app, async a => { sent = a; return JSON.stringify(good); });
    expect(ok.status).toBe('ok');
    expect(sent!.system).toBe(SCRIBE_SYSTEM_PROMPT);
    expect(sent!.maxTokens).toBe(8000);
    const bad = await requestClaudeCaseAnalysis(rec, app, async () => '{"headline": 3}');
    expect(bad.status).toBe('error');
    expect(bad.analysis).toBe(app);
    expect(bad.status === 'error' && bad.message).toMatch(/App analysis is shown instead/);
    const down = await requestClaudeCaseAnalysis(rec, app, async () => { throw new Error('Failed to fetch'); });
    expect(down.status === 'error' && down.message).toMatch(/No internet connection/);
    expect(down.analysis).toBe(app);
  });
});

// ── Letter ───────────────────────────────────────────────────────────────

describe('medical report letter', () => {
  const a = analyseCase(septicDiabeticFoot());
  const ref = { name: 'Chinedu Okonkwo', hospitalNumber: 'AH/2026/0147', ageText: '58 years', sex: 'male' };
  const form = (o: Partial<LetterForm> = {}): LetterForm => ({
    type: 'referral', addressee: { ...emptyAddressee(), name: 'Dr Ngozi Okafor', title: 'Consultant Nephrologist', organisation: 'UNTH Ituku-Ozalla' },
    salutation: 'Dear Dr Okafor,', subject: reLine(ref), purpose: 'Co-management of acute kidney injury', sections: DEFAULT_SECTIONS.referral, ...o,
  });

  it('salutation and closing pair by British convention', () => {
    expect(salutationFor({ name: 'Dr Ngozi Okafor', title: '' })).toBe('Dear Dr Okafor,');
    expect(salutationFor({ name: 'Prof. Emeka Nwankwo', title: '' })).toBe('Dear Professor Nwankwo,');
    expect(salutationFor({ name: 'Ngozi Okafor', title: 'Consultant Nephrologist' })).toBe('Dear Dr Okafor,');
    expect(salutationFor({ name: 'Mrs Ada Obi', title: 'HR Manager' })).toBe('Dear Mrs Obi,');
    expect(salutationFor({ name: '', title: 'Claims Manager' })).toBe('Dear Sir/Madam,');
    expect(closingFor('Dear Sir/Madam,')).toBe('Yours faithfully,');
    expect(closingFor('Dear Dr Okafor,')).toBe('Yours sincerely,');
  });

  it('Re: line from the patient', () => {
    expect(reLine(ref)).toBe('Re: Chinedu Okonkwo, 58 years, male — Hospital No. AH/2026/0147');
  });

  it('the App template honours the section toggles and fills the placeholders locally', () => {
    const full = buildLetterBody(a, form());
    expect(full).toContain('[PATIENT]');
    expect(full).toMatch(/^Thank you for seeing \[PATIENT\]/);
    expect(full).toMatch(/\nInvestigations\n/);
    expect(full).toMatch(/\nVital signs\n/);
    expect(full).toMatch(/co-management of acute kidney injury/);
    const slim = buildLetterBody(a, form({ sections: ['diagnosis'] }));
    expect(slim).not.toMatch(/\nInvestigations\n/);
    expect(slim).not.toMatch(/\nVital signs\n/);
    expect(slim).toMatch(/\nDiagnosis\n/);
    const filled = substitutePlaceholders(full, ref);
    expect(filled).not.toMatch(/\[PATIENT\]|\[HOSPITAL_NO\]|\[AGE_SEX\]/);
    expect(filled).toMatch(/Chinedu Okonkwo \(58 years, male; hospital number AH\/2026\/0147\)/);
    const fit = buildLetterBody(a, form({ type: 'fitness', sections: DEFAULT_SECTIONS.fitness }));
    expect(fit).toMatch(/\[Clinician to state whether the patient is fit/);
  });

  it('the Claude letter request is de-identified and its reply is cleaned', async () => {
    const prompt = buildLetterPrompt(a, form(), septicDiabeticFoot().patient);
    for (const banned of ['Chinedu', 'Okonkwo', 'AH/2026/0147', '08031234567']) expect(prompt).not.toContain(banned);
    expect(prompt).toContain('[AGE_SEX]');
    const r = await requestClaudeLetter(a, form(), null, async () => 'Dear Dr Okafor,\nRe: [PATIENT]\nThank you for seeing [PATIENT] ([AGE_SEX]) with an infected diabetic foot and acute kidney injury.\n\nYours sincerely,\nDr X');
    expect(r.status).toBe('ok');
    expect(r.status === 'ok' && r.body).toBe('Thank you for seeing [PATIENT] ([AGE_SEX]) with an infected diabetic foot and acute kidney injury.');
    expect(cleanLetterBody('**History**\nText')).toBe('History\nText');
    const fail = await requestClaudeLetter(a, form(), null, async () => { throw new Error('ANTHROPIC_API_KEY not configured'); });
    expect(fail.status === 'error' && fail.message).toMatch(/switched off on the server/);
  });
});

describe('address book and letter profile (this device)', () => {
  it('saves, reuses (recent first), edits and deletes addressees', () => {
    const store = memoryStore();
    const a = saveAddressee({ ...emptyAddressee(), name: 'Dr Ngozi Okafor', organisation: 'UNTH' }, store, new Date(2026, 10, 1));
    saveAddressee({ ...emptyAddressee(), name: 'Claims Manager', organisation: 'Hygeia HMO' }, store, new Date(2026, 10, 2));
    expect(listAddressees(store).map(x => x.name)).toEqual(['Claims Manager', 'Dr Ngozi Okafor']);
    // Reusing the same person (same name and organisation) updates rather than duplicates
    const again = saveAddressee({ ...emptyAddressee(), name: 'Dr Ngozi Okafor', organisation: 'UNTH', email: 'n@unth.example' }, store, new Date(2026, 10, 3));
    expect(again.id).toBe(a.id);
    expect(again.useCount).toBe(2);
    expect(listAddressees(store).map(x => x.name)).toEqual(['Dr Ngozi Okafor', 'Claims Manager']);
    expect(listAddressees(store)[0].email).toBe('n@unth.example');
    deleteAddressee(a.id, store);
    expect(listAddressees(store).map(x => x.name)).toEqual(['Claims Manager']);
    expect(store.data.has(ADDRESS_BOOK_KEY)).toBe(true);
    store.setItem(ADDRESS_BOOK_KEY, 'not json');
    expect(listAddressees(store)).toEqual([]);
  });

  it('keeps a letter profile per user and only a PNG signature', () => {
    const store = memoryStore();
    saveLetterProfile('u1', { qualifications: ' MBBS, FWACS (Plastic Surgery) ', mdcnNumber: '12345', signatureDataUrl: 'data:image/png;base64,AAAA', footer: '' }, store);
    expect(store.data.has(letterProfileKey('u1'))).toBe(true);
    expect(loadLetterProfile('u1', store)).toMatchObject({ qualifications: 'MBBS, FWACS (Plastic Surgery)', mdcnNumber: '12345', signatureDataUrl: 'data:image/png;base64,AAAA' });
    expect(loadLetterProfile('u2', store).qualifications).toBe('');
    saveLetterProfile('u1', { qualifications: '', mdcnNumber: '', signatureDataUrl: 'javascript:alert(1)', footer: '' }, store);
    expect(loadLetterProfile('u1', store).signatureDataUrl).toBe('');
  });
});
