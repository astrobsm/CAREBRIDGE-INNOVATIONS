/**
 * Assisted analysis of the weekly report: the payload, prompt and reply
 * parsing. Pure (the network half is assistedClient.ts).
 *
 * What leaves the device: an age band and sex, the week as relative days
 * (day 1–7, never dates), the vital-sign trends, wound trend, services by
 * discipline, red flags, goals and the rules-based draft. Names of the
 * patient, the reader, team members and the coordinator are replaced by
 * placeholders; phone numbers are removed. HIV lines are dropped unless the
 * clinician ticked "include HIV"; if HIV text still leaks, nothing is sent.
 * The reply is re-identified on the device and is a suggestion only: the
 * clinician edits, approves and sends — it is never sent automatically.
 */

import { mentionsHiv } from '../conditions';
import { daysBetween, lagosDate } from '../visits/schedule';
import type { ReportContent, ReportSection } from './reportTypes';
import { overallProgress, servicesByRole, type WeekData } from './weeklyDraft';

export const REPORT_ASSISTED_SYSTEM = `You help a home-care team in Nigeria write a weekly update for a patient's family.
You receive a de-identified week of home-care records and a draft written by rules.
Improve the draft: plain, warm, professional English a family can follow; accurate to the records only; no new diagnoses, doses or promises.
Keep the next line of plan concrete (goals, visits next week, what the family should do, when to seek help at once).
Keep the placeholders [PATIENT], [READER] and [MEMBER-n] exactly as written. Never add names, dates, phone numbers or places.
Keep the reminder that medicines and laboratory tests are billed separately.
Reply with JSON only: {"sections":[{"id":string,"title":string,"lines":[string]}],"concerns":[string],"caveats":[string]}.
"concerns" are points for the clinician (not the family) that the records suggest need attention.`;

export const ageBand = (age: number | null): string => {
  if (age == null) return 'age unknown';
  if (age < 1) return 'infant';
  if (age < 5) return 'under 5';
  if (age < 13) return '5-12';
  if (age < 18) return '13-17';
  const lo = Math.floor(age / 10) * 10;
  return age >= 80 ? '80 or over' : `${lo}-${lo + 9}`;
};

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Replaces the given names (whole and each part of 3+ letters) and strips phone numbers and dates. */
export function scrubNames(text: string, names: { name: string; tag: string }[]): string {
  let out = text;
  const parts: { re: RegExp; tag: string }[] = [];
  for (const n of names) {
    const full = n.name.trim();
    if (!full) continue;
    parts.push({ re: new RegExp(`\\b${esc(full)}\\b`, 'gi'), tag: n.tag });
    for (const p of full.split(/\s+/)) if (p.replace(/\W/g, '').length >= 3) parts.push({ re: new RegExp(`\\b${esc(p)}\\b`, 'gi'), tag: n.tag });
  }
  for (const p of parts) out = out.replace(p.re, p.tag);
  return out
    .replace(/(\+?\d[\d\s-]{6,}\d)/g, '[PHONE]')
    .replace(/\b\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?\b/g, '[DATE]')
    .replace(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\w*,? \d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\w*\b/g, '[DATE]');
}

export interface AssistedNames { patient: string[]; reader?: string; members: string[]; coordinator?: string; practice?: string }

export function nameTags(n: AssistedNames): { name: string; tag: string }[] {
  const tags: { name: string; tag: string }[] = [];
  n.patient.filter(Boolean).forEach(x => tags.push({ name: x, tag: '[PATIENT]' }));
  if (n.reader) tags.push({ name: n.reader, tag: '[READER]' });
  [...new Set(n.members.filter(Boolean))].forEach((x, i) => tags.push({ name: x, tag: `[MEMBER-${i + 1}]` }));
  if (n.coordinator) tags.push({ name: n.coordinator, tag: '[COORDINATOR]' });
  // Longest first, so a full name is replaced before its parts.
  return tags.sort((a, b) => b.name.length - a.name.length);
}

export function buildReportPayload(d: WeekData, draft: ReportContent, opts: { includeHiv: boolean }) {
  const keep = (xs: string[]) => (opts.includeHiv ? xs : xs.filter(x => !mentionsHiv(x)));
  const day = (iso: string | null | undefined) => (iso ? daysBetween(d.period.start, lagosDate(iso)) + 1 : null);
  const { progress, evidence, concerns } = overallProgress(d);
  return {
    patient: { ageBand: ageBand(d.patient.ageYears), sex: d.patient.sex ?? 'unspecified', sickleCell: d.conditions.sickle, ...(opts.includeHiv && d.conditions.hiv ? { hiv: true } : {}) },
    periodDays: daysBetween(d.period.start, d.period.end) + 1,
    duties: d.duties,
    progress,
    evidence: keep(evidence),
    concerns: keep(concerns),
    services: servicesByRole(d.visits).map(r => ({ discipline: r.role, visits: r.visits, services: keep(r.services) })),
    visits: d.visits.filter(v => v.status !== 'in_progress').map(v => ({
      day: day(v.arrive?.serverAt ?? v.arrive?.deviceAt ?? v.createdAt),
      discipline: v.memberRole ?? 'team member',
      minutes: v.durationMinutes ?? null,
      urgent: v.urgent,
      redFlags: keep((v.redFlags ?? []).filter(r => r.present).map(r => r.sign)),
      notes: keep([v.notes ?? '']).join(' ').slice(0, 600),
    })),
    vitals: d.vitals.map(v => ({ label: v.label, latest: v.latest, direction: v.direction, flag: v.flag, readings: v.count })),
    wounds: d.wounds.map(w => ({ status: w.status, percentReduction: w.percentReduction, latestAreaCm2: w.latestAreaCm2, measuredThisWeek: w.measuredThisWeek })),
    labs: keep(d.labs.map(l => `${l.name} ${l.value}${l.flag ? ` (${l.flag})` : ''}`)),
    goals: keep(d.goals),
    nextWeek: d.nextWeek.map(n => ({ discipline: n.roleLabel, visits: n.count, pattern: n.when })),
    draft: draft.sections.map(s => ({ id: s.id, title: s.title, lines: keep(s.lines) })),
  };
}

/** The outgoing prompt: payload as JSON, then names / phones / dates scrubbed. */
export function buildReportPrompt(d: WeekData, draft: ReportContent, names: AssistedNames, opts: { includeHiv: boolean }): string {
  const json = JSON.stringify(buildReportPayload(d, draft, opts));
  return scrubNames(`WEEK (de-identified):\n${json}`, nameTags(names));
}

export interface ReportAssisted { sections: ReportSection[]; concerns: string[]; caveats: string[] }

export function parseReportAssisted(obj: Record<string, unknown> | null): ReportAssisted | null {
  if (!obj) return null;
  const s = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const arr = (v: unknown) => (Array.isArray(v) ? v : []);
  const sections = arr(obj.sections).slice(0, 12).map(x => {
    const o = (x ?? {}) as Record<string, unknown>;
    return { id: s(o.id, 40) || 'section', title: s(o.title, 120), lines: arr(o.lines).map(l => s(l, 800)).filter(Boolean).slice(0, 20) };
  }).filter(x => x.title && x.lines.length);
  if (!sections.length) return null;
  return {
    sections,
    concerns: arr(obj.concerns).map(x => s(x, 600)).filter(Boolean).slice(0, 10),
    caveats: arr(obj.caveats).map(x => s(x, 600)).filter(Boolean).slice(0, 10),
  };
}

/** Puts names back on the device. Unknown member tags become "the team". */
export function reidentifyReport(text: string, names: AssistedNames, firstName: string): string {
  const tags = nameTags(names);
  let out = text.replace(/\[PATIENT\]/g, firstName || 'the patient').replace(/\[READER\]/g, names.reader || 'family');
  for (const t of tags.filter(x => x.tag.startsWith('[MEMBER-') || x.tag === '[COORDINATOR]')) out = out.split(t.tag).join(t.name);
  return out.replace(/\[MEMBER-\d+\]/g, 'the team').replace(/\[COORDINATOR\]/g, 'the coordinator').replace(/\[(PHONE|DATE)\]/g, '');
}

/** The assisted sections, with the billing note kept and HIV filtered when excluded. */
export function mergeAssisted(draft: ReportContent, a: ReportAssisted, names: AssistedNames, firstName: string, opts: { includeHiv: boolean }): ReportContent {
  const keep = (xs: string[]) => (opts.includeHiv ? xs : xs.filter(x => !mentionsHiv(x)));
  const sections = a.sections.map(s => ({ ...s, title: reidentifyReport(s.title, names, firstName), lines: keep(s.lines.map(l => reidentifyReport(l, names, firstName))) })).filter(s => s.lines.length);
  const billing = draft.sections.find(s => s.id === 'billing');
  if (billing && !sections.some(s => s.id === 'billing')) sections.push(billing);
  return {
    ...draft,
    sections,
    notices: [
      ...draft.notices,
      ...a.concerns.map(c => `For the clinician: ${reidentifyReport(c, names, firstName)}`),
      ...a.caveats.map(c => `Caveat: ${reidentifyReport(c, names, firstName)}`),
      'Assisted wording: read every line against the records before approving.',
    ],
  };
}
