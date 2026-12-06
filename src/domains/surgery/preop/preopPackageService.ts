/**
 * The pre-op package from the database: build (idempotent), edit, request the
 * investigations, sign / withdraw the e-consent, print the blank consent.
 *
 * Entry points for other modules:
 *   buildPreopPackage(surgeryId, opts)    build or refresh one surgery's package
 *   createSurgeryFromPlanLine(args)       book an operation from an approved
 *                                         clerking-plan procedure line, and
 *                                         build its package (idempotent per line)
 *   bookProceduresFromApprovedPlan(plan, user)
 *                                         the clerking plan's hook: every approved
 *                                         procedure line with a template, booked
 */
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../../database';
import type { Surgery, User } from '../../../types';
import type { PDFPatientInfo } from '../../../utils/pdfUtils';
import { syncRecord } from '../../../services/cloudSyncService';
import { InvestigationRequestOps } from '../../../services/investigationRequestService';
import { getModule } from '../../clinical/procedureReview/registry';
import { reviewPatientFrom } from '../../clinical/procedureReview/engine';
import { periopSubstanceRisks } from '../../substance-use/services/periopRisk';
import { moduleForSurgery, preOpReviewFor } from '../journey/procedureLink';
import { investigationsForSurgery } from '../journey/readiness';
import { actorName, updateSurgery } from '../journey/surgeryWrite';
import {
  buildSurgeryAttachment, E_CONSENT_FIELD, findSurgeryAttachment, SURGERY_ATTACHMENT_FIELD,
  supersededAttachment, withdrawnAttachment,
} from '../services/surgeryAttachments';
import { buildPackageTemplate, type PackageInput } from './buildPackage';
import { applyTemplate, newPackage, rebuildPackage } from './packageOps';
import { addSignedConsent, freezeConsent, signingProblems, withdrawConsent, type ConsentSigningInput } from './consentRecord';
import { consentFileName, renderConsentPdf } from './consentPdf';
import { bundleItemsFor } from './investigationBundle';
import { hashOf, sha256Hex } from './sha256';
import type { PreopPackage, SignedConsentRecord } from './types';
import type { PlanLine } from '../../clinical/clerkingPlan/types';
import type { ClerkingPlanRecord } from '../../clinical/clerkingPlan/records';
import { patientFullName } from '../../../utils/patientName';

const nowIso = () => new Date().toISOString();
const actorOf = (u?: Pick<User, 'id' | 'firstName' | 'lastName'> | null) => (u ? { id: u.id, name: actorName(u) } : undefined);

async function gather(surgery: Surgery) {
  const [patient, encounters, substanceAssessments, detoxEpisodes, hospital, surgeon] = await Promise.all([
    db.patients.get(surgery.patientId),
    db.clinicalEncounters.where('patientId').equals(surgery.patientId).toArray(),
    db.substanceUseAssessments.where('patientId').equals(surgery.patientId).toArray(),
    db.detoxEpisodes.where('patientId').equals(surgery.patientId).toArray(),
    surgery.hospitalId ? db.hospitals.get(surgery.hospitalId) : Promise.resolve(undefined),
    surgery.surgeonId ? db.users.get(surgery.surgeonId) : Promise.resolve(undefined),
  ]);
  if (!patient) throw new Error('Patient not found on this device');
  const rev = preOpReviewFor(surgery, encounters);
  const module = (rev ? getModule(rev.procedureReview.moduleId) : undefined) ?? moduleForSurgery(surgery, encounters);
  const now = new Date();
  const medications = (patient.comorbidities ?? []).flatMap(c => c.medications ?? []);
  const reviewPatient = reviewPatientFrom(patient, now, { medications });
  const pdfPatient: PDFPatientInfo = {
    name: patientFullName(patient).trim(), hospitalNumber: patient.hospitalNumber || '',
    age: reviewPatient.ageYears ?? undefined, gender: patient.gender, phone: patient.phone,
  };
  const input: PackageInput = {
    surgery, patient: { ...reviewPatient, medications }, pdfPatient, module: module ?? null,
    review: rev?.procedureReview ?? null,
    substanceRisks: periopSubstanceRisks({ assessments: substanceAssessments, episodes: detoxEpisodes, social: null }),
    surgeonName: surgeon ? actorName(surgeon) : surgery.surgeon || undefined,
    hospitalName: hospital?.name,
  };
  return { input, review: rev, module, patient, hospital };
}

export interface BuildResult { surgery: Surgery; pending: boolean; created: boolean }

/**
 * Build the surgery's pre-op package, or refresh it. Idempotent: one package
 * per surgery; a rebuild never overwrites an edit (it is offered as a diff).
 * Also stores the link to the procedure module and review it was built from.
 */
export async function buildPreopPackage(
  surgeryId: string,
  opts: { user?: Pick<User, 'id' | 'firstName' | 'lastName'> | null; source?: PreopPackage['source'] } = {},
): Promise<BuildResult> {
  const surgery = await db.surgeries.get(surgeryId);
  if (!surgery) throw new Error('Surgery not found');
  const { input, review, module } = await gather(surgery);
  const template = buildPackageTemplate(input);
  const existing = surgery.preopPackage;
  let pkg: PreopPackage;
  let pending = false;
  if (!existing) {
    pkg = newPackage(template, opts.source ?? { kind: 'workflow' }, actorOf(opts.user), nowIso());
  } else {
    const r = rebuildPackage(existing, template);
    pkg = r.pkg;
    pending = r.pending;
  }
  const patch: Partial<Surgery> = { preopPackage: pkg };
  if (!surgery.procedureReviewModuleId && module) patch.procedureReviewModuleId = module.id;
  if (!surgery.reviewEncounterId && review) patch.reviewEncounterId = review.id;
  const unchanged = existing === pkg && !patch.procedureReviewModuleId && !patch.reviewEncounterId;
  const saved = unchanged ? surgery : await updateSurgery(surgeryId, patch);
  return { surgery: saved ?? surgery, pending, created: !existing };
}

/** Apply the pending template update (edits kept). */
export async function applyPendingTemplate(surgeryId: string, opts: { replaceConsent?: boolean } = {}): Promise<Surgery | undefined> {
  const s = await db.surgeries.get(surgeryId);
  if (!s?.preopPackage?.pendingTemplate) return s;
  return updateSurgery(surgeryId, { preopPackage: applyTemplate(s.preopPackage, s.preopPackage.pendingTemplate, opts) });
}

/** Store the clinician's edits. */
export async function savePreopPackage(surgeryId: string, pkg: PreopPackage): Promise<Surgery | undefined> {
  return updateSurgery(surgeryId, { preopPackage: pkg });
}

// ── Booking from the clerking plan ──────────────────────────────────────────

export interface PlanLineBooking {
  patientId: string;
  hospitalId?: string;
  /** db.clerkingPlans id and the approved procedure line. */
  planId: string;
  line: { id: string; text: string; procedureReviewModuleId?: string };
  /** The clerking encounter, for the stored review link when it is a procedure review. */
  encounterId?: string;
  scheduledDate?: Date;
  user: Pick<User, 'id' | 'firstName' | 'lastName' | 'hospitalId'>;
}

/**
 * Book the operation an approved clerking-plan procedure line proposes, and
 * build its pre-op package. Idempotent: calling it again for the same plan
 * line returns the surgery already booked (and refreshes its package).
 */
export async function createSurgeryFromPlanLine(a: PlanLineBooking): Promise<Surgery> {
  const mine = await db.surgeries.where('patientId').equals(a.patientId).toArray();
  const already = mine.find(s => s.preopPackage?.source.kind === 'clerking_plan'
    && s.preopPackage.source.planId === a.planId && s.preopPackage.source.lineId === a.line.id && s.status !== 'cancelled');
  if (already) return (await buildPreopPackage(already.id, { user: a.user })).surgery;
  const module = a.line.procedureReviewModuleId ? getModule(a.line.procedureReviewModuleId) : undefined;
  const now = new Date();
  const surgery: Surgery = {
    id: uuidv4(), patientId: a.patientId, hospitalId: a.hospitalId || a.user.hospitalId || '',
    procedureName: module?.consent?.procedureName ?? module?.name ?? a.line.text,
    type: 'elective', category: 'intermediate',
    preOperativeAssessment: { asaScore: 1, capriniScore: 0, mallampatiScore: 1, npoStatus: false, consentSigned: false, bloodTyped: false, investigations: [], riskFactors: [] },
    scheduledDate: a.scheduledDate ?? now, status: 'incomplete_preparation',
    surgeon: actorName(a.user) ?? '', surgeonId: a.user.id,
    ...(module ? { procedureReviewModuleId: module.id } : {}),
    createdAt: now, updatedAt: now,
  };
  await db.surgeries.add(surgery);
  void syncRecord('surgeries', surgery as unknown as Record<string, unknown>);
  return (await buildPreopPackage(surgery.id, { user: a.user, source: { kind: 'clerking_plan', planId: a.planId, lineId: a.line.id } })).surgery;
}

/** The approved plan lines that book an operation: procedure lines linked to a procedure-review template, not withheld. */
export function procedureLinesToBook(lines: Pick<PlanLine, 'id' | 'section' | 'text' | 'procedureReviewModuleId' | 'withheld'>[]) {
  return lines.filter(l => l.section === 'procedures' && !l.withheld && !!l.procedureReviewModuleId);
}

/**
 * THE HOOK for the clerking plan: call after a plan is approved (clerkingPlan/
 * service.ts approvePlan, with the saved record). Books each approved
 * procedure line's operation and builds its pre-op package. Idempotent per
 * plan line, so re-approving a new plan version never double-books.
 */
export async function bookProceduresFromApprovedPlan(
  plan: Pick<ClerkingPlanRecord, 'id' | 'patientId' | 'hospitalId' | 'encounterId' | 'approvals'>,
  user: PlanLineBooking['user'],
): Promise<Surgery[]> {
  const approved = plan.approvals[plan.approvals.length - 1];
  const out: Surgery[] = [];
  for (const line of procedureLinesToBook(approved?.lines ?? [])) {
    out.push(await createSurgeryFromPlanLine({
      patientId: plan.patientId, hospitalId: plan.hospitalId, planId: plan.id, encounterId: plan.encounterId,
      line: { id: line.id, text: line.text, procedureReviewModuleId: line.procedureReviewModuleId }, user,
    }));
  }
  return out;
}

// ── Investigations ──────────────────────────────────────────────────────────

/**
 * Request the package's investigations as one request bundle (only when the
 * clinician presses the button). Tests already requested for this operation
 * are not requested again.
 */
export async function requestPackageInvestigations(surgeryId: string, user: User): Promise<{ requested: number; skipped: string[] }> {
  const s = await db.surgeries.get(surgeryId);
  if (!s?.preopPackage) throw new Error('Build the pre-op package first');
  const all = await db.investigations.where('patientId').equals(s.patientId).toArray();
  const existing = investigationsForSurgery(s, all);
  const { items, skipped } = bundleItemsFor(s.preopPackage, existing);
  if (!items.length) return { requested: 0, skipped };
  const bundle = InvestigationRequestOps.newDraftBundle({
    patientId: s.patientId, hospitalId: s.hospitalId, requestedBy: user.id, requestedByName: actorName(user),
    encounterId: s.id, sourceModule: 'preoperative', diagnosis: `Pre-operative work-up: ${s.procedureName}`,
  });
  const saved = await InvestigationRequestOps.submitBundle({
    ...bundle, items, priority: s.type === 'emergency' ? 'urgent' : 'routine',
    clinicalNotes: `Pre-operative package for ${s.procedureName}`,
  });
  for (const i of saved.items) {
    if (!i.investigationId) continue;
    const row = await db.investigations.get(i.investigationId);
    if (row) void syncRecord('investigations', row as unknown as Record<string, unknown>);
  }
  void syncRecord('investigationRequestBundles', saved as unknown as Record<string, unknown>);
  await updateSurgery(s.id, {
    preopPackage: { ...s.preopPackage, investigationRequest: { bundleId: saved.id, at: nowIso(), by: user.id, codes: items.map(i => i.code) } },
  });
  return { requested: items.length, skipped };
}

// ── Consent ─────────────────────────────────────────────────────────────────

async function pdfContext(s: Surgery) {
  const { input } = await gather(s);
  return { patient: input.pdfPatient, hospitalName: input.hospitalName, surgeonName: input.surgeonName, ageYears: input.patient.ageYears };
}

/** The blank consent for printing and signing on paper. */
export async function downloadBlankConsent(surgeryId: string): Promise<void> {
  const s = await db.surgeries.get(surgeryId);
  if (!s?.preopPackage?.consent) throw new Error('There is no consent for this operation yet');
  const c = await pdfContext(s);
  renderConsentPdf({ draft: s.preopPackage.consent, patient: c.patient, hospitalName: c.hospitalName, surgeonName: c.surgeonName, scheduledDate: s.scheduledDate })
    .save(consentFileName(c.patient.name));
}

/**
 * Sign the consent on screen: validate, freeze and hash, render the signed
 * PDF, store it as the surgery's consent attachment (with the record id), and
 * record the version. An earlier signed version is superseded.
 *
 * expectDraftHash (a consent link's countersigning): refuse when the consent
 * text on this device is no longer the text the patient read and signed.
 */
export async function signConsent(
  surgeryId: string, input: ConsentSigningInput, user: User, opts: { expectDraftHash?: string } = {},
): Promise<SignedConsentRecord> {
  const s = await db.surgeries.get(surgeryId);
  if (!s?.preopPackage) throw new Error('Build the pre-op package first');
  if (opts.expectDraftHash !== undefined && (!s.preopPackage.consent || hashOf(s.preopPackage.consent) !== opts.expectDraftHash)) {
    throw new Error('The consent text has changed since the link was sent, so the patient signed a different text. Send the patient a new link.');
  }
  const c = await pdfContext(s);
  const problems = signingProblems(s.preopPackage.consent, input, c.ageYears);
  if (problems.length) throw new Error(`Complete first: ${problems.join('; ')}`);
  const at = nowIso();
  const actor = { id: user.id, name: actorName(user) };
  const { content, contentHash } = freezeConsent({ pkg: s.preopPackage, surgeryId: s.id, patientId: s.patientId, input, clinician: actor, at });
  const images = Object.fromEntries(input.signatures.filter(x => x.imageDataUrl).map(x => [x.role, x.imageDataUrl!]));
  const pdf = renderConsentPdf(
    { draft: content.draft, patient: c.patient, hospitalName: c.hospitalName, surgeonName: c.surgeonName, scheduledDate: s.scheduledDate },
    { content, contentHash, images },
  ).output('datauristring');
  const record: SignedConsentRecord = {
    id: uuidv4(), version: content.version, status: 'signed', content, contentHash, pdfHash: sha256Hex(pdf), signedAt: at,
  };
  const now = new Date();
  const doc = buildSurgeryAttachment({
    id: uuidv4(), pageId: uuidv4(), kind: 'consent',
    file: { name: consentFileName(c.patient.name, record.version), data: pdf },
    surgery: { id: s.id, procedureName: s.procedureName },
    patient: { id: s.patientId, name: c.patient.name, hospitalId: s.hospitalId || user.hospitalId },
    user: actor,
    extra: [
      { key: E_CONSENT_FIELD, label: 'E-consent record', value: record.id },
      { key: 'consentVersion', label: 'Consent version', value: String(record.version) },
      { key: 'contentSha256', label: 'Content SHA-256', value: contentHash },
    ],
    now,
  });
  doc.title = `Signed e-consent v${record.version} - ${s.procedureName}`;
  record.documentId = doc.id;
  // Earlier e-consent attachments stay in the record, marked superseded.
  const docs = await db.scannedDocuments.where('encounterId').equals(s.id).toArray();
  const older = docs.filter(d => (d.extractedFields ?? []).some(f => f.key === E_CONSENT_FIELD)
    && (d.extractedFields ?? []).find(f => f.key === SURGERY_ATTACHMENT_FIELD)?.value === 'consent');
  for (const o of older) {
    const u = supersededAttachment(o, now);
    await db.scannedDocuments.put(u);
    void syncRecord('scannedDocuments', u as unknown as Record<string, unknown>);
  }
  await db.scannedDocuments.add(doc);
  void syncRecord('scannedDocuments', doc as unknown as Record<string, unknown>);
  await updateSurgery(s.id, { preopPackage: addSignedConsent(s.preopPackage, record) });
  return record;
}

/** The patient withdrew consent: recorded on the package; every current consent document is withdrawn. */
export async function withdrawPatientConsent(surgeryId: string, reason: string, user: User): Promise<Surgery | undefined> {
  const s = await db.surgeries.get(surgeryId);
  if (!s?.preopPackage) throw new Error('No pre-op package');
  const pkg = withdrawConsent(s.preopPackage, reason, { id: user.id, name: actorName(user) }, nowIso());
  const docs = await db.scannedDocuments.where('encounterId').equals(s.id).toArray();
  const now = new Date();
  for (let d = findSurgeryAttachment(docs, s.id, 'consent'); d; d = findSurgeryAttachment(docs, s.id, 'consent')) {
    const u = withdrawnAttachment(d, now);
    docs.splice(docs.indexOf(d), 1, u);
    await db.scannedDocuments.put(u);
    void syncRecord('scannedDocuments', u as unknown as Record<string, unknown>);
  }
  return updateSurgery(s.id, { preopPackage: pkg });
}

/** Open a stored signed consent PDF. */
export async function signedConsentPdf(documentId: string): Promise<string | undefined> {
  return (await db.scannedDocuments.get(documentId))?.pdfDataUrl;
}
