/**
 * The MDT entry form → a checked MdtEntry with its harmonisation proposal.
 * Pure (the service passes the current medicines and the facts in).
 */
import { MDT_RX_ACTIONS, MDT_SETTINGS, type Harmonisation, type MdtAdvice, type MdtEntry, type MdtPrescriptionLine } from './records';
import { reconcile } from './reconcile';
import type { CurrentMed } from './currentMeds';

export interface MdtEntryForm {
  specialty: string;
  mdtDoctorName: string;
  mdtDoctorDesignation?: string;
  /** ISO or a datetime-local value. */
  reviewedAt: string;
  setting: MdtEntry['setting'];
  reason?: string;
  findings?: string;
  impression?: string;
  diagnoses: string[];
  recommendations: MdtAdvice[];
  investigations: MdtAdvice[];
  prescriptions: MdtPrescriptionLine[];
  followUp?: string;
  inputMode: MdtEntry['inputMode'];
  mdtMeetingId?: string;
  admissionId?: string;
}

export const emptyForm = (now: Date = new Date()): MdtEntryForm => ({
  specialty: '', mdtDoctorName: '', mdtDoctorDesignation: '', reviewedAt: now.toISOString(), setting: 'ward',
  reason: '', findings: '', impression: '', diagnoses: [], recommendations: [], investigations: [], prescriptions: [], followUp: '', inputMode: 'typed',
});

const t = (s?: string) => (s || '').trim();

/** Why the form cannot be saved yet (empty = it can). */
export function formProblems(f: MdtEntryForm, now: Date = new Date()): string[] {
  const out: string[] = [];
  if (!t(f.specialty)) out.push('Give the MDT doctor’s specialty');
  if (!t(f.mdtDoctorName)) out.push('Give the MDT doctor’s name');
  const at = new Date(f.reviewedAt);
  if (Number.isNaN(at.getTime())) out.push('Give the date and time of the review');
  else if (at.getTime() > now.getTime() + 5 * 60_000) out.push('The review date is in the future');
  if (!(MDT_SETTINGS as readonly string[]).includes(f.setting)) out.push('Choose the setting');
  const rx = f.prescriptions.filter(p => t(p.drug) || t(p.dose) || t(p.frequency));
  rx.forEach((p, i) => {
    if (!t(p.drug)) out.push(`Prescription line ${i + 1}: give the drug`);
    if (!(MDT_RX_ACTIONS as readonly string[]).includes(p.action)) out.push(`Prescription line ${i + 1}: start, continue, change or stop?`);
  });
  const hasContent = [f.findings, f.impression, f.reason].some(x => t(x)) || f.diagnoses.some(x => t(x))
    || f.recommendations.some(a => t(a.text)) || f.investigations.some(a => t(a.text)) || rx.length > 0;
  if (!hasContent) out.push('Record what the MDT doctor found or advised');
  return out;
}

export interface BuildEntryContext {
  id: string;
  patientId: string;
  hospitalId?: string;
  current: CurrentMed[];
  basis: Harmonisation['basis'];
  author: { id: string; name?: string; role?: string };
  scan?: MdtEntry['scan'];
  now: Date;
}

/** A saved entry from a checked form: blank lines dropped, text trimmed, the harmonisation proposed. */
export function buildEntry(f: MdtEntryForm, c: BuildEntryContext): MdtEntry {
  const problems = formProblems(f, c.now);
  if (problems.length) throw new Error(problems[0]);
  const advice = (xs: MdtAdvice[]) => xs.map(a => ({ ...a, text: t(a.text) })).filter(a => a.text);
  const prescriptions = f.prescriptions.filter(p => t(p.drug)).map(p => {
    const line: MdtPrescriptionLine = { id: p.id, action: p.action, drug: t(p.drug) };
    for (const k of ['dose', 'route', 'frequency', 'duration', 'indication', 'note'] as const) if (t(p[k])) line[k] = t(p[k]);
    if (p.unreadable) line.unreadable = true;
    return line;
  });
  const mdtLabel = `${t(f.specialty)}, ${t(f.mdtDoctorName)}`;
  const proposal = reconcile({ current: c.current, mdt: prescriptions, basis: c.basis, mdtLabel });
  // Nothing to approve when the MDT prescribed nothing: the current list stands.
  const status: Harmonisation['status'] = prescriptions.length ? 'pending' : 'not_needed';
  const ts = c.now.toISOString();
  return {
    id: c.id, patientId: c.patientId, ...(c.hospitalId ? { hospitalId: c.hospitalId } : {}),
    ...(f.admissionId ? { admissionId: f.admissionId } : {}), ...(f.mdtMeetingId ? { mdtMeetingId: f.mdtMeetingId } : {}),
    specialty: t(f.specialty), mdtDoctorName: t(f.mdtDoctorName), ...(t(f.mdtDoctorDesignation) ? { mdtDoctorDesignation: t(f.mdtDoctorDesignation) } : {}),
    reviewedAt: new Date(f.reviewedAt).toISOString(), setting: f.setting,
    ...(t(f.reason) ? { reason: t(f.reason) } : {}), ...(t(f.findings) ? { findings: t(f.findings) } : {}), ...(t(f.impression) ? { impression: t(f.impression) } : {}),
    diagnoses: f.diagnoses.map(t).filter(Boolean),
    recommendations: advice(f.recommendations), investigations: advice(f.investigations), prescriptions,
    ...(t(f.followUp) ? { followUp: t(f.followUp) } : {}),
    inputMode: f.inputMode, ...(c.scan ? { scan: c.scan } : {}),
    harmonisationStatus: status,
    harmonisation: { status, proposedAt: ts, lines: proposal.lines, flags: proposal.flags, basis: c.basis },
    authorId: c.author.id, ...(c.author.name ? { authorName: c.author.name } : {}), ...(c.author.role ? { authorRole: c.author.role } : {}),
    createdAt: ts, updatedAt: ts,
  };
}
