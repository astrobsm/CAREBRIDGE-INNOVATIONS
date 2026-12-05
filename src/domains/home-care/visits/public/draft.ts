/**
 * The visit being recorded, as typed, kept on the phone until it is sent.
 * Pure apart from the storage object passed in.
 *
 * Poor networks: the draft (arrival and leaving stamps included) lives in
 * localStorage under the link, so closing the tab, a dead battery or no
 * signal loses nothing; it is removed once the server has the visit. The PIN
 * is never stored, nor the confirming signature (re-signed after a reload).
 */

import type {
  ExudateLevel, PainTool, VisitCompletePayload, VisitArrivePayload, VisitLinkDocument, VisitStamp, VisitVitals,
} from '../visitTypes';

export const VITAL_FIELDS = ['sbp', 'dbp', 'hr', 'temp', 'spo2', 'rr', 'glucose', 'pain'] as const;
export type VitalField = typeof VITAL_FIELDS[number];

export interface DraftMed { id?: string; name: string; time: string; given: boolean; note: string }

export interface VisitDraft {
  clientVisitId: string;
  arrive?: VisitStamp;
  /** The server has the arrival (its own arrival time is stamped). */
  arriveSent?: boolean;
  leave?: VisitStamp;
  done: string[];
  other: string;
  vitals: Record<VitalField, string>;
  wound: { lengthCm: string; widthCm: string; depthCm: string; exudate: ExudateLevel | ''; infectionSigns: string[]; dressing: string; note: string };
  meds: DraftMed[];
  redFlags: Record<string, boolean>;
  notes: string;
  handover: { s: string; b: string; a: string; r: string };
  confirmName: string;
  confirmRelationship: string;
  savedAt?: string;
}

export const newClientVisitId = () =>
  (globalThis.crypto?.randomUUID?.() ?? `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

export function emptyVisitDraft(id: string = newClientVisitId()): VisitDraft {
  return {
    clientVisitId: id,
    done: [],
    other: '',
    vitals: Object.fromEntries(VITAL_FIELDS.map(k => [k, ''])) as Record<VitalField, string>,
    wound: { lengthCm: '', widthCm: '', depthCm: '', exudate: '', infectionSigns: [], dressing: '', note: '' },
    meds: [],
    redFlags: {},
    notes: '',
    handover: { s: '', b: '', a: '', r: '' },
    confirmName: '',
    confirmRelationship: '',
  };
}

/** A typed number, or undefined. "37,5" reads as 37.5. */
export function parseNum(s: string): number | undefined {
  const t = (s || '').trim().replace(',', '.');
  if (!t) return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}

const nonEmpty = <T extends Record<string, unknown>>(o: T): T | undefined => (Object.values(o).some(v => v !== undefined) ? o : undefined);
const trimOpt = (s: string) => (s.trim() ? s.trim() : undefined);

export function arrivePayload(d: VisitDraft, now: Date, device?: string): VisitArrivePayload {
  if (!d.arrive) throw new Error('Record arrival first.');
  return { v: 1, kind: 'visit', phase: 'arrive', clientVisitId: d.clientVisitId, arrive: d.arrive, deviceSubmittedAt: now.toISOString(), ...(device ? { device } : {}) };
}

export function completePayload(d: VisitDraft, doc: Pick<VisitLinkDocument, 'redFlags' | 'painTool' | 'woundCare'>, now: Date, signature?: string | null, device?: string): VisitCompletePayload {
  if (!d.arrive || !d.leave) throw new Error('Record arrival and leaving first.');
  const vitals: VisitVitals = {};
  for (const k of VITAL_FIELDS) { const n = parseNum(d.vitals[k]); if (n !== undefined) (vitals as Record<string, number>)[k] = n; }
  if (vitals.pain !== undefined) vitals.painTool = doc.painTool as PainTool;
  const w = d.wound;
  const wound = doc.woundCare ? nonEmpty({
    lengthCm: parseNum(w.lengthCm), widthCm: parseNum(w.widthCm), depthCm: parseNum(w.depthCm),
    exudate: w.exudate || undefined, infectionSigns: w.infectionSigns.length ? [...w.infectionSigns] : undefined,
    dressing: trimOpt(w.dressing), note: trimOpt(w.note),
  }) : undefined;
  const meds = d.meds.filter(m => m.name.trim()).map(m => ({ ...(m.id ? { id: m.id } : {}), name: m.name.trim(), time: m.time, given: m.given, ...(m.note.trim() ? { note: m.note.trim() } : {}) }));
  const ho = nonEmpty({ s: trimOpt(d.handover.s), b: trimOpt(d.handover.b), a: trimOpt(d.handover.a), r: trimOpt(d.handover.r) });
  return JSON.parse(JSON.stringify({
    v: 1, kind: 'visit', phase: 'complete', clientVisitId: d.clientVisitId,
    arrive: d.arrive, leave: d.leave, deviceSubmittedAt: now.toISOString(),
    services: { done: [...d.done], other: trimOpt(d.other) },
    vitals: Object.keys(vitals).length ? vitals : undefined,
    wound,
    medicines: meds.length ? meds : undefined,
    redFlags: doc.redFlags.map(r => ({ id: r.id, present: d.redFlags[r.id] === true })).filter(r => typeof d.redFlags[r.id] === 'boolean'),
    notes: trimOpt(d.notes),
    handover: ho,
    confirmation: {
      name: d.confirmName.trim(),
      relationship: trimOpt(d.confirmRelationship),
      ...(signature ? { signature: { mime: 'image/png', data: signature } } : {}),
    },
    ...(device ? { device } : {}),
  })) as VisitCompletePayload;
}

/** Red flags answered "yes" (shown with their escalation at once). */
export const raisedFlags = (d: VisitDraft, doc: Pick<VisitLinkDocument, 'redFlags'>) => doc.redFlags.filter(r => d.redFlags[r.id] === true);

export const visitDraftKey = (token: string) => `hc-visit-draft:${token.slice(0, 16)}`;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function saveVisitDraft(store: Store | null | undefined, key: string, d: VisitDraft, now: Date = new Date()): boolean {
  if (!store) return false;
  // Only the draft's own fields: anything else (a PIN, a signature) never reaches the phone's storage.
  const allowed = new Set([...Object.keys(emptyVisitDraft(d.clientVisitId)), 'arrive', 'arriveSent', 'leave']);
  const kept = Object.fromEntries(Object.entries(d).filter(([k]) => allowed.has(k) && !/pin|signature/i.test(k)));
  try { store.setItem(key, JSON.stringify({ ...kept, savedAt: now.toISOString() })); return true; } catch { return false; }
}

export function loadVisitDraft(store: Store | null | undefined, key: string): VisitDraft | null {
  try {
    const raw = store?.getItem(key);
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<VisitDraft>;
    if (!d || typeof d.clientVisitId !== 'string') return null;
    const base = emptyVisitDraft(d.clientVisitId);
    return {
      ...base, ...d,
      vitals: { ...base.vitals, ...(d.vitals ?? {}) },
      wound: { ...base.wound, ...(d.wound ?? {}) },
      handover: { ...base.handover, ...(d.handover ?? {}) },
      done: Array.isArray(d.done) ? d.done : [],
      meds: Array.isArray(d.meds) ? d.meds : [],
      redFlags: d.redFlags && typeof d.redFlags === 'object' ? d.redFlags : {},
    };
  } catch { return null; }
}

export function clearVisitDraft(store: Store | null | undefined, key: string) {
  try { store?.removeItem(key); } catch { /* ignore */ }
}
