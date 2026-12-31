/**
 * Persistence for procedure reviews.
 *
 * A review is an ordinary clinicalEncounters row carrying a `procedureReview`
 * block — the clerking's pattern exactly. Offline-first through Dexie, mirrored
 * to Supabase on the existing sync path (procedureReview → procedure_review
 * JSONB by the generic camelCase / snake_case conversion), audited, and
 * governed by the SAME lifecycle rules as the clerking (lifecycle.ts:
 * assertCanEditRecord / assertCanSubmitRecord / assertCanMarkErrorRecord):
 * versioned saves, draft → pending_review → signed, entered-in-error.
 *
 * The plan goes to the consultant through the scribe's own submitPlan, so the
 * approval queue, the TreatmentPlan it becomes and the implementation log are
 * the existing ones.
 */
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../../database';
import { syncRecord } from '../../../services/cloudSyncService';
import { logAuditEvent } from '../../../services/auditService';
import type { ClinicalEncounter, User } from '../../../types';
import {
  assertCanEditRecord, assertCanMarkErrorRecord, assertCanSubmitRecord, ClerkingError, encounterStatusFor,
} from '../clerking/lifecycle';
import { actorOf } from '../services/clerkingService';
import { submitPlan } from '../scribe/scribeService';
import type { EncounterAnswers } from '../data/encounterModel';
import type { PDFPatientInfo } from '../../../utils/pdfUtils';
import type { CounsellingRecord, PlanEdits, ProtocolDraft, ReviewPhase, StoredProcedureReview } from './types';
import type { ReviewMeasurementPhoto } from './photoMeasure';
import { getModule } from './registry';
import { computeReview, toStored, type ComputeInput } from './compute';
import { seriesFromAssessments } from './woundLink';
import { priorReviewsFrom, proseFromReview, reviewTooLarge } from './records';
import { composeTemplate, reviewPatientFrom } from './engine';
import { governanceNotes, signingGate } from './governance';
import { phaseDefinition } from './phases';
import { putRiskRows } from '../../riskScores/service';
import { buildRiskRecord, riskRecordId } from '../../riskScores/riskAssessments';
import type { RiskContext } from '../../riskScores/records';
import { saveLinkedRecords } from './linkedRecords';
import { isApproved, type DressingProtocolRecord } from './dressingProtocol';
import { buildCarePlanSummary } from './summaryPdf';
import { noteFromSummary } from './summaryNote';
import { buildLatestResults, latestResultsBullets } from './latestResults';
import { loadLabSources } from '../../patient-record/service';
import { mergedInvestigations } from '../../patient-record/labs';
import { conditionMeals } from './condition/nutrition';
import { conditionMealRun, type ConditionMealRun } from './condition/mealPlan';
import { saveReviewMealPlan } from './reviewMealPlanRecord';
import { readConditionInputs } from './condition/inputs';

export type ReviewedEncounter = ClinicalEncounter & { procedureReview: StoredProcedureReview };

const nowIso = () => new Date().toISOString();

async function write(enc: ClinicalEncounter) {
  await db.clinicalEncounters.put(enc);
  await syncRecord('clinicalEncounters', enc as unknown as Record<string, unknown>);
}

/** Every procedure review of a patient, newest first. */
export async function listReviews(patientId: string): Promise<ReviewedEncounter[]> {
  const all = await db.clinicalEncounters.where('patientId').equals(patientId).toArray();
  return all
    .filter((e): e is ReviewedEncounter => !!e.procedureReview)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export interface SaveReviewInput {
  id?: string;
  version?: number;
  patientId: string;
  hospitalId?: string;
  moduleId: string;
  phase: ReviewPhase;
  answers: EncounterAnswers;
  otherText?: Record<string, string>;
  planEdits?: PlanEdits;
  counselling: CounsellingRecord;
  pdfPatient: PDFPatientInfo;
  hospitalName?: string;
  linkedWoundId?: string;
  /** The photograph measured on in this review (kept with the review; see photoMeasure). */
  measurementPhoto?: ReviewMeasurementPhoto | null;
  previousEncounterId?: string;
}

/** Everything the pure pipeline needs, gathered from the database. */
async function computeInputFor(input: SaveReviewInput, user: User, ts: string): Promise<ComputeInput> {
  const module = getModule(input.moduleId);
  if (!module) throw new ClerkingError(`Unknown procedure template: ${input.moduleId}`, 400);
  if (!module.phases.includes(input.phase)) throw new ClerkingError(`${module.name} has no ${phaseDefinition(input.phase).label.toLowerCase()}`, 400);
  const [patient, encounters] = await Promise.all([
    db.patients.get(input.patientId),
    db.clinicalEncounters.where('patientId').equals(input.patientId).toArray(),
  ]);
  const actor = actorOf(user);
  const prior = priorReviewsFrom(encounters, input.id);
  // A module with a protocol report reads the linked wound's measurements; a
  // condition review's follow-up reads the healing trend (the linked wound,
  // else the one the last review of the condition read) — as the form does.
  const conditionFollowUp = !!module.condition && input.phase === 'follow_up';
  const woundId = input.linkedWoundId ?? (conditionFollowUp ? prior.find(p => p.moduleId === module.id && p.linkedWoundId)?.linkedWoundId : undefined);
  const wantsSeries = !!module.protocolReport || conditionFollowUp;
  const protocolExtra = wantsSeries && woundId
    ? { linkedWoundId: woundId, woundSeries: seriesFromAssessments(await db.woundAssessments.where('woundId').equals(woundId).toArray()) }
    : wantsSeries ? {} : undefined;
  return {
    protocolExtra,
    module, phase: input.phase, answers: input.answers, otherText: input.otherText,
    patient: reviewPatientFrom(patient, new Date(ts)),
    prior,
    planEdits: input.planEdits, counselling: input.counselling, pdfPatient: input.pdfPatient,
    clinician: { id: actor.id, name: actor.name, role: actor.role as string | undefined },
    hospitalName: input.hospitalName, now: ts,
  };
}

/**
 * The encounter's note fields rewritten from the care plan summary (owner
 * 27 Dec; summaryNote.ts): used once the review is signed. The summary is
 * built from the stored review (its edited plan, follow-up and approved
 * dressing protocol) with the findings read again from its stored answers.
 * The nutrition targets and the full 7-day meal plan are in the note (owner
 * 30 Dec 2026); `out.mealRun` hands the week to the caller to save it as a
 * meal plan record.
 * Null when it cannot be built: the note then keeps the long text, and
 * signing is never blocked by it.
 */
export async function summaryNoteFields(enc: ReviewedEncounter, user: User, out?: { mealRun?: ConditionMealRun | null }): Promise<Partial<ClinicalEncounter> | null> {
  try {
    const r = enc.procedureReview;
    const ci = await computeInputFor({
      id: enc.id, patientId: enc.patientId, moduleId: r.moduleId, phase: r.phase, answers: r.answers, otherText: r.otherText,
      planEdits: r.planEdits, counselling: r.counselling, pdfPatient: { name: '', hospitalNumber: '' }, linkedWoundId: r.linkedWoundId,
    }, user, nowIso());
    const computed = computeReview(ci);
    const condition = ci.module.condition;
    const meals = condition ? conditionMeals(computed.context, readConditionInputs(computed.context, ci.module.id), condition) : null;
    // The 7-day meal plan is part of the care plan and so of the note (owner 30 Dec 2026).
    // A planner failure never stops signing: the note then points to the summary PDF.
    let mealRun: ConditionMealRun | null = null;
    try { mealRun = meals ? conditionMealRun(meals) : null; } catch (e) { console.warn('[procedure review] meal plan not built at signing', e); }
    if (out) out.mealRun = mealRun;
    const mealPlan = mealRun ? {
      days: mealRun.days, aimKcal: mealRun.aimKcal, aimProtein: mealRun.aimProtein, proteinRange: mealRun.proteinRange,
      ...(mealRun.tube ? { tube: mealRun.tube } : {}), ...(mealRun.childNote ? { childNote: mealRun.childNote } : {}),
    } : null;
    // A condition review: the latest reviewed results and corrections at signing (owner 30 Dec).
    const latestResults = condition ? await latestResultsAtSigning(enc.patientId, computed.context) : [];
    const doc = buildCarePlanSummary({
      module: ci.module, phase: r.phase, reading: computed.reading, review: r, patient: ci.pdfPatient, date: new Date(),
      otherText: r.otherText, meals, mealPlan, latestResults,
    });
    const note = noteFromSummary(doc, { mealPlanPrinted: !!meals?.allowed && !mealPlan });
    // Governed reviews: what was marked not applicable / not available, and the declined gaps, with the reasons.
    const fields = ci.module.governance ? composeTemplate(ci.module, r.phase).sections.flatMap(s => s.fields) : [];
    const marked = ci.module.governance ? governanceNotes(r.answers, id => fields.find(f => f.id === id)?.label ?? id) : [];
    return {
      historyOfPresentIllness: note.historyOfPresentIllness,
      physicalExamination: { ...(enc.physicalExamination ?? {}), additionalFindings: note.findings },
      treatmentPlan: note.treatmentPlan,
      notes: marked.length ? `${note.notes}\n\nMarked during the review:\n${marked.map(m => `- ${m}`).join('\n')}` : note.notes,
    };
  } catch (e) {
    console.warn('[procedure review] care plan summary note not built; the long note is kept', e);
    return null;
  }
}

/**
 * The latest reviewed results and corrections for the note, read when the
 * review is signed. Empty when they cannot be read: signing never waits on it.
 */
async function latestResultsAtSigning(patientId: string, ctx: { patient: { ageYears: number | null; sex: 'male' | 'female' | null }; answers: Record<string, unknown> }): Promise<string[]> {
  try {
    const { investigations, labRequests } = await loadLabSources(patientId);
    const num = (id: string) => { const v = Number(ctx.answers[id]); return ctx.answers[id] !== '' && ctx.answers[id] != null && Number.isFinite(v) && v > 0 ? v : null; };
    const now = new Date();
    return latestResultsBullets(buildLatestResults(mergedInvestigations(investigations, labRequests), {
      ageYears: ctx.patient.ageYears, sex: ctx.patient.sex,
      weightKg: num('core.weight_kg'), heightCm: num('core.height_cm'),
      naHighRisk: null, transfusionRisk: null, activeBleeding: null,
    }, now), now);
  } catch (e) {
    console.warn('[procedure review] latest results not added to the note', e);
    return [];
  }
}

/** Create (no id) or update a draft / pending review. */
export async function saveReview(input: SaveReviewInput, user: User): Promise<ReviewedEncounter> {
  const actor = actorOf(user);
  const ts = nowIso();
  const ci = await computeInputFor(input, user, ts);
  const computed = computeReview(ci);
  const prose = proseFromReview(ci.module, ci.phase, computed.reading, computed.plan);
  const type = phaseDefinition(input.phase).encounterType;

  if (!input.id) {
    const review = toStored(ci, computed, {
      status: 'draft', version: 1, createdBy: actor.id, createdByName: actor.name, createdByRole: actor.role as string | undefined,
      linkedWoundId: input.linkedWoundId,
      ...(input.measurementPhoto ? { measurementPhoto: input.measurementPhoto } : {}),
    });
    if (reviewTooLarge(review)) throw new ClerkingError('Review is too large to save', 400);
    const enc: ReviewedEncounter = {
      id: uuidv4(),
      patientId: input.patientId,
      hospitalId: input.hospitalId || user.hospitalId || 'hospital-1',
      type,
      status: encounterStatusFor('draft'),
      isFirstEncounter: false,
      previousEncounterId: input.previousEncounterId,
      chiefComplaint: '',
      diagnosis: [],
      ...prose,
      attendingClinician: user.id,
      startedAt: new Date(ts),
      createdAt: new Date(ts),
      updatedAt: new Date(ts),
      procedureReview: review,
    } as ReviewedEncounter;
    await write(enc);
    void logAuditEvent(user.id, 'create', 'clinical_encounters', enc.id, { newValue: { procedureReview: input.moduleId, phase: input.phase } });
    // A diabetic foot ulcer review also saves its Limb Salvage assessment (linkedRecords.ts).
    await saveLinkedRecords(enc, actor);
    return enc;
  }

  const existing = await db.clinicalEncounters.get(input.id);
  const prev = existing?.procedureReview;
  assertCanEditRecord(prev, input.version, actor);
  // A photo removed in the form (null) is dropped; one not mentioned (undefined) is kept.
  const { measurementPhoto: _keptPhoto, ...prevRest } = prev!;
  const measurementPhoto = input.measurementPhoto === undefined ? _keptPhoto : input.measurementPhoto ?? undefined;
  const review = toStored(ci, computed, {
    ...prevRest, version: prev!.version + 1, linkedWoundId: input.linkedWoundId ?? prev!.linkedWoundId,
    ...(measurementPhoto ? { measurementPhoto } : {}),
  });
  if (reviewTooLarge(review)) throw new ClerkingError('Review is too large to save', 400);
  const enc = {
    ...existing!, ...prose, type, status: encounterStatusFor(prev!.status), updatedAt: new Date(ts), procedureReview: review,
  } as ReviewedEncounter;
  await write(enc);
  await saveLinkedRecords(enc, actor);
  return enc;
}

/** Submit for review, or sign (when the role may sign) — the clerking's rules. */
export async function submitReview(id: string, version: number | undefined, user: User, sign = false): Promise<ReviewedEncounter> {
  const actor = actorOf(user);
  const existing = await db.clinicalEncounters.get(id);
  const prev = existing?.procedureReview;
  const status = assertCanSubmitRecord(prev, version, actor, sign);
  // Review governance (owner 28-29 Dec 2026): must-review items and treatment gaps block SIGNING.
  // A junior may submit for approval with items open; the list is saved with the submission.
  const mod = prev ? getModule(prev.moduleId) : undefined;
  let openAtSubmission: NonNullable<StoredProcedureReview['openAtSubmission']> | undefined;
  if (prev && mod?.governance?.phases.includes(prev.phase)) {
    const open = signingGate({ module: mod, phase: prev.phase, answers: prev.answers, plan: prev.plan, sections: composeTemplate(mod, prev.phase).sections });
    if (open.length && status === 'signed') throw new ClerkingError(`Before signing, ${open.length} item${open.length === 1 ? '' : 's'} must be reviewed: ${open.map(o => o.label).join('; ')}`, 409);
    if (status === 'pending_review') openAtSubmission = open.map(o => ({ kind: o.kind, id: o.id, label: o.label, ...(o.sectionTitle ? { sectionTitle: o.sectionTitle } : {}) }));
  }
  const ts = nowIso();
  const signed = status === 'signed';
  const enc = {
    ...existing!,
    status: encounterStatusFor(status),
    completedAt: signed ? new Date(ts) : existing!.completedAt,
    updatedAt: new Date(ts),
    procedureReview: {
      ...prev!, status, version: prev!.version + 1, submittedAt: prev!.submittedAt || ts,
      ...(status === 'pending_review' ? { openAtSubmission: openAtSubmission?.length ? openAtSubmission : undefined } : {}),
      signedBy: signed ? actor.id : undefined, signedByName: signed ? actor.name : undefined, signedAt: signed ? ts : undefined,
    },
  } as ReviewedEncounter;
  // Signed: the record keeps the care plan summary as the note (the full review stays in procedureReview).
  const meal: { mealRun?: ConditionMealRun | null } = {};
  if (signed) { const note = await summaryNoteFields(enc, user, meal); if (note) Object.assign(enc, note); }
  await write(enc);
  // Signing approves the review's 7-day meal plan: it is saved as the patient's meal plan (owner 30 Dec 2026).
  if (signed && meal.mealRun) await saveReviewMealPlan(enc, meal.mealRun, actor);
  void logAuditEvent(user.id, signed ? 'sign' : 'submit', 'clinical_encounters', id, { newValue: { status, version: enc.procedureReview.version } });
  // The linked Limb Salvage assessment follows the review's status (signed → completed).
  await saveLinkedRecords(enc, actor);
  // A signed review's Caprini and Braden join the one risk history (pre-op, post-op, or follow-up).
  if (signed) {
    const context: RiskContext = enc.procedureReview.phase === 'pre_op' ? 'pre_op' : enc.procedureReview.phase === 'post_op' ? 'post_op' : 'follow_up';
    const rows = enc.procedureReview.scores
      .filter(s => (s.id === 'caprini' || s.id === 'braden') && typeof s.total === 'number')
      .map(s => buildRiskRecord({
        id: riskRecordId(s.id as 'caprini' | 'braden', context, enc.id), type: s.id as 'caprini' | 'braden', score: s.total as number,
        patientId: enc.patientId, hospitalId: enc.hospitalId, context, encounterId: enc.id, at: ts,
        inputs: Object.fromEntries((s.detail ?? []).map(d => [d, true])), by: { id: actor.id, name: actor.name, role: actor.role ? String(actor.role) : undefined },
      }, uuidv4, ts));
    await putRiskRows(rows).catch(e => console.warn('[procedure review] risk rows not saved', e));
  }
  return enc;
}

/**
 * Keep a drafted protocol plan on the review (a new draft, an edit, or an
 * approval). Only while the review can still be edited: a signed review is
 * not changed; add a follow-up review instead. Drafting and editing follow the
 * review's edit rule (the author, or a registrar / consultant); approving is
 * checked by the caller (the approving roles) and needs only an open review.
 */
export async function setProtocolDraft(id: string, draft: ProtocolDraft, user: User, mode: 'edit' | 'approve' = 'edit'): Promise<ReviewedEncounter> {
  const existing = await db.clinicalEncounters.get(id);
  const prev = existing?.procedureReview;
  if (!existing || !prev) throw new ClerkingError('Encounter not found', 404);
  if (mode === 'edit') assertCanEditRecord(prev, prev.version, actorOf(user));
  else if (!['draft', 'pending_review'].includes(prev.status)) throw new ClerkingError('This review is signed. Add a follow-up review instead.', 409);
  const enc = {
    ...existing, updatedAt: new Date(nowIso()),
    procedureReview: { ...prev, protocolDraft: draft, version: prev.version + 1 },
  } as ReviewedEncounter;
  await write(enc);
  if (mode === 'approve') void logAuditEvent(user.id, 'approve', 'clinical_encounters', id, { newValue: { protocolDraft: draft.task } });
  return enc;
}

/**
 * Keep the reviewer's approved dressing protocol on the review. It is a
 * hand-over to the dressing team, not a change to the clinical record, so it
 * may be approved on a signed review too (as the plan is sent from one); never
 * on a review entered in error. Any edit in the form drops the approval, so
 * only an approved record arrives here.
 */
export async function setDressingProtocol(id: string, record: DressingProtocolRecord, user: User): Promise<ReviewedEncounter> {
  const existing = await db.clinicalEncounters.get(id);
  const prev = existing?.procedureReview;
  if (!existing || !prev) throw new ClerkingError('Encounter not found', 404);
  if (prev.status === 'entered_in_error') throw new ClerkingError('This encounter was marked entered in error', 409);
  if (!isApproved(record)) throw new ClerkingError('Approve the dressing protocol first', 400);
  const enc = {
    ...existing, updatedAt: new Date(nowIso()),
    procedureReview: { ...prev, dressingProtocol: record, version: prev.version + 1 },
  } as ReviewedEncounter;
  // A signed review's note is the summary: refresh it so it carries the approved protocol.
  if (prev.status === 'signed') { const note = await summaryNoteFields(enc, user); if (note) Object.assign(enc, note); }
  await write(enc);
  void logAuditEvent(user.id, 'approve', 'clinical_encounters', id, { newValue: { dressingProtocol: record.phase, days: record.days } });
  return enc;
}

/** Mark a review entered in error, with the reason. */
export async function markReviewInError(id: string, user: User, reason: string): Promise<ReviewedEncounter> {
  const existing = await db.clinicalEncounters.get(id);
  const prev = existing?.procedureReview;
  assertCanMarkErrorRecord(prev, actorOf(user), reason);
  const ts = nowIso();
  const enc = {
    ...existing!, status: encounterStatusFor('entered_in_error'), updatedAt: new Date(ts),
    procedureReview: { ...prev!, status: 'entered_in_error', errorReason: String(reason).trim().slice(0, 500), version: prev!.version + 1 },
  } as ReviewedEncounter;
  await write(enc);
  void logAuditEvent(user.id, 'entered_in_error', 'clinical_encounters', id, { newValue: { reason: String(reason).slice(0, 200) } });
  return enc;
}

/**
 * Send the review's plan to the consultant through the scribe's approval
 * queue. The submitted plan is the edited one; the scribe plan id is kept on
 * the review so the two can be followed either way.
 */
export async function submitReviewPlan(id: string, user: User): Promise<ReviewedEncounter> {
  const existing = await db.clinicalEncounters.get(id);
  const review = existing?.procedureReview;
  if (!existing || !review) throw new ClerkingError('Encounter not found', 404);
  if (review.status === 'entered_in_error') throw new ClerkingError('This encounter was marked entered in error', 409);
  const row = await submitPlan(existing.patientId, review.plan, [], user, existing.hospitalId);
  const enc = {
    ...existing, updatedAt: new Date(),
    procedureReview: { ...review, scribePlanId: row.id, scribePlanVersion: row.version, version: review.version + 1 },
  } as ReviewedEncounter;
  await write(enc);
  return enc;
}
