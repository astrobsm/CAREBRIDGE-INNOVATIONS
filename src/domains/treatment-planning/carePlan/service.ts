/**
 * Saving a plan's sections and the "done" ticks. Each write re-reads the plan
 * row first and changes only what it means to (a tick merges onto the latest
 * sections, so a tick on one device does not undo an edit made on another),
 * then syncs the row like every other plan write.
 */
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../../database';
import { syncRecord } from '../../../services/cloudSyncService';
import type { TreatmentPlan } from '../../../types';
import { dayOf } from './frequency';
import { carePlanProblems, trimDone } from './validate';
import type { CarePlan, PlanDone } from './types';

export const newLineId = (): string => uuidv4();

async function write(planId: string, change: (cp: CarePlan | undefined) => CarePlan): Promise<CarePlan> {
  const plan = await db.treatmentPlans.get(planId) as TreatmentPlan | undefined;
  if (!plan) throw new Error('Treatment plan not found');
  const next = trimDone(change(plan.carePlan), dayOf(new Date()));
  const updatedAt = new Date();
  await db.treatmentPlans.update(planId, { carePlan: next, updatedAt });
  try { await syncRecord('treatmentPlans', { ...plan, carePlan: next, updatedAt } as any); } catch { /* offline: pushed later */ }
  return next;
}

/** Replace the sections (the edit sheet). The ticks already on the row are kept. */
export async function saveCarePlan(planId: string, cp: CarePlan): Promise<CarePlan> {
  const problems = carePlanProblems(cp);
  if (problems.length) throw new Error(problems[0]);
  return write(planId, cur => ({ ...cp, done: cur?.done ?? cp.done }));
}

/** Tick a line done for a day (adds one tick: several-times-a-day lines take several). */
export async function tickDone(planId: string, line: string, day: string, by: { id?: string; name?: string }): Promise<CarePlan> {
  return write(planId, cur => {
    if (!cur) throw new Error('This plan has no sections');
    const tick: PlanDone = { line, day, at: new Date().toISOString(), by: by.id, byName: by.name };
    return { ...cur, done: [...cur.done, tick] };
  });
}

/** Undo the latest tick of a line on a day. */
export async function untickDone(planId: string, line: string, day: string): Promise<CarePlan> {
  return write(planId, cur => {
    if (!cur) throw new Error('This plan has no sections');
    const mine = cur.done.filter(d => d.line === line && d.day === day).sort((a, b) => b.at.localeCompare(a.at))[0];
    return mine ? { ...cur, done: cur.done.filter(d => d !== mine) } : cur;
  });
}
