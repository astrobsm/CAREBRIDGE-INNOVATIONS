/**
 * Turns any saved record into short, labelled lines for the briefing ("Findings:
 * ...", "Blood loss: 200 mL"). Pure. Only what the record says is shown: field
 * names become plain labels, codes become words, and identifiers, images, fees
 * and machine fields are left out. Nothing is summarised or reworded.
 */

export type Row = Record<string, unknown>;

/** Longest a single line may be before it is cut (the full text stays in the record). */
export const MAX_LINE = 600;
/** Lines one entry shows. */
export const MAX_LINES = 12;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/;

/** Fields never shown: identifiers, sync and audit fields, pictures and files, money, and the patient's own identifiers. */
const SKIP_KEY = new RegExp([
  '^id$', 'Ids?$', '^localId$', '^clientVisitId$', '^clientPhotoId$', '^derivedKey$', '^suggestionId$', '^memberKey$', '^linkId$', '^itemKey$',
  '^(createdAt|updatedAt|syncedAt|syncStatus|deletedAt|lastModifiedBy|version|planVersion|engineVersion)$',
  '^hospital(Id|Name|Code)?$', '^patient(Name|Phone|WhatsApp|Email|Age|Gender)$', '^(hospitalNumber|folderNumber|firstName|lastName|address|demographics)$',
  'DataUrl$', 'Base64$', 'Url$', 'Urls$', 'Blob$', '^(data|imageData|dataUrl|thumbDataUrl|pdfDataUrl|signature|audioBlob|mime|mimeType|bytes|sizeBytes)$', 'Signature$',
  '^(auditLog|revisions|corrections|contourCm|traces|regions|words|bbox|provenance|imageQuality|ctx|patientContext|context|history)$',
  '[Ff]ee$', '[Ff]ees$', '^fee', '[Pp]rice', '^amount(Paid|Claimed)?$', '[Pp]ayments?$', '[Bb]illing', '[Ii]nvoice', '^paidTotal$', '^requiredUpfront$', '^estimate(Id|Created)$',
  '^(latitude|longitude|accuracyM|locationLabel|locationStatus|clockSkewSeconds|arrive|leave|deviceSubmittedAt|confidence|aiConfidence|calibration.*|segmentationMethod)$',
  '^(remindersScheduled|reminderMinutesBefore|lastReminderAt|missedNotificationSentAt|notificationSent|reminderEnabled|reminderSchedule|reminderSentFor|renewalReminderSent.*)$',
  '^(pdfGenerated|sharedViaWhatsApp|sharedAt|sharedWith|exportedFormats|shares|recordingUrl|hasRecording|isFirstEncounter|entryMode|inputMode|scan|source|sourceModule|basis)$',
  '^(photos|photoRefs|photoIds|images|clinicalPhotos|woundPhotos|attachments|uploadedChart.*|voiceNoteIds|orderIds)$',
  '^(enteredInError.*|errorReason|status_?code)$',
].join('|'));

/** Words written in capitals in clinical use. */
const UPPER = new Set(['tbsa', 'absi', 'asa', 'gcs', 'inr', 'spo2', 'bmi', 'muac', 'hba1c', 'npwt', 'ssi', 'vte', 'ciwa', 'cows', 'rass', 'mdt', 'ecg', 'iv', 'dvt',
  'cdt', 'mld', 'isl', 'lrinec', 'qsofa', 'wifi', 'sinbad', 'who', 'icd', 'hiv', 'bp', 'rr', 'paws', 'dsm', 'stsg', 'ftsg', 'ot', 'icu', 'hdu', 'ae', 'pad', 'abpi', 'tsh', 'vac', 'sti', 'ent', 'pr', 'pv', 'ng', 'peg', 'ivf', 'fbc', 'mcs']);

/** Units carried in field names: "volumeMl" → "Volume (mL)". */
const UNITS: [RegExp, string][] = [[/^bloodLoss$/, 'Blood loss (mL)'], [/Ml$/, ' (mL)'], [/MlPerHour$/, ' (mL an hour)'], [/Cm2$/, ' (cm²)'], [/Cm3$/, ' (cm³)'], [/Cm$/, ' (cm)'], [/Mm$/, ' (mm)'],
  [/Kg$/, ' (kg)'], [/G$/, ' (g)'], [/(Pct|Percent|Percentage)$/, ' (%)'], [/Minutes$/, ' (minutes)'], [/Hours$/, ' (hours)'], [/Days$/, ' (days)'], [/Months$/, ' (months)'], [/Seconds$/, ' (seconds)']];

/** "historyOfPresentIllness" → "History of present illness"; "areaCm2" → "Area (cm²)". */
export function label(key: string): string {
  for (const [re, unit] of UNITS) {
    if (!re.test(key)) continue;
    if (!unit.startsWith(' ')) return unit;
    const base = key.replace(re, '');
    if (base) return `${plainLabel(base)}${unit}`;
  }
  return plainLabel(key);
}

function plainLabel(key: string): string {
  const words = key.replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').toLowerCase().split(/\s+/).filter(Boolean);
  const out = words.map(w => (UPPER.has(w) ? w.toUpperCase() : w)).join(' ');
  return out.charAt(0).toUpperCase() + out.slice(1);
}

/** "serosanguinous" → "Serosanguinous", "day_case" → "Day case". Free text is returned as written. */
export function word(s: string): string {
  const t = s.trim();
  if (/^[a-z0-9]+(?:[_-][a-z0-9]+)*$/.test(t) && t.length <= 40) {
    const w = t.split(/[_-]/).map(x => (UPPER.has(x) ? x.toUpperCase() : x)).join(' ');
    return w.charAt(0).toUpperCase() + w.slice(1);
  }
  return t;
}

export const clean = (s: unknown) => (typeof s === 'string' ? s : s == null ? '' : String(s)).replace(/\s+/g, ' ').trim();
export const cut = (s: string, max = MAX_LINE) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

export function toDate(v: unknown): Date | null {
  if (v == null || v === '') return null;
  const d = v instanceof Date ? v : typeof v === 'string' || typeof v === 'number' ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}
export const fmtDate = (v: unknown) => {
  const d = toDate(v);
  return d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
};
export const fmtTime = (v: unknown) => {
  const d = toDate(v);
  return d ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '';
};
/** A date, with the time when it has one. */
export const fmtWhen = (v: unknown) => {
  const d = toDate(v);
  if (!d) return '';
  const dateOnly = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
  return dateOnly || (d.getHours() === 0 && d.getMinutes() === 0) ? fmtDate(d) : `${fmtDate(d)}, ${fmtTime(d)}`;
};

const isMachineString = (s: string) => UUID.test(s) || s.startsWith('data:') || s.startsWith('blob:') || (s.length > 400 && !/\s/.test(s.slice(0, 400)));
const DATE_KEY = /(At|Date|On|Time|^date|^at)$/;

/** Fields that name what an object in a list is. */
const NAME_KEYS = ['name', 'title', 'label', 'text', 'drug', 'drugName', 'medication', 'medicationName', 'test', 'testName', 'parameter', 'parameterName',
  'item', 'sign', 'site', 'procedure', 'description', 'kind', 'type', 'category', 'specialty', 'question', 'goal', 'step', 'milestone', 'diagnosis', 'condition'];
const DETAIL_KEYS = ['value', 'result', 'dose', 'dosage', 'frequency', 'route', 'duration', 'unit', 'status', 'grade', 'score', 'volumeMl', 'rate', 'note', 'notes', 'comment', 'advice', 'instructions', 'response', 'outcome', 'every', 'when', 'due', 'dueDate', 'reason'];

/** One value as words; '' when it says nothing (empty, false, an id, a picture). */
export function valueText(v: unknown, key = '', depth = 0): string {
  if (v == null) return '';
  if (typeof v === 'boolean') return v ? 'Yes' : '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(Math.round(v * 100) / 100) : '';
  if (v instanceof Date) return fmtWhen(v);
  if (typeof v === 'string') {
    const s = v.trim();
    if (!s || isMachineString(s)) return '';
    if (ISO.test(s) && (DATE_KEY.test(key) || s.length >= 10)) return fmtWhen(s);
    return word(clean(s));
  }
  if (Array.isArray(v)) {
    const parts = v.map(x => (x && typeof x === 'object' && !(x instanceof Date) ? objectText(x as Row, depth + 1) : valueText(x, key, depth + 1))).filter(Boolean);
    if (!parts.length) return '';
    const shown = parts.slice(0, 8);
    return shown.join('; ') + (parts.length > shown.length ? `; and ${parts.length - shown.length} more` : '');
  }
  if (typeof v === 'object') return depth >= 2 ? '' : objectText(v as Row, depth + 1);
  return '';
}

/** An object in a list, on one line: "Paracetamol: 1 g, 8 hourly, oral". */
export function objectText(o: Row, depth = 1): string {
  const nameKey = NAME_KEYS.find(k => valueText(o[k], k, depth + 1));
  const name = nameKey ? valueText(o[nameKey], nameKey, depth + 1) : '';
  const details = DETAIL_KEYS.filter(k => k !== nameKey).map(k => {
    const t = valueText(o[k], k, depth + 1);
    return t ? (k === 'value' || k === 'result' || k === 'dose' || k === 'dosage' || k === 'frequency' || k === 'route' || k === 'unit' ? t : `${label(k).toLowerCase()} ${t}`) : '';
  }).filter(Boolean);
  if (name || details.length) return cut(details.length ? `${name}${name ? ': ' : ''}${details.join(', ')}` : name, 300);
  // No familiar names: the first few filled fields.
  const rest = Object.keys(o).filter(k => !SKIP_KEY.test(k)).map(k => {
    const t = depth >= 2 ? (typeof o[k] === 'object' ? '' : valueText(o[k], k, depth + 1)) : valueText(o[k], k, depth + 1);
    return t ? `${label(k)} ${t === 'Yes' ? '' : t}`.trim() : '';
  }).filter(Boolean).slice(0, 5);
  return cut(rest.join(', '), 300);
}

export interface DescribeOptions {
  /** Fields to show first, in this order. */
  lead?: string[];
  /** Fields not to show (already in the title, or not useful). */
  skip?: string[];
  /** Show only these fields. */
  only?: string[];
  /** Plain labels for some fields. */
  labels?: Record<string, string>;
  max?: number;
}

/** A record as "Label: value" lines, most important first. */
export function describe(row: Row, o: DescribeOptions = {}): string[] {
  const skip = new Set(o.skip ?? []);
  const keys = o.only ?? [...(o.lead ?? []), ...Object.keys(row).filter(k => !(o.lead ?? []).includes(k))];
  const out: string[] = [];
  for (const k of keys) {
    if (skip.has(k) || (!o.only && SKIP_KEY.test(k)) || AUTHOR_KEYS.includes(k)) continue;
    const v = row[k];
    // A whole nested object: one line per filled field ("Airway: Mallampati 2").
    if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) {
      const inner = Object.keys(v as Row).filter(x => !SKIP_KEY.test(x)).map(x => {
        const t = valueText((v as Row)[x], x, 1);
        return t ? `${label(x)}${t === 'Yes' ? '' : `: ${t}`}` : '';
      }).filter(Boolean);
      if (inner.length) out.push(cut(`${o.labels?.[k] ?? label(k)}: ${inner.join('; ')}`));
      continue;
    }
    const t = valueText(v, k);
    if (!t) continue;
    out.push(cut(t === 'Yes' ? `${o.labels?.[k] ?? label(k)}: yes` : `${o.labels?.[k] ?? label(k)}: ${t}`));
  }
  const max = o.max ?? MAX_LINES;
  return out.length > max ? [...out.slice(0, max - 1), `… ${out.length - max + 1} more details are in the record.`] : out;
}

/** Who made the entry, from the usual name fields. */
export const AUTHOR_KEYS = ['authorName', 'recordedByName', 'assessedByName', 'createdByName', 'performedByName', 'reportedByName', 'requestedByName',
  'preparedByName', 'completedByName', 'educatorName', 'mdtDoctorName', 'approvedByName', 'decidedByName', 'generatedByName', 'userName',
  'reviewedByName', 'startedByName', 'closedByName', 'referredByName', 'leadDoctorName', 'attendingPhysicianName', 'calculatedByName', 'memberName', 'surgeonName', 'withdrawnByName', 'heldByName', 'resumedByName', 'acceptedByName', 'resolvedByName', 'sentByName', 'confirmedByName', 'editedByName', 'requestedByName', 'finalizedBy', 'operator', 'conductedBy', 'performedBy', 'administeredBy', 'assessedBy', 'recordedBy', 'createdBy', 'authorId'];

export function authorOf(row: Row, names: Record<string, string> = {}): string {
  for (const k of AUTHOR_KEYS) {
    const v = typeof row[k] === 'string' ? (row[k] as string).trim() : '';
    if (!v) continue;
    if (names[v]) return names[v];
    // A *Name field holds a name; other fields (createdBy, recordedBy...) usually hold a user id.
    if (k.endsWith('Name') || (/\s/.test(v) && !UUID.test(v))) return clean(v);
  }
  return '';
}

/** The first date found among these fields. */
export function firstDate(row: Row, keys: string[]): Date | null {
  for (const k of keys) { const d = toDate(row[k]); if (d) return d; }
  return null;
}

export const join = (xs: (string | null | undefined | false)[], sep = ', ') => xs.map(x => clean(x || '')).filter(Boolean).join(sep);
