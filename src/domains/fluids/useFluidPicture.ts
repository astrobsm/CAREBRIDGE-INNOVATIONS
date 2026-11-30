/**
 * Live fluid picture for one patient (Fluids tab, ward round), and the fluid
 * alerts for every admitted patient (Today list).
 */
import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../database';
import type { Admission, Patient } from '../../types';
import { buildFluidPicture, factsFrom, fluidAlertTasks, type FluidPicture, type FluidTask } from './summary';

/** The current time, refreshed every minute (running infusions count on). */
export function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export function useFluidPicture(patientId: string | undefined) {
  const now = useMinuteClock();
  const data = useLiveQuery(async () => {
    if (!patientId) return null;
    const [patient, entries, vitals, measurements, burns, admissions, postOp] = await Promise.all([
      db.patients.get(patientId),
      db.fluidBalanceEntries.where('patientId').equals(patientId).toArray(),
      db.vitalSigns.where('patientId').equals(patientId).toArray(),
      db.nutritionMeasurements.where('patientId').equals(patientId).toArray(),
      db.burnAssessments.where('patientId').equals(patientId).toArray(),
      db.admissions.where('patientId').equals(patientId).toArray(),
      db.postOpObservations.where('patientId').equals(patientId).toArray(),
    ]);
    return { patient, entries, vitals, measurements, burns, admissions, postOp };
  }, [patientId]);

  const picture = useMemo<FluidPicture | null>(() => {
    if (!data) return null;
    const facts = factsFrom({ patient: data.patient, vitals: data.vitals, measurements: data.measurements, burnAssessments: data.burns, now });
    return buildFluidPicture(data.entries, facts, now);
  }, [data, now]);

  const activeAdmission = data?.admissions.find(a => a.status === 'active') ?? null;
  return { loading: data === undefined, data, picture, now, activeAdmission, patient: data?.patient ?? null };
}

/**
 * Fluid alerts for the Today list: admitted patients with a chart entry in
 * the last two days whose chart shows low / no urine, intake well behind or a
 * big positive balance.
 */
export function useFluidAlertTasks(admissions: Admission[] | undefined, patients: Patient[] | undefined, today: string): FluidTask[] {
  const now = useMinuteClock();
  const admitted = useMemo(() => {
    const m = new Map<string, Admission>();
    for (const a of admissions ?? []) if (a.status === 'active' && a.patientId && !m.has(a.patientId)) m.set(a.patientId, a);
    return m;
  }, [admissions]);
  const ids = useMemo(() => [...admitted.keys()].sort(), [admitted]);
  const data = useLiveQuery(async () => {
    if (!ids.length) return null;
    const since = new Date(Date.now() - 3 * 86_400_000).toISOString();
    const entries = (await db.fluidBalanceEntries.where('patientId').anyOf(ids).toArray())
      .filter(e => e.direction === 'target' || e.infusionStatus === 'running' || e.at >= since);
    const charted = [...new Set(entries.filter(e => e.direction !== 'target').map(e => e.patientId))];
    if (!charted.length) return { entries, vitals: [], measurements: [], burns: [] };
    const [vitals, measurements, burns] = await Promise.all([
      db.vitalSigns.where('patientId').anyOf(charted).toArray(),
      db.nutritionMeasurements.where('patientId').anyOf(charted).toArray(),
      db.burnAssessments.where('patientId').anyOf(charted).toArray(),
    ]);
    return { entries, vitals, measurements, burns };
  }, [ids.join(',')]);

  return useMemo(() => {
    if (!data) return [];
    const byPatient = new Map((patients ?? []).map(p => [p.id, p]));
    const rows = [];
    for (const id of new Set(data.entries.filter(e => e.direction !== 'target').map(e => e.patientId))) {
      const facts = factsFrom({
        patient: byPatient.get(id), vitals: data.vitals.filter(v => v.patientId === id),
        measurements: data.measurements.filter(m => m.patientId === id), burnAssessments: data.burns.filter(b => b.patientId === id), now,
      });
      const a = admitted.get(id);
      rows.push({ patientId: id, picture: buildFluidPicture(data.entries.filter(e => e.patientId === id), facts, now), where: [a?.wardName, a?.bedNumber && `Bed ${a.bedNumber}`].filter(Boolean).join(' · ') });
    }
    return fluidAlertTasks(rows, today);
  }, [data, patients, admitted, now, today]);
}
