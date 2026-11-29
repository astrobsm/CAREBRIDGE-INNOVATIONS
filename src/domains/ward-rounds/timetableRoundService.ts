/**
 * Opens (creating on first use) the WardRound record for a timetabled round.
 * Called only from an explicit "Open" / "Start" tap — never on a timer.
 */

import { db } from '../../database';
import { syncRecord } from '../../services/cloudSyncService';
import type { WardRound } from '../../types';
import type { WeeklySession } from '../../data/clinicLocations';
import type { DayKey } from '../appointments/timetable';
import {
  admittedPatientsAt,
  buildTimetableRound,
  findExistingRound,
  findSessionHospital,
  mergeRoundPatients,
  timetableRoundId,
} from './timetableRounds';

export class NoTimetableHospitalError extends Error {
  constructor(hospitalName: string) {
    super(`${hospitalName} is not in the hospital list yet. Add it under Hospitals first.`);
  }
}

export async function openTimetableRound(o: {
  session: WeeklySession;
  date: DayKey;
  lead: { id: string; name: string };
  start?: boolean;
}): Promise<WardRound> {
  const hospitals = await db.hospitals.toArray();
  const hospital = findSessionHospital(hospitals, o.session);
  if (!hospital) throw new NoTimetableHospitalError(o.session.hospitalName);

  const id = timetableRoundId(o.session.hospitalCode, o.date);
  const now = new Date();

  const round = await db.transaction('rw', db.wardRounds, db.admissions, db.patients, async () => {
    const [admissions, patients] = await Promise.all([
      db.admissions.where('hospitalId').equals(hospital.id).toArray(),
      db.patients.toArray(),
    ]);
    const admitted = admittedPatientsAt(hospital.id, admissions, patients);

    const byId = await db.wardRounds.get(id);
    const sameDay = byId
      ? byId
      : findExistingRound(await db.wardRounds.where('hospitalId').equals(hospital.id).toArray(), { id, hospitalId: hospital.id, date: o.date });

    if (!sameDay) {
      const created = buildTimetableRound({ session: o.session, date: o.date, hospitalId: hospital.id, patients: admitted, lead: o.lead, now });
      if (o.start) {
        created.status = 'in_progress';
        created.startedAt = now;
      }
      await db.wardRounds.add(created);
      return created;
    }

    // Already exists: bring in patients admitted since, and start it if asked.
    const updates: Partial<WardRound> = {};
    if (sameDay.status === 'scheduled') {
      const merged = mergeRoundPatients(sameDay.patients || [], admitted);
      if (merged !== sameDay.patients) updates.patients = merged;
      if (o.start) {
        updates.status = 'in_progress';
        updates.startedAt = now;
      }
    }
    if (Object.keys(updates).length === 0) return sameDay;
    updates.updatedAt = now;
    await db.wardRounds.update(sameDay.id, updates);
    return { ...sameDay, ...updates };
  });

  syncRecord('wardRounds', round as unknown as Record<string, unknown>);
  return round;
}
