/**
 * The dressing protocol a wound review hands to the dressing team, by the
 * wound's phase (the owner's four phases: extension, transition, repair,
 * indolent), with the materials to provide until the next review.
 *
 * The steps are the unit's own (utils/dressingProtocolPrint.ts WOUND_PHASES):
 * extension daily, transition and repair alternate day. The code joined
 * repair and indolent; they are split here. The indolent phase keeps the
 * repair steps and adds three extra steps (refresh the edge, correct the
 * cause, biopsy when static), dressed on alternate days like repair. The
 * extras and the per-change material amounts were owner-confirmed on
 * 27 Dec 2026 (INDOLENT_EXTRAS_CONFIRMED, MATERIAL_AMOUNTS_CONFIRMED); every
 * quantity stays editable.
 *
 * The reviewer approves the protocol before it can be exported; the approved
 * record is kept on the review (StoredProcedureReview.dressingProtocol).
 * approvedDressingProtocol() gives it back as structured data for any other
 * document (the care plan summary).
 *
 * Pure: no UI, no database.
 */
import type { EncounterAnswers } from '../data/encounterModel';
import { WOUND_PHASES } from '../../../utils/dressingProtocolPrint';
import { ULCER_PHASE_HINT } from '../clerking/woundSites';
import { STOPAIN_PAIN_THRESHOLD } from '../../../data/woundFormulary';
import { chosen, numOf } from './core/answers';
import { TISSUE_PCT_FIELDS } from './core/wound';
import type { FollowUpVisit } from './types';

export type DressingPhase = 'extension' | 'transition' | 'repair' | 'indolent';
export const DRESSING_PHASES: readonly DressingPhase[] = ['extension', 'transition', 'repair', 'indolent'];

/** The indolent-phase extras, and alternate-day dressing for indolent wounds: owner-confirmed 27 Dec 2026. */
export const INDOLENT_EXTRAS_CONFIRMED = true;
/** The per-change material amounts: owner-confirmed 27 Dec 2026 (each quantity stays editable). */
export const MATERIAL_AMOUNTS_CONFIRMED = true;

/** Granulation above this share of the bed is the repair phase (the unit's phase table). */
export const REPAIR_GRANULATION_PCT = 40;
/** Days to the next review when the review gives none. */
export const DEFAULT_DAYS_TO_REVIEW = 7;

export const INDOLENT_DRAFT_STEPS: readonly string[] = [
  '── INDOLENT WOUND (DRAFT: awaiting owner confirmation) ──',
  'Refresh the edge: debride the thick or rolled edge and the pale, flat granulation back to bleeding tissue',
  'Look for and correct the cause: blood supply, infection, pressure, nutrition and blood glucose',
  'Biopsy the wound if it has been static for several weeks or looks atypical',
];

export interface PhaseProtocol {
  phase: DressingPhase;
  label: string;
  description: string;
  /** Plain words (the unit's phase hint). */
  looksLike: string;
  frequency: string;
  /** Days between changes. */
  everyDays: number;
  steps: string[];
  /** Steps still awaiting the owner's confirmation. */
  draftSteps: string[];
}

const everyDaysOf = (f: string) => (/daily/i.test(f) && !/alternate/i.test(f) ? 1 : 2);

/** The protocol for one phase. */
export function phaseProtocol(phase: DressingPhase): PhaseProtocol {
  const src = phase === 'indolent' ? WOUND_PHASES.repair : WOUND_PHASES[phase];
  const label = { extension: 'Extension phase', transition: 'Transition phase', repair: 'Repair phase', indolent: 'Indolent phase' }[phase];
  const hint = ULCER_PHASE_HINT[({ extension: 'Extension', transition: 'Transition', repair: 'Repair', indolent: 'Indolent' } as const)[phase]];
  const draftSteps = phase === 'indolent' && !INDOLENT_EXTRAS_CONFIRMED ? [...INDOLENT_DRAFT_STEPS] : [];
  return {
    phase, label,
    description: phase === 'indolent' ? 'Static wound: no progress for weeks despite care' : src.description,
    looksLike: hint,
    frequency: src.dressingFrequency,
    everyDays: everyDaysOf(src.dressingFrequency),
    steps: [...src.protocol, ...(phase === 'indolent' && INDOLENT_EXTRAS_CONFIRMED ? INDOLENT_DRAFT_STEPS.map(s => s.replace(' (DRAFT: awaiting owner confirmation)', '')) : [])],
    draftSteps,
  };
}

export interface PhaseSuggestion { phase: DressingPhase; why: string }

/**
 * The phase the review's answers point to, or null when the wound bed is not
 * recorded (never assumed). The reviewer can always change it.
 *   dead tissue (slough, necrosis, eschar) with no granulation → extension
 *   granulation up to 40% → transition; over 40% → repair
 *   an edge that is not advancing or is rolled, outside extension → indolent
 */
export function suggestPhase(a: EncounterAnswers): PhaseSuggestion | null {
  const tissue = chosen(a, 'core.wound_tissue');
  const gPct = numOf(a, TISSUE_PCT_FIELDS.granulation);
  const deadPct = (numOf(a, TISSUE_PCT_FIELDS.slough) ?? 0) + (numOf(a, TISSUE_PCT_FIELDS.necrotic) ?? 0);
  const dead = tissue.some(t => t === 'slough' || t === 'necrotic' || t === 'eschar') || deadPct > 0;
  const granulation = gPct !== null ? gPct > 0 : tissue.includes('granulation');
  const edge = a['core.wound_edge'];
  if (!tissue.length && gPct === null && !deadPct) return null;
  if (dead && !granulation) return { phase: 'extension', why: 'Dead tissue (slough or necrosis) and no granulation' };
  if (edge === 'non_advancing' || edge === 'rolled') {
    return { phase: 'indolent', why: edge === 'rolled' ? 'The edge is rolled (not advancing)' : 'The edge is not advancing' };
  }
  if (gPct !== null) {
    return gPct > REPAIR_GRANULATION_PCT
      ? { phase: 'repair', why: `Granulation ${gPct}% (over ${REPAIR_GRANULATION_PCT}%)` }
      : { phase: 'transition', why: `Granulation ${gPct}% (${REPAIR_GRANULATION_PCT}% or less)` };
  }
  if (granulation && dead) return { phase: 'transition', why: 'Granulation alongside slough or necrosis' };
  if (granulation) return { phase: 'repair', why: 'Granulation with no dead tissue' };
  return null;
}

/** Days to the next review from the review's follow-up visits; the default when none is scheduled. */
export function daysToNextReview(followUp: readonly FollowUpVisit[] | undefined): number {
  const days: number[] = [];
  for (const v of followUp ?? []) {
    const s = v.schedule;
    if (!s) continue;
    if (s.kind === 'once' || s.kind === 'next') days.push(s.startDay);
    else if (s.kind === 'multi' && s.days.length) days.push(Math.min(...s.days));
    else if (s.kind === 'recall' && s.dueDay) days.push(s.dueDay);
  }
  const ok = days.filter(d => Number.isFinite(d) && d > 0);
  return ok.length ? Math.min(...ok) : DEFAULT_DAYS_TO_REVIEW;
}

/** Dressing changes in a number of days (the first change counts). */
export function changesIn(days: number, everyDays: number): number {
  if (!(days > 0)) return 0;
  return Math.ceil(days / Math.max(1, everyDays));
}

export interface MaterialSpec { id: string; name: string; unit: string; /** Units used per dressing change (owner-confirmed 27 Dec 2026). */ perChange: number }

/** The materials the unit's protocol uses (names as the unit names them). */
export const PROTOCOL_MATERIALS: readonly MaterialSpec[] = [
  { id: 'wound_clex', name: 'Wound-Clex spray', unit: 'bottle', perChange: 0.1 },
  { id: 'hera_gel', name: 'Hera wound gel', unit: 'tube', perChange: 0.2 },
  { id: 'honey_gauze', name: 'Wound-care honey gauze', unit: 'piece', perChange: 1 },
  { id: 'sterile_gauze', name: 'Sterile gauze', unit: 'pack', perChange: 1 },
  { id: 'cotton_wool', name: 'Cotton wool', unit: 'roll', perChange: 0.2 },
  { id: 'crepe_bandage', name: 'Crepe bandage', unit: 'roll', perChange: 1 },
  { id: 'sterile_gloves', name: 'Sterile gloves', unit: 'pair', perChange: 1 },
];
/** Items the reviewer may add (in the unit's protocol or formulary). */
export const OPTIONAL_MATERIALS: readonly MaterialSpec[] = [
  { id: 'stopain', name: 'Stopain spray', unit: 'bottle', perChange: 0.1 },
  { id: 'plaster', name: 'Plaster / tape', unit: 'roll', perChange: 0.1 },
  { id: 'tubular_bandage', name: 'Tubular bandage', unit: 'length', perChange: 1 },
  { id: 'coban', name: 'Coban self-adherent bandage', unit: 'roll', perChange: 1 },
];

export interface MaterialLine { id: string; name: string; unit: string; quantity: number }

export const quantityFor = (spec: MaterialSpec, changes: number) => (changes > 0 ? Math.ceil(spec.perChange * changes - 1e-9) : 0);

/** The materials to provide for a number of changes; Stopain is added when the pain score is 4/10 or more. */
export function materialsFor(changes: number, a: EncounterAnswers = {}): MaterialLine[] {
  const pain = numOf(a, 'core.pain_score');
  const specs = [...PROTOCOL_MATERIALS, ...(pain !== null && pain >= STOPAIN_PAIN_THRESHOLD ? OPTIONAL_MATERIALS.filter(m => m.id === 'stopain') : [])];
  return specs.map(s => ({ id: s.id, name: s.name, unit: s.unit, quantity: quantityFor(s, changes) }));
}

/** What is kept on the review. Approval fields are set only when the reviewer approved it. */
export interface DressingProtocolRecord {
  phase: DressingPhase;
  days: number;
  changes: number;
  materials: MaterialLine[];
  /** The steps as approved (a snapshot: the record shows what was handed over). */
  steps: string[];
  draftSteps: string[];
  approvedBy?: string;
  approvedById?: string;
  approvedAt?: string;
}

/** A fresh (unapproved) record for a phase and a number of days. */
export function draftRecord(phase: DressingPhase, days: number, a: EncounterAnswers = {}): DressingProtocolRecord {
  const p = phaseProtocol(phase);
  const changes = changesIn(days, p.everyDays);
  return { phase, days, changes, materials: materialsFor(changes, a), steps: p.steps, draftSteps: p.draftSteps };
}

export const isApproved = (r: DressingProtocolRecord | null | undefined): r is DressingProtocolRecord & { approvedAt: string } =>
  !!r && !!r.approvedAt && !!r.approvedBy;

/** Any edit drops the approval: the reviewer approves what is exported. */
export function editRecord(r: DressingProtocolRecord, patch: Partial<Pick<DressingProtocolRecord, 'materials'>>): DressingProtocolRecord {
  const { approvedAt: _a, approvedBy: _b, approvedById: _c, ...rest } = r;
  return { ...rest, ...patch };
}

/** The record approved by a reviewer. */
export function approveRecord(r: DressingProtocolRecord, by: { id?: string; name: string }, at: string): DressingProtocolRecord {
  if (!by.name.trim()) throw new Error('The approver must be named');
  if (!r.materials.length) throw new Error('List the materials to provide');
  return { ...r, approvedBy: by.name, approvedById: by.id, approvedAt: at };
}

export interface ApprovedDressingProtocol {
  phase: DressingPhase;
  phaseLabel: string;
  description: string;
  looksLike: string;
  frequency: string;
  days: number;
  changes: number;
  steps: string[];
  draftSteps: string[];
  materials: MaterialLine[];
  approvedBy: string;
  approvedAt: string;
}

/**
 * The approved dressing protocol of a review as structured data (for the
 * care plan summary and any other document), or null when none was approved.
 */
export function approvedDressingProtocol(review: { dressingProtocol?: DressingProtocolRecord | null } | null | undefined): ApprovedDressingProtocol | null {
  const r = review?.dressingProtocol;
  if (!isApproved(r)) return null;
  const p = phaseProtocol(r.phase);
  return {
    phase: r.phase, phaseLabel: p.label, description: p.description, looksLike: p.looksLike, frequency: p.frequency,
    days: r.days, changes: r.changes, steps: r.steps, draftSteps: r.draftSteps,
    materials: r.materials.filter(m => m.quantity > 0), approvedBy: r.approvedBy!, approvedAt: r.approvedAt,
  };
}
