/**
 * Loads every open wound in the Wound Progress Monitor with its assessments
 * and the patient's name, for the healing tracker (healingTracker.ts).
 */
import { db } from '../../../database';
import type { MonitoredWound, WoundAssessment } from '../monitorTypes';

export interface TrackerWound {
  wound: MonitoredWound;
  assessments: WoundAssessment[];
  patient?: { firstName?: string; lastName?: string; hospitalNumber?: string };
}

/** Open wounds only: healed and archived wounds are left out. */
export async function loadTrackerWounds(): Promise<TrackerWound[]> {
  const wounds = (await db.monitoredWounds.toArray()).filter(w => w.status !== 'archived' && w.status !== 'healed');
  if (!wounds.length) return [];
  const [assessments, patients] = await Promise.all([
    db.woundAssessments.where('woundId').anyOf(wounds.map(w => w.id)).toArray(),
    db.patients.bulkGet([...new Set(wounds.map(w => w.patientId))]),
  ]);
  const byWound = new Map<string, WoundAssessment[]>();
  for (const a of assessments) {
    const list = byWound.get(a.woundId) ?? [];
    list.push(a);
    byWound.set(a.woundId, list);
  }
  const byPatient = new Map(patients.filter(Boolean).map(p => [p!.id, p!]));
  return wounds.map(w => {
    const p = byPatient.get(w.patientId);
    return {
      wound: w,
      assessments: byWound.get(w.id) ?? [],
      patient: p ? { firstName: p.firstName, lastName: p.lastName, hospitalNumber: p.hospitalNumber } : undefined,
    };
  });
}
