/**
 * What is wrong with a link submission, or null. The database function
 * app_surgery_share_payload_problem checks the same rules again (the page
 * that sends it is public). No imports beyond ./types.
 */
import {
  ANAESTHESIA_PLANS, FITNESS, LIMITS, RESULT_FIELDS, VITAL_BOUNDS,
  type SurgeryLinkPayload, type SurgeryShareKind,
} from './types';

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, min: number, max: number) => typeof v === 'string' && v.trim().length >= min && v.length <= max;
const optStr = (o: Record<string, unknown>, k: string, max: number) => !(k in o) || str(o[k], 0, max);
const PHONE = /^[0-9+() .-]{7,24}$/;
const RESULT_OPTIONS = new Map(RESULT_FIELDS.filter(f => f.options).map(f => [f.key, f.options!]));
const DATE_KEYS = new Set(RESULT_FIELDS.filter(f => f.date).map(f => f.key));

function reviewerProblem(r: unknown): string | null {
  if (!isObj(r)) return 'reviewer missing';
  for (const k of Object.keys(r)) if (!['name', 'phone', 'device'].includes(k)) return `reviewer field ${k.slice(0, 40)}`;
  if (!str(r.name, 2, 120)) return 'reviewer name';
  if (typeof r.phone !== 'string' || !PHONE.test(r.phone.trim()) || r.phone.replace(/\D/g, '').length < 7) return 'reviewer phone';
  if (!optStr(r, 'device', 300)) return 'reviewer device';
  return null;
}

export function payloadProblem(kind: SurgeryShareKind, p: unknown, consumableIds: string[] = []): string | null {
  if (!isObj(p)) return 'not an object';
  if (p.kind !== kind) return 'wrong kind for this link';
  if (typeof p.v !== 'number') return 'version';
  const rp = reviewerProblem(p.reviewer);
  if (rp) return rp;

  if (kind === 'anaesthetist') {
    for (const k of Object.keys(p)) if (!['v', 'kind', 'reviewer', 'review'].includes(k)) return `unknown field ${k.slice(0, 40)}`;
    const r = p.review;
    if (!isObj(r)) return 'review missing';
    for (const k of Object.keys(r)) {
      if (!['asaClass', 'asaEmergency', 'mallampati', 'airwayNotes', 'notes', 'fitness', 'plannedAnaesthesia', 'planNotes', 'conditions'].includes(k)) return `review field ${k.slice(0, 40)}`;
    }
    if (![1, 2, 3, 4, 5].includes(r.asaClass as number)) return 'ASA class';
    if ('asaEmergency' in r && typeof r.asaEmergency !== 'boolean') return 'ASA emergency';
    if (![1, 2, 3, 4].includes(r.mallampati as number)) return 'Mallampati';
    if (!(FITNESS as readonly string[]).includes(r.fitness as string)) return 'fitness';
    if ('plannedAnaesthesia' in r && !(ANAESTHESIA_PLANS as readonly string[]).includes(r.plannedAnaesthesia as string)) return 'planned anaesthesia';
    for (const k of ['airwayNotes', 'planNotes', 'conditions']) if (!optStr(r, k, LIMITS.text)) return k;
    if (!optStr(r, 'notes', LIMITS.longText)) return 'notes';
    return null;
  }

  // nurse
  for (const k of Object.keys(p)) {
    if (!['v', 'kind', 'reviewer', 'results', 'vitals', 'prepared', 'consumablesNote', 'note', 'photos'].includes(k)) return `unknown field ${k.slice(0, 40)}`;
  }
  let entered = false;
  if ('results' in p) {
    if (!isObj(p.results)) return 'results';
    for (const [k, v] of Object.entries(p.results)) {
      if (!RESULT_FIELDS.some(f => f.key === k)) return `result ${k.slice(0, 40)}`;
      if (!str(v, 1, LIMITS.resultValue)) return `result ${k}`;
      const opts = RESULT_OPTIONS.get(k);
      if (opts && !opts.includes(v as string)) return `result ${k}`;
      if (DATE_KEYS.has(k) && !/^\d{4}-\d{2}-\d{2}$/.test(v as string)) return `result ${k} date`;
      if (!DATE_KEYS.has(k) && !['glucoseUnit', 'creatinineUnit'].includes(k)) entered = true;
    }
  }
  if ('vitals' in p) {
    if (!Array.isArray(p.vitals)) return 'vitals';
    if (p.vitals.length > LIMITS.vitalsRows) return 'too many vital-sign sets';
    for (const row of p.vitals) {
      if (!isObj(row)) return 'vital-sign set';
      if (typeof row.at !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(row.at) || Number.isNaN(Date.parse(row.at))) return 'vital-sign time';
      let any = false;
      for (const [k, v] of Object.entries(row)) {
        if (k === 'at') continue;
        if (k === 'note') { if (!str(v, 0, 500)) return 'vital-sign note'; continue; }
        const b = VITAL_BOUNDS[k];
        if (!b) return `vital ${k.slice(0, 40)}`;
        if (typeof v !== 'number' || !Number.isFinite(v) || v < b[0] || v > b[1]) return `vital ${k} out of range`;
        any = true;
      }
      if (!any) return 'empty vital-sign set';
      entered = true;
    }
  }
  if ('prepared' in p) {
    if (!Array.isArray(p.prepared) || p.prepared.length > 300) return 'prepared';
    for (const id of p.prepared) if (!str(id, 1, 80) || (consumableIds.length && !consumableIds.includes(id as string))) return 'prepared item';
    if (p.prepared.length) entered = true;
  }
  for (const k of ['consumablesNote', 'note']) {
    if (!optStr(p, k, LIMITS.text)) return k;
    if (typeof p[k] === 'string' && (p[k] as string).trim()) entered = true;
  }
  if ('photos' in p) {
    if (!Array.isArray(p.photos) || p.photos.length > LIMITS.photos) return 'photos';
    for (const x of p.photos) {
      if (!isObj(x) || x.mime !== 'image/jpeg') return 'photo type';
      if (typeof x.data !== 'string' || x.data.length > LIMITS.photoChars || !/^[A-Za-z0-9+/]+={0,2}$/.test(x.data)) return 'photo data';
      if (!optStr(x, 'caption', 200)) return 'photo caption';
      entered = true;
    }
  }
  if (!entered) return 'nothing entered';
  return null;
}

/** Drop empty strings and blank optional fields before sending. */
export function cleanPayload<T extends SurgeryLinkPayload>(p: T): T {
  const strip = (o: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(o)) {
      if (v === undefined || v === '' || (typeof v === 'string' && !v.trim() && k !== 'name')) delete o[k];
    }
    return o;
  };
  const out = JSON.parse(JSON.stringify(p)) as T & Record<string, unknown>;
  strip(out);
  strip(out.reviewer as unknown as Record<string, unknown>);
  if (out.kind === 'anaesthetist') strip((out as unknown as { review: Record<string, unknown> }).review);
  else {
    const n = out as unknown as Record<string, unknown> & { results?: Record<string, string>; vitals?: Record<string, unknown>[]; prepared?: string[]; photos?: unknown[] };
    if (n.results) { strip(n.results); if (!Object.keys(n.results).length) delete n.results; }
    if (n.vitals) { n.vitals.forEach(strip); if (!n.vitals.length) delete n.vitals; }
    if (n.prepared && !n.prepared.length) delete n.prepared;
    if (n.photos && !n.photos.length) delete n.photos;
  }
  return out;
}
