/**
 * What approving a harmonisation would write, from already-loaded context.
 * Pure (ids injected), so the preview the doctor sees is tested; the service
 * loads the context and writes exactly this.
 */
import { approvalProblems, checkSafety, finalLines, MUST_ACKNOWLEDGE } from './reconcile';
import { buildChangeSet, type ChangeSet } from './prescription';
import type { Prescription } from '../../types';
import type { DailyMedicationChart } from '../medication-chart/types';
import type { FinalMedLine, LineApproval, MdtEntry, SafetyFlag } from './records';

export interface ApprovalPreview {
  final: FinalMedLine[];
  /** Safety checks re-run on the list as it would be approved. */
  flags: SafetyFlag[];
  /** Must be acknowledged one by one before approval. */
  mustAcknowledge: SafetyFlag[];
  problems: string[];
  changeSet: ChangeSet;
}

export interface PreviewContext { currentPrescriptions: Prescription[]; todayCharts: DailyMedicationChart[] }

export function previewFrom(e: MdtEntry, approvals: LineApproval[], ctx: PreviewContext, approver: { id: string; name: string }, now: Date, newId: () => string): ApprovalPreview {
  const final = finalLines(e.harmonisation.lines, approvals);
  const flags = checkSafety(final.map(f => ({ id: f.lineId, action: f.action, drug: f.drug, dose: f.dose, route: f.route, frequency: f.frequency })), e.harmonisation.basis);
  const changeSet = buildChangeSet({ entry: e, final, currentPrescriptions: ctx.currentPrescriptions, todayCharts: ctx.todayCharts, approver, now, newId });
  return { final, flags, mustAcknowledge: flags.filter(MUST_ACKNOWLEDGE), problems: [...approvalProblems(e.harmonisation.lines, approvals), ...changeSet.problems], changeSet };
}
