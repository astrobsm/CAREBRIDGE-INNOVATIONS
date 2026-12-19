/**
 * What is wrong with a visit payload, or null. Pure; mirrors the server's
 * app_home_care_visit_problem() (20261206140000_home_care_visits.sql), which
 * checks the same against the link's own snapshot. Used by the public visit
 * page before sending and by the tests.
 */

import { validLatLng } from './geo';
import {
  DOSE_STATUSES, EXUDATE_LEVELS, MAX_SIGNATURE_CHARS, MAX_VISIT_PAYLOAD_BYTES, VISIT_LIMITS, WOUND_TISSUES,
  type VisitLinkDocument, type VisitLocation, type VisitPayload, type VisitStamp,
} from './visitTypes';

const LOCATION_ERRORS = ['denied', 'unavailable', 'timeout', 'unsupported'];
const WOUND_KEYS = new Set(['lengthCm', 'widthCm', 'depthCm', 'exudate', 'infectionSigns', 'dressing', 'note', 'products', 'tissue']);
const MED_KEYS = new Set(['id', 'name', 'time', 'given', 'note', 'status', 'reason']);
const isIso = (s: unknown) => typeof s === 'string' && s.length <= 40 && Number.isFinite(Date.parse(s));
const optStr = (s: unknown, max: number) => s === undefined || (typeof s === 'string' && s.length <= max);
const num = (v: unknown, lo: number, hi: number) => v === undefined || (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi);

export function locationProblem(l: VisitLocation | undefined): string | null {
  if (!l || typeof l !== 'object') return 'location';
  if ('error' in l) return LOCATION_ERRORS.includes(l.error) ? null : 'location';
  if (!validLatLng(l.lat, l.lng)) return 'location';
  if (!(typeof l.accuracyM === 'number' && l.accuracyM >= 0 && l.accuracyM <= 100_000)) return 'location';
  return null;
}

function stampProblem(s: VisitStamp | undefined, which: string): string | null {
  if (!s || typeof s !== 'object' || !isIso(s.deviceAt)) return `${which} time`;
  return locationProblem(s.location) ? `${which} location` : null;
}

export function visitPayloadProblem(p: VisitPayload, doc: Pick<VisitLinkDocument, 'services' | 'redFlags' | 'medicines' | 'woundProducts'>): string | null {
  if (!p || p.kind !== 'visit' || p.v !== 1) return 'kind';
  if (typeof p.clientVisitId !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(p.clientVisitId)) return 'visit id';
  if (!isIso(p.deviceSubmittedAt)) return 'time';
  if (!optStr(p.device, VISIT_LIMITS.deviceMax)) return 'device';
  const arrive = stampProblem(p.arrive, 'arrival');
  if (arrive) return arrive;
  if (new TextEncoder().encode(JSON.stringify(p)).length > MAX_VISIT_PAYLOAD_BYTES) return 'too large';
  if (p.phase === 'arrive') return null;
  if (p.phase !== 'complete') return 'phase';
  const leave = stampProblem(p.leave, 'leaving');
  if (leave) return leave;
  if (Date.parse(p.leave.deviceAt) < Date.parse(p.arrive.deviceAt)) return 'leaving before arrival';
  const ids = new Set(doc.services.map(s => s.id));
  if (!p.services || !Array.isArray(p.services.done) || p.services.done.length > VISIT_LIMITS.services) return 'services';
  if (p.services.done.some(id => !ids.has(id))) return 'services';
  if (!optStr(p.services.other, VISIT_LIMITS.otherMax)) return 'services';
  if (!p.services.done.length && !p.services.other?.trim()) return 'no services';
  const v = p.vitals ?? {};
  if (!num(v.sbp, 40, 300) || !num(v.dbp, 15, 200) || !num(v.hr, 20, 260) || !num(v.temp, 25, 45) || !num(v.spo2, 50, 100)
    || !num(v.rr, 3, 90) || !num(v.glucose, 0.5, 60) || !num(v.pain, 0, 10)) return 'vitals';
  if (p.wound) {
    const w = p.wound;
    if (!num(w.lengthCm, 0, 100) || !num(w.widthCm, 0, 100) || !num(w.depthCm, 0, 50)) return 'wound';
    if (w.exudate !== undefined && !EXUDATE_LEVELS.includes(w.exudate)) return 'wound';
    if (w.infectionSigns && (!Array.isArray(w.infectionSigns) || w.infectionSigns.length > VISIT_LIMITS.infectionSigns)) return 'wound';
    if (!optStr(w.dressing, VISIT_LIMITS.dressingMax) || !optStr(w.note, VISIT_LIMITS.otherMax)) return 'wound';
    if (Object.keys(w).some(k => !WOUND_KEYS.has(k))) return 'wound';
    if (w.products !== undefined) {
      const known = new Set((doc.woundProducts ?? []).map(x => x.id));
      if (!Array.isArray(w.products) || w.products.length > VISIT_LIMITS.woundProducts || new Set(w.products).size !== w.products.length
        || w.products.some(id => typeof id !== 'string' || !known.has(id))) return 'wound products';
    }
    if (w.tissue !== undefined) {
      if (!w.tissue || typeof w.tissue !== 'object' || Array.isArray(w.tissue)) return 'wound tissue';
      let sum = 0;
      for (const [k, v] of Object.entries(w.tissue)) {
        if (!(WOUND_TISSUES as readonly string[]).includes(k) || typeof v !== 'number' || !num(v, 0, 100)) return 'wound tissue';
        sum += v;
      }
      if (sum > 100) return 'wound tissue';
    }
  }
  if (p.medicines) {
    if (!Array.isArray(p.medicines) || p.medicines.length > VISIT_LIMITS.medicines) return 'medicines';
    for (const m of p.medicines) {
      if (typeof m.name !== 'string' || !m.name.trim() || m.name.length > 120) return 'medicines';
      if (typeof m.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(m.time)) return 'medicine time';
      if (typeof m.given !== 'boolean' || !optStr(m.note, VISIT_LIMITS.medNoteMax)) return 'medicines';
      if (Object.keys(m).some(k => !MED_KEYS.has(k)) || !optStr(m.reason, VISIT_LIMITS.medReasonMax)) return 'medicines';
      if (m.status !== undefined) {
        if (!DOSE_STATUSES.includes(m.status) || m.given !== (m.status === 'given')) return 'medicines';
        if (m.status !== 'given' && (m.reason ?? '').trim().length < 2) return 'medicine reason';
      }
    }
  }
  if (!Array.isArray(p.redFlags)) return 'red flags';
  const answered = new Map(p.redFlags.map(r => [r.id, r.present]));
  for (const r of doc.redFlags) if (typeof answered.get(r.id) !== 'boolean') return 'red flags';
  if (!optStr(p.notes, VISIT_LIMITS.textMax)) return 'notes';
  if (p.handover && (['s', 'b', 'a', 'r'] as const).some(k => !optStr(p.handover![k], VISIT_LIMITS.sbarMax))) return 'handover';
  const c = p.confirmation;
  if (!c || typeof c.name !== 'string' || c.name.trim().length < 2 || c.name.length > VISIT_LIMITS.nameMax) return 'confirmation';
  if (!optStr(c.relationship, VISIT_LIMITS.relationshipMax)) return 'confirmation';
  if (c.signature && (c.signature.mime !== 'image/png' || typeof c.signature.data !== 'string'
    || c.signature.data.length < 200 || c.signature.data.length > MAX_SIGNATURE_CHARS || !/^[A-Za-z0-9+/]+={0,2}$/.test(c.signature.data))) return 'signature';
  return null;
}

const WORDS: Record<string, string> = {
  'arrival time': 'Record your arrival first.',
  'arrival location': 'The arrival location could not be read — record arrival again.',
  'leaving time': 'Record leaving before sending.',
  'leaving location': 'The leaving location could not be read — record leaving again.',
  'leaving before arrival': 'The leaving time is before the arrival time — check the phone\'s clock and record leaving again.',
  'no services': 'Tick at least one service you gave, or describe it under "Other".',
  services: 'Check the services ticked.',
  vitals: 'A vital sign is outside what is possible — check the numbers.',
  wound: 'Check the wound measurements.',
  'wound products': 'Check the dressing products ticked.',
  'wound tissue': 'The tissue percentages add up to more than 100 — check them.',
  'medicine reason': 'Write why each refused or held dose was not given.',
  'medicine time': 'Enter each medicine time as HH:MM (e.g. 08:30).',
  medicines: 'Check the medicines given.',
  'red flags': 'Answer every red-flag question (Yes or No).',
  confirmation: 'Enter the name of the patient or family member confirming the visit.',
  signature: 'The signature could not be read — clear it and sign again, or leave it blank.',
  'too large': 'The entry is too large — shorten the notes or clear and redo the signature.',
  limit: 'This link has already recorded the most visits allowed today. Call the coordinator.',
};

export const visitProblemInWords = (p: string) => WORDS[p] ?? `The entry could not be accepted (${p}). Check it and try again.`;
