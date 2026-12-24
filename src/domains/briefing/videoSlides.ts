/**
 * Video consultations in the team briefing (owner, 23 Dec 2026: the briefing
 * includes every entry made for the patient). The signed notes are already
 * in the deck as 'Teleconsultation' reviews (they are encounters); this slide
 * adds the visits themselves: the next one, the ones that did not happen, the
 * outcome, an in-person review asked for, and a follow-up invitation.
 *
 * Rules-only text built from the record. No payment, phone or reason: the
 * deck goes to the team links.
 */
import type { PatientVideoVisit } from '../teleconsult/record/patientVisits';
import { lagosDate, lagosDateTime } from '../teleconsult/timezone';
import { mentionsHiv } from '../home-care/conditions';
import type { Slide, SlideBlock } from './types';

/** Past visits shown in the table (the newest). */
export const VIDEO_VISIT_ROWS = 6;

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const aroundWords = (d: string) => lagosDate(`${d}T12:00:00+01:00`);

export function videoVisitSlides(visits: PatientVideoVisit[], opts: { hiv: boolean }): Slide[] {
  if (!visits.length) return [];
  const keep = (s: string) => opts.hiv || !mentionsHiv(s);
  const upcoming = visits.filter(v => v.upcoming);
  const past = visits.filter(v => !v.upcoming).slice(0, VIDEO_VISIT_ROWS);
  const result = (v: PatientVideoVisit) => {
    const bits = [
      v.signedAt ? 'Note signed' : v.statusLabel,
      v.inPersonNeeded ? 'in-person review asked for' : '',
      v.followUpAround ? `follow-up invited, around ${aroundWords(v.followUpAround)}` : '',
      v.outcomeNote && keep(v.outcomeNote) ? cut(v.outcomeNote, 120) : '',
    ].filter(Boolean);
    return bits.join('; ');
  };

  const blocks: SlideBlock[] = [];
  if (upcoming.length) {
    const next = upcoming[0];
    blocks.push({
      kind: 'callout', tone: 'info',
      text: `Next video consultation: ${lagosDateTime(next.startsAt)} with ${next.clinicianName} (${next.kindLabel.toLowerCase()}).`
        + (upcoming.length > 1 ? ` ${upcoming.length - 1} more booked after it.` : ''),
    });
  }
  const asked = visits.filter(v => v.inPersonNeeded && !v.upcoming).slice(0, 1)[0];
  if (asked) {
    blocks.push({ kind: 'callout', tone: 'warn', text: `At the video consultation on ${lagosDate(asked.startsAt)}, ${asked.clinicianName} asked for the patient to be seen in person.` });
  }
  if (past.length) {
    blocks.push({
      kind: 'table', heading: 'Recent video consultations',
      head: ['When', 'Doctor', 'Visit', 'Result'],
      rows: past.map(v => [lagosDateTime(v.startsAt), v.clinicianName, v.kindLabel, result(v)]),
    });
  }
  return [{
    id: 'video-visits', section: 'reviews', title: 'Video consultations',
    subtitle: `${visits.length} on record${upcoming.length ? `, ${upcoming.length} upcoming` : ''}`,
    blocks,
    notes: [
      'Signed video notes are with the doctors’ reviews, as teleconsultations.',
      ...(upcoming.length ? ['Check the patient knows the time and has the link for the next video consultation.'] : []),
    ],
  }];
}
