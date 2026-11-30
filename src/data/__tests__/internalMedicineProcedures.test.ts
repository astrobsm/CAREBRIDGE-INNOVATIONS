import { describe, it, expect } from 'vitest';
import { surgicalProcedures, procedureCategories, procedureMatches } from '../surgicalFees';
import { INTERNAL_MEDICINE_FEE_TIERS, INTERNAL_MEDICINE_GROUPS, INTERNAL_MEDICINE_PROCEDURES } from '../internalMedicineProcedures';

// Specialty audit batch 4a: internal medicine procedures in the fee catalogue.
describe('internal medicine procedures (specialty audit batch 4a)', () => {
  it('join the catalogue under their own category, with unique ids', () => {
    const all = surgicalProcedures.map(p => p.id);
    expect(new Set(all).size).toBe(all.length);
    for (const p of INTERNAL_MEDICINE_PROCEDURES) expect(all).toContain(p.id);
    expect(procedureCategories.map(c => c.id)).toContain('internal_medicine');
    const groups = INTERNAL_MEDICINE_GROUPS.map(g => g.id) as string[];
    for (const p of INTERNAL_MEDICINE_PROCEDURES) {
      expect(p.category).toBe('internal_medicine');
      expect(groups).toContain(p.region);
      expect(p.synonyms?.length, p.id).toBeGreaterThan(0);
    }
  });

  it('every fee is provisional and copied exactly from an existing entry', () => {
    for (const t of Object.values(INTERNAL_MEDICINE_FEE_TIERS)) expect(surgicalProcedures.find(x => x.id === t.mirror)?.name).toBe(t.mirrorName);
    for (const p of INTERNAL_MEDICINE_PROCEDURES) {
      expect(p.feeToConfirm).toBe(true);
      const mirror = surgicalProcedures.find(x => x.id === p.feeMirrors);
      expect(mirror, p.id).toBeDefined();
      expect([p.minFee, p.maxFee, p.defaultFee]).toEqual([mirror!.minFee, mirror!.maxFee, mirror!.defaultFee]);
    }
  });

  it('duplicates nothing already in the catalogue', () => {
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const before = surgicalProcedures.filter(p => p.category !== 'internal_medicine').map(p => norm(p.name));
    for (const p of INTERNAL_MEDICINE_PROCEDURES) expect(before, p.name).not.toContain(norm(p.name));
    expect(INTERNAL_MEDICINE_PROCEDURES.some(p => /^joint aspiration/i.test(p.name))).toBe(false);
  });

  it('is found by the terms clinicians type', () => {
    const find = (q: string) => surgicalProcedures.filter(p => procedureMatches(p, q)).map(p => p.id);
    expect(find('ascitic tap')).toContain('im-abd-001');
    expect(find('LP')).toContain('im-neuro-001');
    expect(find('thoracentesis')).toContain('im-chest-001');
    expect(find('chest drain')).toContain('im-chest-003');
    expect(find('CVC')).toContain('im-acc-001');
    expect(find('EKG')).toContain('im-bed-001');
    expect(find('neb')).toContain('im-bed-003');
    expect(find('BMA')).toContain('im-haem-001');
  });
});
