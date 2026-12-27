/**
 * The medicines added for Nigerian practice (owner request 27 Dec 2026):
 * they reach the picker, no id or name is duplicated, and every entry is
 * complete enough for the picker and the prescribing safety check.
 */
import { describe, it, expect } from 'vitest';
import { BNF_DRUG_DATABASE, getDrugById, getDrugCategories } from '../bnfDrugDatabase';
import { NIGERIA_COMMON_DRUGS } from '../bnfDrugDatabaseNigeria';
import { searchFormulary } from '../../domains/clinical/clerkingPlan/manualPlan';

describe('formulary: common medicines in Nigeria', () => {
  it('adds the requested medicines to the picker', () => {
    for (const id of ['dabigatran', 'apixaban', 'rivaroxaban', 'pentoxifylline', 'vitamin_a', 'astyfer', 'neurovite_forte', 'triamcinolone_acetonide']) {
      expect(getDrugById(id), id).toBeDefined();
    }
    expect(NIGERIA_COMMON_DRUGS.length).toBeGreaterThanOrEqual(60);
    expect(BNF_DRUG_DATABASE.length).toBe(130 + NIGERIA_COMMON_DRUGS.length);
    expect(searchFormulary('eliquis').map(d => d.id)).toEqual(['apixaban']);
    expect(searchFormulary('ampiclox').map(d => d.id)).toEqual(['ampicillin_cloxacillin']);
    expect(searchFormulary('', 'Anticoagulants').map(d => d.id)).toEqual(expect.arrayContaining(['rivaroxaban', 'apixaban', 'dabigatran', 'enoxaparin']));
    expect(getDrugCategories()).toContain('Anthelmintics');
  });

  it('no id or generic name appears twice', () => {
    const ids = BNF_DRUG_DATABASE.map(d => d.id);
    expect(ids.filter((x, i) => ids.indexOf(x) !== i)).toEqual([]);
    const names = BNF_DRUG_DATABASE.map(d => d.genericName.toLowerCase());
    expect(names.filter((x, i) => names.indexOf(x) !== i)).toEqual([]);
  });

  it('every new entry has a formulation, an adult dose with frequencies and a maximum', () => {
    for (const d of NIGERIA_COMMON_DRUGS) {
      expect(d.formulations.length, d.id).toBeGreaterThan(0);
      expect(d.dosage.adult.standard, d.id).toBeTruthy();
      expect(d.dosage.adult.frequency.length, d.id).toBeGreaterThan(0);
      expect(d.maxDailyDose, d.id).toBeTruthy();
    }
  });
});
