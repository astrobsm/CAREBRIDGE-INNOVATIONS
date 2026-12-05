/**
 * Hand-off from the fitness assessment to the EXISTING meal planner
 * (/nutrition, Meal plans tab). The planner does the food work; this only
 * carries the targets across in the URL. Pure.
 */
import type { MealPlanTargets } from './types';

export interface MealPlanHandoff {
  patientId: string;
  energyKcal: number | null;
  proteinG: number | null;
  fluidMl: number | null;
  indication: MealPlanTargets['indication'];
  restrictions: string[];
}

const mid = (r: { low: number; high: number } | null) => (r ? Math.round((r.low + r.high) / 2) : null);

/** The single figures handed over: the middle of each target range. */
export function mealPlanHandoff(patientId: string, t: MealPlanTargets): MealPlanHandoff {
  return { patientId, energyKcal: mid(t.energyKcal), proteinG: mid(t.proteinG), fluidMl: mid(t.fluidMl), indication: t.indication, restrictions: t.restrictions };
}

export function mealPlanUrl(h: MealPlanHandoff): string {
  const q = new URLSearchParams({ patientId: h.patientId, tab: 'meal-plans', from: 'surgical-fitness', indication: h.indication });
  if (h.energyKcal != null) q.set('kcal', String(h.energyKcal));
  if (h.proteinG != null) q.set('protein', String(h.proteinG));
  if (h.fluidMl != null) q.set('fluid', String(h.fluidMl));
  if (h.restrictions.length) q.set('restrict', h.restrictions.join('|'));
  return `/nutrition?${q.toString()}`;
}

export interface MealPlanPreset { energyKcal: number | null; proteinG: number | null; fluidMl: number | null; indication: string | null; restrictions: string[]; source: string }

/** Read the hand-off back on the planner page; null unless it came from the fitness sheet. */
export function readMealPlanPreset(params: URLSearchParams): MealPlanPreset | null {
  if (params.get('from') !== 'surgical-fitness') return null;
  const n = (k: string, lo: number, hi: number) => { const v = Number(params.get(k)); return params.get(k) != null && Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v) : null; };
  return {
    energyKcal: n('kcal', 200, 6000),
    proteinG: n('protein', 5, 300),
    fluidMl: n('fluid', 100, 6000),
    indication: params.get('indication'),
    restrictions: (params.get('restrict') ?? '').split('|').map(s => s.trim()).filter(Boolean).slice(0, 10),
    source: 'Surgical fitness assessment',
  };
}
