/**
 * Structured care tasks in the home care plan (plan.careTasks): what is done,
 * by whom (a team member or the family), how often, with what, and the steps.
 * Pure.
 *
 * Staff tasks become lines on the member's visit checklist (memberServices),
 * so every visit records whether each was done and the duty board counts a
 * visit with a task left unticked as "partly done". The steps travel with the
 * member's visit link. Family tasks are listed in the plan the family receives.
 */

import { formularyProduct, STOPAIN_PAIN_THRESHOLD, COBAN_CAUTION } from '../../data/woundFormulary';
import {
  ANTIBIOTIC_STEP, CARE_FREQUENCIES, CARE_TASK_LABEL, CONTINENCE_DEFAULT, MEDICINE_STEPS, CONTINENCE_MATERIALS, CONTINENCE_STEPS, FREQUENCIES_FOR,
  FEEDING_STEPS, FLUID_STEPS, ORAL_DEFAULT, ORAL_MATERIALS, ORAL_STEPS, REPOSITION_STEPS, TURN_POSITIONS, VITAL_ITEMS, VITALS_DEFAULT, VITALS_STEPS, WOUND_STEPS,
  type CareFrequency, type CareTaskKind,
} from './careTaskProtocol';
import { activeMembers } from './fees';
import { mentionsHiv } from './conditions';
import type { HomeCareEnrolment, TeamMember } from './types';
import { durationDays, frequencyCode } from '../mdt/medParse';
import { categoryLabel, PRESCRIPTION_ROUTES } from '../../data/prescribingCatalogue';
import { EXERCISE_GROUPS, EXERCISE_SAFETY, exerciseOf, type ExerciseSide } from './physioProtocol';

export const FAMILY = 'family';
/** A medicine the patient takes by themselves (on the family link with the family's tasks). */
export const SELF = 'self';
const isHomeSide = (doneBy: string) => doneBy === FAMILY || doneBy === SELF;

/** A medicine task's copy of its prescription line, frozen into the plan when it was added or updated. */
export interface TaskRx {
  /** The prescription line's key (lines.ts lineKeyOf): prescriptionId|medicationId. */
  key: string;
  prescriptionId: string;
  name: string;
  dosage: string;
  route: string;
  frequency: string;
  duration?: string;
  instructions?: string;
  /** Catalogue category id ('antibiotics'). */
  category?: string;
  /** When the prescription started (ISO). */
  startedAt: string;
}

export interface CareTask {
  id: string;
  kind: CareTaskKind;
  /** A team member's id, or 'family'. */
  doneBy: string;
  frequency: CareFrequency;
  /** Wound: where it is ("sacrum", "right heel"). */
  site?: string;
  /** Wound: formulary product ids, in the order they are used. */
  products?: string[];
  /** Mouth care, continence care, vital signs: the chosen item ids. */
  items?: string[];
  /** Anything else for this task. */
  note?: string;
  /** Medicine: the prescription line. */
  rx?: TaskRx;
  /** Exercise: which one (physioProtocol.ts) and how much. */
  exercise?: TaskExercise;
}

export interface TaskExercise { id: string; sets: number; reps?: number; holdSeconds?: number; side?: ExerciseSide }

/** An exercise from the library, with its default amount. */
export function newExerciseTask(exerciseId: string, doneBy: string, now = Date.now()): CareTask {
  const x = exerciseOf(exerciseId);
  seq += 1;
  return {
    id: `ct-${now.toString(36)}-${seq}`, kind: 'exercise', doneBy, frequency: 'twice_daily',
    exercise: { id: exerciseId, sets: x?.sets ?? 1, ...(x?.reps ? { reps: x.reps } : {}), ...(x?.holdSeconds ? { holdSeconds: x.holdSeconds } : {}), ...(x?.sided ? { side: 'both' as const } : {}) },
  };
}

/** "2 sets of 10, hold 5 seconds". */
export function exerciseAmount(x: TaskExercise): string {
  const reps = x.reps ? `${x.sets > 1 ? `${x.sets} sets of ` : ''}${x.reps} time${x.reps === 1 ? '' : 's'}` : `${x.sets} set${x.sets === 1 ? '' : 's'}`;
  return `${reps}${x.holdSeconds ? `, hold ${x.holdSeconds} seconds` : ''}`;
}
const sideText = (x: TaskExercise) => (x.side === 'left' ? 'left' : x.side === 'right' ? 'right' : x.side === 'both' ? 'both sides' : '');

export const DEFAULT_WOUND_PRODUCTS = ['wound_clex', 'honey_gauze', 'coban'];

let seq = 0;
export function newCareTask(kind: CareTaskKind, doneBy: string, now = Date.now()): CareTask {
  seq += 1;
  const t: CareTask = { id: `ct-${now.toString(36)}-${seq}`, kind, doneBy, frequency: FREQUENCIES_FOR[kind][0] };
  if (kind === 'wound') t.products = [...DEFAULT_WOUND_PRODUCTS];
  if (kind === 'oral') t.items = [...ORAL_DEFAULT];
  if (kind === 'continence') t.items = [...CONTINENCE_DEFAULT];
  if (kind === 'vitals') t.items = [...VITALS_DEFAULT];
  return t;
}

/** The care frequency of a prescription's frequency ("8 hourly" → every_8h). */
export function medicineFrequency(rxFrequency?: string): CareFrequency {
  switch (frequencyCode(rxFrequency)) {
    case 'od': case 'mane': case 'nocte': return 'daily';
    case 'bd': return 'twice_daily';
    case 'tds': return /8[ -]?hourly|q8h|every 8/i.test(rxFrequency ?? '') ? 'every_8h' : 'three_daily';
    case 'qds': return 'every_6h';
    case 'q4h': return 'every_4h';
    case 'q2h': return 'every_2h';
    case 'weekly': return 'weekly';
    case 'prn': return 'when_needed';
    case 'stat': return 'once';
    default: return 'as_prescribed';
  }
}

/** A medicine task for a prescription line, given by a team member, the family or the patient. */
export function newMedicineTask(rx: TaskRx, doneBy: string, now = Date.now()): CareTask {
  seq += 1;
  return { id: `ct-${now.toString(36)}-${seq}`, kind: 'medicine', doneBy, frequency: medicineFrequency(rx.frequency), rx };
}

const routeLabel = (r: string) => PRESCRIPTION_ROUTES.find(x => x.value === r)?.label ?? r;

/** HIV medicines never go on a link to someone HIV is not shared with. */
export const isHivMedicine = (t: Pick<CareTask, 'kind' | 'rx'>) =>
  t.kind === 'medicine' && (t.rx?.category === 'antiretrovirals' || mentionsHiv(`${t.rx?.name ?? ''} ${t.rx?.instructions ?? ''}`));

export const isAntibiotic = (t: Pick<CareTask, 'rx'>) => t.rx?.category === 'antibiotics';

/** Where a course stands on a day: day n of N, days left, ended. Null when the course has no readable length. */
export function courseState(t: Pick<CareTask, 'rx'>, now: Date): { day: number; of: number; daysLeft: number; ended: boolean } | null {
  const of = durationDays(t.rx?.duration);
  const start = Date.parse(t.rx?.startedAt ?? '');
  if (!of || !Number.isFinite(start)) return null;
  const day = Math.floor((now.getTime() - start) / 86_400_000) + 1;
  return { day: Math.max(1, day), of, daysLeft: Math.max(0, of - day), ended: day > of };
}

export const frequencyLabel = (f: CareFrequency | string) => CARE_FREQUENCIES.find(x => x.id === f)?.label ?? String(f);

const itemList = (kind: CareTaskKind) => (kind === 'oral' ? ORAL_MATERIALS : kind === 'continence' ? CONTINENCE_MATERIALS : kind === 'vitals' ? VITAL_ITEMS : []);
export const itemsFor = itemList;
/** The chosen items, in catalogue order. */
const itemLabels = (t: CareTask) => itemList(t.kind).filter(m => (t.items ?? []).includes(m.id)).map(m => m.label);
const productNames = (t: CareTask) => (t.products ?? []).map(id => formularyProduct(id)?.name).filter((x): x is string => !!x);

/** The task's title: "Wound care (sacrum)". */
export const taskTitle = (t: CareTask) => (t.kind === 'medicine' && t.rx ? `Medicine: ${t.rx.name}`
  : t.kind === 'exercise' && t.exercise ? `Exercise: ${exerciseOf(t.exercise.id)?.label ?? t.exercise.id}${sideText(t.exercise) ? ` (${sideText(t.exercise)})` : ''}`
  : `${CARE_TASK_LABEL[t.kind]}${t.kind === 'wound' && t.site?.trim() ? ` (${t.site.trim()})` : ''}`);

/** One line: what, with what, how often. Also the visit checklist line for staff tasks. */
export function taskLine(t: CareTask): string {
  if (t.kind === 'medicine' && t.rx) {
    const r = t.rx;
    return `Medicine: ${[r.name, r.dosage].filter(Boolean).join(' ')}, ${routeLabel(r.route)}, ${r.frequency}${r.duration?.trim() ? `, for ${r.duration.trim()}` : ''}`;
  }
  if (t.kind === 'exercise' && t.exercise) return `${taskTitle(t)}: ${exerciseAmount(t.exercise)} (${frequencyLabel(t.frequency)})`;
  const what = t.kind === 'wound' ? productNames(t).join(', ')
    : t.kind === 'vitals' ? itemLabels(t).join(', ')
    : t.kind === 'reposition' ? 'left side, back, right side; check the skin at each turn'
    : t.kind === 'feeding' ? 'each meal (how much eaten), tube feed and drink (ml) on the chart'
    : t.kind === 'fluids' ? 'every drink, tube feed, urine, vomit, stool and drain in ml, with the 24-hour balance'
    : '';
  return `${taskTitle(t)}${what ? `: ${what}` : ''} (${frequencyLabel(t.frequency)})`;
}

/** The wound steps, built from the chosen products. */
export function woundSteps(t: CareTask): string[] {
  const ps = (t.products ?? []).map(formularyProduct).filter((p): p is NonNullable<typeof p> => !!p);
  const of = (role: string) => ps.filter(p => p.role === role);
  const steps = [...WOUND_STEPS.start];
  if (of('analgesia').length) steps.push(`${WOUND_STEPS.analgesia} (${of('analgesia').map(p => p.name).join(', ')}; pain ${STOPAIN_PAIN_THRESHOLD}/10 or more)`);
  steps.push(...WOUND_STEPS.remove);
  steps.push(WOUND_STEPS.cleanse(of('cleansing').map(p => p.plain).join(' or ') || 'clean water or normal saline'));
  steps.push(WOUND_STEPS.look);
  for (const p of of('primary')) steps.push(WOUND_STEPS.primary(p.plain));
  for (const p of of('secondary')) steps.push(WOUND_STEPS.secondary(p.plain) + (p.cautions.includes(COBAN_CAUTION) ? ` ${COBAN_CAUTION}` : ''));
  steps.push(...WOUND_STEPS.end);
  return steps;
}

/** The step-by-step instructions for a task. */
export function taskSteps(t: CareTask): string[] {
  const note = t.note?.trim() ? [`Note: ${t.note.trim()}`] : [];
  const using = (t.kind === 'oral' || t.kind === 'continence') && itemLabels(t).length ? [`You need: ${itemLabels(t).join('; ')}.`] : [];
  switch (t.kind) {
    case 'wound': return [...woundSteps(t), ...note];
    case 'reposition': return [`Turn ${frequencyLabel(t.frequency)}, day and night. Positions in turn: ${TURN_POSITIONS.join('; ')}.`, ...REPOSITION_STEPS, ...note];
    case 'oral': return [...using, ...ORAL_STEPS, ...note];
    case 'continence': return [...using, ...CONTINENCE_STEPS, ...note];
    case 'vitals': return [`Record: ${itemLabels(t).join(', ') || 'as the plan says'}.`, ...VITALS_STEPS, ...note];
    case 'feeding': return [`Feeds or meals ${frequencyLabel(t.frequency)}.`, ...FEEDING_STEPS, ...note];
    case 'fluids': return [`Check the chart and empty the urine bag ${frequencyLabel(t.frequency)}.`, ...FLUID_STEPS, ...note];
    case 'exercise': {
      const x = t.exercise ? exerciseOf(t.exercise.id) : undefined;
      return [
        ...(t.exercise ? [`Do it ${frequencyLabel(t.frequency)}: ${exerciseAmount(t.exercise)}${sideText(t.exercise) ? `, ${sideText(t.exercise)}` : ''}.`] : []),
        ...(x?.steps ?? []), ...(x?.caution ? [x.caution] : []), ...EXERCISE_SAFETY, ...note,
      ];
    }
    case 'medicine': return [
      ...(t.rx ? [`Give: ${taskLine(t).replace(/^Medicine: /, '')}.`] : []),
      ...(t.rx?.instructions?.trim() ? [`Instructions: ${t.rx.instructions.trim()}`] : []),
      ...MEDICINE_STEPS, ...(isAntibiotic(t) ? [ANTIBIOTIC_STEP] : []), ...note,
    ];
  }
}

const tasksOf = (e: Pick<HomeCareEnrolment, 'plan'>) => (e.plan?.careTasks ?? []).filter(t => t && t.kind in CARE_TASK_LABEL);

/** The tasks a team member does (a member who has left keeps none). */
export const memberTasks = (e: Pick<HomeCareEnrolment, 'plan'>, m: Pick<TeamMember, 'id'>) => tasksOf(e).filter(t => t.doneBy === m.id);
/** Done at home: by the family, or medicines the patient takes themselves. */
export const familyTasks = (e: Pick<HomeCareEnrolment, 'plan'>) => tasksOf(e).filter(t => isHomeSide(t.doneBy));

/** What the family link carries: the home-side tasks without HIV medicines (minimum necessary). */
export const familyLinkTasks = (e: Pick<HomeCareEnrolment, 'plan'>) => familyTasks(e).filter(t => !isHivMedicine(t));
/** Home-side HIV medicines, left off the family link. */
export const hivHomeMedicines = (e: Pick<HomeCareEnrolment, 'plan'>) => familyTasks(e).filter(isHivMedicine);

/** "Who does it", for the plan and the family's copy. */
export function doneByName(e: Pick<HomeCareEnrolment, 'team'>, doneBy: string): string {
  if (doneBy === FAMILY) return 'Family';
  if (doneBy === SELF) return 'Patient';
  const m = (e.team ?? []).find(x => x.id === doneBy);
  return m ? (m.name || 'Team member') : 'Not assigned';
}

/** Plan lines: "Family: Turning (repositioning) ... (every 2 hours)". */
export function careTaskPlanLines(e: Pick<HomeCareEnrolment, 'plan' | 'team'>): string[] {
  return tasksOf(e).filter(t => t.kind !== 'medicine' && t.kind !== 'exercise').map(t => `${doneByName(e, t.doneBy)}: ${taskLine(t)}`);
}

/** Plan lines for exercises, in library-group order: "Physiotherapist Bayo: Exercise: Ankle pumps (both sides): 10 times (twice a day)". */
export function exercisePlanLines(e: Pick<HomeCareEnrolment, 'plan' | 'team'>): string[] {
  const order = (t: CareTask) => EXERCISE_GROUPS.findIndex(g => g.id === exerciseOf(t.exercise?.id ?? '')?.group);
  return tasksOf(e).filter(t => t.kind === 'exercise' && t.exercise).sort((a, b) => order(a) - order(b))
    .map(t => `${doneByName(e, t.doneBy)}: ${taskLine(t).replace(/^Exercise: /, '')}`);
}

/** The plan's medicine tasks, by category in catalogue-label order. */
export function medicineTasksByCategory(e: Pick<HomeCareEnrolment, 'plan'>): { category: string; label: string; tasks: CareTask[] }[] {
  const groups = new Map<string, CareTask[]>();
  for (const t of tasksOf(e).filter(x => x.kind === 'medicine' && x.rx)) {
    const c = t.rx!.category || 'others';
    groups.set(c, [...(groups.get(c) ?? []), t]);
  }
  return [...groups.entries()].map(([category, tasks]) => ({ category, label: categoryLabel(category) || 'Other medicines', tasks }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** Plan lines for medicines: "Antibiotics: Amoxicillin 500 mg, Oral, 8 hourly, for 7 days (given by Nurse)". */
export const medicinePlanLines = (e: Pick<HomeCareEnrolment, 'plan' | 'team'>) =>
  medicineTasksByCategory(e).flatMap(g => g.tasks.map(t => `${g.label}: ${taskLine(t).replace(/^Medicine: /, '')} (given by ${doneByName(e, t.doneBy)})`));

/** Step blocks for a link: one per task. */
export const stepBlocks = (tasks: CareTask[]) => tasks.map(t => ({ title: `How to do it: ${taskTitle(t)}`, points: taskSteps(t) }));

/** Tasks whose doer is missing (no such member, or the member has left the team). */
export function unassignedTasks(e: Pick<HomeCareEnrolment, 'plan' | 'team'>): CareTask[] {
  const ids = new Set(activeMembers(e.team).map(m => m.id));
  return tasksOf(e).filter(t => !isHomeSide(t.doneBy) && !ids.has(t.doneBy));
}

// ── Tracking ───────────────────────────────────────────────────────────────

export interface TaskCompliance { task: CareTask; line: string; visits: number; done: number }

/**
 * For each staff task: of the completed visits whose checklist carried the
 * task's line, how many had it ticked.
 */
export function taskCompliance(e: Pick<HomeCareEnrolment, 'plan' | 'team'>, visits: { memberKey: string; status: string; services?: { items: { text: string; done: boolean }[] } | null }[]): TaskCompliance[] {
  return tasksOf(e).filter(t => !isHomeSide(t.doneBy)).map(t => {
    const line = taskLine(t);
    let n = 0;
    let done = 0;
    for (const v of visits) {
      if (v.status === 'in_progress' || v.memberKey !== t.doneBy) continue;
      const item = v.services?.items?.find(i => i.text === line);
      if (!item) continue;
      n += 1;
      if (item.done) done += 1;
    }
    return { task: t, line, visits: n, done };
  });
}
