/**
 * The extra automatic review panels (owner's choice 30 Dec 2026): liver
 * function, clotting, glucose / HbA1c, calcium / magnesium / phosphate and
 * blood gases. DRAFT rules. Fictional patients and values only.
 */
import { describe, expect, it } from 'vitest';
import type { Investigation } from '../../../types';
import { allSeries, buildSeries } from '../series';
import { reviewLatestPanels, reviewAsText, type ReviewPatient } from '../labReview';
import { LAB_REVIEW_MORE_CONFIRMED, reviewMorePanels } from '../labReviewMore';

type Row = [name: string, value: number | string, unit: string, range: string];
const inv = (id: string, d: string, name: string, rows: Row[]) => ({
  id, patientId: 'p-test', status: 'completed', name, requestedAt: d, completedAt: d, createdAt: d, updatedAt: d,
  results: rows.map(([n, v, u, r]) => ({ parameter: n, parameterName: n, value: v, unit: u, referenceRange: r, resultDate: d })),
}) as unknown as Investigation;

const ADULT: ReviewPatient = { ageYears: 45, sex: 'female', weightKg: 60, heightCm: 160, naHighRisk: null, transfusionRisk: null };
const CHILD: ReviewPatient = { ...ADULT, ageYears: 7, weightKg: 22, heightCm: 120 };
const series = (...invs: Investigation[]) => allSeries(buildSeries(invs, { sex: 'female' }));
const more = (p: ReviewPatient, ...invs: Investigation[]) => reviewMorePanels(series(...invs), p);
const panel = (p: ReviewPatient, id: string, ...invs: Investigation[]) => more(p, ...invs).find(x => x.panel === id)!;
const action = (rv: { actions: { id: string }[] }, id: string) => rv.actions.find(a => a.id === id) as (typeof rv.actions[number] & { severity: string; title: string; lines: string[]; steps?: { text: string }[]; limits?: string[] }) | undefined;
const allText = (a: { lines: string[]; steps?: { text: string }[]; limits?: string[] } | undefined) => a ? [...a.lines, ...(a.steps ?? []).map(s => s.text), ...(a.limits ?? [])].join(' ') : '';
/** A dose with a unit, as an adult plan would print it. */
const ADULT_DOSE = /\b\d+(\.\d+)?\s?(mg|g|micrograms?|units?|mL|mmol)\b/i;

const LFT = inv('inv-lft', '2026-12-20T09:00:00Z', 'Liver function tests', [
  ['Total bilirubin', 50, 'umol/L', '3-21'],
  ['Direct bilirubin', 35, 'umol/L', '0-7'],
  ['ALT', 200, 'U/L', '0-40'],
  ['AST', 150, 'U/L', '0-40'],
  ['ALP', 120, 'U/L', '30-130'],
  ['Albumin', 30, 'g/L', '35-50'],
]);

describe('lab review (more panels): liver function', () => {
  const rv = panel(ADULT, 'lft', LFT);

  it('is a draft panel with mid-range targets', () => {
    expect(rv.draft).toBe(true);
    const alt = rv.rows.find(x => x.key === 'alt')!;
    expect(alt).toMatchObject({ value: 200, mid: 20, status: 'high' });
  });

  it('reads the pattern by the R ratio and flags the Hy\'s law pattern as critical', () => {
    expect(action(rv, 'lft-pattern')?.title).toMatch(/hepatocellular/);
    const dili = action(rv, 'lft-dili')!;
    expect(dili.severity).toBe('critical');
    expect(dili.title).toMatch(/Hy's law/);
    expect(allText(dili)).toMatch(/herbal and traditional remedies/);
  });

  it('reviews the paracetamol dose for an adult (4 g ceiling)', () => {
    expect(allText(action(rv, 'lft-paracetamol'))).toMatch(/4 g a day/);
    expect(allText(action(rv, 'lft-bili'))).toMatch(/conjugated/i);
    expect(action(rv, 'alb-low')).toBeTruthy();
  });

  it('gives a child the BNF for Children and no adult paracetamol dose', () => {
    const c = panel(CHILD, 'lft', LFT);
    const para = allText(action(c, 'lft-paracetamol'));
    expect(para).toMatch(/BNF for Children/);
    expect(para).not.toMatch(/4 g|15 mg\/kg/);
  });
});

describe('lab review (more panels): glucose and HbA1c', () => {
  const HYPO = inv('inv-glu', '2026-12-21T07:00:00Z', 'Random blood glucose', [['Random blood glucose', 2.6, 'mmol/L', '3.9-7.8']]);

  it('treats hypoglycaemia as an emergency with adult steps', () => {
    const a = action(panel(ADULT, 'glucose', HYPO), 'glu-low')!;
    expect(a.severity).toBe('critical');
    expect(allText(a)).toMatch(/15–20 g quick-acting carbohydrate/);
    expect(allText(a)).toMatch(/10% glucose/);
  });

  it('gives a child no adult glucose dose', () => {
    const a = action(panel(CHILD, 'glucose', HYPO), 'glu-low')!;
    expect(allText(a)).toMatch(/BNF for Children/);
    expect(allText(a)).not.toMatch(ADULT_DOSE);
  });

  it('checks for DKA when a gas within 24 hours shows acidosis', () => {
    const glu = inv('inv-glu2', '2026-12-21T10:00:00Z', 'Random blood glucose', [['Random blood glucose', 25, 'mmol/L', '3.9-7.8']]);
    const gas = inv('inv-gas', '2026-12-21T08:00:00Z', 'Venous blood gas', [['pH', 7.12, '', '7.35-7.45'], ['pCO2', 3.0, 'kPa', '4.7-6.0'], ['HCO3', 9, 'mmol/L', '22-29']]);
    const a = action(panel(ADULT, 'glucose', glu, gas), 'glu-high')!;
    expect(a.severity).toBe('critical');
    expect(allText(a)).toMatch(/ketones/);
    expect(allText(a)).toMatch(/DKA protocol/);
    expect(allText(a)).toMatch(/target 6–10/);
  });

  it('without a gas, asks for ketones and a gas instead of assuming no DKA', () => {
    const glu = inv('inv-glu3', '2026-12-21T10:00:00Z', 'Random blood glucose', [['Random blood glucose', 22, 'mmol/L', '3.9-7.8']]);
    const a = action(panel(ADULT, 'glucose', glu), 'glu-high')!;
    expect(allText(a)).toMatch(/Check ketones.*venous gas/);
    expect(allText(a)).not.toMatch(/DKA protocol/);
  });

  it('flags an HbA1c above 8.5% before surgery and converts it to mmol/mol', () => {
    const a1c = inv('inv-a1c', '2026-12-10T09:00:00Z', 'HbA1c', [['HbA1c', 9.2, '%', '4-6']]);
    const a = action(panel(ADULT, 'glucose', a1c), 'hba1c-high')!;
    expect(a.title).toMatch(/above 8.5%/);
    expect(allText(a)).toMatch(/about 77 mmol\/mol/);
    expect(allText(a)).toMatch(/sickle cell/);
  });
});

describe('lab review (more panels): calcium, magnesium, phosphate', () => {
  it('corrects the calcium for a low albumin before judging it', () => {
    const b = inv('inv-bone', '2026-12-22T09:00:00Z', 'Calcium', [['Calcium', 2.1, 'mmol/L', '2.20-2.60'], ['Albumin', 25, 'g/L', '35-50']]);
    const rv = panel(ADULT, 'bone', b);
    expect(rv.rows.find(x => x.key === 'calcium')!.status).toBe('low');
    expect(rv.rows.find(x => x.key === 'calciumCorrected')).toMatchObject({ value: 2.4, status: 'normal', derived: true });
    expect(action(rv, 'ca-low')).toBeUndefined();
  });

  it('asks for an albumin when none is near, and treats a high calcium', () => {
    const b = inv('inv-ca', '2026-12-22T09:00:00Z', 'Calcium', [['Calcium', 3.2, 'mmol/L', '2.20-2.60']]);
    const rv = panel(ADULT, 'bone', b);
    expect(rv.needs.join(' ')).toMatch(/Albumin .* needed to correct the calcium/);
    const a = action(rv, 'ca-high')!;
    expect(a.severity).toBe('warning');
    expect(allText(a)).toMatch(/0.9% sodium chloride/);
    expect(allText(a)).toMatch(/PTH/);
  });

  it('replaces magnesium within the rate limit', () => {
    const b = inv('inv-mg', '2026-12-22T09:00:00Z', 'Magnesium', [['Magnesium', 0.4, 'mmol/L', '0.70-1.00']]);
    const a = action(panel(ADULT, 'bone', b), 'mg-low')!;
    expect(a.severity).toBe('warning');
    expect(a.limits!.join(' ')).toMatch(/no faster than 8 mmol \(2 g\) per hour/);
    expect(a.limits!.join(' ')).toMatch(/eGFR is below 30/);
  });

  it('puts the refeeding risk first for a severely low phosphate', () => {
    const b = inv('inv-po4', '2026-12-22T09:00:00Z', 'Phosphate', [['Phosphate', 0.25, 'mmol/L', '0.80-1.45']]);
    const a = action(panel({ ...ADULT, naHighRisk: true }, 'bone', b), 'po4-low')!;
    expect(a.severity).toBe('critical');
    expect(allText(a)).toMatch(/Refeeding syndrome risk.*10 kcal\/kg/);
    expect(a.limits!.join(' ')).toMatch(/at least 6 hours/);
  });

  it('gives a child no adult magnesium dose', () => {
    const b = inv('inv-mg2', '2026-12-22T09:00:00Z', 'Magnesium', [['Magnesium', 0.4, 'mmol/L', '0.70-1.00']]);
    const rv = panel(CHILD, 'bone', b);
    const a = action(rv, 'mg-low')!;
    for (const s of a.steps ?? []) expect(s.text).toMatch(/BNF for Children/);
  });
});

describe('lab review (more panels): blood gas', () => {
  const GAS = inv('inv-abg', '2026-12-23T03:00:00Z', 'Arterial blood gas', [
    ['pH', 7.2, '', '7.35-7.45'],
    ['pCO2', 3.5, 'kPa', '4.7-6.0'],
    ['pO2', 12, 'kPa', '10.6-13.3'],
    ['HCO3', 10, 'mmol/L', '22-29'],
    ['Base excess', -15, 'mmol/L', '-2-2'],
    ['Lactate', 6, 'mmol/L', '0.5-2.0'],
    ['Sodium', 140, 'mmol/L', '135-145'],
    ['Chloride', 100, 'mmol/L', '96-110'],
  ]);

  it('interprets the acidosis with Winter\'s formula and the delta ratio', () => {
    const rv = panel(ADULT, 'abg', GAS);
    const a = action(rv, 'abg-acidaemia')!;
    expect(a.severity).toBe('warning');
    const t = allText(a);
    expect(t).toMatch(/Winter's formula\): 2.8–3.3 kPa.*higher/);
    expect(t).toMatch(/Delta ratio 1.3: a pure high anion-gap acidosis/);
    expect(t).toMatch(/High anion gap/);
    expect(action(rv, 'abg-lactate')!.severity).toBe('critical');
  });

  it('does not hold a negative base excess', () => {
    const be = panel(ADULT, 'abg', GAS).rows.find(x => x.key === 'baseExcess')!;
    expect(be.status).not.toBe('held');
    expect(be.value).toBe(-15);
  });

  it('keeps a gas out of the E/U/Cr review', () => {
    const eucr = inv('inv-eucr', '2026-12-22T08:00:00Z', 'Electrolytes, urea and creatinine', [
      ['Sodium', 138, 'mmol/L', '135-145'], ['Potassium', 4.1, 'mmol/L', '3.5-5'], ['Chloride', 101, 'mmol/L', '96-110'],
      ['Bicarbonate', 24, 'mmol/L', '22-30'], ['Urea', 5, 'mmol/L', '2.5-7.8'], ['Creatinine', 80, 'umol/L', '45-90'],
    ]);
    const s = series(eucr, GAS);
    const e = reviewLatestPanels(s, ADULT).find(x => x.panel === 'eucr')!;
    expect(e.investigationId).toBe('inv-eucr');
    expect(reviewMorePanels(s, ADULT).find(x => x.panel === 'abg')!.investigationId).toBe('inv-abg');
  });

  it('gives a child no adult fluid bolus', () => {
    const a = action(panel(CHILD, 'abg', GAS), 'abg-lactate')!;
    expect(allText(a)).not.toMatch(/500 mL/);
    expect(allText(a)).toMatch(/by weight/);
  });
});

describe('lab review (more panels): clotting', () => {
  const COAG = inv('inv-coag', '2026-12-24T09:00:00Z', 'Clotting screen', [['INR', 4.5, '', '0.8-1.2'], ['APTT', 30, 's', '25-35'], ['Fibrinogen', 1.2, 'g/L', '2-4']]);

  it('reads a raised INR by cause, with warfarin reversal for an adult', () => {
    const rv = panel(ADULT, 'coag', COAG);
    const a = action(rv, 'inr-high')!;
    expect(allText(a)).toMatch(/warfarin/);
    expect(allText(a)).toMatch(/liver disease/);
    expect(allText(a)).toMatch(/INR above 1.5 — defer elective procedures/);
    expect(allText(action(rv, 'fib-low'))).toMatch(/above 1.5 g\/L/);
  });

  it('gives a child the haematologist and BNF for Children, no adult vitamin K dose', () => {
    const a = action(panel(CHILD, 'coag', COAG), 'inr-high')!;
    expect(allText(a)).toMatch(/paediatric haematologist/);
    expect(allText(a)).not.toMatch(/vitamin K \d|\d+ mg/);
  });
});

describe('lab review (more panels): flags', () => {
  it('marks every new panel draft and leaves the confirmed FBC and E/U/Cr not draft', () => {
    expect(Object.values(LAB_REVIEW_MORE_CONFIRMED).every(v => v === false)).toBe(true);
    const eucr = inv('inv-e', '2026-12-22T08:00:00Z', 'E/U/Cr', [['Sodium', 130, 'mmol/L', '135-145'], ['Potassium', 4, 'mmol/L', '3.5-5']]);
    const s = series(eucr, LFT);
    for (const rv of reviewMorePanels(s, ADULT)) {
      expect(rv.draft).toBe(true);
      expect(reviewAsText(rv)).toMatch(/draft rules, not yet confirmed/);
    }
    for (const rv of reviewLatestPanels(s, ADULT)) expect(rv.draft).toBeFalsy();
  });

  it('never names the drafting tool on screen', () => {
    const txt = JSON.stringify(more(ADULT, LFT));
    expect(txt).not.toMatch(/Claude|\bAI\b/);
  });
});
