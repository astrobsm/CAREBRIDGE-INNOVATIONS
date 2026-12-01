/**
 * Persistence for structured clerking: initial clerking, follow-up encounters
 * and the problem list / plan they feed.
 *
 * Offline-first through Dexie with the Supabase mirror on the existing sync
 * path. The encounter is an ordinary clinicalEncounters row carrying a
 * `clerking` block; tracked problems and plan items have their own tables.
 * Every rule the original server enforced (versioned edits, who may sign,
 * who may withdraw, reasons required) is checked in lifecycle.ts before
 * anything is written, and every state change is audited.
 */
import { v4 as uuidv4 } from 'uuid';
import { sexFromRecord } from '../../../utils/patientSex';
export { sexFromRecord };
import { db } from '../../../database';
import { syncRecord } from '../../../services/cloudSyncService';
import { logAuditEvent } from '../../../services/auditService';
import type { ClinicalEncounter, Patient, User } from '../../../types';
import type { ClerkingData, Suggestion } from '../clerking/types';
import type { FollowUpData, PatientContext } from '../clerking/engine';
import type { ClinicalPlanItem, ClinicalProblem, ClerkingKind, ProblemProgressEntry, ProseSummary, StructuredClerking } from '../clerking/records';
import { appSummary, type SummaryPlanLine } from '../clerking/summary';
import { followUpReviews } from '../clerking/problemTracking';
import {
  assertCanEdit, assertCanMarkError, assertCanSubmit, assertTrackedStatus, cleanPayload, encounterStatusFor,
  canSign, ClerkingError, proseFromClerking, proseFromFollowUp, reconcileTracking, type Actor,
} from '../clerking/lifecycle';
import { clerkingRiskRows } from '../../riskScores/clerkingRisk';
import { applyPathwayReviews, initialPathways } from '../stagedCare/pathwayEngine';
import {
  editedParts, partFingerprints, provenanceLine, withProvenance, type ClerkingReview, type SentPlanLine,
} from '../clerking/nurseClerking';
import { patientFullName } from '../../../utils/patientName';

const nowIso = () => new Date().toISOString();

export const actorOf = (u: Pick<User, 'id' | 'role' | 'firstName' | 'lastName'>): Actor => ({
  id: u.id, role: u.role, name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || undefined,
});

/** Age and sex as the clerking engine reads them. */
export function patientContext(p?: (Pick<Patient, 'dateOfBirth' | 'gender'> & { sex?: unknown }) | null): PatientContext {
  if (!p) return {};
  const dob = p.dateOfBirth ? new Date(p.dateOfBirth) : null;
  let age: number | null = null;
  let months: number | null = null;
  if (dob && !Number.isNaN(dob.getTime())) {
    const now = new Date();
    age = now.getFullYear() - dob.getFullYear();
    const m = now.getMonth() - dob.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) age--;
    // Whole months, for infants (an 8-month-old is ageYears 0).
    months = (now.getFullYear() - dob.getFullYear()) * 12 + m - (now.getDate() < dob.getDate() ? 1 : 0);
  }
  return { ageYears: age, ageMonths: months, sex: sexFromRecord(p) };
}

/** What identifies this patient, to be removed from anything sent to the AI. */
export function patientIdentifiers(p?: Partial<Patient> | null): string[] {
  if (!p) return [];
  return [p.firstName, p.lastName, p.middleName, p.hospitalNumber, p.phone, p.alternatePhone, p.email]
    .map(v => String(v || '').trim())
    .filter(v => v.length >= 2);
}

export const patientLabelOf = (p?: Partial<Patient> | null) =>
  p ? `${patientFullName(p)}${p.hospitalNumber ? ` · ${p.hospitalNumber}` : ''}` : 'Patient';

export type ClerkedEncounter = ClinicalEncounter & { clerking: StructuredClerking };

export interface PatientClerking {
  /** Newest first. */
  encounters: ClerkedEncounter[];
  /** Withdrawn rows are left out. */
  problems: ClinicalProblem[];
  planItems: ClinicalPlanItem[];
}

const byCreated = (a: { createdAt: Date | string }, b: { createdAt: Date | string }) =>
  new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();

export async function listForPatient(patientId: string): Promise<PatientClerking> {
  const [encs, problems, planItems] = await Promise.all([
    db.clinicalEncounters.where('patientId').equals(patientId).toArray(),
    db.clinicalProblems.where('patientId').equals(patientId).toArray(),
    db.clinicalPlanItems.where('patientId').equals(patientId).toArray(),
  ]);
  const oldestFirst = (a: { createdAt: string }, b: { createdAt: string }) => a.createdAt.localeCompare(b.createdAt);
  return {
    encounters: encs.filter((e): e is ClerkedEncounter => !!e.clerking).sort(byCreated).slice(0, 100),
    problems: problems.filter(p => p.status !== 'withdrawn').sort(oldestFirst),
    planItems: planItems.filter(p => p.status !== 'withdrawn').sort(oldestFirst),
  };
}

async function write(enc: ClinicalEncounter) {
  await db.clinicalEncounters.put(enc);
  await syncRecord('clinicalEncounters', enc as unknown as Record<string, unknown>);
}

export interface SaveClerkingInput {
  id?: string;
  version?: number;
  patientId: string;
  hospitalId?: string;
  kind: ClerkingKind;
  parentEncounterId?: string;
  data: ClerkingData | FollowUpData;
  suggestions: Suggestion[];
  summary: Record<string, any>;
  narrative: string;
  /** The prose summary as it stands in the form (undefined: keep what is stored). */
  proseSummary?: ProseSummary | null;
}

/** Create (no id) or update a draft / pending clerking. */
export async function saveClerking(input: SaveClerkingInput, user: User): Promise<ClerkedEncounter> {
  const actor = actorOf(user);
  const c = cleanPayload(input);
  const prose = input.kind === 'initial'
    ? proseFromClerking(c.narrative, c.data as ClerkingData, c.suggestions)
    : proseFromFollowUp(c.narrative, c.data as FollowUpData, c.suggestions);
  const ts = nowIso();

  if (!input.id) {
    const clerking: StructuredClerking = {
      kind: input.kind, status: 'draft', data: c.data as ClerkingData | FollowUpData, suggestions: c.suggestions,
      summary: c.summary, narrative: c.narrative, version: 1, parentEncounterId: input.parentEncounterId,
      proseSummary: cleanSummary(input.proseSummary),
      createdBy: actor.id, createdByName: actor.name, createdByRole: actor.role,
    };
    const enc: ClerkedEncounter = {
      id: uuidv4(),
      patientId: input.patientId,
      hospitalId: input.hospitalId || user.hospitalId || 'hospital-1',
      type: input.kind === 'initial' ? 'initial' : 'follow_up',
      status: encounterStatusFor('draft'),
      isFirstEncounter: input.kind === 'initial',
      previousEncounterId: input.parentEncounterId,
      chiefComplaint: '',
      diagnosis: [],
      ...prose,
      attendingClinician: user.id,
      startedAt: new Date(ts),
      createdAt: new Date(ts),
      updatedAt: new Date(ts),
      clerking,
    } as ClerkedEncounter;
    const stampedEnc = stamped(enc);
    await write(stampedEnc);
    void logAuditEvent(user.id, 'create', 'clinical_encounters', enc.id, { newValue: { kind: input.kind, structured: true } });
    return stampedEnc;
  }

  const existing = await db.clinicalEncounters.get(input.id);
  const prev = assertCanEdit(existing, input.version, actor);
  const enc = stamped({
    ...existing!,
    ...prose,
    status: encounterStatusFor(prev.status),
    updatedAt: new Date(ts),
    clerking: {
      ...prev, data: c.data, suggestions: c.suggestions, summary: c.summary, narrative: c.narrative, version: prev.version + 1,
      proseSummary: input.proseSummary === undefined ? prev.proseSummary : cleanSummary(input.proseSummary),
    },
  } as ClerkedEncounter);
  // The author correcting what they sent (still awaiting approval): still their words, not the doctor's edits.
  const sent = enc.clerking.review?.submitted;
  if (sent && prev.status === 'pending_review' && String(prev.createdBy) === String(actor.id) && !canSign(actor)) {
    enc.clerking.review = { ...enc.clerking.review, submitted: { ...sent, parts: partFingerprints(enc.clerking) } };
  }
  await write(enc);
  return enc;
}

/**
 * Nurse's clerking: its provenance line ("Nurse's clerking by … · DRAFT" or
 * "… · approved by Dr … on …") on top of the note, the summary and the
 * encounter's own notes, so every reader and every print shows it. Other
 * clerkings are returned unchanged.
 */
export function stamped(enc: ClerkedEncounter): ClerkedEncounter {
  const line = provenanceLine(enc.clerking);
  if (!line) return enc;
  const c = enc.clerking;
  const proseSummary = c.proseSummary ? { ...c.proseSummary, text: withProvenance(c.proseSummary.text, line) } : c.proseSummary;
  const fields = c.kind === 'initial'
    ? { notes: withProvenance(enc.notes || '', line) }
    : { historyOfPresentIllness: withProvenance(enc.historyOfPresentIllness || '', line) };
  return { ...enc, ...fields, clerking: { ...c, narrative: withProvenance(c.narrative, line), proseSummary } };
}

export interface SubmitOptions {
  /** Sending for approval: the plan lines as they stand, so the approver's changes can be told. */
  plan?: { id: string; lines: SentPlanLine[] };
  /** Approving: the reviewer's section decisions and what they did to the plan. */
  review?: Partial<ClerkingReview>;
}

/**
 * Submit for review, or sign (when the user may sign).
 *
 * Signing brings the tracked problem list and plan in line with the accepted
 * suggestions. Submitting for review (a nurse, or any role that cannot sign)
 * writes NOTHING to the problem list, the plan items or the progress log:
 * those writes are deferred to the signing, so nothing an unsigned clerking
 * proposes is ever active. When a doctor signs someone else's submission the
 * clerking records who approved it and what they changed.
 */
export async function submitClerking(id: string, version: number | undefined, user: User, sign = false, opts: SubmitOptions = {}): Promise<ClerkedEncounter> {
  const actor = actorOf(user);
  const existing = await db.clinicalEncounters.get(id);
  const status = assertCanSubmit(existing, version, actor, sign);
  const prev = existing!.clerking!;
  const ts = nowIso();
  const signed = status === 'signed';
  // Signing never needs a summary, but a signed note always has one: the app writes it when none exists.
  const proseSummary = prev.proseSummary?.text?.trim()
    ? prev.proseSummary
    : signed ? await appSummaryFor(existing as ClerkedEncounter, actor.name || actor.id, ts) : prev.proseSummary;
  // Approving someone else's submission: who approved it and what they changed.
  const approving = signed && prev.status === 'pending_review' && String(prev.createdBy) !== String(actor.id);
  const review: ClerkingReview | undefined = !signed
    ? {
      ...prev.review, returnOpen: false,
      submitted: { at: ts, parts: partFingerprints(prev), planId: opts.plan?.id, planLines: opts.plan?.lines },
    }
    : approving
      ? {
        ...prev.review, ...opts.review, returnOpen: false,
        approvedBy: actor.id, approvedByName: actor.name, approvedByRole: actor.role, approvedAt: ts,
        editedParts: editedParts(prev.review?.submitted?.parts, partFingerprints(prev)),
      }
      : prev.review;
  const enc = stamped({
    ...existing!,
    status: encounterStatusFor(status),
    completedAt: signed ? new Date(ts) : existing!.completedAt,
    updatedAt: new Date(ts),
    clerking: {
      ...prev, status, version: prev.version + 1,
      submittedAt: signed ? prev.submittedAt || ts : ts,
      signedBy: signed ? actor.id : undefined, signedByName: signed ? actor.name : undefined, signedAt: signed ? ts : undefined,
      proseSummary, review,
    },
  } as ClerkedEncounter);
  if (!enc.clerking.review) delete enc.clerking.review;

  if (!signed) {
    // Sent for approval: the clerking only. Problems, plan items and reviews wait for the doctor.
    await write(enc);
    void logAuditEvent(user.id, 'submit', 'clinical_encounters', id, { newValue: { status, version: enc.clerking.version, authorRole: prev.createdByRole } });
    return enc;
  }

  const [problems, planItems] = await Promise.all([
    db.clinicalProblems.where('patientId').equals(enc.patientId).toArray(),
    db.clinicalPlanItems.where('patientId').equals(enc.patientId).toArray(),
  ]);
  const changed = reconcileTracking(enc, { problems, planItems }, ts);
  // A follow-up's problem reviews also go into each problem's progress log,
  // so the course accumulates instead of only the last review being kept.
  const reviews: ProblemProgressEntry[] = enc.clerking.kind === 'follow_up'
    ? followUpReviews({ id: enc.id, patientId: enc.patientId, hospitalId: enc.hospitalId, data: enc.clerking.data as FollowUpData }, problems, actor, ts)
    : [];
  // Staged pathways (stagedCare/pathwayEngine.ts), only now, in the signer's name: a
  // follow-up's stage changes and gate ticks, and pathways proposed on complaints
  // (initial clerking, or a follow-up's new complaints) for the problems accepted from them.
  {
    const current = () => { const m = new Map(problems.map(p => [p.id, p])); for (const p of changed.problems) m.set(p.id, p); return [...m.values()]; };
    const put = (r: { problems: ClinicalProblem[]; entries: ProblemProgressEntry[] }) => {
      for (const p of r.problems) { const i = changed.problems.findIndex(x => x.id === p.id); if (i >= 0) changed.problems[i] = p; else changed.problems.push(p); }
      reviews.push(...r.entries);
    };
    const ref = { id: enc.id, patientId: enc.patientId, hospitalId: enc.hospitalId };
    if (enc.clerking.kind === 'follow_up') {
      const fu = enc.clerking.data as FollowUpData;
      put(applyPathwayReviews({ ...ref, reviews: fu.pathways }, current(), actor, ts));
      put(initialPathways({ ...ref, complaints: fu.newComplaints || [] }, current(), actor, ts));
    } else {
      put(initialPathways({ ...ref, complaints: (enc.clerking.data as ClerkingData).complaints || [] }, current(), actor, ts));
    }
  }

  // Caprini / Braden scored in the clerking become risk-assessment rows only now,
  // at signing (a nurse's submission wrote nothing). Stable ids: a re-sign updates them.
  const scored = !!(enc.clerking.data as { riskScores?: unknown }).riskScores;
  const admission = scored ? (await db.admissions.where('patientId').equals(enc.patientId).toArray()).find(a => a.status === 'active') : undefined;
  const riskRows = !scored ? [] : clerkingRiskRows({
    id: enc.id, patientId: enc.patientId, hospitalId: enc.hospitalId, kind: enc.clerking.kind,
    data: enc.clerking.data, admissionId: admission?.id,
  }, { id: actor.id, name: actor.name, role: actor.role ? String(actor.role) : undefined }, ts, uuidv4);
  const priorRisk = riskRows.length ? await db.calculatorResults.bulkGet(riskRows.map(r => r.id)) : [];
  riskRows.forEach((r, i) => { if (priorRisk[i]?.createdAt) r.createdAt = priorRisk[i]!.createdAt; });

  const tables = [db.clinicalEncounters, db.clinicalProblems, db.clinicalPlanItems, db.problemProgress, ...(riskRows.length ? [db.calculatorResults] : [])];
  await db.transaction('rw', tables, async () => {
    await db.clinicalEncounters.put(enc);
    if (changed.problems.length) await db.clinicalProblems.bulkPut(changed.problems);
    if (changed.planItems.length) await db.clinicalPlanItems.bulkPut(changed.planItems);
    if (reviews.length) await db.problemProgress.bulkPut(reviews);
    if (riskRows.length) await db.calculatorResults.bulkPut(riskRows);
  });
  await syncRecord('clinicalEncounters', enc as unknown as Record<string, unknown>);
  for (const p of changed.problems) await syncRecord('clinicalProblems', p as unknown as Record<string, unknown>);
  for (const p of changed.planItems) await syncRecord('clinicalPlanItems', p as unknown as Record<string, unknown>);
  for (const r of reviews) await syncRecord('problemProgress', r as unknown as Record<string, unknown>);
  for (const r of riskRows) await syncRecord('calculatorResults', r as unknown as Record<string, unknown>);
  void logAuditEvent(user.id, approving ? 'approve' : 'sign', 'clinical_encounters', id, {
    newValue: approving
      ? { status, version: enc.clerking.version, authoredBy: prev.createdBy, authorRole: prev.createdByRole, editedParts: review?.editedParts ?? [], planChanges: review?.planChanges ?? null }
      : { status, version: enc.clerking.version },
  });
  return enc;
}

/**
 * Return a clerking sent for approval to its author, with the reviewer's
 * comments: back to draft, nothing tracked, the comment shown to the author
 * until they send it again. Doctors (SIGN_ROLES) only; audited.
 */
export async function returnClerking(id: string, version: number | undefined, user: User, comment: string): Promise<ClerkedEncounter> {
  const actor = actorOf(user);
  const existing = await db.clinicalEncounters.get(id);
  const prev = existing?.clerking;
  if (!prev) throw new ClerkingError('Encounter not found', 404);
  if (!canSign(actor)) throw new ClerkingError('Only a doctor who can sign may return a clerking', 403);
  if (prev.status !== 'pending_review') throw new ClerkingError('Only a clerking sent for approval can be returned', 409);
  if (version != null && Number(version) !== prev.version) throw new ClerkingError('The encounter changed since you opened it. Reload first.', 409);
  const text = String(comment || '').trim();
  if (text.length < 3) throw new ClerkingError('Write a comment for the author (what to change)', 400);
  const ts = nowIso();
  const enc = stamped({
    ...existing!, status: encounterStatusFor('draft'), updatedAt: new Date(ts),
    clerking: {
      ...prev, status: 'draft', version: prev.version + 1,
      review: { ...prev.review, returnOpen: true, returns: [...(prev.review?.returns ?? []), { at: ts, by: actor.id, byName: actor.name, comment: text.slice(0, 2000) }] },
    },
  } as ClerkedEncounter);
  await write(enc);
  void logAuditEvent(user.id, 'return_for_changes', 'clinical_encounters', id, { newValue: { status: 'draft', version: enc.clerking.version, authoredBy: prev.createdBy, comment: text.slice(0, 200) } });
  return enc;
}

function cleanSummary(s: ProseSummary | null | undefined): ProseSummary | undefined {
  if (!s || typeof s.text !== 'string' || !s.text.trim()) return undefined;
  return {
    text: s.text.slice(0, 20000), source: s.source === 'claude' ? 'claude' : 'app', edited: !!s.edited,
    at: s.at || nowIso(), by: s.by ? String(s.by).slice(0, 200) : undefined,
  };
}

/** Lines of the approved clerking treatment plan built in this encounter, if any. */
export async function planLinesForSummary(encounterId: string | undefined): Promise<SummaryPlanLine[] | undefined> {
  if (!encounterId) return undefined;
  const plans = await db.clerkingPlans.where('encounterId').equals(encounterId).toArray().catch(() => []);
  const approved = plans.filter(p => p.approvals?.length).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  return approved?.approvals[approved.approvals.length - 1]?.lines.filter(l => !l.withheld);
}

/** The app-written summary of a stored clerking, from the patient's age and sex and its approved plan. */
export async function appSummaryFor(enc: ClerkedEncounter, by: string | undefined, at = nowIso()): Promise<ProseSummary> {
  const patient = await db.patients.get(enc.patientId).catch(() => undefined);
  return appSummary(enc.clerking, patientContext(patient), by, at, await planLinesForSummary(enc.id));
}

/**
 * Save the prose summary on a clerking, including a signed one: the summary
 * is a rendering of the signed record, not part of it, so it may be written
 * or corrected after signing. Audited.
 */
export async function saveProseSummary(id: string, summary: ProseSummary | null, user: User): Promise<ClerkedEncounter> {
  const existing = await db.clinicalEncounters.get(id);
  if (!existing?.clerking) throw new Error('Encounter not found');
  if (existing.clerking.status === 'entered_in_error') throw new Error('This encounter was marked entered in error');
  const ts = nowIso();
  const enc = stamped({
    ...existing, updatedAt: new Date(ts),
    clerking: { ...existing.clerking, proseSummary: cleanSummary(summary), version: existing.clerking.version + 1 },
  } as ClerkedEncounter);
  await write(enc);
  void logAuditEvent(user.id, 'update', 'clinical_encounters', id, { newValue: { proseSummary: enc.clerking.proseSummary ? enc.clerking.proseSummary.source : null } });
  return enc;
}

/** Mark a whole encounter entered in error; everything it fed is withdrawn. */
export async function markEncounterInError(id: string, user: User, reason: string): Promise<ClerkedEncounter> {
  const existing = await db.clinicalEncounters.get(id);
  assertCanMarkError(existing, actorOf(user), reason);
  const ts = nowIso();
  const prev = existing!.clerking!;
  const enc = {
    ...existing!, status: encounterStatusFor('entered_in_error'), updatedAt: new Date(ts),
    clerking: { ...prev, status: 'entered_in_error', errorReason: String(reason).trim().slice(0, 500), version: prev.version + 1 },
  } as ClerkedEncounter;
  const withdraw = <T extends { status: string; updatedAt: string }>(rows: T[]) =>
    rows.filter(r => r.status !== 'withdrawn').map(r => ({ ...r, status: 'withdrawn', updatedAt: ts }) as T);
  const problems = withdraw(await db.clinicalProblems.where('encounterId').equals(id).toArray());
  const planItems = withdraw(await db.clinicalPlanItems.where('encounterId').equals(id).toArray());
  await db.transaction('rw', db.clinicalEncounters, db.clinicalProblems, db.clinicalPlanItems, async () => {
    await db.clinicalEncounters.put(enc);
    await db.clinicalProblems.bulkPut(problems);
    await db.clinicalPlanItems.bulkPut(planItems);
  });
  await syncRecord('clinicalEncounters', enc as unknown as Record<string, unknown>);
  for (const p of problems) await syncRecord('clinicalProblems', p as unknown as Record<string, unknown>);
  for (const p of planItems) await syncRecord('clinicalPlanItems', p as unknown as Record<string, unknown>);
  void logAuditEvent(user.id, 'entered_in_error', 'clinical_encounters', id, { newValue: { reason: String(reason).slice(0, 200) } });
  return enc;
}

/** Quick status change on a tracked problem or plan item (outside a follow-up). */
export async function updateTracked(kind: 'problem' | 'plan', id: string, status: string, note: string | undefined, user: User) {
  assertTrackedStatus(kind, status);
  const ts = nowIso();
  const review = { status, note: note || null, by: actorOf(user).name || user.id, at: ts };
  const table = kind === 'problem' ? 'clinicalProblems' : 'clinicalPlanItems';
  const row = kind === 'problem' ? await db.clinicalProblems.get(id) : await db.clinicalPlanItems.get(id);
  if (!row) throw new Error('Not found');
  const next = { ...row, status, lastReview: review, updatedAt: ts };
  if (kind === 'problem') await db.clinicalProblems.put(next as ClinicalProblem);
  else await db.clinicalPlanItems.put(next as ClinicalPlanItem);
  await syncRecord(table, next as unknown as Record<string, unknown>);
  void logAuditEvent(user.id, 'status_change', kind === 'problem' ? 'clinical_problems' : 'clinical_plan_items', id, { newValue: { status } });
  return next;
}

/** Autosaved work in progress on this device, between explicit saves. */
export const localDraft = {
  key: (patientId: string, type: string) => `clerking-draft:${patientId}:${type}`,
  load<T>(patientId: string, type: string): T | null {
    try { const raw = localStorage.getItem(this.key(patientId, type)); return raw ? JSON.parse(raw) : null; } catch { return null; }
  },
  save(patientId: string, type: string, value: unknown) {
    try { localStorage.setItem(this.key(patientId, type), JSON.stringify({ ...(value as object), savedAt: nowIso() })); } catch { /* storage full / blocked */ }
  },
  clear(patientId: string, type: string) {
    try { localStorage.removeItem(this.key(patientId, type)); } catch { /* ignore */ }
  },
};
