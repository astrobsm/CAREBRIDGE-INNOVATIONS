/**
 * What the patient's Discharge sheet shows: the active admission (to
 * discharge), the latest discharge summary (what was given), and the
 * upcoming follow-up appointments from the diary and from the summary.
 */
import type { Admission, Appointment, DischargeSummary } from '../../../types';

export interface UpcomingVisit {
  id: string;
  date: Date;
  time?: string;
  label: string;
}

const ACTIVE_APPT = new Set(['scheduled', 'confirmed', 'checked_in']);

const startOfToday = (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate());
const valid = (d: Date) => !Number.isNaN(d.getTime());

const TYPE_LABEL: Record<string, string> = {
  follow_up: 'Follow-up visit', post_operative: 'Post-operative check', dressing_change: 'Dressing change',
  suture_removal: 'Suture removal', review: 'Review', home_visit: 'Home visit', telemedicine: 'Telemedicine',
  procedure: 'Minor procedure', pre_operative: 'Pre-operative assessment', fresh_consultation: 'Consultation',
};

export function dischargeHubState(i: {
  admissions: Admission[];
  dischargeSummaries: DischargeSummary[];
  appointments: Appointment[];
  now: Date;
}): { activeAdmission?: Admission; latestSummary?: DischargeSummary; upcoming: UpcomingVisit[] } {
  const activeAdmission = i.admissions
    .filter(a => a.status === 'active')
    .sort((a, b) => +new Date(b.admissionDate) - +new Date(a.admissionDate))[0];

  const latestSummary = [...i.dischargeSummaries]
    .filter(s => valid(new Date(s.dischargeDate)))
    .sort((a, b) => +new Date(b.dischargeDate) - +new Date(a.dischargeDate))[0];

  const today = startOfToday(i.now);
  const fromDiary: UpcomingVisit[] = i.appointments
    .filter(a => ACTIVE_APPT.has(a.status) && valid(new Date(a.appointmentDate)) && new Date(a.appointmentDate) >= today)
    .map(a => ({
      id: a.id,
      date: new Date(a.appointmentDate),
      time: a.appointmentTime,
      label: TYPE_LABEL[a.type] || a.reasonForVisit || 'Appointment',
    }));

  // Follow-ups written on the summary that are not (yet) in the diary on the same day.
  const diaryDays = new Set(fromDiary.map(v => v.date.toDateString()));
  const fromSummary: UpcomingVisit[] = (latestSummary?.followUpAppointments ?? [])
    .filter(f => f.status === 'scheduled' && valid(new Date(f.scheduledDate)) && new Date(f.scheduledDate) >= today)
    .filter(f => !diaryDays.has(new Date(f.scheduledDate).toDateString()))
    .map(f => ({ id: f.id, date: new Date(f.scheduledDate), label: [f.type, f.department].filter(Boolean).join(' · ') || 'Follow-up' }));

  const upcoming = [...fromDiary, ...fromSummary].sort((a, b) => {
    const d = +a.date - +b.date;
    return d !== 0 ? d : (a.time || '').localeCompare(b.time || '');
  });

  return { activeAdmission, latestSummary, upcoming };
}
