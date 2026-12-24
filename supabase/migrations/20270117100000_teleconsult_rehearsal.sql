-- Teleconsultation: practice bookings (rehearsal mode).
--
-- Staff who may book can make a PRACTICE booking: a pretend patient (the
-- name and phone are filled in with made-up values and can be changed), a
-- start a few minutes from now, and the normal private link and PIN. A phone
-- can then walk the whole patient path (pay, upload any picture, waiting
-- room, video call) and the clinician can write and sign the note. Used for
-- the real-phone test sheet and staff training before the pilot.
--
-- A practice booking:
--   * never takes or blocks a real time: it is left out of the free times and
--     of the one-booking-per-time rule, and ignores the clinician's hours, the
--     daily cap, the per-address limits and "booking open";
--   * is never matched to a patient record, never gets an invoice, and its
--     signed note is not written to any record (the app marks it practice-...);
--   * is shown with a PRACTICE label to staff (hidden from the lists unless
--     "Show practice" is on, and from the diary) and to the patient's page;
--   * still raises staff alerts (useful for testing phone notifications), and
--     the alert says "Practice";
--   * is deleted automatically 7 days after its start time, whatever happened
--     to it, with its history, receipts and transcript.
--
-- Run AFTER 20270116100000_teleconsult_load_fixes.sql (this file replaces the
-- deletion run that file defines and keeps every one of its steps). Adds one
-- column, one log column, one trigger and one function; replaces seven
-- functions, each copied from its latest version with the practice lines
-- added. Safe to run again.

DO $$
BEGIN
  IF to_regprocedure('public.app_teleconsult_purge_batch(text)') IS NULL
     OR to_regclass('public.teleconsult_invitations') IS NULL THEN
    RAISE EXCEPTION 'Run 20270116100000_teleconsult_load_fixes.sql first (then this file).';
  END IF;
END $$;

-- ── 1. The practice flag ────────────────────────────────────────────────────
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS is_rehearsal BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.teleconsult_purge_log ADD COLUMN IF NOT EXISTS practice INTEGER NOT NULL DEFAULT 0;
GRANT SELECT (is_rehearsal) ON public.teleconsult_bookings TO authenticated;

-- One booking per clinician per start, for REAL bookings only: a practice
-- booking can never stop a patient booking a time (or the other way round).
CREATE UNIQUE INDEX IF NOT EXISTS teleconsult_bookings_one_active_real_slot
  ON public.teleconsult_bookings (clinician_id, starts_at)
  WHERE booking_status IN ('held', 'confirmed') AND NOT is_rehearsal;
DROP INDEX IF EXISTS public.teleconsult_bookings_one_active_slot;
CREATE INDEX IF NOT EXISTS teleconsult_bookings_practice_idx
  ON public.teleconsult_bookings (starts_at) WHERE is_rehearsal;

-- A practice booking stays practice, and never touches a patient record or
-- the accounts. Fires for the definer functions too.
CREATE OR REPLACE FUNCTION public.app_teleconsult_rehearsal_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.is_rehearsal IS DISTINCT FROM OLD.is_rehearsal THEN
    RAISE EXCEPTION 'A booking cannot become, or stop being, a practice booking.';
  END IF;
  IF NEW.is_rehearsal THEN
    IF NEW.patient_id IS NOT NULL OR NEW.appointment_id IS NOT NULL THEN
      RAISE EXCEPTION 'A practice booking is never matched to a patient record.';
    END IF;
    IF NEW.encounter_id IS NOT NULL AND NEW.encounter_id NOT LIKE 'practice-%' THEN
      RAISE EXCEPTION 'A practice note is never written to a patient record.';
    END IF;
    -- Confirming a practice payment gives it no invoice.
    NEW.invoice_id := NULL;
  ELSIF NEW.encounter_id LIKE 'practice-%' THEN
    RAISE EXCEPTION 'Only a practice booking has a practice note.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS teleconsult_bookings_rehearsal_guard ON public.teleconsult_bookings;
CREATE TRIGGER teleconsult_bookings_rehearsal_guard
  BEFORE INSERT OR UPDATE ON public.teleconsult_bookings
  FOR EACH ROW EXECUTE FUNCTION public.app_teleconsult_rehearsal_guard();

-- ── 2. Keeping period and batch size (one place each) ──────────────────────
CREATE OR REPLACE FUNCTION public.app_teleconsult_keep(p_what TEXT)
RETURNS INTERVAL
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE p_what
    WHEN 'receipt_picture' THEN interval '90 days'   -- after the receipt was decided
    WHEN 'transcript'      THEN interval '30 days'   -- after the note was signed
    WHEN 'unfinished'      THEN interval '1 year'    -- after the booking time
    WHEN 'alert'           THEN interval '30 days'   -- the push claims
    WHEN 'practice'        THEN interval '7 days'    -- practice bookings, after their start (20270117100000)
  END
$$;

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
    WHEN 'practice'        THEN 300   -- practice bookings, with their history (20270117100000)
  END
$$;

-- ── 3. Make a practice booking (staff who may book) ─────────────────────────
-- Returns the private link's token and the PIN, shown once (only hashes are kept).
CREATE OR REPLACE FUNCTION public.app_teleconsult_create_rehearsal(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
  c RECORD;
  cfg public.teleconsult_settings%ROWTYPE;
  cl public.teleconsult_clinicians%ROWTYPE;
  k TEXT;
  v_hospital TEXT := btrim(coalesce(p ->> 'hospitalId', ''));
  v_clinician TEXT := btrim(coalesce(p ->> 'clinicianId', ''));
  v_kind TEXT := coalesce(nullif(btrim(coalesce(p ->> 'visitKind', '')), ''), 'new');
  v_minutes INTEGER := 5;
  v_name TEXT := coalesce(nullif(btrim(coalesce(p ->> 'patientName', '')), ''), 'Practice Patient');
  v_phone TEXT := coalesce(nullif(btrim(coalesce(p ->> 'phone', '')), ''), '08000000000');
  v_key TEXT;
  v_start TIMESTAMPTZ;
  v_end TIMESTAMPTZ;
  v_fee NUMERIC;
  v_ref TEXT;
  v_id TEXT := gen_random_uuid()::text;
  v_token TEXT := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_salt TEXT := replace(gen_random_uuid()::text, '-', '');
  v_pin TEXT := public.app_teleconsult_random_pin();
  v_tries INTEGER := 0;
  c_per_day CONSTANT INTEGER := 50;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'payload');
  END IF;
  FOR k IN SELECT jsonb_object_keys(p) LOOP
    IF k NOT IN ('hospitalId', 'clinicianId', 'visitKind', 'inMinutes', 'patientName', 'phone') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'payload', 'detail', k);
    END IF;
  END LOOP;
  IF char_length(v_hospital) NOT BETWEEN 1 AND 80 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'payload', 'detail', 'hospitalId');
  END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('book', v_hospital);

  IF p ? 'inMinutes' THEN
    IF coalesce(p ->> 'inMinutes', '') !~ '^[0-9]{1,3}$' OR (p ->> 'inMinutes')::int NOT BETWEEN 1 AND 240 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'payload', 'detail', 'inMinutes');
    END IF;
    v_minutes := (p ->> 'inMinutes')::int;
  END IF;
  IF v_kind NOT IN ('new', 'follow_up') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'payload', 'detail', 'visitKind');
  END IF;
  IF char_length(v_name) NOT BETWEEN 2 AND 120 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'payload', 'detail', 'patientName');
  END IF;
  v_key := public.app_teleconsult_phone_key(v_phone);
  IF v_key IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'payload', 'detail', 'phone');
  END IF;

  SELECT * INTO cfg FROM public.teleconsult_settings WHERE hospital_id = v_hospital;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_set_up');
  END IF;
  SELECT * INTO cl FROM public.teleconsult_clinicians
   WHERE hospital_id = v_hospital AND user_id = v_clinician AND active;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'clinician');
  END IF;
  -- Enough for any honest rehearsal; stops a runaway button filling the lists.
  IF (SELECT count(*) FROM public.teleconsult_bookings b
       WHERE b.hospital_id = v_hospital AND b.is_rehearsal AND b.created_at > now() - interval '1 day') >= c_per_day THEN
    RETURN jsonb_build_object('ok', false, 'error', 'too_many');
  END IF;

  -- The clinician's fee, so paying is practised with a real-looking amount.
  v_fee := coalesce(CASE v_kind WHEN 'new' THEN cl.fee_new ELSE cl.fee_follow_up END, cl.fee_new, cl.fee_follow_up, 1000);
  v_start := date_trunc('minute', now()) + make_interval(mins => v_minutes);
  v_end := v_start + make_interval(mins => cfg.slot_minutes);
  SELECT * INTO c FROM public.app_teleconsult_client();

  LOOP
    v_tries := v_tries + 1;
    v_ref := public.app_teleconsult_reference();
    BEGIN
      INSERT INTO public.teleconsult_bookings (
        id, reference, hospital_id, clinician_id, clinician_name, visit_kind,
        patient_name, date_of_birth, sex, phone, phone_key, reason,
        starts_at, ends_at, fee_quoted, token_hash, pin_salt, pin_hash, hold_expires_at,
        consent_version, consent_hash, consent_at, safety_confirmed_at, created_ip, created_user_agent, is_rehearsal)
      VALUES (
        v_id, v_ref, v_hospital, cl.user_id, cl.display_name, v_kind,
        v_name, DATE '1990-01-01', 'female', v_phone, v_key,
        'Practice booking for staff training. Not a real patient.',
        v_start, v_end, v_fee,
        encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), v_salt,
        encode(sha256(convert_to(v_salt || ':' || v_pin, 'UTF8')), 'hex'),
        now() + make_interval(mins => cfg.pay_window_minutes),
        'practice', encode(sha256(convert_to('practice', 'UTF8')), 'hex'), now(), now(),
        c.ip, c.user_agent, true);
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      IF v_tries >= 5 THEN RAISE; END IF;   -- a reference clash: try another
    END;
  END LOOP;

  PERFORM public.app_teleconsult_log(v_id, 'staff', me.id, me.name, 'practice_created',
    jsonb_build_object('reference', v_ref, 'in_minutes', v_minutes));
  RETURN jsonb_build_object('ok', true, 'id', v_id, 'reference', v_ref, 'token', v_token, 'pin', v_pin,
    'starts_at', v_start, 'ends_at', v_end, 'amount', v_fee);
END;
$$;

-- ── 4. Free times ignore practice bookings ──────────────────────────────────
-- Copied from 20270116100000 with one line added.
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
                AND NOT o.is_rehearsal  -- practice bookings never take a real time (20270117100000)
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

-- ── 5. The clinician joins and signs a practice call without a patient record ─
-- Copied from 20270110100000 and 20270111100000 with the practice lines added.
CREATE OR REPLACE FUNCTION public.app_teleconsult_staff_join(p_booking TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  b public.teleconsult_bookings%ROWTYPE;
  me RECORD;
  v_refused TEXT;
  v_first BOOLEAN;
BEGIN
  b := public.app_teleconsult_my_call(p_booking);
  SELECT * INTO me FROM public.app_teleconsult_me();
  v_refused := public.app_teleconsult_join_refusal(b);
  IF v_refused IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', v_refused, 'call', public.app_teleconsult_call_view(b));
  END IF;
  v_first := b.clinician_joined_at IS NULL;
  IF b.patient_id IS NULL AND NOT b.is_rehearsal THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_matched', 'call', public.app_teleconsult_call_view(b));
  END IF;
  UPDATE public.teleconsult_bookings
     SET room_name = coalesce(room_name, public.app_teleconsult_random_name('tc')),
         clinician_identity = coalesce(clinician_identity, public.app_teleconsult_random_name('s')),
         clinician_joined_at = coalesce(clinician_joined_at, now())
   WHERE id = b.id
  RETURNING * INTO b;
  -- The first time only: rejoins after a drop are in the video events.
  IF v_first THEN
    PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name, 'clinician_joined');
  END IF;
  RETURN jsonb_build_object('ok', true, 'room', b.room_name, 'identity', b.clinician_identity,
    'name', b.clinician_name, 'call', public.app_teleconsult_call_view(b));
END;
$$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_sign(p_booking TEXT, p_encounter TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  b public.teleconsult_bookings%ROWTYPE;
  me RECORD;
BEGIN
  b := public.app_teleconsult_my_call(p_booking);
  SELECT * INTO me FROM public.app_teleconsult_me();
  IF coalesce(p_encounter, '') !~ '^[A-Za-z0-9_-]{8,64}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'shape');
  END IF;
  IF b.signed_at IS NOT NULL THEN
    IF b.encounter_id = p_encounter THEN RETURN public.app_teleconsult_clinical_view(b); END IF;
    RETURN jsonb_build_object('ok', false, 'error', 'already_signed');
  END IF;
  IF b.call_status <> 'ended' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'call_open');
  END IF;
  IF b.identity_checked_at IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'identity_not_checked');
  END IF;
  IF b.patient_id IS NULL AND NOT b.is_rehearsal THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_matched');
  END IF;
  -- A practice note is marked practice-... and written to no record; a real one never is.
  IF b.is_rehearsal <> (p_encounter LIKE 'practice-%') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'shape');
  END IF;
  IF b.booking_status NOT IN ('confirmed', 'technical_failure') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'status', 'booking_status', b.booking_status);
  END IF;
  UPDATE public.teleconsult_bookings
     SET encounter_id = p_encounter, signed_at = now(), signed_by_name = me.name,
         booking_status = CASE WHEN booking_status = 'confirmed' THEN 'completed' ELSE booking_status END
   WHERE id = b.id
  RETURNING * INTO b;
  PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name, 'note_signed', jsonb_build_object('encounter', p_encounter));
  RETURN public.app_teleconsult_clinical_view(b);
END;
$$;

-- ── 6. The patient's page and the staff alerts say "practice" ──────────────
-- Copied from 20270109100000 and 20270113100000 with one line added to each.
CREATE OR REPLACE FUNCTION public.app_teleconsult_patient_view(b public.teleconsult_bookings)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  cfg public.teleconsult_settings%ROWTYPE;
  v_status TEXT := b.booking_status;
  v_cl public.teleconsult_clinicians%ROWTYPE;
  v_hospital TEXT;
  v_proof public.teleconsult_payment_proofs%ROWTYPE;
  v_free_change BOOLEAN;
  v_can_cancel BOOLEAN;
  v_max INTEGER;
  v_can_move BOOLEAN;
BEGIN
  SELECT * INTO cfg FROM public.teleconsult_settings WHERE hospital_id = b.hospital_id;
  SELECT * INTO v_cl FROM public.teleconsult_clinicians WHERE hospital_id = b.hospital_id AND user_id = b.clinician_id;
  IF to_regclass('public.hospitals') IS NOT NULL THEN
    EXECUTE 'SELECT name::text FROM public.hospitals WHERE id::text = $1' INTO v_hospital USING b.hospital_id;
  END IF;
  IF public.app_teleconsult_hold_lapsed(b.booking_status, b.payment_status, b.hold_expires_at) THEN
    v_status := 'expired';
  END IF;
  SELECT * INTO v_proof FROM public.teleconsult_payment_proofs
   WHERE booking_id = b.id AND status = 'accepted' ORDER BY decided_at DESC LIMIT 1;
  v_free_change := b.starts_at - now() >= make_interval(hours => coalesce(cfg.free_change_hours, 12));
  v_can_cancel := (v_status = 'held' AND b.payment_status IN ('unpaid', 'rejected', 'underpaid'))
               OR (v_status = 'confirmed' AND b.payment_status IN ('confirmed', 'waived') AND v_free_change);
  v_max := coalesce(cfg.max_reschedules, 2);
  -- The patient may move a held or confirmed booking, not yet started, early
  -- enough, while changes are left (same clinician; staff can always help).
  v_can_move := v_status IN ('held', 'confirmed') AND b.call_status = 'not_started' AND v_free_change
                AND b.payment_status NOT IN ('refund_due', 'refunded')
                AND b.reschedule_count < v_max AND coalesce(v_cl.active, false);
  RETURN jsonb_build_object(
    'ok', true,
    'practice', b.is_rehearsal,
    'reference', b.reference,
    'patient_name', b.patient_name,
    'hospital_name', v_hospital,
    'clinician', jsonb_build_object('name', b.clinician_name, 'title', v_cl.title, 'mdcn_number', v_cl.mdcn_number),
    'visit_kind', b.visit_kind,
    'starts_at', b.starts_at,
    'ends_at', b.ends_at,
    'booking_status', v_status,
    'payment_status', b.payment_status,
    'call_status', b.call_status,
    'amount', b.fee_quoted,
    'amount_received', b.amount_received,
    'balance', greatest(b.fee_quoted - b.amount_received, 0),
    'hold_expires_at', b.hold_expires_at,
    'bank', CASE WHEN v_status IN ('held', 'expired') AND b.payment_status IN ('unpaid', 'rejected', 'underpaid', 'proof_submitted')
                 THEN jsonb_build_object('bank_name', cfg.bank_name, 'account_name', cfg.account_name, 'account_number', cfg.account_number)
            END,
    'can_upload', v_status IN ('held', 'expired') AND b.payment_status IN ('unpaid', 'rejected', 'underpaid', 'proof_submitted'),
    'proofs', public.app_teleconsult_proof_list(b.id),
    'review_target_minutes', coalesce(cfg.review_target_minutes, 120),
    'receipt', CASE WHEN b.payment_status IN ('confirmed', 'refund_due', 'refunded') AND b.amount_received > 0 THEN jsonb_build_object(
                 'amount', b.amount_received,
                 'payer_name', v_proof.payer_name,
                 'paid_on', v_proof.paid_on,
                 'reference', v_proof.reference,
                 'confirmed_at', coalesce(b.payment_confirmed_at, v_proof.decided_at),
                 'confirmed_by', coalesce(b.payment_confirmed_by_name, v_proof.decided_by_name)) END,
    'refunded_at', b.refunded_at,
    'can_cancel', v_can_cancel,
    'cancel_refunds', v_can_cancel AND b.payment_status = 'confirmed',
    'free_change_hours', coalesce(cfg.free_change_hours, 12),
    'can_reschedule', v_can_move,
    'reschedules_left', greatest(v_max - b.reschedule_count, 0),
    'moved_from', b.moved_from,
    'emergency_number', coalesce(cfg.emergency_number, '112'),
    'server_now', now());
END;
$$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_alerts(p_after BIGINT DEFAULT 0)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
  v_items JSONB;
BEGIN
  SELECT * INTO me FROM public.app_teleconsult_require('view', NULL);
  -- Housekeeping rides on the poll (at most every 6 hours). A failed run
  -- never stops the alerts; the next poll tries again.
  BEGIN
    PERFORM public.app_teleconsult_purge_due();
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'teleconsult purge failed: %', SQLERRM;
  END;

  SELECT coalesce(jsonb_agg(x.item ORDER BY x.id DESC), '[]'::jsonb) INTO v_items FROM (
    SELECT e.id, jsonb_build_object(
             'id', e.id, 'at', e.at, 'event', e.event, 'booking_id', b.id, 'reference', b.reference,
             'starts_at', b.starts_at, 'clinician_id', b.clinician_id, 'clinician_name', b.clinician_name,
             'for_me', b.clinician_id = me.id,
             'practice', b.is_rehearsal) AS item
      FROM public.teleconsult_events e
      JOIN public.teleconsult_bookings b ON b.id = e.booking_id
     WHERE e.actor_kind = 'patient'
       AND e.at > now() - interval '7 days'
       AND e.id > coalesce(p_after, 0)
       AND e.event IN ('reserved', 'proof_submitted', 'cancelled_by_patient', 'rescheduled_by_patient', 'patient_waiting')
       AND public.app_teleconsult_alert_for(e.event, me.role, me.id, b.clinician_id)
       AND public.app_teleconsult_hospital_ok(b.hospital_id)
     ORDER BY e.id DESC
     LIMIT 50) x;
  RETURN jsonb_build_object('ok', true, 'items', v_items);
END;
$$;

-- ── 7. Automatic deletion: practice bookings 7 days after their start ───────
-- Copied from 20270116100000. Every earlier step is unchanged (including the
-- pilot invitations); step 5b is new, and the log and catch-up count it.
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
  v_practice INTEGER := 0;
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

  -- 5b. Practice bookings (20270117100000), 7 days after their start time,
  --     whatever happened to them, with their history, receipts and
  --     transcript. Oldest first, a batch at a time.
  SELECT coalesce(array_agg(x.id), '{}') INTO v_gone FROM (
    SELECT b.id
      FROM public.teleconsult_bookings b
     WHERE b.is_rehearsal
       AND b.starts_at < now() - public.app_teleconsult_keep('practice')
     ORDER BY b.starts_at
     LIMIT public.app_teleconsult_purge_batch('practice')) x;
  IF cardinality(v_gone) > 0 THEN
    DELETE FROM public.teleconsult_events WHERE booking_id = ANY (v_gone);
    DELETE FROM public.teleconsult_payment_proofs WHERE booking_id = ANY (v_gone);
    DELETE FROM public.teleconsult_transcript_parts WHERE booking_id = ANY (v_gone);
    DELETE FROM public.teleconsult_bookings WHERE id = ANY (v_gone);
    GET DIAGNOSTICS v_practice = ROW_COUNT;
  END IF;

  -- 6. Close lapsed holds, so their keeping period can start. Last, so the
  --    holds it closes are locked only for a moment (a booking for the same
  --    clinician closes them too, and would otherwise wait for this run).
  PERFORM public.app_teleconsult_expire(NULL);

  INSERT INTO public.teleconsult_purge_log (receipt_pictures, transcripts, bookings, alerts, invitations, practice)
  VALUES (v_pictures, v_transcripts, v_bookings, v_alerts, v_invites, v_practice);
  DELETE FROM public.teleconsult_purge_log WHERE at < now() - interval '2 years';

  v_more := v_pictures >= public.app_teleconsult_purge_batch('receipt_picture')
         OR v_transcripts >= public.app_teleconsult_purge_batch('transcript')
         OR v_bookings >= public.app_teleconsult_purge_batch('unfinished')
         OR v_alerts >= public.app_teleconsult_purge_batch('alert')
         OR v_invites >= public.app_teleconsult_purge_batch('invitation')
         OR v_practice >= public.app_teleconsult_purge_batch('practice');
  PERFORM set_config('app.teleconsult_purge', 'off', true);
  RETURN jsonb_build_object('ok', true, 'receipt_pictures', v_pictures, 'transcripts', v_transcripts,
    'bookings', v_bookings, 'alerts', v_alerts, 'invitations', v_invites, 'practice', v_practice, 'more', v_more);
END;
$$;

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
              OR l.invitations >= public.app_teleconsult_purge_batch('invitation')
              OR l.practice >= public.app_teleconsult_purge_batch('practice'))) THEN
    PERFORM public.app_teleconsult_purge();
  END IF;
END;
$$;

-- ── Privileges (CREATE OR REPLACE keeps grants; restated for a fresh install) ─
REVOKE ALL ON FUNCTION public.app_teleconsult_rehearsal_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_keep(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_purge_batch(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_free_slots(TEXT, TEXT, DATE, DATE, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_patient_view(public.teleconsult_bookings) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_purge() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_purge_due() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_create_rehearsal(JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_staff_join(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_sign(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_alerts(BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_create_rehearsal(JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_staff_join(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_sign(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_alerts(BIGINT) TO authenticated;

NOTIFY pgrst, 'reload schema';
