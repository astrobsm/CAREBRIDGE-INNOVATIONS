import { describe, it, expect } from 'vitest';
import { requestTestsFor, catalogEntry } from '../fieldRequests';
import { LAB_META } from '../../surgery/fitness/context';
import { applyOverrides, type FitnessOverrides } from '../../surgery/fitness/inputs';
import { collectRequested, withStatus } from '../fieldStatus';

const codes = (id: string, label: string) => requestTestsFor({ id, label, kind: 'number' })?.map(t => t.code) ?? null;

describe('stage 3a: fitness sheet and transfusion request fields', () => {
  it('maps the fitness results the rules alone would miss', () => {
    expect(codes('fitness.wbc', 'White cells')).toEqual(['wbc']);
    expect(codes('fitness.hbsPercent', 'HbS')).toEqual(['hb_genotype']);
    expect(codes('fitness.pt', 'Prothrombin time')).toEqual(['pt']);
    expect(codes('fitness.fibrinogen', 'Fibrinogen')).toEqual(['fibrinogen']);
    expect(codes('fitness.hb', 'Haemoglobin')).toEqual(['hb']);
    expect(codes('fitness.creatinine', 'Creatinine')).toEqual(['creatinine']);
    expect(codes('fitness.k', 'Potassium')).toEqual(['electrolytes']);
  });

  it('never requests a control value', () => {
    expect(codes('fitness.ptControl', 'PT control')).toBeNull();
    expect(codes('fitness.apttControl', 'APTT control')).toBeNull();
  });

  it('every fitness result that offers Request names a real catalogue test', () => {
    for (const [k, m] of Object.entries(LAB_META)) {
      for (const c of codes(`fitness.${k}`, m.label) ?? []) expect(catalogEntry(c), `${k} -> ${c}`).toBeTruthy();
    }
  });

  it('offers an HbA1c request on the guided history glycaemic control', () => {
    expect(requestTestsFor({ id: 'glycaemic_control', label: 'Glycaemic control', kind: 'select', options: ['Good', 'Not known'] })?.map(t => t.code)).toEqual(['hba1c']);
  });

  it('maps the transfusion request lab boxes', () => {
    expect(codes('transfusion.hb', 'Haemoglobin')).toEqual(['hb']);
    expect(codes('transfusion.platelets', 'Platelets')).toEqual(['platelets']);
    expect(codes('transfusion.inr', 'INR')).toEqual(['inr']);
  });

  it('fitness marks are collected but never read by the engine as a value', () => {
    const fieldStatus = withStatus({} as Record<string, string>, 'fitness.albumin', { kind: 'req', codes: ['albumin'] });
    const o: FitnessOverrides = { fieldStatus };
    expect(collectRequested(o.fieldStatus).map(r => r.code)).toEqual(['albumin']);
    // applyOverrides ignores the marks: no lab appears from a mark.
    const base = { labs: {}, vitals: {}, conditions: {}, medications: [], patient: {}, procedure: {}, functional: {}, cardiac: {},
      bleeding: {}, stopBang: {}, sickle: {}, hiv: {}, nutrition: {}, foot: {}, capriniExtras: {} } as unknown as Parameters<typeof applyOverrides>[0];
    expect(applyOverrides(base, o).labs).toEqual({});
  });
});
