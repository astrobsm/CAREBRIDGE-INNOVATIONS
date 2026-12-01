/**
 * Keeps today's medication chart for every admitted patient in step with the
 * prescriptions, app-wide (mounted once in the main layout; renders nothing).
 *
 * A prescription saved anywhere (the Medications tab, an MDT harmonised list,
 * a clerking or treatment plan, the pharmacy, another device through sync), a
 * patient just admitted, a new day, or a chart that lost its rows on this
 * device: the chart is reconciled (service.syncDayChart) without anyone
 * opening the patient's Medications tab. Only on the devices of staff who give
 * doses (nurses and doctors).
 */
import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../database';
import { useAuth } from '../../../contexts/AuthContext';
import { canAdminister } from '../administer';
import { chartSignature } from '../chart';
import { keepAdmittedCharts } from '../service';

export default function AdmittedChartKeeper() {
  const { user } = useAuth();
  const allowed = canAdminister(user ?? null);
  // The day turns over at midnight: a new chart for every admitted patient.
  const [dayKey, setDayKey] = useState(() => new Date().toDateString());
  useEffect(() => {
    const t = setInterval(() => setDayKey(new Date().toDateString()), 60_000);
    return () => clearInterval(t);
  }, []);

  const signatures = useLiveQuery(async () => {
    if (!allowed) return [] as Array<[string, string]>;
    const now = new Date();
    const admissions = await db.admissions.where('status').equals('active').toArray();
    const ids = [...new Set(admissions.map(a => a.patientId).filter(Boolean))];
    if (!ids.length) return [] as Array<[string, string]>;
    const [rx, charts] = await Promise.all([
      db.prescriptions.where('patientId').anyOf(ids).toArray(),
      db.medicationCharts.where('patientId').anyOf(ids).toArray(),
    ]);
    // A patient with no prescription has nothing to chart yet.
    const withRx = ids.filter(id => rx.some(p => p.patientId === id));
    return withRx.map(id => [id, chartSignature(rx.filter(p => p.patientId === id), charts.filter(c => c.patientId === id), id, now)] as [string, string]);
  }, [allowed, dayKey]);

  const done = useRef(new Map<string, string>());
  const runs = useRef(new Map<string, number[]>());
  useEffect(() => {
    if (!signatures?.length || !user) return;
    const t = Date.now();
    const changed = signatures.filter(([id, sig]) => done.current.get(id) !== sig).map(([id]) => id)
      // Loop guard: at most 4 reconciliations a minute per patient.
      .filter(id => {
        const recent = (runs.current.get(id) ?? []).filter(x => t - x < 60_000);
        if (recent.length >= 4) { runs.current.set(id, recent); return false; }
        runs.current.set(id, [...recent, t]);
        return true;
      });
    for (const [id, sig] of signatures) done.current.set(id, sig);
    if (changed.length) void keepAdmittedCharts(changed, user);
  }, [signatures, user]);

  return null;
}
