/**
 * Weight and height from the tape (MUAC, knee height, medial tibial length)
 * for the meal planner, when the patient cannot be weighed or stood.
 * Fictional patients only.
 */
import { describe, it, expect } from 'vitest';
import { estimateBody } from '../mealPlan/bodyEstimate';
import { resolveHeight, weightFromAnthropometry } from '../engine/anthropometry';
import { buildPlannerPrefill } from '../mealPlan/patientPrefill';
import type { NutritionPatient } from '../engine/types';

const man: NutritionPatient = { ageYears: 40, sex: 'male' } as NutritionPatient;

describe('estimateBody', () => {
  it('knee height + MUAC give the Ross weight and the knee-height stature, both marked estimated', () => {
    const b = estimateBody(man, { muacCm: 28, kneeHeightCm: 54 });
    const ross = weightFromAnthropometry({ ageYears: 40, sex: 'male', kneeHeightCm: 54, muacCm: 28 });
    expect(ross.status).toBe('computed');
    expect(b.weight?.value).toBe(ross.value);
    expect(b.patch?.weightKg).toBe(ross.value);
    expect(b.patch?.weightSource).toBe('estimated');
    expect(b.patch?.heightSource).toBe('estimated');
    expect(b.patch?.heightCm).toBe(resolveHeight({ ageYears: 40, sex: 'male', kneeHeightCm: 54 }).value);
    expect(b.weightNote).toBeNull();
  });

  it('tibial length alone gives a height, and says MUAC alone cannot give a weight', () => {
    const b = estimateBody(man, { muacCm: 28, tibialLengthCm: 40 });
    const h = resolveHeight({ ageYears: 40, sex: 'male', tibialLengthCm: 40 });
    expect(h.status).toBe('computed');
    expect(b.patch).toEqual({ heightCm: h.value, heightSource: 'estimated' });
    expect(b.weight).toBeNull();
    expect(b.weightNote).toMatch(/MUAC alone cannot give a weight/);
  });

  it('never overwrites a measured weight or height', () => {
    const b = estimateBody({ ...man, weightKg: 68, heightCm: 175 }, { muacCm: 28, kneeHeightCm: 54, tibialLengthCm: 40 });
    expect(b.patch).toBeNull();
    expect(b.weight).toBeNull();
  });

  it('replaces an earlier estimate when the tape changes', () => {
    const first = estimateBody(man, { muacCm: 28, kneeHeightCm: 54 });
    const p = { ...man, ...first.patch };
    const second = estimateBody(p, { muacCm: 30, kneeHeightCm: 54 });
    expect(second.patch?.weightKg).toBeGreaterThan(first.patch!.weightKg!);
    expect(second.patch?.heightCm).toBeUndefined();
  });

  it('nothing entered: no patch, and the note asks for a weight or the tape', () => {
    const b = estimateBody(man, {});
    expect(b.patch).toBeNull();
    expect(b.weightNote).toMatch(/weigh the patient/);
  });
});

describe('meal-plan prefill uses the last assessment estimate when the record has none', () => {
  const engine = { input: { context: { setting: 'ward' } }, result: {
    status: 'ok',
    weight: { status: 'computed', value: 61.4, method: 'Ross knee height + MUAC' },
    height: { status: 'computed', value: 171.2, method: 'Salawu tibial length' },
  } };
  const base = { now: new Date('2026-12-20T10:00:00Z'), patient: { id: 'p-test', dateOfBirth: '1986-05-01', gender: 'male' } };

  it('no vitals: weight and height come from the assessment, marked estimated', () => {
    const pre = buildPlannerPrefill({ ...base, assessments: [{ id: 'a1', assessedAt: '2026-12-19T10:00:00Z', engine: engine as never }] });
    expect(pre.patient.weightKg).toBe(61.4);
    expect(pre.patient.weightSource).toBe('estimated');
    expect(pre.patient.heightCm).toBe(171.2);
    expect(pre.patient.heightSource).toBe('estimated');
    expect(pre.sources.some(s => s.field === 'Weight' && /estimated/.test(s.value))).toBe(true);
  });

  it('vitals on record win over the estimate', () => {
    const pre = buildPlannerPrefill({ ...base, assessments: [{ id: 'a1', assessedAt: '2026-12-19T10:00:00Z', engine: engine as never }],
      vitals: [{ id: 'v1', patientId: 'p-test', recordedAt: '2026-12-20T08:00:00Z', weight: 68, height: 175 } as never] });
    expect(pre.patient.weightKg).toBe(68);
    expect(pre.patient.heightCm).toBe(175);
  });
});
