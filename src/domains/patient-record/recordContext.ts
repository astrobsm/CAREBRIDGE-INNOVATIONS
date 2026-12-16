/**
 * The patient's record as context for the assistants: one builder over the
 * patient-record readers (facts, labs, current medicines and allergies, risk
 * assessments, active problems, wounds and scanned documents), used by the AI
 * clinical assistant (sent to Claude) and the clinician assistant (read on
 * the device).
 *
 * PRIVACY. What this builds may be sent to Claude, so it carries no name,
 * hospital number, phone, email or address, and every date is relative
 * ("3 d ago"):
 *   - the patient's own identifiers (names, hospital number, phones, email,
 *     next of kin) are replaced by deidentifyText, the same scrubber every
 *     other AI path in the app uses;
 *   - addresses are replaced by [ADDRESS];
 *   - scanned documents are the risky part: OCR text carries whatever was
 *     printed on the page. Extracted fields whose label or value looks like
 *     an identifier (results/scanLab.ts IDENTIFIER: name, hospital / folder
 *     number, address, phone, age, sex, DOB, doctor, ward, bed …) are dropped;
 *     OCR lines carrying such a label are dropped; what is left is scrubbed
 *     again for hospital-number, phone, email, long-number and date shapes.
 *     Only a short excerpt is kept, and none at all for consent forms.
 *
 * SIZE. The text is held to a character budget (RECORD_CONTEXT_BUDGET_CHARS,
 * about 2,000 tokens). Sections go in order of clinical weight (allergies,
 * problems, medicines, vitals, results, risks, wounds, documents) and items
 * newest first, so what is cut is the least relevant; the cut is stated.
 *
 * Pure: recordContextService.ts reads the tables.
 */
import { deidentifyText } from '../clinical/clerking/aiSuggestions';
import { IDENTIFIER } from '../results/scanLab';
import { resolveDrug, isSystemicRoute } from '../mdt/drugLexicon';
import type { CurrentMed } from '../mdt/currentMeds';
import type { ClinicalProblem } from '../clinical/clerking/records';
import type { MonitoredWound, WoundAssessment } from '../wounds/monitorTypes';
import type { Patient, ScannedDocument, ScannedDocumentType } from '../../types';
import type { PatientFacts } from './facts';
import type { RecordLabs } from './labs';
import type { LatestRisks } from './risks';
import { labRows } from './summary';

/** About 2,000 tokens of record context. */
export const RECORD_CONTEXT_BUDGET_CHARS = 8000;
/** The longest excerpt of one scanned document's OCR text. */
export const DOCUMENT_EXCERPT_CHARS = 500;
const MAX_DOCUMENTS = 6;
const MAX_FIELDS_PER_DOCUMENT = 12;
const MAX_FIELD_VALUE_CHARS = 80;
const MAX_PROBLEMS = 15;
const MAX_MEDS = 25;
const MAX_WOUNDS = 4;

/** The results the assistants are given, in this order (the latest of each, however old; old ones are marked). */
export const CONTEXT_LAB_KEYS = [
  'hb', 'wbc', 'neut', 'plt', 'crp', 'na', 'k', 'urea', 'creatinine', 'egfr', 'glucose', 'hba1c', 'albumin',
  'phosphate', 'magnesium', 'calcium', 'inr', 'lactate', 'alt', 'bilirubinTotal',
];

const DOCUMENT_TYPE_LABEL: Record<ScannedDocumentType, string> = {
  lab_result: 'Lab report', radiology_report: 'Radiology report', operative_note: 'Operative note', nursing_note: 'Nursing note',
  consent_form: 'Consent form', referral_letter: 'Referral letter', discharge_summary: 'Discharge summary', ecg: 'ECG',
  observation_chart: 'Observation chart', prescription: 'Prescription', other: 'Document',
};

/** Consent forms carry names, signatures and witnesses, and nothing an assistant needs. */
const DOCUMENTS_LEFT_OUT: ScannedDocumentType[] = ['consent_form'];

export type ContextDocument = Pick<ScannedDocument, 'id' | 'documentType' | 'title' | 'fullText' | 'extractedFields' | 'createdAt'> & { patientName?: string };

export interface RecordContextSources {
  patient?: Partial<Patient> | null;
  facts?: PatientFacts | null;
  /** Latest value per analyte, any age (resolvePatientLabs with anyAge). */
  labs?: RecordLabs;
  meds?: CurrentMed[];
  risks?: LatestRisks | null;
  problems?: Array<Pick<ClinicalProblem, 'label' | 'status' | 'updatedAt' | 'createdAt'> & { dangerous?: boolean }>;
  wounds?: MonitoredWound[];
  woundAssessments?: WoundAssessment[];
  documents?: ContextDocument[];
  now?: Date;
}

export interface ContextItem { text: string; at?: string }

export interface ContextDocumentItem {
  kind: string;
  title: string;
  at?: string;
  fields: Array<{ label: string; value: string }>;
  excerpt?: string;
}

/** The record, de-identified, as structured items and as text. */
export interface RecordContext {
  ageYears: number | null;
  sex: 'male' | 'female' | null;
  allergies: string[];
  /** Registration comorbidities, chronic conditions and live problems (one per condition). */
  conditions: ContextItem[];
  medicines: ContextItem[];
  vitals: ContextItem | null;
  anthropometry: ContextItem[];
  labs: Array<ContextItem & { stale: boolean }>;
  risks: ContextItem[];
  wounds: ContextItem[];
  documents: ContextDocumentItem[];
  /** Facts the clinician-assistant engine's correlation rules switch on. */
  flags: { onAnticoagulant: boolean; anticoagulantName: string; knownCKD: boolean; pregnant: boolean };
}

// ── De-identification ──────────────────────────────────────────────────────

/**
 * Everything that could name the patient: names (each part on its own too),
 * hospital number, phones, email, the next of kin's name and phone. Longest
 * first, so a full name is replaced before its parts.
 */
export function recordIdentifiers(patient: Partial<Patient> | null | undefined, extra: Array<string | null | undefined> = []): string[] {
  if (!patient) return [...new Set(extra.map(v => String(v || '').trim()).filter(v => v.length >= 2))];
  const kin = patient.nextOfKin;
  const parts = (s?: string | null) => String(s || '').split(/\s+/).map(x => x.trim()).filter(x => x.length >= 3);
  const all = [
    patient.firstName, patient.lastName, patient.middleName, patient.hospitalNumber,
    patient.phone, (patient as { alternatePhone?: string }).alternatePhone, patient.email,
    kin?.name, ...parts(kin?.name), kin?.phone,
    ...extra, ...extra.flatMap(e => parts(e)),
  ].map(v => String(v || '').trim()).filter(v => v.length >= 2);
  return [...new Set(all)].sort((a, b) => b.length - a.length);
}

/** The patient's and next of kin's addresses, to be replaced as a whole. */
export function recordAddresses(patient: Partial<Patient> | null | undefined): string[] {
  if (!patient) return [];
  return [patient.address, patient.nextOfKin?.address].map(v => String(v || '').trim()).filter(v => v.length >= 6);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';

/** Shapes the shared scrubber does not know: this app's hospital numbers, other numbering schemes, long numbers, dates. */
const EXTRA_PATTERNS: Array<[RegExp, string]> = [
  [/\bCB\d{7}\b/g, '[HOSPITAL-NO]'],
  [/\b[A-Z]{1,6}\/\d{2,4}\/[A-Z0-9]+\b/g, '[HOSPITAL-NO]'],
  [/\b\d{4}-\d{1,2}-\d{1,2}(?:T[\d:.]+Z?)?\b/g, '[DATE]'],
  [/\b\d{1,2}([/.-])\d{1,2}\1\d{2,4}\b(?![.\d])/g, '[DATE]'],
  [new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH},?\\s+\\d{2,4}\\b`, 'gi'), '[DATE]'],
  [new RegExp(`\\b${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}\\b`, 'gi'), '[DATE]'],
  [/\b\d{7,}\b/g, '[NUMBER]'],
];

/**
 * Free text from the record → safe to send: addresses, then the patient's own
 * identifiers and identifier shapes (deidentifyText), then the extra shapes.
 */
export function scrubText(text: string, identifiers: string[] = [], addresses: string[] = []): string {
  if (typeof text !== 'string' || !text) return '';
  let out = text;
  for (const a of addresses) out = out.replace(new RegExp(escapeRe(a), 'gi'), '[ADDRESS]');
  out = deidentifyText(out, identifiers);
  for (const [re, token] of EXTRA_PATTERNS) out = out.replace(re, token);
  return out;
}

/**
 * A scanned document's OCR text → a short excerpt safe to send. Lines that
 * carry an identifier label ("Name:", "Hosp No", "Address", "Age/Sex", "Dr",
 * "Ward", "Signature" …) are dropped whole, then the rest is scrubbed.
 */
export function scrubDocumentText(text: string, identifiers: string[] = [], addresses: string[] = [], maxChars = DOCUMENT_EXCERPT_CHARS): string {
  if (typeof text !== 'string' || !text.trim()) return '';
  const kept = text.split(/\r?\n|\s\|\s/).map(l => l.trim()).filter(l => l && !IDENTIFIER.test(l));
  const scrubbed = scrubText(kept.join('\n'), identifiers, addresses).replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
  return scrubbed.length > maxChars ? `${scrubbed.slice(0, maxChars).trimEnd()} …` : scrubbed;
}

/** Extracted fields → only those whose label and value carry no identifier, values scrubbed. */
export function safeDocumentFields(fields: ScannedDocument['extractedFields'] | undefined, identifiers: string[] = [], addresses: string[] = []): Array<{ label: string; value: string }> {
  const out: Array<{ label: string; value: string }> = [];
  for (const f of fields ?? []) {
    const label = String(f?.label || f?.key || '').trim();
    const value = String(f?.value ?? '').trim();
    if (!label || !value) continue;
    if (IDENTIFIER.test(label) || IDENTIFIER.test(String(f?.key || '')) || IDENTIFIER.test(value)) continue;
    const v = scrubText(value, identifiers, addresses);
    out.push({ label: scrubText(label, identifiers, addresses), value: v.length > MAX_FIELD_VALUE_CHARS ? `${v.slice(0, MAX_FIELD_VALUE_CHARS)}…` : v });
    if (out.length >= MAX_FIELDS_PER_DOCUMENT) break;
  }
  return out;
}

// ── Building ───────────────────────────────────────────────────────────────

const timeOf = (v: unknown): number => {
  if (v == null || v === '') return NaN;
  const t = v instanceof Date ? v.getTime() : new Date(v as string).getTime();
  return Number.isFinite(t) ? t : NaN;
};
const isoOf = (v: unknown): string | undefined => { const t = timeOf(v); return Number.isFinite(t) ? new Date(t).toISOString() : undefined; };

/** "today", "yesterday", "3 d ago", "5 wk ago", "4 mo ago", "2 y ago" (relative: no calendar date leaves the device). */
export function ago(at: unknown, now: Date = new Date()): string {
  const t = timeOf(at);
  if (!Number.isFinite(t)) return 'date unknown';
  const ms = now.getTime() - t;
  if (ms < 0) return 'upcoming';
  const h = ms / 3_600_000;
  if (h < 1) return 'within the hour';
  if (h < 24) return `${Math.floor(h)} h ago`;
  const d = Math.floor(h / 24);
  if (d === 1) return 'yesterday';
  if (d < 14) return `${d} d ago`;
  if (d < 60) return `${Math.floor(d / 7)} wk ago`;
  if (d < 730) return `${Math.floor(d / 30)} mo ago`;
  return `${Math.floor(d / 365)} y ago`;
}

const ageOn = (dob: unknown, now: Date): number | null => {
  const t = timeOf(dob);
  if (!Number.isFinite(t)) return null;
  const d = new Date(t);
  let a = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) a--;
  return a >= 0 && a < 130 ? a : null;
};
const sexOf = (g: unknown): 'male' | 'female' | null => {
  const s = String(g ?? '').toLowerCase();
  return s.startsWith('m') ? 'male' : s.startsWith('f') ? 'female' : null;
};

const LIVE = new Set(['active', 'improving', 'worsening']);
const CKD = /\bCKD\b|chronic kidney|chronic renal|renal (failure|insufficiency|impairment)|nephropathy|dialysis/i;
const PREGNANT = /pregnan|gravid/i;
const NEGATED = /\b(non-?|no|not|without)\s*$/i;
const mentions = (re: RegExp, text: string) => {
  const m = re.exec(text);
  return !!m && !NEGATED.test(text.slice(Math.max(0, m.index - 12), m.index));
};

const fmt = (n: number | null | undefined, unit = '') => (typeof n === 'number' && Number.isFinite(n) ? `${Math.round(n * 10) / 10}${unit}` : null);

function woundLine(w: MonitoredWound, latest: WoundAssessment | undefined, clean: (s: string) => string, now: Date): ContextItem {
  const name = clean(w.label || w.woundType || w.etiology || 'Wound');
  const where = [w.bodySide, w.anatomicalLocation].filter(Boolean).map(s => clean(String(s))).join(' ');
  const head = `${name}${where ? ` (${where})` : ''}${w.woundType && w.label ? `, ${clean(w.woundType)}` : ''}${w.stage ? `, stage ${clean(w.stage)}` : ''} — ${w.status ?? 'active'}`;
  if (!latest) return { text: `${head}; no assessment recorded`, at: isoOf(w.createdAt) };
  const at = latest.assessedAt || latest.createdAt;
  const size = [fmt(latest.lengthCm), fmt(latest.widthCm), fmt(latest.depthCm)].filter(Boolean).join(' × ');
  const parts = [
    fmt(latest.areaCm2) ? `area ${fmt(latest.areaCm2)} cm²` : '',
    size ? `${size} cm` : '',
    [fmt(latest.granulationPct, '% granulation'), fmt(latest.sloughPct, '% slough'), fmt(latest.necroticPct, '% necrotic'), fmt(latest.epithelialPct, '% epithelial'),
      fmt(latest.escharPct, '% eschar'), fmt(latest.exposedBonePct, '% exposed bone'), fmt(latest.exposedTendonPct, '% exposed tendon'),
      fmt(latest.exposedHardwarePct, '% exposed hardware')].filter(Boolean).join(', '),
    latest.foreignBody ? `foreign body${latest.foreignBodyNote ? `: ${clean(latest.foreignBodyNote)}` : ''}` : '',
    latest.exudateAmount ? `exudate ${latest.exudateAmount}${latest.exudateType ? ` ${latest.exudateType}` : ''}` : '',
    latest.odor ? 'malodorous' : '',
    latest.infectionSigns?.length ? `infection signs: ${latest.infectionSigns.join(', ')}` : '',
    latest.healingStage ? `healing stage ${clean(latest.healingStage)}` : '',
    typeof latest.painLevel === 'number' ? `pain ${latest.painLevel}/10` : '',
    latest.dressingType ? `dressing ${clean(latest.dressingType)}${latest.dressingFrequency ? ` ${clean(latest.dressingFrequency)}` : ''}` : '',
  ].filter(Boolean);
  return { text: `${head}; latest assessment ${ago(at, now)}: ${parts.join('; ') || 'no measurements'}`, at: isoOf(at) };
}

export function buildRecordContext(src: RecordContextSources): RecordContext {
  const now = src.now ?? new Date();
  const p = src.patient ?? null;
  const ids = recordIdentifiers(p);
  const addresses = recordAddresses(p);
  const clean = (s: string) => scrubText(s, ids, addresses);
  const facts = src.facts ?? null;
  const ageYears = ageOn(p?.dateOfBirth, now);
  const sex = sexOf(p?.gender);

  const allergies = [...new Set((facts?.allergies ?? p?.allergies ?? []).map(a => clean(String(a || '').trim())).filter(Boolean))];

  // Conditions: the facts' list (registration, chronic conditions, live problems), then any live problem not in it.
  const conditions: ContextItem[] = [];
  const seen = new Set<string>();
  const addCondition = (label: string, suffix: string, at?: string) => {
    const k = label.trim().toLowerCase();
    if (!k || seen.has(k)) return;
    seen.add(k);
    conditions.push({ text: `${clean(label.trim())}${suffix}`, at });
  };
  const problems = [...(src.problems ?? [])].filter(pr => LIVE.has(pr.status))
    .sort((a, b) => (timeOf(b.updatedAt || b.createdAt) || 0) - (timeOf(a.updatedAt || a.createdAt) || 0));
  for (const pr of problems) {
    const at = isoOf(pr.updatedAt || pr.createdAt);
    addCondition(pr.label, ` (problem list: ${pr.status}${pr.dangerous ? ', flagged dangerous' : ''}${at ? `, ${ago(at, now)}` : ''})`, at);
  }
  for (const c of facts?.comorbidities ?? []) addCondition(c.label, ` (${c.source.toLowerCase()})`, c.at);
  conditions.splice(MAX_PROBLEMS);

  // Current medicines (mdt gatherCurrentMedications), with the anticoagulant flag from the drug lexicon.
  let anticoagulantName = '';
  const medicines: ContextItem[] = [];
  for (const m of (src.meds ?? []).slice(0, MAX_MEDS)) {
    const text = [m.drug, m.dose, m.route, m.frequency].filter(Boolean).map(s => clean(String(s))).join(' ');
    if (!text) continue;
    const r = resolveDrug(m.drug);
    if (!anticoagulantName && r.classes.includes('anticoagulant') && isSystemicRoute(m.route)) anticoagulantName = r.label;
    medicines.push({ text: `${text}${m.sources?.[0]?.kind ? ` (${m.sources[0].kind.replace('_', ' ')})` : ''}` });
  }

  const v = facts?.vitals ?? null;
  const vitalsText = v ? [
    v.temperature != null ? `T ${v.temperature}°C` : '', v.pulse != null ? `HR ${v.pulse}` : '',
    v.systolic != null ? `BP ${v.systolic}/${v.diastolic ?? '?'}` : '', v.respiratoryRate != null ? `RR ${v.respiratoryRate}` : '',
    v.spo2 != null ? `SpO2 ${v.spo2}%` : '', v.painScore != null ? `pain ${v.painScore}/10` : '',
  ].filter(Boolean).join(', ') : '';
  const vitals: ContextItem | null = v && vitalsText ? { text: `${vitalsText} (${ago(v.at, now)})`, at: v.at } : null;

  const anthropometry: ContextItem[] = [];
  if (facts?.weightKg) anthropometry.push({ text: `Weight ${facts.weightKg.value} kg (${ago(facts.weightKg.at, now)})`, at: facts.weightKg.at });
  if (facts?.heightCm) anthropometry.push({ text: `Height ${facts.heightCm.value} cm (${ago(facts.heightCm.at, now)})`, at: facts.heightCm.at });
  if (facts?.bmi) anthropometry.push({ text: `BMI ${facts.bmi.value} kg/m² (${facts.bmi.source.toLowerCase()})`, at: facts.bmi.at });

  // Results: fresh values first, then the older ones (marked), each with its age.
  const rows = labRows(src.labs, CONTEXT_LAB_KEYS, { now, ageYears, sex });
  const labs = [...rows.filter(r => !r.stale), ...rows.filter(r => r.stale)].map(r => ({
    text: `${r.label} ${r.text}${r.flag && r.flag !== 'normal' ? ` [${r.flag.replace('_', ' ')}]` : ''} (${ago(r.at, now)}${r.stale ? ', older than its usual window' : ''})`,
    at: r.at, stale: r.stale,
  }));

  const risks: ContextItem[] = [];
  const rk = src.risks;
  if (rk?.caprini) risks.push({ text: `Caprini ${rk.caprini.score} (${rk.caprini.band}, ${ago(rk.caprini.at, now)})`, at: rk.caprini.at });
  if (rk?.braden) risks.push({ text: `Braden ${rk.braden.score} (${rk.braden.band}, ${ago(rk.braden.at, now)})`, at: rk.braden.at });
  if (rk?.asa) risks.push({ text: `ASA ${rk.asa.value}${rk.asa.emergency ? 'E' : ''} (${ago(rk.asa.at, now)})`, at: rk.asa.at });

  // Wounds: active first, then recently healed; the latest assessment of each.
  const latestBy = new Map<string, WoundAssessment>();
  for (const a of src.woundAssessments ?? []) {
    const prev = latestBy.get(a.woundId);
    if (!prev || (timeOf(a.assessedAt || a.createdAt) || 0) > (timeOf(prev.assessedAt || prev.createdAt) || 0)) latestBy.set(a.woundId, a);
  }
  const wounds = [...(src.wounds ?? [])].filter(w => w.status !== 'archived')
    .sort((a, b) => Number(b.status === 'active') - Number(a.status === 'active') || (timeOf(b.createdAt) || 0) - (timeOf(a.createdAt) || 0))
    .slice(0, MAX_WOUNDS)
    .map(w => woundLine(w, latestBy.get(w.id), clean, now));

  // Scanned documents: newest first; extracted fields, plus a scrubbed excerpt when the fields say little.
  const documents: ContextDocumentItem[] = [];
  const docs = [...(src.documents ?? [])].filter(d => !DOCUMENTS_LEFT_OUT.includes(d.documentType))
    .sort((a, b) => (timeOf(b.createdAt) || 0) - (timeOf(a.createdAt) || 0));
  for (const d of docs.slice(0, MAX_DOCUMENTS)) {
    const docIds = d.patientName ? recordIdentifiers(p, [d.patientName]) : ids;
    const fields = safeDocumentFields(d.extractedFields, docIds, addresses);
    const excerpt = fields.length < 3 ? scrubDocumentText(d.fullText, docIds, addresses) : '';
    const title = IDENTIFIER.test(d.title || '') ? DOCUMENT_TYPE_LABEL[d.documentType] ?? 'Document' : scrubText(d.title || '', docIds, addresses);
    if (!fields.length && !excerpt) continue;
    documents.push({ kind: DOCUMENT_TYPE_LABEL[d.documentType] ?? 'Document', title, at: isoOf(d.createdAt), fields, ...(excerpt ? { excerpt } : {}) });
  }

  const conditionText = [...(p?.chronicConditions ?? []).map(String), ...(p?.comorbidities ?? []).map(c => c?.condition ?? ''), ...problems.map(pr => pr.label)];
  return {
    ageYears, sex, allergies, conditions, medicines, vitals, anthropometry, labs, risks, wounds, documents,
    flags: {
      onAnticoagulant: !!anticoagulantName, anticoagulantName,
      knownCKD: conditionText.some(t => mentions(CKD, t)),
      pregnant: conditionText.some(t => mentions(PREGNANT, t)),
    },
  };
}

// ── Text ───────────────────────────────────────────────────────────────────

/**
 * The context as text, within `budget` characters. Sections in order of
 * clinical weight; once the budget is reached the remaining items are left
 * out and counted in a closing line.
 */
export function recordContextText(ctx: RecordContext, opts: { budget?: number; now?: Date } = {}): string {
  const budget = opts.budget ?? RECORD_CONTEXT_BUDGET_CHARS;
  const now = opts.now ?? new Date();
  const out: string[] = [];
  let used = 0;
  let omitted = 0;
  // Room is kept for the closing "left out" line, so the whole text stays within the budget.
  const limit = budget - 100;
  const fits = (line: string) => !omitted && used + line.length + 1 <= limit;
  const add = (line: string) => { out.push(line); used += line.length + 1; };
  const push = (line: string) => { if (fits(line)) add(line); else omitted++; };
  const section = (title: string, items: string[]) => {
    if (!items.length) return;
    const head = `\n${title}:`;
    if (!fits(head)) { omitted += items.length; return; }
    add(head);
    for (const it of items) push(`- ${it}`);
  };

  push(`ALLERGIES: ${ctx.allergies.length ? ctx.allergies.join(', ') : 'none recorded'}`);
  section('CONDITIONS AND ACTIVE PROBLEMS', ctx.conditions.map(c => c.text));
  section('CURRENT MEDICINES', ctx.medicines.map(m => m.text));
  section('LATEST VITALS AND MEASUREMENTS', [...(ctx.vitals ? [ctx.vitals.text] : []), ...ctx.anthropometry.map(a => a.text)]);
  section('LATEST RESULTS (newest value of each test)', ctx.labs.map(l => l.text));
  section('RISK ASSESSMENTS', ctx.risks.map(r => r.text));
  section('WOUNDS', ctx.wounds.map(w => w.text));
  section('SCANNED DOCUMENTS (identifiers removed)', ctx.documents.map(d => {
    const fields = d.fields.map(f => `${f.label}: ${f.value}`).join('; ');
    return `${d.kind}${d.title && d.title !== d.kind ? ` "${d.title}"` : ''} (${ago(d.at, now)})${fields ? ` — ${fields}` : ''}${d.excerpt ? `\n  Text: ${d.excerpt.replace(/\n/g, ' / ')}` : ''}`;
  }));
  if (omitted) out.push(`[${omitted} more record item(s) left out to keep the request within its size limit]`);
  return out.join('\n').trim();
}
