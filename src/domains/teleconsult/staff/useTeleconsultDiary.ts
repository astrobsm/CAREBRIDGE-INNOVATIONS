/**
 * Video consultations for the staff diary (AppointmentsPage): read online
 * from the server, refreshed every two minutes. Nothing when offline, when
 * the role cannot see them, or before the server is set up (silently: the
 * diary must keep working without them).
 */

import { useEffect, useState } from 'react';
import { canTeleconsult } from '../permissions';
import type { TeleconsultBooking } from '../types';
import { listBookings } from '../teleconsultService';

const SHOWN = new Set(['held', 'confirmed', 'completed', 'no_show_patient', 'no_show_clinician', 'technical_failure']);

export function useTeleconsultDiary(hospitalId: string | null | undefined, role: string | null | undefined): TeleconsultBooking[] {
  const [rows, setRows] = useState<TeleconsultBooking[]>([]);
  useEffect(() => {
    if (!hospitalId || !canTeleconsult(role, 'view')) { setRows([]); return; }
    let live = true;
    const load = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const from = new Date(Date.now() - 60 * 864e5).toISOString();
      const to = new Date(Date.now() + 120 * 864e5).toISOString();
      listBookings({ hospitalId, fromIso: from, toIso: to })
        .then(list => {
          if (!live) return;
          const now = Date.now();
          // An unpaid hold past its time is not in the diary.
          setRows(list.filter(b => SHOWN.has(b.booking_status)
            && !(b.booking_status === 'held' && b.payment_status === 'unpaid' && new Date(b.hold_expires_at).getTime() <= now)));
        })
        .catch(() => { /* not installed, signed out, offline: the diary carries on without them */ });
    };
    load();
    const t = setInterval(load, 120_000);
    return () => { live = false; clearInterval(t); };
  }, [hospitalId, role]);
  return rows;
}
