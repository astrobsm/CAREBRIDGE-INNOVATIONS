/**
 * Problem tracking rules. Pure, so they are tested without a database.
 *
 *   linkPlanItems      which problem each accepted investigation / treatment
 *                      is for (set at signing; the clinician can re-assign)
 *   applyProgress      what a progress entry does to its problem
 *   followUpReviews    the 'review' progress entries a follow-up writes, one
 *                      per problem it reviewed, so the course accumulates
 *   planItemResults    results already recorded for a plan item
 */
import type { FollowUpData } from './engine';
import type { ClinicalPlanItem, ClinicalProblem, ProblemProgressEntry, ProblemStatus, ProgressKind, ProgressResponse } from './records';
import type { ResultValue } from '../clerkingPlan/results';
import type { PlanLine } from '../clerkingPlan/types';
import { conditionProgressEntries, measureNotesByProblem } from './conditionFollowUp';

// ── Plan item → problem ────────────────────────────────────────────────────

const ICD = /\s*\([A-Z]\d{2}(?:\.\d+)?\)\s*$/;
export const normaliseLabel = (s: string) =>
  String(s || '').replace(ICD, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export interface LinkableProblem { id: string; labels: string[] }

/**
 * Link plan items to problems where it is unambiguous:
 *   - exactly one problem: every item is for it;
 *   - otherwise an item is linked when its reason or text names exactly one
 *     of the problems (rule suggestions say "For <diagnosis>");
 *   - anything else stays unlinked.
 * Items already linked (or deliberately unlinked: null) are left alone.
 * Returns itemId → problemId for the items to link.
 */
export function linkPlanItems(
  problems: LinkableProblem[],
  items: Array<Pick<ClinicalPlanItem, 'id' | 'text' | 'reason' | 'problemId'>>,
): Record<string, string> {
  const out: Record<string, string> = {};
  const live = problems.filter(p => p.labels.some(l => normaliseLabel(l).length >= 3));
  if (!live.length) return out;
  for (const item of items) {
    if (item.problemId !== undefined) continue;
    if (live.length === 1) { out[item.id] = live[0].id; continue; }
    const hay = ` ${normaliseLabel(`${item.reason || ''} ${item.text || ''}`)} `;
    const hits = live.filter(p => p.labels.some(l => { const n = normaliseLabel(l); return n.length >= 3 && hay.includes(` ${n} `); }));
    if (hits.length === 1) out[item.id] = hits[0].id;
  }
  return out;
}

// ── Progress entries ───────────────────────────────────────────────────────

/** The status a response suggests (the clinician may choose another). */
export const STATUS_FOR_RESPONSE: Partial<Record<ProgressResponse, ProblemStatus>> = {
  improved: 'improving', unchanged: 'active', worse: 'worsening', resolved: 'resolved',
};

export const PROGRESS_STATUSES: readonly ProblemStatus[] = ['active', 'improving', 'worsening', 'resolved', 'ruled_out'];

/** What is wrong with an entry before it is saved, or null. */
export function progressEntryProblem(e: Partial<ProblemProgressEntry>): string | null {
  if (!e.patientId) return 'No patient';
  if (!e.at || Number.isNaN(new Date(e.at).getTime())) return 'Give the date of the event';
  if (e.kind === 'intervention' && !e.intervention?.trim()) return 'Describe the intervention';
  if (e.kind === 'response' && !e.response) return 'Choose the response';
  if (e.kind === 'complication' && !e.complication?.name?.trim()) return 'Name the complication';
  if (e.kind === 'note' && !e.note?.trim() && !e.photoIds?.length) return 'Write the note';
  if (e.status && !PROGRESS_STATUSES.includes(e.status)) return 'Unknown status';
  if (e.status && !e.problemId) return 'A status needs a problem';
  if (!e.intervention?.trim() && !e.response && !e.complication?.name?.trim() && !e.status && !e.note?.trim() && !e.photoIds?.length) return 'Nothing to record';
  return null;
}

/**
 * The problem after an entry: an entry with a status moves the problem to
 * it and becomes its lastReview. An entry older than the problem's last
 * review records history but does not overwrite the newer status.
 */
export function applyProgress(problem: ClinicalProblem, e: ProblemProgressEntry, now: string): ClinicalProblem | null {
  if (!e.status || e.problemId !== problem.id) return null;
  const last = problem.lastReview?.at ? new Date(problem.lastReview.at).getTime() : 0;
  if (last && new Date(e.at).getTime() < last) return null;
  return {
    ...problem,
    status: e.status,
    lastReview: { status: e.response || e.status, note: e.note || e.intervention || e.complication?.name || null, at: e.at, by: e.authorName || e.authorId, encounterId: e.encounterId },
    updatedAt: now,
  };
}

// Follow-up review vocabulary → progress response / status.
const REVIEW_RESPONSE: Record<string, ProgressResponse | undefined> = { improved: 'improved', unchanged: 'unchanged', worse: 'worse', resolved: 'resolved' };
const REVIEW_STATUS: Record<string, ProblemStatus> = { improved: 'improving', unchanged: 'active', worse: 'worsening', resolved: 'resolved', ruled_out: 'ruled_out' };

/**
 * One 'review' entry per problem a follow-up reviewed. The id is derived from
 * (encounter, problem), so submitting, then signing, the same follow-up
 * writes the entry once.
 */
export function followUpReviews(
  enc: { id: string; patientId: string; hospitalId?: string; data: FollowUpData },
  problems: ClinicalProblem[],
  author: { id: string; name?: string; role?: string },
  now: string,
): ProblemProgressEntry[] {
  const byId = new Map(problems.map(p => [String(p.id), p]));
  const out: ProblemProgressEntry[] = [];
  // The condition review's measurements join the problem's review note ("Wound area 12.4 → 9.8 cm² …").
  const measures = measureNotesByProblem(enc.data, now);
  const withMeasures = (note: string | undefined, id: string) => {
    const m = measures.get(id);
    measures.delete(id);
    return [note, m?.join('; ')].filter(Boolean).join(' · ') || undefined;
  };
  for (const r of enc.data.problems || []) {
    const status = REVIEW_STATUS[r.status];
    const p = byId.get(String(r.problemId));
    if (!status || !p || p.patientId !== enc.patientId) continue;
    out.push({
      id: `${enc.id}|review|${p.id}`, patientId: enc.patientId, hospitalId: enc.hospitalId || p.hospitalId, problemId: p.id, encounterId: enc.id,
      at: now, kind: 'review', response: REVIEW_RESPONSE[r.status], status, note: withMeasures(r.note?.trim() || undefined, String(p.id)),
      authorId: author.id, authorName: author.name, authorRole: author.role, createdAt: now, updatedAt: now,
    });
  }
  // Measured but the problem's status was not reviewed: a review entry with the measurements only.
  for (const [id, lines] of measures) {
    const p = byId.get(id);
    if (!p || p.patientId !== enc.patientId || p.status === 'withdrawn') continue;
    out.push({
      id: `${enc.id}|review|${p.id}`, patientId: enc.patientId, hospitalId: enc.hospitalId || p.hospitalId, problemId: p.id, encounterId: enc.id,
      at: now, kind: 'review', note: lines.join('; '),
      authorId: author.id, authorName: author.name, authorRole: author.role, createdAt: now, updatedAt: now,
    });
  }
  // The complication screen: anticipated (and new) complications, on the condition's problem.
  out.push(...conditionProgressEntries(enc, problems, author, now));
  return out;
}

// ── Lists for the tracker ──────────────────────────────────────────────────

const STATUS_ORDER: Record<string, number> = { worsening: 0, active: 1, improving: 2, resolved: 3, ruled_out: 4, withdrawn: 5 };

/** Active first (worsening at the top), then resolved / ruled out; oldest first within each. */
export function sortProblems<T extends Pick<ClinicalProblem, 'status' | 'createdAt'>>(problems: T[]): T[] {
  return [...problems].sort((a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9) || a.createdAt.localeCompare(b.createdAt));
}

/** Entries of one problem (or the general notes, problemId undefined), oldest first. */
export function entriesFor(entries: ProblemProgressEntry[], problemId: string | undefined): ProblemProgressEntry[] {
  return entries.filter(e => (problemId ? e.problemId === problemId : !e.problemId)).sort((a, b) => a.at.localeCompare(b.at) || a.createdAt.localeCompare(b.createdAt));
}

/**
 * Results already recorded for a plan item: what a follow-up wrote against it
 * (its last review note) and the clerking treatment plan's result rows whose
 * investigation line names the same test.
 */
export function planItemResults(
  item: Pick<ClinicalPlanItem, 'text' | 'kind' | 'encounterId' | 'lastReview'>,
  plans: Array<{ encounterId?: string; lines: PlanLine[]; results: ResultValue[] }>,
): string[] {
  const out: string[] = [];
  if (item.lastReview?.note) out.push(String(item.lastReview.note));
  if (item.kind !== 'investigation') return out;
  const want = normaliseLabel(item.text);
  if (want.length < 3) return out;
  for (const p of plans) {
    if (p.encounterId && p.encounterId !== item.encounterId) continue;
    const tests = new Set(p.lines.filter(l => l.section === 'investigations' && l.test && (() => {
      const n = normaliseLabel(l.text);
      return n.length >= 3 && (n.includes(want) || want.includes(n));
    })()).map(l => l.test!.id));
    for (const r of p.results) {
      if (!tests.has(r.testId) || r.error || !r.confirmed) continue;
      const v = r.text ?? (r.value != null ? `${r.analyte ? `${r.analyte} ` : ''}${r.value}${r.unit ? ` ${r.unit}` : ''}${r.flag && r.flag !== 'normal' ? ` (${r.flag})` : ''}` : '');
      if (v) out.push(v);
    }
  }
  return out;
}

/** Which fields an entry of each kind asks for. Pure, so it is unit-tested. */
export function fieldsForKind(kind: ProgressKind): { intervention: boolean; response: boolean; complication: boolean } {
  return {
    intervention: kind === 'intervention',
    response: kind === 'intervention' || kind === 'response' || kind === 'review',
    complication: kind === 'complication' || kind === 'review',
  };
}

