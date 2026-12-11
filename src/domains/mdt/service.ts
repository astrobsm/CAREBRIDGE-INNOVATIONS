/**
 * MDT entries from the database: scan the note with Claude, save the entry
 * (with its photographs and its harmonisation proposal), decide each
 * recommendation into the plan, preview and approve the medication
 * harmonisation, and the harmonised prescription PDF.
 *
 * Offline-first: written to Dexie, then mirrored on the existing sync path.
 * Rules (owner decisions 2026-11-30):
 *   - our staff (doctor or nurse) record the entry; nothing from a scan is
 *     saved until the form is confirmed;
 *   - recommendations become plan items, and the medicines change, only on a
 *     doctor's decision (SIGN_ROLES, as the clerking plan's approval);
 *   - approval shows every write first (previewApproval), refuses an
 *     incomplete line or an unacknowledged major / contraindicated flag, and
 *     never deletes: superseded prescriptions keep their dispensing status,
 *     chart rows are ended, not removed; every step is audited.
 */
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../database';
import { pushMedicationChart, syncRecord } from '../../services/cloudSyncService';
import { mergeCharts } from '../medications/chartMerge';
import { logAuditEvent } from '../../services/auditService';
import { proxyVisionJsonText } from '../../services/aiProxy';
import type { Prescription, SafetyOverride, User } from '../../types';
import type { ClinicalPlanItem } from '../clinical/clerking/records';
import { actorOf } from '../clinical/services/clerkingService';
import { ClerkingError } from '../clinical/clerking/lifecycle';
import { canApprovePlan } from '../clinical/clerkingPlan/service';
import { renderReviewDocument } from '../clinical/procedureReview/pdf';
import { photoRows, syncPhotos, type CapturedPhoto } from '../photos/photoService';
import type { PatientPhoto } from '../photos/records';
import type { DailyMedicationChart } from '../medication-chart/types';
import { gatherCurrentMedications, harmonisationBasis, prescriptionIsCurrent, type CurrentMed } from './currentMeds';
import { buildEntry, type MdtEntryForm } from './entry';
import { reconcile } from './reconcile';
import { buildPrescriptionDocument } from './prescription';
import { previewFrom, type ApprovalPreview } from './approval';
import { MDT_SCAN_SYSTEM_PROMPT, MDT_SCAN_USER_TEXT, normaliseMdtScan, type MdtScanResult } from './scan';
import type { Harmonisation, LineApproval, MdtEntry } from './records';
import { confirmedReactions } from '../riskScores/adverseEvents';
import { prescribingAlertsText } from '../medications/safety/safetyItems';
import { patientFullName } from '../../utils/patientName';

const asRecord = (r: unknown) => r as Record<string, unknown>;

/** Who may decide recommendations and approve the harmonisation: the clerking plan's approvers (doctors). */
export const canApproveMdt = (user?: Pick<User, 'id' | 'role'> | null) => canApprovePlan(user);

async function put(e: MdtEntry): Promise<MdtEntry> {
  const next = { ...e, updatedAt: new Date().toISOString() };
  await db.mdtEntries.put(next);
  await syncRecord('mdtEntries', asRecord(next));
  return next;
}

export async function entriesForPatient(patientId: string): Promise<MdtEntry[]> {
  const rows = await db.mdtEntries.where('patientId').equals(patientId).toArray();
  return rows.sort((a, b) => b.reviewedAt.localeCompare(a.reviewedAt));
}

// ── Scan ───────────────────────────────────────────────────────────────────

/** Read up to three photographs of the note with Claude. Throws on transport failure (show aiFailureReason). */
export async function scanMdtNote(imageDataUrls: string[], signal?: AbortSignal): Promise<MdtScanResult> {
  const raw = await proxyVisionJsonText(imageDataUrls, MDT_SCAN_SYSTEM_PROMPT, MDT_SCAN_USER_TEXT, 3000, signal);
  return normaliseMdtScan(raw);
}

// ── Current medicines ──────────────────────────────────────────────────────

const sameLocalDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export interface MedContext {
  current: CurrentMed[];
  basis: Harmonisation['basis'];
  currentPrescriptions: Prescription[];
  todayCharts: DailyMedicationChart[];
}

/** Everything the harmonisation reads about one patient. */
export async function loadMedContext(patientId: string, now: Date = new Date()): Promise<MedContext> {
  const [patient, prescriptions, charts, clerkingPlans, encounters, admissions, vitals, investigations] = await Promise.all([
    db.patients.get(patientId),
    db.prescriptions.where('patientId').equals(patientId).toArray(),
    db.medicationCharts.where('patientId').equals(patientId).toArray(),
    db.clerkingPlans.where('patientId').equals(patientId).toArray(),
    db.clinicalEncounters.where('patientId').equals(patientId).toArray(),
    db.admissions.where('patientId').equals(patientId).toArray(),
    db.vitalSigns.where('patientId').equals(patientId).toArray(),
    db.investigations.where('patientId').equals(patientId).toArray(),
  ]);
  const current = gatherCurrentMedications({ prescriptions, charts, clerkingPlans, encounters, patient, now });
  const events = await db.adverseEvents.where('patientId').equals(patientId).toArray();
  const reactions = [
    ...confirmedReactions(events)
      .filter(r => r.kind === 'medication')
      .map(r => ({ eventId: r.eventId, agent: r.agent, ...(r.drugKey ? { drugKey: r.drugKey } : {}), effects: r.effects, severity: r.severity, at: r.at })),
    // Reported but not yet reviewed by a doctor: warnings, never refusals.
    ...events.filter(e => e.kind === 'medication' && e.status === 'reported' && e.drug)
      .map(e => ({ eventId: e.id, agent: e.drug as string, ...(e.drugKey ? { drugKey: e.drugKey } : {}), effects: e.effects.length ? e.effects : e.description ? [e.description] : [], severity: e.severity, at: e.onsetAt, reported: true })),
  ];
  const basis = { ...harmonisationBasis({ patient, admissions, encounters, vitals, investigations, now }), ...(reactions.length ? { adverseReactions: reactions } : {}) };
  return {
    current, basis,
    currentPrescriptions: prescriptions.filter(p => prescriptionIsCurrent(p, now)),
    todayCharts: charts.filter(c => sameLocalDay(new Date(c.chartDate), now)),
  };
}

// ── Save ───────────────────────────────────────────────────────────────────

/**
 * Save a confirmed entry: the scan photographs (patientPhotos, kind
 * 'document') and the entry with its harmonisation proposal, in one
 * transaction; then mirrored and audited.
 */
export async function saveMdtEntry(form: MdtEntryForm, user: User, opts: { patientId: string; hospitalId?: string; photos?: CapturedPhoto[]; unreadable?: string[] }): Promise<MdtEntry> {
  const now = new Date();
  const ctx = await loadMedContext(opts.patientId, now);
  const actor = actorOf(user);
  const id = uuidv4();
  const photos: PatientPhoto[] = opts.photos?.length
    ? photoRows(opts.photos, {
      patientId: opts.patientId, hospitalId: opts.hospitalId, kind: 'document', takenAt: new Date(form.reviewedAt).toISOString(),
      consentForPhotography: false, caption: `MDT note: ${form.specialty.trim()}${form.mdtDoctorName.trim() ? ` (${form.mdtDoctorName.trim()})` : ''}`,
    }, user)
    : [];
  const entry = buildEntry(form, {
    id, patientId: opts.patientId, hospitalId: opts.hospitalId, current: ctx.current, basis: ctx.basis,
    author: { id: actor.id, name: actor.name, role: actor.role ? String(actor.role) : undefined },
    scan: form.inputMode === 'scan' ? { photoIds: photos.map(p => p.id), unreadable: opts.unreadable ?? [], at: now.toISOString() } : undefined,
    now,
  });
  await db.transaction('rw', db.mdtEntries, db.patientPhotos, async () => {
    if (photos.length) await db.patientPhotos.bulkPut(photos);
    await db.mdtEntries.put(entry);
  });
  if (photos.length) await syncPhotos(photos, user);
  await syncRecord('mdtEntries', asRecord(entry));
  void logAuditEvent(user.id, 'create', 'mdt_entries', entry.id, {
    newValue: { specialty: entry.specialty, inputMode: entry.inputMode, prescriptions: entry.prescriptions.length, harmonisationStatus: entry.harmonisationStatus, flags: entry.harmonisation.flags.length },
  });
  return entry;
}

/** Rebuild the proposal against the medicines as they are now (before approval only). */
export async function refreshProposal(entryId: string, user: User): Promise<MdtEntry> {
  const e = await db.mdtEntries.get(entryId);
  if (!e) throw new Error('MDT entry not found');
  if (e.harmonisationStatus === 'approved') throw new ClerkingError('This harmonisation is already approved', 409);
  const ctx = await loadMedContext(e.patientId);
  const p = reconcile({ current: ctx.current, mdt: e.prescriptions, basis: ctx.basis, mdtLabel: `${e.specialty}, ${e.mdtDoctorName}` });
  const next = await put({ ...e, harmonisation: { ...e.harmonisation, proposedAt: new Date().toISOString(), lines: p.lines, flags: p.flags, basis: ctx.basis, approvals: undefined } });
  void logAuditEvent(user.id, 'update', 'mdt_entries', e.id, { newValue: { refreshed: true, lines: p.lines.length, flags: p.flags.length } });
  return next;
}

// ── Recommendations → the plan ─────────────────────────────────────────────

/**
 * Accept a recommendation / investigation into the plan (a clinicalPlanItem
 * the Today list and the problem view already show), or decline it. Doctors
 * only; once decided it is not decided again.
 */
export async function decideAdvice(
  entryId: string, adviceId: string, decision: 'accepted' | 'rejected', user: User, opts: { text?: string; problemId?: string } = {},
): Promise<MdtEntry> {
  if (!canApproveMdt(user)) throw new ClerkingError('Only a doctor can accept MDT recommendations into the plan.', 403);
  const e = await db.mdtEntries.get(entryId);
  if (!e) throw new Error('MDT entry not found');
  const list: 'recommendations' | 'investigations' = e.recommendations.some(a => a.id === adviceId) ? 'recommendations' : 'investigations';
  const advice = e[list].find(a => a.id === adviceId);
  if (!advice) throw new Error('Recommendation not found');
  if (advice.decision) throw new ClerkingError('Already decided', 409);
  const actor = actorOf(user);
  const at = new Date().toISOString();
  let item: ClinicalPlanItem | null = null;
  if (decision === 'accepted') {
    const text = (opts.text ?? advice.text).trim();
    if (!text) throw new Error('The recommendation is empty');
    item = {
      id: `mdt:${e.id}|${advice.id}`, patientId: e.patientId, hospitalId: e.hospitalId, encounterId: `mdt:${e.id}`, suggestionId: advice.id,
      kind: list === 'investigations' ? 'investigation' : 'treatment', text, reason: `MDT review: ${e.specialty} (${e.mdtDoctorName})`,
      source: 'mdt', status: 'pending', problemId: opts.problemId || undefined, createdAt: at, updatedAt: at,
    };
  }
  const nextAdvice = { ...advice, decision: { decision, by: user.id, byName: actor.name, at, ...(item ? { planItemId: item.id } : {}), ...(opts.problemId ? { problemId: opts.problemId } : {}), ...(opts.text && opts.text.trim() !== advice.text ? { text: opts.text.trim() } : {}) } };
  const next: MdtEntry = { ...e, [list]: e[list].map(a => (a.id === adviceId ? nextAdvice : a)), updatedAt: at };
  await db.transaction('rw', db.mdtEntries, db.clinicalPlanItems, async () => {
    if (item) await db.clinicalPlanItems.put(item);
    await db.mdtEntries.put(next);
  });
  if (item) await syncRecord('clinicalPlanItems', asRecord(item));
  await syncRecord('mdtEntries', asRecord(next));
  void logAuditEvent(user.id, decision === 'accepted' ? 'approve' : 'reject', 'mdt_entries', e.id, { newValue: { adviceId, kind: list, planItemId: item?.id ?? null } });
  return next;
}

// ── Harmonisation approval ─────────────────────────────────────────────────

export type { ApprovalPreview };

/** What approval would write, shown to the doctor before anything is written. */
export async function previewApproval(e: MdtEntry, approvals: LineApproval[], user: Pick<User, 'id' | 'firstName' | 'lastName' | 'role'>, now: Date = new Date()): Promise<ApprovalPreview> {
  const ctx = await loadMedContext(e.patientId, now);
  return previewFrom(e, approvals, ctx, { id: user.id, name: actorOf(user).name || user.id }, now, uuidv4);
}

/**
 * Approve: writes the harmonised prescription, marks the prescriptions it
 * replaces as superseded, ends / adds today's chart rows, and records the
 * approval on the entry — one transaction, then mirrored and audited.
 *
 * `safety`: the prescribing safety check (medications/safety) done in the
 * panel — the contraindications prescribed through, by drug name, are kept on
 * the new lines (Medication.safetyOverrides) and the note on the prescription.
 */
export async function approveHarmonisation(
  entryId: string, approvals: LineApproval[], acknowledgedFlagIds: string[], user: User,
  safety?: { overridesByDrug: Record<string, SafetyOverride[]>; note?: string },
): Promise<MdtEntry> {
  if (!canApproveMdt(user)) throw new ClerkingError('Only a doctor can approve the medication harmonisation.', 403);
  const e = await db.mdtEntries.get(entryId);
  if (!e) throw new Error('MDT entry not found');
  if (e.harmonisationStatus !== 'pending') throw new ClerkingError('There is no harmonisation awaiting approval on this entry', 409);
  const now = new Date();
  const actor = actorOf(user);
  const preview = await previewApproval(e, approvals, user, now);
  if (preview.problems.length) throw new ClerkingError(preview.problems[0], 400);
  const unacked = preview.mustAcknowledge.filter(f => !acknowledgedFlagIds.includes(f.id));
  if (unacked.length) throw new ClerkingError(`Acknowledge the safety flag first: ${unacked[0].message}`, 400);
  const { superseded, charts } = preview.changeSet;
  const prescription: Prescription = safety ? {
    ...preview.changeSet.prescription,
    medications: preview.changeSet.prescription.medications.map(m => {
      const o = safety.overridesByDrug[(m.name || '').trim().toLowerCase()] ?? [];
      return o.length ? { ...m, safetyOverrides: [...(m.safetyOverrides ?? []), ...o] } : m;
    }),
    notes: [preview.changeSet.prescription.notes, safety.note].filter(Boolean).join('\n'),
  } : preview.changeSet.prescription;
  const approvedAt = now.toISOString();
  const harmonisation: Harmonisation = {
    ...e.harmonisation, status: 'approved', approvals, approvedAt, approvedBy: user.id, approvedByName: actor.name, approvedByRole: user.role,
    acknowledgedFlagIds: preview.mustAcknowledge.map(f => f.id), flags: preview.flags, final: preview.final,
    prescriptionId: prescription.id, supersededPrescriptionIds: superseded.map(p => p.id), chartIds: charts.map(c => c.id),
  };
  const next: MdtEntry = { ...e, harmonisationStatus: 'approved', harmonisation, updatedAt: approvedAt };
  await db.transaction('rw', [db.mdtEntries, db.prescriptions, db.medicationCharts], async () => {
    await db.prescriptions.put(prescription);
    for (const p of superseded) await db.prescriptions.put(p);
    // Merged with the device's chart as it is now: a dose recorded since the preview is kept.
    for (const c of charts) {
      const fresh = await db.medicationCharts.get(c.id);
      await db.medicationCharts.put(fresh ? mergeCharts(fresh, c) : c);
    }
    await db.mdtEntries.put(next);
  });
  await syncRecord('prescriptions', asRecord(prescription));
  for (const p of superseded) await syncRecord('prescriptions', asRecord(p));
  for (const c of charts) await pushMedicationChart(c.id);
  await syncRecord('mdtEntries', asRecord(next));
  void logAuditEvent(user.id, 'approve', 'mdt_entries', e.id, {
    newValue: {
      harmonisation: 'approved', prescriptionId: prescription.id, superseded: superseded.map(p => p.id), charts: charts.map(c => c.id),
      lines: preview.final.map(f => `${f.action}:${f.drug}${f.edited ? ':edited' : ''}`), acknowledged: harmonisation.acknowledgedFlagIds,
    },
  });
  return next;
}

// ── PDF ────────────────────────────────────────────────────────────────────

export async function prescriptionPdf(e: MdtEntry) {
  const h = e.harmonisation;
  if (h.status !== 'approved' || !h.final) throw new Error('Approve the harmonisation first: the prescription is printed only after approval');
  const [patient, hospital] = await Promise.all([db.patients.get(e.patientId), e.hospitalId ? db.hospitals.get(e.hospitalId) : Promise.resolve(undefined)]);
  const d = buildPrescriptionDocument({
    entry: e, harmonisation: h, final: h.final, hospitalName: hospital?.name, date: new Date(h.approvedAt ?? Date.now()),
    prescribingAlerts: prescribingAlertsText(patient) || undefined,
    patient: { name: patient ? patientFullName(patient).trim() : 'Patient', hospitalNumber: patient?.hospitalNumber || '', age: h.basis.ageYears || undefined, gender: patient?.gender },
  });
  return { doc: renderReviewDocument(d), fileName: d.fileName };
}

export async function downloadPrescriptionPdf(entryId: string, user: User): Promise<void> {
  const e = await db.mdtEntries.get(entryId);
  if (!e) throw new Error('MDT entry not found');
  const { doc, fileName } = await prescriptionPdf(e);
  doc.save(fileName);
  if (e.harmonisation.pdfFileName !== fileName) await put({ ...e, harmonisation: { ...e.harmonisation, pdfFileName: fileName } });
  void logAuditEvent(user.id, 'export', 'mdt_entries', e.id, { newValue: { fileName } });
}
