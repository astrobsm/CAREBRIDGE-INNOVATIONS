/**
 * The home care giver's daily chart: one tap puts every chart the giver keeps
 * into the family's tasks, so their link records all of it. Pure.
 *
 *   vital signs, each prescribed medicine (from the active prescriptions),
 *   meals and quantities (feeding chart), fluid intake and output,
 *   repositioning, and nappy (continence) changes.
 *
 * Only what is missing is added; tasks already in the plan, and medicines a
 * team member gives, are left as they are. HIV medicines are never added (the
 * family link leaves them off; the plan decides who gives them).
 */
import type { RxLine } from '../../medications/lines';
import { CARE_TASK_LABEL, type CareTaskKind } from '../careTaskProtocol';
import { FAMILY, SELF, isHivMedicine, newCareTask, newMedicineTask, type CareTask } from '../careTasks';
import { rxOf } from '../medicines';

/** The charts on the daily chart, in the order the giver sees them. */
export const DAILY_CHART_KINDS: readonly CareTaskKind[] = ['vitals', 'feeding', 'fluids', 'reposition', 'continence'];

const homeSide = (t: CareTask) => t.doneBy === FAMILY || t.doneBy === SELF;

export interface DailyChartPlan {
  tasks: CareTask[];
  /** What was added, for the confirmation ("Vital signs", "Medicine: Paracetamol"). */
  added: string[];
}

export function withDailyChart(tasks: readonly CareTask[], activeRx: readonly RxLine[], now = Date.now()): DailyChartPlan {
  const out = [...tasks];
  const added: string[] = [];
  for (const kind of DAILY_CHART_KINDS) {
    if (out.some(t => t.kind === kind && homeSide(t))) continue;
    out.push(newCareTask(kind, FAMILY, now));
    added.push(CARE_TASK_LABEL[kind]);
  }
  const planned = new Set(out.filter(t => t.kind === 'medicine' && t.rx).map(t => t.rx!.key));
  for (const l of activeRx) {
    if (planned.has(l.key)) continue;
    const t = newMedicineTask(rxOf(l), FAMILY, now);
    if (isHivMedicine(t)) continue;
    out.push(t);
    planned.add(l.key);
    added.push(`Medicine: ${l.med.name}`);
  }
  return { tasks: out, added };
}
