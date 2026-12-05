/**
 * The weekly report to the patient / family, drafted by rules. Pure.
 *
 * Plain language, warm but professional, written to the family: the week at
 * a glance, the care given by each discipline, how the patient is doing
 * (improving / stable / worse, with the evidence), concerns and what was
 * done, the NEXT LINE OF PLAN (next week's goals, visits, changes, what the
 * family should do, when to seek help at once), and that medicines and
 * laboratory tests are billed separately when needed.
 *
 * HIV: left out unless the clinician ticks "include HIV information" (the
 * patient's own information, but a relative may be the reader). Any line
 * that mentions HIV is dropped; the clinician is told (notices, never printed).
 */

import { mentionsHiv } from '../conditions';
import type { HealingStatus } from '../../wounds/monitorTypes';
import { dayLabel, visitDay } from '../visits/schedule';
import type { HomeCareVisit } from '../visits/visitTypes';
import type { Progress, ReportContent, ReportSection } from './reportTypes';

export interface WeekVital { key: string; label: string; latest: string; direction: 'rising' | 'falling' | 'stable' | 'insufficient'; flag: 'normal' | 'low' | 'high' | 'critical_low' | 'critical_high'; count: number }
export interface WeekWound { label: string; status: HealingStatus | 'unknown'; percentReduction: number | null; latestAreaCm2: number | null; measuredThisWeek: number }
export interface WeekLab { name: string; value: string; flag?: string; at: string }

export interface WeekData {
  period: { start: string; end: string };
  practice: { name: string; phone?: string };
  patient: { firstName: string; ageYears: number | null; ageGroup: 'child' | 'adult' | 'older' | 'unknown'; sex?: string };
  recipientName?: string;
  coordinator: { name?: string; phone?: string };
  visits: HomeCareVisit[];
  vitals: WeekVital[];
  wounds: WeekWound[];
  labs: WeekLab[];
  medicines: string[];
  problems: string[];
  goals: string[];
  nutrition: string[];
  escalation: { sign: string; action: string }[];
  nextWeek: { name: string; roleLabel: string; count: number; when: string }[];
  duties: { expected: number; done: number; partly: number; missed: number };
  reviewDate?: string;
  conditions: { hiv: boolean; sickle: boolean };
  emergencyNumber: string;
}

export const BILLING_NOTE = 'Medicines and laboratory tests are not part of the home-care fee: they are billed separately, only when they are needed, and we will always tell you first.';

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Which way the patient is going, and why. */
export function overallProgress(d: WeekData): { progress: Progress; evidence: string[]; concerns: string[] } {
  const evidence: string[] = [];
  const concerns: string[] = [];
  let worse = 0;
  let better = 0;
  for (const w of d.wounds) {
    if (w.status === 'improving' || w.status === 'healed') { better++; evidence.push(`The ${w.label} is ${w.status === 'healed' ? 'healed' : 'healing'}${w.percentReduction != null && w.percentReduction > 0 ? ` (about ${Math.round(w.percentReduction)}% smaller than when we started measuring)` : ''}.`); }
    else if (w.status === 'worsening') { worse++; concerns.push(`The ${w.label} is not healing as we want${w.latestAreaCm2 != null ? ` (latest size about ${w.latestAreaCm2.toFixed(1)} cm²)` : ''}.`); }
    else if (w.status === 'stagnant') concerns.push(`The ${w.label} has not changed much this week.`);
  }
  for (const v of d.vitals) {
    if (v.flag.startsWith('critical')) { worse++; concerns.push(`${v.label} was well outside the normal range (latest ${v.latest}).`); }
    else if (v.flag !== 'normal') concerns.push(`${v.label} was a little outside the normal range (latest ${v.latest}).`);
  }
  if (d.vitals.length && d.vitals.every(v => v.flag === 'normal')) { better++; evidence.push('The vital signs checked at the visits were within the normal range.'); }
  const urgent = d.visits.filter(v => v.urgent);
  for (const v of urgent) {
    worse++;
    const signs = (v.redFlags ?? []).filter(r => r.present).map(r => r.sign.replace(/^Sickle cell: /, ''));
    concerns.push(`On ${dayLabel(visitDay(v))} a warning sign was noticed (${signs.join('; ') || 'see the notes'}) and acted on.`);
  }
  for (const l of d.labs.filter(x => x.flag && x.flag !== 'normal')) concerns.push(`Laboratory test: ${l.name} ${l.value} (${l.flag}).`);
  const progress: Progress = worse > 0 ? 'worse' : better > 0 && concerns.length === 0 ? 'improving' : d.visits.length || d.vitals.length || d.wounds.length ? 'stable' : 'unknown';
  return { progress, evidence, concerns };
}

export const PROGRESS_WORDS: Record<Progress, string> = {
  improving: 'improving',
  stable: 'stable',
  worse: 'needing closer attention',
  unknown: 'not yet clear from this week\'s records',
};

/** Services delivered, grouped by discipline. */
export function servicesByRole(visits: HomeCareVisit[]): { role: string; visits: number; services: string[] }[] {
  const m = new Map<string, { visits: number; services: Map<string, number> }>();
  for (const v of visits.filter(x => x.status !== 'in_progress')) {
    const role = v.memberRole || 'Team member';
    const g = m.get(role) ?? m.set(role, { visits: 0, services: new Map() }).get(role)!;
    g.visits++;
    for (const i of v.services?.items ?? []) if (i.done) g.services.set(i.text, (g.services.get(i.text) ?? 0) + 1);
    if (v.services?.other?.trim()) g.services.set(v.services.other.trim(), (g.services.get(v.services.other.trim()) ?? 0) + 1);
  }
  return [...m.entries()].map(([role, g]) => ({ role, visits: g.visits, services: [...g.services.keys()] }));
}

export function buildWeeklyDraft(d: WeekData, opts: { includeHiv: boolean }): ReportContent {
  const name = d.patient.firstName || 'the patient';
  const keep = (xs: string[]) => (opts.includeHiv ? xs : xs.filter(x => !mentionsHiv(x)));
  const notices: string[] = [];
  const { progress, evidence, concerns } = overallProgress(d);
  const roles = servicesByRole(d.visits);
  const completed = d.visits.filter(v => v.status !== 'in_progress');
  const sections: ReportSection[] = [];
  const add = (s: ReportSection) => { const lines = keep(s.lines).filter(Boolean); if (lines.length) sections.push({ ...s, lines }); };

  add({ id: 'summary', title: 'This week at a glance', lines: [
    `From ${dayLabel(d.period.start)} to ${dayLabel(d.period.end)} our team made ${plural(completed.length, 'home visit')} to ${name}${d.duties.expected ? ` (${d.duties.done + d.duties.partly} of the ${d.duties.expected} planned)` : ''}.`,
    `Overall, ${name}'s progress this week is ${PROGRESS_WORDS[progress]}.`,
    ...(d.duties.missed > 0 ? [`${plural(d.duties.missed, 'planned visit')} did not take place as scheduled; we have followed this up with the team.`] : []),
  ] });

  add({ id: 'services', title: 'Care given this week', lines: roles.map(r => `${r.role} (${plural(r.visits, 'visit')}): ${r.services.length ? r.services.slice(0, 8).join('; ') : 'visit and assessment'}.`) });

  add({ id: 'progress', title: `How ${name} is doing`, lines: [
    ...evidence,
    ...d.vitals.filter(v => v.count > 1 && v.direction !== 'insufficient').map(v => `${v.label}: latest ${v.latest}, ${v.direction === 'stable' ? 'steady through the week' : v.direction === 'rising' ? 'going up during the week' : 'coming down during the week'}.`),
    ...d.wounds.filter(w => w.measuredThisWeek > 0 && (w.status === 'unknown' || w.status === 'insufficient_data')).map(w => `The ${w.label} was measured this week; we need a few more measurements to see the trend.`),
    ...d.labs.filter(l => !l.flag || l.flag === 'normal').map(l => `${l.name}: ${l.value} (normal).`),
  ] });

  add({ id: 'concerns', title: 'Concerns and what we did', lines: concerns.length ? [
    ...concerns,
    ...completed.filter(v => v.urgent && v.notes?.trim()).map(v => `What was done: ${v.notes!.trim()}`),
  ] : ['No new concerns this week.'] });

  const nextLines = [
    ...d.goals.slice(0, 6).map(g => `Goal: ${g}`),
    ...d.nextWeek.map(n => `${n.roleLabel}${n.name ? ` (${n.name})` : ''}: ${plural(n.count, 'visit')}${n.when ? ` — ${n.when}` : ''}.`),
    ...(concerns.length ? ['The coordinator will review the concerns above with the doctor and tell you of any change to the plan.'] : ['We will continue the current plan.']),
    ...(d.reviewDate ? [`The plan will be reviewed on ${dayLabel(d.reviewDate)}.`] : []),
  ];
  add({ id: 'next', title: 'The plan for next week', lines: nextLines });

  add({ id: 'family', title: 'What you can do at home', lines: [
    ...d.medicines.slice(0, 10).map(m => `Medicine: ${m}`),
    ...d.nutrition.slice(0, 4),
    'Keep the medicines as prescribed and do not stop any without asking us.',
    'Keep the visit times free and tell us early if a visit time does not suit you.',
  ] });

  add({ id: 'help', title: 'Get help at once if', lines: [
    ...d.escalation.slice(0, 10).map(r => `${r.sign} — ${r.action}`),
    `In an emergency call ${d.emergencyNumber} or go to the nearest hospital, then tell the coordinator${d.coordinator.phone ? ` (${d.coordinator.phone})` : ''}.`,
  ] });

  sections.push({ id: 'billing', title: 'Medicines and tests', lines: [BILLING_NOTE] });

  if (d.conditions.hiv && !opts.includeHiv) notices.push('HIV information is left out of this report. Tick "Include HIV information" only if the reader is the patient (or someone the patient has agreed in writing may know).');
  if (!completed.length) notices.push('No completed visits were recorded in this period: check the visit links and the duty tracker before sending.');
  return {
    title: `${d.practice.name} — weekly home-care update`,
    greeting: d.recipientName?.trim() ? `Dear ${d.recipientName.trim()},` : `Dear ${name} and family,`,
    sections,
    closing: `With best wishes from the home-care team.${d.coordinator.name ? `\n${d.coordinator.name}, home-care coordinator` : ''}${d.coordinator.phone ? `\n${d.coordinator.phone}` : ''}`,
    progress,
    notices,
  };
}

/** The report as WhatsApp text. */
export function reportText(c: ReportContent): string {
  return [
    c.title,
    '',
    c.greeting,
    '',
    ...c.sections.flatMap(s => [`*${s.title}*`, ...s.lines.map(l => `• ${l}`), '']),
    c.closing,
  ].join('\n');
}
