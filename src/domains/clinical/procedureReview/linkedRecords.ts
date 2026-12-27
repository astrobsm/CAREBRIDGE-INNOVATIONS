/**
 * Records another page keeps, written when a review is saved.
 *
 * The diabetic foot ulcer review saves its Limb Salvage decision as a Limb
 * Salvage assessment (owner request 27 Dec), so it is listed on the Limb
 * Salvage page with its PDF. One review gives one record (a stable id), so a
 * re-save updates it; it follows the review's status (signed → completed).
 * A failure here never stops the review from saving.
 */
import { db } from '../../../database';
import { syncRecord } from '../../../services/cloudSyncService';
import type { ClinicalEncounter } from '../../../types';
import type { StoredProcedureReview } from './types';
import { reviewPatientFrom } from './engine';
import { DFU_MODULE_ID, dfuLimbSalvageDecision } from './procedures/limb_hand_burns/dfuLimbSalvage';
import { buildDfuLimbSalvageRecord, dfuLimbSalvageRecordId } from './procedures/limb_hand_burns/dfuLimbSalvageRecord';

type Reviewed = ClinicalEncounter & { procedureReview: StoredProcedureReview };

/** Save or update the Limb Salvage assessment linked to a diabetic foot ulcer review. Returns its id, or null. */
export async function saveLinkedLimbSalvage(enc: Reviewed, by: { id: string; name?: string }): Promise<string | null> {
  const r = enc.procedureReview;
  if (r.moduleId !== DFU_MODULE_ID) return null;
  if (r.phase !== 'wound_review' && r.phase !== 'follow_up') return null;
  if (r.status === 'entered_in_error') return null;
  const now = new Date();
  const patient = await db.patients.get(enc.patientId);
  const decision = dfuLimbSalvageDecision(r.answers, reviewPatientFrom(patient, now));
  if (!decision) return null;
  const id = dfuLimbSalvageRecordId(enc.id);
  const existing = await db.limbSalvageAssessments.get(id);
  const careOption = r.answers[`${DFU_MODULE_ID}.care_option`];
  const record = buildDfuLimbSalvageRecord(decision, {
    reviewEncounterId: enc.id,
    patientId: enc.patientId,
    hospitalId: enc.hospitalId,
    assessedBy: by.id,
    assessedByName: by.name,
    at: now,
    status: r.status === 'signed' ? 'completed' : 'draft',
    careOption: typeof careOption === 'string' ? careOption : undefined,
    createdAt: existing?.createdAt,
  });
  await db.limbSalvageAssessments.put(record);
  await syncRecord('limbSalvageAssessments', record as unknown as Record<string, unknown>);
  return id;
}

/** The same, never throwing: the review is already saved. */
export async function saveLinkedRecords(enc: Reviewed, by: { id: string; name?: string }): Promise<void> {
  try {
    await saveLinkedLimbSalvage(enc, by);
  } catch (e) {
    console.warn('[procedure review] linked limb salvage assessment not saved', e);
  }
}
