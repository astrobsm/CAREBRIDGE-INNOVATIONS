/**
 * Hooks that read what staged care needs from Dexie: a patient's gate inputs
 * (investigations → CRP / ESR / WBC series and cultures, age for the cleft
 * milestones), the patient's implant register, and the Today tasks for every
 * active pathway (doctors only).
 */
import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../../database';
import type { ClinicalProblem } from '../../clerking/records';
import type { ClerkingData } from '../../clerking/types';
import type { FollowUpData } from '../../clerking/engine';
import { gateInputFrom } from '../../stagedCare/gateInputs';
import { deriveImplantRegister, type ImplantEntry } from '../../stagedCare/implants';
import { stagedCareTodayTasks, type GateInput, type StagedTask } from '../../stagedCare/pathwayEngine';
import { sexFromRecord } from '../../../../utils/patientSex';
import type { Patient } from '../../../../types';

const ageMonthsOf = (p?: Pick<Patient, 'dateOfBirth'> | null, now = new Date()): number | null => {
  if (!p?.dateOfBirth) return null;
  const d = new Date(p.dateOfBirth);
  if (Number.isNaN(d.getTime())) return null;
  return (now.getFullYear() - d.getFullYear()) * 12 + now.getMonth() - d.getMonth() - (now.getDate() < d.getDate() ? 1 : 0);
};
const sexOf = (p?: Patient | null) => { const s = sexFromRecord(p); return s === 'Male' ? 'male' as const : s === 'Female' ? 'female' as const : 'unspecified' as const; };

/** The gate inputs for one patient (live). */
export function usePatientGateInput(patientId: string | undefined): GateInput | undefined {
  const rows = useLiveQuery(async () => {
    if (!patientId) return null;
    const [investigations, patient] = await Promise.all([db.investigations.where('patientId').equals(patientId).toArray(), db.patients.get(patientId)]);
    return { investigations, patient };
  }, [patientId]);
  return useMemo(() => (rows ? gateInputFrom(rows.investigations, { sex: sexOf(rows.patient), ageMonths: ageMonthsOf(rows.patient) }) : undefined), [rows]);
}

/** The patient's implant register (live): treatment histories, our operations, corrections. */
export function usePatientImplants(patientId: string | undefined): ImplantEntry[] | undefined {
  const rows = useLiveQuery(async () => {
    if (!patientId) return null;
    const [encs, surgeries, records] = await Promise.all([
      db.clinicalEncounters.where('patientId').equals(patientId).toArray(),
      db.surgeries.where('patientId').equals(patientId).toArray(),
      db.patientImplants.where('patientId').equals(patientId).toArray(),
    ]);
    return { encs, surgeries, records };
  }, [patientId]);
  return useMemo(() => {
    if (!rows) return undefined;
    const clerkings = rows.encs
      .filter(e => e.clerking && e.clerking.status !== 'entered_in_error')
      .map(e => ({
        encounterId: e.id, at: new Date(e.createdAt).toISOString(),
        complaints: e.clerking!.kind === 'initial' ? (e.clerking!.data as ClerkingData).complaints ?? [] : (e.clerking!.data as FollowUpData).newComplaints ?? [],
      }));
    return deriveImplantRegister({ clerkings, surgeries: rows.surgeries, records: rows.records });
  }, [rows]);
}

/** Today: staged care tasks for every open problem with an active pathway (doctors only). */
export function useStagedCareTasks({ enabled, problems, today, now }: { enabled: boolean; problems?: ClinicalProblem[]; today: string; now: Date }): StagedTask[] {
  const live = useMemo(() => (enabled ? (problems ?? []).filter(p => p.pathway?.status === 'active' && !['resolved', 'ruled_out', 'withdrawn'].includes(p.status)) : []), [enabled, problems]);
  const ids = useMemo(() => [...new Set(live.map(p => p.patientId))].sort(), [live]);
  const rows = useLiveQuery(async () => {
    if (!ids.length) return { investigations: [], patients: [] };
    const [investigations, patients] = await Promise.all([db.investigations.where('patientId').anyOf(ids).toArray(), db.patients.bulkGet(ids)]);
    return { investigations, patients };
  }, [ids.join(',')]);
  return useMemo(() => {
    if (!live.length || !rows) return [];
    const byPatient = new Map<string, GateInput>();
    for (const id of ids) {
      const patient = rows.patients.find(p => p?.id === id) ?? null;
      byPatient.set(id, gateInputFrom(rows.investigations.filter(i => i.patientId === id), { sex: sexOf(patient), ageMonths: ageMonthsOf(patient, now) }));
    }
    return stagedCareTodayTasks({ problems: live, gateInput: id => byPatient.get(id) ?? {}, today, now });
  }, [live, rows, ids, today, now]);
}
