/**
 * The Sickle cell leg ulcer review module: its wiring into the review engine,
 * the plan, the protocol report and the PDF. Fictional patients only.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { computeReview, toStored } from '../compute';
import { composeTemplate } from '../engine';
import { buildReviewDocument, renderReviewDocument } from '../pdf';
import { emptyCounselling } from '../consent';
import { getModule } from '../registry';
import { SICKLE_ULCER_MODULE_ID, scuInputFrom, sickleCellUlcerReview } from '../procedures/wound/sickleCellUlcerReview';
import { SICKLE_ULCER_MODULE, sickleUlcerReviewHref } from '../procedures/wound/sickleUlcerLink';
import { seriesFromAssessments } from '../woundLink';
import { safeReturnPath } from '../../../wounds/services/returnPath';
import { adult } from './fixtures';
import type { EncounterAnswers } from '../../data/encounterModel';
import type { ProtocolExtra, ReviewPatient, ReviewPhase } from '../types';

const NOW = '2026-12-25T09:00:00Z';
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const f = (k: string) => `sickle_cell_ulcer_review.${k}`;

const answers = (over: EncounterAnswers = {}): EncounterAnswers => ({
  'core.weight_kg': 60, 'core.renal': 'normal', 'core.cardiac': ['none'],
  'core.wound_site': 'Right medial malleolus', 'core.wound_length': 3, 'core.wound_width': 2, 'core.wound_exudate': 'moderate',
  [f('red_flags')]: ['none'], [f('temperature')]: 36.8, [f('allergies')]: 'none', [f('meds_reviewed')]: true,
  [f('side')]: 'right', [f('start_date')]: '2026-11-20', [f('infection')]: 'no', [f('bone')]: 'no',
  [f('pain_rest')]: 3, [f('pain_dressing')]: 5, [f('egfr')]: 110, [f('albuminuria')]: 'none',
  [f('arm_left')]: 120, [f('arm_right')]: 118, [f('ankle_left_dp')]: 126, [f('ankle_right_dp')]: 130,
  [f('g6pd')]: 'normal', [f('usual_hb')]: 8, [f('hb')]: 8,
  ...over,
});

function compute(a: EncounterAnswers, phase: ReviewPhase = 'wound_review', patient: ReviewPatient = adult({ ageYears: 30 }), extra?: ProtocolExtra) {
  const input = {
    module: sickleCellUlcerReview, phase, answers: a, patient, prior: [],
    counselling: emptyCounselling(), pdfPatient: { name: 'Test Patient', hospitalNumber: 'T-1' },
    clinician: { id: 'u1', name: 'Dr Test', role: 'registrar' }, now: NOW, ...(extra ? { protocolExtra: extra } : {}),
  };
  const c = computeReview(input);
  return { c, stored: toStored(input, c, { status: 'draft', version: 1, createdBy: 'u1', createdByName: 'Dr Test' }) };
}
const lines = (c: ReturnType<typeof compute>['c']) => JSON.stringify(c.plan);

describe('Sickle cell leg ulcer review: the module', () => {
  it('is registered for the Wound Review and Follow-up phases, under the id the links use', () => {
    expect(SICKLE_ULCER_MODULE).toBe(SICKLE_ULCER_MODULE_ID);
    expect(getModule(SICKLE_ULCER_MODULE_ID)?.name).toBe('Sickle cell leg ulcer review');
    expect(sickleCellUlcerReview.phases).toEqual(['wound_review', 'follow_up']);
    expect(sickleUlcerReviewHref('p1')).toBe('/patients/p1/procedure-review?module=sickle_cell_ulcer_review&phase=wound_review');
    expect(sickleUlcerReviewHref('a b', 'follow_up')).toBe('/patients/a%20b/procedure-review?module=sickle_cell_ulcer_review&phase=follow_up');
  });

  it("drops the core Hb field (its transfusion flag contradicts the protocol) and reads today's Hb from the record through prefillFrom", () => {
    for (const phase of ['wound_review', 'follow_up'] as const) {
      const ids = composeTemplate(sickleCellUlcerReview, phase).sections.flatMap(s => s.fields.map(x => x.id));
      expect(ids).not.toContain('core.hb');
      expect(ids).not.toContain('core.haemoglobinopathy');
      const hb = composeTemplate(sickleCellUlcerReview, phase).sections.flatMap(s => s.fields).find(x => x.id === f('hb'));
      expect(hb?.prefillFrom).toBe('core.hb');
    }
  });

  it('maps the answers into the engine', () => {
    const i = scuInputFrom({ answers: answers(), patient: adult({ ageYears: 30 }), prior: [] }, {}, NOW);
    expect(i).toMatchObject({ weightKg: 60, heartFailure: 'no', pregnant: 'no', penicillinAllergy: 'no', medicinesReviewed: true });
    expect(i.kidney).toMatchObject({ disease: 'no', egfr: 110 });
    expect(i.ulcer).toMatchObject({ side: 'right', lengthCm: 3, widthCm: 2, areaCm2: null, exudate: 'moderate' });
    expect(i.armPressures).toEqual([120, 118]);
  });

  it('the area is traced when the review is linked to a monitored wound, typed when not', () => {
    const a = answers({ 'core.wound_area': 5.2 });
    expect(scuInputFrom({ answers: a, patient: adult(), prior: [] }, { linkedWoundId: 'w1' }, NOW).ulcer.areaMethod).toBe('traced');
    expect(scuInputFrom({ answers: a, patient: adult(), prior: [] }, {}, NOW).ulcer.areaMethod).toBe('entered');
  });

  it('wound monitor rows become a series: traced when an area was traced, else length × width', () => {
    const s = seriesFromAssessments([
      { assessedAt: '2026-12-01T10:00:00Z', areaCm2: 9.5, lengthCm: 4, widthCm: 3 },
      { assessedAt: '2026-12-08T10:00:00Z', areaCm2: null, lengthCm: 3, widthCm: 3 },
    ] as never);
    expect(s.map(x => x.traced)).toEqual([true, false]);
    const i = scuInputFrom({ answers: answers(), patient: adult(), prior: [] }, { woundSeries: s }, NOW);
    expect(i.series.map(x => [x.method, x.areaCm2])).toEqual([['traced', 9.5], ['lxw', 9]]);
  });

  it("the plan carries the engine's targets once: the core nutrition line is not added", () => {
    const { c } = compute(answers({ 'core.height_cm': 170, 'core.weight_loss': '1' }));
    const text = lines(c);
    expect(text).toContain('Energy 1800–2100 kcal a day; protein 75–90 g a day');
    expect(text).toContain('Fluids 2.4–3.6 L a day (10–14 cups of 250 mL)');
    expect(text).not.toContain('Protein 1.25–1.5 g/kg/day');
  });

  it('a child gets no calculated targets, and the plan says why', () => {
    const { c } = compute(answers(), 'wound_review', adult({ ageYears: 15 }));
    const text = lines(c);
    expect(text).not.toContain('kcal a day');
    expect(text).toMatch(/Under 18/);
  });

  it('a red flag puts a same-day problem first', () => {
    const { c } = compute(answers({ [f('red_flags')]: ['chest'] }));
    expect(lines(c)).toContain('Red flag: same-day action');
  });

  it('flucloxacillin is offered only with infection signs', () => {
    expect(lines(compute(answers()).c)).not.toMatch(/flucloxacillin/);
    expect(lines(compute(answers({ [f('infection')]: 'yes' })).c)).toMatch(/flucloxacillin 500 mg to 1 g/);
  });

  it('the protocol report is computed, stored, and printed in the clinician PDF (not the patient copy)', () => {
    for (const phase of ['wound_review', 'follow_up'] as const) {
      const { c, stored } = compute(answers(), phase);
      expect(c.protocol?.sections[0].title).toMatch(/^1\. Red flags/);
      expect(stored.protocol).toEqual(c.protocol);
      const doc = buildReviewDocument({ module: sickleCellUlcerReview, phase, reading: c.reading, review: stored, protocol: c.protocol, patient: { name: 'Test Patient', hospitalNumber: 'T-1' }, date: new Date(NOW) });
      expect(doc.sections.filter(s => s.kind === 'protocol').length).toBe(c.protocol!.sections.length);
      const patient = buildReviewDocument({ module: sickleCellUlcerReview, phase, reading: c.reading, review: stored, protocol: c.protocol, patient: { name: 'Test Patient', hospitalNumber: 'T-1' }, date: new Date(NOW), audience: 'patient' });
      expect(patient.sections.some(s => s.kind === 'protocol')).toBe(false);
    }
  });

  it('the PDF wraps protocol table cells instead of cutting them short', () => {
    const { c, stored } = compute(answers({ [f('infection')]: 'yes' }));
    const doc = renderReviewDocument(buildReviewDocument({ module: sickleCellUlcerReview, phase: 'wound_review', reading: c.reading, review: stored, protocol: c.protocol, patient: { name: 'Test Patient', hospitalNumber: 'T-1' }, date: new Date(NOW) }));
    const raw = doc.output();
    // Only in the evaluation table (step 4), past where a one-line cell is cut.
    expect(raw).toContain('Deciding leg');
  });

  it('other modules have no protocol report', () => {
    expect(getModule('wound_care_review')?.protocolReport).toBeUndefined();
  });

  it('the voxelotor line is the corrected one', () => {
    const text = lines(compute(answers()).c);
    expect(text).toContain('It was withdrawn worldwide in September 2024 for safety reasons, and the RESOLVE trial in leg ulcers was stopped.');
    expect(text).not.toMatch(/2026 RESOLVE/);
  });
});

describe('the measure-now return path', () => {
  it('accepts only in-app paths', () => {
    expect(safeReturnPath('/patients/p1/procedure-review?encounter=e1')).toBe('/patients/p1/procedure-review?encounter=e1');
    for (const bad of ['//evil.example', 'https://evil.example', '/\\evil', 'javascript:alert(1)', '', null, undefined]) expect(safeReturnPath(bad as never)).toBeNull();
  });
});

describe('entry points', () => {
  it('the patient page has the quick action on the card and on the phone More sheet, after Photo series', () => {
    const src = read('src/domains/patients/pages/PatientDetailsPage.tsx');
    expect(src).toContain('data-testid="quick-sickle-ulcer"');
    expect(src).toContain('data-testid="more-sickle-ulcer"');
    expect(src.indexOf('quick-sickle-ulcer')).toBeGreaterThan(src.indexOf('Photo series'));
  });
  it('the review form offers Measure now and the monitor offers the way back', () => {
    expect(read('src/domains/clinical/components/procedureReview/ProcedureReviewForm.tsx')).toContain('protocol-measure-now');
    expect(read('src/domains/wounds/pages/WoundProgressMonitorPage.tsx')).toContain('wound-monitor-return');
  });
});
