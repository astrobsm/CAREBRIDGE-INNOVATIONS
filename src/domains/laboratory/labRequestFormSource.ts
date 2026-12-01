/**
 * Gathers what the lab request form needs from the local database: the
 * patient (name, age, sex), the ward when the patient is admitted, the
 * requesting doctor's name and the practice name. Returns the form without
 * the laboratory, which the doctor picks in LabRequestFormSheet.
 */
import { db } from '../../database';
import type { Investigation, LabRequest, Patient } from '../../types';
import { testDefinitions } from '../../services/investigationLabService';
import { patientFullName } from '../../utils/patientName';
import { ageInYears, type LabFormTest, type LabPriority, type LabRequestFormInput } from './labRequestForm';

export type LabRequestFormDraft = Omit<LabRequestFormInput, 'laboratory'>;

const FALLBACK_HOSPITAL = 'AstroHEALTH Innovations in Healthcare';

interface DraftSource {
  patientId: string;
  patient?: Patient | null;
  fallbackName?: string;
  fallbackHospitalNumber?: string;
  hospitalId?: string;
  requestedBy?: string;
  requestedByName?: string;
  requestedAt?: Date;
  priority: LabPriority;
  clinicalInfo?: string;
  fasting?: boolean;
  tests: LabFormTest[];
  reference?: string;
}

export async function buildLabRequestDraft(s: DraftSource): Promise<LabRequestFormDraft> {
  const patient = s.patient ?? (s.patientId ? await db.patients.get(s.patientId) : undefined);
  const [admissions, requester, hospital] = await Promise.all([
    s.patientId ? db.admissions.where('patientId').equals(s.patientId).toArray().catch(() => []) : Promise.resolve([]),
    !s.requestedByName && s.requestedBy ? db.users.get(s.requestedBy).catch(() => undefined) : Promise.resolve(undefined),
    s.hospitalId ? db.hospitals.get(s.hospitalId).catch(() => undefined) : Promise.resolve(undefined),
  ]);
  const admitted = admissions
    .filter(a => a.status === 'active')
    .sort((a, b) => new Date(b.admissionDate).getTime() - new Date(a.admissionDate).getTime())[0];
  const ward = admitted ? [admitted.wardName, admitted.bedNumber ? `bed ${admitted.bedNumber}` : ''].filter(Boolean).join(', ') : undefined;
  return {
    hospitalName: hospital?.name || FALLBACK_HOSPITAL,
    patient: {
      name: patientFullName(patient, s.fallbackName || 'Unknown patient'),
      hospitalNumber: patient?.hospitalNumber || s.fallbackHospitalNumber,
      age: ageInYears(patient?.dateOfBirth),
      sex: patient?.gender,
      ward,
    },
    priority: s.priority,
    clinicalInfo: s.clinicalInfo,
    fasting: s.fasting,
    tests: s.tests,
    requestedBy: s.requestedByName || (requester ? `${requester.firstName} ${requester.lastName}`.trim() : undefined),
    requestedAt: s.requestedAt,
    reference: s.reference,
  };
}

/** From a request on the Laboratory page. */
export function draftFromLabRequest(r: LabRequest, patient?: Patient | null): Promise<LabRequestFormDraft> {
  return buildLabRequestDraft({
    patientId: r.patientId,
    patient,
    fallbackName: r.patientName,
    fallbackHospitalNumber: r.hospitalNumber,
    hospitalId: r.hospitalId,
    requestedBy: r.requestedBy,
    requestedAt: new Date(r.requestedAt),
    priority: r.priority,
    clinicalInfo: r.clinicalInfo,
    tests: r.tests.map(t => ({ name: t.name, specimen: t.specimen })),
    reference: r.id.slice(0, 8).toUpperCase(),
  });
}

/** The tests of an investigation (one investigation holds all the tests of one request). */
export function investigationTests(inv: Pick<Investigation, 'type' | 'typeName'>): LabFormTest[] {
  const all = Object.values(testDefinitions).flat();
  const ids = String(inv.type ?? '').split(',').map(s => s.trim()).filter(Boolean);
  const found = ids.map(id => all.find(t => t.id === id || t.name === id));
  if (ids.length && found.every(Boolean)) return found.map(t => ({ name: t!.name, specimen: t!.specimen }));
  const names = (inv.typeName ?? '').split(', ').map(s => s.trim()).filter(Boolean);
  return names.map(n => ({ name: n, specimen: all.find(t => t.name === n)?.specimen }));
}

/** From an investigation on the Investigations page. */
export function draftFromInvestigation(inv: Investigation, patient?: Patient | null): Promise<LabRequestFormDraft> {
  return buildLabRequestDraft({
    patientId: inv.patientId,
    patient,
    fallbackName: inv.patientName,
    fallbackHospitalNumber: inv.hospitalNumber,
    hospitalId: inv.hospitalId,
    requestedBy: inv.requestedBy,
    requestedByName: inv.requestedByName,
    requestedAt: new Date(inv.requestedAt),
    priority: (['routine', 'urgent', 'stat'].includes(inv.priority) ? inv.priority : 'routine') as LabPriority,
    clinicalInfo: inv.clinicalDetails,
    fasting: inv.fasting,
    tests: investigationTests(inv),
    reference: inv.id.replace(/^inv_/, '').slice(0, 8).toUpperCase(),
  });
}
