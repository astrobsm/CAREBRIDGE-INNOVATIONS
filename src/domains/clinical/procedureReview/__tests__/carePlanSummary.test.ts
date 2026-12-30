/**
 * The care plan summary PDF (owner 27 Dec): a short structured summary in
 * place of the long review as the main export, with no references. Built
 * for a fictional adult with an infected diabetic foot ulcer, close to the
 * case the owner sent. Fictional patients only.
 */
import { describe, it, expect } from 'vitest';
import { writeFileSync } from 'node:fs';
import type { EncounterAnswers } from '../../data/encounterModel';
import type { PlanEdits } from '../types';
import { computeReview, toStored } from '../compute';
import { emptyCounselling } from '../consent';
import { adult } from './fixtures';
import { DFU_MODULE_ID, diabeticFootUlcerReview as dfu } from '../procedures/limb_hand_burns/diabeticFootUlcerReview';
import { rxLines } from '../prescriptions';
import { approveRecord, draftRecord } from '../dressingProtocol';
import { buildCarePlanSummary, getCarePlanSummaryPDFDoc, joinSamePrefix, withoutCitations, type CarePlanSummaryInput } from '../summaryPdf';
import { buildReviewDocument, renderReviewDocument } from '../pdf';
import { conditionMeals } from '../condition/nutrition';
import { readConditionInputs } from '../condition/inputs';
import { conditionMealPlan } from '../../components/procedureReview/ConditionMealPlan';
import { statusKey } from '../../../investigations/fieldStatus';

const D = (x: string) => `${DFU_MODULE_ID}.${x}`;
const NOW = '2026-12-27T15:00:00.000Z';
const patient = adult({ ageYears: 55, sex: 'female' });

/** A fictional 55-year-old woman, admitted, with a moderate (grade 3) infected forefoot ulcer and a deep abscess. */
const answers: EncounterAnswers = {
  'core.wound_chronicity': 'chronic', 'core.wound_aetiology': 'diabetic', 'core.wound_site': 'Left big toe', 'core.wound.duration': '2_6w',
  'core.wound_tissue': ['slough'], 'core.wound_exudate': 'light', 'core.wound_periwound': ['macerated'],
  'core.weight_kg': 55, 'core.height_cm': 175, 'core.renal': 'normal', 'core.anticoagulant': ['none'], 'core.pain_present': 'moderate',
  'core.caprini': ['swollen_legs', 'patient_confined_bed'], 'core.intake': 'reduced', 'core.glucose': 12.5, 'core.diabetes': 'oral',
  'core.pregnancy': 'not_applicable', 'core.mobility': 'walks_with_aid',
  [D('care_setting')]: 'admitted', [D('antibiotic_allergy')]: 'none', [D('bleeding_risk')]: ['none'],
  [D('platelets')]: 250, [D('creatinine')]: 70,
  [D('recent_antibiotics')]: 'yes', [D('mrsa_risk')]: 'yes', [D('pseudomonas_risk')]: 'yes',
  [D('diabetes_type')]: 'type_1', [D('side')]: 'left', [D('region')]: 'forefoot', [D('ulcer_depth')]: 'fat',
  [D('infection_grade')]: '3', [D('surgical_emergency')]: ['abscess'], [D('monofilament')]: 'lost', [D('offloading')]: 'none',
  // A test requested with the "Request" chip (a code from the investigation catalogue).
  [statusKey('core.hb')]: 'req:hb',
};

function build(planEdits?: PlanEdits, approved = true) {
  const input = {
    module: dfu, phase: 'wound_review' as const, answers, patient, prior: [], planEdits,
    counselling: emptyCounselling(), pdfPatient: { name: 'Test Patient', hospitalNumber: 'T-1' },
    clinician: { id: 'u1', name: 'Dr Test', role: 'consultant' }, now: NOW,
  };
  const c = computeReview(input);
  const stored = toStored(input, c, { status: 'draft', version: 1, createdBy: 'u1', createdByName: 'Dr Test' });
  const dressing = approved ? approveRecord(draftRecord('extension', 7), { name: 'Dr Test' }, NOW) : null;
  const meals = conditionMeals(c.context, readConditionInputs(c.context, dfu.id), dfu.condition!);
  const s: CarePlanSummaryInput = {
    module: dfu, phase: 'wound_review', reading: c.reading, patient: { name: 'Test Patient', hospitalNumber: 'T-1' }, date: new Date(NOW),
    review: { ...stored, plan: c.plan, followUp: c.generated.followUp, dressingProtocol: dressing },
    meals, mealPlan: conditionMealPlan(meals),
  };
  return { c, stored, s, doc: buildCarePlanSummary(s) };
}

const base = build();
const allText = (d: ReturnType<typeof buildCarePlanSummary>) => JSON.stringify(d.sections);

describe('citations are cut from line text', () => {
  it('drops guideline and year parentheses but keeps the clinical words', () => {
    expect(withoutCitations('Offload in a removable knee-high device (IWGDF 2023 offloading); inspect daily')).toBe('Offload in a removable knee-high device; inspect daily');
    expect(withoutCitations('Refer to the dietitian (NICE CG32)')).toBe('Refer to the dietitian');
    expect(withoutCitations('Elevate the leg (both legs)')).toBe('Elevate the leg (both legs)');
  });
});

describe('lines with the same lead-in are joined', () => {
  it('joins the leaflets, leaves different lines and URGENT lines alone', () => {
    expect(joinSamePrefix(['Explain and give the leaflet: A', 'Explain and give the leaflet: B', 'Avoid NSAIDs'])).toEqual(['Explain and give the leaflet: A; B', 'Avoid NSAIDs']);
    expect(joinSamePrefix(['URGENT: one', 'URGENT: two'])).toEqual(['URGENT: one', 'URGENT: two']);
  });
});

describe('the summary for the diabetic foot ulcer', () => {
  const titles = base.doc.sections.map(s => s.title);
  it('has the owner\'s sections in order', () => {
    const order = ['Presenting complaint', 'Summary of clinical findings', 'Diagnosis', 'Investigations', 'Medicines', 'Nutrition', 'Hydration', 'DVT prophylaxis', 'Pressure injury care'];
    const at = order.map(t => titles.indexOf(t));
    expect(at.every(i => i >= 0), JSON.stringify(titles)).toBe(true);
    expect([...at].sort((x, y) => x - y)).toEqual(at);
    expect(titles.findIndex(t => t.startsWith('Dressing protocol'))).toBeGreaterThan(titles.indexOf('Pressure injury care'));
    expect(titles.at(-1)).toBe('Approval');
  });
  it('names the complaint', () => {
    const pc = base.doc.sections[0].body!;
    expect(pc).toMatch(/Left big toe/);
    expect(pc).toMatch(/2 to 6 weeks/);
  });
  it('carries no references, sources or reasons', () => {
    const t = allText(base.doc);
    for (const bad of ['NICE', 'Source:', 'why:', 'NPIAP', 'JBDS', 'IWGDF 2023', 'IDSA 2023', 'IWII']) expect(t, bad).not.toContain(bad);
    // A classification may be named in a diagnosis ("IWGDF/IDSA grade 3"); no citation in brackets anywhere.
    expect(t).not.toMatch(/\([^()]*\b20\d\d\b[^()]*\)/);
  });
  it('lists the diagnoses with codes', () => {
    const dx = base.doc.sections.find(s => s.title === 'Diagnosis')!.bullets!.join(' ');
    expect(dx).toMatch(/E1\d\.\d/);
  });
  it('marks a chip-requested test as awaiting its result', () => {
    const inv = base.doc.sections.find(s => s.title === 'Investigations')!.table!.rows;
    expect(inv).toContainEqual(['Hemoglobin (Hb)', 'Routine', 'Requested - result awaited']);
    expect(inv.some(r => r[2] === 'To do')).toBe(true);
  });
  it('shows the meal plan for seven days and the approved dressing protocol with materials', () => {
    const meals = base.doc.sections.find(s => s.title.startsWith('7-day meal plan'))?.table?.rows;
    expect(meals).toHaveLength(7);
    expect(JSON.stringify(meals)).not.toMatch(/× 1 /);
    const mats = base.doc.sections.find(s => s.title.startsWith('Dressing materials'))!;
    expect(mats.table!.rows.some(r => /Hera/i.test(r[0]))).toBe(true);
    expect(mats.body).toContain('Approved by Dr Test');
  });
  it('says when no dressing protocol was approved', () => {
    const d = build(undefined, false).doc;
    expect(d.sections.find(s => s.title === 'Dressing protocol')?.body).toMatch(/not yet approved/);
  });
  it('fits on a few pages, far shorter than the full record', () => {
    const pages = getCarePlanSummaryPDFDoc(base.s).getNumberOfPages();
    const full = renderReviewDocument(buildReviewDocument(base.s)).getNumberOfPages();
    if (process.env.SUMMARY_PDF_OUT) writeFileSync(process.env.SUMMARY_PDF_OUT, Buffer.from(getCarePlanSummaryPDFDoc(base.s).output('arraybuffer')));
    expect(pages).toBeLessThan(full);
    // 11 medicines, a 7-day meal plan table with its condition notes (owner 30 Dec) and an approved dressing protocol, at a readable size.
    expect(pages).toBeLessThanOrEqual(5);
    // eslint-disable-next-line no-console
    console.log(`summary pages ${pages}, full record pages ${full}`);
  });
  it('never leaves the sign-off line alone on the last page', () => {
    // Long enough cautions to push the approval to the bottom of a page, at several lengths.
    let checked = 0;
    for (let n = 0; n < 40; n += 3) {
      const s = { ...base.s, review: { ...base.s.review, plan: { ...base.s.review.plan, cautions: Array.from({ length: n }, (_, k) => `Caution line ${k + 1} for the layout test`) } } };
      const doc = getCarePlanSummaryPDFDoc(s);
      const last = doc.getNumberOfPages();
      const lastPage = (doc as unknown as { internal: { pages: string[][] } }).internal.pages[last].join('\n');
      if (lastPage.includes('Signature ____')) { checked++; expect(lastPage, `cautions ${n}`).toContain('APPROVAL'); }
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('medicines come from the reviewer\'s prescriptions', () => {
  const suggested = rxLines(base.c.generated.plan);
  const para = suggested.find(r => r.line.rx!.drugId === 'paracetamol');
  const vanc = suggested.find(r => r.line.rx!.drugId === 'vancomycin');
  it('has the suggestions this case needs', () => {
    expect(para).toBeTruthy();
    expect(vanc).toBeTruthy();
  });
  const edited = build({
    excluded: [vanc!.posKey], additions: [], reasons: { [vanc!.posKey]: 'Not needed' },
    rxEdits: { [para!.key]: { dose: '500 mg', frequency: 'tds', route: 'oral', duration: '5 days' } },
  }).doc;
  const rows = edited.sections.find(s => s.title === 'Medicines')!.table!.rows;
  it('prints the edited dose and marks it', () => {
    const p = rows.find(r => /Paracetamol/.test(r[1]))!;
    expect(p[3]).toBe('500 mg');
    expect(p[6]).toContain('edited at review');
  });
  it('keeps URGENT in the priority column, out of the drug name', () => {
    const cef = rows.find(r => /Ceftriaxone/.test(r[1]))!;
    expect(cef[0]).toBe('URGENT');
    expect(cef[1]).toBe('Ceftriaxone');
    expect(rows.every(r => !/URGENT/.test(r[1]))).toBe(true);
  });
  it('leaves a declined medicine out everywhere', () => {
    expect(rows.some(r => /Vancomycin/i.test(r[1]))).toBe(false);
    expect(allText(edited)).not.toMatch(/Vancomycin/i);
  });
  it('includes the diabetic wound medicines for this diabetic adult', () => {
    const names = rows.map(r => r[1]).join(' ');
    expect(names).toMatch(/Pentoxifylline/i);
    expect(names).toMatch(/Neurovit/i);
  });
});
describe('each test once, and protein per day (owner 27 Dec)', () => {
  const rows = (d: ReturnType<typeof buildCarePlanSummary>) => d.sections.find(s => s.title === 'Investigations')!.table!.rows;
  it('lists HbA1c once: its own line, not again inside the FBC/CRP line', () => {
    const inv = rows(base.doc);
    const withA1c = inv.filter(r => /hba1c/i.test(r[0]));
    expect(withA1c, JSON.stringify(inv)).toHaveLength(1);
    expect(inv.some(r => /^FBC, CRP/.test(r[0]))).toBe(true);
  });
  it('a test requested with the chips is not listed again as "To do"', () => {
    const extra = { ...answers, [statusKey('core.hba1c')]: 'req:hba1c' };
    const input = {
      module: dfu, phase: 'wound_review' as const, answers: extra, patient, prior: [],
      counselling: emptyCounselling(), pdfPatient: { name: 'Test Patient', hospitalNumber: 'T-1' },
      clinician: { id: 'u1', name: 'Dr Test', role: 'consultant' }, now: NOW,
    };
    const c = computeReview(input);
    const stored = toStored(input, c, { status: 'draft', version: 1, createdBy: 'u1', createdByName: 'Dr Test' });
    const d = buildCarePlanSummary({ ...base.s, reading: c.reading, review: { ...stored, plan: c.plan, followUp: c.generated.followUp, dressingProtocol: null } });
    const inv = rows(d);
    const a1c = inv.filter(r => /hba1c|glycated/i.test(r[0]));
    expect(a1c, JSON.stringify(inv)).toHaveLength(1);
    expect(a1c[0][2]).toBe('Requested - result awaited');
  });
  it('keeps each meal-plan day within the protein range, or very near it', () => {
    const mp = base.s.mealPlan!;
    expect(mp.proteinRange).toEqual(base.s.meals!.proteinG);
    const [lo, hi] = mp.proteinRange!;
    for (const d of mp.days) {
      expect(d.totalProtein, d.day).toBeGreaterThanOrEqual(lo - 1);
      expect(d.totalProtein, d.day).toBeLessThanOrEqual(hi + 3);
    }
    const title = base.doc.sections.find(s => s.title.startsWith('7-day meal plan'))!.title;
    expect(title).toContain(`${lo}-${hi} g protein`);
  });
});
