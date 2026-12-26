/**
 * The nurse link's rules on the phone: the same checks as the server
 * (app_ward_nurse_problem in supabase/migrations/20261231120000_ward_nurse_links.sql),
 * so a bad entry is caught before it is queued, and the dose times of
 * today's chart with what has been recorded against each.
 *
 * Pure: the public page and the staff screens both read it.
 */

import {
  NURSE_DOSE_STATUSES, NURSE_EXUDATE, NURSE_FLUID_IN, NURSE_FLUID_MAX_ML, NURSE_FLUID_OUT, NURSE_INFECTION_SIGNS, NURSE_LINK_LIMITS,
  NURSE_URINE_ROUTES, NURSE_VITAL_FIELDS, NURSE_VITAL_KEYS, NURSE_VITALS_REQUIRED,
  type NurseChartDose, type NurseChartRow, type NurseEntryPayload, type NurseFluidCategory, type NurseVitalKey,
} from './wardNurseTypes';

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isStr = (x: unknown): x is string => typeof x === 'string';
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)$/;
const HHMM = /^([01][0-9]|2[0-4]):[0-5][0-9]$/;
const bytes = (s: string) => new TextEncoder().encode(s).length;

/** A reading within the field's range and decimals. */
export function vitalOk(key: NurseVitalKey, v: unknown): boolean {
  if (!isNum(v)) return false;
  const f = NURSE_VITAL_FIELDS[key];
  if (v < f.min || v > f.max) return false;
  return f.decimals === 1 ? Math.abs(v * 10 - Math.round(v * 10)) < 1e-9 : Number.isInteger(v);
}

/** The server's word for what is wrong with an entry, or null. */
export function entryProblem(p: unknown): string | null {
  if (!isObj(p)) return 'payload';
  if (bytes(JSON.stringify(p)) > 6000) return 'too large';
  for (const k of Object.keys(p)) if (!['v', 'kind', 'clientEntryId', 'patientId', 'doneAt', 'deviceSubmittedAt', 'details', 'note'].includes(k)) return 'unknown field';
  if (p.v !== 1) return 'version';
  const kind = p.kind;
  if (kind !== 'vitals' && kind !== 'fluid' && kind !== 'dose' && kind !== 'wound') return 'version';
  if (!isStr(p.clientEntryId) || !/^[A-Za-z0-9_-]{8,80}$/.test(p.clientEntryId)) return 'clientEntryId';
  if (!isStr(p.patientId) || p.patientId.length < 1 || p.patientId.length > 100) return 'patient';
  if (!isStr(p.doneAt) || !ISO.test(p.doneAt) || !isStr(p.deviceSubmittedAt) || !ISO.test(p.deviceSubmittedAt)) return 'time';
  const done = Date.parse(p.doneAt), sent = Date.parse(p.deviceSubmittedAt);
  if (!Number.isFinite(done) || !Number.isFinite(sent)) return 'time';
  if (done > sent + 5 * 60_000) return 'time';
  if (p.note !== undefined && p.note !== null && (!isStr(p.note) || p.note.length > NURSE_LINK_LIMITS.noteMax)) return 'note';
  const d = p.details;
  if (!isObj(d)) return 'details';

  if (kind === 'vitals') {
    // The same rules as app_ward_nurse_problem (20270130100000): each core reading, or
    // marked "Not available"; at least one real reading; the top BP number above the bottom.
    for (const [k, v] of Object.entries(d)) {
      if (k === 'notAvailable') continue;
      if (!(NURSE_VITAL_KEYS as readonly string[]).includes(k)) return 'vitals';
      if (!vitalOk(k as NurseVitalKey, v)) return 'vitals';
    }
    const na = (d as { notAvailable?: unknown }).notAvailable;
    if (na !== undefined) {
      if (!Array.isArray(na) || na.length < 1 || na.length > NURSE_VITAL_KEYS.length || new Set(na).size !== na.length) return 'vitals';
      if (na.some(x => typeof x !== 'string' || !(NURSE_VITAL_KEYS as readonly string[]).includes(x) || x in d)) return 'vitals';
    }
    const marked = (na ?? []) as string[];
    if (!NURSE_VITALS_REQUIRED.every(k => k in d || marked.includes(k))) return 'vitals';
    if (!NURSE_VITAL_KEYS.some(k => k in d)) return 'vitals';
    if (d.sbp != null && d.dbp != null && (d.sbp as number) <= (d.dbp as number)) return 'vitals';
    return null;
  }

  if (kind === 'fluid') {
    const io = d.io, cat = d.category;
    for (const [k, v] of Object.entries(d)) {
      if (k === 'io' && (v === 'in' || v === 'out')) continue;
      if (k === 'category' && ((io === 'in' && (NURSE_FLUID_IN as readonly unknown[]).includes(v)) || (io === 'out' && (NURSE_FLUID_OUT as readonly unknown[]).includes(v)))) continue;
      if (k === 'ml' && isNum(v) && Number.isInteger(v) && v >= 0 && v <= NURSE_FLUID_MAX_ML) continue;
      if (k === 'estimated' && v === true && io === 'out') continue;
      if (k === 'route' && cat === 'urine' && (NURSE_URINE_ROUTES as readonly unknown[]).includes(v)) continue;
      if (k === 'site' && cat === 'drain' && isStr(v) && v.trim().length >= 1 && v.trim().length <= NURSE_LINK_LIMITS.siteMax) continue;
      if (k === 'fluidType' && isStr(v) && v.trim().length >= 1 && v.trim().length <= 120) continue;
      return 'fluid';
    }
    if (!('io' in d && 'category' in d && 'ml' in d)) return 'fluid';
    if (cat === 'drain' && !('site' in d)) return 'fluid';
    return null;
  }

  if (kind === 'dose') {
    for (const [k, v] of Object.entries(d)) {
      if (k === 'rowId' && isStr(v) && v.length >= 1 && v.length <= 120) continue;
      if (k === 'scheduledTime' && (v === null || (isStr(v) && HHMM.test(v)))) continue;
      if (k === 'status' && (NURSE_DOSE_STATUSES as readonly unknown[]).includes(v)) continue;
      if (k === 'reason' && isStr(v) && v.length <= NURSE_LINK_LIMITS.reasonMax) continue;
      if (k === 'screen' && isObj(v) && Array.isArray(v.positives) && typeof v.none === 'boolean' && Object.keys(v).length === 2
        && v.positives.length <= 12 && v.positives.every(x => isStr(x) && x.length <= 120)) continue;
      return 'dose';
    }
    if (!('rowId' in d && 'status' in d)) return 'dose';
    if (d.status !== 'given' && (!isStr(d.reason) || d.reason.trim().length < NURSE_LINK_LIMITS.reasonMin)) return 'dose reason';
    if (d.status === 'given') {
      const s = d.screen as { positives: string[]; none: boolean } | undefined;
      if (!s) return 'screen';
      if (s.none && s.positives.length > 0) return 'screen';
      if (!s.none && s.positives.length === 0) return 'screen';
      if (s.positives.length > 0) return 'reaction';
    }
    return null;
  }

  for (const [k, v] of Object.entries(d)) {
    if (k === 'woundId' && isStr(v) && v.length >= 1 && v.length <= 120) continue;
    if (k === 'dressing' && isStr(v) && v.trim().length >= NURSE_LINK_LIMITS.dressingMin && v.trim().length <= NURSE_LINK_LIMITS.dressingMax) continue;
    if (k === 'exudate' && (NURSE_EXUDATE as readonly unknown[]).includes(v)) continue;
    if (k === 'infectionSigns' && Array.isArray(v) && v.length <= 8 && v.every(x => (NURSE_INFECTION_SIGNS as readonly unknown[]).includes(x))) continue;
    if (k === 'pain' && isNum(v) && Number.isInteger(v) && v >= 0 && v <= 10) continue;
    return 'wound';
  }
  if (!('woundId' in d && 'dressing' in d)) return 'wound';
  return null;
}

/** The server's and the phone's words, for the nurse. */
export const NURSE_PROBLEM_TEXT: Record<string, string> = {
  vitals: 'Enter a full set: temperature, pulse, breathing rate, both blood pressure numbers and oxygen, each within range or marked "Not available" (the top BP number above the bottom).',
  fluid: 'Check the fluid entry: what it was, the amount in ml (0 to 5,000), and the drain\'s name for a drain.',
  dose: 'Check the medicine entry.',
  'dose reason': 'Write why the dose was not given.',
  screen: 'Answer the reaction questions before recording a dose as given.',
  reaction: 'A reaction sign was ticked: this dose cannot be recorded as given here. Record it as held and tell the doctor now.',
  wound: 'Check the dressing entry: the wound and what was done.',
  time: 'Check the time of the entry.',
  note: 'The note is too long.',
  'too old': 'This entry is more than 24 hours old and was not saved. Tell the ward so they can record it.',
  'not on chart': 'That medicine is no longer on today\'s chart.',
  held: 'That medicine is on hold: it cannot be given until a doctor resumes it.',
  stopped: 'That medicine has been stopped.',
  'not a dose time': 'That is not one of the medicine\'s dose times.',
  'already recorded': 'That dose time already has a record (from the ward or another nurse).',
  'no fluid chart': 'The fluid chart is not set up on the server yet.',
  wound_: 'That wound is not on this patient\'s list.',
  consent: 'The patient\'s agreement to photographs is needed.',
  photo: 'The photo could not be read. Take it again.',
  site: 'Write where on the body the photo was taken.',
  'no entry': 'Save the dressing first, then add its photos.',
};

export const problemText = (detail?: string | null) =>
  NURSE_PROBLEM_TEXT[detail === 'wound' ? 'wound_' : detail ?? ''] ?? NURSE_PROBLEM_TEXT[detail ?? ''] ?? 'The entry could not be saved.';

// ── Today's medicines ───────────────────────────────────────────────────────

export type SlotState = 'recorded' | 'due' | 'overdue' | 'later' | 'held' | 'stopped';
export interface DoseSlot { time: string; state: SlotState; record?: NurseChartDose }
export interface DoseLine { row: NurseChartRow; prn: boolean; held: boolean; stopped: boolean; slots: DoseSlot[]; extra: NurseChartDose[] }

const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** "HH:mm" in Lagos for a time. */
export function lagosHHMM(d: Date): string {
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Lagos' });
}

const isPrnRow = (r: NurseChartRow) => /\b(prn|as needed|when needed|stat)\b/i.test(r.frequency ?? '') || !(r.scheduledTimes ?? []).length;

/**
 * Each medicine on today's chart with its dose times: recorded (with what and
 * by whom), due (30 min before to 60 min after), overdue, later, held or
 * stopped (the same window as the ward's chart, src/domains/medications/doses.ts).
 */
export function doseLines(rows: NurseChartRow[], doses: NurseChartDose[], now: Date): DoseLine[] {
  const nowMin = minutesOf(lagosHHMM(now));
  return rows.map(row => {
    const prn = isPrnRow(row);
    const held = !!row.heldAt;
    const end = row.endDate ? Date.parse(row.endDate) : NaN;
    const stopped = Number.isFinite(end) && end <= now.getTime();
    const mine = doses.filter(d => d.scheduledMedicationId === row.id);
    const slots: DoseSlot[] = prn ? [] : [...(row.scheduledTimes ?? [])].sort().map(time => {
      const record = mine.find(d => !d.unscheduled && d.scheduledTime === time);
      if (record) return { time, state: 'recorded' as const, record };
      if (stopped) return { time, state: 'stopped' as const };
      if (held) return { time, state: 'held' as const };
      const diff = nowMin - minutesOf(time);
      return { time, state: diff > 60 ? 'overdue' as const : diff >= -30 ? 'due' as const : 'later' as const };
    });
    return { row, prn, held, stopped, slots, extra: mine.filter(d => d.unscheduled) };
  });
}

export const SLOT_LABEL: Record<SlotState, string> = { recorded: 'Recorded', due: 'Due now', overdue: 'Overdue', later: 'Later', held: 'On hold', stopped: 'Stopped' };

/** The reaction questions answered: none ticked, some ticked, or not yet. */
export function screenOf(positives: string[], noneTicked: boolean): { positives: string[]; none: boolean } | null {
  if (noneTicked && positives.length === 0) return { positives: [], none: true };
  if (!noneTicked && positives.length > 0) return { positives: [...positives], none: false };
  return null;
}

/** Swelling of the face / lips / tongue or difficult breathing: anaphylaxis (as the server classifies). */
export const isAnaphylaxisSign = (s: string) => /swelling|breathing|wheez/i.test(s);

// ── Display ─────────────────────────────────────────────────────────────────

export function vitalsLine(v: Partial<Record<NurseVitalKey, number>>): string {
  const parts: string[] = [];
  if (v.sbp != null && v.dbp != null) parts.push(`BP ${v.sbp}/${v.dbp}`);
  if (v.pulse != null) parts.push(`P ${v.pulse}`);
  if (v.temp != null) parts.push(`T ${v.temp}°C`);
  if (v.rr != null) parts.push(`RR ${v.rr}`);
  if (v.spo2 != null) parts.push(`SpO₂ ${v.spo2}%`);
  if (v.pain != null) parts.push(`pain ${v.pain}/10`);
  if (v.glucose != null) parts.push(`glucose ${v.glucose}`);
  return parts.join(' · ');
}

export const fluidIo = (c: NurseFluidCategory): 'in' | 'out' => ((NURSE_FLUID_IN as readonly string[]).includes(c) ? 'in' : 'out');

export const patientLabel = (p: { firstName?: string; lastName?: string; hospitalNumber?: string }) =>
  [[p.firstName, p.lastName].filter(Boolean).join(' ') || 'Patient', p.hospitalNumber ? `(${p.hospitalNumber})` : ''].filter(Boolean).join(' ');

export function allergyText(a: unknown[] | undefined): string {
  const words = (a ?? []).map(x => (typeof x === 'string' ? x : x && typeof x === 'object' && 'name' in x ? String((x as { name: unknown }).name) : ''))
    .map(s => s.trim()).filter(s => s && !/^(none|nil|nkda|no known)/i.test(s));
  return [...new Set(words)].join(', ');
}

export const newEntryId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '');

/** A refusal the nurse cannot fix by sending again: drop it from the phone's queue. */
export const isFinalRefusal = (error: string) => error === 'bad_payload' || error === 'not_assigned' || error === 'no_chart';

export type { NurseEntryPayload };
