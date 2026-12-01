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
import { investigationTitle, mergeRequestParts, type RequestFormPart } from './labRequestGroups';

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

/**
 * The tests of an investigation (one investigation holds all the tests of one
 * request). A record that carries only a stored type key ("renal_function",
 * "other": the surgical workflow and treatment plan write these) prints under
 * its readable name rather than as a form with no tests.
 */
export function investigationTests(inv: Pick<Investigation, 'type' | 'typeName'> & Partial<Pick<Investigation, 'name' | 'clinicalDetails'>>): LabFormTest[] {
  const all = Object.values(testDefinitions).flat();
  const ids = String(inv.type ?? '').split(',').map(s => s.trim()).filter(Boolean);
  const found = ids.map(id => all.find(t => t.id === id || t.name === id));
  if (ids.length && found.every(Boolean)) return found.map(t => ({ name: t!.name, specimen: t!.specimen }));
  const names = (inv.typeName ?? '').split(', ').map(s => s.trim()).filter(Boolean);
  if (names.length) return names.map(n => ({ name: n, specimen: all.find(t => t.name === n)?.specimen }));
  const title = investigationTitle(inv);
  return title ? [{ name: title, specimen: all.find(t => t.name === title)?.specimen }] : [];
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

const invPriority = (p: string): LabPriority => (p === 'stat' || p === 'urgent' ? p : 'routine');

/** Combine parts of one patient's requests into one draft. */
function draftFromParts(base: Omit<DraftSource, 'priority' | 'tests' | 'clinicalInfo' | 'fasting' | 'requestedAt' | 'requestedBy' | 'requestedByName' | 'reference'>, parts: RequestFormPart[]): Promise<LabRequestFormDraft> {
  const m = mergeRequestParts(parts);
  return buildLabRequestDraft({
    ...base,
    priority: m.priority,
    tests: m.tests,
    clinicalInfo: m.clinicalInfo,
    fasting: m.fasting,
    requestedAt: m.requestedAt,
    requestedBy: m.requestedBy,
    requestedByName: m.requestedByName,
    reference: m.reference,
  });
}

/** One form for several investigations of the same patient (the patient card's Request form). */
export function draftFromInvestigations(invs: Investigation[], patient?: Patient | null): Promise<LabRequestFormDraft> {
  if (invs.length === 0) return Promise.reject(new Error('No requests to put on the form'));
  if (invs.length === 1) return draftFromInvestigation(invs[0], patient);
  const first = invs[0];
  return draftFromParts({
    patientId: first.patientId,
    patient,
    fallbackName: first.patientName,
    fallbackHospitalNumber: invs.map(i => i.hospitalNumber).find(Boolean),
    hospitalId: first.hospitalId,
  }, invs.map(inv => ({
    priority: invPriority(inv.priority),
    tests: investigationTests(inv),
    clinicalInfo: inv.clinicalDetails,
    fasting: inv.fasting,
    requestedAt: new Date(inv.requestedAt),
    requestedBy: inv.requestedBy,
    requestedByName: inv.requestedByName,
    reference: inv.id.replace(/^inv_/, '').slice(0, 8).toUpperCase(),
  })));
}

/** One form for several lab requests of the same patient (the Laboratory page's patient card). */
export function draftFromLabRequests(reqs: LabRequest[], patient?: Patient | null): Promise<LabRequestFormDraft> {
  if (reqs.length === 0) return Promise.reject(new Error('No requests to put on the form'));
  if (reqs.length === 1) return draftFromLabRequest(reqs[0], patient);
  const first = reqs[0];
  return draftFromParts({
    patientId: first.patientId,
    patient,
    fallbackName: first.patientName,
    fallbackHospitalNumber: reqs.map(r => r.hospitalNumber).find(Boolean),
    hospitalId: first.hospitalId,
  }, reqs.map(r => ({
    priority: invPriority(r.priority),
    tests: r.tests.map(t => ({ name: t.name, specimen: t.specimen })),
    clinicalInfo: r.clinicalInfo,
    requestedAt: new Date(r.requestedAt),
    requestedBy: r.requestedBy,
    reference: r.id.slice(0, 8).toUpperCase(),
  })));
}
