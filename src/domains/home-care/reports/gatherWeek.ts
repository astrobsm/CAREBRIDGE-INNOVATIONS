/**
 * Reads the week from this device (the scribe's gatherCaseRecord, the wound
 * monitor, cached visits) and hands it to the pure weekDataFrom.
 */

import { db } from '../../../database/db';
import type { Patient } from '../../../types';
import { gatherCaseRecord } from '../../clinical/scribe/report/gather';
import { labRequestsAsInvestigations } from '../../clinician-assistant/services/recordExtraction';
import { allSeries, buildSeries } from '../../results/series';
import { ageProfile } from '../ageProfile';
import type { HomeCareEnrolment, HomeCareSettings } from '../types';
import { lagosDate } from '../visits/schedule';
import { weekDataFrom } from './weekData';
import type { WeekData, WeekLab } from './weeklyDraft';

export async function gatherWeek(args: {
  e: HomeCareEnrolment;
  patient: Patient;
  period: { start: string; end: string };
  settings: Pick<HomeCareSettings, 'practiceName' | 'practicePhone' | 'emergencyNumber'>;
  recipientName?: string;
  now?: Date;
}): Promise<WeekData> {
  const { e, patient, period } = args;
  const now = args.now ?? new Date();
  const [rec, visits] = await Promise.all([
    gatherCaseRecord(patient.id, { now, hospitalId: e.hospitalId }).catch(() => null),
    db.homeCareVisits.where('enrolmentId').equals(e.id).toArray().catch(() => []),
  ]);
  const wounds = await Promise.all((rec?.wounds ?? []).filter(w => (w as { status?: string }).status !== 'archived').map(async wound => ({
    wound,
    assessments: await db.woundAssessments.where('woundId').equals(wound.id).toArray().catch(() => []),
  })));
  const labs: WeekLab[] = [];
  if (rec) {
    try {
      const series = allSeries(buildSeries([...rec.investigations, ...labRequestsAsInvestigations(rec.labRequests)], { sex: patient.gender }));
      for (const s of series) {
        for (const pt of s.points) {
          const day = lagosDate(pt.at);
          if (day < period.start || day > period.end) continue;
          labs.push({ name: s.label, value: `${pt.comparator ?? ''}${pt.value}${s.unit ? ` ${s.unit}` : ''}`, flag: pt.flag, at: pt.at });
        }
      }
    } catch { /* results unreadable: the report goes without them */ }
  }
  const prescribed = (rec?.sources.prescriptions ?? [])
    // Current prescriptions only: not cancelled or superseded, and written in the last 30 days.
    .filter(p => p.status !== 'cancelled' && !p.supersededAt && now.getTime() - new Date(p.prescribedAt).getTime() < 30 * 86_400_000)
    .flatMap(p => (p.medications ?? []).map(m => m.name))
    .filter((x): x is string => !!x);
  const age = ageProfile(patient.dateOfBirth, now).age;
  return weekDataFrom({
    e, period, now, settings: args.settings,
    patient: { firstName: patient.firstName, ageYears: age ? age.years : null, sex: patient.gender },
    recipientName: args.recipientName,
    visits,
    emrVitals: rec?.vitals ?? [],
    wounds,
    labs,
    prescribed,
  });
}
