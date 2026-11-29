/**
 * "Scan with Claude": photographs of the MDT doctor's handwritten or printed
 * note read by Claude vision through the server proxy (proxyVisionJsonText),
 * then normalised here into the editable MDT entry form. Pure.
 *
 * Nothing Claude returns is saved by itself: the form is filled for the
 * clinician to check and edit, and only what they confirm is written.
 *
 * Identifiers: the photographs necessarily go (they are what is read), but no
 * patient detail is added to the request, the prompt tells Claude not to
 * transcribe patient identifiers, and any line that looks like one is dropped
 * here. The MDT doctor's own name and designation ARE read: they are part of
 * the entry (who gave the advice).
 */
import { v4 as uuidv4 } from 'uuid';
import { MDT_RX_ACTIONS, MDT_SETTINGS, type MdtAdvice, type MdtPrescriptionLine, type MdtRxAction, type MdtSetting } from './records';

export const MDT_SCAN_SYSTEM_PROMPT = `You read photographed multidisciplinary (MDT) review notes written by a doctor from another specialty in a Nigerian hospital, for the patient's own clinician. You transcribe; you do not interpret, add or advise.
Return ONLY one JSON object:
{
  "specialty": string|null,
  "doctor_name": string|null,
  "doctor_designation": string|null,
  "review_date": "YYYY-MM-DD"|null,
  "review_time": "HH:MM"|null,
  "setting": "ward"|"clinic"|"theatre"|"emergency"|"icu"|"virtual"|"other"|null,
  "reason": string|null,
  "findings": string|null,
  "impression": string|null,
  "diagnoses": [string],
  "recommendations": [{"text": string, "readable": boolean}],
  "investigations": [{"text": string, "readable": boolean}],
  "prescriptions": [{"action": "start"|"continue"|"change"|"stop", "drug": string, "dose": string|null, "route": string|null, "frequency": string|null, "duration": string|null, "indication": string|null, "readable": boolean}],
  "follow_up": string|null,
  "unreadable": [string]
}
Rules:
- Extract ONLY what is written. NEVER invent, complete, correct or "improve" anything: no dose, route, frequency, duration, drug or diagnosis that is not on the note. If a field is not written, use null (or an empty array).
- If any part of a line is unclear, still transcribe what you can read, set "readable": false, and do not guess the unclear part. Never turn an unclear drug name into a likely one.
- "action": "stop" for drugs the note says to stop / discontinue / withhold; "change" for a new dose, route or frequency of an existing drug; "continue" when it says continue; otherwise "start".
- Keep abbreviations exactly as written (bd, tds, 1g, 8 hourly, x5/7).
- "review_date": the date written on the note (Nigerian notes usually write dates day-first, DD/MM/YYYY); null if absent or unclear.
- "doctor_name" and "doctor_designation": the reviewing (MDT) doctor who wrote the note, as signed (e.g. "Dr A. Okafor", "Senior Registrar, Cardiology"); null if not written.
- Do NOT transcribe patient identifiers: no patient name, hospital or folder number, age, address, phone number, ward or bed number.
- "unreadable": short notes on parts of the note you could not read (e.g. "second drug name illegible"). Empty array if none.
- If the images are not a clinical review note, return {"recommendations": [], "investigations": [], "prescriptions": [], "diagnoses": [], "unreadable": ["not an MDT review note"]}.`;

/** The user text sent with the photographs: no patient details at all. */
export const MDT_SCAN_USER_TEXT = 'Transcribe this MDT review note into the JSON object described. Extract only what is written; mark what you cannot read; leave out every patient identifier.';

export interface MdtScanResult {
  specialty?: string;
  mdtDoctorName?: string;
  mdtDoctorDesignation?: string;
  /** ISO date-time (local), when a valid date was written. */
  reviewedAt?: string;
  setting?: MdtSetting;
  reason?: string;
  findings?: string;
  impression?: string;
  diagnoses: string[];
  recommendations: MdtAdvice[];
  investigations: MdtAdvice[];
  prescriptions: MdtPrescriptionLine[];
  followUp?: string;
  unreadable: string[];
}

const PATIENT_ID = /\b(patient'?s? name|name of patient|hosp(ital)?\s*(no|number)|folder\s*(no|number)|reg(istration)?\s*no|mrn|address|phone|tel(ephone)?|d\.?o\.?b|date of birth|bed\s*(no|number)?\s*\d|ward\s*\d)\b/i;

const str = (v: unknown, max = 4000): string | undefined => {
  if (v == null) return undefined;
  const s = String(v).replace(/\s+/g, ' ').trim();
  return s && !/^(null|n\/a|na|none|nil|-|—|unknown)$/i.test(s) ? s.slice(0, max) : undefined;
};
/** Text with any sentence that looks like a patient identifier removed. */
const clean = (v: unknown, max?: number) => {
  const s = str(v, max);
  if (!s) return undefined;
  const kept = s.split(/(?<=[.;])\s+/).filter(part => !PATIENT_ID.test(part)).join(' ').trim();
  return kept || undefined;
};

/** A written date (YYYY-MM-DD or day-first DD/MM/YYYY) and optional HH:MM → ISO; impossible and future dates refused. */
export function parseNoteDate(date: unknown, timeOfDay: unknown, now: Date = new Date()): string | undefined {
  const s = str(date);
  if (!s) return undefined;
  let y: number, m: number, d: number;
  let mm = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (mm) { y = +mm[1]; m = +mm[2]; d = +mm[3]; }
  else if ((mm = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/))) { d = +mm[1]; m = +mm[2]; y = +mm[3]; if (y < 100) y += 2000; }
  else return undefined;
  const t = str(timeOfDay)?.match(/^(\d{1,2})[:.](\d{2})/);
  const hh = t ? Math.min(23, +t[1]) : 12, mi = t ? Math.min(59, +t[2]) : 0;
  const dt = new Date(y, m - 1, d, hh, mi);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return undefined;
  if (dt.getTime() > now.getTime() + 24 * 3600_000 || y < 2000) return undefined;
  return dt.toISOString();
}

const advice = (list: unknown, prefix: string): MdtAdvice[] => (Array.isArray(list) ? list : []).flatMap((x, i) => {
  const o: Record<string, unknown> = x && typeof x === 'object' ? x as Record<string, unknown> : { text: x };
  const text = clean(o.text ?? o.recommendation ?? o.test ?? o.name, 1000);
  if (!text) return [];
  return [{ id: `${prefix}_${i}_${uuidv4().slice(0, 8)}`, text, ...(o.readable === false ? { unreadable: true } : {}) }];
}).slice(0, 40);

/**
 * Claude's reply (parsed JSON or raw text) → the form's values. Tolerates a
 * missing or malformed reply: what cannot be used becomes an empty result
 * with a note, never an exception.
 */
export function normaliseMdtScan(reply: unknown, now: Date = new Date()): MdtScanResult {
  const empty = (note: string): MdtScanResult => ({ diagnoses: [], recommendations: [], investigations: [], prescriptions: [], unreadable: [note] });
  let j: unknown = reply;
  if (typeof j === 'string') {
    const t = j.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
    try { j = JSON.parse(t); } catch { return empty('Claude did not return a readable answer'); }
  }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return empty('Claude did not return a readable answer');
  const o = j as Record<string, unknown>;

  const prescriptions: MdtPrescriptionLine[] = (Array.isArray(o.prescriptions) ? o.prescriptions : Array.isArray(o.medications) ? o.medications : []).flatMap((x, i) => {
    if (!x || typeof x !== 'object') return [];
    const r = x as Record<string, unknown>;
    const drug = clean(r.drug ?? r.name ?? r.medication, 200);
    if (!drug) return [];
    const act = String(r.action ?? '').toLowerCase().trim();
    const action: MdtRxAction = (MDT_RX_ACTIONS as readonly string[]).includes(act) ? act as MdtRxAction
      : /discontinu|withh|stop|cease/.test(act) ? 'stop' : /increas|reduc|decreas|chang|adjust|switch/.test(act) ? 'change' : /continu/.test(act) ? 'continue' : 'start';
    const line: MdtPrescriptionLine = { id: `rx_${i}_${uuidv4().slice(0, 8)}`, action, drug };
    for (const [k, v] of [['dose', r.dose], ['route', r.route], ['frequency', r.frequency], ['duration', r.duration], ['indication', r.indication]] as const) {
      const s = clean(v, 200);
      if (s) line[k] = s;
    }
    if (r.readable === false) line.unreadable = true;
    return [line];
  }).slice(0, 40);

  const settingRaw = String(o.setting ?? '').toLowerCase().trim();
  const setting = (MDT_SETTINGS as readonly string[]).includes(settingRaw) ? settingRaw as MdtSetting : undefined;
  const diagnoses = (Array.isArray(o.diagnoses) ? o.diagnoses : typeof o.diagnoses === 'string' ? [o.diagnoses] : [])
    .map(x => clean(typeof x === 'object' && x ? (x as Record<string, unknown>).text ?? (x as Record<string, unknown>).name : x, 300))
    .filter((s): s is string => !!s).slice(0, 20);
  const unreadable = (Array.isArray(o.unreadable) ? o.unreadable : []).map(x => str(x, 300)).filter((s): s is string => !!s).slice(0, 12);

  return {
    specialty: clean(o.specialty, 120),
    mdtDoctorName: clean(o.doctor_name ?? o.doctorName, 120),
    mdtDoctorDesignation: clean(o.doctor_designation ?? o.doctorDesignation ?? o.designation, 160),
    reviewedAt: parseNoteDate(o.review_date ?? o.reviewDate ?? o.date, o.review_time ?? o.reviewTime ?? o.time, now),
    setting,
    reason: clean(o.reason, 2000),
    findings: clean(o.findings, 4000),
    impression: clean(o.impression, 2000),
    diagnoses,
    recommendations: advice(o.recommendations, 'rec'),
    investigations: advice(o.investigations, 'inv'),
    prescriptions,
    followUp: clean(o.follow_up ?? o.followUp, 1000),
    unreadable,
  };
}
