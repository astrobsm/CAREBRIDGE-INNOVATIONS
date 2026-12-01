/**
 * Ready-made ward rounds from the standing timetable (WEEKLY_SESSIONS).
 *
 * The page lists the next timetabled rounds; a WardRound record is created
 * only when one is opened or started (never in the background), with a
 * deterministic id so the same round on the same day at the same hospital
 * is never created twice — on this device or on another that syncs later.
 *
 * Pure: no database access (see timetableRoundService.ts for that).
 */

import { v5 as uuidv5 } from 'uuid';
import type { WardRound, WardRoundPatient } from '../../types';
import type { WeeklySession } from '../../data/clinicLocations';
import { dateFromDayKey, dayKeyOf, hospitalMatchesSession, type DayKey } from '../appointments/timetable';
import { patientFullName } from '../../utils/patientName';

/** Fixed namespace for timetable ward-round ids (never change it). */
export const TIMETABLE_ROUND_NAMESPACE = '6f1c2a3e-8d4b-4f6a-9c1e-2b7d5e8a9f30';

/** One id per hospital per day — a UUID, so it is valid for any id column. */
export function timetableRoundId(hospitalCode: string, date: DayKey): string {
  return uuidv5(`ward-round|${hospitalCode.trim().toUpperCase()}|${date}`, TIMETABLE_ROUND_NAMESPACE);
}

export interface HospitalLike {
  id: string;
  name: string;
  isActive?: boolean;
}

/** The hospital record that hosts a timetable session (active records first). */
export function findSessionHospital<H extends HospitalLike>(hospitals: H[], session: Pick<WeeklySession, 'hospitalName' | 'hospitalCode'>): H | undefined {
  const matches = hospitals.filter(h => hospitalMatchesSession(h.name, session));
  return matches.find(h => h.isActive !== false) || matches[0];
}

export interface AdmissionLike {
  id: string;
  patientId: string;
  hospitalId: string;
  status?: string;
  wardName?: string;
  bedNumber?: string;
  admissionDiagnosis?: string;
}

export interface PatientLike {
  id: string;
  firstName?: string;
  lastName?: string;
  hospitalNumber?: string;
}

/** Patients currently admitted at the hospital, ordered by ward then bed. */
export function admittedPatientsAt(hospitalId: string, admissions: AdmissionLike[], patients: PatientLike[]): WardRoundPatient[] {
  const byId = new Map(patients.map(p => [p.id, p]));
  const seen = new Set<string>();
  return admissions
    .filter(a => a.hospitalId === hospitalId && (a.status === undefined || a.status === 'active'))
    .slice()
    .sort((a, b) =>
      (a.wardName || '').localeCompare(b.wardName || '') ||
      (a.bedNumber || '').localeCompare(b.bedNumber || '', undefined, { numeric: true }))
    .filter(a => {
      if (seen.has(a.patientId)) return false;
      seen.add(a.patientId);
      return true;
    })
    .map(a => {
      const p = byId.get(a.patientId);
      return {
        patientId: a.patientId,
        patientName: p ? patientFullName(p) || 'Unknown patient' : 'Unknown patient',
        hospitalNumber: p?.hospitalNumber || '',
        bedNumber: [a.wardName, a.bedNumber].filter(Boolean).join(' · '),
        admissionId: a.id,
        diagnosis: a.admissionDiagnosis || '',
        status: 'pending' as const,
      };
    });
}

/**
 * Adds patients admitted since the round was prepared (keeping everything
 * already recorded on the round). Returns the same array when nothing is new.
 */
export function mergeRoundPatients(existing: WardRoundPatient[], admitted: WardRoundPatient[]): WardRoundPatient[] {
  const have = new Set(existing.map(p => p.patientId));
  const added = admitted.filter(p => !have.has(p.patientId));
  return added.length ? [...existing, ...added] : existing;
}

export function buildTimetableRound(o: {
  session: WeeklySession;
  date: DayKey;
  hospitalId: string;
  patients: WardRoundPatient[];
  lead: { id: string; name: string };
  now: Date;
}): WardRound {
  return {
    id: timetableRoundId(o.session.hospitalCode, o.date),
    hospitalId: o.hospitalId,
    wardName: 'All wards',
    roundDate: dateFromDayKey(o.date),
    roundTime: o.session.startTime,
    roundType: Number(o.session.startTime.slice(0, 2)) < 12 ? 'morning' : 'evening',
    status: 'scheduled',
    leadDoctorId: o.lead.id,
    leadDoctorName: o.lead.name,
    teamMembers: [],
    patients: o.patients,
    notes: `Timetabled ward round (${o.session.dayName} ${o.session.startTime}–${o.session.endTime}).`,
    createdAt: o.now,
    updatedAt: o.now,
  };
}

/**
 * An existing record for this round: the deterministic id first, otherwise a
 * round someone scheduled by hand at the same hospital on the same day.
 */
export function findExistingRound<R extends Pick<WardRound, 'id' | 'hospitalId' | 'roundDate' | 'status'>>(
  rounds: R[],
  o: { id: string; hospitalId: string; date: DayKey },
): R | undefined {
  return (
    rounds.find(r => r.id === o.id) ||
    rounds.find(r => r.hospitalId === o.hospitalId && r.status !== 'cancelled' && dayKeyOf(r.roundDate) === o.date)
  );
}
