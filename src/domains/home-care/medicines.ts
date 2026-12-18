/**
 * Medicines in the home care plan: the copy of a prescription line a medicine
 * task keeps, and why a medicine needs review. Pure.
 */
import { categoryOfDrug } from '../../data/prescribingCatalogue';
import type { RxLine } from '../medications/lines';
import { courseState, isAntibiotic, type CareTask, type TaskRx } from './careTasks';

export function rxOf(l: RxLine): TaskRx {
  const m = l.med;
  const category = m.category || categoryOfDrug(m.name);
  return {
    key: l.key, prescriptionId: l.prescription.id, name: m.name, dosage: m.dosage ?? '', route: String(m.route ?? ''), frequency: m.frequency ?? '',
    ...(m.duration ? { duration: m.duration } : {}), ...(m.instructions ? { instructions: m.instructions } : {}),
    ...(category ? { category } : {}),
    startedAt: l.startedAt.toISOString(),
  };
}

export type MedFlag = 'ended' | 'ending' | 'stopped' | null;

/** Why a medicine needs review: its prescription stopped, or an antibiotic course ends within a day or has ended. */
export function medicineFlag(t: CareTask, activeKeys: Set<string> | null, now: Date): MedFlag {
  if (activeKeys && t.rx && !activeKeys.has(t.rx.key)) return 'stopped';
  const c = courseState(t, now);
  if (!c || !isAntibiotic(t)) return null;
  if (c.ended) return 'ended';
  if (c.daysLeft <= 1) return 'ending';
  return null;
}

export const MED_FLAG_TEXT: Record<Exclude<MedFlag, null>, string> = {
  stopped: 'prescription stopped: remove from the plan',
  ended: 'antibiotic course ended: review',
  ending: 'antibiotic course ends within a day: review',
};
