/**
 * Makes the lab requests a home-care plan has due (labSchedule.requestsDue):
 * run when the home-care list, an enrolment or the Laboratory page opens.
 *
 * Only online: the request is first inserted on the server if no request has
 * its fixed id (insertRecordIfAbsent), and kept on this device only once the
 * server has it. A request another device made, or one staff cancelled, is
 * left as it is. Offline, nothing is made; the next run makes it.
 */
import { db } from '../../../database';
import type { LabRequest } from '../../../types';
import type { HomeCareEnrolment } from '../types';
import { buildLabRequest, requestsDue, todayInLagos, type RequestPatient } from './labSchedule';

export interface MakeDeps {
  hasLocal: (id: string) => Promise<boolean>;
  insertIfAbsent: (r: LabRequest) => Promise<'inserted' | 'exists' | 'offline' | 'error'>;
  keepLocal: (r: LabRequest) => Promise<void>;
  patient: (id: string) => Promise<RequestPatient | null>;
}

export const defaultMakeDeps = (): MakeDeps => ({
  hasLocal: async id => !!(await db.labRequests.get(id)),
  // Loaded when used: the sync module touches the window when it loads.
  insertIfAbsent: async r => (await import('../../../services/cloudSyncService')).insertRecordIfAbsent('labRequests', r as unknown as Record<string, unknown>),
  keepLocal: async r => { await db.labRequests.put(r); },
  patient: async id => {
    const p = await db.patients.get(id);
    return p ? { firstName: p.firstName, lastName: p.lastName, hospitalNumber: p.hospitalNumber, hospitalId: p.hospitalId || p.registeredHospitalId } : null;
  },
});

export interface MakeResult { made: string[]; existing: string[]; waiting: string[]; failed: string[] }

const inFlight = new Set<string>();

export async function makeDueLabRequests(
  enrolments: HomeCareEnrolment[],
  actor: { id: string; hospitalId?: string },
  now: Date = new Date(),
  deps: MakeDeps = defaultMakeDeps(),
): Promise<MakeResult> {
  const out: MakeResult = { made: [], existing: [], waiting: [], failed: [] };
  const today = todayInLagos(now);
  for (const e of enrolments) {
    for (const d of requestsDue(e, today)) {
      if (inFlight.has(d.id)) continue;
      inFlight.add(d.id);
      try {
        if (await deps.hasLocal(d.id)) { out.existing.push(d.id); continue; }
        const r = buildLabRequest(e, d, await deps.patient(e.patientId), actor, now);
        const res = await deps.insertIfAbsent(r);
        if (res === 'inserted') { await deps.keepLocal(r); out.made.push(d.id); }
        else if (res === 'exists') out.existing.push(d.id);
        else if (res === 'offline') out.waiting.push(d.id);
        else out.failed.push(d.id);
      } catch {
        out.failed.push(d.id);
      } finally {
        inFlight.delete(d.id);
      }
    }
  }
  return out;
}
