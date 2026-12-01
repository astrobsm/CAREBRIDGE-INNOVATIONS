/**
 * "Save ward round": every entry of the day's review in ONE transaction —
 * the problem reviews (moving each problem's status where one was set), the
 * general note with the plan, tasks and photos, and this patient's line on
 * today's wardRounds record at their hospital when there is one. Then the
 * rows are mirrored on the existing sync path.
 */
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../../database';
import { syncRecord } from '../../../services/cloudSyncService';
import { logAuditEvent } from '../../../services/auditService';
import { actorOf } from '../../clinical/services/clerkingService';
import { applyProgress } from '../../clinical/clerking/problemTracking';
import type { ClinicalProblem, ProblemProgressEntry } from '../../clinical/clerking/records';
import type { Patient, User, WardRound } from '../../../types';
import type { PatientPhoto } from '../../photos/records';
import { buildWardRoundPayload, chooseWardRound, mergeWardRoundPatient, wardRoundNoteText, type WardRoundInput } from './wardRoundPlan';
import { patientFullName } from '../../../utils/patientName';

export interface SaveWardRoundResult { entries: ProblemProgressEntry[]; wardRound: WardRound | null }

export async function saveWardRound(
  input: Omit<WardRoundInput, 'roundId'>,
  ctx: { patient: Pick<Patient, 'id' | 'firstName' | 'lastName' | 'hospitalNumber'>; wardName?: string; bedNumber?: string; admissionId?: string; diagnosis?: string },
  user: User,
  /** roundId: a fixed id (an approved shared review, so applying it twice is detectable). */
  opts: { roundId?: string } = {},
): Promise<SaveWardRoundResult> {
  const actor = actorOf(user);
  const roundId = opts.roundId || uuidv4();
  const ts = new Date().toISOString();
  const problems = await db.clinicalProblems.where('patientId').equals(input.patientId).toArray();
  const payload = buildWardRoundPayload({ ...input, roundId }, problems);
  if (payload.errors.length) throw new Error(payload.errors[0]);
  const entries: ProblemProgressEntry[] = payload.entries.map(e => ({
    ...e, id: uuidv4(), at: new Date(e.at).toISOString(),
    authorId: actor.id, authorName: actor.name, authorRole: actor.role ? String(actor.role) : undefined, createdAt: ts, updatedAt: ts,
  }));
  const changed: ClinicalProblem[] = [];
  const photos: PatientPhoto[] = [];
  let round: WardRound | null = null;

  await db.transaction('rw', [db.problemProgress, db.clinicalProblems, db.wardRounds, db.patientPhotos], async () => {
    for (const e of entries) {
      if (e.problemId) {
        const p = changed.find(c => c.id === e.problemId) ?? await db.clinicalProblems.get(e.problemId);
        if (!p || p.patientId !== e.patientId) throw new Error('Problem not found for this patient');
        if (!e.hospitalId) e.hospitalId = p.hospitalId;
        const next = applyProgress(p, e, ts);
        if (next) { await db.clinicalProblems.put(next); const i = changed.findIndex(c => c.id === next.id); if (i >= 0) changed[i] = next; else changed.push(next); }
      }
      await db.problemProgress.put(e);
      // Photos taken during the round belong to its general note.
      for (const id of e.problemId ? [] : e.photoIds ?? []) {
        const ph = await db.patientPhotos.get(id);
        if (ph && ph.patientId === e.patientId && !ph.progressEntryId) {
          const next = { ...ph, progressEntryId: e.id, updatedAt: ts };
          await db.patientPhotos.put(next);
          photos.push(next);
        }
      }
    }
    const hospitalRounds = input.hospitalId
      ? await db.wardRounds.where('hospitalId').equals(input.hospitalId).toArray()
      : [];
    const target = chooseWardRound(hospitalRounds, { hospitalId: input.hospitalId, wardName: ctx.wardName, patientId: input.patientId });
    if (target) {
      round = mergeWardRoundPatient(target, {
        patientId: ctx.patient.id,
        patientName: patientFullName(ctx.patient),
        hospitalNumber: ctx.patient.hospitalNumber || '',
        bedNumber: ctx.bedNumber, admissionId: ctx.admissionId, diagnosis: ctx.diagnosis,
        note: wardRoundNoteText(payload.entries, problems),
        orders: input.tasks?.map(t => t.trim()).filter(Boolean) ?? [],
        by: actor.name || user.id, at: new Date(),
      });
      await db.wardRounds.put(round);
    }
  });

  for (const e of entries) await syncRecord('problemProgress', e as unknown as Record<string, unknown>);
  for (const p of changed) await syncRecord('clinicalProblems', p as unknown as Record<string, unknown>);
  for (const ph of photos) await syncRecord('patientPhotos', ph as unknown as Record<string, unknown>);
  if (round) await syncRecord('wardRounds', round as unknown as Record<string, unknown>);
  void logAuditEvent(user.id, 'create', 'problem_progress', roundId, { newValue: { wardRound: true, entries: entries.length, wardRoundId: (round as WardRound | null)?.id } });
  return { entries, wardRound: round };
}
