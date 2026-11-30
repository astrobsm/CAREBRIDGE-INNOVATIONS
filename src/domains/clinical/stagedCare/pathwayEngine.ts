/**
 * Staged care: a problem's pathway, its current stage, and the gates that
 * decide when it moves on. Pure, so every rule is tested without a database.
 *
 *   ProblemPathway        stored on the problem (ClinicalProblem.pathway,
 *                         Supabase clinical_problems.pathway JSONB)
 *   start / advance / setback / session / tick / wound
 *                         every change is an event in its history; stage
 *                         changes are for a doctor (canSign) only
 *   evaluateGates         each gate of the current stage: met / not met /
 *                         not known, from the record (CRP / ESR / WBC trends,
 *                         cultures, wound state, days, age) or a doctor's tick
 *   suggestPathway        the pathway and stage the treatment history implies
 *   stagedCarePlanLines   the plan proposes the NEXT stage's actions when the
 *                         gates are met, and the gate investigations when not
 *   stagedCareTodayTasks  "Ready for definitive surgery? CRP normal ×2, wound
 *                         healed" and "staged care review due"
 *   applyPathwayReviews / initialPathways
 *                         what a SIGNED follow-up / clerking does to pathways
 *                         (a nurse's submission does nothing until approved)
 */
import { canSign, ClerkingError, type Actor } from '../clerking/lifecycle';
import type { ClinicalProblem, ProblemProgressEntry } from '../clerking/records';
import type { ComplaintEntry } from '../clerking/types';
import {
  CRP_NORMAL_BELOW, ESR_NORMAL_BELOW, WBC_RANGE, templateOf,
  type AutoCheck, type Gate, type LabKey, type StageTemplate,
} from './pathways';
export { templateOf };
import { chronological, implantsInSitu, priorKeyValues, priorSuggestionId, type PriorTreatment, type ProposedPathway } from './priorTreatment';
export { priorSuggestionId };
import { DEEP_INFECTION, OUT, approxToDate } from './vocabulary';
import { tendonStageFor } from './tendonRehab';

const DAY = 86_400_000;

// ── State ──────────────────────────────────────────────────────────────────

export type StageEventKind = 'start' | 'advance' | 'setback' | 'session' | 'tick' | 'untick' | 'wound';

export interface StageEvent {
  at: string;
  kind: StageEventKind;
  fromStageId?: string;
  toStageId?: string;
  setbackId?: string;
  gateId?: string;
  note?: string;
  by?: string;
  byName?: string;
  encounterId?: string;
}

export interface GateTick { at: string; by?: string; byName?: string }

export interface ProblemPathway {
  templateId: string;
  label: string;
  /** Stages named by the clinician (templateId 'custom'). */
  customStages?: Array<{ id: string; label: string; days?: number }>;
  /** When the pathway began (the index operation / repair). */
  startedAt: string;
  stageId: string;
  stageStartedAt: string;
  /** Gates of the CURRENT stage ticked by a doctor (cleared when the stage changes). */
  ticks?: Record<string, GateTick>;
  /** The wound as last recorded (follow-up or patient page). */
  wound?: { at: string; healed: boolean | null; sinus: boolean | null };
  history: StageEvent[];
  status: 'active' | 'completed';
}

export function stageOf(pw: ProblemPathway): StageTemplate | undefined {
  return templateOf(pw)?.stages.find(s => s.id === pw.stageId);
}

export function nextStageOf(pw: ProblemPathway): StageTemplate | undefined {
  const t = templateOf(pw);
  if (!t) return undefined;
  const i = t.stages.findIndex(s => s.id === pw.stageId);
  return i >= 0 ? t.stages[i + 1] : undefined;
}

export const daysBetween = (from: string | Date, to: string | Date) =>
  Math.max(0, Math.floor((new Date(to).getTime() - new Date(from).getTime()) / DAY));

/** Days since the current stage began. */
export const daysInStage = (pw: Pick<ProblemPathway, 'stageStartedAt'>, now: Date | string) => daysBetween(pw.stageStartedAt, now);

const fmtDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtShort = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** "FRI / PJI two-stage — Infection control (antibiotics), day 23 (typically 42–84 days)". */
export function pathwayLine(pw: ProblemPathway, now: Date | string): string {
  const t = templateOf(pw), s = stageOf(pw);
  if (!t || !s) return pw.label;
  if (pw.status === 'completed') return `${t.label} — completed`;
  const d = daysInStage(pw, now);
  const typical = s.typicalDays ? ` (typically ${s.typicalDays[0] === s.typicalDays[1] ? s.typicalDays[0] : `${s.typicalDays[0]}–${s.typicalDays[1]}`} days)` : '';
  return `${t.label} — ${s.label}, day ${d}${typical}`;
}

// ── Who may change it ──────────────────────────────────────────────────────

/** Stage changes, setbacks and gate ticks are a doctor's decision (the roles that sign clerkings). */
export const canChangeStage = (actor?: Actor | null) => canSign(actor);

function assertDoctor(actor: Actor) {
  if (!canChangeStage(actor)) throw new ClerkingError('Only a doctor who can sign clerkings may change a staged pathway. Record it in a follow-up for a doctor to approve.', 403);
}

const by = (actor: Actor) => ({ by: actor.id, byName: actor.name });

// ── Changes ────────────────────────────────────────────────────────────────

export interface StartInput {
  templateId: string;
  stageId?: string;
  /** When the pathway began (index operation / repair); defaults to now. */
  startedAt?: string;
  /** When the current stage began; defaults to startedAt. */
  stageStartedAt?: string;
  label?: string;
  customStages?: Array<{ id: string; label: string; days?: number }>;
  note?: string;
  encounterId?: string;
}

export function startPathway(input: StartInput, actor: Actor, now: string): ProblemPathway {
  assertDoctor(actor);
  const draft = { templateId: input.templateId, label: input.label ?? '', customStages: input.customStages };
  const t = templateOf(draft);
  if (!t || !t.stages.length) throw new ClerkingError('Unknown pathway', 400);
  const stage = t.stages.find(s => s.id === input.stageId) ?? t.stages[0];
  const startedAt = input.startedAt ?? now;
  return {
    templateId: t.id, label: input.label?.trim() || t.label, customStages: input.customStages,
    startedAt, stageId: stage.id, stageStartedAt: input.stageStartedAt ?? (input.stageId && input.stageId !== t.stages[0].id ? now : startedAt),
    ticks: {}, history: [{ at: now, kind: 'start', toStageId: stage.id, note: input.note, encounterId: input.encounterId, ...by(actor) }], status: 'active',
  };
}

/** Move to the next stage (the last stage completes the pathway). */
export function advanceStage(pw: ProblemPathway, opts: { note?: string; encounterId?: string }, actor: Actor, now: string): ProblemPathway {
  assertDoctor(actor);
  if (pw.status === 'completed') throw new ClerkingError('This pathway is already completed', 409);
  const next = nextStageOf(pw);
  const ev: StageEvent = { at: now, kind: 'advance', fromStageId: pw.stageId, toStageId: next?.id, note: opts.note?.trim() || undefined, encounterId: opts.encounterId, ...by(actor) };
  if (!next) return { ...pw, status: 'completed', ticks: {}, history: [...pw.history, ev] };
  return { ...pw, stageId: next.id, stageStartedAt: now, ticks: {}, history: [...pw.history, ev] };
}

/** A setback (persistent infection → repeat debridement and spacer exchange): back to the stage the setback names. */
export function recordSetback(pw: ProblemPathway, opts: { setbackId?: string; toStageId?: string; note?: string; encounterId?: string }, actor: Actor, now: string): ProblemPathway {
  assertDoctor(actor);
  const t = templateOf(pw);
  const option = t?.setbacks.find(s => s.id === opts.setbackId);
  const to = option?.toStageId ?? opts.toStageId;
  if (!t || !to || !t.stages.some(s => s.id === to)) throw new ClerkingError('Choose the setback (or the stage to return to)', 400);
  const note = [option?.label, opts.note?.trim()].filter(Boolean).join(' — ') || undefined;
  return {
    ...pw, status: 'active', stageId: to, stageStartedAt: now, ticks: {},
    history: [...pw.history, { at: now, kind: 'setback', fromStageId: pw.stageId, toStageId: to, setbackId: option?.id, note, encounterId: opts.encounterId, ...by(actor) }],
  };
}

/** A procedure within the stage that does not change it (a second excision-and-graft session, a spacer re-check). */
export function recordSession(pw: ProblemPathway, opts: { note: string; encounterId?: string }, actor: Actor, now: string): ProblemPathway {
  assertDoctor(actor);
  if (!opts.note?.trim()) throw new ClerkingError('Describe what was done', 400);
  return { ...pw, history: [...pw.history, { at: now, kind: 'session', fromStageId: pw.stageId, toStageId: pw.stageId, note: opts.note.trim(), encounterId: opts.encounterId, ...by(actor) }] };
}

/** A doctor ticks (or unticks) a gate of the current stage. */
export function tickGate(pw: ProblemPathway, gateId: string, on: boolean, actor: Actor, now: string, encounterId?: string): ProblemPathway {
  assertDoctor(actor);
  if (!stageOf(pw)?.gates.some(g => g.id === gateId)) throw new ClerkingError('Unknown gate for this stage', 400);
  const ticks = { ...(pw.ticks ?? {}) };
  if (on) ticks[gateId] = { at: now, ...by(actor) }; else delete ticks[gateId];
  return { ...pw, ticks, history: [...pw.history, { at: now, kind: on ? 'tick' : 'untick', gateId, fromStageId: pw.stageId, encounterId, ...by(actor) }] };
}

/** The wound state (anyone may record what they see; it only feeds the wound gate). */
export function recordWound(pw: ProblemPathway, wound: { healed: boolean | null; sinus: boolean | null }, at: string): ProblemPathway {
  return { ...pw, wound: { at, ...wound } };
}

// ── Gate evaluation ────────────────────────────────────────────────────────

export interface LabPoint { at: string; value: number }
export interface CultureResult { at: string; result: 'negative' | 'positive'; text?: string }

export interface GateInput {
  labs?: Partial<Record<LabKey, LabPoint[]>>;
  cultures?: CultureResult[];
  /** The patient's age in months (cleft milestones). */
  ageMonths?: number | null;
}

export interface GateResult {
  gate: Gate;
  /** true met, false not met, null not known yet. */
  met: boolean | null;
  /** The record decided it (not a tick). */
  auto: boolean;
  evidence?: string;
  ticked?: GateTick;
  /** A doctor ticked it although the automatic check did not show it met. */
  overridden?: boolean;
  optional: boolean;
}

const LAB_LABEL: Record<LabKey, { name: string; unit: string }> = {
  crp: { name: 'CRP', unit: 'mg/L' }, esr: { name: 'ESR', unit: 'mm/h' }, wbc: { name: 'WBC', unit: '×10⁹/L' }, hb: { name: 'Hb', unit: 'g/dL' },
};
/** The "normal" line for each marker (falling OR already normal counts as settled). */
const NORMAL_BELOW: Record<LabKey, number> = { crp: CRP_NORMAL_BELOW, esr: ESR_NORMAL_BELOW, wbc: WBC_RANGE.below, hb: Infinity };

const fmtVal = (n: number) => String(Math.round(n * 10) / 10);
const series = (pts: LabPoint[]) => pts.map(p => fmtVal(p.value)).join(' → ');

function pointsSince(pts: LabPoint[] | undefined, sinceIso: string): LabPoint[] {
  const since = new Date(sinceIso).getTime() - DAY; // a sample taken the day the stage began counts
  return [...(pts ?? [])].filter(p => Number.isFinite(p.value) && new Date(p.at).getTime() >= since).sort((a, b) => a.at.localeCompare(b.at));
}

function autoCheck(a: AutoCheck, pw: ProblemPathway, input: GateInput, now: string): { met: boolean | null; evidence: string } {
  switch (a.kind) {
    case 'days_in_stage': {
      const d = daysInStage(pw, now);
      return { met: d >= a.min, evidence: `Day ${d} of the stage (needs ${a.min})` };
    }
    case 'days_since_start': {
      const d = daysBetween(pw.startedAt, now);
      return { met: d >= a.min, evidence: `Day ${d} since ${fmtShort(pw.startedAt)} (week ${Math.floor(d / 7)}; needs day ${a.min})` };
    }
    case 'lab_falling': {
      const L = LAB_LABEL[a.analyte];
      const pts = pointsSince(input.labs?.[a.analyte], pw.stageStartedAt);
      const last = pts[pts.length - 1];
      if (last && last.value < NORMAL_BELOW[a.analyte]) return { met: true, evidence: `${L.name} ${series(pts.slice(-4))} ${L.unit} — normal (< ${NORMAL_BELOW[a.analyte]})` };
      if (pts.length < 2) return { met: null, evidence: `Needs 2 or more ${L.name} results since ${fmtShort(pw.stageStartedAt)} (${pts.length ? `1: ${fmtVal(pts[0].value)} ${L.unit}` : 'none yet'})` };
      const first = pts[0], prev = pts[pts.length - 2];
      const falling = last.value < first.value && last.value <= prev.value;
      return { met: falling, evidence: `${L.name} ${series(pts.slice(-4))} ${L.unit} (${fmtShort(first.at)}–${fmtShort(last.at)})${falling ? ' — falling' : ' — not falling'}` };
    }
    case 'lab_normal': {
      const L = LAB_LABEL[a.analyte];
      const pts = pointsSince(input.labs?.[a.analyte], pw.stageStartedAt);
      const gap = (a.minGapDays ?? 0) * DAY;
      const picked: LabPoint[] = [];
      for (let i = pts.length - 1; i >= 0 && picked.length < a.count; i--) {
        if (!picked.length || new Date(picked[picked.length - 1].at).getTime() - new Date(pts[i].at).getTime() >= gap) picked.push(pts[i]);
      }
      picked.reverse();
      const inRange = (v: number) => (a.below == null || v < a.below) && (a.above == null || v >= a.above);
      const shown = picked.map(p => `${fmtVal(p.value)} (${fmtShort(p.at)})`).join(', ');
      if (picked.length && !inRange(picked[picked.length - 1].value)) return { met: false, evidence: `${L.name} ${shown} ${L.unit} — latest not normal` };
      if (picked.length < a.count) return { met: null, evidence: `Needs ${a.count} ${L.name} result${a.count === 1 ? '' : 's'}${a.minGapDays ? ` ≥ ${a.minGapDays} days apart` : ''} since ${fmtShort(pw.stageStartedAt)}${picked.length ? ` (have: ${shown})` : ''}` };
      const ok = picked.every(p => inRange(p.value));
      return { met: ok, evidence: `${L.name} ${shown} ${L.unit}${ok ? ` — normal${a.count > 1 ? ` ×${a.count}` : ''}` : ' — not all normal'}` };
    }
    case 'lab_normal_or_falling': {
      const L = LAB_LABEL[a.analyte];
      const pts = pointsSince(input.labs?.[a.analyte], pw.stageStartedAt);
      const last = pts[pts.length - 1];
      if (!last) return { met: null, evidence: `No ${L.name} result since ${fmtShort(pw.stageStartedAt)}` };
      if (last.value < a.below) return { met: true, evidence: `${L.name} ${fmtVal(last.value)} ${L.unit} (${fmtShort(last.at)}) — normal` };
      if (pts.length < 2) return { met: null, evidence: `${L.name} ${fmtVal(last.value)} ${L.unit} — repeat to see the trend` };
      const falling = last.value < pts[0].value && last.value <= pts[pts.length - 2].value;
      return { met: falling, evidence: `${L.name} ${series(pts.slice(-4))} ${L.unit}${falling ? ' — falling' : ' — not falling'}` };
    }
    case 'wound_healed': {
      const w = pw.wound;
      if (!w || (w.healed == null && w.sinus == null)) return { met: null, evidence: 'Wound state not recorded yet' };
      const when = ` (${fmtShort(w.at)})`;
      if (w.sinus === true) return { met: false, evidence: `Sinus / drainage present${when}` };
      if (w.healed === false) return { met: false, evidence: `Wound not healed${when}` };
      if (w.healed === true) return { met: true, evidence: `Wound healed${w.sinus === false ? ', no sinus' : ''}${when}` };
      return { met: null, evidence: `No sinus; healing not recorded${when}` };
    }
    case 'culture_negative': {
      const cs = (input.cultures ?? []).filter(c => new Date(c.at).getTime() >= new Date(pw.stageStartedAt).getTime() - DAY).sort((x, y) => x.at.localeCompare(y.at));
      const last = cs[cs.length - 1];
      if (!last) return { met: null, evidence: 'No culture result in this stage' };
      return { met: last.result === 'negative', evidence: `Culture ${fmtShort(last.at)}: ${last.text || last.result}` };
    }
    case 'culture_reported': {
      const cs = (input.cultures ?? []).filter(c => new Date(c.at).getTime() >= new Date(pw.stageStartedAt).getTime() - DAY);
      const last = cs.sort((x, y) => x.at.localeCompare(y.at))[cs.length - 1];
      return last ? { met: true, evidence: `Culture ${fmtShort(last.at)}: ${last.text || last.result}` } : { met: null, evidence: 'No culture reported in this stage yet' };
    }
    case 'age_months': {
      const m = input.ageMonths;
      if (m == null || !Number.isFinite(m)) return { met: null, evidence: 'Age not recorded' };
      return { met: m >= a.min, evidence: `${Math.floor(m)} months old (milestone ${a.min} months)` };
    }
    default: return { met: null, evidence: '' };
  }
}

/** Every gate of the current stage, checked against the record and the doctor's ticks. */
export function evaluateGates(pw: ProblemPathway, input: GateInput, now: string): GateResult[] {
  const s = stageOf(pw);
  if (!s || pw.status === 'completed') return [];
  return s.gates.map(gate => {
    const ticked = pw.ticks?.[gate.id];
    const optional = !!gate.optional;
    if (!gate.auto) return { gate, met: ticked ? true : null, auto: false, ticked, optional, evidence: ticked ? `Confirmed by ${ticked.byName || 'a doctor'} ${fmtShort(ticked.at)}` : undefined };
    const r = autoCheck(gate.auto, pw, input, now);
    if (ticked && r.met !== true) return { gate, met: true, auto: false, ticked, overridden: r.met === false, optional, evidence: `${r.evidence} — confirmed by ${ticked.byName || 'a doctor'} ${fmtShort(ticked.at)}` };
    return { gate, met: r.met, auto: true, ticked, optional, evidence: r.evidence };
  });
}

export interface Readiness {
  ready: boolean;
  required: number;
  requiredMet: number;
  unmet: GateResult[];
  /** Short phrases of what is met ("CRP normal ×2", "wound healed"). */
  metPhrases: string[];
}

const SHORT: Record<string, string> = { crp_normal_x2: 'CRP normal ×2', crp_falling: 'CRP falling', esr_ok: 'ESR settled', esr_falling: 'ESR falling', wound_healed: 'wound healed', abx_course: 'antibiotic course done', wbc_normal: 'WBC normal' };

export function readiness(results: GateResult[]): Readiness {
  const req = results.filter(r => !r.optional);
  const unmet = req.filter(r => r.met !== true);
  return {
    ready: req.length > 0 && unmet.length === 0, required: req.length, requiredMet: req.length - unmet.length, unmet,
    metPhrases: results.filter(r => r.met === true).map(r => SHORT[r.gate.id] ?? r.gate.label.charAt(0).toLowerCase() + r.gate.label.slice(1)),
  };
}

// ── What the treatment history implies ─────────────────────────────────────

export interface PathwaySuggestion extends ProposedPathway { reason: string }

const FLEXOR_RE = /\b(flexor|fdp|fds|fpl)\b/i, EXTENSOR_RE = /\b(extensor|mallet|central slip|epl)\b/i;
const isoOf = (d?: Date | null) => (d ? new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10) + 'T12:00:00.000Z' : undefined);

/** The pathway and stage a consultant would put this history on, or null when none fits. */
export function suggestPathway(pt: PriorTreatment | undefined | null, complaintId: string | undefined, now: Date): PathwaySuggestion | null {
  const complaint = complaintId ?? '';
  const outcomes = new Set(priorKeyValues([pt], 'outcome'));
  const inSitu = pt ? implantsInSitu(pt) : [];
  const kinds = new Set(priorKeyValues([pt], 'procedure_kind'));
  const steps = chronological(pt?.interventions ?? []);
  const latestWith = (pred: (x: (typeof steps)[number]) => boolean) => [...steps].reverse().find(pred);
  const deep = DEEP_INFECTION.some(o => outcomes.has(o));

  const spacer = inSitu.find(i => i.label === 'Antibiotic-loaded cement spacer' || i.label === 'Antibiotic beads');
  if (spacer) return { templateId: 'fri_pji_two_stage', stageId: 'antibiotics', stageStartedAt: isoOf(approxToDate(spacer.placedBy.date)), reason: 'Antibiotic-loaded spacer / beads in situ after removal of infected implants' };
  if (deep && (priorKeyValues([pt], 'implant_ever').length || outcomes.has(OUT.pji) || outcomes.has(OUT.fri))) {
    return { templateId: 'fri_pji_two_stage', stageId: 'debridement_spacer', reason: 'Deep / implant-related infection after fixation or arthroplasty' };
  }
  if (outcomes.has(OUT.failedFixation) || outcomes.has(OUT.nonunion)) return { templateId: 'nonunion_revision', stageId: 'assessment', reason: 'Failed fixation / nonunion: exclude infection, then revise' };
  if (outcomes.has(OUT.malunion)) return { templateId: 'malunion_correction', stageId: 'assessment', reason: 'Malunion after previous treatment' };

  const rod = inSitu.find(i => i.label === 'Tendon spacer (Hunter rod)');
  if (rod) return { templateId: 'two_stage_flexor', stageId: 'stage1_rod', stageStartedAt: isoOf(approxToDate(rod.placedBy.date)), reason: 'Hunter rod in situ (stage 1 done)' };
  const expander = inSitu.find(i => i.label === 'Tissue expander');
  if (expander) return { templateId: 'tissue_expansion', stageId: 'inflation', stageStartedAt: isoOf(approxToDate(expander.placedBy.date)), reason: 'Tissue expander in situ' };

  if (kinds.has('Tendon repair') && !outcomes.has(OUT.rerupture)) {
    const repair = latestWith(x => /tendon|fdp|fds|fpl|mallet|central slip/i.test(x.procedure ?? ''));
    const kind = EXTENSOR_RE.test(repair?.procedure ?? '') && !FLEXOR_RE.test(repair?.procedure ?? '') ? 'extensor' : 'flexor';
    const date = approxToDate(repair?.date);
    const stage = date ? tendonStageFor(kind, date, now).stageId : kind === 'flexor' ? 'w0_3' : 'protect';
    return { templateId: kind === 'flexor' ? 'flexor_tendon_rehab' : 'extensor_tendon_rehab', stageId: stage, stageStartedAt: isoOf(date), reason: `${kind === 'flexor' ? 'Flexor' : 'Extensor'} tendon repair${date ? ` on ${fmtDay(date.toISOString())}` : ''}` };
  }
  // Specialty audit batch 3: the burn-scar complaint is not an acute burn; the hot diabetic foot joins the diabetic foot pathway.
  if (/burn/.test(complaint) && !/contracture|scar/.test(complaint)) return { templateId: 'burns_excision_grafting', stageId: kinds.has('Skin graft') ? 'closure' : 'excision', reason: 'Burn treated before presentation' };
  if (complaint === 'foot_ulcer' || complaint === 'hot_diabetic_foot' || /diabet/i.test(pt?.condition ?? '')) return { templateId: 'diabetic_foot_staged', stageId: 'serial_debridement', reason: 'Diabetic foot treated before presentation' };
  if (complaint === 'cleft_lip_palate' || kinds.has('Cleft repair')) {
    const palate = steps.some(x => /palat/i.test(x.procedure ?? '')), lip = steps.some(x => /lip|cheilo/i.test(x.procedure ?? ''));
    return { templateId: 'cleft_staged', stageId: palate ? 'palate_repair' : lip ? 'lip_repair' : 'neonatal', reason: palate ? 'Palate already repaired' : lip ? 'Lip already repaired' : 'Cleft not yet repaired' };
  }
  // Specialty audit batch 2: clubfoot (Ponseti) and chronic osteomyelitis treated before presentation.
  if (complaint === 'clubfoot') {
    const tenotomy = steps.some(x => /tenotomy/i.test(x.procedure ?? ''));
    return { templateId: 'clubfoot_ponseti', stageId: tenotomy ? 'brace_fulltime' : 'casting', reason: tenotomy ? 'Tenotomy already done: bracing' : 'Clubfoot: Ponseti casting' };
  }
  if (complaint === 'chronic_bone_sinus') return { templateId: 'chronic_osteomyelitis_staged', stageId: 'assessment', reason: 'Chronic osteomyelitis treated before presentation: stage and optimise, then sequestrectomy' };
  if (outcomes.has(OUT.graftLoss) || outcomes.has(OUT.dehiscence) || priorKeyValues([pt], 'type').includes('Dressings / NPWT') || kinds.has('Debridement')) {
    return { templateId: 'npwt_to_closure', stageId: outcomes.has(OUT.graftLoss) ? 'npwt' : 'debridement', reason: 'Open wound treated before presentation: prepare the bed, then close' };
  }
  return null;
}

// ── Follow-up reviews and signing ──────────────────────────────────────────

/** One problem's pathway as reviewed in a follow-up (FollowUpData.pathways): proposals until the follow-up is signed. */
export interface PathwayReview {
  problemId: string;
  label: string;
  /** The pathway as it stood when the visit was opened (absent: none yet). */
  templateId?: string;
  stageId?: string;
  /** Gates ticked at this visit (gate id → ticked). */
  ticks?: Record<string, boolean>;
  wound?: { healed?: 'Healed' | 'Not healed'; sinus?: 'Yes' | 'No' };
  action?: {
    kind: 'start' | 'advance' | 'setback' | 'session';
    templateId?: string;
    stageId?: string;
    setbackId?: string;
    note?: string;
    startedAt?: string;
    customStages?: Array<{ id: string; label: string; days?: number }>;
    customLabel?: string;
  };
  /** What the gates showed when the visit was recorded (for the note). */
  snapshot?: { ready: boolean; met: string[]; unmet: string[]; evidence: string[] };
}

const woundOf = (w?: PathwayReview['wound']) => (w && (w.healed || w.sinus)
  ? { healed: w.healed ? w.healed === 'Healed' : null, sinus: w.sinus ? w.sinus === 'Yes' : null } : null);

function stageLabel(pw: ProblemPathway, id?: string) {
  return templateOf(pw)?.stages.find(s => s.id === id)?.label ?? id ?? '';
}

/**
 * The pathway as it would be with this visit's proposals (wound state, gate
 * ticks), for showing the gates in the follow-up before it is signed. Not a
 * change: nothing is stored from it.
 */
export function previewPathway(pw: ProblemPathway, r: Pick<PathwayReview, 'wound' | 'ticks' | 'stageId'>, now: string): ProblemPathway {
  let p = pw;
  const w = woundOf(r.wound);
  if (w) p = recordWound(p, w, now);
  if (r.ticks && r.stageId === p.stageId) {
    const ticks = { ...(p.ticks ?? {}) };
    for (const [g, on] of Object.entries(r.ticks)) { if (on) ticks[g] = ticks[g] ?? { at: now, byName: 'proposed at this visit' }; else delete ticks[g]; }
    p = { ...p, ticks };
  }
  return p;
}

/** The gates of a reviewed pathway, with this visit's proposals, and the snapshot the note keeps. */
export function reviewEvaluation(pw: ProblemPathway, r: PathwayReview, input: GateInput, now: string): { results: GateResult[]; readiness: Readiness; snapshot: NonNullable<PathwayReview['snapshot']> } {
  const results = evaluateGates(previewPathway(pw, r, now), input, now);
  const rd = readiness(results);
  return {
    results, readiness: rd,
    snapshot: { ready: rd.ready, met: rd.metPhrases, unmet: rd.unmet.map(u => u.gate.label), evidence: results.filter(x => x.auto && x.evidence).map(x => x.evidence!) },
  };
}

/**
 * What the plan should see from a follow-up's pathway reviews: the stage the
 * patient will be in, and whether its gates are met. A proposed advance means
 * the doctor judged the gates met (the plan proposes the next stage); a
 * proposed setback puts the plan at the stage it returns to; a proposed start,
 * at its first stage, not yet evaluated.
 */
export function followUpPlanInputs(problems: Array<Pick<ClinicalProblem, 'id' | 'label' | 'pathway'>>, reviews: PathwayReview[] | undefined, input: GateInput, now: string): StagedCarePlanInput[] {
  const out: StagedCarePlanInput[] = [];
  for (const r of reviews ?? []) {
    const p = problems.find(x => String(x.id) === String(r.problemId));
    const pw = p?.pathway as ProblemPathway | undefined;
    const a = r.action;
    if (!pw) {
      if (a?.kind === 'start' && a.templateId) out.push({ problemLabel: r.label, templateId: a.templateId, stageId: a.stageId ?? templateOf({ templateId: a.templateId, label: a.customLabel, customStages: a.customStages })?.stages[0]?.id ?? '', customStages: a.customStages, customLabel: a.customLabel });
      continue;
    }
    if (pw.status !== 'active') continue;
    const base = { problemLabel: r.label, templateId: pw.templateId, customStages: pw.customStages, customLabel: pw.label };
    if (a?.kind === 'setback') {
      const to = templateOf(pw)?.setbacks.find(s => s.id === a.setbackId)?.toStageId ?? a.stageId;
      if (to) { out.push({ ...base, stageId: to, ready: false }); continue; }
    }
    const ev = reviewEvaluation(pw, r, input, now);
    out.push({ ...base, stageId: pw.stageId, ready: a?.kind === 'advance' ? true : ev.readiness.ready, met: ev.snapshot.met, unmet: ev.snapshot.unmet });
  }
  return out;
}

/** The progress-log line of a stage event. */
export function eventText(pw: ProblemPathway, e: StageEvent): string {
  const t = templateOf(pw);
  switch (e.kind) {
    case 'start': return `Staged care started: ${t?.label ?? pw.label} — ${stageLabel(pw, e.toStageId)}`;
    case 'advance': return e.toStageId ? `Stage advanced: ${stageLabel(pw, e.fromStageId)} → ${stageLabel(pw, e.toStageId)}` : `Staged care completed: ${stageLabel(pw, e.fromStageId)} done`;
    case 'setback': return `Setback: back to ${stageLabel(pw, e.toStageId)}`;
    case 'session': return `Staged care — ${stageLabel(pw, e.fromStageId)}: ${e.note ?? 'procedure recorded'}`;
    case 'tick': return `Gate confirmed: ${t?.stages.find(s => s.id === e.fromStageId)?.gates.find(g => g.id === e.gateId)?.label ?? e.gateId}`;
    case 'untick': return `Gate unconfirmed: ${e.gateId}`;
    default: return 'Staged care updated';
  }
}

/**
 * What a SIGNED follow-up does to the pathways it reviewed: the wound state,
 * the gates ticked, then the action (start / advance / setback / session),
 * all in the signer's name. Returns the changed problems and one progress
 * entry per stage change (deterministic ids: signing twice writes once).
 * A review whose problem is not this patient's, or is withdrawn, is ignored.
 */
export function applyPathwayReviews(
  enc: { id: string; patientId: string; hospitalId?: string; reviews?: PathwayReview[] },
  problems: ClinicalProblem[],
  signer: Actor,
  now: string,
): { problems: ClinicalProblem[]; entries: ProblemProgressEntry[] } {
  if (!enc.reviews?.length) return { problems: [], entries: [] };
  assertDoctor(signer);
  const byId = new Map(problems.map(p => [String(p.id), p]));
  const outP: ClinicalProblem[] = [], outE: ProblemProgressEntry[] = [];
  for (const r of enc.reviews) {
    const p = byId.get(String(r.problemId));
    if (!p || p.patientId !== enc.patientId || p.status === 'withdrawn') continue;
    let pw = p.pathway as ProblemPathway | undefined;
    const before = pw?.history.length ?? 0;
    // Idempotent: an encounter that already changed this pathway does not change it again.
    const already = !!pw?.history.some(e => e.encounterId === enc.id && ['start', 'advance', 'setback', 'session'].includes(e.kind));
    const a = already ? undefined : r.action;
    if (a?.kind === 'start' && a.templateId && !pw) {
      pw = startPathway({ templateId: a.templateId, stageId: a.stageId, startedAt: a.startedAt, label: a.customLabel, customStages: a.customStages, note: a.note, encounterId: enc.id }, signer, now);
    }
    if (!pw) continue;
    const w = woundOf(r.wound);
    if (w) pw = recordWound(pw, w, now);
    // Ticks recorded against the stage the visit saw; they do not carry into a new stage.
    if (r.stageId === pw.stageId) {
      for (const [gateId, on] of Object.entries(r.ticks ?? {})) {
        const has = !!pw.ticks?.[gateId];
        if (on !== has && stageOf(pw)?.gates.some(g => g.id === gateId)) pw = tickGate(pw, gateId, on, signer, now, enc.id);
      }
    }
    if (a?.kind === 'advance' && r.stageId === pw.stageId) pw = advanceStage(pw, { note: a.note, encounterId: enc.id }, signer, now);
    else if (a?.kind === 'setback') pw = recordSetback(pw, { setbackId: a.setbackId, toStageId: a.stageId, note: a.note, encounterId: enc.id }, signer, now);
    else if (a?.kind === 'session' && a.note?.trim()) pw = recordSession(pw, { note: a.note, encounterId: enc.id }, signer, now);
    const fresh = pw.history.slice(before).filter(e => ['start', 'advance', 'setback', 'session'].includes(e.kind));
    const changed = pw !== p.pathway;
    if (!changed) continue;
    outP.push({ ...p, pathway: pw, updatedAt: now });
    fresh.forEach((e, i) => outE.push({
      id: `${enc.id}|pathway|${p.id}|${i}`, patientId: enc.patientId, hospitalId: enc.hospitalId || p.hospitalId, problemId: p.id, encounterId: enc.id,
      at: now, kind: 'intervention', intervention: eventText(pw!, e), note: e.note && e.kind !== 'session' ? e.note : undefined,
      authorId: signer.id, authorName: signer.name, authorRole: signer.role ? String(signer.role) : undefined, createdAt: now, updatedAt: now,
    }));
  }
  return { problems: outP, entries: outE };
}

/**
 * What a SIGNED initial clerking does: each problem accepted from a
 * complaint's treatment-history suggestion starts the pathway proposed on
 * that complaint (once; a problem that already has one is left alone).
 */
export function initialPathways(
  enc: { id: string; patientId: string; hospitalId?: string; complaints: ComplaintEntry[] },
  problems: ClinicalProblem[],
  signer: Actor,
  now: string,
): { problems: ClinicalProblem[]; entries: ProblemProgressEntry[] } {
  const outP: ClinicalProblem[] = [], outE: ProblemProgressEntry[] = [];
  if (!canChangeStage(signer)) return { problems: outP, entries: outE };
  for (const c of enc.complaints) {
    const prop = c.priorTreatment?.pathway;
    if (!prop?.templateId) continue;
    const p = problems.find(x => x.encounterId === enc.id && x.suggestionId === priorSuggestionId(c.uid) && x.status !== 'withdrawn');
    if (!p || p.pathway) continue;
    const pw = startPathway({
      templateId: prop.templateId, stageId: prop.stageId, startedAt: prop.stageStartedAt, stageStartedAt: prop.stageStartedAt, customStages: prop.customStages,
      encounterId: enc.id, note: 'From the treatment history in the initial clerking',
    }, signer, now);
    outP.push({ ...p, pathway: pw, updatedAt: now });
    outE.push({
      id: `${enc.id}|pathway|${p.id}|0`, patientId: enc.patientId, hospitalId: enc.hospitalId || p.hospitalId, problemId: p.id, encounterId: enc.id,
      at: now, kind: 'intervention', intervention: eventText(pw, pw.history[0]), authorId: signer.id, authorName: signer.name,
      authorRole: signer.role ? String(signer.role) : undefined, createdAt: now, updatedAt: now,
    });
  }
  return { problems: outP, entries: outE };
}

// ── Plan proposals ─────────────────────────────────────────────────────────

/** A pathway as the plan sees it (ClerkingData.stagedCare, set by the follow-up form). */
export interface StagedCarePlanInput {
  problemLabel: string;
  templateId: string;
  stageId: string;
  customStages?: Array<{ id: string; label: string; days?: number }>;
  customLabel?: string;
  /** Gates met (from evaluateGates); undefined when not evaluated (initial clerking). */
  ready?: boolean;
  unmet?: string[];
  met?: string[];
}

export interface StagedPlanLine {
  id: string;
  section: 'problems' | 'investigations' | 'procedures' | 'monitoring' | 'follow_up';
  text: string;
  why?: string;
  urgency?: 'urgent' | 'soon' | 'routine';
  test?: { id: string; analytes?: string[] };
  followUp?: { when: string; purpose: string; days?: number };
  sourceLabel: string;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);

/**
 * The plan's staged-care lines: when the current stage's gates are met, the
 * NEXT stage's actions and its investigations; otherwise the gate
 * investigations (CRP, ESR, FBC, aspiration…) and a review at the stage's
 * interval. Every line names the pathway as its source.
 */
export function stagedCarePlanLines(inputs: StagedCarePlanInput[]): StagedPlanLine[] {
  const out: StagedPlanLine[] = [];
  for (const x of inputs) {
    const t = templateOf({ templateId: x.templateId, label: x.customLabel ?? '', customStages: x.customStages });
    const i = t?.stages.findIndex(s => s.id === x.stageId) ?? -1;
    if (!t || i < 0) continue;
    const stage = t.stages[i], next = t.stages[i + 1];
    const key = `${slug(t.id)}_${slug(x.problemLabel)}`;
    const src = `${t.label} pathway`;
    out.push({ id: `pr:staged_${key}`, section: 'problems', text: `${x.problemLabel} — staged care: ${stage.label}${x.ready && next ? ` (gates met: ready for ${next.label})` : ''}`, sourceLabel: src });
    if (x.ready && next) {
      next.actions.forEach((a, j) => out.push({ id: `proc:staged_${key}_${next.id}_${j}`, section: 'procedures', text: a, why: `Gates of "${stage.label}" met${x.met?.length ? `: ${x.met.join(', ')}` : ''}`, urgency: 'soon', sourceLabel: src }));
      for (const inv of next.investigations ?? []) out.push({ id: `inv:staged_${key}_${inv.id}`, section: 'investigations', text: inv.text, why: inv.why, test: { id: inv.testId, analytes: inv.analytes }, sourceLabel: src });
      if (next.reviewEveryDays) out.push({ id: `fu:staged_${key}`, section: 'follow_up', text: `In ${next.reviewEveryDays} days: review — ${next.label}`, followUp: { when: `In ${next.reviewEveryDays} days`, purpose: `Staged care review: ${next.label}`, days: next.reviewEveryDays }, sourceLabel: src });
    } else {
      for (const inv of stage.investigations ?? []) out.push({ id: `inv:staged_${key}_${inv.id}`, section: 'investigations', text: inv.text, why: `Gate of "${stage.label}": ${inv.why}`, test: { id: inv.testId, analytes: inv.analytes }, sourceLabel: src });
      if (x.unmet?.length) out.push({ id: `mon:staged_${key}`, section: 'monitoring', text: `Before moving on from "${stage.label}": ${x.unmet.join('; ')}`, sourceLabel: src });
      if (stage.reviewEveryDays) out.push({ id: `fu:staged_${key}`, section: 'follow_up', text: `In ${stage.reviewEveryDays} days: staged care review — ${stage.label}`, followUp: { when: `In ${stage.reviewEveryDays} days`, purpose: `Staged care review: ${stage.label}`, days: stage.reviewEveryDays }, sourceLabel: src });
    }
  }
  return out;
}

/** Plan inputs from the complaints' proposed pathways (the initial clerking, before any problem exists). */
export function plannedFromComplaints(complaints: ComplaintEntry[]): StagedCarePlanInput[] {
  return complaints.filter(c => c.priorTreatment?.pathway?.templateId).map(c => ({
    problemLabel: c.label, templateId: c.priorTreatment!.pathway!.templateId, stageId: c.priorTreatment!.pathway!.stageId, customStages: c.priorTreatment!.pathway!.customStages,
  }));
}

// ── Today ──────────────────────────────────────────────────────────────────

export interface StagedTask {
  key: string;
  source: 'staged_care';
  title: string;
  patientId: string;
  why: string;
  dueDay: string;
  href: string;
}

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Today tasks for doctors: a pathway whose gates appear met ("Ready for
 * Stage 2: definitive reconstruction? CRP normal ×2, wound healed"), and a
 * stage review that is due (the stage's review interval since the stage began,
 * the last pathway event or the problem's last review, whichever is latest).
 */
export function stagedCareTodayTasks(input: {
  problems: Array<Pick<ClinicalProblem, 'id' | 'patientId' | 'label' | 'status' | 'pathway' | 'lastReview'>>;
  gateInput: (patientId: string) => GateInput;
  today: string;
  now: Date;
}): StagedTask[] {
  const out: StagedTask[] = [];
  const nowIso = input.now.toISOString();
  for (const p of input.problems) {
    const pw = p.pathway as ProblemPathway | undefined;
    if (!pw || pw.status !== 'active' || ['resolved', 'ruled_out', 'withdrawn'].includes(p.status)) continue;
    const stage = stageOf(pw);
    if (!stage) continue;
    const href = `/patients/${encodeURIComponent(p.patientId)}?tab=visits`;
    const r = readiness(evaluateGates(pw, input.gateInput(p.patientId), nowIso));
    const next = nextStageOf(pw);
    if (r.ready) {
      out.push({
        key: `staged-ready:${p.id}:${pw.stageId}`, source: 'staged_care', patientId: p.patientId, dueDay: input.today, href,
        title: next ? `Ready for ${next.label}?` : `${stage.label}: complete the pathway?`,
        why: `${r.metPhrases.slice(0, 3).join(', ')} · ${p.label}`,
      });
      continue;
    }
    if (!stage.reviewEveryDays) continue;
    const last = [pw.stageStartedAt, p.lastReview?.at, ...pw.history.map(e => e.at)].filter((x): x is string => !!x).sort().pop()!;
    const due = new Date(new Date(last).getTime() + stage.reviewEveryDays * DAY);
    const dueDay = dayKey(due);
    if (dueDay > input.today) continue;
    out.push({
      key: `staged-review:${p.id}:${pw.stageId}`, source: 'staged_care', patientId: p.patientId, dueDay, href,
      title: `Staged care review due — ${stage.label}`,
      why: `Day ${daysInStage(pw, nowIso)} of the stage · ${r.requiredMet}/${r.required} gates met · ${p.label}`,
    });
  }
  return out;
}
