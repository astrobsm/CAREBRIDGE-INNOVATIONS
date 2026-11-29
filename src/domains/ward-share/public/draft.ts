/**
 * The reviewer's form as typed (strings), its draft in sessionStorage, and
 * the conversion to the payload that is sent. Pure apart from the storage
 * object passed in.
 *
 * The draft survives a reload or a dropped connection in the same tab, and
 * is removed once the review is submitted. The PIN is never stored.
 */

import { cleanPayload } from '../validate';
import {
  WARD_PAYLOAD_VERSION,
  type ExudateLevel, type ProblemTrend, type ResultFlag, type ReviewerRole, type WardReviewPayload, type WardReviewPhoto,
  type WardShareSnapshot,
} from '../types';

export const VITAL_KEYS = ['temperature', 'pulse', 'systolic', 'diastolic', 'respiratoryRate', 'spo2', 'pain', 'urineOutputMl', 'urinePeriodHours'] as const;
export type VitalKey = typeof VITAL_KEYS[number];

export interface DraftWound {
  woundId: string | null;
  label: string;
  lengthCm: string;
  widthCm: string;
  depthCm: string;
  woundBed: string[];
  exudateAmount: ExudateLevel | '';
  infectionSigns: string[];
  note: string;
}

export interface DraftResult { name: string; value: string; unit: string; flag: ResultFlag | ''; note: string }

export interface DraftForm {
  reviewer: { name: string; role: ReviewerRole | ''; phone: string };
  /** The reviewer confirmed their details and started the review. */
  started: boolean;
  vitals: Record<VitalKey, string>;
  vitalsNote: string;
  problems: Record<string, { status: ProblemTrend | ''; note: string }>;
  wounds: DraftWound[];
  results: DraftResult[];
  plans: string[];
  generalNote: string;
  photoConsent: boolean;
  photos: WardReviewPhoto[];
}

export const emptyResult = (): DraftResult => ({ name: '', value: '', unit: '', flag: '', note: '' });

export function emptyDraft(snapshot: Pick<WardShareSnapshot, 'wounds'>): DraftForm {
  const wound = (id: string | null, label: string): DraftWound => ({ woundId: id, label, lengthCm: '', widthCm: '', depthCm: '', woundBed: [], exudateAmount: '', infectionSigns: [], note: '' });
  return {
    reviewer: { name: '', role: '', phone: '' },
    started: false,
    vitals: Object.fromEntries(VITAL_KEYS.map(k => [k, ''])) as Record<VitalKey, string>,
    vitalsNote: '',
    problems: {},
    wounds: snapshot.wounds.length ? snapshot.wounds.map(w => wound(w.id, w.label)) : [wound(null, 'Wound')],
    results: [],
    plans: [],
    generalNote: '',
    photoConsent: false,
    photos: [],
  };
}

/** A typed number, or undefined when blank or not a number. "37,5" is read as 37.5. */
export function parseNum(s: string): number | undefined {
  const t = (s || '').trim().replace(',', '.');
  if (!t) return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}

/** Typed text that is not a number, for the vitals the reviewer must correct. */
export function badNumbers(d: DraftForm): VitalKey[] {
  return VITAL_KEYS.filter(k => d.vitals[k].trim() && parseNum(d.vitals[k]) === undefined);
}

export function draftToPayload(d: DraftForm, device: string, seenAt: Date): WardReviewPayload {
  const vitals: Record<string, unknown> = {};
  for (const k of VITAL_KEYS) { const n = parseNum(d.vitals[k]); if (n !== undefined) vitals[k] = n; }
  if (d.vitalsNote.trim()) vitals.note = d.vitalsNote;
  return cleanPayload({
    v: WARD_PAYLOAD_VERSION,
    reviewer: { name: d.reviewer.name, role: d.reviewer.role as ReviewerRole, phone: d.reviewer.phone, device: device.slice(0, 300) },
    seenAt: seenAt.toISOString(),
    vitals,
    problems: Object.entries(d.problems).filter(([, v]) => v.status).map(([problemId, v]) => ({ problemId, status: v.status as ProblemTrend, note: v.note })),
    wounds: d.wounds.map(w => ({
      woundId: w.woundId, label: w.label,
      lengthCm: parseNum(w.lengthCm), widthCm: parseNum(w.widthCm), depthCm: parseNum(w.depthCm),
      woundBed: w.woundBed, exudateAmount: w.exudateAmount || undefined, infectionSigns: w.infectionSigns, note: w.note,
    })),
    results: d.results.map(r => ({ name: r.name, value: r.value, unit: r.unit, flag: r.flag || undefined, note: r.note })),
    planSuggestions: d.plans,
    generalNote: d.generalNote,
    photoConsent: d.photoConsent,
    photos: d.photos,
  });
}

/** What this browser says about itself (the server adds IP and user agent). */
export function describeDevice(nav: { platform?: string; language?: string; userAgentData?: { platform?: string; mobile?: boolean } } | undefined, screen: { width?: number; height?: number } | undefined): string {
  const platform = nav?.userAgentData?.platform || nav?.platform || 'unknown platform';
  const mobile = nav?.userAgentData?.mobile ? 'mobile' : '';
  const size = screen?.width && screen?.height ? `${screen.width}×${screen.height}` : '';
  return [platform, mobile, size, nav?.language].filter(Boolean).join(' · ').slice(0, 300);
}

export const draftKey = (token: string) => `ward-review-draft:${token.slice(0, 12)}`;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Keep the draft; when the photos do not fit in storage, keep the rest. */
export function saveDraft(store: Store | null | undefined, key: string, d: DraftForm): 'saved' | 'saved_without_photos' | 'not_saved' {
  if (!store) return 'not_saved';
  try { store.setItem(key, JSON.stringify(d)); return 'saved'; } catch { /* quota */ }
  try { store.setItem(key, JSON.stringify({ ...d, photos: [] })); return 'saved_without_photos'; } catch { return 'not_saved'; }
}

export function loadDraft(store: Store | null | undefined, key: string, snapshot: Pick<WardShareSnapshot, 'wounds'>): DraftForm {
  const base = emptyDraft(snapshot);
  try {
    const raw = store?.getItem(key);
    if (!raw) return base;
    const d = JSON.parse(raw) as Partial<DraftForm>;
    return {
      ...base, ...d,
      reviewer: { ...base.reviewer, ...(d.reviewer ?? {}) },
      vitals: { ...base.vitals, ...(d.vitals ?? {}) },
      problems: { ...(d.problems ?? {}) },
      wounds: Array.isArray(d.wounds) && d.wounds.length ? d.wounds : base.wounds,
      results: Array.isArray(d.results) ? d.results : [],
      plans: Array.isArray(d.plans) ? d.plans : [],
      photos: Array.isArray(d.photos) ? d.photos : [],
    };
  } catch {
    return base;
  }
}

export function clearDraft(store: Store | null | undefined, key: string) {
  try { store?.removeItem(key); } catch { /* ignore */ }
}
