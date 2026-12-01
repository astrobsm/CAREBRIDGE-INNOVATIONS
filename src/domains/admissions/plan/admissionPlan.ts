/**
 * The admission plan review ("admission reconciliation"). Pure.
 *
 * When a patient is admitted the app drafts ONE treatment plan for that
 * admission, holding everything current about the patient as items for the
 * admitting doctor to Continue, Modify or Stop:
 *
 *   - every current medicine line (medications/lines.ts patientLines().active;
 *     withdrawn / completed / superseded lines are history and left out; a
 *     held line is marked);
 *   - orders of the patient's other ACTIVE treatment plans (dressings, wound
 *     care, nutrition, monitoring, activity, procedures);
 *   - the latest approved clerking management plan (last 30 days): its
 *     medicine, nutrition, procedure, monitoring, counselling and referral
 *     lines (a medicine already running on a prescription is not repeated);
 *   - accepted clerking treatments and investigations still open
 *     (clinicalPlanItems), lab requests and investigations not yet resulted;
 *   - staged-care pathways with their current stage and the next step;
 *   - running IV infusions and the doctor's fluid target / restriction;
 *   - the active nutrition plan, NPWT dressing changes, consumable requests
 *     still to be dispensed.
 * Allergies and drug reactions, active problems and implants in situ are a
 * header for the doctor, not orders.
 *
 * The draft is a TreatmentPlan with status 'pending_review' and
 * admissionReview set; approval needs a decision on every item and makes it
 * 'active' with the approved orders. Medicines are never changed here: the
 * service stops them through the medication withdrawal path and changes a
 * dose through the existing change-dose path (withdraw "Dose changed" + a new
 * prescription), so the chart, the MAR and the pharmacy stay the one record.
 */
import type {
  Admission, Investigation, LabRequest, Patient, Prescription, TreatmentOrder, TreatmentPlan,
} from '../../../types';
import type { AdverseEvent } from '../../riskScores/records';
import type { ClinicalPlanItem, ClinicalProblem } from '../../clinical/clerking/records';
import type { ClerkingPlanRecord } from '../../clinical/clerkingPlan/records';
import type { PlanSection } from '../../clinical/clerkingPlan/types';
import type { FluidBalanceEntry } from '../../fluids/types';
import type { ConsumableRequest } from '../../consumables/types';
import type { ImplantEntry } from '../../clinical/stagedCare/implants';
import type { NutritionPlan } from '../../nutrition/types';
import type { NPWTSession } from '../../npwt/types';
import type { TodayTask } from '../../dashboard/todayAgenda';
import { lineText, normName, patientLines } from '../../medications/lines';
import { heldText } from '../../medications/withdrawal';
import { reactionBanner, relatedReactionWarnings } from '../../medications/reactionAlerts';
import { nextStageOf, pathwayLine } from '../../clinical/stagedCare/pathwayEngine';
import { implantsSummary } from '../../clinical/stagedCare/implants';
import { currentTarget, runningInfusions } from '../../fluids/chart';
import { entryLabel } from '../../fluids/vocab';

const DAY_MS = 86_400_000;
/** A clerking plan, fluid target or NPWT change older than this is not "current". */
export const RECENT_DAYS = 30;
export const FLUID_TARGET_DAYS = 7;

/** The reason a medicine is withdrawn with when the admitting doctor stops it. */
export const STOPPED_ON_ADMISSION = 'Stopped on admission review';

export type OrderCategory = TreatmentOrder['category'];
export type ReviewSource =
  | 'prescription' | 'treatment_plan' | 'clerking_plan' | 'plan_item' | 'lab_request' | 'investigation'
  | 'staged_care' | 'fluids' | 'nutrition' | 'npwt' | 'consumables' | 'added';
export type ReviewGroup = 'medicines' | 'care' | 'investigations' | 'pathways' | 'fluids' | 'supplies';

export const GROUP_LABEL: Record<ReviewGroup, string> = {
  medicines: 'Medicines',
  care: 'Care orders (dressings, wound care, nutrition, monitoring, activity)',
  investigations: 'Investigations awaiting results',
  pathways: 'Staged care pathways',
  fluids: 'IV fluids and fluid targets',
  supplies: 'Consumables still to be dispensed',
};
export const GROUP_ORDER: ReviewGroup[] = ['medicines', 'care', 'fluids', 'pathways', 'investigations', 'supplies'];

export interface ReviewItem {
  /** Stable: `${source}:${source id}`, so a refresh never duplicates. */
  id: string;
  source: ReviewSource;
  group: ReviewGroup;
  category: OrderCategory;
  title: string;
  /** "1 g · intravenous · 12 hourly · for 5 days". */
  detail?: string;
  /** Where it came from: "Prescription 28 Nov 2026 · Dr Okafor". */
  sourceLabel: string;
  /** On hold, dispensing, days left, reaction warnings. */
  flags?: string[];
  /** A warning from the allergies / reactions (same drug or same class). */
  warning?: boolean;
  frequency?: string;
  duration?: string;
  /** A medicine planned but not on a current prescription: what to prefill the prescription with. */
  rxDraft?: { name: string; dosage?: string; route?: string; frequency?: string; duration?: string; instructions?: string };
  /** The record behind it: prescription + line, plan + order, row id. */
  ref?: { id: string; lineRef?: string; orderId?: string };
  /** The source stopped being current after the draft was built (withdrawn, done or resulted elsewhere): no decision needed. */
  endedNote?: string;
}

export type DecisionKind = 'continue' | 'modify' | 'stop';

export interface ReviewDecision {
  itemId: string;
  decision: DecisionKind;
  /** Modify: the order as it now reads. */
  newText?: string;
  /** The reason / comment. */
  note?: string;
  /** What was done to the source record ("Withdrawn on the medication chart"). */
  effect?: string;
  /** Modify of a medicine: the new prescription. */
  newPrescriptionId?: string;
  at: string;
  byId: string;
  byName?: string;
}

export interface AdmissionReview {
  version: 1;
  admissionId: string;
  admissionNumber?: string;
  builtAt: string;
  builtById?: string;
  /** Allergies and drug reactions (header, not orders). */
  warnings: string[];
  /** Active clinical problems (header). */
  problems: string[];
  /** Implants in situ (header). */
  implants: string[];
  items: ReviewItem[];
  decisions: ReviewDecision[];
  state: 'pending_review' | 'approved';
  lastSavedAt?: string;
  lastSavedByName?: string;
  approvedAt?: string;
  approvedById?: string;
  approvedByName?: string;
  approvedByRole?: string;
}

/** A TreatmentPlan that is an admission plan. */
export type AdmissionPlan = TreatmentPlan & { admissionReview: AdmissionReview };

export class AdmissionPlanError extends Error {}

// ── Formatting ─────────────────────────────────────────────────────────────

const toDate = (v: unknown): Date | null => {
  if (v == null || v === '') return null;
  const d = v instanceof Date ? v : new Date(v as string | number);
  return Number.isNaN(d.getTime()) ? null : d;
};
export const fmtDay = (v: unknown) => {
  const d = toDate(v);
  return d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
};
const join = (parts: Array<string | undefined | null | false>, sep = ' · ') => parts.filter(Boolean).join(sep);

/** "Admission plan — 1 Dec 2026". */
export const admissionPlanTitle = (admissionDate: unknown) => `Admission plan — ${fmtDay(admissionDate) || fmtDay(new Date())}`;

// ── Sources → items ────────────────────────────────────────────────────────

export interface ReviewSources {
  patient?: Pick<Patient, 'allergies'> | null;
  admission: Pick<Admission, 'id' | 'patientId' | 'admissionNumber' | 'admissionDate'> & Partial<Pick<Admission, 'allergies'>>;
  prescriptions?: Prescription[];
  adverseEvents?: AdverseEvent[];
  problems?: ClinicalProblem[];
  planItems?: ClinicalPlanItem[];
  implants?: ImplantEntry[];
  labRequests?: LabRequest[];
  investigations?: Investigation[];
  /** The patient's treatment plans (this admission's own plan and other admission plans are skipped). */
  treatmentPlans?: TreatmentPlan[];
  fluidEntries?: FluidBalanceEntry[];
  consumableRequests?: ConsumableRequest[];
  clerkingPlans?: ClerkingPlanRecord[];
  nutritionPlans?: NutritionPlan[];
  npwtSessions?: NPWTSession[];
  /** User id → name, for "Prescription … · Dr X". */
  nameOf?: (id: string) => string | undefined;
}

export interface BuiltReview {
  warnings: string[];
  problems: string[];
  implants: string[];
  items: ReviewItem[];
}

const CLOSED_PROBLEM = new Set(['resolved', 'ruled_out', 'withdrawn']);
const OPEN_PLAN_ITEM = new Set(['pending', 'in_progress']);
const OPEN_LAB = new Set(['pending', 'collected', 'processing']);
const OPEN_INVESTIGATION = new Set(['requested', 'sample_collected', 'processing']);
const OPEN_CONSUMABLE = new Set(['pending', 'partially_dispensed']);
const CARE_CATEGORIES = new Set<OrderCategory>(['dressing', 'procedure', 'nutrition', 'activity', 'monitoring', 'other', 'medication']);

const SECTION_CATEGORY: Partial<Record<PlanSection, OrderCategory>> = {
  medications: 'medication', nutrition: 'nutrition', procedures: 'procedure', monitoring: 'monitoring', counselling: 'other', referrals: 'other',
};

const ORDER_GROUP = (c: OrderCategory): ReviewGroup => (c === 'medication' ? 'medicines' : 'care');

const isAdmissionPlan = (p: Pick<TreatmentPlan, 'relatedEntityType'> & { admissionReview?: unknown }) =>
  !!p.admissionReview || p.relatedEntityType === 'admission';

/** Allergies (patient + admission form) and drug reactions, for the header and the per-medicine warnings. */
function allergiesOf(s: ReviewSources): string[] {
  const all = [...(s.patient?.allergies ?? []), ...(s.admission.allergies ?? [])].map(a => String(a ?? '').trim()).filter(Boolean);
  const seen = new Set<string>();
  return all.filter(a => (seen.has(a.toLowerCase()) ? false : (seen.add(a.toLowerCase()), true)));
}

/** Everything current about the patient, as review items. */
export function buildReviewItems(s: ReviewSources, now: Date): BuiltReview {
  const allergies = allergiesOf(s);
  const events = s.adverseEvents ?? [];
  const warnings = reactionBanner({ allergies }, events).alerts.map(a => a.text);
  const problemsOpen = (s.problems ?? []).filter(p => !CLOSED_PROBLEM.has(p.status));
  const problems = problemsOpen.map(p => join([p.label, p.status !== 'active' && p.status], ' — '));
  const implants = implantsSummary(s.implants ?? []);
  const items: ReviewItem[] = [];
  const nameOf = s.nameOf ?? (() => undefined);

  // 1. Medicines running now.
  const lines = patientLines(s.prescriptions ?? [], now).active;
  for (const l of lines) {
    const m = l.med;
    const flags: string[] = [];
    if (l.held) flags.push(heldText(m) || 'On hold');
    flags.push(m.isDispensed ? 'Dispensed' : m.sourcing === 'outside' ? 'Patient buying outside' : 'Not yet dispensed');
    if (l.stat) flags.push('Once only (stat)');
    if (l.prn) flags.push('When needed (PRN)');
    flags.push(l.courseAssumed ? 'No fixed course' : `${l.daysLeft ?? 0} day${l.daysLeft === 1 ? '' : 's'} left`);
    const reactions = relatedReactionWarnings(m.name, { allergies, events });
    for (const w of reactions) flags.push(`⚠ ${w.text}`);
    const prescriber = nameOf(l.prescription.prescribedBy);
    items.push({
      id: `rx:${l.key}`, source: 'prescription', group: 'medicines', category: 'medication',
      title: m.name,
      detail: join([m.dosage, m.route, m.frequency, m.duration && `for ${m.duration}`, m.instructions]),
      sourceLabel: join([`Prescription ${fmtDay(l.startedAt)}`, prescriber]),
      flags, warning: reactions.length > 0 || l.held,
      frequency: m.frequency, duration: m.duration,
      ref: { id: l.prescription.id, lineRef: m.id || `name:${normName(m.name)}` },
    });
  }
  const runningNames = new Set(lines.flatMap(l => [normName(l.med.name), normName(l.med.genericName)]).filter(Boolean));
  /** A planned medicine already running on a prescription ("Ceftriaxone 1 g IV 12 hourly" while Ceftriaxone is prescribed). */
  const onPrescription = (text: string) => {
    const t = normName(text);
    return !!t && [...runningNames].some(n => t === n || t.startsWith(`${n} `));
  };

  // 2. Orders of the patient's other active treatment plans.
  for (const p of s.treatmentPlans ?? []) {
    if (p.status !== 'active' || isAdmissionPlan(p as TreatmentPlan & { admissionReview?: unknown })) continue;
    for (const o of p.orders ?? []) {
      if (o.status !== 'active' || !CARE_CATEGORIES.has(o.category) || !(o.order || '').trim()) continue;
      if (o.category === 'medication' && onPrescription(o.order)) continue;
      items.push({
        id: `tp:${p.id}:${o.id}`, source: 'treatment_plan', group: ORDER_GROUP(o.category), category: o.category,
        title: o.order.trim(),
        detail: join([o.instructions, o.frequency, o.duration && `for ${o.duration}`, o.priority && o.priority !== 'routine' && o.priority]),
        sourceLabel: `Treatment plan "${p.title}"${fmtDay(p.startDate) ? ` · from ${fmtDay(p.startDate)}` : ''}`,
        frequency: o.frequency, duration: o.duration,
        flags: o.category === 'medication' ? ['A medicine order in a treatment plan, not on a current prescription: prescribe it to start it'] : undefined,
        rxDraft: o.category === 'medication' ? { name: o.order.trim(), frequency: o.frequency, duration: o.duration, instructions: o.instructions } : undefined,
        ref: { id: p.id, orderId: o.id },
      });
    }
  }

  // 3. The latest approved clerking management plan (recent only).
  const approvedPlans = (s.clerkingPlans ?? [])
    .map(r => ({ r, a: [...(r.approvals ?? [])].sort((x, y) => y.version - x.version)[0] }))
    .filter(x => x.a && now.getTime() - (toDate(x.a.at)?.getTime() ?? 0) <= RECENT_DAYS * DAY_MS)
    .sort((x, y) => (y.a!.at || '').localeCompare(x.a!.at || ''));
  const latest = approvedPlans[0];
  if (latest?.a) {
    for (const line of latest.a.lines ?? []) {
      const category = SECTION_CATEGORY[line.section];
      if (!category || !(line.text || '').trim()) continue;
      const medName = line.medication ? normName(line.medication.drug) : '';
      if (category === 'medication' && (medName ? runningNames.has(medName) || onPrescription(medName) : onPrescription(line.text))) continue;
      items.push({
        id: `cp:${latest.r.id}:${line.id}`, source: 'clerking_plan', group: ORDER_GROUP(category), category,
        title: line.text.trim(),
        detail: line.why,
        sourceLabel: join([`Clerking plan v${latest.a.version} approved ${fmtDay(latest.a.at)}`, latest.a.byName]),
        flags: category === 'medication' ? ['In the clerking plan, not on a current prescription: prescribe it to start it'] : undefined,
        frequency: line.medication?.frequency, duration: line.medication?.duration,
        rxDraft: category === 'medication'
          ? (line.medication
            ? { name: line.medication.drug, dosage: line.medication.dose, route: line.medication.route, frequency: line.medication.frequency, duration: line.medication.duration }
            : { name: line.text.trim() })
          : undefined,
        ref: { id: latest.r.id },
      });
    }
  }

  // 4. Accepted clerking treatments / investigations still open.
  const openInvestigations = (s.investigations ?? []).filter(i => OPEN_INVESTIGATION.has(i.status) && i.approvalStatus !== 'rejected');
  const answered = new Set(openInvestigations.map(i => i.planItemId).filter(Boolean));
  const problemLabel = new Map((s.problems ?? []).map(p => [p.id, p]));
  for (const i of s.planItems ?? []) {
    if (!OPEN_PLAN_ITEM.has(i.status) || answered.has(i.id)) continue;
    const problem = i.problemId ? problemLabel.get(i.problemId) : undefined;
    if (problem && CLOSED_PROBLEM.has(problem.status)) continue;
    const investigation = i.kind === 'investigation';
    items.push({
      id: `pi:${i.id}`, source: 'plan_item', group: investigation ? 'investigations' : 'care', category: investigation ? 'monitoring' : 'other',
      title: i.text,
      detail: join([i.reason, problem?.label && `for ${problem.label}`, i.priority && i.priority !== 'routine' && i.priority]),
      sourceLabel: `${investigation ? 'Investigation' : 'Treatment'} accepted at clerking ${fmtDay(i.createdAt)}${i.status === 'in_progress' ? ' · in progress' : ''}`,
      ref: { id: i.id },
    });
  }

  // 5. Lab requests and investigations not yet resulted.
  for (const r of s.labRequests ?? []) {
    if (!OPEN_LAB.has(r.status)) continue;
    const tests = (r.tests ?? []).filter(t => !t.result).map(t => t.name).filter(Boolean);
    if (!tests.length) continue;
    items.push({
      id: `lab:${r.id}`, source: 'lab_request', group: 'investigations', category: 'monitoring',
      title: tests.join(', '),
      detail: join([r.priority !== 'routine' && r.priority, r.clinicalInfo]),
      sourceLabel: `Lab request ${fmtDay(r.requestedAt)} · ${r.status === 'pending' ? 'sample not yet taken' : r.status}`,
      ref: { id: r.id },
    });
  }
  for (const i of openInvestigations) {
    items.push({
      id: `inv:${i.id}`, source: 'investigation', group: 'investigations', category: 'monitoring',
      title: i.typeName || i.name || String(i.type).replace(/_/g, ' '),
      detail: join([i.priority !== 'routine' && i.priority, i.clinicalDetails || i.clinicalInfo]),
      sourceLabel: join([`Investigation requested ${fmtDay(i.requestedAt)}`, i.requestedByName, i.status.replace(/_/g, ' '), i.approvalStatus === 'pending' && 'awaiting approval']),
      ref: { id: i.id },
    });
  }

  // 6. Staged care pathways: the stage now and the next step.
  for (const p of problemsOpen) {
    const pw = p.pathway;
    if (!pw || pw.status !== 'active') continue;
    const next = nextStageOf(pw);
    items.push({
      id: `sc:${p.id}`, source: 'staged_care', group: 'pathways', category: 'procedure',
      title: pathwayLine(pw, now),
      detail: join([`For ${p.label}`, next ? `Next: ${next.label}` : 'Final stage']),
      sourceLabel: 'Staged care pathway',
      ref: { id: p.id },
    });
  }

  // 7. Fluids: running infusions and the current target / restriction.
  const fluids = s.fluidEntries ?? [];
  for (const e of runningInfusions(fluids)) {
    items.push({
      id: `fl:${e.id}`, source: 'fluids', group: 'fluids', category: 'other',
      title: `IV infusion running: ${entryLabel(e)}`,
      detail: join([e.rateMlPerHour ? `${e.rateMlPerHour} mL/h` : '', e.bagVolumeMl ? `${e.bagVolumeMl} mL bag` : '', e.note]),
      sourceLabel: join([`Fluid chart · started ${fmtDay(e.startedAt || e.at)}`, e.recordedByName]),
      ref: { id: e.id },
    });
  }
  const target = currentTarget(fluids);
  if (target && now.getTime() - (toDate(target.at)?.getTime() ?? 0) <= FLUID_TARGET_DAYS * DAY_MS) {
    items.push({
      id: `ft:${target.id}`, source: 'fluids', group: 'fluids', category: 'monitoring',
      title: `Fluid ${target.targetKind === 'restriction' ? 'restriction' : 'target'}: ${target.targetMlPerDay} mL/day`,
      detail: target.note,
      sourceLabel: join([`Fluid chart · set ${fmtDay(target.at)}`, target.recordedByName]),
      ref: { id: target.id },
    });
  }

  // 8. The active nutrition plan (the latest).
  const nutrition = (s.nutritionPlans ?? []).filter(n => n.status === 'active')
    .sort((a, b) => (toDate(b.startDate)?.getTime() ?? 0) - (toDate(a.startDate)?.getTime() ?? 0))[0];
  if (nutrition) {
    items.push({
      id: `np:${nutrition.id}`, source: 'nutrition', group: 'care', category: 'nutrition',
      title: `Nutrition plan: ${Math.round(nutrition.calorieTarget)} kcal and ${Math.round(nutrition.proteinTarget)} g protein a day`,
      detail: join([
        nutrition.enteralFeeding && `Enteral${nutrition.enteralFormula ? ` (${nutrition.enteralFormula})` : ''}${nutrition.enteralRate ? ` at ${nutrition.enteralRate} mL/h` : ''}`,
        nutrition.parenteralNutrition && 'Parenteral nutrition',
        nutrition.fluidTarget > 0 && `fluids ${Math.round(nutrition.fluidTarget)} mL/day`,
        (nutrition.dietaryRestrictions ?? []).length > 0 && (nutrition.dietaryRestrictions ?? []).join(', '),
      ]),
      sourceLabel: `Nutrition plan from ${fmtDay(nutrition.startDate)}`,
      ref: { id: nutrition.id },
    });
  }

  // 9. NPWT: the latest session of each wound, while changes are still due.
  const lastNpwt = new Map<string, NPWTSession>();
  for (const n of s.npwtSessions ?? []) {
    const k = normName(n.woundLocation);
    const prev = lastNpwt.get(k);
    if (!prev || (toDate(prev.sessionDate)?.getTime() ?? 0) < (toDate(n.sessionDate)?.getTime() ?? 0)) lastNpwt.set(k, n);
  }
  for (const n of lastNpwt.values()) {
    const next = toDate(n.nextChangeDate);
    if (!next || now.getTime() - next.getTime() > FLUID_TARGET_DAYS * DAY_MS) continue;
    items.push({
      id: `npwt:${n.id}`, source: 'npwt', group: 'care', category: 'dressing',
      title: `NPWT${n.woundLocation ? ` · ${n.woundLocation}` : ''}: next dressing change ${fmtDay(next)}`,
      detail: join([n.pressureSetting ? `${n.pressureSetting} mmHg` : '', n.therapyMode, n.cycleNumber ? `cycle ${n.cycleNumber}` : '']),
      sourceLabel: `NPWT session ${fmtDay(n.sessionDate)}`,
      ref: { id: n.id },
    });
  }

  // 10. Consumables requested and not yet dispensed.
  for (const r of s.consumableRequests ?? []) {
    if (!OPEN_CONSUMABLE.has(r.status)) continue;
    const open = (r.lines ?? []).filter(l => !l.dispensed);
    if (!open.length) continue;
    items.push({
      id: `cr:${r.id}`, source: 'consumables', group: 'supplies', category: 'other',
      title: open.map(l => `${l.name}${l.variant ? ` ${l.variant}` : ''} ×${l.quantity}`).join(', '),
      detail: r.notes,
      sourceLabel: join([`Consumables request ${fmtDay(r.createdAt)}`, r.requestedByName, r.status === 'partially_dispensed' && 'partly dispensed']),
      ref: { id: r.id },
    });
  }

  // One item per order text within a group (the same dressing in two plans is reviewed once).
  const seen = new Set<string>();
  const unique = items.filter(i => {
    if (i.source === 'prescription') return true;
    const k = `${i.group}|${normName(i.title)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { warnings, problems, implants, items: unique };
}

// ── The review ─────────────────────────────────────────────────────────────

export function newReview(s: ReviewSources, now: Date, builtById?: string): AdmissionReview {
  const built = buildReviewItems(s, now);
  return {
    version: 1, admissionId: s.admission.id, admissionNumber: s.admission.admissionNumber,
    builtAt: now.toISOString(), builtById, ...built, decisions: [], state: 'pending_review',
  };
}

/**
 * The review brought up to date with the sources (while pending): new items
 * are added, undecided items that are no longer current are marked ended,
 * flags / details are refreshed, the header is replaced. Decided items and
 * items the doctor added stay as they are. Returns the same object when
 * nothing changed.
 */
export function refreshReview(review: AdmissionReview, fresh: BuiltReview): AdmissionReview {
  if (review.state !== 'pending_review') return review;
  const freshById = new Map(fresh.items.map(i => [i.id, i]));
  const decided = new Set(review.decisions.map(d => d.itemId));
  let changed = false;
  const items = review.items.map(i => {
    if (i.source === 'added' || decided.has(i.id)) return i;
    const f = freshById.get(i.id);
    if (!f) {
      if (i.endedNote) return i;
      changed = true;
      return { ...i, endedNote: 'No longer current: stopped, completed or resulted since the plan was drafted' };
    }
    const next = { ...f };
    if (JSON.stringify(next) !== JSON.stringify(i)) { changed = true; return next; }
    return i;
  });
  const have = new Set(review.items.map(i => i.id));
  // A prescription written from this review (a changed dose, a planned medicine prescribed) is already decided.
  const writtenHere = new Set(review.decisions.map(d => d.newPrescriptionId).filter(Boolean));
  for (const f of fresh.items) {
    if (have.has(f.id) || (f.source === 'prescription' && f.ref && writtenHere.has(f.ref.id))) continue;
    items.push(f);
    changed = true;
  }
  const header = (k: 'warnings' | 'problems' | 'implants') => JSON.stringify(review[k]) !== JSON.stringify(fresh[k]);
  if (header('warnings') || header('problems') || header('implants')) changed = true;
  if (!changed) return review;
  return { ...review, items, warnings: fresh.warnings, problems: fresh.problems, implants: fresh.implants };
}

export const decisionFor = (review: Pick<AdmissionReview, 'decisions'>, itemId: string) =>
  review.decisions.find(d => d.itemId === itemId);

/** Items that still need a decision (an ended item needs none). */
export const undecidedItems = (review: Pick<AdmissionReview, 'items' | 'decisions'>) =>
  review.items.filter(i => !i.endedNote && !decisionFor(review, i.id));

export function reviewProgress(review: Pick<AdmissionReview, 'items' | 'decisions'>): { decided: number; total: number; remaining: number } {
  const total = review.items.filter(i => !i.endedNote || decisionFor(review, i.id)).length;
  const remaining = undecidedItems(review).length;
  return { decided: total - remaining, total, remaining };
}

export const isComplete = (review: Pick<AdmissionReview, 'items' | 'decisions'>) => undecidedItems(review).length === 0;

/** Record (or replace) a decision. A Modify needs the new text, a Stop of a medicine its effect. */
export function applyDecision(review: AdmissionReview, d: ReviewDecision): AdmissionReview {
  if (review.state === 'approved') throw new AdmissionPlanError('The admission plan is already approved.');
  const item = review.items.find(i => i.id === d.itemId);
  if (!item) throw new AdmissionPlanError('That item is not on the admission plan.');
  if (d.decision === 'modify' && !(d.newText || '').trim()) throw new AdmissionPlanError('Write the order as it should now read.');
  const prev = decisionFor(review, item.id);
  // A medicine already withdrawn or re-prescribed on the chart cannot go back to "continue".
  if (prev && item.source === 'prescription' && prev.effect && d.decision !== prev.decision) {
    throw new AdmissionPlanError(`${item.title} was already changed on the medication chart (${prev.effect}). Prescribe it again from the Medications tab if needed.`);
  }
  return {
    ...review,
    decisions: [...review.decisions.filter(x => x.itemId !== item.id), { ...d, newText: d.newText?.trim() || undefined, note: d.note?.trim() || undefined }],
  };
}

export interface NewOrderInput {
  category: OrderCategory;
  text: string;
  frequency?: string;
  duration?: string;
  note?: string;
}

/** A new order the admitting doctor adds: an item already decided "continue". */
export function addOrder(review: AdmissionReview, input: NewOrderInput, by: { id: string; name?: string }, now: Date, newId: () => string): AdmissionReview {
  if (review.state === 'approved') throw new AdmissionPlanError('The admission plan is already approved.');
  const text = (input.text || '').trim();
  if (!text) throw new AdmissionPlanError('Write the order.');
  if (input.category === 'medication') throw new AdmissionPlanError('Prescribe a new medicine from the prescription form, so it reaches the chart and the pharmacy.');
  const id = `added:${newId()}`;
  const item: ReviewItem = {
    id, source: 'added', group: 'care', category: input.category, title: text,
    detail: join([input.frequency, input.duration && `for ${input.duration}`]),
    sourceLabel: `Added at the admission review${by.name ? ` by ${by.name}` : ''}`,
    frequency: input.frequency?.trim() || undefined, duration: input.duration?.trim() || undefined,
  };
  return {
    ...review,
    items: [...review.items, item],
    decisions: [...review.decisions, { itemId: id, decision: 'continue', note: input.note?.trim() || undefined, at: now.toISOString(), byId: by.id, byName: by.name }],
  };
}

/** Remove an order the doctor added (before approval). */
export function removeAddedOrder(review: AdmissionReview, itemId: string): AdmissionReview {
  if (review.state === 'approved') throw new AdmissionPlanError('The admission plan is already approved.');
  const item = review.items.find(i => i.id === itemId);
  if (!item || item.source !== 'added') throw new AdmissionPlanError('Only an order added at this review can be removed.');
  return { ...review, items: review.items.filter(i => i.id !== itemId), decisions: review.decisions.filter(d => d.itemId !== itemId) };
}

/** The approved orders: continued and modified items (stopped ones are not orders). */
export function ordersFromReview(review: AdmissionReview, now: Date, newId: () => string): TreatmentOrder[] {
  const out: TreatmentOrder[] = [];
  for (const item of review.items) {
    const d = decisionFor(review, item.id);
    if (!d || d.decision === 'stop') continue;
    const text = d.decision === 'modify' ? d.newText || item.title : item.title;
    out.push({
      id: newId(), category: item.category, order: text,
      instructions: join([d.decision === 'continue' ? item.detail : undefined, d.note, `From: ${item.sourceLabel}`]),
      frequency: item.frequency || '', duration: item.duration || '',
      priority: 'routine', status: 'active', startDate: now,
    });
  }
  return out;
}

const VERB: Record<DecisionKind, string> = { continue: 'Continued', modify: 'Modified', stop: 'Stopped' };

/** One line per decision, for the approved plan's description and the audit. */
export function decisionLines(review: AdmissionReview): string[] {
  const out: string[] = [];
  for (const item of review.items) {
    const d = decisionFor(review, item.id);
    if (!d) { if (item.endedNote) out.push(`No longer current: ${item.title}`); continue; }
    const added = item.source === 'added' ? 'Added' : VERB[d.decision];
    const body = d.decision === 'modify' ? `${item.title} → ${d.newText}` : item.title;
    out.push(join([`${added}: ${body}`, d.note, d.effect], ' — '));
  }
  return out;
}

/** The draft plan for an admission. */
export function buildDraftPlan(i: {
  id: string; admission: Pick<Admission, 'id' | 'patientId' | 'admissionDate'>; review: AdmissionReview; createdBy: string; now: Date;
}): AdmissionPlan {
  return {
    id: i.id, patientId: i.admission.patientId,
    relatedEntityId: i.admission.id, relatedEntityType: 'admission',
    title: admissionPlanTitle(i.admission.admissionDate),
    description: 'Drafted on admission from the current prescriptions, care orders, investigations and pathways. Awaiting the admitting doctor\'s review.',
    clinicalGoals: [], orders: [], frequency: 'daily',
    startDate: toDate(i.admission.admissionDate) ?? i.now,
    status: 'pending_review', phase: 'admission',
    createdBy: i.createdBy, createdAt: i.now, updatedAt: i.now,
    admissionReview: i.review,
  };
}

/** Approve: every item decided; the plan becomes active with the approved orders and the decisions listed. */
export function approvePlan(plan: AdmissionPlan, by: { id: string; name?: string; role?: string }, now: Date, newId: () => string): AdmissionPlan {
  const review = plan.admissionReview;
  if (review.state === 'approved') throw new AdmissionPlanError('The admission plan is already approved.');
  const left = undecidedItems(review);
  if (left.length) throw new AdmissionPlanError(`Decide on every item first: ${left.length} still to review (${left.slice(0, 3).map(i => i.title).join(', ')}${left.length > 3 ? '…' : ''}).`);
  const approved: AdmissionReview = {
    ...review, state: 'approved', approvedAt: now.toISOString(), approvedById: by.id, approvedByName: by.name, approvedByRole: by.role,
  };
  const lines = decisionLines(approved);
  return {
    ...plan,
    status: 'active',
    orders: ordersFromReview(approved, now, newId),
    description: [`Approved by ${by.name || by.id} on ${fmtDay(now)}.`, ...lines].join('\n'),
    admissionReview: approved,
    updatedAt: now,
  };
}

// ── Visibility ─────────────────────────────────────────────────────────────

export const isAdmissionPlanRecord = (p: TreatmentPlan & { admissionReview?: AdmissionReview }): p is AdmissionPlan => !!p.admissionReview;

/** The admission's plan (the first, should there ever be two). */
export function planForAdmission<P extends TreatmentPlan & { admissionReview?: AdmissionReview }>(plans: P[], admissionId: string): P | undefined {
  return plans.filter(p => p.admissionReview?.admissionId === admissionId || (p.relatedEntityType === 'admission' && p.relatedEntityId === admissionId))
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))[0];
}

export const awaitingReview = (p?: (TreatmentPlan & { admissionReview?: AdmissionReview }) | null) =>
  !!p?.admissionReview && p.admissionReview.state === 'pending_review';

export const admissionPlanHref = (planId: string) => `/treatment-planning/${encodeURIComponent(planId)}`;

/** Today (doctors): one task per admission plan awaiting review while the patient is still admitted. */
export function admissionReviewTasks(
  plans: Array<TreatmentPlan & { admissionReview?: AdmissionReview }>,
  admissions: Array<Pick<Admission, 'id' | 'status' | 'admissionDate'> & Partial<Pick<Admission, 'wardName' | 'bedNumber'>>>,
): TodayTask[] {
  const byId = new Map(admissions.map(a => [a.id, a]));
  const out: TodayTask[] = [];
  for (const p of plans) {
    if (!awaitingReview(p)) continue;
    const a = byId.get(p.admissionReview!.admissionId);
    if (!a || a.status !== 'active') continue;
    const d = toDate(a.admissionDate) ?? toDate(p.createdAt) ?? new Date();
    const dueDay = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const prog = reviewProgress(p.admissionReview!);
    out.push({
      key: `admission-plan:${p.id}`, source: 'admission_plan_review', title: 'Review the admission plan', patientId: p.patientId,
      why: join([`${prog.remaining} of ${prog.total} item${prog.total === 1 ? '' : 's'} to decide`, a.wardName && `${a.wardName}${a.bedNumber ? ` bed ${a.bedNumber}` : ''}`, `admitted ${fmtDay(a.admissionDate)}`]),
      dueDay, href: admissionPlanHref(p.id),
    });
  }
  return out;
}
