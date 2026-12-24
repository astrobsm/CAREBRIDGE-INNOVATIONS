/**
 * The papers issued during a video consultation, as the clinician releases
 * them to the patient's page (20270125100000): prescriptions written with the
 * call's encounter id (the pharmacy page saves it) and investigation request
 * forms saved with it (the request form saves it when opened from the call).
 * Built by fixed rules on the clinician's device; the patient's phone cannot
 * read the record, so the server keeps a frozen copy.
 */

import { medicineLine, type PrescriptionLike, type SummaryMedicine } from './noteModel';
import { PAPER_LIMITS, type PaperContent, type PaperItem, type ReleasePaper } from '../content/papers';

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** A date as written on a paper ("24 Dec 2026", clinic time). */
export function paperDate(d: Date | string | undefined): string | undefined {
  if (!d) return undefined;
  const t = new Date(d);
  if (Number.isNaN(t.getTime())) return undefined;
  return t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Lagos' });
}

/** The prescription fields read here (src/types Prescription, kept loose for tests). */
export interface PrescriptionPaperSource extends PrescriptionLike {
  id: string;
  prescribedAt?: Date | string;
  notes?: string;
  medications: (PrescriptionLike['medications'][number] & { quantity?: number })[];
}

/** One medicine as a paper line: what a pharmacist reads, and the same in plain words. */
export function medicineItem(m: SummaryMedicine & { quantity?: number }): PaperItem {
  const detail = [m.dosage, m.route, m.frequency, m.duration, m.quantity ? `quantity ${m.quantity}` : '']
    .map(x => (x ?? '').toString().trim()).filter(Boolean).join(' · ');
  const line = medicineLine(m); // "- Name: how, how long. Instructions."
  const head = `- ${m.name}`;
  const plain = line.startsWith(`${head}: `) ? line.slice(head.length + 2) : line.startsWith(`${head}.`) ? line.slice(head.length + 1).trim() : '';
  return {
    name: clip(m.name.trim(), PAPER_LIMITS.name),
    ...(detail ? { detail: clip(detail, PAPER_LIMITS.detail) } : {}),
    ...(plain ? { plain: clip(plain, PAPER_LIMITS.plain) } : {}),
  };
}

/**
 * The prescriptions written in this consultation: same patient, same encounter
 * id, not cancelled, not replaced; lines a doctor has stopped are left out.
 */
export function prescriptionPapers(list: readonly PrescriptionPaperSource[], patientId: string | null | undefined, encounterId: string): ReleasePaper[] {
  if (!patientId || !encounterId) return [];
  const out: ReleasePaper[] = [];
  for (const p of list) {
    if (p.patientId !== patientId || p.encounterId !== encounterId || p.status === 'cancelled' || p.supersededAt) continue;
    const items = (p.medications ?? [])
      .filter(m => !m.withdrawnAt && m.name?.trim())
      .map(m => medicineItem({ name: m.name.trim(), dosage: (m.dosage ?? '').trim(), frequency: (m.frequency ?? '').trim(), route: m.route, duration: (m.duration ?? '').trim(), instructions: (m.instructions ?? '').trim(), quantity: m.quantity }))
      .slice(0, PAPER_LIMITS.items);
    if (!items.length || !/^[A-Za-z0-9_-]{1,64}$/.test(p.id)) continue;
    const content: PaperContent = { title: 'Prescription', items };
    const date = paperDate(p.prescribedAt);
    if (date) content.date = date;
    const note = (p.notes ?? '').trim();
    if (note) content.note = clip(note, PAPER_LIMITS.note);
    out.push({ key: `rx:${p.id}`, kind: 'prescription', content });
  }
  return out;
}

/** The investigation request form fields read here (src/types InvestigationRequestBundle). */
export interface TestRequestSource {
  id: string;
  patientId: string;
  encounterId?: string;
  status: string;
  requestDate?: Date | string;
  priority?: string;
  diagnosis?: string;
  clinicalNotes?: string;
  affectedSide?: string;
  items: { name: string; group?: string; ticked: boolean; modifiers?: Record<string, unknown> }[];
}

const SIDE: Record<string, string> = { left: 'left side', right: 'right side', bilateral: 'both sides' };

/** Extra details of one test (side, units), as written on the form. */
function testDetail(it: TestRequestSource['items'][number]): string {
  const m = it.modifiers ?? {};
  const bits = [it.group ?? ''];
  if (typeof m.side === 'string' && SIDE[m.side]) bits.push(SIDE[m.side]);
  if (typeof m.units === 'number' && m.units > 0) bits.push(`${m.units} unit${m.units === 1 ? '' : 's'}`);
  return bits.map(b => b.trim()).filter(Boolean).join(' · ');
}

/** The investigation request forms submitted in this consultation (not drafts, not cancelled). */
export function testRequestPapers(list: readonly TestRequestSource[], patientId: string | null | undefined, encounterId: string): ReleasePaper[] {
  if (!patientId || !encounterId) return [];
  const out: ReleasePaper[] = [];
  for (const b of list) {
    if (b.patientId !== patientId || b.encounterId !== encounterId || b.status === 'draft' || b.status === 'cancelled') continue;
    const items = (b.items ?? []).filter(it => it.ticked && it.name?.trim()).map(it => {
      const detail = testDetail(it);
      return { name: clip(it.name.trim(), PAPER_LIMITS.name), ...(detail ? { detail: clip(detail, PAPER_LIMITS.detail) } : {}) };
    }).slice(0, PAPER_LIMITS.items);
    if (!items.length || !/^[A-Za-z0-9_-]{1,64}$/.test(b.id)) continue;
    const notes = [
      `Priority: ${b.priority === 'stat' ? 'immediate' : b.priority === 'urgent' ? 'urgent' : 'routine'}.`,
      b.affectedSide && SIDE[b.affectedSide] ? `Side: ${SIDE[b.affectedSide]}.` : '',
      b.diagnosis?.trim() ? `Diagnosis: ${b.diagnosis.trim().replace(/\.?$/, '.')}` : '',
      b.clinicalNotes?.trim() ? `Clinical notes: ${b.clinicalNotes.trim().replace(/\.?$/, '.')}` : '',
    ].filter(Boolean).join(' ');
    const content: PaperContent = { title: 'Test request', items, note: clip(notes, PAPER_LIMITS.note) };
    const date = paperDate(b.requestDate);
    if (date) content.date = date;
    out.push({ key: `test:${b.id}`, kind: 'test_request', content });
  }
  return out;
}

/** The link from the call page to the investigation request form. */
export function teleconsultTestRequestLink(patientId: string, encounterId: string): string {
  const q = new URLSearchParams({ from: 'teleconsult', encounter: encounterId });
  return `/patients/${encodeURIComponent(patientId)}/investigations/request/new?${q}`;
}

/** The encounter id a request form opened from a call should save (or '' when not from a call). */
export function teleconsultEncounterFromSearch(params: URLSearchParams): string {
  if (params.get('from') !== 'teleconsult') return '';
  const e = params.get('encounter') ?? '';
  return /^[A-Za-z0-9_-]{8,64}$/.test(e) ? e : '';
}

/** JSON with object keys sorted (the server stores JSONB, which reorders keys). */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v as Record<string, unknown>).sort()
      .filter(k => (v as Record<string, unknown>)[k] !== undefined)
      .map(k => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

/** Same content? (A paper already on the page unchanged is not released again.) */
export function sameContent(a: PaperContent | null | undefined, b: PaperContent | null | undefined): boolean {
  return !!a && !!b && stable(a) === stable(b);
}

/** A released paper as the panel needs it (teleconsultService PaperRelease, kept loose). */
export interface ReleasedLike {
  key: string;
  version: number;
  withdrawn: boolean;
  content: PaperContent | null;
}

/** The latest version of each paper from a list of versions (any order). */
export function latestByKey<T extends ReleasedLike>(versions: readonly T[]): Map<string, T> {
  const m = new Map<string, T>();
  for (const v of versions) {
    const was = m.get(v.key);
    if (!was || v.version > was.version) m.set(v.key, v);
  }
  return m;
}

/** Where a paper stands: never released, on the page as it is now, changed since, or taken off. */
export type PaperState = 'new' | 'released' | 'changed' | 'withdrawn';
export function paperState(p: ReleasePaper, now: ReadonlyMap<string, ReleasedLike>): PaperState {
  const r = now.get(p.key);
  if (!r) return 'new';
  if (r.withdrawn) return 'withdrawn';
  return sameContent(r.content, p.content) ? 'released' : 'changed';
}
