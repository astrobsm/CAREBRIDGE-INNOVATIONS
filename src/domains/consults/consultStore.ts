/**
 * Reads what a consult letter needs from the device, saves the invites as
 * synced `referrals` rows, and makes the link (a review link carrying the
 * consult request only). The letter content itself is pure: consultLetter.ts.
 */
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../database/db';
import { syncRecord } from '../../services/cloudSyncService';
import { patientFullName } from '../../utils/patientName';
import { buildScribeSummary } from '../clinical/scribe/scribeSummary';
import { loadScribeSources } from '../clinical/scribe/scribeSources';
import { CONSULT_NOTE_PREFIX, createSnapshotShare, type CreatedShare } from '../review-share/shareService';
import type { ExpiryChoice } from '../review-share/shareCrypto';
import { loadResultsHandoverLines } from '../results/resultsHandoverStore';
import { ageSexOf, consultBatchNumber, consultSnapshot, locationOf, referralRows, type ConsultData, type ConsultInvite } from './consultLetter';

export interface Requester { id: string; name: string; role?: string; phone?: string; hospitalId?: string }

export async function loadConsultData(patientId: string, by: Requester, now = new Date()): Promise<ConsultData | null> {
  const src = await loadScribeSources(patientId);
  if (!src) return null;
  const { patient } = src;
  const admission = [...(src.admissions ?? [])].filter(a => a.status === 'active')
    .sort((a, b) => new Date(b.admissionDate || b.createdAt).getTime() - new Date(a.admissionDate || a.createdAt).getTime())[0] ?? null;
  const hospitalId = admission?.hospitalId || patient.registeredHospitalId || patient.hospitalId || by.hospitalId || '';
  const hospital = hospitalId ? await db.hospitals.get(hospitalId) : undefined;
  const homeCare = !admission && (await db.homeCareEnrolments.where('patientId').equals(patientId).toArray()).some(e => e.status === 'active');
  const summary = buildScribeSummary({ ...src, now });
  const facts = summary.facts;
  const diagnoses = [
    ...(admission?.admissionDiagnosis ? [admission.admissionDiagnosis] : []),
    ...(admission?.provisionalDiagnosis ?? []),
    ...summary.currentProblems,
    ...(facts.impression ? [facts.impression] : []),
  ].map(s => s.trim()).filter((s, i, a) => s && a.findIndex(x => x.toLowerCase() === s.toLowerCase()) === i).slice(0, 8);
  const allergies = [...new Set([...(patient.allergies ?? []), ...(admission?.allergies ?? []), ...facts.allergies.items].map(s => s.trim()).filter(Boolean))];
  const vitals = [...(src.vitals ?? [])].sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime())[0] ?? null;
  const resultsHandover = await loadResultsHandoverLines(patientId, now);
  return {
    patient: {
      name: patientFullName(patient, 'Patient'), hospitalNumber: patient.hospitalNumber || undefined, ageSex: ageSexOf(patient, now),
      phone: patient.phone || undefined, address: [patient.address, patient.city, patient.state].filter(Boolean).join(', ') || undefined,
    },
    location: locationOf(admission, hospital ?? null, patient, homeCare),
    summary: {
      diagnoses,
      keyPoints: summary.keyPoints.filter(k => k !== 'Patient data loaded').slice(0, 6),
      medications: summary.medications.slice(0, 12),
      allergies,
      pendingInvestigations: summary.pendingInvestigations.slice(0, 8),
      resultsHandover,
      latestVitals: vitals,
    },
    requestedBy: { name: by.name, role: by.role, phone: by.phone },
    hospital: { id: hospitalId, name: hospital?.name || 'AstroHEALTH', address: hospital ? [hospital.address, hospital.city, hospital.state].filter(Boolean).join(', ') : undefined, phone: hospital?.phone || undefined },
    now,
  };
}

/** Save the invites (one synced referrals row each); returns the request number. */
export async function saveConsultInvites(patientId: string, invites: ConsultInvite[], d: ConsultData, by: Requester): Promise<string> {
  const batch = consultBatchNumber(d.now, uuidv4());
  const rows = referralRows(invites, d, patientId, { id: by.id }, { batch, id: () => uuidv4() });
  await db.referrals.bulkPut(rows);
  for (const r of rows) await syncRecord('referrals', r as unknown as Record<string, unknown>);
  return batch;
}

export async function createConsultLink(patientId: string, invites: ConsultInvite[], d: ConsultData, by: Requester, o: { expiry: ExpiryChoice; withPin: boolean; consent: boolean; inviteeName?: string }): Promise<CreatedShare> {
  return createSnapshotShare({
    patientId, hospitalId: d.hospital.id || null, inviteeName: o.inviteeName,
    inviteeNote: `${CONSULT_NOTE_PREFIX} ${invites.map(i => i.specialty.trim()).join(', ')}`.slice(0, 200),
    expiry: o.expiry, withPin: o.withPin, consent: o.consent, sharedBy: { id: by.id, name: by.name },
    snapshot: consultSnapshot(invites, d), patientName: d.patient.name,
  });
}

/** The patient's earlier consult invites, newest first. */
export async function listConsultInvites(patientId: string) {
  return (await db.referrals.where('patientId').equals(patientId).toArray())
    .filter(r => r.referralNumber?.startsWith('CON-'))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
