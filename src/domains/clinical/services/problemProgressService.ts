/**
 * Per-problem progress: interventions, responses, complications, reviews and
 * notes, dated, accumulating (Dexie `problemProgress`, Supabase
 * `problem_progress`). An entry that sets a status moves its problem to that
 * status and becomes its lastReview, in the same transaction, so the problem
 * list and its history never disagree.
 *
 * Offline-first: written to Dexie, then mirrored on the existing sync path.
 */
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../../database';
import { syncRecord } from '../../../services/cloudSyncService';
import { logAuditEvent } from '../../../services/auditService';
import type { User } from '../../../types';
import type { ClinicalPlanItem, ClinicalProblem, ProblemProgressEntry } from '../clerking/records';
import { applyProgress, progressEntryProblem } from '../clerking/problemTracking';
import { actorOf } from './clerkingService';

const nowIso = () => new Date().toISOString();

export type NewProgressEntry = Omit<ProblemProgressEntry, 'id' | 'authorId' | 'authorName' | 'authorRole' | 'createdAt' | 'updatedAt'>;

/** Add an entry; with a status, update the problem in the same transaction. */
export async function addProgressEntry(input: NewProgressEntry, user: User): Promise<{ entry: ProblemProgressEntry; problem: ClinicalProblem | null }> {
  const actor = actorOf(user);
  const ts = nowIso();
  const entry: ProblemProgressEntry = {
    ...input,
    id: uuidv4(),
    at: new Date(input.at).toISOString(),
    intervention: input.intervention?.trim() || undefined,
    note: input.note?.trim() || undefined,
    complication: input.complication?.name?.trim() ? { ...input.complication, name: input.complication.name.trim() } : undefined,
    authorId: actor.id, authorName: actor.name, authorRole: actor.role ? String(actor.role) : undefined,
    createdAt: ts, updatedAt: ts,
  };
  const problemOf = progressEntryProblem(entry);
  if (problemOf) throw new Error(problemOf);

  let problem = null as ClinicalProblem | null;
  await db.transaction('rw', db.problemProgress, db.clinicalProblems, async () => {
    if (entry.problemId) {
      const p = await db.clinicalProblems.get(entry.problemId);
      if (!p || p.patientId !== entry.patientId) throw new Error('Problem not found for this patient');
      if (!entry.hospitalId) entry.hospitalId = p.hospitalId;
      problem = applyProgress(p, entry, ts);
      if (problem) await db.clinicalProblems.put(problem);
    }
    await db.problemProgress.put(entry);
  });
  await syncRecord('problemProgress', entry as unknown as Record<string, unknown>);
  if (problem) await syncRecord('clinicalProblems', problem as unknown as Record<string, unknown>);
  void logAuditEvent(user.id, 'create', 'problem_progress', entry.id, { newValue: { kind: entry.kind, problemId: entry.problemId, status: entry.status } });
  return { entry, problem };
}

/** Every entry for a patient, oldest first. */
export async function listProgressForPatient(patientId: string): Promise<ProblemProgressEntry[]> {
  const rows = await db.problemProgress.where('patientId').equals(patientId).toArray();
  return rows.sort((a, b) => a.at.localeCompare(b.at) || a.createdAt.localeCompare(b.createdAt));
}

/** One problem's entries, oldest first. */
export async function listProgressForProblem(problemId: string): Promise<ProblemProgressEntry[]> {
  const rows = await db.problemProgress.where('problemId').equals(problemId).toArray();
  return rows.sort((a, b) => a.at.localeCompare(b.at) || a.createdAt.localeCompare(b.createdAt));
}

/** Re-assign a plan item to a problem (null: not linked to any). */
export async function assignPlanItem(itemId: string, problemId: string | null, user: User): Promise<ClinicalPlanItem> {
  const item = await db.clinicalPlanItems.get(itemId);
  if (!item) throw new Error('Plan item not found');
  if (problemId) {
    const p = await db.clinicalProblems.get(problemId);
    if (!p || p.patientId !== item.patientId) throw new Error('Problem not found for this patient');
  }
  const next: ClinicalPlanItem = { ...item, problemId, updatedAt: nowIso() };
  await db.clinicalPlanItems.put(next);
  await syncRecord('clinicalPlanItems', next as unknown as Record<string, unknown>);
  void logAuditEvent(user.id, 'update', 'clinical_plan_items', itemId, { newValue: { problemId } });
  return next;
}
