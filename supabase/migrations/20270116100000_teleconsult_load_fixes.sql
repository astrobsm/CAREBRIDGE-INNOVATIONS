-- Teleconsultation: fixes found by the local load test (docs/TELECONSULT_LOAD_TEST.md).
--
-- 1. THE BOOKING FORM'S RATE-LIMIT LOCK
--    app_teleconsult_intake_gate held ONE lock for the whole practice until the
--    booking (or receipt upload) committed, so every booking in the practice
--    waited for the one before it, including the slow free-time check. With 60
--    patients pressing "Book" together, a third of them hit Supabase's 3-second
--    limit for anonymous requests and saw an error. Now:
--      * the lock is per address (and form), so one address still cannot slip
--        past its own limits (5 an hour, 15 a day) by sending in parallel;
--      * the practice-wide lock is taken only when the day's bookings are
--        within 50 of the daily cap (300), so the cap still holds: it could be
--        passed only if more than 50 requests were in flight at once.
--    Double booking is still prevented by the per-clinician lock in
--    app_teleconsult_reserve and the unique slot index; neither changes.
--
-- 2. THE DIARY CLASH CHECK
--    app_teleconsult_appointment_clash looked up the appointments table's
--    columns in information_schema five times for EVERY slot it checked (a
--    day has 18 slots; a week of free times, 126). information_schema is slow
--    on a database with many tables, as production has. It now reads the same
--    facts from pg_catalog (an index lookup). Same answers, same rules.
--
-- 3. FREE TIMES WITH A LONG HISTORY
--    app_teleconsult_free_slots compared every candidate slot with EVERY
--    booking the clinician ever had (the time-overlap test could not use the
--    index). With 4,000 past bookings per clinician, one week of free times
--    took 1.8 seconds and some requests passed the 3-second limit. Each slot
--    now looks only at bookings starting within 3 hours (plus the gap) of it.
--    A booking is never longer than 3 hours (teleconsult_bookings_times), so
--    no overlapping booking is missed: same answers, using the index.
--
-- 4. AUTOMATIC DELETION IN SMALL BATCHES
--    app_teleconsult_purge did everything due in one go, inside a staff alert
--    poll, which Supabase stops after 8 seconds. With a large backlog (10,000
--    old bookings in the test) every run was stopped and rolled back, so
--    nothing was ever deleted, that poll failed, and while it ran it held the
--    lapsed holds it was closing, so bookings for those clinicians waited and
--    failed too. Now each run does at most 300 pictures, 100 transcripts, 300
--    bookings, 2,000 alert claims and 2,000 pilot invitations, and closes
--    lapsed holds last (briefly). When a run reaches a limit, the next alert
--    poll a minute or more later runs it again, until the backlog is cleared;
--    then every 6 hours as before. What is deleted, and when, does not change:
--    this includes the pilot invitations step added by 20270115100000 (deleted
--    1 year after they were used, revoked or ran out, counted in the log).
--
-- Run AFTER all the other teleconsultation files, INCLUDING
-- 20270115100000_teleconsult_pilot_invites.sql (this file replaces the
-- deletion run that file defines, and keeps its invitations step). Order:
-- 20270114100000 -> 20270115100000 -> 20270116100000. Replaces functions only
-- (and adds one small helper); no table, column or data changes. Safe to run
-- again.

DO $$
BEGIN
  IF to_regprocedure('public.app_teleconsult_intake_gate(text, text)') IS NULL THEN
    RAISE EXCEPTION 'Run 20270107100000_teleconsult_booking.sql first.';
  END IF;
  IF to_regprocedure('public.app_teleconsult_purge()') IS NULL THEN
    RAISE EXCEPTION 'Run 20270113100000_teleconsult_notify_retention.sql first.';
  END IF;
  -- The deletion run below includes the pilot's invitations step, so the pilot
  -- file must already be in place (its table, log column and functions).
  IF to_regclass('public.teleconsult_invitations') IS NULL
     OR to_regprocedure('public.app_teleconsult_create_invite(jsonb)') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
                     WHERE attrelid = 'public.teleconsult_purge_log'::regclass
                       AND attname = 'invitations' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'Run 20270115100000_teleconsult_pilot_invites.sql first (then this file).';
  END IF;
END $$;

-- ── 1. Rate limits for the anonymous forms. NULL = allowed; otherwise the reason.
CREATE OR REPLACE FUNCTION public.app_teleconsult_intake_gate(p_form TEXT, p_ip TEXT)
RETURNS TEXT
LANGUAGE plpgsql
VOLATILE
SET search_path = public, pg_temp
AS $$
DECLARE
  c_ip_per_hour CONSTANT INTEGER := 5;
  c_ip_per_day CONSTANT INTEGER := 15;
  c_ip_failed_per_hour CONSTANT INTEGER := 30;
  c_global_per_day CONSTANT INTEGER := 300;
  -- Below this many from the cap, requests from different addresses do not wait for each other.
  c_global_margin CONSTANT INTEGER := 50;
  v_hour INTEGER;
  v_day INTEGER;
  v_failed INTEGER;
  v_global INTEGER;
BEGIN
  -- One request per address (and form) at a time, until it commits: the
  -- address's own limits cannot be passed by sending in parallel.
  PERFORM pg_advisory_xact_lock(hashtext('app_teleconsult_intake:' || p_form || ':' || coalesce(p_ip, '')));
  SELECT count(*) FILTER (WHERE ok AND at > now() - interval '1 hour'),
         count(*) FILTER (WHERE ok),
         count(*) FILTER (WHERE NOT ok AND at > now() - interval '1 hour')
    INTO v_hour, v_day, v_failed
    FROM public.teleconsult_intake_log
   WHERE form = p_form AND ip = p_ip AND at > now() - interval '1 day';
  IF v_hour >= c_ip_per_hour OR v_day >= c_ip_per_day OR v_failed >= c_ip_failed_per_hour THEN
    RETURN 'rate_limited';
  END IF;
  SELECT count(*) INTO v_global FROM public.teleconsult_intake_log WHERE form = p_form AND ok AND at > now() - interval '1 day';
  IF v_global >= c_global_per_day - c_global_margin THEN
    -- Close to the daily cap: one at a time for the whole practice, and count again.
    -- (Always taken after the per-address lock, never before, so the two cannot deadlock.)
    PERFORM pg_advisory_xact_lock(hashtext('app_teleconsult_intake:' || p_form));
    SELECT count(*) INTO v_global FROM public.teleconsult_intake_log WHERE form = p_form AND ok AND at > now() - interval '1 day';
  END IF;
  IF v_global >= c_global_per_day THEN
    RETURN 'rate_limited';
  END IF;
  RETURN NULL;
END;
$$;

-- ── 2. Does a staff diary appointment of this clinician overlap [s, e)?
-- Appointments are offline-first: only what has synced can be seen here.
CREATE OR REPLACE FUNCTION public.app_teleconsult_appointment_clash(p_clinician TEXT, p_starts TIMESTAMPTZ, p_ends TIMESTAMPTZ)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rel REGCLASS := to_regclass('public.appointments');
  v_has_end BOOLEAN;
  v_clash BOOLEAN := false;
BEGIN
  IF v_rel IS NULL THEN RETURN false; END IF;
  -- The column facts come from pg_catalog (fast). A domain counts as its base
  -- type, the same answer the old column lookup gave.
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
                  WHERE a.attrelid = v_rel AND a.attname = 'clinician_id' AND a.attnum > 0 AND NOT a.attisdropped) THEN
    RETURN false;
  END IF;
  -- Only a real date/time column can be compared; anything else is skipped, not fatal.
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
                  WHERE a.attrelid = v_rel AND a.attname = 'appointment_date' AND a.attnum > 0 AND NOT a.attisdropped
                    AND (CASE WHEN t.typtype = 'd' THEN t.typbasetype ELSE t.oid END)
                        IN ('timestamptz'::regtype, 'timestamp'::regtype, 'date'::regtype))
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
                  WHERE a.attrelid = v_rel AND a.attname = 'appointment_time' AND a.attnum > 0 AND NOT a.attisdropped
                    AND (CASE WHEN t.typtype = 'd' THEN t.typbasetype ELSE t.oid END)
                        IN ('text'::regtype, 'varchar'::regtype)) THEN
    RETURN false;
  END IF;
  v_has_end := EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
                        WHERE a.attrelid = v_rel AND a.attname = 'end_time' AND a.attnum > 0 AND NOT a.attisdropped
                          AND (CASE WHEN t.typtype = 'd' THEN t.typbasetype ELSE t.oid END)
                              IN ('text'::regtype, 'varchar'::regtype));
  EXECUTE format($q$
    SELECT EXISTS (
      SELECT 1 FROM (
        SELECT ((a.appointment_date AT TIME ZONE 'Africa/Lagos')::date + a.appointment_time::time) AT TIME ZONE 'Africa/Lagos' AS s,
               %s AS end_text
          FROM public.appointments a
         WHERE a.clinician_id = $1
           AND coalesce(a.status, 'scheduled') NOT IN ('cancelled', 'no_show', 'completed', 'rescheduled')
           AND a.appointment_date IS NOT NULL
           AND a.appointment_time ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]'
           AND a.appointment_date BETWEEN $2 - interval '2 days' AND $3 + interval '2 days'
      ) x
      WHERE tstzrange(x.s, CASE WHEN x.end_text ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]' AND x.end_text::time > (x.s AT TIME ZONE 'Africa/Lagos')::time
                                THEN ((x.s AT TIME ZONE 'Africa/Lagos')::date + x.end_text::time) AT TIME ZONE 'Africa/Lagos'
                                ELSE x.s + interval '30 minutes' END, '[)')
            && tstzrange($2, $3, '[)'))
  $q$, CASE WHEN v_has_end THEN 'a.end_time' ELSE 'NULL::text' END)
  INTO v_clash USING p_clinician, p_starts, p_ends;
  RETURN coalesce(v_clash, false);
END;
$$;

-- ── 3. Free start times of one clinician, from p_from to p_to (Lagos dates).
-- p_except: a booking to ignore (the one being moved). Same as before, except
-- that each slot looks only at bookings near it (see the header).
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
  -- The longest a booking can be (CHECK teleconsult_bookings_times).
  c_longest CONSTANT INTERVAL := interval '3 hours';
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
                -- Only bookings that could touch this slot: lets the (clinician_id, starts_at) index do the work.
                AND o.starts_at > s - v_gap - c_longest
                AND o.starts_at < e + v_gap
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

-- ── 4. Automatic deletion, a batch at a time ────────────────────────────────
-- The most one run does of each kind (one place, like the keeping periods).
CREATE OR REPLACE FUNCTION public.app_teleconsult_purge_batch(p_what TEXT)
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE p_what
    WHEN 'receipt_picture' THEN 300   -- pictures blanked
    WHEN 'transcript'      THEN 100   -- bookings whose transcript is deleted
    WHEN 'unfinished'      THEN 300   -- bookings deleted, with their history
    WHEN 'alert'           THEN 2000  -- push claims
    WHEN 'invitation'      THEN 2000  -- pilot invitations (20270115100000)
  END
$$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_purge()
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pictures INTEGER := 0;
  v_transcripts INTEGER := 0;
  v_bookings INTEGER := 0;
  v_alerts INTEGER := 0;
  v_invites INTEGER := 0;
  v_ids TEXT[];
  v_gone TEXT[];
  v_more BOOLEAN;
  r RECORD;
BEGIN
  -- One run at a time.
  IF NOT pg_try_advisory_xact_lock(hashtext('app_teleconsult_purge')) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'busy');
  END IF;
  PERFORM set_config('app.teleconsult_purge', 'on', true);

  -- 1. Receipt pictures, 90 days after the decision (oldest first; a receipt
  --    staff have open right now is left for the next run).
  FOR r IN
    UPDATE public.teleconsult_payment_proofs p
       SET data = '', image_deleted_at = now()
     WHERE p.id IN (
       SELECT q.id FROM public.teleconsult_payment_proofs q
        WHERE q.status <> 'pending' AND q.image_deleted_at IS NULL
          AND q.decided_at < now() - public.app_teleconsult_keep('receipt_picture')
        ORDER BY q.decided_at
        LIMIT public.app_teleconsult_purge_batch('receipt_picture')
        FOR UPDATE SKIP LOCKED)
    RETURNING p.booking_id
  LOOP
    v_pictures := v_pictures + 1;
    PERFORM public.app_teleconsult_log(r.booking_id, 'system', NULL, NULL, 'receipt_picture_deleted', NULL);
  END LOOP;

  -- 2. Transcripts, 30 days after the note was signed.
  SELECT coalesce(array_agg(x.booking_id), '{}') INTO v_ids FROM (
    SELECT t.booking_id
      FROM public.teleconsult_transcript_parts t
      JOIN public.teleconsult_bookings b ON b.id = t.booking_id
     WHERE b.signed_at IS NOT NULL
       AND b.signed_at < now() - public.app_teleconsult_keep('transcript')
     GROUP BY t.booking_id, b.signed_at
     ORDER BY b.signed_at
     LIMIT public.app_teleconsult_purge_batch('transcript')) x;
  IF cardinality(v_ids) > 0 THEN
    FOR r IN
      WITH gone AS (
        DELETE FROM public.teleconsult_transcript_parts t WHERE t.booking_id = ANY (v_ids)
        RETURNING t.booking_id)
      SELECT booking_id, count(*) AS parts FROM gone GROUP BY booking_id
    LOOP
      v_transcripts := v_transcripts + 1;
      PERFORM public.app_teleconsult_log(r.booking_id, 'system', NULL, NULL, 'transcript_deleted',
        jsonb_build_object('parts', r.parts));
    END LOOP;
  END IF;

  -- 3. Bookings that never became a visit, 1 year after the booking time.
  SELECT coalesce(array_agg(x.id), '{}') INTO v_gone FROM (
    SELECT b.id
      FROM public.teleconsult_bookings b
     WHERE b.booking_status IN ('expired', 'cancelled', 'rescheduled', 'no_show_patient', 'no_show_clinician', 'technical_failure')
       AND b.signed_at IS NULL AND b.encounter_id IS NULL
       AND b.payment_status <> 'refund_due'
       AND greatest(b.ends_at, b.updated_at) < now() - public.app_teleconsult_keep('unfinished')
     ORDER BY greatest(b.ends_at, b.updated_at)
     LIMIT public.app_teleconsult_purge_batch('unfinished')) x;
  IF cardinality(v_gone) > 0 THEN
    DELETE FROM public.teleconsult_events WHERE booking_id = ANY (v_gone);
    DELETE FROM public.teleconsult_payment_proofs WHERE booking_id = ANY (v_gone);
    DELETE FROM public.teleconsult_transcript_parts WHERE booking_id = ANY (v_gone);
    DELETE FROM public.teleconsult_bookings WHERE id = ANY (v_gone);
    GET DIAGNOSTICS v_bookings = ROW_COUNT;
  END IF;

  -- 4. Old push claims.
  DELETE FROM public.teleconsult_alert_pushes
   WHERE event_id IN (
     SELECT a.event_id FROM public.teleconsult_alert_pushes a
      WHERE a.at < now() - public.app_teleconsult_keep('alert')
      ORDER BY a.at
      LIMIT public.app_teleconsult_purge_batch('alert'));
  GET DIAGNOSTICS v_alerts = ROW_COUNT;

  -- 5. Pilot invitations (20270115100000), 1 year after they were used,
  --    revoked or ran out. The booking keeps its own 'invitation_used' line.
  --    Same rule as that file's step 5; oldest first, a batch at a time.
  DELETE FROM public.teleconsult_invitations
   WHERE id IN (
     SELECT i.id FROM public.teleconsult_invitations i
      WHERE coalesce(i.used_at, i.revoked_at, i.expires_at) < now() - public.app_teleconsult_keep('unfinished')
      ORDER BY coalesce(i.used_at, i.revoked_at, i.expires_at)
      LIMIT public.app_teleconsult_purge_batch('invitation'));
  GET DIAGNOSTICS v_invites = ROW_COUNT;

  -- 6. Close lapsed holds, so their keeping period can start. Last, so the
  --    holds it closes are locked only for a moment (a booking for the same
  --    clinician closes them too, and would otherwise wait for this run).
  PERFORM public.app_teleconsult_expire(NULL);

  INSERT INTO public.teleconsult_purge_log (receipt_pictures, transcripts, bookings, alerts, invitations)
  VALUES (v_pictures, v_transcripts, v_bookings, v_alerts, v_invites);
  DELETE FROM public.teleconsult_purge_log WHERE at < now() - interval '2 years';

  v_more := v_pictures >= public.app_teleconsult_purge_batch('receipt_picture')
         OR v_transcripts >= public.app_teleconsult_purge_batch('transcript')
         OR v_bookings >= public.app_teleconsult_purge_batch('unfinished')
         OR v_alerts >= public.app_teleconsult_purge_batch('alert')
         OR v_invites >= public.app_teleconsult_purge_batch('invitation');
  PERFORM set_config('app.teleconsult_purge', 'off', true);
  RETURN jsonb_build_object('ok', true, 'receipt_pictures', v_pictures, 'transcripts', v_transcripts,
    'bookings', v_bookings, 'alerts', v_alerts, 'invitations', v_invites, 'more', v_more);
END;
$$;

-- Runs the purge if the last run was more than 6 hours ago, or if the last run
-- stopped at a batch limit and was more than a minute ago (catching up).
CREATE OR REPLACE FUNCTION public.app_teleconsult_purge_due()
RETURNS VOID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l public.teleconsult_purge_log%ROWTYPE;
BEGIN
  SELECT * INTO l FROM public.teleconsult_purge_log ORDER BY at DESC LIMIT 1;
  IF NOT FOUND
     OR l.at < now() - interval '6 hours'
     OR (l.at < now() - interval '1 minute'
         AND (l.receipt_pictures >= public.app_teleconsult_purge_batch('receipt_picture')
              OR l.transcripts >= public.app_teleconsult_purge_batch('transcript')
              OR l.bookings >= public.app_teleconsult_purge_batch('unfinished')
              OR l.alerts >= public.app_teleconsult_purge_batch('alert')
              OR l.invitations >= public.app_teleconsult_purge_batch('invitation'))) THEN
    PERFORM public.app_teleconsult_purge();
  END IF;
END;
$$;

-- All private helpers (CREATE OR REPLACE keeps the grants; restated for a fresh install).
REVOKE ALL ON FUNCTION public.app_teleconsult_intake_gate(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_appointment_clash(TEXT, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_free_slots(TEXT, TEXT, DATE, DATE, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_purge_batch(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_purge() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_purge_due() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
