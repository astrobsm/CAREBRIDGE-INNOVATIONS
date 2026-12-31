/**
 * Loads the outcome audit's inputs from this device's database (outcomeAudit.ts).
 * Keeps only the fields the report reads: no names, and no photograph data.
 * A table that cannot be read is listed in `unavailable`, and the measures that
 * need it say so instead of showing a number.
 */
import type { Table } from 'dexie';
import { db } from '../../database';
import type { AuditInput, AuditWound } from './outcomeAudit';
import type { WoundAssessment } from '../wounds/monitorTypes';

async function read<T, R>(name: string, table: Table<T, string> | undefined, pick: (row: T) => R | null, unavailable: string[]): Promise<R[]> {
  const out: R[] = [];
  if (!table) { unavailable.push(name); return out; }
  try {
    await table.each(row => { const r = pick(row); if (r) out.push(r); });
  } catch {
    unavailable.push(name);
  }
  return out;
}

export async function loadAuditInput(reviewName?: AuditInput['reviewName']): Promise<AuditInput> {
  const unavailable: string[] = [];
  const [patients, encounters, admissions, dischargeSummaries, surgeries, surgicalOutcomes, limbSalvage, graftEpisodes, graftTakes, monitored, assessments] = await Promise.all([
    read('patients', db.patients, p => ({ id: p.id, hospitalNumber: p.hospitalNumber }), unavailable),
    read('clinicalEncounters', db.clinicalEncounters, e => ({
      id: e.id, patientId: e.patientId, status: e.status, startedAt: e.startedAt,
      procedureReview: e.procedureReview ? { moduleId: e.procedureReview.moduleId, status: e.procedureReview.status, signedAt: e.procedureReview.signedAt } : null,
    }), unavailable),
    read('admissions', db.admissions, a => ({
      id: a.id, patientId: a.patientId, admissionDate: a.admissionDate, dischargeDate: a.dischargeDate, status: a.status,
      dischargeType: a.dischargeType, admissionDiagnosis: a.admissionDiagnosis, dischargeSummaryId: a.dischargeSummaryId,
    }), unavailable),
    read('dischargeSummaries', db.dischargeSummaries, s => ({ id: s.id, patientId: s.patientId, dischargeDate: s.dischargeDate, dischargeDisposition: s.dischargeDisposition }), unavailable),
    read('surgeries', db.surgeries, s => ({ id: s.id, patientId: s.patientId, procedureName: s.procedureName, status: s.status, scheduledDate: s.scheduledDate, actualStartTime: s.actualStartTime }), unavailable),
    read('surgicalOutcomes', db.surgicalOutcomes, o => ({
      id: o.id, surgeryId: o.surgeryId, patientId: o.patientId, procedureName: o.procedureName, operationDate: o.operationDate,
      ssi: o.ssi, returnToTheatre: o.returnToTheatre, readmission: o.readmission, death: o.death,
    }), unavailable),
    read('limbSalvageAssessments', db.limbSalvageAssessments, l => ({ id: l.id, patientId: l.patientId, actualOutcome: l.actualOutcome, actualAmputationLevel: l.actualAmputationLevel, outcomeDate: l.outcomeDate }), unavailable),
    read('skinGraftEpisodes', db.skinGraftEpisodes, e => ({ id: e.id, patientId: e.patientId, status: e.status, graftedAt: e.graftedAt, label: e.label }), unavailable),
    read('graftPhotoAssessments', db.graftPhotoAssessments, a => {
      if (a.kind !== 'recipient' || a.status === 'rejected_quality' || a.review?.action === 'rejected') return null;
      const take = a.review?.corrected?.takePercent ?? a.graft?.takePercent ?? null;
      return { episodeId: a.episodeId, capturedAt: a.capturedAt, takePercent: typeof take === 'number' && Number.isFinite(take) ? take : null };
    }, unavailable),
    read('monitoredWounds', db.monitoredWounds, w => w, unavailable),
    read('woundAssessments', db.woundAssessments, a => ({
      id: a.id, woundId: a.woundId, assessedAt: a.assessedAt, areaCm2: a.areaCm2, lengthCm: a.lengthCm, widthCm: a.widthCm,
    } as WoundAssessment), unavailable),
  ]);
  const byWound = new Map<string, WoundAssessment[]>();
  for (const a of assessments) {
    const list = byWound.get(a.woundId) ?? [];
    list.push(a);
    byWound.set(a.woundId, list);
  }
  const wounds: AuditWound[] = monitored.map(w => ({ wound: w, assessments: byWound.get(w.id) ?? [] }));
  return {
    patients, encounters, admissions, dischargeSummaries, surgeries, surgicalOutcomes, limbSalvage,
    graftEpisodes, graftTakes, wounds, unavailable, reviewName,
  };
}
