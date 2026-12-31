/**
 * Loads what the follow-up tracker reads (followUpTracker.ts) from the local
 * database: condition reviews, discharge summaries, and the encounters and
 * attended diary appointments that show a patient came back.
 */
import { db } from '../../database';
import { CONDITION_REVIEWS } from '../clinical/procedureReview/condition/catalog';
import type { DischargeSource, OperationSource, ReviewSource, VisitEvent } from './followUpTracker';
import { operationDate } from '../surgery/journey/procedureLink';

const LABEL = new Map(CONDITION_REVIEWS.map(c => [c.moduleId, `${c.label} review`]));
const ATTENDED_APPT = new Set(['checked_in', 'in_progress', 'completed']);
const iso = (v: unknown): string => {
  const d = v instanceof Date ? v : new Date(String(v ?? ''));
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
};

export interface FollowUpInputs {
  reviews: ReviewSource[];
  discharges: DischargeSource[];
  operations: OperationSource[];
  events: VisitEvent[];
}

/** For every patient, or only the ones given (the patient page). */
export async function loadFollowUpInputs(patientIds?: string[]): Promise<FollowUpInputs> {
  const only = patientIds?.length ? patientIds : null;
  const [encounters, discharges, appointments, surgeries] = await Promise.all([
    only ? db.clinicalEncounters.where('patientId').anyOf(only).toArray() : db.clinicalEncounters.toArray(),
    only ? db.dischargeSummaries.where('patientId').anyOf(only).toArray() : db.dischargeSummaries.toArray(),
    only ? db.appointments.where('patientId').anyOf(only).toArray() : db.appointments.toArray(),
    only ? db.surgeries.where('patientId').anyOf(only).toArray() : db.surgeries.toArray(),
  ]);

  const reviews: ReviewSource[] = [];
  const events: VisitEvent[] = [];
  for (const e of encounters) {
    if (e.status === 'cancelled') continue;
    const r = e.procedureReview;
    if (r?.status === 'entered_in_error') continue;
    const at = iso(e.createdAt);
    if (!at) continue;
    events.push({ patientId: e.patientId, at, id: e.id });
    if (r && LABEL.has(r.moduleId)) {
      reviews.push({
        encounterId: e.id, patientId: e.patientId, moduleId: r.moduleId, label: LABEL.get(r.moduleId)!,
        at, status: r.status, followUp: Array.isArray(r.followUp) ? r.followUp : [],
      });
    }
  }
  for (const a of appointments) {
    if (!ATTENDED_APPT.has(a.status)) continue;
    const at = iso(a.appointmentDate);
    if (at) events.push({ patientId: a.patientId, at, id: a.id });
  }

  // Operations with a post-op follow-up plan (the surgery journey's own schedule, owner 31 Dec 2026).
  const operations: OperationSource[] = surgeries
    .filter(s => s.status !== 'cancelled' && Array.isArray(s.followUpPlan?.items) && s.followUpPlan!.items.length)
    .map(s => ({
      surgeryId: s.id, patientId: s.patientId, procedureName: s.procedureName, operatedAt: operationDate(s),
      items: s.followUpPlan!.items.map(i => ({ key: i.key, when: i.when, purpose: i.purpose, dueDate: i.dueDate, status: i.status })),
    }));

  return {
    reviews,
    events,
    operations,
    discharges: discharges
      .filter(d => Array.isArray(d.followUpAppointments) && d.followUpAppointments.length)
      .map(d => ({
        id: d.id, patientId: d.patientId, dischargeDate: d.dischargeDate,
        appointments: d.followUpAppointments.map(a => ({
          id: a.id, type: a.type, department: a.department, scheduledDate: a.scheduledDate, status: a.status, instructions: a.instructions,
        })),
      })),
  };
}
