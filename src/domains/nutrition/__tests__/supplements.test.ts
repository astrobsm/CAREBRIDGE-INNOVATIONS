/**
 * Supplements, blood results and the salt limit (supplements/plan.ts) and
 * how the planner prefill applies them. Fictional patients only.
 */
import { describe, it, expect } from 'vitest';
import { labReadings, supplementPlan, type SupplementInput } from '../supplements/plan';
import { SUPPLEMENT_DOSES, SALT_RULES } from '../data/supplementProtocol';
import { drugRecord } from '../../../data/dosing';
import { medicationCategories } from '../../../data/prescribingCatalogue';
import { buildPlannerPrefill } from '../mealPlan/patientPrefill';
import { resolveRestrictions } from '../planner/restrictions';
import { ACTIVE_PLANNER_CONFIG } from '../planner/config';
import type { RecordLabs } from '../../patient-record/labs';

const NOW = new Date('2026-12-18T10:00:00Z');
const at = '2026-12-17T08:00:00Z';
const base = (over: Partial<SupplementInput> = {}): SupplementInput => ({ ageYears: 70, sex: 'male', conditions: {}, labs: {}, ...over });
const names = (p: ReturnType<typeof supplementPlan>) => p.lines.map(l => l.drug);

describe('the doses come from the dosing library', () => {
  it('every supplement names a library drug, a route it has, and a prescribing category', () => {
    const cats = new Set(medicationCategories.map(c => c.value));
    for (const d of Object.values(SUPPLEMENT_DOSES)) {
      const rec = drugRecord(d.drug);
      expect(rec, d.drug).toBeTruthy();
      expect(rec!.routes.some(r => r.route === d.route), `${d.drug} ${d.route}`).toBe(true);
      expect(cats.has(rec!.categories[0]), `${d.drug} category`).toBe(true);
    }
  });
});

describe('diagnoses → supplements', () => {
  it('pressure sore: vitamin C, zinc and a multivitamin, with doses and the reason', () => {
    const p = supplementPlan(base({ conditions: { wound: true, pressureInjury: true } }));
    expect(names(p)).toEqual(['Vitamin C', 'Zinc Sulphate', 'Multivitamin']);
    expect(p.lines[0]).toMatchObject({ dosage: '500 mg', frequency: '12 hourly', duration: '2 weeks', route: 'oral' });
    expect(p.lines[0].because).toEqual(['pressure sore']);
  });

  it('diabetic foot ulcer and burns; selenium only for burns of 20% or more', () => {
    expect(names(supplementPlan(base({ conditions: { diabeticFoot: true } })))).toContain('Zinc Sulphate');
    expect(names(supplementPlan(base({ conditions: { burns: true, burnsTbsaPercent: 10 } })))).not.toContain('Selenium');
    expect(names(supplementPlan(base({ conditions: { burns: true, burnsTbsaPercent: 25 } })))).toContain('Selenium');
  });

  it('high refeeding risk adds thiamine', () => {
    expect(names(supplementPlan(base({ refeedingLevel: 'high' })))).toEqual(['Vitamin B1 (Thiamine)']);
    expect(names(supplementPlan(base({ refeedingLevel: 'not_high' })))).toEqual([]);
  });

  it('a supplement already prescribed is not suggested again', () => {
    const p = supplementPlan(base({ conditions: { wound: true }, activeDrugs: ['Ascorbic Acid'] }));
    expect(names(p)).not.toContain('Vitamin C');
    expect(p.already).toEqual(['Vitamin C']);
  });

  it('children, pregnancy and breastfeeding: no suggestions (prescribed by hand), the salt limit still applies', () => {
    const child = supplementPlan(base({ ageYears: 10, conditions: { wound: true, heartFailure: true } }));
    expect(child.eligible).toBe(false);
    expect(child.lines).toEqual([]);
    expect(child.salt.sodiumMgMax).toBe(2000);
    expect(supplementPlan(base({ sex: 'female', pregnant: true, conditions: { wound: true } })).lines).toEqual([]);
  });
});

describe('blood results', () => {
  it('eGFR under 30 holds back vitamin C and zinc, asks about CKD and sets the salt limit', () => {
    const p = supplementPlan(base({ conditions: { wound: true }, labs: { creatinine: { value: 400, at } } }));
    expect(p.egfr!.value).toBeLessThan(30);
    expect(names(p)).toEqual(['Multivitamin']);
    expect(p.held.map(h => h.name)).toEqual(['Vitamin C', 'Zinc Sulphate']);
    expect(p.ckdPrompt).toMatch(/tick CKD/);
    expect(p.salt.because).toContain('eGFR under 60');
  });

  it('normal kidneys: no CKD prompt, nothing held', () => {
    const p = supplementPlan(base({ conditions: { wound: true }, labs: { creatinine: { value: 80, at } } }));
    expect(p.egfr!.value).toBeGreaterThan(60);
    expect(p.held).toEqual([]);
    expect(p.ckdPrompt).toBeNull();
  });

  it('low Hb adds iron and folic acid and favours iron-rich foods; very low Hb warns', () => {
    const p = supplementPlan(base({ labs: { hb: { value: 9.5, at } } }));
    expect(names(p)).toEqual(['Ferrous Sulphate', 'Folic Acid']);
    expect(p.preferFoods).toContain('liver-stewed');
    expect(supplementPlan(base({ sex: 'female', labs: { hb: { value: 12.4, at } } })).lines).toEqual([]);
    expect(supplementPlan(base({ labs: { hb: { value: 6.5, at } } })).warnings.join(' ')).toMatch(/severe anaemia/);
  });

  it('low magnesium suggests magnesium sulphate unless the kidneys are failing', () => {
    expect(names(supplementPlan(base({ labs: { magnesium: { value: 0.5, at } } })))).toEqual(['Magnesium Sulphate']);
    const failing = supplementPlan(base({ labs: { magnesium: { value: 0.5, at }, creatinine: { value: 500, at } } }));
    expect(failing.held.map(h => h.name)).toEqual(['Magnesium Sulphate']);
  });

  it('high potassium sets a potassium limit; low and high sodium warn by the salt limit', () => {
    const p = supplementPlan(base({ labs: { k: { value: 6.1, at } } }));
    expect(p.potassiumLimitMg).toBe(ACTIVE_PLANNER_CONFIG.ckdDefaults.value.potassiumMgMax);
    expect(p.warnings.join(' ')).toMatch(/Potassium above 5.5/);
    expect(supplementPlan(base({ labs: { na: { value: 129, at } } })).salt.warnings[0]).toMatch(/low/);
    expect(supplementPlan(base({ labs: { na: { value: 150, at } } })).salt.warnings[0]).toMatch(/high/);
  });

  it('results older than their recency window are not used', () => {
    const labs = { k: { value: 6.2, at: '2026-11-01T08:00:00Z', unit: 'mmol/L' }, hb: { value: 9, at: '2026-12-10T08:00:00Z', unit: 'g/dL' } } as unknown as RecordLabs;
    const r = labReadings(labs, NOW);
    expect(r.k).toBeUndefined();
    expect(r.hb?.value).toBe(9);
  });
});

describe('salt limit', () => {
  it('heart failure, CKD, high blood pressure, cirrhosis and oedema set 2,000 mg sodium (5 g salt)', () => {
    for (const k of ['heartFailure', 'ckd', 'hypertension', 'cirrhosis', 'oedema'] as const) {
      const s = supplementPlan(base({ conditions: { [k]: true } })).salt;
      expect(s, k).toMatchObject({ sodiumMgMax: SALT_RULES.sodiumMgMax, saltG: 5 });
    }
    expect(supplementPlan(base({ conditions: { wound: true } })).salt.sodiumMgMax).toBeNull();
  });
});

describe('planner prefill', () => {
  it('"Bed sores" and high blood pressure on the record: pressure sore, salt limit; high K: potassium limit; low Hb: iron-rich foods', () => {
    const labs = {
      k: { value: 5.9, at: '2026-12-17T08:00:00Z', unit: 'mmol/L' },
      hb: { value: 9.8, at: '2026-12-17T08:00:00Z', unit: 'g/dL' },
    } as unknown as RecordLabs;
    const pre = buildPlannerPrefill({
      now: NOW, patient: { id: 'p1', dateOfBirth: '1950-01-01', gender: 'male', chronicConditions: ['Hypertension'] },
      problems: [{ label: 'Bed sores', status: 'active' }], labs,
    });
    expect(pre.conditions).toMatchObject({ pressureInjury: true, wound: true, hypertension: true });
    expect(pre.restrictions.sodiumMgMax).toBe(2000);
    expect(pre.restrictions.potassiumMgMax).toBe(ACTIVE_PLANNER_CONFIG.ckdDefaults.value.potassiumMgMax);
    expect(pre.restrictions.prefer).toContain('liver-stewed');
    expect(pre.sources.map(s => s.field)).toEqual(expect.arrayContaining(['Salt limit', 'Potassium limit']));
    // The planner uses the potassium limit without CKD.
    expect(resolveRestrictions(pre.restrictions, ACTIVE_PLANNER_CONFIG).potassiumMgMax).toBe(ACTIVE_PLANNER_CONFIG.ckdDefaults.value.potassiumMgMax);
  });

  it('lymphoedema is not oedema; "no hypertension" is not hypertension', () => {
    const pre = buildPlannerPrefill({ now: NOW, patient: { id: 'p2', dateOfBirth: '1960-01-01', gender: 'female', chronicConditions: ['Lymphoedema of the left leg', 'No hypertension'] } });
    expect(pre.conditions.oedema).toBe(false);
    expect(pre.conditions.hypertension).toBe(false);
    expect(pre.restrictions.sodiumMgMax).toBeUndefined();
  });
});

describe('sickle cell disease', () => {
  const lowHb = { hb: { value: 7.8, at } };
  it('folic acid long term; a low Hb adds no iron, no second folic acid, no iron-rich foods', () => {
    const p = supplementPlan(base({ ageYears: 24, conditions: { sickleCell: true }, labs: lowHb }));
    expect(names(p)).toEqual(['Folic Acid']);
    expect(p.lines[0]).toMatchObject({ dosage: '5 mg', frequency: 'Once daily', duration: '3 months' });
    expect(p.preferFoods).toEqual([]);
    expect(p.advice.map(a => a.key)).toEqual(['sickleCell']);
    expect(p.advice[0].lines.join(' ')).toMatch(/steady-state/);
  });
  it('folic acid already prescribed is not suggested again', () => {
    const p = supplementPlan(base({ ageYears: 24, conditions: { sickleCell: true }, activeDrugs: ['Folic Acid'] }));
    expect(p.lines).toEqual([]);
    expect(p.already).toEqual(['Folic Acid']);
  });
  it('without sickle cell disease the same Hb adds iron and folic acid', () => {
    expect(names(supplementPlan(base({ ageYears: 24, labs: lowHb })))).toEqual(['Ferrous Sulphate', 'Folic Acid']);
  });
});

describe('cancer', () => {
  it('a wound in cancer: high-dose vitamin C and zinc held, the multivitamin stays, and the advice shows', () => {
    const p = supplementPlan(base({ conditions: { wound: true, malignancy: true } }));
    expect(names(p)).toEqual(['Multivitamin']);
    expect(p.held.map(h => h.name)).toEqual(['Vitamin C', 'Zinc Sulphate']);
    expect(p.advice[0]).toMatchObject({ key: 'malignancy', title: 'Cancer' });
    expect(p.advice[0].lines.join(' ')).toMatch(/1\.2 g per kg/);
  });
  it('large burns in cancer: selenium held too; thiamine for refeeding still given', () => {
    const p = supplementPlan(base({ conditions: { burns: true, burnsTbsaPercent: 30, malignancy: true }, refeedingLevel: 'high' }));
    expect(names(p)).toEqual(['Multivitamin', 'Vitamin B1 (Thiamine)']);
    expect(p.held.map(h => h.name)).toContain('Selenium');
  });
  it('a low Hb in cancer: iron is suggested with the ferritin check', () => {
    const p = supplementPlan(base({ conditions: { malignancy: true }, labs: { hb: { value: 10, at } } }));
    expect(names(p)).toContain('Ferrous Sulphate');
    expect(p.warnings.join(' ')).toMatch(/ferritin and transferrin/);
  });
});

describe('prefill finds sickle cell disease and cancer', () => {
  const pre = (chronicConditions: string[]) => buildPlannerPrefill({ now: NOW, patient: { id: 'p3', dateOfBirth: '1995-01-01', gender: 'female', chronicConditions } }).conditions;
  it.each([['Sickle cell anaemia', true], ['HbSS', true], ['SCD in steady state', true], ['Sickle cell trait', false], ['HbAS', false]])('%s → sickle cell %s', (t, want) => {
    expect(pre([t as string]).sickleCell).toBe(want);
  });
  it.each([['Ca breast', true], ['Carcinoma of the cervix', true], ["Marjolin's ulcer", true], ['Non-Hodgkin lymphoma', true], ['Non-malignant ulcer', false], ['Benign prostatic hyperplasia', false]])('%s → cancer %s', (t, want) => {
    expect(pre([t as string]).malignancy).toBe(want);
  });
});
