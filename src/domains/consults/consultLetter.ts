/**
 * Inviting specialties into a patient's care: each ticked specialty has a
 * reason, a target (what the team hopes the specialty achieves) and an
 * urgency. From the record this builds the consult letter's content: who the
 * patient is, WHERE the patient is (hospital, ward, bed; or seen in clinic /
 * at home), and a short clinical summary. Pure.
 *
 *   consultData      the shared content (patient, location, summary, requester)
 *   consultText      one letter as plain text (WhatsApp / copy)
 *   consultSnapshot  the frozen content for the review-link viewer
 *   referralRows     one `referrals` row per specialty (synced; no new table)
 */
import type { Admission, Hospital, Patient, Referral, VitalSigns } from '../../types';
import type { ReviewSnapshot, SnapField, SnapSection } from '../review-share/snapshotTypes';
import { SNAPSHOT_VERSION } from '../review-share/snapshotTypes';

export type ConsultUrgency = 'routine' | 'urgent' | 'emergency';
export const URGENCY_LABEL: Record<ConsultUrgency, string> = { routine: 'Routine', urgent: 'Urgent (within 24 hours)', emergency: 'Emergency (please see now)' };

export interface ConsultInvite {
  specialty: string;
  reason: string;
  target: string;
  urgency: ConsultUrgency;
}

export interface ConsultSummaryInput {
  /** Diagnoses / impression, most important first. */
  diagnoses: string[];
  keyPoints: string[];
  medications: string[];
  allergies: string[];
  pendingInvestigations: string[];
  /** Latest results, open warnings and repeat tests (results handover block, owner 30 Dec 2026). */
  resultsHandover?: string[];
  latestVitals?: Pick<VitalSigns, 'temperature' | 'pulse' | 'bloodPressureSystolic' | 'bloodPressureDiastolic' | 'respiratoryRate' | 'oxygenSaturation' | 'recordedAt'> | null;
}

export interface ConsultData {
  patient: { name: string; hospitalNumber?: string; ageSex: string; phone?: string; address?: string };
  location: { setting: string; lines: string[] };
  summary: ConsultSummaryInput;
  requestedBy: { name: string; role?: string; phone?: string };
  hospital: { id: string; name: string; address?: string; phone?: string };
  now: Date;
}

const clean = (s?: string | null) => (s ?? '').replace(/\s+/g, ' ').trim();
const fmtDate = (d: Date | string | undefined) => {
  if (!d) return '';
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? '' : x.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

export function ageSexOf(p: Pick<Patient, 'dateOfBirth' | 'gender'>, now: Date): string {
  let age = '';
  if (p.dateOfBirth) {
    const dob = new Date(p.dateOfBirth);
    if (!Number.isNaN(dob.getTime())) {
      let y = now.getFullYear() - dob.getFullYear();
      const m = now.getMonth() - dob.getMonth();
      if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) y -= 1;
      age = y >= 1 ? `${y} years` : 'under 1 year';
    }
  }
  const sex = p.gender ? p.gender.charAt(0).toUpperCase() + p.gender.slice(1) : '';
  return [age, sex].filter(Boolean).join(' · ') || 'Age and sex not recorded';
}

/** Where the patient is: on a ward (with bed), or seen in clinic / at home. */
export function locationOf(admission: Admission | null | undefined, hospital: Pick<Hospital, 'name' | 'address' | 'city' | 'state'> | null | undefined, patient: Pick<Patient, 'address' | 'city' | 'state'>, homeCare = false) {
  const hospitalLine = hospital ? [hospital.name, [hospital.address, hospital.city, hospital.state].map(clean).filter(Boolean).join(', ')].filter(Boolean).join(' — ') : '';
  if (admission) {
    const ward = [clean(admission.wardName) || clean(admission.wardType), admission.bedNumber ? `bed ${clean(admission.bedNumber)}` : ''].filter(Boolean).join(', ');
    return {
      setting: 'Inpatient',
      lines: [
        ward ? `Ward: ${ward}` : 'Ward: not recorded',
        hospitalLine ? `Hospital: ${hospitalLine}` : '',
        admission.admissionDate ? `Admitted ${fmtDate(admission.admissionDate)}${admission.admissionNumber ? ` (admission ${clean(admission.admissionNumber)})` : ''}` : '',
      ].filter(Boolean),
    };
  }
  const home = [patient.address, patient.city, patient.state].map(clean).filter(Boolean).join(', ');
  return homeCare
    ? { setting: 'At home (home care)', lines: [home ? `Home address: ${home}` : 'Home address not recorded', hospitalLine ? `Care team: ${hospitalLine}` : ''].filter(Boolean) }
    : { setting: 'Outpatient', lines: [hospitalLine ? `Seen at: ${hospitalLine}` : '', home ? `Home address: ${home}` : ''].filter(Boolean) };
}

export function vitalsLine(v: ConsultSummaryInput['latestVitals']): string {
  if (!v) return '';
  const parts = [
    v.bloodPressureSystolic && v.bloodPressureDiastolic ? `BP ${v.bloodPressureSystolic}/${v.bloodPressureDiastolic} mmHg` : '',
    v.pulse ? `pulse ${v.pulse}/min` : '',
    v.respiratoryRate ? `RR ${v.respiratoryRate}/min` : '',
    v.temperature ? `temp ${v.temperature} °C` : '',
    v.oxygenSaturation ? `SpO2 ${v.oxygenSaturation}%` : '',
  ].filter(Boolean);
  return parts.length ? `${parts.join(', ')}${v.recordedAt ? ` (${fmtDate(v.recordedAt)})` : ''}` : '';
}

/** The problems with an invite, or null when it can be sent. */
export function inviteProblem(i: ConsultInvite): string | null {
  if (!clean(i.specialty)) return 'Name the specialty';
  if (!clean(i.reason)) return `Give the reason for ${clean(i.specialty)}`;
  if (!clean(i.target)) return `Give the target for ${clean(i.specialty)}`;
  return null;
}

/** The clinical summary as lines, shared by the letter, the PDF and the link. */
export function summaryLines(s: ConsultSummaryInput): { label: string; lines: string[] }[] {
  const v = vitalsLine(s.latestVitals);
  return [
    { label: 'Diagnosis / impression', lines: s.diagnoses.length ? s.diagnoses : ['Not yet recorded'] },
    { label: 'Key points', lines: s.keyPoints },
    { label: 'Current medicines', lines: s.medications.length ? s.medications : ['None recorded'] },
    { label: 'Allergies', lines: s.allergies.length ? s.allergies : ['None recorded'] },
    { label: 'Latest vital signs', lines: v ? [v] : [] },
    { label: 'Investigations awaited', lines: s.pendingInvestigations },
    { label: 'Latest results and repeat tests', lines: s.resultsHandover ?? [] },
  ].filter(x => x.lines.length > 0);
}

export function consultSubject(i: ConsultInvite, d: ConsultData): string {
  return `${i.urgency === 'routine' ? '' : `${i.urgency.toUpperCase()}: `}Request for ${clean(i.specialty)} consultation: ${d.patient.name}`;
}

/** One letter as plain text. */
export function consultText(i: ConsultInvite, d: ConsultData): string {
  const out: string[] = [
    `To: the ${clean(i.specialty)} team`,
    `From: ${d.requestedBy.name}${d.requestedBy.role ? ` (${d.requestedBy.role.replace(/_/g, ' ')})` : ''}, ${d.hospital.name}`,
    `Date: ${fmtDate(d.now)}`,
    '',
    consultSubject(i, d).toUpperCase(),
    `Urgency: ${URGENCY_LABEL[i.urgency]}`,
    '',
    `Patient: ${d.patient.name}${d.patient.hospitalNumber ? ` · Hospital no. ${d.patient.hospitalNumber}` : ''} · ${d.patient.ageSex}`,
    `Location: ${d.location.setting}`,
    ...d.location.lines.map(l => `  ${l}`),
    '',
    `Reason for the consultation: ${clean(i.reason)}`,
    `What we would like to achieve (target): ${clean(i.target)}`,
    '',
    'Clinical summary:',
  ];
  for (const s of summaryLines(d.summary)) {
    out.push(`${s.label}:`);
    for (const l of s.lines) out.push(`  - ${l}`);
  }
  out.push('', `Thank you for seeing this patient.`, `${d.requestedBy.name}${d.requestedBy.phone ? ` · ${d.requestedBy.phone}` : ''}`);
  return out.join('\n');
}

/** The frozen content for the review link (no photos). */
export function consultSnapshot(invites: ConsultInvite[], d: ConsultData): ReviewSnapshot {
  const fields: SnapField[] = [
    ...(d.patient.hospitalNumber ? [{ label: 'Hospital no.', value: d.patient.hospitalNumber }] : []),
    { label: 'Location', value: d.location.setting },
    ...d.location.lines.map(l => { const [label, ...rest] = l.split(': '); return rest.length ? { label, value: rest.join(': ') } : { label: 'Where', value: l }; }),
    { label: 'Requested by', value: `${d.requestedBy.name}${d.requestedBy.phone ? ` · ${d.requestedBy.phone}` : ''}` },
  ];
  const requests: SnapSection = {
    id: 'consult-requests',
    title: invites.length === 1 ? 'Consultation requested' : 'Consultations requested',
    items: invites.map(i => ({
      title: clean(i.specialty),
      status: URGENCY_LABEL[i.urgency],
      date: d.now.toISOString(),
      fields: [{ label: 'Reason', value: clean(i.reason) }, { label: 'Target', value: clean(i.target) }],
    })),
  };
  const summary: SnapSection = {
    id: 'consult-summary',
    title: 'Clinical summary',
    items: summaryLines(d.summary).map(s => ({ title: s.label, lines: s.lines })),
  };
  return {
    version: SNAPSHOT_VERSION,
    snapshotAt: d.now.toISOString(),
    heading: invites.length === 1 ? `Consultation request: ${clean(invites[0].specialty)}` : 'Consultation request',
    patient: { name: d.patient.name, summary: d.patient.ageSex, fields },
    alerts: { allergies: d.summary.allergies, conditions: [], medicines: [] },
    sections: [requests, summary],
    photos: { included: 0, total: 0, omitted: 0 },
  };
}

/** One synced `referrals` row per specialty, sharing a request number. */
export function referralRows(invites: ConsultInvite[], d: ConsultData, patientId: string, by: { id: string }, ids: { batch: string; id: (n: number) => string }): Referral[] {
  const iso = d.now.toISOString();
  const summaryText = summaryLines(d.summary).map(s => `${s.label}: ${s.lines.join('; ')}`).join('\n');
  return invites.map((i, n) => ({
    id: ids.id(n),
    referralNumber: ids.batch,
    patientId,
    patientName: d.patient.name,
    fromHospitalId: d.hospital.id,
    fromHospitalName: d.hospital.name,
    toSpecialty: clean(i.specialty),
    referralType: 'internal',
    status: 'pending',
    priority: i.urgency,
    referralDate: iso,
    reason: clean(i.reason),
    clinicalSummary: `Location: ${d.location.setting}${d.location.lines.length ? ` (${d.location.lines.join('; ')})` : ''}\n${summaryText}`,
    currentDiagnosis: d.summary.diagnoses.join('; ') || undefined,
    currentTreatment: d.summary.medications.join('; ') || undefined,
    relevantInvestigations: d.summary.pendingInvestigations.join('; ') || undefined,
    referralQuestions: `Target: ${clean(i.target)}`,
    referredBy: by.id,
    referredByName: d.requestedBy.name,
    attachments: [],
    createdAt: iso,
    updatedAt: iso,
  }));
}

/** "CON-20261221-4F2A": the request number shared by one batch of invites. */
export const consultBatchNumber = (now: Date, rand: string) =>
  `CON-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${rand.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase()}`;
