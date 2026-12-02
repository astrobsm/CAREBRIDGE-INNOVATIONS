/**
 * The prescribing safety check against the database: the profile lives on
 * the patient (Patient.prescribingSafety → patients.prescribing_safety, a
 * JSONB column: supabase/migrations/20261202120000_patient_prescribing_safety.sql).
 * Dexie first, then the existing sync path; every save is audited.
 */
import { db } from '../../../database';
import { syncRecord } from '../../../services/cloudSyncService';
import { logAuditEvent } from '../../../services/auditService';
import type { User } from '../../../types';
import { confirmProfile, recordAnswers, type AnswerInput, type PrescribingSafetyProfile, type SafetyItemId } from './safetyItems';

const actor = (u: Pick<User, 'id' | 'firstName' | 'lastName'>) => ({ id: u.id, name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || undefined });

async function write(patientId: string, profile: PrescribingSafetyProfile): Promise<void> {
  const now = new Date();
  await db.patients.update(patientId, { prescribingSafety: profile, updatedAt: now });
  const fresh = await db.patients.get(patientId);
  if (fresh) await syncRecord('patients', fresh as unknown as Record<string, unknown>);
}

/** Save the answers (and, when `confirm`, the "confirmed today" stamp). */
export async function saveSafetyAnswers(
  patientId: string, answers: Partial<Record<SafetyItemId, AnswerInput>>, user: User, opts: { confirm?: boolean } = {},
): Promise<PrescribingSafetyProfile> {
  const patient = await db.patients.get(patientId);
  if (!patient) throw new Error('Patient not found');
  const prev = patient.prescribingSafety;
  const next = recordAnswers(prev, answers, actor(user), new Date(), opts);
  await write(patientId, next);
  const changed = next.history.slice(prev?.history?.length ?? 0);
  void logAuditEvent(user.id, 'update', 'prescribing_safety', patientId, {
    newValue: { changed: changed.map(h => `${h.itemId}: ${h.previous ? `${h.previous} → ` : ''}${h.answer}${h.detail ? ` (${h.detail})` : ''}`), confirmed: !!opts.confirm },
  });
  return next;
}

/** "I have confirmed these answers with the patient / record today." */
export async function confirmSafetyProfile(patientId: string, user: User): Promise<PrescribingSafetyProfile | null> {
  const patient = await db.patients.get(patientId);
  if (!patient?.prescribingSafety) return null;
  const next = confirmProfile(patient.prescribingSafety, actor(user), new Date());
  await write(patientId, next);
  void logAuditEvent(user.id, 'confirm', 'prescribing_safety', patientId, { newValue: { confirmedAt: next.lastConfirmedAt } });
  return next;
}
