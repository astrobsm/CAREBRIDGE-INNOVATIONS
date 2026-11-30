/**
 * Staged care persistence: a doctor changing a problem's pathway from the
 * patient page (start, advance, setback, a procedure within the stage, a gate
 * ticked), and the implant register's corrections and additions.
 *
 * Every pathway change is checked in stagedCare/pathwayEngine.ts first (a
 * doctor — the roles that sign clerkings — only), written to the problem and,
 * for a stage change, as a progress entry in the same transaction (so the
 * timeline and the problem log show it), mirrored on the existing sync path
 * and audited. A nurse records the same things in a follow-up, which a doctor
 * approves (stagedCare applyPathwayReviews at signing).
 */
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../../database';
import { syncRecord } from '../../../services/cloudSyncService';
import { logAuditEvent } from '../../../services/auditService';
import type { User } from '../../../types';
import type { ClinicalProblem, ProblemProgressEntry } from '../clerking/records';
import {
  advanceStage, eventText, recordSession, recordSetback, recordWound, startPathway, tickGate,
  type ProblemPathway, type StartInput,
} from '../stagedCare/pathwayEngine';
import type { PatientImplantRecord } from '../stagedCare/implants';
import { actorOf } from './clerkingService';

const nowIso = () => new Date().toISOString();

export type PathwayChange =
  | { kind: 'start'; input: StartInput }
  | { kind: 'advance'; note?: string }
  | { kind: 'setback'; setbackId?: string; toStageId?: string; note?: string }
  | { kind: 'session'; note: string }
  | { kind: 'tick'; gateId: string; on: boolean }
  | { kind: 'wound'; healed: boolean | null; sinus: boolean | null };

/** Apply one change to a problem's pathway (doctors only, except recording the wound). */
export async function changeProblemPathway(problemId: string, change: PathwayChange, user: User): Promise<ClinicalProblem> {
  const actor = actorOf(user);
  const ts = nowIso();
  const p = await db.clinicalProblems.get(problemId);
  if (!p) throw new Error('Problem not found');
  const pw = p.pathway as ProblemPathway | undefined;
  if (change.kind !== 'start' && !pw) throw new Error('This problem has no staged pathway yet');
  let next: ProblemPathway;
  switch (change.kind) {
    case 'start':
      if (pw && pw.status === 'active') throw new Error('This problem already has an active pathway');
      next = startPathway(change.input, actor, ts); break;
    case 'advance': next = advanceStage(pw!, { note: change.note }, actor, ts); break;
    case 'setback': next = recordSetback(pw!, change, actor, ts); break;
    case 'session': next = recordSession(pw!, { note: change.note }, actor, ts); break;
    case 'tick': next = tickGate(pw!, change.gateId, change.on, actor, ts); break;
    case 'wound': next = recordWound(pw!, { healed: change.healed, sinus: change.sinus }, ts); break;
  }
  const problem: ClinicalProblem = { ...p, pathway: next, updatedAt: ts };
  const ev = next.history[next.history.length - 1];
  const entry: ProblemProgressEntry | null = ev && ['start', 'advance', 'setback', 'session'].includes(ev.kind) && next.history.length > (pw?.history.length ?? 0)
    ? {
      id: uuidv4(), patientId: p.patientId, hospitalId: p.hospitalId, problemId: p.id, at: ts, kind: 'intervention',
      intervention: eventText(next, ev), note: ev.kind !== 'session' ? ev.note : undefined,
      authorId: actor.id, authorName: actor.name, authorRole: actor.role ? String(actor.role) : undefined, createdAt: ts, updatedAt: ts,
    }
    : null;
  await db.transaction('rw', db.clinicalProblems, db.problemProgress, async () => {
    await db.clinicalProblems.put(problem);
    if (entry) await db.problemProgress.put(entry);
  });
  await syncRecord('clinicalProblems', problem as unknown as Record<string, unknown>);
  if (entry) await syncRecord('problemProgress', entry as unknown as Record<string, unknown>);
  void logAuditEvent(user.id, 'update', 'clinical_problems', problemId, { newValue: { pathway: change.kind, stageId: next.stageId, templateId: next.templateId } });
  return problem;
}

// ── Implant register ───────────────────────────────────────────────────────

export type ImplantInput = Omit<PatientImplantRecord, 'id' | 'authorId' | 'authorName' | 'createdAt' | 'updatedAt'> & { id?: string };

/** Add an implant by hand, or correct a derived one (derivedKey). Never deleted: "not present" marks an error. */
export async function saveImplantRecord(input: ImplantInput, user: User): Promise<PatientImplantRecord> {
  const actor = actorOf(user);
  const ts = nowIso();
  if (!input.patientId) throw new Error('No patient');
  if (!input.type?.trim()) throw new Error('Choose the implant');
  const prev = input.id ? await db.patientImplants.get(input.id) : undefined;
  const row: PatientImplantRecord = {
    ...prev, ...input, id: prev?.id ?? input.id ?? uuidv4(), type: input.type.trim(),
    authorId: prev?.authorId ?? actor.id, authorName: prev?.authorName ?? actor.name,
    createdAt: prev?.createdAt ?? ts, updatedAt: ts,
  };
  await db.patientImplants.put(row);
  await syncRecord('patientImplants', row as unknown as Record<string, unknown>);
  void logAuditEvent(user.id, prev ? 'update' : 'create', 'patient_implants', row.id, { newValue: { type: row.type, status: row.status, derivedKey: row.derivedKey } });
  return row;
}
