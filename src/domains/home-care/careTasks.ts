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
  CARE_FREQUENCIES, CARE_TASK_LABEL, CONTINENCE_DEFAULT, CONTINENCE_MATERIALS, CONTINENCE_STEPS, FREQUENCIES_FOR,
  ORAL_DEFAULT, ORAL_MATERIALS, ORAL_STEPS, REPOSITION_STEPS, TURN_POSITIONS, VITAL_ITEMS, VITALS_DEFAULT, VITALS_STEPS, WOUND_STEPS,
  type CareFrequency, type CareTaskKind,
} from './careTaskProtocol';
import { activeMembers } from './fees';
import type { HomeCareEnrolment, TeamMember } from './types';

export const FAMILY = 'family';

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
}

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

export const frequencyLabel = (f: CareFrequency | string) => CARE_FREQUENCIES.find(x => x.id === f)?.label ?? String(f);

const itemList = (kind: CareTaskKind) => (kind === 'oral' ? ORAL_MATERIALS : kind === 'continence' ? CONTINENCE_MATERIALS : kind === 'vitals' ? VITAL_ITEMS : []);
export const itemsFor = itemList;
/** The chosen items, in catalogue order. */
const itemLabels = (t: CareTask) => itemList(t.kind).filter(m => (t.items ?? []).includes(m.id)).map(m => m.label);
const productNames = (t: CareTask) => (t.products ?? []).map(id => formularyProduct(id)?.name).filter((x): x is string => !!x);

/** The task's title: "Wound care (sacrum)". */
export const taskTitle = (t: CareTask) => `${CARE_TASK_LABEL[t.kind]}${t.kind === 'wound' && t.site?.trim() ? ` (${t.site.trim()})` : ''}`;

/** One line: what, with what, how often. Also the visit checklist line for staff tasks. */
export function taskLine(t: CareTask): string {
  const what = t.kind === 'wound' ? productNames(t).join(', ')
    : t.kind === 'vitals' ? itemLabels(t).join(', ')
    : t.kind === 'reposition' ? 'left side, back, right side; check the skin at each turn'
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
  }
}

const tasksOf = (e: Pick<HomeCareEnrolment, 'plan'>) => (e.plan?.careTasks ?? []).filter(t => t && t.kind in CARE_TASK_LABEL);

/** The tasks a team member does (a member who has left keeps none). */
export const memberTasks = (e: Pick<HomeCareEnrolment, 'plan'>, m: Pick<TeamMember, 'id'>) => tasksOf(e).filter(t => t.doneBy === m.id);
export const familyTasks = (e: Pick<HomeCareEnrolment, 'plan'>) => tasksOf(e).filter(t => t.doneBy === FAMILY);

/** "Who does it", for the plan and the family's copy. */
export function doneByName(e: Pick<HomeCareEnrolment, 'team'>, doneBy: string): string {
  if (doneBy === FAMILY) return 'Family';
  const m = (e.team ?? []).find(x => x.id === doneBy);
  return m ? (m.name || 'Team member') : 'Not assigned';
}

/** Plan lines: "Family: Turning (repositioning) ... (every 2 hours)". */
export function careTaskPlanLines(e: Pick<HomeCareEnrolment, 'plan' | 'team'>): string[] {
  return tasksOf(e).map(t => `${doneByName(e, t.doneBy)}: ${taskLine(t)}`);
}

/** Step blocks for a link: one per task. */
export const stepBlocks = (tasks: CareTask[]) => tasks.map(t => ({ title: `How to do it: ${taskTitle(t)}`, points: taskSteps(t) }));

/** Tasks whose doer is missing (no such member, or the member has left the team). */
export function unassignedTasks(e: Pick<HomeCareEnrolment, 'plan' | 'team'>): CareTask[] {
  const ids = new Set(activeMembers(e.team).map(m => m.id));
  return tasksOf(e).filter(t => t.doneBy !== FAMILY && !ids.has(t.doneBy));
}

// ── Tracking ───────────────────────────────────────────────────────────────

export interface TaskCompliance { task: CareTask; line: string; visits: number; done: number }

/**
 * For each staff task: of the completed visits whose checklist carried the
 * task's line, how many had it ticked.
 */
export function taskCompliance(e: Pick<HomeCareEnrolment, 'plan' | 'team'>, visits: { memberKey: string; status: string; services?: { items: { text: string; done: boolean }[] } | null }[]): TaskCompliance[] {
  return tasksOf(e).filter(t => t.doneBy !== FAMILY).map(t => {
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
