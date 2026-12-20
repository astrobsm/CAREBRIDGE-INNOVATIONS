/** The plan's lines that run on a schedule, for the "Today" list on the plan page. */
import { SCHEDULED_SECTIONS, type CarePlan, type ScheduledLine } from './types';

export interface DueLine { id: string; section: string; label: string; every: string; from: string; note?: string }

/** Every line that runs on a schedule: the scheduled sections, nutrition monitoring and wound dressings. */
export function scheduledLines(cp: CarePlan, planStart: string): DueLine[] {
  const fromOf = (l: ScheduledLine) => l.from || planStart;
  const out: DueLine[] = [];
  for (const s of SCHEDULED_SECTIONS) for (const l of cp[s.id]) out.push({ id: l.id, section: s.label, label: l.label, every: l.every, from: fromOf(l), note: l.note });
  for (const l of cp.nutrition.monitoring) out.push({ id: l.id, section: 'Nutrition', label: l.label, every: l.every, from: fromOf(l), note: l.note });
  cp.wounds.forEach((w, i) => out.push({
    id: w.id, section: 'Wound care', every: w.every, from: planStart,
    label: `Dressing: ${w.site || `wound ${i + 1}`}${w.side ? ` (${w.side.toLowerCase()})` : ''}`,
    note: [...w.primary, ...w.secondary].join(', ') || undefined,
  }));
  return out;
}

