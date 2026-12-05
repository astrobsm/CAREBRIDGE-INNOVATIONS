/**
 * The duty board for some enrolments over one week: expected duties from the
 * plan, the visits cached on this device (refreshed from the cloud when
 * online), and the chases / commendations logged.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../../database';
import type { HomeCareEnrolment } from '../../types';
import { addDays, dutyBoard, expectedDuties, thisWeek, type DutyBoard } from '../schedule';
import { refreshVisits, visitsRefreshedAt } from '../visitService';

export function useDuties(enrolments: HomeCareEnrolment[] | undefined, weekOffset = 0, now: Date = new Date()) {
  const ids = useMemo(() => (enrolments ?? []).map(e => e.id), [enrolments]);
  const key = ids.join(',');
  const visits = useLiveQuery(() => (ids.length ? db.homeCareVisits.where('enrolmentId').anyOf(ids).toArray() : []), [key]);
  const events = useLiveQuery(() => (ids.length ? db.homeCareDutyEvents.where('enrolmentId').anyOf(ids).toArray() : []), [key]);
  const [refreshedAt, setRefreshedAt] = useState<string | null>(visitsRefreshedAt);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async (enrolmentId?: string) => {
    setRefreshing(true);
    try { await refreshVisits({ enrolmentId }); setRefreshedAt(visitsRefreshedAt()); setRefreshError(null); }
    catch (e) { setRefreshError(e instanceof Error ? e.message : 'Could not refresh visits'); }
    finally { setRefreshing(false); }
  };
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const single = ids.length === 1 ? ids[0] : undefined;
  useEffect(() => {
    if (!ids.length) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    void refreshRef.current(single);
  }, [key, single]); // eslint-disable-line react-hooks/exhaustive-deps

  const minute = Math.floor(now.getTime() / 60_000);
  const week = useMemo(() => {
    const w = thisWeek(now);
    return { from: addDays(w.from, weekOffset * 7), to: addDays(w.to, weekOffset * 7), today: w.today };
  }, [minute, weekOffset]); // eslint-disable-line react-hooks/exhaustive-deps

  const board: DutyBoard | null = useMemo(() => {
    if (!enrolments || !visits || !events) return null;
    const slots = enrolments.flatMap(e => expectedDuties(e, week.from, week.to));
    const inWeek = visits; // matching only uses each slot's own week
    return dutyBoard(slots, inWeek, new Date(minute * 60_000), events);
  }, [enrolments, visits, events, week, minute]);

  return { board, visits: visits ?? [], events: events ?? [], week, refresh, refreshing, refreshedAt, refreshError };
}
