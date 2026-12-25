/**
 * The sickle cell calculator's leg ulcer part: the old wound-healing protocol
 * is replaced by a summary from the practice's leg ulcer engine, and the
 * chronic wound clerking plan points to the full review. Fictional values.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { computeSickle, SICKLE_ULCER_SUMMARY_HEADER, woundSections, type SickleHubInput } from '../../engine/hub/sickleCell';
import { buildRulesPlan } from '../../../clinical/clerkingPlan/rulesPlan';
import { clerking, complaint } from '../../../clinical/clerkingPlan/__tests__/fixtures';

const sc: SickleHubInput = {
  weight: '60', age: '24', hbLevel: '7.5', hbS: '', reticulocyteCount: '', crisisType: 'vaso-occlusive', painScore: 7,
  hasFever: false, hasACS: false, hasStroke: false, hasPriapism: false, hasSplenic: false, hasAplastic: false,
  onHydroxyurea: false, currentHUDose: '', transfusionHistory: 'none',
  wound: { hasWound: true, woundType: 'leg_ulcer', woundLocation: 'medial_malleolus', woundDuration: '4', woundSize: '6', currentTreatment: '', zincLevel: '', albuminLevel: '', nutritionStatus: 'adequate' },
};
const text = (i: SickleHubInput) => computeSickle(i).result!.woundHealingRecommendations!.join('\n');

describe('calculator leg ulcer summary', () => {
  it('replaces the old protocol: none of its contradicting lines remain', () => {
    const t = text(sc);
    expect(t.startsWith(SICKLE_ULCER_SUMMARY_HEADER)).toBe(true);
    expect(t).not.toMatch(/SICKLE CELL WOUND HEALING PROTOCOL|1\.5-2g protein|220mg zinc|<30% reduction/);
  });
  it('shows the area with its method and the good-odds note', () => {
    const t = text(sc);
    expect(t).toMatch(/Area 6 cm² \(area typed in \(method not recorded\)\)/);
    expect(t).toMatch(/under 8 cm², under 9 weeks old/);
  });
  it('red flags from the crisis answers', () => {
    expect(text(sc)).toMatch(/None from this assessment/);
    expect(text({ ...sc, hasFever: true })).toMatch(/-- Red flags \(same-day action\) --\n.+/);
    expect(text({ ...sc, hasFever: true })).not.toMatch(/None from this assessment/);
    expect(text({ ...sc, crisisType: 'acs' })).not.toMatch(/None from this assessment/);
  });
  it('no compression and no fluid target without ABPI and kidney / heart answers', () => {
    const t = text(sc);
    expect(t).toMatch(/ABPI not measured: do not recommend strong compression/);
    expect(t).not.toMatch(/cups of 250 mL/);
    expect(t).toMatch(/Energy: 60 kg × 30–35 kcal\/kg = 1800–2100 kcal/);
    expect(t).toMatch(/Protein: no raised target until kidney function is known/);
  });
  it('a child gets no calculated targets', () => {
    expect(text({ ...sc, age: '14' })).not.toMatch(/kcal\/kg/);
  });
  it('low albumin is named; normal is not', () => {
    expect(text({ ...sc, wound: { ...sc.wound, albuminLevel: '28', albuminUnit: 'g/L' } })).toMatch(/Serum albumin: 2\.8 g\/dL \(low\)/);
    expect(text({ ...sc, wound: { ...sc.wound, albuminLevel: '4', albuminUnit: 'g/dL' } })).not.toMatch(/Low albumin/);
  });
  it('the report sections skip the header and keep the headings', () => {
    const s = woundSections(computeSickle(sc).result!.woundHealingRecommendations!);
    expect(s.map(x => x.title)).toEqual(expect.arrayContaining(['Leg ulcer — Red flags (same-day action)', 'Leg ulcer — Ulcer size', 'Leg ulcer — Compression', 'Leg ulcer — Full protocol']));
    expect(JSON.stringify(s)).not.toContain(SICKLE_ULCER_SUMMARY_HEADER);
  });
  it('no wound: no summary', () => {
    expect(computeSickle({ ...sc, wound: { ...sc.wound, hasWound: false } }).result!.woundHealingRecommendations).toEqual([]);
  });
  it('the calculator page offers the full review for the chosen patient', () => {
    const src = readFileSync(join(process.cwd(), 'src/domains/calculators/pages/calculators/SickleCellCalculator.tsx'), 'utf8');
    expect(src).toContain('sickleUlcerReviewHref(patientId)');
    expect(readFileSync(join(process.cwd(), 'src/domains/calculators/pages/ClinicalCalculatorsPage.tsx'), 'utf8')).toContain('<SickleCellCalculator patientInfo={patientInfo} patientId={selectedPatientId} />');
  });
});

describe('chronic wound clerking: cause sickle cell', () => {
  const plan = (answers: Record<string, string | number | string[]>) =>
    buildRulesPlan({ data: clerking({ complaints: [complaint('chronic_ulcer', 'Chronic ulcer', answers)], vitals: { weight: 60 } }), ctx: { ageYears: 30, sex: 'Male' } });
  const line = (p: ReturnType<typeof buildRulesPlan>, id: string) => p.lines.find(l => l.id === id);
  it('points to the Sickle cell leg ulcer review', () => {
    expect(line(plan({ cw_cause: 'Sickle cell' }), 'proc:cw_sickle')?.procedureReviewModuleId).toBe('sickle_cell_ulcer_review');
    expect(line(plan({ cw_cause: 'Venous' }), 'proc:cw_sickle')).toBeUndefined();
  });
  it('compression follows the same ABPI gates as the protocol', () => {
    expect(line(plan({ cw_cause: 'Sickle cell' }), 'proc:cw_compression')?.text).toMatch(/ONLY after ABPI is measured/);
    expect(line(plan({ cw_cause: 'Sickle cell', cw_ex_abpi: 0.9 }), 'proc:cw_compression')?.text).toMatch(/Full compression/);
    expect(line(plan({ cw_cause: 'Sickle cell', cw_ex_abpi: 0.6 }), 'proc:cw_compression')?.text).toMatch(/Reduced.*specialist supervision/);
    expect(line(plan({ cw_cause: 'Sickle cell', cw_ex_abpi: 0.4 }), 'proc:cw_compression')).toBeUndefined();
  });
});
