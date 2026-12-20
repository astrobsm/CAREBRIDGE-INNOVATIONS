/**
 * Checks on a care plan before it is saved: the same limits as the cloud
 * column's CHECK rule (supabase/migrations/20261231100000_treatment_plan_care_plan.sql),
 * plus the plainly incomplete lines a clinician would want to know about.
 */
import { isPlanEvery } from './frequency';
import { CARE_PLAN_VERSION, SCHEDULED_SECTIONS, type CarePlan, type ScheduledLine } from './types';

export const CARE_PLAN_LIMITS = {
  /** Lines in any one section (the cloud rule allows up to 200). */
  perSection: 200,
  /** Done ticks kept on the row (older ones are dropped, newest first kept). */
  done: 2000,
  /** Days of done ticks kept. */
  doneDays: 90,
  text: 500,
  /**
   * The whole plan, serialised compactly. The cloud rule allows 512 kB of
   * care_plan::text, which puts a space after every ":" and ",", so the
   * device stops well short of it.
   */
  bytes: 448 * 1024,
} as const;

const tooLong = (s: unknown) => typeof s === 'string' && s.length > CARE_PLAN_LIMITS.text;

/** Problems a clinician must fix before saving (empty when none). */
export function carePlanProblems(cp: CarePlan): string[] {
  const out: string[] = [];
  if (cp.version !== CARE_PLAN_VERSION) out.push('Unknown plan version.');
  const sections: [string, unknown[]][] = [
    ['diagnoses', cp.diagnoses], ['investigations', cp.investigations], ['nursing care', cp.nursing], ['risk assessment', cp.risks],
    ['monitoring', cp.monitoring], ['nutrition monitoring', cp.nutrition.monitoring], ['prescriptions', cp.medicines], ['wounds', cp.wounds],
    ['physiotherapy', cp.physio], ['procedures', cp.procedures],
  ];
  for (const [name, list] of sections) if (list.length > CARE_PLAN_LIMITS.perSection) out.push(`Too many lines in ${name} (at most ${CARE_PLAN_LIMITS.perSection}).`);
  const primary = cp.diagnoses.filter(d => d.kind === 'primary').length;
  if (primary > 1) out.push('Only one diagnosis can be the primary diagnosis.');
  for (const d of cp.diagnoses) {
    if (!d.title.trim()) out.push('A diagnosis has no description.');
    if (d.code && !/^[A-Z][0-9][0-9A-Z](\.[0-9A-Z]{1,4})?$/.test(d.code)) out.push(`"${d.code}" is not an ICD-10 code.`);
    if (tooLong(d.comment)) out.push(`The comment on ${d.title} is too long.`);
  }
  const lines: [string, ScheduledLine[]][] = [...SCHEDULED_SECTIONS.map(s => [s.label.toLowerCase(), cp[s.id]] as [string, ScheduledLine[]]), ['nutrition monitoring', cp.nutrition.monitoring]];
  for (const [name, list] of lines) for (const l of list) {
    if (!l.label.trim()) out.push(`A line in ${name} has no description.`);
    if (!isPlanEvery(l.every)) out.push(`Choose how often for "${l.label}".`);
    if (l.every === 'as_directed' && !l.note?.trim()) out.push(`"${l.label}" is "as directed": say how in its note.`);
    if (l.from && !/^\d{4}-\d{2}-\d{2}$/.test(l.from)) out.push(`"${l.label}" has an invalid start date.`);
    if (tooLong(l.note)) out.push(`The note on "${l.label}" is too long.`);
  }
  cp.wounds.forEach((w, i) => {
    const name = w.site ? `${w.site}${w.side ? ` (${w.side.toLowerCase()})` : ''}` : `wound ${i + 1}`;
    if (!w.site.trim()) out.push(`Wound ${i + 1}: choose the site.`);
    if (!isPlanEvery(w.every)) out.push(`${name}: choose how often the dressing is changed.`);
    for (const d of w.debridement) if (!d.method) out.push(`${name}: choose the debridement method.`);
    if (tooLong(w.note)) out.push(`${name}: the note is too long.`);
  });
  for (const p of cp.procedures) {
    if (!p.name.trim()) out.push('A planned procedure has no name.');
    if (!p.timing) out.push(`${p.name || 'A procedure'}: choose when.`);
    if (p.date && !/^\d{4}-\d{2}-\d{2}$/.test(p.date)) out.push(`${p.name}: invalid date.`);
  }
  for (const n of ['energyKcal', 'proteinG', 'fluidMl'] as const) {
    const v = cp.nutrition[n];
    if (v != null && (!Number.isFinite(v) || v < 0 || v > 20000)) out.push('A nutrition target is out of range.');
  }
  if (new TextEncoder().encode(JSON.stringify(cp)).length > CARE_PLAN_LIMITS.bytes) out.push('The plan is too large to save.');
  return [...new Set(out)];
}

/** Done ticks trimmed to what the row keeps: the last 90 days, newest first, at most 2,000. */
export function trimDone(cp: CarePlan, today: string): CarePlan {
  const cut = new Date(`${today}T00:00:00Z`).getTime() - CARE_PLAN_LIMITS.doneDays * 86400000;
  const kept = cp.done
    .filter(d => new Date(`${d.day}T00:00:00Z`).getTime() >= cut)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, CARE_PLAN_LIMITS.done);
  return { ...cp, done: kept };
}

/** True when the plan holds anything at all (an empty one is not stored). */
export function hasContent(cp: CarePlan): boolean {
  return cp.diagnoses.length + cp.investigations.length + cp.nursing.length + cp.risks.length + cp.monitoring.length
    + cp.nutrition.monitoring.length + cp.medicines.length + cp.wounds.length + cp.physio.length + cp.procedures.length > 0
    || !!(cp.nutrition.route || cp.nutrition.diet || cp.nutrition.energyKcal || cp.nutrition.proteinG || cp.nutrition.fluidMl || cp.nutrition.supplements || cp.nutrition.note);
}
