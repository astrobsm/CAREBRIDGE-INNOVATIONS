/**
 * The automatic FBC and E/U/Cr review (owner request 29 Dec 2026).
 * Fictional patients only.
 */
import { describe, expect, it } from 'vitest';
import type { Investigation } from '../../../types';
import { allSeries, buildSeries } from '../series';
import { LAB_REVIEW_CONFIRMED, LAB_REVIEW_RULES, reviewAsCalculatorReport, reviewAsText, reviewLatestPanels, riskFromText, type ReviewPatient } from '../labReview';

type Row = [name: string, value: number | string, unit: string, range: string];
const inv = (id: string, d: string, name: string, rows: Row[]) => ({
  id, patientId: 'p-test', status: 'completed', name, requestedAt: d, completedAt: d, createdAt: d, updatedAt: d,
  results: rows.map(([n, v, u, r]) => ({ parameter: n, parameterName: n, value: v, unit: u, referenceRange: r, resultDate: d })),
}) as unknown as Investigation;

const EUCR = inv('inv-eucr', '2026-12-12T12:16:00Z', 'Electrolytes, urea and creatinine', [
  ['Bicarbonate', 24, 'mmol/L', '22-30'],
  ['Chloride', 87, 'mmol/L', '96-110'],
  ['Potassium', 2.7, 'mmol/L', '3.5-5'],
  ['Sodium', 110, 'mmol/L', '135-145'],
  ['Urea', 12, 'mg/dL', '<40'],
  ['Creatinine', -0.9, 'mg/dL', '<1.6'],
]);
const FBC = inv('inv-fbc', '2026-12-27T12:58:00Z', 'Full blood count', [
  ['MCH', 25.3, 'pg', '27-34'],
  ['RDW-CV', 32.8, '%', '11-16'],
  ['RBC', 2.88, '10^12/L', '3.5-5.5'],
  ['PLT', 264, '10^9/L', '100-300'],
  ['WBC', 16.92, '10^9/L', '4-10'],
  ['HGB', 7.4, 'g/dL', '11-16'],
  ['MCV', 74.1, 'fL', '80-100'],
  ['MCHC', 34.8, 'g/dL', '32-36'],
  ['NEU%', 78.2, '%', '50-70'],
  ['LYM%', 15.9, '%', '20-40'],
  ['HCT', 21.4, '%', '37-54'],
]);

const ADULT: ReviewPatient = { ageYears: 45, sex: 'female', weightKg: 60, heightCm: 160, naHighRisk: null, transfusionRisk: null };
const series = (...invs: Investigation[]) => allSeries(buildSeries(invs, { sex: 'female' }));
const review = (p: ReviewPatient, ...invs: Investigation[]) => reviewLatestPanels(series(...invs), p);

describe('lab review: E/U/Cr', () => {
  const [eucr] = review(ADULT, EUCR);
  const row = (k: string) => eucr.rows.find(r => r.key === k)!;

  it('reviews the latest E/U/Cr against the mid-point of the printed range', () => {
    expect(eucr.panel).toBe('eucr');
    // The printed range equals the app's range here, so the source reads 'app' (same numbers).
    expect(row('na')).toMatchObject({ value: 110, mid: 140, diff: -30, status: 'low', rangeSource: 'app' });
    expect(row('k')).toMatchObject({ value: 2.7, mid: 4.25, status: 'low' });
    expect(row('cl')).toMatchObject({ value: 87, mid: 103, diff: -16, status: 'low' });
    expect(row('hco3')).toMatchObject({ value: 24, mid: 26, status: 'normal' });
  });

  it('holds an impossible creatinine (-0.9) and uses it nowhere', () => {
    expect(row('creatinine')).toMatchObject({ status: 'held', value: null, diff: null });
    expect(row('creatinine').note).toMatch(/negative value is impossible.*not used/i);
    expect(eucr.needs.join(' ')).toMatch(/Correct Creatinine/);
    expect(eucr.interpretation.join(' ')).not.toMatch(/eGFR \d/);
    expect(eucr.actions.some(a => a.id === 'aki' || a.id === 'egfr-low')).toBe(false);
  });

  it('a one-sided printed range takes its other bound from the app (urea "<40" mg/dL)', () => {
    expect(row('urea').rangeSource).toBe('printed + app');
    expect(row('urea').range?.low).toBe(2.5);
    expect(row('urea').mid).not.toBeNull();
  });

  it('sodium: 8 mmol/L in 24 h, 6 when potassium is low (high risk), mid reached over days', () => {
    const na = eucr.actions.find(a => a.id === 'na-low')!;
    expect(na.severity).toBe('critical');
    // Potassium is low, so the high-risk limit applies.
    expect(na.limits![0]).toBe(`Maximum rise ${LAB_REVIEW_RULES.naMaxRisePer24hHighRisk} mmol/L in 24 hours.`);
    expect(na.lines[0]).toMatch(/at most 6 mmol\/L .* Today's ceiling: 116 mmol\/L\. The mid-point \(140\) is reached over about 5 days/);
    expect(na.lines.join(' ')).toMatch(/3% saline 100–150 mL over 20 minutes/);
    expect(na.monitoring![0]).toMatch(/every 4–6 hours/);
    // Total body water: 60 kg woman under 65 → 30 L; 30 × 30 = 900 mmol.
    expect(row('na').total).toBe('Sodium deficit to 140: ≈ 900 mmol (total body water 30.0 L)');
  });

  it('sodium without low potassium and not high risk: 8 mmol/L', () => {
    const eucr2 = review(ADULT, inv('i2', '2026-12-12T00:00:00Z', 'E/U/Cr', [['Sodium', 120, 'mmol/L', '135-145'], ['Potassium', 4.2, 'mmol/L', '3.5-5']]))[0];
    expect(eucr2.actions.find(a => a.id === 'na-low')!.limits![0]).toBe('Maximum rise 8 mmol/L in 24 hours.');
    const risky = review({ ...ADULT, naHighRisk: true }, inv('i3', '2026-12-12T00:00:00Z', 'E/U/Cr', [['Sodium', 120, 'mmol/L', '135-145'], ['Potassium', 4.2, 'mmol/L', '3.5-5']]))[0];
    expect(risky.actions.find(a => a.id === 'na-low')!.limits![0]).toBe('Maximum rise 6 mmol/L in 24 hours.');
  });

  it('potassium: deficit to mid, safe IV limits, magnesium', () => {
    const k = eucr.actions.find(a => a.id === 'k-low')!;
    expect(row('k').total).toMatch(/to 4\.25: roughly 520–780 mmol/);
    expect(k.limits).toEqual(expect.arrayContaining(['Peripheral IV: at most 10 mmol/hour and 40 mmol/L.', 'Central line with cardiac monitoring: up to 20 mmol/hour.']));
    expect(k.lines.join(' ')).toMatch(/magnesium/i);
    expect(k.steps!.length).toBeGreaterThan(0);
  });

  it('low chloride is read with the sodium and volume plan', () => {
    expect(eucr.actions.find(a => a.id === 'cl-low')!.lines[0]).toMatch(/corrects with the sodium and volume plan/);
  });

  it('hyperkalaemia gets the emergency measures by level', () => {
    const hk = review(ADULT, inv('i4', '2026-12-12T00:00:00Z', 'E/U/Cr', [['Potassium', 6.8, 'mmol/L', '3.5-5']]))[0];
    const a = hk.actions.find(x => x.id === 'k-high')!;
    expect(a.severity).toBe('critical');
    expect(a.lines.join(' ')).toMatch(/ECG now.*Calcium gluconate 10% 30 mL/s);
  });

  it('eGFR and AKI stage from a real creatinine and an earlier one', () => {
    const before = inv('c1', '2026-12-01T00:00:00Z', 'E/U/Cr', [['Creatinine', 70, 'umol/L', '45-90']]);
    const now = inv('c2', '2026-12-10T00:00:00Z', 'E/U/Cr', [['Creatinine', 150, 'umol/L', '45-90']]);
    const rv = review(ADULT, before, now)[0];
    expect(rv.interpretation.join(' ')).toMatch(/eGFR \d+(\.\d)? mL\/min\/1\.73m² \(CKD-EPI 2021\)/);
    expect(rv.actions.find(a => a.id === 'aki')!.title).toMatch(/KDIGO stage 2/);
  });

  it('a child gets deficits but no adult doses', () => {
    const child = review({ ...ADULT, ageYears: 8, heightCm: 125, weightKg: 25 }, EUCR)[0];
    const k = child.actions.find(a => a.id === 'k-low')!;
    expect(k.steps).toEqual([{ route: 'All routes', text: expect.stringMatching(/BNF for Children/) }]);
    expect(child.rows.find(r => r.key === 'na')!.total).toBeUndefined();
    expect(child.isChild).toBe(true);
  });

  it('asks for the weight instead of assuming one', () => {
    const rv = review({ ...ADULT, weightKg: null }, EUCR)[0];
    expect(rv.needs.join(' ')).toMatch(/Enter the weight/);
    expect(rv.rows.find(r => r.key === 'na')!.total).toBeUndefined();
  });
});

describe('lab review: FBC', () => {
  const [fbc] = review(ADULT, FBC);
  const row = (k: string) => fbc.rows.find(r => r.key === k)!;

  it('every parameter against the mid-point', () => {
    expect(row('hb')).toMatchObject({ value: 7.4, mid: 13.5, diff: -6.1, status: 'low' });
    expect(row('wbc')).toMatchObject({ value: 16.92, status: 'high', mid: 7 });
    expect(row('mcv').status).toBe('low');
    expect(row('plt').status).toBe('normal');
  });

  it('absolute neutrophils and lymphocytes from the percentages', () => {
    expect(row('neut')).toMatchObject({ derived: true, value: 13.23, status: 'high' });
    expect(row('lymph')).toMatchObject({ derived: true, value: 2.69, status: 'normal' });
    expect(fbc.interpretation.join(' ')).toMatch(/Neutrophil-to-lymphocyte ratio 4\.9/);
  });

  it('Hb 7.4: no transfusion unless heart disease, bleeding or surgery (then to about 9)', () => {
    const notAsked = fbc.actions.find(a => a.id === 'hb-low')!;
    // Not answered: no blood suggested yet; the question is shown.
    expect(notAsked.lines.join(' ')).toMatch(/not answered: transfuse below 8 g\/dL if any applies/);
    expect(notAsked.title).toMatch(/depends on heart disease, bleeding or surgery/);
    expect(notAsked.steps).toBeUndefined();
    const no = review({ ...ADULT, transfusionRisk: false }, FBC)[0].actions.find(a => a.id === 'hb-low')!;
    expect(no.title).toMatch(/no transfusion at this level/);
    expect(no.steps).toBeUndefined();
    const yes = review({ ...ADULT, transfusionRisk: true }, FBC)[0].actions.find(a => a.id === 'hb-low')!;
    expect(yes.title).toMatch(/transfusion indicated \(below 8\)/);
    expect(yes.steps![0].text).toMatch(/about 2 units to reach about 9–10 g\/dL/);
    expect(yes.limits![0]).toBe('Transfuse to about 9–10 g/dL, not to the mid-range.');
    expect(yes.lines[0]).toMatch(/Deficit to the mid-range \(13\.5 g\/dL\): 6\.1 g\/dL\. Blood is NOT given to reach the mid-range/);
  });

  it('below 7 always transfuses; microcytic work-up', () => {
    const low = review(ADULT, inv('f2', '2026-12-27T00:00:00Z', 'FBC', [['HGB', 6.2, 'g/dL', '11-16'], ['MCV', 70, 'fL', '80-100']]))[0];
    const a = low.actions.find(x => x.id === 'hb-low')!;
    expect(a.severity).toBe('critical');
    expect(a.title).toMatch(/transfusion indicated \(below 7\)/);
    expect(a.lines.join(' ')).toMatch(/Microcytic.*iron studies/);
  });

  it('a child: mL/kg volume with the cap, no adult units', () => {
    const child = review({ ...ADULT, ageYears: 6, weightKg: 20, transfusionRisk: false }, inv('f3', '2026-12-27T00:00:00Z', 'FBC', [['HGB', 5.5, 'g/dL', '11-16']]))[0];
    const a = child.actions.find(x => x.id === 'hb-low')!;
    // (9 − 5.5) × 20 × 4 = 280 mL; cap 20 mL/kg = 400 mL.
    expect(a.steps![0].text).toMatch(/about 280 mL .*BNF for Children/);
  });

  it('raised white cells → infection and sepsis work-up', () => {
    expect(fbc.actions.find(a => a.id === 'wbc-high')!.lines.join(' ')).toMatch(/blood cultures before antibiotics/);
  });

  it('PCV / Hb consistency is checked', () => {
    // 21.4 / 7.4 = 2.9: consistent, no warning.
    expect(fbc.interpretation.join(' ')).not.toMatch(/does not match/);
  });
});

describe('lab review: output', () => {
  it('the latest set of each panel is reviewed; both panels together', () => {
    const both = review(ADULT, EUCR, FBC);
    expect(both.map(r => r.panel)).toEqual(['fbc', 'eucr']);
  });

  it('nothing to review without an FBC or E/U/Cr', () => {
    expect(review(ADULT, inv('x', '2026-12-27T00:00:00Z', 'LFT', [['ALT', 40, 'U/L', '0-40']]))).toEqual([]);
  });

  it('text and PDF forms, DRAFT, no Claude/AI wording', () => {
    const [fbc, eucr] = review(ADULT, EUCR, FBC);
    const text = reviewAsText(eucr) + reviewAsText(fbc);
    expect(text).toMatch(/DRAFT rules/);
    expect(text).toMatch(/Creatinine: -79\.6 — NOT USED|Creatinine: .* NOT USED/);
    expect(text).not.toMatch(/\bClaude\b|\bAI\b/);
    const pdf = reviewAsCalculatorReport(eucr, { ageYears: 45, sex: 'female' });
    expect(pdf.calculatorName).toMatch(/DRAFT/);
    expect(pdf.plan!.hardLimits).toContain('Maximum rise 6 mmol/L in 24 hours.');
    expect(LAB_REVIEW_CONFIRMED).toBe(false);
  });

  it('record text pre-fills the two risk questions only when it says so', () => {
    expect(riskFromText('Chronic alcohol use; heart failure')).toEqual({ naHighRisk: true, transfusionRisk: true });
    expect(riskFromText('Hypertension')).toEqual({ naHighRisk: null, transfusionRisk: null });
  });
});
