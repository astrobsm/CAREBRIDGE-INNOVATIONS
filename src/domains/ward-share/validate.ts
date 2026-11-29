/**
 * The checks a shared ward-round submission must pass — the same rules, in
 * the same order, as the database's app_ward_share_payload_problem() in
 * supabase/migrations/20261130130000_ward_round_shares.sql. The public page
 * runs them before sending so the reviewer is told in words; the server runs
 * them again because the page is public.
 *
 * Imports only ./types (no EMR): the public page uses it.
 */

import {
  EXUDATE_AMOUNTS, LIMITS, PROBLEM_TRENDS, RESULT_FLAGS, REVIEWER_ROLES, VITAL_BOUNDS,
  type ReviewerIdentity, type WardReviewPayload,
} from './types';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown, min: number, max: number) => typeof v === 'string' && v.trim().length >= min && v.length <= max;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const PHONE = /^[0-9+() .-]{7,24}$/;

const TOP_KEYS = new Set(['v', 'reviewer', 'seenAt', 'vitals', 'problems', 'wounds', 'results', 'planSuggestions', 'generalNote', 'photoConsent', 'photos']);
const WOUND_KEYS = new Set(['woundId', 'label', 'lengthCm', 'widthCm', 'depthCm', 'woundBed', 'exudateAmount', 'infectionSigns', 'note']);

/** UTF-8 byte length (what octet_length counts on the server). */
export const byteLength = (s: string) => new TextEncoder().encode(s).length;

/** The reviewer's details, in words a person can fix, or null. */
export function reviewerProblem(r: Partial<ReviewerIdentity> | null | undefined): string | null {
  if (!r || !isStr(r.name, 2, LIMITS.nameMax)) return 'Enter your full name.';
  if (!REVIEWER_ROLES.includes(r.role as never)) return 'Choose your role (doctor, nurse or other clinician).';
  const phone = (r.phone ?? '').trim();
  if (!PHONE.test(phone) || phone.replace(/\D/g, '').length < 7) return 'Enter a phone number we can reach you on.';
  if (r.device !== undefined && !isStr(r.device, 0, LIMITS.deviceMax)) return 'Device description too long.';
  return null;
}

/**
 * What is wrong with a payload, or null. The short codes are the server's
 * own (e.g. 'reviewer phone', 'photo consent', 'nothing entered').
 */
export function payloadProblem(input: unknown): string | null {
  if (!isObj(input)) return 'not an object';
  const p = input;
  const { photos: _photos, ...rest } = p;
  if (byteLength(JSON.stringify(rest)) > LIMITS.payloadBytes) return 'too large';
  for (const k of Object.keys(p)) if (!TOP_KEYS.has(k)) return `unknown field ${k.slice(0, 40)}`;

  const r = p.reviewer;
  if (!isObj(r)) return 'reviewer missing';
  if (!isStr(r.name, 2, LIMITS.nameMax)) return 'reviewer name';
  if (!REVIEWER_ROLES.includes(r.role as never)) return 'reviewer role';
  if (typeof r.phone !== 'string') return 'reviewer phone';
  const phone = r.phone.trim();
  if (!PHONE.test(phone) || phone.replace(/\D/g, '').length < 7) return 'reviewer phone';
  if ('device' in r && !isStr(r.device, 0, LIMITS.deviceMax)) return 'reviewer device';
  if ('seenAt' in p && !isStr(p.seenAt, 0, 40)) return 'seenAt';
  if ('v' in p && !isNum(p.v)) return 'version';

  let entered = false;

  if ('vitals' in p && p.vitals !== null) {
    if (!isObj(p.vitals)) return 'vitals';
    for (const [k, v] of Object.entries(p.vitals)) {
      if (k === 'note') {
        if (!isStr(v, 0, LIMITS.vitalsNoteMax)) return 'vitals note';
        if ((v as string).trim()) entered = true;
      } else if (k in VITAL_BOUNDS) {
        if (!isNum(v)) return `vitals ${k}`;
        const [lo, hi] = VITAL_BOUNDS[k as keyof typeof VITAL_BOUNDS];
        if (v < lo || v > hi) return `vitals ${k} out of range`;
        entered = true;
      } else return `vitals field ${k.slice(0, 40)}`;
    }
  }

  if ('problems' in p) {
    if (!Array.isArray(p.problems) || p.problems.length > LIMITS.problems) return 'problems';
    for (const x of p.problems) {
      if (!isObj(x)) return 'problem';
      if (!isStr(x.problemId, 1, 80)) return 'problem id';
      if (!PROBLEM_TRENDS.includes(x.status as never)) return 'problem status';
      if ('note' in x && !isStr(x.note, 0, LIMITS.noteMax)) return 'problem note';
      entered = true;
    }
  }

  if ('wounds' in p) {
    if (!Array.isArray(p.wounds) || p.wounds.length > LIMITS.wounds) return 'wounds';
    for (const x of p.wounds) {
      if (!isObj(x)) return 'wound';
      for (const [k, v] of Object.entries(x)) {
        if (!WOUND_KEYS.has(k)) return `wound field ${k.slice(0, 40)}`;
        if (k === 'lengthCm' || k === 'widthCm' || k === 'depthCm') {
          if (!isNum(v) || v < 0 || v > 200) return `wound ${k}`;
        } else if (k === 'woundBed' || k === 'infectionSigns') {
          if (!Array.isArray(v) || v.length > LIMITS.tagCount || v.some(t => !isStr(t, 1, LIMITS.tagMax))) return `wound ${k}`;
        } else if (k === 'exudateAmount') {
          if (!EXUDATE_AMOUNTS.includes(v as never)) return 'wound exudate';
        } else if (k === 'woundId') {
          if (!(v === null || (typeof v === 'string' && v.length <= 80))) return 'wound id';
        } else if (k === 'label') {
          if (!isStr(v, 0, 120)) return 'wound label';
        } else if (k === 'note') {
          if (!isStr(v, 0, LIMITS.noteMax)) return 'wound note';
        }
      }
      entered = true;
    }
  }

  if ('results' in p) {
    if (!Array.isArray(p.results) || p.results.length > LIMITS.results) return 'results';
    for (const x of p.results) {
      if (!isObj(x)) return 'result';
      if (!isStr(x.name, 1, LIMITS.resultNameMax)) return 'result name';
      if (typeof x.value !== 'string' && !isNum(x.value)) return 'result value';
      const value = String(x.value);
      if (!value.trim() || value.length > LIMITS.resultValueMax) return 'result value';
      if ('unit' in x && !isStr(x.unit, 0, LIMITS.resultUnitMax)) return 'result unit';
      if ('flag' in x && !RESULT_FLAGS.includes(x.flag as never)) return 'result flag';
      if ('note' in x && !isStr(x.note, 0, LIMITS.resultNoteMax)) return 'result note';
      entered = true;
    }
  }

  if ('planSuggestions' in p) {
    if (!Array.isArray(p.planSuggestions) || p.planSuggestions.length > LIMITS.planSuggestions) return 'plan suggestions';
    for (const s of p.planSuggestions) {
      if (!isStr(s, 1, LIMITS.planMax)) return 'plan suggestion';
      entered = true;
    }
  }

  if ('generalNote' in p) {
    if (!isStr(p.generalNote, 0, LIMITS.generalNoteMax)) return 'note';
    if ((p.generalNote as string).trim()) entered = true;
  }
  if ('photoConsent' in p && typeof p.photoConsent !== 'boolean') return 'photo consent';

  if ('photos' in p) {
    if (!Array.isArray(p.photos) || p.photos.length > LIMITS.photos) return 'photos';
    if (p.photos.length > 0 && p.photoConsent !== true) return 'photo consent';
    let total = 0;
    for (const x of p.photos) {
      if (!isObj(x)) return 'photo';
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(String(x.mime))) return 'photo type';
      if (typeof x.data !== 'string' || x.data.length > LIMITS.photoChars || !BASE64.test(x.data)) return 'photo data';
      if ('caption' in x && !isStr(x.caption, 0, LIMITS.captionMax)) return 'photo caption';
      if ('woundId' in x && !(x.woundId === null || typeof x.woundId === 'string')) return 'photo wound';
      if ('width' in x && !isNum(x.width)) return 'photo width';
      if ('height' in x && !isNum(x.height)) return 'photo height';
      total += x.data.length;
      entered = true;
    }
    if (total > LIMITS.photoTotalChars) return 'photos too large';
  }

  if (!entered) return 'nothing entered';
  return null;
}

/** A server or client code in words for the reviewer. */
export function problemInWords(code: string): string {
  if (code === 'nothing entered') return 'Nothing has been entered yet. Record at least one finding before sending.';
  if (code === 'photo consent') return 'Confirm that the patient agreed to the photographs, or remove them.';
  if (code.startsWith('reviewer')) return 'Check your name, role and phone number.';
  if (code.startsWith('vitals')) return `Check the vital signs (${code.replace(/^vitals ?/, '') || 'values'}).`;
  if (code.startsWith('photo')) return 'One of the photos could not be accepted. Remove it and add it again.';
  if (code === 'too large') return 'The review is too long. Shorten the notes and try again.';
  if (code.startsWith('wound')) return 'Check the wound entries.';
  if (code.startsWith('result')) return 'Check the new results (name and value are needed for each).';
  if (code.startsWith('plan')) return 'Check the suggested plan changes.';
  if (code.startsWith('problem')) return 'Check the problem entries.';
  return 'The review could not be accepted. Check the entries and try again.';
}

/**
 * The payload as it will be sent: blank strings and empty sections dropped,
 * numbers kept, notes trimmed. The form holds strings; this is the one place
 * they become the wire shape.
 */
export function cleanPayload(p: WardReviewPayload): WardReviewPayload {
  const trim = (s?: string) => (s ?? '').trim();
  const out: WardReviewPayload = { v: p.v, reviewer: { ...p.reviewer, name: trim(p.reviewer.name), phone: trim(p.reviewer.phone) } };
  if (p.seenAt) out.seenAt = p.seenAt;
  if (p.vitals) {
    const v: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(p.vitals)) {
      if (k === 'note') { if (trim(val as string)) v.note = trim(val as string); } else if (isNum(val)) v[k] = val;
    }
    if (Object.keys(v).length) out.vitals = v as WardReviewPayload['vitals'];
  }
  const problems = (p.problems ?? []).filter(x => x.status).map(x => ({ problemId: x.problemId, status: x.status, ...(trim(x.note) ? { note: trim(x.note) } : {}) }));
  if (problems.length) out.problems = problems;
  const wounds = (p.wounds ?? []).map(w => {
    const o: Record<string, unknown> = {};
    if (w.woundId !== undefined) o.woundId = w.woundId;
    if (trim(w.label)) o.label = trim(w.label);
    for (const k of ['lengthCm', 'widthCm', 'depthCm'] as const) if (isNum(w[k])) o[k] = w[k];
    if (w.woundBed?.length) o.woundBed = [...w.woundBed];
    if (w.exudateAmount) o.exudateAmount = w.exudateAmount;
    if (w.infectionSigns?.length) o.infectionSigns = [...w.infectionSigns];
    if (trim(w.note)) o.note = trim(w.note);
    return o;
  }).filter(o => Object.keys(o).some(k => k !== 'woundId' && k !== 'label'));
  if (wounds.length) out.wounds = wounds as WardReviewPayload['wounds'];
  const results = (p.results ?? []).filter(r => trim(r.name) && trim(String(r.value ?? ''))).map(r => ({
    name: trim(r.name), value: typeof r.value === 'number' ? r.value : trim(r.value),
    ...(trim(r.unit) ? { unit: trim(r.unit) } : {}), ...(r.flag ? { flag: r.flag } : {}), ...(trim(r.note) ? { note: trim(r.note) } : {}),
  }));
  if (results.length) out.results = results;
  const plans = (p.planSuggestions ?? []).map(trim).filter(Boolean);
  if (plans.length) out.planSuggestions = plans;
  if (trim(p.generalNote)) out.generalNote = trim(p.generalNote);
  if (p.photos?.length) { out.photos = p.photos.map(x => ({ ...x })); out.photoConsent = p.photoConsent === true; }
  return out;
}
