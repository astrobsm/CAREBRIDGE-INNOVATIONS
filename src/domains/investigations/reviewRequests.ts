/**
 * The tests a clinician pressed "Request" for during a review or clerking,
 * turned into real investigation requests at the end (owner, 25 Dec 2026:
 * real requests in the record + the existing request PDF, confirmed at the
 * end).
 *
 * Uses the existing request bundle (InvestigationRequestOps.submitBundle), so
 * the requests show on the Investigations page, results are entered against
 * them, and the existing A4 request PDF prints them. One bundle per urgency.
 * The bundle carries `sourceAssessmentId` = the review's source key
 * ("review:<encounter id>" / "clerking:<encounter id>"), which is how the
 * panel finds what it already created.
 *
 * Never twice: a test already requested and still open for this patient
 * (from this review or anywhere else) is skipped and reported with its date.
 */
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../database';
import { syncRecord } from '../../services/cloudSyncService';
import { InvestigationRequestOps } from '../../services/investigationRequestService';
import type { Investigation, InvestigationRequestBundle, InvestigationRequestItem, User } from '../../types';
import { catalogEntry, modifiersFor } from './fieldRequests';

const OPEN_STATUSES = new Set<Investigation['status']>(['requested', 'sample_collected', 'processing']);

export interface OpenRequest { code: string; at: Date; bundleId?: string }

const asDate = (d: unknown): Date => (d instanceof Date ? d : new Date(String(d)));
const sameName = (a: string | undefined, b: string) => !!a && a.trim().toLowerCase().startsWith(b.trim().toLowerCase());

/**
 * The patient's requests still open for these codes: from request bundles
 * (by code) and from single investigation rows (by the catalogue name), so a
 * test requested from a treatment plan counts too.
 */
export async function openRequestsFor(patientId: string, codes: string[]): Promise<Map<string, OpenRequest>> {
  const want = new Set(codes);
  const out = new Map<string, OpenRequest>();
  if (!want.size) return out;
  const [bundles, investigations] = await Promise.all([
    InvestigationRequestOps.getByPatient(patientId),
    db.investigations.where('patientId').equals(patientId).toArray(),
  ]);
  const invById = new Map(investigations.map(i => [i.id, i]));
  for (const b of bundles) {
    if (b.status === 'draft' || b.status === 'cancelled' || b.status === 'completed') continue;
    for (const it of b.items) {
      if (!it.ticked || !want.has(it.code) || out.has(it.code)) continue;
      const row = it.investigationId ? invById.get(it.investigationId) : undefined;
      const open = row ? OPEN_STATUSES.has(row.status) : !['completed', 'cancelled'].includes(it.resultStatus ?? 'pending');
      if (open) out.set(it.code, { code: it.code, at: asDate(b.requestDate), bundleId: b.id });
    }
  }
  for (const code of want) {
    if (out.has(code)) continue;
    const name = catalogEntry(code)?.item.name;
    if (!name) continue;
    const row = investigations.find(i => OPEN_STATUSES.has(i.status) && sameName(i.name, name));
    if (row) out.set(code, { code, at: asDate(row.requestedAt ?? row.createdAt) });
  }
  return out;
}

/** The bundles a review or clerking has already created (newest first). */
export async function bundlesForSource(patientId: string, sourceKey: string): Promise<InvestigationRequestBundle[]> {
  const all = await InvestigationRequestOps.getByPatient(patientId);
  return all.filter(b => b.sourceAssessmentId === sourceKey && b.status !== 'draft');
}

export interface RequestLine {
  code: string;
  priority: 'routine' | 'urgent';
  note?: string;
  /** The field ids that asked for it (for a scan's site, see modifiersFor). */
  fieldIds?: string[];
  /** Extra modifiers saved on the item (a repeat's due time: `due` printed, `_dueAt` not). */
  modifiers?: Record<string, string>;
}

export interface CreateRequestsInput {
  patientId: string;
  hospitalId?: string;
  encounterId?: string;
  /** "review:<id>", "clerking:<id>", "limb:<id>" or "calc:<calculator>:<session>". */
  sourceKey: string;
  /** The request's source module; 'general' when not given. */
  sourceModule?: InvestigationRequestBundle['sourceModule'];
  /** What the request is for, printed on the PDF ("Sickle cell leg ulcer — Wound review"). */
  diagnosis?: string;
  /** Where it came from, the bundle's clinical notes. */
  context: string;
  lines: RequestLine[];
}

export interface CreateRequestsResult {
  bundles: InvestigationRequestBundle[];
  /** Codes not requested again, with when they were. */
  skipped: OpenRequest[];
  /** Codes the catalogue does not know (should not happen; reported, never guessed). */
  unknown: string[];
}

const nameOf = (u: Pick<User, 'firstName' | 'lastName' | 'email'>) =>
  `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email || 'Clinician';

export function itemFor(line: RequestLine): InvestigationRequestItem | null {
  const entry = catalogEntry(line.code);
  if (!entry) return null;
  const site = (line.fieldIds ?? []).map(id => modifiersFor(id, line.code)).find(Boolean);
  const modifiers: Record<string, string> = { ...(entry.item.defaultModifiers ?? {}), ...(site ?? {}), ...(line.modifiers ?? {}) };
  if (line.note?.trim()) modifiers.note = line.note.trim();
  return {
    id: uuidv4(), category: entry.category, group: entry.group, code: entry.item.code, name: entry.item.name, ticked: true,
    priority: line.priority === 'urgent' ? 'urgent' : 'routine',
    ...(Object.keys(modifiers).length ? { modifiers } : {}),
  };
}

/**
 * Create ONE request for the review, skipping any test still open, and sync it.
 * Each test keeps its own urgency (item.priority, printed "URGENT" beside it);
 * the request itself is urgent when any of its tests is.
 */
export async function createRequestsFromReview(input: CreateRequestsInput, user: User): Promise<CreateRequestsResult> {
  const codes = [...new Set(input.lines.map(l => l.code))];
  const open = await openRequestsFor(input.patientId, codes);
  const skipped = codes.filter(c => open.has(c)).map(c => open.get(c)!);
  const unknown = codes.filter(c => !catalogEntry(c));
  const bundles: InvestigationRequestBundle[] = [];
  const done = new Set<string>();
  const items: InvestigationRequestItem[] = [];
  // Urgent tests first, so they head their department's list.
  const ordered = [...input.lines.filter(l => l.priority === 'urgent'), ...input.lines.filter(l => l.priority !== 'urgent')];
  for (const line of ordered) {
    if (open.has(line.code) || done.has(line.code)) continue;
    const item = itemFor(line);
    if (!item) continue;
    done.add(line.code);
    items.push(item);
  }
  if (items.length) {
    const priority = items.some(i => i.priority === 'urgent') ? 'urgent' : 'routine';
    const draft = InvestigationRequestOps.newDraftBundle({
      patientId: input.patientId, hospitalId: input.hospitalId || user.hospitalId, requestedBy: user.id,
      requestedByName: nameOf(user), encounterId: input.encounterId, sourceModule: input.sourceModule ?? 'general',
      sourceAssessmentId: input.sourceKey, diagnosis: input.diagnosis,
    });
    const saved = await InvestigationRequestOps.submitBundle({ ...draft, items, priority, clinicalNotes: input.context });
    for (const i of saved.items) {
      if (!i.investigationId) continue;
      const row = await db.investigations.get(i.investigationId);
      if (row) void syncRecord('investigations', row as unknown as Record<string, unknown>);
    }
    void syncRecord('investigationRequestBundles', saved as unknown as Record<string, unknown>);
    bundles.push(saved);
  }
  return { bundles, skipped, unknown };
}
