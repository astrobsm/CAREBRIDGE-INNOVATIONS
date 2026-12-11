/**
 * Reading a photographed blood transfusion monitoring chart with Claude
 * (offline-first scan queue, target 'transfusion_chart'). Pure: the prompt,
 * the normaliser of Claude's reply, the mapping of the chart's series of
 * readings onto pre-, during- and post-transfusion observations, and the
 * conversion to the monitoring chart the app already keeps.
 *
 * NO MADE-UP VALUES. A cell left blank on the chart stays blank here: no
 * reading is defaulted, copied from a neighbouring row or "normalised" into a
 * likely value. A value that is not a number (or a BP that is not "sys/dia")
 * is shown to the clinician to correct, never guessed. No clinical threshold
 * is applied here: the chart view keeps its own markings.
 *
 * Phases follow the app's own template (utils/transfusionPdfGenerator.ts and
 * TransfusionMonitoringChartView's time points): a "Pre-transfusion" row; the
 * rows from "15 min after start" through "End" are during the transfusion;
 * "1 hr post-transfusion" is after it. A row with only a clock time is placed
 * by the chart's own start and end times when both were read; otherwise the
 * clinician places it.
 */
import type { TransfusionMonitoringChart, TransfusionMonitoringEntry } from '../../types';

export const TRANSFUSION_PHASES = ['pre', 'during', 'post'] as const;
export type TransfusionPhase = typeof TRANSFUSION_PHASES[number];

export const PHASE_LABEL: Record<TransfusionPhase, string> = {
  pre: 'Pre-transfusion',
  during: 'During the transfusion',
  post: 'Post-transfusion',
};

export const OUTCOMES = ['completed_uneventful', 'completed_with_reaction', 'stopped_due_to_reaction'] as const;
export type TransfusionOutcome = typeof OUTCOMES[number];

/** One row of the chart, every value as written (strings; null when the cell is blank). */
export interface TransfusionScanReading {
  id: string;
  /** The Time column as written ("Pre-transfusion", "15 min after start", "End"). */
  rowLabel: string | null;
  /** A clock time written on the row ("10:40"), when there is one. */
  clockTime: string | null;
  /** Where the reading belongs; null when the chart does not say (the clinician places it). */
  phase: TransfusionPhase | null;
  temperature: string | null;
  pulse: string | null;
  bp: string | null;
  respiratoryRate: string | null;
  spo2: string | null;
  volumeInfused: string | null;
  symptoms: string | null;
  initials: string | null;
  /** false when part of the row could not be read. */
  readable: boolean;
}

export interface TransfusionChartScan {
  wardBed: string | null;
  /** YYYY-MM-DD, when a valid date was written. */
  chartDate: string | null;
  productType: string | null;
  unitNumber: string | null;
  /** HH:MM */
  startTime: string | null;
  endTime: string | null;
  totalVolume: string | null;
  complications: string | null;
  /** Only when one of the chart's outcome boxes is ticked. */
  outcome: TransfusionOutcome | null;
  readings: TransfusionScanReading[];
  unreadable: string[];
}

export const TRANSFUSION_SCAN_SYSTEM_PROMPT = `You read photographs of a paper blood transfusion monitoring chart from a Nigerian hospital, for the patient's own clinician. You transcribe; you do not interpret, add, correct or advise.
The chart has a table with the columns Time, Temp (°C), Pulse (/min), BP (mmHg), RR (/min), SpO2 (%), Vol. (mL), Symptoms/Notes and Initials. Its rows are usually labelled "Pre-transfusion", "15 min after start", "30 min", "1 hr", "1.5 hr", ... "End" and "1 hr post-transfusion", but a nurse may have written clock times instead.
Return ONLY one JSON object:
{
  "ward_bed": string|null,
  "chart_date": "YYYY-MM-DD"|null,
  "product_type": string|null,
  "unit_number": string|null,
  "start_time": "HH:MM"|null,
  "end_time": "HH:MM"|null,
  "readings": [{
    "row_label": string|null,
    "clock_time": "HH:MM"|null,
    "phase": "pre"|"during"|"post"|null,
    "temperature": string|null,
    "pulse": string|null,
    "bp": string|null,
    "respiratory_rate": string|null,
    "spo2": string|null,
    "volume_ml": string|null,
    "symptoms": string|null,
    "initials": string|null,
    "readable": boolean
  }],
  "total_volume_ml": string|null,
  "complications": string|null,
  "outcome": "completed_uneventful"|"completed_with_reaction"|"stopped_due_to_reaction"|null,
  "unreadable": [string]
}
Rules:
- Extract ONLY what is written on the page. NEVER invent, estimate, complete or copy a value: a blank cell is null. Do not carry a value from one row to another. Do not fill in a "normal" value.
- One entry in "readings" per table row that has at least one value written in it, in the order of the rows on the chart. Leave out rows that are completely empty.
- "row_label": the Time column of that row exactly as printed or written (e.g. "Pre-transfusion", "15 min after start", "End", "1 hr post-transfusion"); null if none.
- "clock_time": a clock time written on that row, as HH:MM (24-hour); null if none.
- "phase": "pre" for the pre-transfusion (baseline) row, "during" for rows taken while the blood was running (from the start up to and including "End"), "post" for rows after the transfusion ended (e.g. "1 hr post-transfusion"); null if the chart does not make it clear. Do not guess.
- Values exactly as written, digits only where the writer used digits (e.g. "37.2", "88", "120/80", "98"). Keep the writer's text for anything that is not a plain number.
- If part of a row is unclear, transcribe what you can read, set "readable": false, use null for the unclear cell and do not guess it.
- "outcome": only if one of the outcome boxes (Completed Uneventful / Completed with Reaction / Stopped due to Reaction) is clearly ticked; otherwise null.
- "chart_date": the date written on the chart (Nigerian charts usually write dates day-first, DD/MM/YYYY); null if absent or unclear.
- Do NOT transcribe patient identifiers: no patient name, hospital or folder number, age, address or phone number. (The ward/bed and the blood unit number ARE read.)
- "unreadable": short notes on parts of the chart you could not read (e.g. "pulse at 30 min illegible"). Empty array if none.
- If the images are not a transfusion monitoring chart, return {"readings": [], "unreadable": ["not a transfusion monitoring chart"]}.`;

/** The user text sent with the photographs: no patient details at all. */
export const TRANSFUSION_SCAN_USER_TEXT = 'Transcribe this transfusion monitoring chart into the JSON object described. Extract only what is written; a blank cell is null; leave out every patient identifier.';

// ── Normalising Claude's reply ─────────────────────────────────────────────

function text(v: unknown, max = 300): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const s = String(v).replace(/\s+/g, ' ').trim();
  if (!s || /^(null|none|n\/?a|-+|—|–)$/i.test(s)) return null;
  return s.slice(0, max);
}

function hhmm(v: unknown): string | null {
  const s = text(v, 20);
  if (!s) return null;
  const m = s.match(/^(\d{1,2})[:.](\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

function isoDate(v: unknown): string | null {
  const s = text(v, 20);
  if (!s) return null;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? s : null;
}

const asPhase = (v: unknown): TransfusionPhase | null => {
  const s = String(v ?? '').toLowerCase().trim();
  return (TRANSFUSION_PHASES as readonly string[]).includes(s) ? s as TransfusionPhase : null;
};

/** The phase a row label names, by the app's template wording; null when the label does not say. */
export function phaseFromLabel(label: string | null | undefined): TransfusionPhase | null {
  const s = String(label ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!s) return null;
  if (/\bpre\b|^pre[- ]?transfusion|pre-?transf|baseline|before (the )?(start|transfusion)/.test(s)) return 'pre';
  if (/\bpost\b|post-?transf|after (the )?(end|transfusion|completion)/.test(s)) return 'post';
  if (/\bend\b|\bstart\b|\bcompletion\b/.test(s)) return 'during';
  if (/\d+(\.\d+)?\s*(min|mins|minutes?|hrs?|hours?|h)\b/.test(s)) return 'during';
  return null;
}

const minutes = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

/**
 * The phase of a row with only a clock time, by the chart's own start and end
 * times (both needed): before the start is pre, from the start up to the end
 * is during, after the end is post. Null otherwise. Not across midnight.
 */
export function phaseFromClock(clock: string | null, start: string | null, end: string | null): TransfusionPhase | null {
  if (!clock || !start || !end) return null;
  const c = minutes(clock), s = minutes(start), e = minutes(end);
  if (e < s) return null; // runs past midnight: the clinician places it
  if (c < s) return 'pre';
  if (c <= e) return 'during';
  return 'post';
}

let seq = 0;
const rowId = () => `tr_${Date.now().toString(36)}_${(seq++).toString(36)}`;

const READING_VALUE_KEYS = ['temperature', 'pulse', 'bp', 'respiratoryRate', 'spo2', 'volumeInfused', 'symptoms', 'initials'] as const;

/** Claude's reply (text or object) → the chart scan. Rows with nothing written are dropped. */
export function normaliseTransfusionScan(reply: unknown): TransfusionChartScan {
  const empty = (note: string): TransfusionChartScan => ({
    wardBed: null, chartDate: null, productType: null, unitNumber: null, startTime: null, endTime: null,
    totalVolume: null, complications: null, outcome: null, readings: [], unreadable: [note],
  });
  let j: unknown = reply;
  if (typeof j === 'string') {
    const t = j.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
    try { j = JSON.parse(t); } catch { return empty('Claude did not return a readable answer'); }
  }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return empty('Claude did not return a readable answer');
  const o = j as Record<string, unknown>;
  const startTime = hhmm(o.start_time);
  const endTime = hhmm(o.end_time);

  const readings: TransfusionScanReading[] = (Array.isArray(o.readings) ? o.readings : []).flatMap(x => {
    if (!x || typeof x !== 'object') return [];
    const r = x as Record<string, unknown>;
    const rowLabel = text(r.row_label ?? r.time ?? r.label, 80);
    const clockTime = hhmm(r.clock_time);
    const reading: TransfusionScanReading = {
      id: rowId(),
      rowLabel, clockTime,
      phase: phaseFromLabel(rowLabel) ?? phaseFromClock(clockTime, startTime, endTime) ?? asPhase(r.phase),
      temperature: text(r.temperature, 20),
      pulse: text(r.pulse, 20),
      bp: text(r.bp ?? r.blood_pressure, 20),
      respiratoryRate: text(r.respiratory_rate ?? r.rr, 20),
      spo2: text(r.spo2, 20),
      volumeInfused: text(r.volume_ml ?? r.volume, 20),
      symptoms: text(r.symptoms ?? r.notes, 300),
      initials: text(r.initials, 20),
      readable: r.readable !== false,
    };
    // A row with nothing written in it is not a reading.
    if (READING_VALUE_KEYS.every(k => reading[k] === null)) return [];
    return [reading];
  }).slice(0, 40);

  const outcomeRaw = String(o.outcome ?? '').toLowerCase().trim();
  return {
    wardBed: text(o.ward_bed, 80),
    chartDate: isoDate(o.chart_date),
    productType: text(o.product_type, 80),
    unitNumber: text(o.unit_number, 80),
    startTime, endTime,
    totalVolume: text(o.total_volume_ml ?? o.total_volume, 20),
    complications: text(o.complications, 500),
    outcome: (OUTCOMES as readonly string[]).includes(outcomeRaw) ? outcomeRaw as TransfusionOutcome : null,
    readings,
    unreadable: (Array.isArray(o.unreadable) ? o.unreadable : []).map(u => text(u, 200)).filter((u): u is string => !!u).slice(0, 20),
  };
}

// ── Pre / during / post ────────────────────────────────────────────────────

export interface PhasedReadings {
  pre: TransfusionScanReading[];
  during: TransfusionScanReading[];
  post: TransfusionScanReading[];
  /** Rows the chart does not place: the clinician chooses. */
  unplaced: TransfusionScanReading[];
}

/** The chart's series of readings, each in its phase, in chart order. */
export function groupByPhase(readings: TransfusionScanReading[]): PhasedReadings {
  const out: PhasedReadings = { pre: [], during: [], post: [], unplaced: [] };
  for (const r of readings) (r.phase ? out[r.phase] : out.unplaced).push(r);
  return out;
}

// ── Values, checked without guessing ───────────────────────────────────────

/** A written number ("37.2", "37,2", "98%", "88/min", "36.8°C"), or undefined for blank; NaN when it is not a number. */
export function writtenNumber(v: string | null | undefined): number | undefined {
  const s = String(v ?? '').trim();
  if (!s) return undefined;
  const m = s.match(/^(\d+(?:[.,]\d+)?)\s*(°\s*c|°|c|%|\/\s*min|bpm|b\/min|ml|mls)?$/i);
  return m ? Number(m[1].replace(',', '.')) : NaN;
}

/** "120/80" from a written BP, undefined for blank; null when it is not sys/dia. */
export function writtenBp(v: string | null | undefined): string | undefined | null {
  const s = String(v ?? '').trim();
  if (!s) return undefined;
  const m = s.match(/^(\d{2,3})\s*\/\s*(\d{2,3})(\s*mm\s*hg)?$/i);
  return m ? `${m[1]}/${m[2]}` : null;
}

const NUMERIC: Array<[keyof TransfusionScanReading, string]> = [
  ['temperature', 'temperature'], ['pulse', 'pulse'], ['respiratoryRate', 'respiratory rate'], ['spo2', 'SpO2'], ['volumeInfused', 'volume'],
];

export const readingName = (r: Pick<TransfusionScanReading, 'rowLabel' | 'clockTime'>, i: number) => r.rowLabel || r.clockTime || `Row ${i + 1}`;

/** What must be put right before the chart can be saved (nothing is corrected silently). */
export function readingProblems(readings: TransfusionScanReading[]): string[] {
  const out: string[] = [];
  readings.forEach((r, i) => {
    const name = readingName(r, i);
    if (!r.phase) out.push(`${name}: choose pre, during or post`);
    for (const [k, word] of NUMERIC) {
      if (Number.isNaN(writtenNumber(r[k] as string | null))) out.push(`${name}: the ${word} "${r[k]}" is not a number`);
    }
    if (writtenBp(r.bp) === null) out.push(`${name}: the BP "${r.bp}" is not in the form 120/80`);
  });
  return out;
}

/**
 * The readings as monitoring entries, pre first, then during, then post (each
 * in chart order). A blank cell stays undefined. Throws if a reading has a
 * problem (readingProblems): the caller shows them first.
 */
export function toMonitoringEntries(readings: TransfusionScanReading[]): TransfusionMonitoringEntry[] {
  const problems = readingProblems(readings);
  if (problems.length) throw new Error(problems.join('; '));
  const g = groupByPhase(readings);
  return [...g.pre, ...g.during, ...g.post].map(r => {
    const e: TransfusionMonitoringEntry = { time: r.rowLabel || r.clockTime || PHASE_LABEL[r.phase as TransfusionPhase], phase: r.phase as TransfusionPhase };
    const num = (v: string | null) => writtenNumber(v);
    const t = num(r.temperature); if (t !== undefined) e.temperature = t;
    const p = num(r.pulse); if (p !== undefined) e.pulse = p;
    const bp = writtenBp(r.bp); if (bp) e.bp = bp;
    const rr = num(r.respiratoryRate); if (rr !== undefined) e.respiratoryRate = rr;
    const s = num(r.spo2); if (s !== undefined) e.spo2 = s;
    const v = num(r.volumeInfused); if (v !== undefined) e.volumeInfused = v;
    if (r.symptoms) e.symptoms = r.symptoms;
    if (r.initials) e.nurseInitials = r.initials;
    if (r.clockTime && r.rowLabel) e.clockTime = r.clockTime;
    return e;
  });
}

/** Problems with the chart's own fields (the date is required by the chart; nothing is assumed). */
export function chartProblems(scan: Pick<TransfusionChartScan, 'chartDate' | 'totalVolume'>): string[] {
  const out: string[] = [];
  if (!isoDate(scan.chartDate)) out.push('Enter the chart date (it was not read from the page)');
  if (Number.isNaN(writtenNumber(scan.totalVolume))) out.push(`The total volume "${scan.totalVolume}" is not a number`);
  return out;
}

/** The monitoring chart's fields from a confirmed scan (blank stays blank). */
export function chartFieldsFromScan(scan: TransfusionChartScan): Pick<TransfusionMonitoringChart, 'wardBed' | 'chartDate' | 'productType' | 'unitNumber' | 'startTime' | 'endTime' | 'entries' | 'totalVolumeTransfused' | 'complications' | 'outcome'> {
  const problems = [...chartProblems(scan), ...readingProblems(scan.readings)];
  if (problems.length) throw new Error(problems.join('; '));
  const [y, m, d] = (scan.chartDate as string).split('-').map(Number);
  const total = writtenNumber(scan.totalVolume);
  return {
    wardBed: scan.wardBed ?? '',
    chartDate: new Date(y, m - 1, d),
    productType: scan.productType ?? '',
    unitNumber: scan.unitNumber ?? '',
    startTime: scan.startTime ?? undefined,
    endTime: scan.endTime ?? undefined,
    entries: toMonitoringEntries(scan.readings),
    totalVolumeTransfused: total,
    complications: scan.complications ?? undefined,
    outcome: scan.outcome ?? undefined,
  };
}

/** Plain text of what was read (the job's raw text, the chart's ocrText). */
export function transfusionScanText(s: TransfusionChartScan): string {
  const head = [
    s.chartDate && `Date: ${s.chartDate}`, s.wardBed && `Ward/bed: ${s.wardBed}`, s.productType && `Product: ${s.productType}`,
    s.unitNumber && `Unit: ${s.unitNumber}`, s.startTime && `Start: ${s.startTime}`, s.endTime && `End: ${s.endTime}`,
  ].filter(Boolean).join(' · ');
  const g = groupByPhase(s.readings);
  const row = (r: TransfusionScanReading, i: number) => `${readingName(r, i)}: ${[
    r.temperature && `T ${r.temperature}`, r.pulse && `P ${r.pulse}`, r.bp && `BP ${r.bp}`, r.respiratoryRate && `RR ${r.respiratoryRate}`,
    r.spo2 && `SpO2 ${r.spo2}`, r.volumeInfused && `Vol ${r.volumeInfused}`, r.symptoms, r.initials && `(${r.initials})`,
  ].filter(Boolean).join(', ')}`;
  const block = (title: string, list: TransfusionScanReading[]) => (list.length ? `${title}:\n${list.map(row).join('\n')}` : '');
  return [
    head,
    block(PHASE_LABEL.pre, g.pre), block(PHASE_LABEL.during, g.during), block(PHASE_LABEL.post, g.post), block('Not placed', g.unplaced),
    s.totalVolume && `Total volume: ${s.totalVolume} mL`, s.complications && `Complications: ${s.complications}`,
    s.outcome && `Outcome: ${s.outcome.replace(/_/g, ' ')}`,
  ].filter(Boolean).join('\n\n');
}
