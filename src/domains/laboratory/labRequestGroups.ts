/**
 * All of a patient's lab requests in one card. Pure: turns investigation
 * records (Investigations page) and lab requests (Laboratory page) into one
 * shape, groups them by patient, orders the cards and the requests inside a
 * card, writes the card's summary line, and merges several outstanding
 * requests into one request form.
 *
 * Orders chosen:
 * - Cards: a patient with an outstanding STAT request first, then outstanding
 *   URGENT, then anyone with something outstanding, then patients whose
 *   requests are all resulted or cancelled; inside each band the most recent
 *   activity (request, collection or result) first.
 * - Inside a card: by category in clinical order (CATEGORY_ORDER, the order of
 *   the request form's category list), then newest request first, then by
 *   stage (awaiting sample, sample collected, processing, resulted, cancelled).
 */
import type { Investigation, LabRequest } from '../../types';
import { patientFullName, type PatientNameParts } from '../../utils/patientName';
import type { LabFormTest, LabPriority } from './labRequestForm';

/** Where a request is in the lab, the same words on both pages. */
export type LabStage = 'requested' | 'collected' | 'processing' | 'resulted' | 'cancelled';

export const STAGE_ORDER: LabStage[] = ['requested', 'collected', 'processing', 'resulted', 'cancelled'];

/** How a stage reads in a card's summary line. */
export const STAGE_SUMMARY: Record<LabStage, string> = {
  requested: 'awaiting sample',
  collected: 'sample collected',
  processing: 'processing',
  resulted: 'resulted',
  cancelled: 'cancelled',
};

/** Clinical order of the category sub-headings inside a card. */
export const CATEGORY_ORDER = [
  'hematology', 'biochemistry', 'microbiology', 'serology', 'urinalysis',
  'histopathology', 'pathology', 'cardiology', 'imaging', 'radiology', 'laboratory', 'other',
] as const;

export const CATEGORY_LABEL: Record<string, string> = {
  hematology: 'Haematology',
  biochemistry: 'Biochemistry',
  microbiology: 'Microbiology',
  serology: 'Serology / Immunology',
  urinalysis: 'Urinalysis',
  histopathology: 'Histopathology',
  pathology: 'Pathology',
  cardiology: 'Cardiology',
  imaging: 'Imaging',
  radiology: 'Radiology',
  laboratory: 'Laboratory (general)',
  other: 'Other investigations',
};

/**
 * The stored investigation types (types/index.ts InvestigationType) as people
 * say them, and the lab section each belongs to. Records made by the surgical
 * workflow and the treatment plan carry only these keys, no typeName.
 */
const INVESTIGATION_TYPE: Record<string, { label: string; category: string }> = {
  full_blood_count: { label: 'Full Blood Count (FBC)', category: 'hematology' },
  coagulation: { label: 'Coagulation Profile (PT/INR/APTT)', category: 'hematology' },
  liver_function: { label: 'Liver Function Test (LFT)', category: 'biochemistry' },
  renal_function: { label: 'Renal Function Test (RFT)', category: 'biochemistry' },
  electrolytes: { label: 'Electrolytes, Urea & Creatinine (E/U/Cr)', category: 'biochemistry' },
  blood_glucose: { label: 'Blood Glucose', category: 'biochemistry' },
  hba1c: { label: 'HbA1c', category: 'biochemistry' },
  lipid_profile: { label: 'Lipid Profile', category: 'biochemistry' },
  thyroid_function: { label: 'Thyroid Function Test (TFT)', category: 'biochemistry' },
  cardiac_markers: { label: 'Cardiac Markers (Troponin, BNP)', category: 'cardiology' },
  urinalysis: { label: 'Urinalysis', category: 'urinalysis' },
  stool_analysis: { label: 'Stool Analysis', category: 'microbiology' },
  blood_culture: { label: 'Blood Culture', category: 'microbiology' },
  urine_culture: { label: 'Urine Culture', category: 'microbiology' },
  xray: { label: 'X-ray', category: 'imaging' },
  ultrasound: { label: 'Ultrasound Scan', category: 'imaging' },
  ct_scan: { label: 'CT Scan', category: 'imaging' },
  mri: { label: 'MRI', category: 'imaging' },
  ecg: { label: 'ECG', category: 'cardiology' },
  echocardiogram: { label: 'Echocardiogram', category: 'cardiology' },
  biopsy: { label: 'Biopsy', category: 'histopathology' },
  cytology: { label: 'Cytology', category: 'histopathology' },
};

/** "renal_function" -> "Renal function": a readable last resort for a key we do not know. */
export function humanise(key: string): string {
  const s = key.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

/** One spelling per category key ("haematology" and "hematology" are one section). */
export function normaliseCategory(key: string | undefined | null): string {
  const k = (key ?? '').trim().toLowerCase();
  if (!k) return 'other';
  if (k === 'haematology') return 'hematology';
  return k;
}

export function categoryLabel(key: string | undefined | null): string {
  const k = normaliseCategory(key);
  return CATEGORY_LABEL[k] ?? humanise(k);
}

function categoryRank(key: string): number {
  const i = (CATEGORY_ORDER as readonly string[]).indexOf(key);
  return i === -1 ? CATEGORY_ORDER.length - 2 : i; // unknown sections sit just before "Other"
}

/** A hospital number worth showing, or undefined (blank, "N/A" and "undefined" hide it). */
export function displayHospitalNumber(...candidates: (string | null | undefined)[]): string | undefined {
  for (const c of candidates) {
    const s = (c ?? '').trim();
    if (s && !/^(n\/?a|none|undefined|null|-+)$/i.test(s)) return s;
  }
  return undefined;
}

const GENERIC_CATEGORIES = new Set(['laboratory', 'other', '']);

/** What was asked for, as a person reads it: never a raw key like "renal_function" or "other". */
export function investigationTitle(inv: Pick<Investigation, 'type' | 'typeName' | 'name' | 'clinicalDetails'>): string {
  const typeName = (inv.typeName ?? '').trim();
  if (typeName) return typeName;
  const name = (inv.name ?? '').trim();
  if (name) return name;
  const type = String(inv.type ?? '').trim();
  if (type && type !== 'other') {
    const keys = type.split(',').map(s => s.trim()).filter(Boolean);
    return keys.map(k => INVESTIGATION_TYPE[k]?.label ?? humanise(k)).join(', ');
  }
  // An "other" request leads its clinical details with the test's name
  // ("Sickling test — rationale — ...", see surgery/preopProtocolBridge).
  const lead = (inv.clinicalDetails ?? '').split(/\s+[—–-]\s+/)[0].trim();
  return lead && lead.length <= 80 ? lead : 'Other investigation';
}

/** The section an investigation files under: its own category, or its type's when the category is only "laboratory" / "other". */
export function investigationCategory(inv: Pick<Investigation, 'type' | 'category'>): string {
  const own = normaliseCategory(inv.category);
  if (!GENERIC_CATEGORIES.has(own)) return own;
  const first = String(inv.type ?? '').split(',')[0].trim();
  return INVESTIGATION_TYPE[first]?.category ?? own;
}

export interface LabItem<T> {
  id: string;
  /** Groups by this; falls back to the name when a record has no patient id. */
  patientKey: string;
  patientId: string;
  patientName: string;
  hospitalNumber?: string;
  categoryKey: string;
  categoryLabel: string;
  /** The test or tests, human words. */
  title: string;
  testCount: number;
  priority: LabPriority;
  stage: LabStage;
  requestedAt: Date;
  /** Latest of request, collection, processing and result. */
  activityAt: Date;
  source: T;
}

const toDate = (d: Date | string | number | undefined | null): Date | undefined => {
  if (d === undefined || d === null || d === '') return undefined;
  const v = new Date(d);
  return Number.isNaN(v.getTime()) ? undefined : v;
};

const latest = (...ds: (Date | undefined)[]): Date => {
  const valid = ds.filter((d): d is Date => !!d);
  return valid.length ? new Date(Math.max(...valid.map(d => d.getTime()))) : new Date(0);
};

const asPriority = (p: string | undefined): LabPriority => (p === 'stat' || p === 'urgent' ? p : 'routine');

const INVESTIGATION_STAGE: Record<Investigation['status'], LabStage> = {
  requested: 'requested', sample_collected: 'collected', processing: 'processing', completed: 'resulted', cancelled: 'cancelled',
};
const LAB_REQUEST_STAGE: Record<LabRequest['status'], LabStage> = {
  pending: 'requested', collected: 'collected', processing: 'processing', completed: 'resulted', cancelled: 'cancelled',
};

export function investigationToItem(inv: Investigation, patient?: (PatientNameParts & { hospitalNumber?: string }) | null): LabItem<Investigation> {
  const categoryKey = investigationCategory(inv);
  const title = investigationTitle(inv);
  const requestedAt = toDate(inv.requestedAt) ?? toDate(inv.createdAt) ?? new Date(0);
  return {
    id: inv.id,
    patientKey: inv.patientId || `name:${(inv.patientName ?? '').toLowerCase()}`,
    patientId: inv.patientId,
    patientName: patientFullName(patient, (inv.patientName ?? '').trim() || 'Unknown patient'),
    hospitalNumber: displayHospitalNumber(inv.hospitalNumber, patient?.hospitalNumber),
    categoryKey,
    categoryLabel: categoryLabel(categoryKey),
    title,
    testCount: Math.max(1, String(inv.type ?? '').split(',').filter(s => s.trim()).length),
    priority: asPriority(inv.priority),
    stage: INVESTIGATION_STAGE[inv.status] ?? 'requested',
    requestedAt,
    activityAt: latest(requestedAt, toDate(inv.sampleCollectedAt), toDate(inv.collectedAt), toDate(inv.processingStartedAt), toDate(inv.completedAt)),
    source: inv,
  };
}

/** A lab request holds several tests; it files under its first test's section, as its result report does. */
export function labRequestToItem(req: LabRequest, patient?: (PatientNameParts & { hospitalNumber?: string }) | null): LabItem<LabRequest> {
  const categoryKey = normaliseCategory(req.tests?.[0]?.category);
  const requestedAt = toDate(req.requestedAt) ?? new Date(0);
  const names = (req.tests ?? []).map(t => (t.name ?? '').trim()).filter(Boolean);
  return {
    id: req.id,
    patientKey: req.patientId || `name:${(req.patientName ?? '').toLowerCase()}`,
    patientId: req.patientId,
    patientName: patientFullName(patient, (req.patientName ?? '').trim() || 'Unknown patient'),
    hospitalNumber: displayHospitalNumber(req.hospitalNumber, patient?.hospitalNumber),
    categoryKey,
    categoryLabel: categoryLabel(categoryKey),
    title: names.join(', ') || 'Lab request',
    testCount: Math.max(1, names.length),
    priority: asPriority(req.priority),
    stage: LAB_REQUEST_STAGE[req.status] ?? 'requested',
    requestedAt,
    activityAt: latest(requestedAt, toDate(req.collectedAt), toDate(req.completedAt)),
    source: req,
  };
}

/** Case-blind search over patient name, hospital number, the tests and the section. */
export function itemMatchesSearch(item: LabItem<unknown>, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [item.patientName, item.hospitalNumber, item.title, item.categoryLabel]
    .some(s => (s ?? '').toLowerCase().includes(q));
}

export interface LabFilters {
  search?: string;
  /** A category key or 'all'. */
  category?: string;
  /** 'stat' | 'urgent' | 'routine' | 'all'. */
  priority?: string;
  /** Stages to keep; empty or undefined keeps all. */
  stages?: LabStage[];
}

export function filterItems<T>(items: LabItem<T>[], f: LabFilters): LabItem<T>[] {
  const cat = f.category && f.category !== 'all' ? normaliseCategory(f.category) : null;
  const pri = f.priority && f.priority !== 'all' ? f.priority : null;
  const stages = f.stages && f.stages.length ? new Set(f.stages) : null;
  return items.filter(i =>
    (!cat || i.categoryKey === cat) &&
    (!pri || i.priority === pri) &&
    (!stages || stages.has(i.stage)) &&
    itemMatchesSearch(i, f.search ?? ''));
}

const PRIORITY_RANK: Record<LabPriority, number> = { stat: 0, urgent: 1, routine: 2 };
const isOutstanding = (s: LabStage) => s !== 'resulted' && s !== 'cancelled';

/** Category (clinical order), then newest first, then stage. */
export function compareWithinPatient(a: LabItem<unknown>, b: LabItem<unknown>): number {
  return categoryRank(a.categoryKey) - categoryRank(b.categoryKey)
    || a.categoryLabel.localeCompare(b.categoryLabel)
    || b.requestedAt.getTime() - a.requestedAt.getTime()
    || STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage)
    || a.id.localeCompare(b.id);
}

export interface CategorySection<T> {
  categoryKey: string;
  categoryLabel: string;
  items: LabItem<T>[];
}

export interface PatientLabGroup<T> {
  patientKey: string;
  patientId: string;
  patientName: string;
  hospitalNumber?: string;
  /** Sorted: category, newest first, stage. */
  items: LabItem<T>[];
  sections: CategorySection<T>[];
  testCount: number;
  /** Tests per stage. */
  stageCounts: Partial<Record<LabStage, number>>;
  /** Highest priority among outstanding requests; 'routine' when none is outstanding. */
  topPriority: LabPriority;
  latestRequestAt: Date;
  latestActivityAt: Date;
  /** Requests not yet resulted and not cancelled. */
  outstanding: LabItem<T>[];
}

export function groupByPatient<T>(items: LabItem<T>[]): PatientLabGroup<T>[] {
  const byKey = new Map<string, LabItem<T>[]>();
  for (const i of items) {
    const list = byKey.get(i.patientKey);
    if (list) list.push(i); else byKey.set(i.patientKey, [i]);
  }
  const groups: PatientLabGroup<T>[] = [];
  for (const [patientKey, list] of byKey) {
    const sorted = [...list].sort(compareWithinPatient);
    const sections: CategorySection<T>[] = [];
    for (const i of sorted) {
      const last = sections[sections.length - 1];
      if (last && last.categoryKey === i.categoryKey) last.items.push(i);
      else sections.push({ categoryKey: i.categoryKey, categoryLabel: i.categoryLabel, items: [i] });
    }
    const stageCounts: Partial<Record<LabStage, number>> = {};
    for (const i of sorted) stageCounts[i.stage] = (stageCounts[i.stage] ?? 0) + i.testCount;
    const outstanding = sorted.filter(i => isOutstanding(i.stage));
    const topPriority = outstanding.reduce<LabPriority>((p, i) => (PRIORITY_RANK[i.priority] < PRIORITY_RANK[p] ? i.priority : p), 'routine');
    // The newest record carries the freshest name and number.
    const newest = [...list].sort((a, b) => b.requestedAt.getTime() - a.requestedAt.getTime())[0];
    groups.push({
      patientKey,
      patientId: newest.patientId,
      patientName: newest.patientName,
      hospitalNumber: displayHospitalNumber(newest.hospitalNumber, ...list.map(i => i.hospitalNumber)),
      items: sorted,
      sections,
      testCount: sorted.reduce((n, i) => n + i.testCount, 0),
      stageCounts,
      topPriority,
      latestRequestAt: new Date(Math.max(...list.map(i => i.requestedAt.getTime()))),
      latestActivityAt: new Date(Math.max(...list.map(i => i.activityAt.getTime()))),
      outstanding,
    });
  }
  // Band: outstanding STAT, outstanding URGENT, anything outstanding, all done.
  const band = (g: PatientLabGroup<T>) => (g.outstanding.length === 0 ? 3 : PRIORITY_RANK[g.topPriority]);
  return groups.sort((a, b) =>
    band(a) - band(b)
    || b.latestActivityAt.getTime() - a.latestActivityAt.getTime()
    || a.patientName.localeCompare(b.patientName));
}

/** "7 tests · 5 awaiting sample · 2 resulted". */
export function groupSummary(g: Pick<PatientLabGroup<unknown>, 'testCount' | 'stageCounts'>): string {
  const parts = [`${g.testCount} test${g.testCount === 1 ? '' : 's'}`];
  for (const s of STAGE_ORDER) {
    const n = g.stageCounts[s];
    if (n) parts.push(`${n} ${STAGE_SUMMARY[s]}`);
  }
  return parts.join(' · ');
}

/** One request's part of a combined request form. */
export interface RequestFormPart {
  priority: LabPriority;
  tests: LabFormTest[];
  clinicalInfo?: string;
  fasting?: boolean;
  requestedAt?: Date;
  requestedBy?: string;
  requestedByName?: string;
  reference?: string;
}

export interface MergedRequestForm {
  priority: LabPriority;
  tests: LabFormTest[];
  clinicalInfo?: string;
  fasting: boolean;
  requestedAt?: Date;
  requestedBy?: string;
  requestedByName?: string;
  reference?: string;
}

/**
 * Several requests of one patient on one form: every test once (the same
 * test asked twice is printed once), the most urgent priority, each distinct
 * clinical note once, fasting if any request needs it, the newest request's
 * date and requester, and the references joined.
 */
export function mergeRequestParts(parts: RequestFormPart[]): MergedRequestForm {
  const tests: LabFormTest[] = [];
  const seen = new Set<string>();
  for (const p of parts) for (const t of p.tests) {
    const k = t.name.trim().toLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    tests.push(t);
  }
  const clinicalInfo = tidyClinicalInfo(parts);
  const newest = [...parts].sort((a, b) => (b.requestedAt?.getTime() ?? 0) - (a.requestedAt?.getTime() ?? 0))[0];
  const refs = parts.map(p => p.reference).filter((r): r is string => !!r);
  return {
    priority: parts.reduce<LabPriority>((p, x) => (PRIORITY_RANK[x.priority] < PRIORITY_RANK[p] ? x.priority : p), 'routine'),
    tests,
    clinicalInfo,
    fasting: parts.some(p => !!p.fasting),
    requestedAt: newest?.requestedAt,
    requestedBy: newest?.requestedBy,
    requestedByName: newest?.requestedByName,
    reference: refs.length ? (refs.length <= 3 ? refs.join(', ') : `${refs.slice(0, 3).join(', ')} +${refs.length - 3}`) : undefined,
  };
}

/** A test name compared loosely: case, punctuation and "(FBC)"-style abbreviations ignored. */
const testKey = (s: string) => s.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * The clinical information of several requests, each fact once.
 *
 * Pre-operative requests are saved one per test as "Test — why this test —
 * the case" (the test name leads so a generic test is never unnamed). Joined
 * as they are, the case was repeated once per test. Here the case and any
 * other note are printed once, and the reasons follow, grouped by reason:
 *
 *   SCALP TUMOUR EXCISED…; Pre-operative work-up: Extensive Skin Grafting
 *   Reason for tests: Full Blood Count — assess haemoglobin…; Coagulation
 *   Profile, Serum Electrolytes, Renal Function Tests — required for major surgery
 */
export function tidyClinicalInfo(parts: Pick<RequestFormPart, 'tests' | 'clinicalInfo'>[]): string | undefined {
  const notes: string[] = [];
  const reasons = new Map<string, { reason: string; tests: string[] }>();
  const addNote = (n: string) => {
    const t = n.trim().replace(/[;.\s]+$/, '');
    if (!t) return;
    const k = t.toLowerCase();
    if (notes.some(x => x.toLowerCase() === k)) return;
    notes.push(t);
  };
  for (const p of parts) {
    const n = (p.clinicalInfo ?? '').trim();
    if (!n) continue;
    const segs = n.split(/\s+[—–-]\s+/).map(x => x.trim()).filter(Boolean);
    const first = testKey(segs[0] ?? '');
    const isTest = segs.length > 1 && !!first && p.tests.some(t => {
      const k = testKey(t.name);
      return !!k && (k === first || k.startsWith(first) || first.startsWith(k));
    });
    if (!isTest) { addNote(n); continue; }
    const rest = segs.slice(1);
    // "Test — reason — case": the reason is the segment right after the test name.
    if (rest.length >= 2) {
      const reason = rest[0].replace(/[;.\s]+$/, '');
      const r = reasons.get(reason.toLowerCase()) ?? { reason, tests: [] };
      if (!r.tests.some(x => x.toLowerCase() === segs[0].toLowerCase())) r.tests.push(segs[0]);
      reasons.set(reason.toLowerCase(), r);
      addNote(rest.slice(1).join(' — '));
    } else {
      addNote(rest[0]);
    }
  }
  // A note already contained in a longer one adds nothing.
  const kept = notes.filter(n => !notes.some(o => o !== n && o.toLowerCase().includes(n.toLowerCase())));
  const lines: string[] = [];
  if (kept.length) lines.push(kept.join('; '));
  if (reasons.size) {
    const list = [...reasons.values()];
    const label = list.reduce((s, r) => s + r.tests.length, 0) === 1 ? 'Reason for the test' : 'Reasons for the tests';
    lines.push(`${label}: ${list.map(r => `${r.tests.join(', ')} — ${r.reason}`).join('; ')}`);
  }
  return lines.length ? lines.join('\n') : undefined;
}
