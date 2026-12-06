/**
 * The surgery-link form as typed (strings), its draft in sessionStorage, and
 * the conversion to the payload that is sent. Pure apart from the storage
 * object passed in. The PIN is never stored; the draft is removed once sent.
 */
import { cleanPayload } from '../validate';
import {
  RESULT_KEYS, SURGERY_PAYLOAD_VERSION, VITAL_BOUNDS, VITAL_KEYS, VITAL_LABELS,
  type AnaesthetistPayload, type LinkPhoto, type LinkVitals, type NursePayload, type SurgeryLinkPayload,
  type SurgeryShareKind, type SurgeryShareSnapshot,
} from '../types';

export interface DraftVitals { at: string; values: Record<string, string>; note: string }

export interface SurgeryDraft {
  reviewer: { name: string; phone: string };
  started: boolean;
  review: {
    asaClass: string; asaEmergency: boolean; mallampati: string; airwayNotes: string; notes: string;
    fitness: string; plannedAnaesthesia: string; planNotes: string; conditions: string;
  };
  results: Record<string, string>;
  vitals: DraftVitals[];
  prepared: string[];
  consumablesNote: string;
  note: string;
  photos: LinkPhoto[];
}

const pad = (n: number) => String(n).padStart(2, '0');
/** A Date as the value of an <input type="datetime-local"> (this device's clock). */
export const localInputValue = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

export const emptyVitals = (now: Date): DraftVitals => ({ at: localInputValue(now), values: Object.fromEntries(VITAL_KEYS.map(k => [k, ''])), note: '' });

export function emptyDraft(snapshot: Pick<SurgeryShareSnapshot, 'currentReview'>): SurgeryDraft {
  const cr = snapshot.currentReview;
  return {
    reviewer: { name: '', phone: '' },
    started: false,
    review: {
      asaClass: cr?.asaClass ? String(cr.asaClass) : '',
      asaEmergency: false,
      mallampati: cr?.mallampati ? String(cr.mallampati) : '',
      airwayNotes: cr?.airwayNotes ?? '',
      notes: '',
      fitness: '',
      plannedAnaesthesia: '',
      planNotes: '',
      conditions: '',
    },
    results: {},
    vitals: [],
    prepared: [],
    consumablesNote: '',
    note: '',
    photos: [],
  };
}

export const draftKey = (token: string) => `surgery-link-draft:${token.slice(0, 16)}`;

export function loadDraft(store: Storage | null, key: string, snapshot: Pick<SurgeryShareSnapshot, 'currentReview'>): SurgeryDraft {
  const base = emptyDraft(snapshot);
  try {
    const raw = store?.getItem(key);
    if (!raw) return base;
    const d = JSON.parse(raw) as Partial<SurgeryDraft>;
    return {
      ...base, ...d,
      reviewer: { ...base.reviewer, ...(d.reviewer ?? {}) },
      review: { ...base.review, ...(d.review ?? {}) },
      results: { ...(d.results ?? {}) },
      vitals: Array.isArray(d.vitals) ? d.vitals : [],
      prepared: Array.isArray(d.prepared) ? d.prepared : [],
      photos: Array.isArray(d.photos) ? d.photos : [],
    };
  } catch { return base; }
}

export function saveDraft(store: Storage | null, key: string, d: SurgeryDraft) {
  try { store?.setItem(key, JSON.stringify(d)); } catch {
    // Photos can exceed the storage quota: keep everything else.
    try { store?.setItem(key, JSON.stringify({ ...d, photos: [] })); } catch { /* storage unavailable */ }
  }
}

export function clearDraft(store: Storage | null, key: string) {
  try { store?.removeItem(key); } catch { /* ignore */ }
}

/** Vital-sign boxes that are filled but not a number in range, as "row N: label". */
export function badVitals(d: SurgeryDraft): string[] {
  const out: string[] = [];
  d.vitals.forEach((row, i) => {
    if (!row.at || Number.isNaN(new Date(row.at).getTime())) out.push(`set ${i + 1}: time`);
    for (const k of VITAL_KEYS) {
      const s = (row.values[k] ?? '').trim();
      if (!s) continue;
      const n = Number(s);
      const [lo, hi] = VITAL_BOUNDS[k];
      if (!Number.isFinite(n) || n < lo || n > hi) out.push(`set ${i + 1}: ${VITAL_LABELS[k]} (${lo}–${hi})`);
    }
  });
  return out;
}

export function describeDevice(nav?: { userAgent?: string; userAgentData?: { platform?: string; mobile?: boolean } }): string {
  const p = nav?.userAgentData?.platform;
  if (p) return `${p}${nav?.userAgentData?.mobile ? ' (mobile)' : ''}`;
  return (nav?.userAgent ?? '').slice(0, 160);
}

function toVitals(rows: DraftVitals[]): LinkVitals[] {
  return rows
    .map(r => {
      const v: LinkVitals = { at: new Date(r.at).toISOString() };
      for (const k of VITAL_KEYS) {
        const s = (r.values[k] ?? '').trim();
        if (s) (v as unknown as Record<string, number>)[k] = Number(s);
      }
      if (r.note.trim()) v.note = r.note.trim().slice(0, 500);
      return v;
    })
    .filter(v => VITAL_KEYS.some(k => (v as unknown as Record<string, unknown>)[k] !== undefined));
}

export function draftToPayload(kind: SurgeryShareKind, d: SurgeryDraft, device: string): SurgeryLinkPayload {
  const reviewer = { name: d.reviewer.name.trim(), phone: d.reviewer.phone.trim(), device: device || undefined };
  if (kind === 'anaesthetist') {
    const r = d.review;
    const p: AnaesthetistPayload = {
      v: SURGERY_PAYLOAD_VERSION, kind, reviewer,
      review: {
        asaClass: Number(r.asaClass) as AnaesthetistPayload['review']['asaClass'],
        mallampati: Number(r.mallampati) as AnaesthetistPayload['review']['mallampati'],
        fitness: r.fitness as AnaesthetistPayload['review']['fitness'],
        ...(r.asaEmergency ? { asaEmergency: true } : {}),
        airwayNotes: r.airwayNotes.trim(),
        notes: r.notes.trim(),
        ...(r.plannedAnaesthesia ? { plannedAnaesthesia: r.plannedAnaesthesia as AnaesthetistPayload['review']['plannedAnaesthesia'] } : {}),
        planNotes: r.planNotes.trim(),
        conditions: r.conditions.trim(),
      },
    };
    return cleanPayload(p);
  }
  const results = Object.fromEntries(RESULT_KEYS.map(k => [k, (d.results[k] ?? '').trim()]).filter(([, v]) => v));
  const p: NursePayload = {
    v: SURGERY_PAYLOAD_VERSION, kind, reviewer,
    results,
    vitals: toVitals(d.vitals),
    prepared: [...new Set(d.prepared)],
    consumablesNote: d.consumablesNote.trim(),
    note: d.note.trim(),
    photos: d.photos,
  };
  return cleanPayload(p);
}

/** The validator's terse reason, for the person filling the form. */
export function problemInWords(problem: string): string {
  if (problem === 'reviewer name') return 'Enter your full name.';
  if (problem === 'reviewer phone') return 'Enter a phone number the surgeon can call you on.';
  if (problem === 'nothing entered') return 'Nothing has been entered yet.';
  if (problem === 'ASA class') return 'Choose the ASA class.';
  if (problem === 'Mallampati') return 'Choose the Mallampati class.';
  if (problem === 'fitness') return 'Choose whether the patient is fit for anaesthesia.';
  if (problem === 'prepared item') return 'The consumables list has changed. Reload the page and tick them again.';
  if (problem.startsWith('result ') && problem.endsWith(' date')) return 'A result date is not a valid date.';
  if (problem.startsWith('vital')) return 'Check the vital signs: one is missing a time, is not a number, or is out of range.';
  if (problem.startsWith('photo')) return 'An ECG photo could not be used. Remove it and take it again.';
  if (problem === 'too many vital-sign sets') return 'Too many vital-sign sets in one submission: send the rest in a second one.';
  return `Please check the form (${problem}).`;
}
