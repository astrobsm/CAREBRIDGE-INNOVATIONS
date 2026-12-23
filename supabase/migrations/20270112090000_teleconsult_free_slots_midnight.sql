-- Teleconsultation fix: finding free times never finished when a clinician's
-- hours ended close to midnight.
--
-- app_teleconsult_free_slots stepped through the day with a TIME value. A TIME
-- wraps past midnight (23:30 + 30 minutes = 00:00), so with hours ending
-- between 23:50 and 23:59 (the default 20-minute slot and 10-minute gap) the
-- loop started again from midnight and never ended: the booking page waited
-- for ever and that clinician could not be booked. The loop now stops when
-- the next step would wrap. Nothing else changes.
--
-- Run AFTER 20270109100000_teleconsult_reschedule.sql. Safe to run again.
-- Replaces only the five-argument app_teleconsult_free_slots (the
-- four-argument form calls it).

DO $$
BEGIN
  IF to_regprocedure('public.app_teleconsult_free_slots(text, text, date, date, text)') IS NULL THEN
    RAISE EXCEPTION 'Run 20270109100000_teleconsult_reschedule.sql first.';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_free_slots(p_clinician TEXT, p_hospital TEXT, p_from DATE, p_to DATE, p_except TEXT)
RETURNS SETOF TIMESTAMPTZ
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  cfg public.teleconsult_settings%ROWTYPE;
  cl public.teleconsult_clinicians%ROWTYPE;
  d DATE;
  w RECORD;
  t TIME;
  s TIMESTAMPTZ;
  e TIMESTAMPTZ;
  v_slot INTERVAL;
  v_step INTERVAL;
  v_gap INTERVAL;
  v_earliest TIMESTAMPTZ;
  v_latest TIMESTAMPTZ;
BEGIN
  SELECT * INTO cfg FROM public.teleconsult_settings WHERE hospital_id = p_hospital;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT * INTO cl FROM public.teleconsult_clinicians WHERE hospital_id = p_hospital AND user_id = p_clinician AND active;
  IF NOT FOUND THEN RETURN; END IF;
  v_slot := make_interval(mins => cfg.slot_minutes);
  v_gap := make_interval(mins => cfg.gap_minutes);
  v_step := v_slot + v_gap;
  v_earliest := now() + make_interval(hours => cfg.min_lead_hours);
  v_latest := now() + make_interval(days => cfg.max_days_ahead);
  IF p_to - p_from > 62 THEN p_to := p_from + 62; END IF;

  d := p_from;
  WHILE d <= p_to LOOP
    FOR w IN
      SELECT a.start_time, a.end_time FROM public.teleconsult_availability a
       WHERE a.clinician_id = p_clinician AND a.hospital_id = p_hospital AND a.active
         AND ((a.kind = 'weekly' AND a.weekday = extract(dow FROM d)) OR (a.kind = 'opening' AND a.on_date = d))
       ORDER BY a.start_time
    LOOP
      t := w.start_time;
      WHILE t + v_slot <= w.end_time AND t + v_slot > t LOOP
        s := (d + t) AT TIME ZONE 'Africa/Lagos';
        e := s + v_slot;
        IF s >= v_earliest AND s <= v_latest
           AND NOT EXISTS (
             SELECT 1 FROM public.teleconsult_availability b
              WHERE b.clinician_id = p_clinician AND b.hospital_id = p_hospital AND b.active AND b.kind = 'block'
                AND d BETWEEN b.on_date AND coalesce(b.until_date, b.on_date)
                AND (b.start_time IS NULL OR (t < b.end_time AND t + v_slot > b.start_time)))
           AND NOT (cl.follows_weekly_sessions AND EXISTS (
             SELECT 1 FROM public.teleconsult_fixed_sessions f
              WHERE f.weekday = extract(dow FROM d) AND t < f.end_time AND t + v_slot > f.start_time))
           AND NOT EXISTS (
             SELECT 1 FROM public.teleconsult_bookings o
              WHERE o.clinician_id = p_clinician
                AND o.id IS DISTINCT FROM p_except
                AND public.app_teleconsult_is_active(o.booking_status, o.payment_status, o.hold_expires_at)
                AND tstzrange(o.starts_at - v_gap, o.ends_at + v_gap, '[)') && tstzrange(s, e, '[)'))
           AND NOT public.app_teleconsult_appointment_clash(p_clinician, s, e) THEN
          RETURN NEXT s;
        END IF;
        -- A TIME wraps past midnight (23:30 + 30 min = 00:00), so without this
        -- the loop never ends when the hours finish close to midnight.
        EXIT WHEN t + v_step <= t;
        t := t + v_step;
      END LOOP;
    END LOOP;
    d := d + 1;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.app_teleconsult_free_slots(TEXT, TEXT, DATE, DATE, TEXT) FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
