/**
 * Reviewed results pulled into the condition reviews (owner 30 Dec 2026):
 * a condition review's own result boxes filled from results of the last 7
 * days (HbA1c 90), and the "Latest results and corrections" block in the
 * review and its care plan summary. Fictional patients only.
 */
import { describe, expect, it } from 'vitest';
import type { EncounterField } from '../../data/encounterModel';
import { applyRecordPrefill, buildReviewPrefill, candidateFor, hintFor, MODULE_LAB_FIELDS, PREFILL_LAB_DAYS, type ReviewRecordRows } from '../recordPrefill';
import { buildLatestResults, latestResultsBullets, LATEST_RESULTS_DAYS } from '../latestResults';
import { noteFromSummary } from '../summaryNote';
import { buildCarePlanSummary, LATEST_RESULTS_SECTION, RESULT_TRENDS_SECTION, type CarePlanSummaryInput } from '../summaryPdf';
import { CONDITION_REVIEWS } from '../condition/catalog';
import { getModule } from '../registry';
import { composeTemplate } from '../engine';
import { computeReview, toStored } from '../compute';
import { emptyCounselling } from '../consent';
import { adult } from './fixtures';
import { statusKey } from '../../../investigations/fieldStatus';
import { FOURNIER_REVIEW_ID } from '../procedures/wound/fournierGangreneReview';
import type { Investigation, Patient } from '../../../../types';
import { reviewLatestPanels, type ReviewPatient } from '../../../results/labReview';
import { allSeries, buildSeries } from '../../../results/series';

const DAY = 86_400_000;
const NOW = new Date('2026-12-30T10:00:00Z');
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();
const PID = 'pt-fictional-lr3';

const patient = (over: Partial<Patient> = {}): Patient => ({
  id: PID, hospitalNumber: 'TEST-0303', firstName: 'Ngozi', lastName: 'Testcase',
  dateOfBirth: new Date('1966-05-01'), gender: 'male', maritalStatus: 'single', phone: '', address: '', city: '', state: '',
  nextOfKin: {} as Patient['nextOfKin'], allergies: [], chronicConditions: [], registeredHospitalId: 'h-test', isActive: true,
  createdAt: NOW, updatedAt: NOW, ...over,
});

let seq = 0;
const inv = (at: string, rows: Array<[string, string, string?]>, name = 'Results'): Investigation => ({
  id: `inv-lr3-${++seq}`, patientId: PID, name, status: 'completed', createdAt: at, completedAt: at,
  results: rows.map(([parameter, value, unit]) => ({ parameter, value, ...(unit ? { unit } : {}), resultDate: at })),
} as unknown as Investigation);

const build = (rows: Partial<ReviewRecordRows> = {}) => buildReviewPrefill({ patient: patient(), ...rows }, NOW);
const F = (x: string) => `${FOURNIER_REVIEW_ID}.${x}`;
const num = (id: string, unit: string, min = 0, max = 10000): EncounterField => ({ id, label: id, kind: 'number', unit, min, max });

describe('condition review result boxes: filled from recent results', () => {
  const p = build({
    investigations: [inv(ago(2), [
      ['Sodium', '128', 'mmol/L'], ['Potassium', '5.9', 'mmol/L'], ['Creatinine', '2.0', 'mg/dL'],
      ['WBC', '18.5', 'x10^9/L'], ['Bicarbonate', '17', 'mmol/L'], ['CRP', '96', 'mg/L'],
    ])],
  });

  it('fills the box in its own unit, with the source and date', () => {
    const fields = [num(F('sodium'), 'mmol/L', 100, 180), num(F('potassium'), 'mmol/L', 1, 10), num(F('creatinine'), 'µmol/L', 10, 2500),
      num(F('wbc'), 'x10^9/L', 0, 200), num(F('bicarbonate'), 'mmol/L', 3, 60), num(F('crp'), 'mg/L', 0, 600)];
    const { next, marks } = applyRecordPrefill({}, p, fields);
    expect(next[F('sodium')]).toBe(128);
    expect(next[F('potassium')]).toBe(5.9);
    expect(next[F('creatinine')]).toBeCloseTo(176.8, 0);
    expect(next[F('wbc')]).toBe(18.5);
    expect(next[F('bicarbonate')]).toBe(17);
    expect(next[F('crp')]).toBe(96);
    expect(marks[F('sodium')]).toMatchObject({ source: 'Results' });
  });

  it('never overwrites a typed value, and leaves a box marked Not available or Request alone', () => {
    const fields = [num(F('sodium'), 'mmol/L', 100, 180), num(F('potassium'), 'mmol/L', 1, 10), num(F('wbc'), 'x10^9/L', 0, 200)];
    const answers = { [F('sodium')]: 131, [statusKey(F('potassium'))]: 'na', [statusKey(F('wbc'))]: 'req:fbc' };
    const { next, marks } = applyRecordPrefill(answers, p, fields);
    expect(next[F('sodium')]).toBe(131);
    expect(next[F('potassium')]).toBeUndefined();
    expect(next[F('wbc')]).toBeUndefined();
    expect(Object.keys(marks)).toEqual([]);
  });

  it('does not fill a box whose unit it cannot convert to, or a field that is not a result box', () => {
    expect(candidateFor(num(F('sodium'), 'mg/dL'), p)).toBeUndefined();
    expect(candidateFor(num(F('post_op_day'), 'days'), p)).toBeUndefined();
    expect(candidateFor({ id: F('sodium'), label: 'x', kind: 'text' }, p)).toBeUndefined();
  });
});

describe(`condition review result boxes: older than ${PREFILL_LAB_DAYS} days, or held`, () => {
  it('shows "Last result N days ago" instead of filling an older result (HbA1c: 90 days)', () => {
    const p = build({ investigations: [inv(ago(10), [['Sodium', '128', 'mmol/L']]), inv(ago(40), [['HbA1c', '8.0', '%']])] });
    const na = num(F('sodium'), 'mmol/L', 100, 180);
    expect(candidateFor(na, p)).toBeUndefined();
    expect(hintFor(na, p)).toMatch(/^Last result 10 days ago: 128 mmol\/L on 20 Dec \(Results\) — not filled \(older than 7 days\)\./);
    expect(candidateFor(num('x_review.hba1c', '%', 3, 20), p)?.value).toBe(8);
  });

  it('never fills a value the results review holds as impossible', () => {
    const p = build({ investigations: [inv(ago(1), [['Creatinine', '-0.9', 'umol/L']])] });
    const cr = num(F('creatinine'), 'µmol/L', -1000, 2500);
    expect(candidateFor(cr, p)).toBeUndefined();
    expect(hintFor(cr, p) ?? '').toMatch(/held|not filled/);
  });

  it('the core result boxes use the same 7-day window', () => {
    const p = build({ investigations: [inv(ago(10), [['Haemoglobin', '9.8', 'g/dL']])] });
    expect(p.values['core.hb']).toBeUndefined();
    expect(p.hints['core.hb']).toMatch(/^Last result 10 days ago: 9.8 g\/dL/);
  });
});

describe('every condition review is covered by the one hook', () => {
  it('fills the shared platelets and creatinine boxes in all 22 condition reviews', () => {
    const p = build({ investigations: [inv(ago(1), [['Platelets', '210', 'x10^9/L'], ['Creatinine', '80', 'umol/L']])] });
    expect(CONDITION_REVIEWS.length).toBe(22);
    for (const c of CONDITION_REVIEWS) {
      const m = getModule(c.moduleId)!;
      const fields = composeTemplate(m, 'wound_review').sections.flatMap(s => s.fields);
      const { next } = applyRecordPrefill({ [`${m.id}.care_setting`]: 'admitted' }, p, fields);
      expect(next[`${m.id}.platelets`], m.id).toBe(210);
      expect(next[`${m.id}.creatinine`], m.id).toBe(80);
    }
  });

  it('maps only result names (no score or measurement boxes)', () => {
    expect(Object.keys(MODULE_LAB_FIELDS)).not.toContain('post_op_day');
    expect(MODULE_LAB_FIELDS.platelets.key).toBe('plt');
  });
});

const rp = (over: Partial<ReviewPatient> = {}): ReviewPatient => ({
  ageYears: 60, sex: 'male', weightKg: 70, heightCm: 172, naHighRisk: null, transfusionRisk: null, activeBleeding: null, ...over,
});

describe('Latest results and corrections', () => {
  const investigations = [
    inv(ago(2), [['Haemoglobin', '6.1', 'g/dL'], ['WBC', '15', 'x10^9/L'], ['Platelets', '250', 'x10^9/L'], ['MCV', '70', 'fL']], 'Full blood count'),
    inv(ago(12), [['Sodium', '125', 'mmol/L'], ['Potassium', '4.0', 'mmol/L'], ['Urea', '5', 'mmol/L'], ['Creatinine', '80', 'umol/L']], 'E/U/Cr'),
  ];

  it(`uses panels from the last ${LATEST_RESULTS_DAYS} days and lists older ones as not used`, () => {
    const r = buildLatestResults(investigations, rp(), NOW);
    const fbc = r.panels.find(p => p.panel === 'fbc')!;
    expect(fbc).toBeTruthy();
    expect(fbc.lines.join(' ')).toMatch(/Haemoglobin 6.1 g\/dL \(low\)/);
    expect(r.panels.some(p => p.panel === 'eucr')).toBe(false);
    expect(r.older.join(' ')).toMatch(/Electrolytes, urea and creatinine: last result 12 days ago .* not used/);
  });

  it('shows a held value as held, never used', () => {
    const r = buildLatestResults([inv(ago(1), [['Sodium', '138', 'mmol/L'], ['Potassium', '4.2', 'mmol/L'], ['Creatinine', '-0.9', 'umol/L']], 'E/U/Cr')], rp(), NOW);
    expect(r.panels[0].lines.join(' ')).toMatch(/Creatinine -1 µmol\/L: HELD, not used — A negative value is impossible/);
  });

  it('a child gets the BNF for Children line and no adult dose', () => {
    const r = buildLatestResults([inv(ago(1), [['Sodium', '138', 'mmol/L'], ['Potassium', '2.6', 'mmol/L'], ['Urea', '4', 'mmol/L'], ['Creatinine', '40', 'umol/L']], 'E/U/Cr')],
      rp({ ageYears: 7, weightKg: 22, heightCm: 120 }), NOW);
    const text = r.panels.flatMap(p => p.lines).join(' ');
    expect(r.isChild).toBe(true);
    expect(text).toMatch(/BNF for Children/);
    expect(text).not.toMatch(/\b\d+(\.\d+)?\s*(mg|mmol|mL)\b(?!\s*\/\s*(L|dL))/);
  });

  it('age not recorded is treated as a child (no adult dose)', () => {
    expect(buildLatestResults(investigations, rp({ ageYears: null }), NOW).isChild).toBe(true);
  });

  it('never names the drafting tool', () => {
    expect(JSON.stringify(buildLatestResults(investigations, rp(), NOW))).not.toMatch(/Claude|\bAI\b/);
  });

  it('the prefill carries the block for the review', () => {
    const p = build({ investigations });
    expect(p.latestResults?.panels.map(x => x.panel)).toContain('fbc');
  });
});

describe('Latest results in the care plan summary and the saved note', () => {
  it('adds the section after the findings, and the note keeps it with the examination findings', async () => {
    const { diabeticFootUlcerReview: dfu } = await import('../procedures/limb_hand_burns/diabeticFootUlcerReview');
    const input = {
      module: dfu, phase: 'wound_review' as const, answers: {}, patient: adult({ ageYears: 55, sex: 'female' }), prior: [],
      counselling: emptyCounselling(), pdfPatient: { name: 'Test Patient', hospitalNumber: 'T-1' },
      clinician: { id: 'u1', name: 'Dr Test', role: 'consultant' }, now: NOW.toISOString(),
    };
    const c = computeReview(input);
    const stored = toStored(input, c, { status: 'draft', version: 1, createdBy: 'u1', createdByName: 'Dr Test' });
    const bullets = latestResultsBullets(buildLatestResults([inv(ago(2), [['Haemoglobin', '6.1', 'g/dL']], 'Full blood count')], rp(), NOW), NOW);
    const s: CarePlanSummaryInput = {
      module: dfu, phase: 'wound_review', reading: c.reading, patient: { name: 'Test Patient', hospitalNumber: 'T-1' }, date: NOW,
      review: { ...stored, plan: c.plan, followUp: c.generated.followUp }, latestResults: bullets,
    };
    const doc = buildCarePlanSummary(s);
    const titles = doc.sections.map(x => x.title);
    expect(titles.indexOf(LATEST_RESULTS_SECTION)).toBe(titles.indexOf('Summary of clinical findings') + 1);
    const note = noteFromSummary(doc);
    expect(note.findings).toMatch(/Latest results and corrections:\n• Full blood count/);
    expect(note.treatmentPlan ?? '').not.toMatch(/Latest results and corrections/);
    expect(buildCarePlanSummary({ ...s, latestResults: [] }).sections.some(x => x.title === LATEST_RESULTS_SECTION)).toBe(false);
  });
});

describe('Latest results and corrections: every step shown (owner 30 Dec 2026)', () => {
  it('lists every correction step of each problem, not only the first three', () => {
    const investigations = [inv(ago(1), [['Sodium', '118', 'mmol/L'], ['Potassium', '2.4', 'mmol/L'], ['Urea', '5', 'mmol/L'], ['Creatinine', '80', 'umol/L']], 'E/U/Cr')];
    const p = rp({ naHighRisk: false });
    const reviews = reviewLatestPanels(allSeries(buildSeries(investigations, { sex: 'male' })), p);
    const steps = reviews.flatMap(rv => rv.actions.filter(a => a.severity !== 'info').map(a => (a.steps ?? []).map(x => x.text)));
    expect(steps.some(s => s.length > 3)).toBe(true);
    const text = buildLatestResults(investigations, p, NOW).panels.flatMap(x => x.lines).join('\n');
    for (const s of steps.flat()) expect(text).toContain(s);
  });
});

describe('Result trends in the care plan summary (owner 30 Dec 2026)', () => {
  it('builds a 30-day trend table from the record, with transfusions, after the latest results', async () => {
    const { diabeticFootUlcerReview: dfu } = await import('../procedures/limb_hand_burns/diabeticFootUlcerReview');
    const prefill = build({
      investigations: [
        inv(ago(40), [['Haemoglobin', '11.0', 'g/dL']], 'Full blood count'),
        inv(ago(5), [['Haemoglobin', '7.0', 'g/dL']], 'Full blood count'),
        inv(ago(2), [['Haemoglobin', '8.6', 'g/dL']], 'Full blood count'),
      ],
      transfusions: { transfusions: [{ status: 'completed', transfusionStart: ago(4), products: [{ productType: 'packed_red_cells', units: 2 }] }] },
    });
    expect(prefill.resultTrends?.rows.map(r => r[0])).toEqual(['Haemoglobin']);
    expect(prefill.resultTrends?.rows[0][1]).toMatch(/^7 g\/dL/);
    expect(prefill.resultTrends?.transfusions[0]).toMatch(/^Transfusion: 2 units red cells/);
    const input = {
      module: dfu, phase: 'wound_review' as const, answers: {}, patient: adult({ ageYears: 55, sex: 'female' }), prior: [],
      counselling: emptyCounselling(), pdfPatient: { name: 'Test Patient', hospitalNumber: 'T-1' },
      clinician: { id: 'u1', name: 'Dr Test', role: 'consultant' }, now: NOW.toISOString(),
    };
    const c = computeReview(input);
    const stored = toStored(input, c, { status: 'draft', version: 1, createdBy: 'u1', createdByName: 'Dr Test' });
    const s: CarePlanSummaryInput = {
      module: dfu, phase: 'wound_review', reading: c.reading, patient: { name: 'Test Patient', hospitalNumber: 'T-1' }, date: NOW,
      review: { ...stored, plan: c.plan, followUp: c.generated.followUp }, latestResults: ['Hb 8.6 g/dL (low)'], resultTrends: prefill.resultTrends,
    };
    const titles = buildCarePlanSummary(s).sections.map(x => x.title);
    expect(titles.indexOf(RESULT_TRENDS_SECTION)).toBe(titles.indexOf(LATEST_RESULTS_SECTION) + 1);
    expect(titles).toContain('Transfusions given');
    expect(buildCarePlanSummary({ ...s, resultTrends: null }).sections.some(x => x.title === RESULT_TRENDS_SECTION)).toBe(false);
  });
});
