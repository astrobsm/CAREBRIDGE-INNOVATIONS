/**
 * Reads the patient's record for the fitness sheet (device database, which the
 * cloud sync keeps current) and hands it to the pure builder in inputs.ts.
 * Works offline: nothing here needs the network.
 */
import { db } from '../../../database';
import type { Surgery } from '../../../types';
import { loadScribeSources } from '../../clinical/scribe/scribeSources';
import { buildClinicalFacts } from '../../clinical/scribe/clinicalFacts';
import { currentMedications } from '../../clinical/scribe/scribeSummary';
import { labRequestsAsInvestigations } from '../../clinician-assistant/services/recordExtraction';
import { buildInputsFromRecord } from './inputs';
import type { FitnessInputs } from './types';
import type { Patient } from '../../../types';

export interface GatheredRecord {
  patient: Patient;
  surgery: Surgery | null;
  inputs: FitnessInputs;
}

export async function gatherFitnessRecord(patientId: string, opts: { surgeryId?: string | null; surgery?: Partial<Surgery> | null; now?: Date } = {}): Promise<GatheredRecord | null> {
  const src = await loadScribeSources(patientId);
  if (!src) return null;
  const now = opts.now ?? new Date();
  const labRequests = await db.labRequests.where('patientId').equals(patientId).toArray().catch(() => []);
  const investigations = [...(src.investigations ?? []), ...labRequestsAsInvestigations(labRequests)];
  const medications = currentMedications(src.prescriptions ?? []);
  const facts = buildClinicalFacts({
    patient: src.patient, admissions: src.admissions, wardRoundEntries: src.wardRoundEntries, encounters: src.encounters,
    clinical: { problems: src.problems, planItems: src.planItems }, medicationNames: medications, now,
  });
  let surgery: Surgery | null = null;
  if (opts.surgeryId) surgery = (src.surgeries ?? []).find(s => s.id === opts.surgeryId) ?? (await db.surgeries.get(opts.surgeryId)) ?? null;
  const surgeryForPlan = { ...(surgery ?? {}), ...(opts.surgery ?? {}) } as Partial<Surgery>;
  const diagnoses = [...facts.problems.filter(p => p.status !== 'resolved' && p.status !== 'ruled_out').map(p => p.label)];
  const inputs = buildInputsFromRecord({
    patient: src.patient, now, investigations, vitals: src.vitals ?? [], medications, diagnoses,
    facts: [...facts.conditions.values()].map(f => ({ id: f.id, label: f.label, presence: f.presence, evidence: f.evidence })),
    surgery: surgeryForPlan.procedureName ? surgeryForPlan : null,
  });
  return { patient: src.patient, surgery, inputs };
}
