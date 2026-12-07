/**
 * Surgical readiness: ONE answer to "is this patient ready?", computed from
 * the records themselves (procedure review, investigations, stored consent
 * and payment documents, the estimate, the pre-anaesthetic review, the
 * booking approval) — never from localStorage ticks or `surgery.status`.
 *
 * Two gates read it:
 *   stage 'booking'  — what must be true before the booking is approved
 *   stage 'theatre'  — everything, before Start Surgery
 * An item is 'missing' (blocks), 'warning' (shown, does not block) or 'done'.
 * Pure: the loader (readinessData.ts) gathers the records.
 */
import type { Investigation, PreoperativeAssessment, ScannedDocument, Surgery } from '../../../types';
import type { StoredProcedureReview } from '../../clinical/procedureReview/types';
import { counsellingGaps } from '../../clinical/procedureReview/consent';
import { findSurgeryAttachment, E_CONSENT_FIELD } from '../services/surgeryAttachments';
import { consentState } from '../preop/consentRecord';
import type { PeriopSubstanceRisk } from '../../substance-use/services/periopRisk';
import type { PatientDocument } from '../../patient-record/documents';
import { documentProvenance, reportDocumentsForSurgery, reportsOnFile } from './documentEvidence';

export type ReadinessStatus = 'done' | 'missing' | 'warning';
export type ReadinessStage = 'booking' | 'theatre';

export interface ReadinessItem {
  id: ReadinessItemId;
  label: string;
  status: ReadinessStatus;
  detail?: string;
  /** Where to go to fix it (an app route). */
  link?: string;
  /** The Surgical Workflow section that fixes it, when it is one. */
  section?: string;
  /** The raw values behind the item (the unreviewed red flags). */
  values?: string[];
}

export type ReadinessItemId =
  | 'review' | 'consent_decision' | 'counselling' | 'red_flags' | 'investigations'
  | 'consent_form' | 'payment' | 'estimate' | 'booking' | 'preanaesthetic' | 'conference' | 'substance_use';

export interface Readiness {
  ready: boolean;
  items: ReadinessItem[];
  /** Labels of the missing items, for toasts and the override record. */
  missing: string[];
}

export interface ReadinessInput {
  surgery: Surgery;
  /** The surgery's pre-op procedure review (procedureLink.preOpReviewFor), if any. */
  review?: { encounterId: string; review: StoredProcedureReview } | null;
  /** The patient's investigations; filtered here to those for this operation. */
  investigations: Investigation[];
  /** Documents stored against the surgery (scannedDocuments with encounterId = surgery id): consent and payment. */
  documents: ScannedDocument[];
  /**
   * The patient's documents and pictures (patient-record getPatientDocuments,
   * with this surgery's links marked). A requested investigation whose report
   * is on file here, wherever it was scanned, is not "awaiting" (documentEvidence).
   */
  patientDocuments?: PatientDocument[];
  /** Pre-anaesthetic reviews for this surgery (newest wins). */
  preAnaesthetic: PreoperativeAssessment[];
  /** Substance use as a peri-operative risk (substance-use/services/periopRisk). Never blocks. */
  substanceRisks?: PeriopSubstanceRisk[];
  stage?: ReadinessStage;
}

const DAY = 86_400_000;
/** Statuses the old flow set only after a booking was approved. */
const LEGACY_BOOKED_STATUSES: Surgery['status'][] = ['scheduled', 'in-progress', 'completed'];
const time = (d: unknown) => { const t = new Date(d as string).getTime(); return Number.isNaN(t) ? 0 : t; };

/** Investigations that belong to this operation: requested from 90 days before the case was opened. */
export function investigationsForSurgery(surgery: Surgery, all: Investigation[]): Investigation[] {
  const from = time(surgery.createdAt) - 90 * DAY;
  return all.filter(i => i.patientId === surgery.patientId && i.status !== 'cancelled'
    && time(i.requestedAt ?? i.createdAt) >= from);
}

const resultBack = (i: Investigation) => i.status === 'completed'
  || (i.results?.length ?? 0) > 0
  || !!(i as unknown as { result?: string }).result;

const ABNORMAL_FLAGS = new Set(['L', 'H', 'LL', 'HH', 'A', 'low', 'high', 'critical']);
const abnormal = (i: Investigation) => (i.results ?? []).some(r =>
  r.isAbnormal === true || (r.flag && ABNORMAL_FLAGS.has(r.flag))
  || (r.status && r.status !== 'normal'));

const nameOf = (i: Investigation) => i.typeName || i.name || String(i.type).replace(/_/g, ' ');

/** Red flags on the review that the clinician has not reviewed (or that changed since). */
export function unresolvedRedFlags(surgery: Surgery, review: StoredProcedureReview | undefined): string[] {
  const reds = (review?.flags ?? []).filter(f => f.level === 'red').map(f => `${f.fieldLabel}: ${f.answerLabel}`);
  if (!reds.length) return [];
  const reviewed = new Set(surgery.redFlagReview?.flags ?? []);
  return reds.filter(r => !reviewed.has(r));
}

export const CONSENT_LABEL = 'Signed consent (on screen or paper)';

/**
 * The consent item: satisfied by a signed e-consent (the current version, with
 * the consent text unchanged since it was signed) or an uploaded signed paper
 * consent — whichever is newest. A recorded withdrawal stops both until a new
 * consent is signed or uploaded after it.
 */
export function consentItem(surgery: Surgery, documents: ScannedDocument[]): Pick<ReadinessItem, 'status' | 'detail'> {
  const doc = findSurgeryAttachment(documents, surgery.id, 'consent');
  const pkg = surgery.preopPackage;
  const state = consentState(pkg);
  if (state.withdrawnAt && (!doc || time(doc.createdAt) <= time(state.withdrawnAt))) {
    return { status: 'missing', detail: `The patient withdrew consent on ${new Date(state.withdrawnAt).toISOString().slice(0, 10)}: a new consent must be signed` };
  }
  if (!doc) return { status: 'missing', detail: 'Not signed: sign on screen in the pre-op package, or upload the signed paper copy' };
  const recordId = (doc.extractedFields ?? []).find(f => f.key === E_CONSENT_FIELD)?.value;
  if (!recordId) return { status: 'done', detail: `Paper consent uploaded: ${doc.title}` };
  const rec = pkg?.consents.find(c => c.id === recordId);
  if (!rec || rec.status !== 'signed') return { status: 'missing', detail: 'The signed e-consent is no longer in force: sign a new version' };
  if (state.changedSinceSigning) return { status: 'missing', detail: `The consent changed after version ${rec.version} was signed: the patient must sign a new version` };
  return { status: 'done', detail: `E-consent version ${rec.version} signed ${rec.signedAt.slice(0, 10)}` };
}

export function surgicalReadiness(input: ReadinessInput): Readiness {
  const { surgery } = input;
  const stage = input.stage ?? 'theatre';
  const wf = `/surgery/workflow/${surgery.patientId}?edit=${surgery.id}`;
  const prLink = (phase = 'pre_op') => `/patients/${surgery.patientId}/procedure-review?phase=${phase}${input.review ? `&module=${input.review.review.moduleId}` : ''}`;
  const items: ReadinessItem[] = [];
  const add = (i: ReadinessItem) => items.push(i);

  // ── Procedure review, consent decision, counselling, red flags ────────────
  const r = input.review?.review;
  if (!r) {
    add({ id: 'review', label: 'Pre-operative procedure review', status: 'missing', detail: 'No pre-operative review recorded for this patient', link: prLink() });
  } else {
    const signed = r.status === 'signed';
    add({
      id: 'review', label: 'Pre-operative procedure review', link: prLink(),
      status: signed ? 'done' : 'warning',
      detail: signed ? `Signed${r.signedByName ? ` by ${r.signedByName}` : ''}` : `Saved, ${r.status.replace(/_/g, ' ')} (not signed)`,
    });
    const d = r.counselling?.decision;
    add({
      id: 'consent_decision', label: 'Patient\'s decision', link: prLink(),
      status: d === 'consents' ? 'done' : 'missing',
      detail: d === 'consents' ? 'Consents to the operation' : d === 'declines' ? 'The patient declined' : d === 'wants_time' ? 'The patient wants more time' : 'Not recorded',
    });
    const gaps = counsellingGaps(r.counselling, r.consent);
    add({
      id: 'counselling', label: 'Counselling complete', link: prLink(),
      status: gaps.length ? 'missing' : 'done',
      detail: gaps.length ? gaps.join('; ') : 'All counselling points recorded',
    });
    const reds = (r.flags ?? []).filter(f => f.level === 'red');
    const open = unresolvedRedFlags(surgery, r);
    add({
      id: 'red_flags', label: 'Red flags reviewed', section: 'planning',
      status: open.length ? 'missing' : 'done', values: open,
      detail: open.length ? open.join('; ')
        : reds.length ? `${reds.length} red flag(s) reviewed: ${surgery.redFlagReview?.note ?? ''}`.trim() : 'No red flags',
    });
  }

  // ── Investigations ────────────────────────────────────────────────────────
  const invs = investigationsForSurgery(surgery, input.investigations);
  const docs = input.patientDocuments ?? [];
  if (!invs.length) {
    const reports = reportDocumentsForSurgery(surgery, docs);
    add({
      id: 'investigations', label: 'Investigation results', status: 'warning', section: 'investigations',
      detail: reports.length ? `No investigations requested; ${reports.length} report(s) on file, newest: ${reports[0].title} (${documentProvenance(reports[0])})` : 'No investigations requested',
    });
  } else {
    const noValues = invs.filter(i => !resultBack(i));
    // A report on file (scanned on a ward round, a lab slip, an upload) answers the request.
    const onFile = reportsOnFile(surgery, noValues, docs);
    const pending = noValues.filter(i => !onFile.has(i.id));
    const bad = invs.filter(i => resultBack(i) && abnormal(i));
    const fileText = [...onFile.entries()].map(([id, d]) => `${nameOf(invs.find(i => i.id === id)!)}: ${d.title} (${documentProvenance(d)})`);
    const base = pending.length ? `Awaiting ${pending.length} of ${invs.length}: ${pending.map(nameOf).join(', ')}`
      : bad.length ? `All back; abnormal: ${bad.map(nameOf).join(', ')}` : `All ${invs.length} back`;
    const onFileText = onFile.size ? `Report on file, values not entered (read the report): ${fileText.join('; ')}` : '';
    add({
      id: 'investigations', label: 'Investigation results', section: 'investigations',
      status: pending.length ? 'missing' : bad.length || onFile.size ? 'warning' : 'done',
      detail: [base, onFileText].filter(Boolean).join('. '),
      ...(onFile.size ? { values: fileText } : {}),
    });
  }

  // ── Substance use (a warning, never a block) ─────────────────────────────
  const sub = input.substanceRisks ?? [];
  if (sub.length) {
    add({
      id: 'substance_use', label: 'Substance use: peri-operative risk', status: 'warning',
      detail: sub.map(r => `${r.label}. ${r.detail}`).join(' · '), values: sub.map(r => r.label),
      link: `/substance-use?patientId=${encodeURIComponent(surgery.patientId)}`,
    });
  }

  // ── Consent form, payment, estimate ──────────────────────────────────────
  add({ id: 'consent_form', label: CONSENT_LABEL, section: 'documents', ...consentItem(surgery, input.documents) });
  const payment = findSurgeryAttachment(input.documents, surgery.id, 'payment');
  add({ id: 'payment', label: 'Payment evidence uploaded', status: payment ? 'done' : 'missing', section: 'uploads', detail: payment ? payment.title : undefined });
  const fees = (surgery.surgeonFee ?? 0) + (surgery.anaesthesiaFee ?? 0);
  add({ id: 'estimate', label: 'Cost estimate', status: fees > 0 ? 'done' : 'missing', section: 'estimates', detail: fees > 0 ? undefined : 'No fees entered' });

  // ── Theatre-only items ───────────────────────────────────────────────────
  if (stage === 'theatre') {
    // A case booked before the approval record existed was approved under the
    // old flow (status went to 'scheduled'). Don't block it; ask for the
    // approval to be recorded again.
    const legacyBooked = !surgery.bookingApproval && LEGACY_BOOKED_STATUSES.includes(surgery.status);
    add({
      id: 'booking', label: 'Booking approved', section: 'booking',
      status: surgery.bookingApproval ? 'done' : legacyBooked ? 'warning' : 'missing',
      detail: surgery.bookingApproval
        ? `Approved${surgery.bookingApproval.byName ? ` by ${surgery.bookingApproval.byName}` : ''}`
        : legacyBooked ? 'Booked before approvals were recorded: approve again to record who approved it' : undefined,
    });
    const pa = [...input.preAnaesthetic].filter(a => a.surgeryId === surgery.id)
      .sort((a, b) => time(b.updatedAt ?? b.createdAt) - time(a.updatedAt ?? a.createdAt))[0];
    add({
      id: 'preanaesthetic', label: 'Pre-anaesthetic review: fit', section: 'preanaesthetic',
      status: pa?.fitnessGrade === 'fit' ? 'done' : 'missing',
      detail: !pa ? 'Not done' : pa.fitnessGrade === 'fit' ? 'Fit for surgery' : pa.fitnessGrade === 'defer' ? 'Surgery deferred' : 'Needs optimisation',
    });
    if (surgery.needsConference) {
      add({ id: 'conference', label: 'Pre-surgical conference', section: 'conference', status: surgery.conferenceCompletedAt ? 'done' : 'missing' });
    }
  }

  for (const i of items) if (i.section && !i.link) i.link = `${wf}&tab=${i.section}`;
  const missing = items.filter(i => i.status === 'missing').map(i => i.label);
  return { ready: missing.length === 0, items, missing };
}
