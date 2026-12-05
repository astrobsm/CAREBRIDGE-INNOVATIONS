/**
 * Which visit photos may go in a weekly report: those of this enrolment's
 * visits that arrived in the report's period. None is included unless the
 * clinician ticks it, at most MAX_REPORT_PHOTOS. Pure.
 */
import { lagosDate } from '../visits/schedule';
import { MAX_REPORT_PHOTOS } from '../visits/photoRules';
import type { HomeCareVisit, HomeCareVisitPhoto } from '../visits/visitTypes';

const visitDayOf = (v: Pick<HomeCareVisit, 'arrive' | 'createdAt'>) => lagosDate(v.arrive?.serverAt ?? v.arrive?.deviceAt ?? v.createdAt);

/** The week's photos (of this enrolment, visits arrived in the period), oldest first. */
export function weekPhotos(photos: HomeCareVisitPhoto[], visits: HomeCareVisit[], enrolmentId: string, period: { start: string; end: string }): HomeCareVisitPhoto[] {
  const inWeek = new Set(visits
    .filter(v => v.enrolmentId === enrolmentId)
    .filter(v => { const d = visitDayOf(v); return d >= period.start && d <= period.end; })
    .map(v => v.id));
  return photos
    .filter(p => p.enrolmentId === enrolmentId && inWeek.has(p.visitId))
    .sort((a, b) => ((a.takenAt ?? a.createdAt) < (b.takenAt ?? b.createdAt) ? -1 : 1));
}

/** Tick or untick one photo; refuses beyond the maximum. Keeps only photos offered. */
export function togglePhoto(selected: string[] | undefined, id: string, offered: string[]): { ids: string[]; refused?: string } {
  const cur = (selected ?? []).filter(x => offered.includes(x));
  if (cur.includes(id)) return { ids: cur.filter(x => x !== id) };
  if (cur.length >= MAX_REPORT_PHOTOS) return { ids: cur, refused: `At most ${MAX_REPORT_PHOTOS} photos in one report.` };
  return { ids: [...cur, id] };
}
