/**
 * NURSE'S CLERKING (owner decision 2026-11-29): a nurse may do every part of
 * a clerking, initial or follow-up, including drafting the plan, but nothing
 * they write is actioned until a doctor approves it.
 *
 *   - A nurse's submission goes to pending_review (lifecycle: a role that
 *     cannot sign submits for review). On that submission NOTHING is tracked:
 *     no problems, plan items or progress entries are written. The service
 *     DEFERS those writes to the signing, so every consumer (problem tracker,
 *     Today, timeline, investigations, booking, patient pack) keeps reading
 *     only what a doctor approved, without learning a new "proposed" state.
 *   - The doctor opens it, accepts / edits / rejects each section, suggestion
 *     and plan line, then approves (signs) or returns it with comments.
 *   - The record says who wrote it and who approved it, and what the doctor
 *     changed: "Nurse's clerking by <nurse> · approved by Dr <doctor> on
 *     <date>", "edited by the doctor" where changed.
 *
 * Pure: the services and the UI share these, and the tests run them directly.
 */
import { format } from 'date-fns';
import type { StructuredClerking } from './records';

export const NURSE_ROLES: readonly string[] = ['nurse'];
export const NURSE_LABEL = "Nurse's clerking";

export const isNurseRole = (role?: string | null) => !!role && NURSE_ROLES.includes(role);

/** Written by a nurse (the author's role is stored on the clerking). */
export const isNurseClerking = (c?: Pick<StructuredClerking, 'createdByRole'> | null) => isNurseRole(c?.createdByRole);

export interface ClerkingReturn { at: string; by: string; byName?: string; comment: string }

export type SectionDecision = 'accepted' | 'rejected';

/** A plan line as the author sent it (for what the doctor changed). */
export interface SentPlanLine { id: string; text: string }

export interface PlanChanges { edited: string[]; added: string[]; removed: string[] }

/**
 * The doctor's review of a clerking written by someone who cannot sign
 * (inside the clerking JSONB, so no migration).
 */
export interface ClerkingReview {
  /** What the author sent: a fingerprint of each part, and the plan lines as they stood. */
  submitted?: { at: string; parts: Record<string, string>; planId?: string; planLines?: SentPlanLine[] };
  /** Sent back with comments, oldest first. */
  returns?: ClerkingReturn[];
  /** Returned and not yet sent again. */
  returnOpen?: boolean;
  /** The doctor's decision on each step of the form (by step label). */
  sections?: Record<string, SectionDecision>;
  approvedBy?: string;
  approvedByName?: string;
  approvedByRole?: string;
  approvedAt?: string;
  /** Parts of the clerking the approving doctor changed (labels). */
  editedParts?: string[];
  /** Plan lines the approving doctor changed. */
  planChanges?: PlanChanges;
  planId?: string;
  planVersion?: number;
}

// ── Fingerprints: what the doctor changed ─────────────────────────────────

/** JSON with sorted keys: the cloud's JSONB reorders keys, a fingerprint must not care. */
export function stableStringify(v: unknown): string {
  if (v === undefined) return 'null';
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter(k => o[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${stableStringify(o[k])}`).join(',')}}`;
}

/** Short non-cryptographic hash (FNV-1a), enough to tell "changed". */
export function fingerprint(v: unknown): string {
  const s = stableStringify(v);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

/** Labels for the parts of a clerking a reviewer may change. */
export const PART_LABELS: Record<string, string> = {
  source: 'Informant', complaints: 'Presenting complaints', history: 'History', medications: 'Drug history', medicationStatus: 'Drug history',
  allergies: 'Allergies', allergyStatus: 'Allergies', exam: 'Examination', vitals: 'Vital signs', impression: 'Clinical impression',
  problems: 'Problem review', plan: 'Plan review', newComplaints: 'New complaints', symptoms: 'Interval history',
  'suggestions:differential': 'Diagnoses', 'suggestions:investigation': 'Investigations', 'suggestions:treatment': 'Treatment',
  summary: 'Summary',
  riskScores: 'Risk assessments', adverseReactions: 'Confirmed adverse reactions',
};

/** A fingerprint of each part of the clerking (data keys, decisions per suggestion kind, the summary). */
export function partFingerprints(c: Pick<StructuredClerking, 'data' | 'suggestions' | 'proseSummary'>): Record<string, string> {
  const out: Record<string, string> = {};
  const data = (c.data || {}) as unknown as Record<string, unknown>;
  for (const k of Object.keys(data)) if (k !== 'version' && k !== 'aiFields') out[k] = fingerprint(data[k]);
  for (const kind of ['differential', 'investigation', 'treatment'] as const) {
    const mine = (c.suggestions || []).filter(s => s.kind === kind && s.decision === 'accepted')
      .map(s => ({ id: s.id, text: String(s.edited || s.text || '').trim() })).sort((a, b) => a.id.localeCompare(b.id));
    out[`suggestions:${kind}`] = fingerprint(mine);
  }
  out.summary = fingerprint(String(c.proseSummary?.text || '').replace(HEADER, '').trim());
  return out;
}

/** The parts that differ between what was sent and what is there now (labels, each once). */
export function editedParts(sent: Record<string, string> | undefined, now: Record<string, string>): string[] {
  if (!sent) return [];
  const keys = new Set([...Object.keys(sent), ...Object.keys(now)]);
  const out: string[] = [];
  for (const k of keys) {
    if ((sent[k] ?? '') === (now[k] ?? '')) continue;
    const label = PART_LABELS[k] || k;
    if (!out.includes(label)) out.push(label);
  }
  return out;
}

/** What the doctor did to the plan the author sent: lines edited, added, left out. */
export function planChanges(sent: SentPlanLine[] | undefined, approved: SentPlanLine[]): PlanChanges {
  const before = new Map((sent ?? []).map(l => [l.id, l.text]));
  const after = new Map(approved.map(l => [l.id, l.text]));
  return {
    edited: approved.filter(l => before.has(l.id) && before.get(l.id) !== l.text).map(l => l.id),
    added: approved.filter(l => !before.has(l.id)).map(l => l.id),
    removed: [...before.keys()].filter(id => !after.has(id)),
  };
}

export const hasPlanChanges = (p?: PlanChanges | null) => !!p && (p.edited.length + p.added.length + p.removed.length) > 0;

// ── Labels ─────────────────────────────────────────────────────────────────

/** "Dr Ada Obi", without doubling a "Dr" already in the name. */
export const drName = (name?: string | null) => {
  const n = String(name || '').trim();
  if (!n) return 'a doctor';
  return /^dr\.?\s/i.test(n) ? n : `Dr ${n}`;
};

const day = (iso?: string) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? format(d, 'd MMM yyyy') : '';
};

type ProvenanceInput = Pick<StructuredClerking, 'createdByRole' | 'createdByName' | 'status' | 'signedByName' | 'signedAt'> & { review?: ClerkingReview };

/**
 * The record's provenance line, or null for a clerking not written by a nurse:
 *   draft / pending  "Nurse's clerking by Grace Eze · DRAFT — not yet approved by a doctor"
 *   approved         "Nurse's clerking by Grace Eze · approved by Dr Kene Obi on 29 Nov 2026"
 *                    + " · edited by the doctor (History; plan)" when the doctor changed it.
 */
export function provenanceLine(c?: ProvenanceInput | null): string | null {
  if (!c || !isNurseClerking(c)) return null;
  const by = `${NURSE_LABEL} by ${c.createdByName || 'a nurse'}`;
  if (c.status !== 'signed') return `${by} · DRAFT — not yet approved by a doctor`;
  const r = c.review;
  const approver = drName(r?.approvedByName || c.signedByName);
  const when = day(r?.approvedAt || c.signedAt);
  const changed = [...(r?.editedParts ?? []), ...(hasPlanChanges(r?.planChanges) ? ['plan'] : [])];
  return `${by} · approved by ${approver}${when ? ` on ${when}` : ''}${changed.length ? ` · edited by the doctor (${changed.join('; ')})` : ''}`;
}

const HEADER = new RegExp(`^${NURSE_LABEL} by [^\\n]*\\n(\\n)?`);

/** The text with its provenance line on top (any earlier one replaced); unchanged when there is none. */
export function withProvenance(text: string, line: string | null): string {
  const body = String(text || '').replace(HEADER, '');
  if (!line) return body;
  return body ? `${line}\n\n${body}` : line;
}

/** The newest return comment while the clerking is back with its author. */
export function openReturn(c?: { review?: ClerkingReview } | null): ClerkingReturn | null {
  const r = c?.review;
  if (!r?.returnOpen || !r.returns?.length) return null;
  return r.returns[r.returns.length - 1];
}
