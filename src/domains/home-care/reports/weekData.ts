/**
 * The week's facts for the report, from records already read. Pure (the
 * device reads are in gatherWeek.ts), so it is tested without a database.
 *
 * Vitals: the scribe's analyseVitals over the visit vitals and any EMR sets
 * recorded in the period. Wounds: the wound monitor's computeHealingAnalytics
 * (all assessments, so the trend has history), with this week's count.
 * Labs: results in the period. Next week: expectedDuties for the 7 days after.
 */

import { analyseVitals } from '../../clinical/scribe/report/vitalsTrend';
import type { VitalSigns } from '../../../types';
import { computeHealingAnalytics } from '../../wounds/services/woundAnalytics';
import type { MonitoredWound, WoundAssessment } from '../../wounds/monitorTypes';
import { hivOn, sickleOn } from '../conditions';
import { TEAM_ROLE_LABEL, type HomeCareEnrolment, type HomeCareSettings } from '../types';
import { addDays, countDuties, dutyBoard, expectedDuties, lagosDate, readPattern } from '../visits/schedule';
import type { HomeCareVisit } from '../visits/visitTypes';
import type { WeekData, WeekLab, WeekWound } from './weeklyDraft';

export interface WeekInputs {
  e: HomeCareEnrolment;
  period: { start: string; end: string };
  now: Date;
  settings: Pick<HomeCareSettings, 'practiceName' | 'practicePhone' | 'emergencyNumber'>;
  patient: { firstName?: string; ageYears: number | null; sex?: string };
  recipientName?: string;
  visits: HomeCareVisit[];
  emrVitals?: Partial<VitalSigns>[];
  wounds?: { wound: MonitoredWound; assessments: WoundAssessment[] }[];
  labs?: WeekLab[];
  /** Active prescriptions' medicine names (EMR), added to the plan's home medicines. */
  prescribed?: string[];
}

const inPeriod = (iso: string | undefined | null, p: { start: string; end: string }) => !!iso && lagosDate(iso) >= p.start && lagosDate(iso) <= p.end;

export function visitVitalsAsSets(visits: HomeCareVisit[]): Partial<VitalSigns>[] {
  return visits.filter(v => v.vitals && v.status !== 'in_progress').map(v => {
    const x = v.vitals!;
    const at = v.leave?.serverAt ?? v.arrive?.serverAt ?? v.createdAt;
    const s: Partial<VitalSigns> = { recordedAt: new Date(at) as VitalSigns['recordedAt'] };
    if (x.sbp != null) s.bloodPressureSystolic = x.sbp;
    if (x.dbp != null) s.bloodPressureDiastolic = x.dbp;
    if (x.hr != null) s.pulse = x.hr;
    if (x.temp != null) s.temperature = x.temp;
    if (x.spo2 != null) s.oxygenSaturation = x.spo2;
    if (x.rr != null) s.respiratoryRate = x.rr;
    if (x.pain != null) s.painScore = x.pain;
    return s;
  });
}

const ageGroup = (age: number | null): WeekData['patient']['ageGroup'] => (age == null ? 'unknown' : age < 18 ? 'child' : age >= 65 ? 'older' : 'adult');

export function weekDataFrom(i: WeekInputs): WeekData {
  const { e, period } = i;
  const visits = i.visits.filter(v => v.enrolmentId === e.id && inPeriod(v.arrive?.serverAt ?? v.arrive?.deviceAt ?? v.createdAt, period));
  const sets = [...(i.emrVitals ?? []).filter(s => inPeriod(s.recordedAt ? new Date(s.recordedAt as unknown as string).toISOString() : null, period)), ...visitVitalsAsSets(visits)];
  const va = sets.length ? analyseVitals(sets, { ageYears: i.patient.ageYears, now: i.now, admitted: false }) : null;
  const vitals = (va?.rows ?? []).map(r => ({ key: String(r.key), label: r.label, latest: `${r.latest}${r.unit ? ` ${r.unit}` : ''}`, direction: r.direction, flag: r.flag, count: r.count }));

  const wounds: WeekWound[] = (i.wounds ?? []).map(({ wound, assessments }) => {
    const a = computeHealingAnalytics(assessments);
    const sorted = [...assessments].filter(x => x.assessedAt).sort((x, y) => (x.assessedAt! < y.assessedAt! ? -1 : 1));
    const last = sorted[sorted.length - 1];
    return {
      label: (wound.label || wound.woundType || 'wound').replace(/^the\s+/i, ''),
      status: a.status ?? 'unknown',
      percentReduction: typeof a.percentAreaReduction === 'number' && Number.isFinite(a.percentAreaReduction) ? a.percentAreaReduction : null,
      latestAreaCm2: typeof last?.areaCm2 === 'number' ? last.areaCm2 : null,
      measuredThisWeek: sorted.filter(x => inPeriod(x.assessedAt, period)).length,
    };
  });

  const board = dutyBoard(expectedDuties(e, period.start, period.end), visits, i.now);
  const c = countDuties(board.rows);
  const nextFrom = addDays(period.end, 1);
  const next = expectedDuties(e, nextFrom, addDays(nextFrom, 6));
  const byMember = new Map<string, { name: string; roleLabel: string; count: number }>();
  for (const s of next) {
    const g = byMember.get(s.memberKey) ?? byMember.set(s.memberKey, { name: s.memberName, roleLabel: s.roleDetail || TEAM_ROLE_LABEL[s.role] || 'Team member', count: 0 }).get(s.memberKey)!;
    g.count++;
  }
  const nextWeek = [...byMember.entries()].map(([key, g]) => {
    const m = e.team.find(t => t.id === key);
    return { ...g, when: m ? readPattern(m.visitPattern, m.visitsPerWeek).readAs : '' };
  });

  const meds = [...(e.plan.medications ?? []).map(m => [m.name, m.dose, m.frequency].filter(Boolean).join(' ')), ...(i.prescribed ?? [])];
  return {
    period,
    practice: { name: i.settings.practiceName, phone: i.settings.practicePhone },
    patient: { firstName: i.patient.firstName ?? '', ageYears: i.patient.ageYears, ageGroup: ageGroup(i.patient.ageYears), sex: i.patient.sex },
    recipientName: i.recipientName,
    coordinator: { name: e.coordinatorName, phone: e.coordinatorPhone || i.settings.practicePhone },
    visits,
    vitals,
    wounds,
    labs: (i.labs ?? []).filter(l => inPeriod(l.at, period)),
    medicines: [...new Set(meds.map(m => m.trim()).filter(Boolean))],
    problems: e.plan.problems ?? [],
    goals: e.plan.goals ?? [],
    nutrition: [...(e.diet?.summary ?? []), ...(e.diet?.instructions ? [e.diet.instructions] : [])],
    escalation: (e.plan.escalation ?? []).map(r => ({ sign: r.sign, action: r.action })),
    nextWeek,
    duties: { expected: c.total, done: c.done, partly: c.partly, missed: c.overdue },
    reviewDate: e.schedule.reviewDate,
    conditions: { hiv: hivOn(e.plan.conditions), sickle: sickleOn(e.plan.conditions) },
    emergencyNumber: i.settings.emergencyNumber || '112',
  };
}
