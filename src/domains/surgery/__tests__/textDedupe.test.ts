/**
 * The consent and the patient pack merge a module's ConsentSpec (primary) with
 * the education records (secondary): nothing may be said twice, nothing may
 * read "also —", and patient text is in British spelling.
 */
import { describe, it, expect } from 'vitest';
import { britishSpelling, dedupeNear, mergeRiskLines, nearDuplicate, sameRisk, stripLead } from '../utils/textDedupe';
import { buildConsentDraft } from '../../clinical/procedureReview/consent';
import { getModule } from '../../clinical/procedureReview/registry';
import { contextFor } from '../../clinical/procedureReview/__tests__/fixtures';
import { buildPackageTemplate } from '../preop/buildPackage';
import { newPackage } from '../preop/packageOps';
import { buildPatientPack } from '../../patient-pack/patientPack';
import { buildBeforeSurgery } from '../../patient-pack/beforeSurgery';
import { getProcedureEducation } from '../../../data/patientEducation';
import { inputFor, surgeryFor } from '../preop/__tests__/fixtures';

const MODULES = ['skin_graft', 'skin_tumour_excision', 'tendon_repair'];
const AMERICAN = /minimiz|hospitaliz|\bhematoma|\banesthe|\bcolor\b|\bedema\b|\btumor\b|\bpediatric|optimiz|immobiliz/i;

/** Every pair of near-duplicate lines in a list. */
function pairs(lines: string[], same: (a: string, b: string) => boolean = (a, b) => nearDuplicate(stripLead(a), stripLead(b))): string[] {
  const out: string[] = [];
  lines.forEach((a, i) => lines.slice(i + 1).forEach(b => { if (same(a, b)) out.push(`${a}  <>  ${b}`); }));
  return out;
}

describe('text helpers', () => {
  it('British spelling for education-record text', () => {
    expect(britishSpelling('Minimize hospitalization time')).toBe('Minimise hospitalisation time');
    expect(britishSpelling('Hematoma, color change, anesthesia')).toBe('Haematoma, colour change, anaesthesia');
    expect(britishSpelling('Size of the wound; seize; organized')).toBe('Size of the wound; seize; organised');
  });

  it('the reported near duplicates are caught; different points are not', () => {
    expect(nearDuplicate('Reduce the risk of infection and of tight scarring', 'Reduce infection risk')).toBe(true);
    expect(nearDuplicate('Close the wound with your own skin so it heals faster', 'Accelerate wound healing')).toBe(true);
    expect(sameRisk('Donor Site Problems: Pain, infection', 'Donor-site problems: Pain, slow healing')).toBe(true);
    expect(sameRisk('Graft Failure: may not take', 'Graft failure: part or all of the graft')).toBe(true);
    expect(nearDuplicate('Remove infected or non-viable tissue', 'Protect deeper structures and restore function')).toBe(false);
    expect(sameRisk('Graft failure: x', 'Contracture: y')).toBe(false);
    expect(dedupeNear(['Reduce the risk of infection', 'Reduce infection risk', 'Provide immediate wound coverage'])).toHaveLength(2);
  });

  it('keeps the primary wording and carries the frequency across', () => {
    expect(mergeRiskLines(['Graft failure: part may not take'], ['Graft Failure: graft may not take (about 5-20%)']))
      .toEqual(['Graft failure: part may not take (about 5-20%)']);
    expect(mergeRiskLines(['Graft failure: x (about 10%)'], ['Graft failure: y (about 5-20%)'])).toEqual(['Graft failure: x (about 10%)']);
  });
});

describe.each(MODULES)('%s: no near-duplicate lines', id => {
  const module = getModule(id)!;
  const draft = buildConsentDraft(contextFor(module, 'pre_op', {}), [], { patient: { name: 'Test', hospitalNumber: '1' } as never })!;

  it('in the consent (benefits, risks, alternatives, every list)', () => {
    expect(draft).toBeTruthy();
    for (const s of draft.sections) {
      const lines = s.bullets ?? [];
      const isRisks = s.title === 'Risks and possible complications';
      // Risks: the procedure's named risks ('Name: description'); the general
      // risks every operation carries are stated once each by kind (mergeRisks).
      expect(pairs(isRisks ? lines.filter(l => l.includes(':')) : lines, isRisks ? sameRisk : undefined), `${id} / ${s.title}`).toEqual([]);
      for (const l of lines) {
        expect(l).not.toMatch(/also —|also -/);
        expect(l, `${id} / ${s.title}`).not.toMatch(AMERICAN);
      }
    }
  });

  it('in the pre-op package counselling and the patient pre-op pack', () => {
    const t = buildPackageTemplate(inputFor({ module, surgery: surgeryFor({ procedureName: module.name }) }));
    const counselling = t.sections.find(s => s.id === 'preop_counselling')!.items.map(i => i.text);
    expect(pairs(counselling), `${id} counselling`).toEqual([]);
    for (const l of counselling) expect(l).not.toMatch(AMERICAN);
    const pkg = newPackage(t, { kind: 'workflow' }, { id: 'u1' }, '2026-11-29T09:00:00Z');
    const d = buildPatientPack({
      surgery: surgeryFor({ procedureName: module.name, preopPackage: pkg }), patient: { name: 'Ada Obi', hospitalNumber: 'H-1' },
      review: null, education: getProcedureEducation(module.catalog.educationId ?? '') ?? null, bom: null,
      before: buildBeforeSurgery({ anaesthesiaType: 'general', medicines: [] }), appointments: [], now: new Date('2026-11-29T09:00:00'),
    });
    for (const s of d.sections) {
      if (s.kind === 'follow_up' || /cost/i.test(s.title)) continue;
      expect(pairs(s.bullets ?? []), `${id} pack / ${s.title}`).toEqual([]);
      for (const l of s.bullets ?? []) expect(l, `${id} pack / ${s.title}`).not.toMatch(AMERICAN);
    }
  });
});
