/** Test fixtures: a healthy adult and helpers to change one thing at a time. */
import type { FitnessInputs, LabKey, ProcedurePlan } from '../types';

export const NOW = '2026-12-05T09:00:00.000Z';
export const daysAgo = (d: number) => new Date(Date.parse(NOW) - d * 86_400_000).toISOString();
export const years = (y: number) => Math.round(y * 365.25);

export function proc(p: Partial<ProcedurePlan> = {}): ProcedurePlan {
  return { name: 'Excision of lipoma, back', grade: 'intermediate', cvRisk: 'low', bleedingRisk: 'low_moderate', urgency: 'elective', anaesthesia: 'general', ...p };
}

export function base(over: Partial<FitnessInputs> = {}): FitnessInputs {
  return {
    now: NOW,
    patient: { ageDays: years(40), sex: 'male', weightKg: { value: 75, source: 'record', at: daysAgo(3) }, heightCm: { value: 175, source: 'record', at: daysAgo(3) } },
    procedure: proc(),
    labs: {
      hb: { value: 14, source: 'record', at: daysAgo(3) },
      plt: { value: 250, source: 'record', at: daysAgo(3) },
      creatinine: { value: 80, source: 'record', at: daysAgo(3) },
      na: { value: 139, source: 'record', at: daysAgo(3) },
      k: { value: 4.2, source: 'record', at: daysAgo(3) },
    },
    vitals: { sbp: { value: 124, source: 'record', at: daysAgo(0) }, dbp: { value: 78, source: 'record', at: daysAgo(0) }, hr: { value: 72, source: 'record', at: daysAgo(0) }, spo2: { value: 98, source: 'record', at: daysAgo(0) } },
    conditions: {},
    medications: [],
    allergies: [],
    diagnoses: [],
    functional: { metsAtLeast4: true },
    cardiac: {},
    bleeding: {},
    stopBang: {},
    sickle: {},
    hiv: {},
    nutrition: {},
    foot: {},
    capriniExtras: {},
    ...over,
  };
}

export function withLabs(i: FitnessInputs, labs: Partial<Record<LabKey, number>>, ago = 1, units: Partial<Record<LabKey, string>> = {}): FitnessInputs {
  const out = { ...i, labs: { ...i.labs } };
  for (const [k, v] of Object.entries(labs) as [LabKey, number][]) out.labs[k] = { value: v, unit: units[k], source: 'record', at: daysAgo(ago) };
  return out;
}

export const has = (...ids: string[]) => Object.fromEntries(ids.map(id => [id, { present: true, source: 'record' as const }]));
export const meds = (...names: string[]) => names.map(name => ({ name, source: 'record' as const }));
