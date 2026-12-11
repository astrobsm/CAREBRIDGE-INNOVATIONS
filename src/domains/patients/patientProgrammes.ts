/**
 * The specialty programmes shown in the patient's record: limb salvage,
 * lymphoedema, tumour board and the shopping checklist.
 *
 * Each programme keeps its own records in its own table. This file decides
 * which of those records belong to the patient, turns each into a one-line
 * summary for the record, and builds the links that open the module with the
 * patient already chosen (or open one record). Pure: the page reads the
 * tables and hands the rows in.
 */
import type { LimbSalvageAssessment } from '../../types';
import type { LymphedemaAssessment } from '../lymphedema/types';
import type { TumourBoardCase } from '../tumour-board/tumourBoardTypes';
import type { ShoppingChecklistRecord } from '../shopping-checklist/types';

export type ProgrammeId = 'limb-salvage' | 'lymphoedema' | 'tumour-board' | 'shopping-checklist';

/** The patient as far as matching is concerned. */
export interface ProgrammePatient {
  id: string;
  hospitalNumber?: string;
  /** Other registrations of the same person (for example ones merged into this one). */
  otherIds?: string[];
}

export interface ProgrammeRecord {
  id: string;
  /** ISO date-time the record is dated by (assessment / diagnosis date, else creation). */
  at: string;
  title: string;
  summary: string;
  status?: string;
  href: string;
}

export interface Programme {
  id: ProgrammeId;
  label: string;
  /** Opens the module with this patient chosen, ready to start a new record. */
  startHref: string;
  startLabel: string;
  /** Opens the module listing this patient's records, when it has such a list. */
  allHref?: string;
  /** The patient's records, newest first. Empty when the module keeps none. */
  records: ProgrammeRecord[];
  /** Said instead of the list when there are no records. */
  empty: string;
}

/** Hospital numbers compared without case or spaces: "unth 0042" equals "UNTH0042". */
export function normaliseHospitalNumber(n?: string | null): string {
  return (n ?? '').replace(/\s+/g, '').toLowerCase();
}

/** The identifying fields a module record may carry. */
interface PatientLinkedRow {
  patientId?: string | null;
  patient_id?: string | null;
  hospitalNumber?: string | null;
  patientHospitalNumber?: string | null;
}

/**
 * Whether a record belongs to the patient: by patient id (or the snake_case
 * id a cloud row may still carry), by any of the patient's other ids, or by
 * hospital number.
 */
export function belongsToPatient(row: PatientLinkedRow, patient: ProgrammePatient): boolean {
  const ids = new Set([patient.id, ...(patient.otherIds ?? [])].filter(Boolean));
  if (row.patientId && ids.has(row.patientId)) return true;
  if (row.patient_id && ids.has(row.patient_id)) return true;
  const mine = normaliseHospitalNumber(patient.hospitalNumber);
  if (!mine) return false;
  return [row.hospitalNumber, row.patientHospitalNumber].some(n => normaliseHospitalNumber(n) === mine);
}

const words = (s?: string | number | null): string => String(s ?? '').replace(/[_-]+/g, ' ').trim();

const iso = (d: unknown): string => {
  if (d instanceof Date) return Number.isNaN(d.getTime()) ? '' : d.toISOString();
  if (typeof d === 'string' || typeof d === 'number') {
    const t = new Date(d);
    return Number.isNaN(t.getTime()) ? '' : t.toISOString();
  }
  return '';
};

const newestFirst = (a: ProgrammeRecord, b: ProgrammeRecord) => b.at.localeCompare(a.at);

const q = (v: string) => encodeURIComponent(v);

// ── Summaries ──────────────────────────────────────────────────────────────

const MANAGEMENT: Record<string, string> = {
  conservative: 'Conservative',
  revascularization: 'Revascularisation',
  minor_amputation: 'Minor amputation',
  major_amputation: 'Major amputation',
};

export function summariseLimbSalvage(a: LimbSalvageAssessment, patientId: string): ProgrammeRecord {
  const score = a.limbSalvageScore;
  const parts = [
    a.affectedSide ? `${words(a.affectedSide)} limb` : '',
    a.wagnerGrade !== undefined && a.wagnerGrade !== null ? `Wagner ${a.wagnerGrade}` : '',
    score?.riskCategory ? `${words(score.riskCategory)} risk` : '',
    score && Number.isFinite(score.totalScore) && Number.isFinite(score.maxScore) ? `score ${score.totalScore}/${score.maxScore}` : '',
  ].filter(Boolean);
  const plan = a.recommendedManagement ? MANAGEMENT[a.recommendedManagement] ?? words(a.recommendedManagement) : '';
  return {
    id: a.id,
    at: iso(a.assessmentDate) || iso(a.createdAt),
    title: plan ? `Limb salvage assessment · ${plan}` : 'Limb salvage assessment',
    summary: parts.join(' · '),
    status: a.status ? words(a.status) : undefined,
    href: `/limb-salvage?patientId=${q(patientId)}&id=${q(a.id)}`,
  };
}

const LIMB: Record<string, string> = {
  left_upper: 'Left arm',
  right_upper: 'Right arm',
  left_lower: 'Left leg',
  right_lower: 'Right leg',
  lower_left: 'Left leg',
  lower_right: 'Right leg',
  upper_left: 'Left arm',
  upper_right: 'Right arm',
  bilateral_upper: 'Both arms',
  bilateral_lower: 'Both legs',
  genital: 'Genital',
  head_neck: 'Head and neck',
  trunk: 'Trunk',
};

export function summariseLymphoedema(a: LymphedemaAssessment, patientId: string): ProgrammeRecord {
  const stage = a.islStage !== undefined && a.islStage !== null
    ? `ISL stage ${a.islStage === '2_late' ? 'II (late)' : a.islStage}`
    : '';
  const parts = [
    a.affectedLimb ? LIMB[a.affectedLimb] ?? words(a.affectedLimb) : '',
    stage,
    a.campisiStage ? `Campisi ${a.campisiStage}` : '',
    a.severityScore?.severity ? `${words(a.severityScore.severity)} severity` : '',
  ].filter(Boolean);
  return {
    id: a.id,
    at: iso(a.assessmentDate) || iso(a.createdAt),
    title: a.etiology ? `Lymphoedema assessment · ${words(a.etiology)}` : 'Lymphoedema assessment',
    summary: parts.join(' · '),
    status: a.status ? words(a.status).replace(/^cdt(?= )/, 'CDT') : undefined,
    href: `/lymphedema?patientId=${q(patientId)}&id=${q(a.id)}`,
  };
}

const TUMOUR_FAMILY: Record<string, string> = {
  cutaneous_melanoma: 'Cutaneous melanoma',
  cutaneous_scc: 'Cutaneous squamous cell carcinoma',
  cutaneous_bcc: 'Basal cell carcinoma',
  merkel_cell: 'Merkel cell carcinoma',
  soft_tissue_sarcoma: 'Soft tissue sarcoma',
};

export function summariseTumourBoardCase(c: TumourBoardCase): ProgrammeRecord {
  const parts = [
    c.currentStageGroup ? `Stage ${c.currentStageGroup}` : 'Not yet staged',
    c.primarySite ? words(c.primarySite) : '',
    c.histologyAvailable === false ? 'histology pending' : '',
  ].filter(Boolean);
  return {
    id: c.id,
    at: iso(c.dateOfDiagnosis) || iso(c.dateFirstPresented) || iso(c.createdAt),
    title: c.diagnosis?.trim() || TUMOUR_FAMILY[c.tumorFamily] || 'Tumour board case',
    summary: parts.join(' · '),
    status: words(c.status || 'active'),
    href: `/tumour-board?case=${q(c.id)}`,
  };
}

const PURPOSE: Record<string, string> = {
  surgery: 'Surgery',
  bedside_debridement: 'Bedside debridement',
  wound_dressing: 'Wound dressing',
  intralesional_injection: 'Intralesional injection',
  other: 'Other procedure',
};

export function summariseShoppingChecklist(c: ShoppingChecklistRecord, patientId: string): ProgrammeRecord {
  const items = Array.isArray(c.items) ? c.items : [];
  const purpose = c.purpose ? PURPOSE[c.purpose] ?? words(c.purpose) : '';
  const first = items.slice(0, 3).map(i => i.name).filter(Boolean).join(', ');
  const parts = [
    `${items.length} item${items.length === 1 ? '' : 's'}`,
    first ? first + (items.length > 3 ? ', …' : '') : '',
  ].filter(Boolean);
  return {
    id: c.id,
    at: iso(c.updatedAt) || iso(c.createdAt),
    title: c.procedureName?.trim()
      ? `Shopping checklist · ${c.procedureName.trim()}`
      : purpose ? `Shopping checklist · ${purpose}` : 'Shopping checklist',
    summary: parts.join(' · '),
    status: c.status === 'finalised' ? 'final' : 'draft',
    href: `/shopping-checklist?patientId=${q(patientId)}&id=${q(c.id)}`,
  };
}

// ── The sections ───────────────────────────────────────────────────────────

export interface ProgrammeSources {
  limbSalvage?: LimbSalvageAssessment[];
  lymphoedema?: LymphedemaAssessment[];
  tumourBoard?: TumourBoardCase[];
  shoppingChecklists?: ShoppingChecklistRecord[];
}

/** The four programme sections for one patient, each with its records newest first. */
export function patientProgrammes(patient: ProgrammePatient, src: ProgrammeSources): Programme[] {
  const pid = patient.id;
  const mine = <T extends PatientLinkedRow>(rows?: T[]) => (rows ?? []).filter(r => belongsToPatient(r, patient));
  return [
    {
      id: 'limb-salvage',
      label: 'Limb salvage',
      startHref: `/limb-salvage?patientId=${q(pid)}&new=1`,
      startLabel: 'New assessment',
      allHref: `/limb-salvage?patientId=${q(pid)}`,
      records: mine(src.limbSalvage).map(a => summariseLimbSalvage(a, pid)).sort(newestFirst),
      empty: 'No limb salvage assessment yet.',
    },
    {
      id: 'lymphoedema',
      label: 'Lymphoedema',
      startHref: `/lymphedema?patientId=${q(pid)}`,
      startLabel: 'New assessment',
      records: mine(src.lymphoedema).map(a => summariseLymphoedema(a, pid)).sort(newestFirst),
      empty: 'No lymphoedema assessment yet.',
    },
    {
      id: 'tumour-board',
      label: 'Tumour board',
      startHref: `/tumour-board?patientId=${q(pid)}&new=1`,
      startLabel: 'New case',
      allHref: `/tumour-board?patientId=${q(pid)}`,
      records: mine(src.tumourBoard).map(summariseTumourBoardCase).sort(newestFirst),
      empty: 'Not on the tumour board.',
    },
    {
      id: 'shopping-checklist',
      label: 'Shopping checklist',
      startHref: `/shopping-checklist?patientId=${q(pid)}`,
      startLabel: 'Make a checklist',
      records: mine(src.shoppingChecklists).map(c => summariseShoppingChecklist(c, pid)).sort(newestFirst),
      empty: 'No saved shopping checklist yet.',
    },
  ];
}
