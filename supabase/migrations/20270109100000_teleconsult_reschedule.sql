-- ============================================================================
-- Teleconsultation: rescheduling (owner's choices, 22 Dec 2026)
--
-- Builds on 20270107100000_teleconsult_booking.sql and
-- 20270108100000_teleconsult_payment.sql (run those first).
--
-- The owner chose:
--   - Patient AND staff may move a booking to a new time.
--   - The patient, on the private page (link + PIN): up to free_change_hours
--     (12 h by default) before the start, at most max_reschedules times
--     (now 2 by default; editable in Settings). After that: call the clinic.
--   - Staff (the 'book' role: doctors, nurses, admin) at any time before the
--     start, with a reason, without using up the patient's changes.
--   - Same clinician only, so the fee paid always matches.
--
-- The booking moves IN PLACE: same reference, link, PIN, receipts, payment and
-- invoice. Only starts_at/ends_at change, under the clinician's lock, to a
-- time that is free now (the booking's own old time does not count against
-- it). The trail records from and to.
--
-- New columns on teleconsult_bookings: staff_reschedule_count, moved_from.
-- Additive and idempotent: safe to run and re-run in the Supabase SQL editor.
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.teleconsult_bookings') IS NULL THEN
    RAISE EXCEPTION 'Run 20270107100000_teleconsult_booking.sql first.';
  END IF;
  IF to_regclass('public.teleconsult_payment_proofs') IS NULL THEN
    RAISE EXCEPTION 'Run 20270108100000_teleconsult_payment.sql first.';
  END IF;
END $$;

-- ── Columns and the owner's default of two changes ──────────────────────────

ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS staff_reschedule_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS moved_from TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'teleconsult_bookings_staff_moves') THEN
    ALTER TABLE public.teleconsult_bookings ADD CONSTRAINT teleconsult_bookings_staff_moves
      CHECK (staff_reschedule_count BETWEEN 0 AND 50);
  END IF;
END $$;

-- Two changes for the patient (the owner's choice). Done once, while the
-- column still has the Phase 1 default of 1: hospitals on that value move to
-- 2. A re-run changes nothing, so a 1 chosen later in Settings stays 1.
DO $$
BEGIN
  IF (SELECT column_default FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'teleconsult_settings' AND column_name = 'max_reschedules') = '1' THEN
    UPDATE public.teleconsult_settings SET max_reschedules = 2 WHERE max_reschedules = 1;
    ALTER TABLE public.teleconsult_settings ALTER COLUMN max_reschedules SET DEFAULT 2;
  END IF;
END $$;

-- ── The guard: the time may change only as a counted reschedule ─────────────

CREATE OR REPLACE FUNCTION public.app_teleconsult_bookings_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_moved BOOLEAN;
  v_patient_move BOOLEAN;
  v_staff_move BOOLEAN;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.booking_status <> 'held' OR NEW.payment_status <> 'unpaid' OR NEW.call_status <> 'not_started' THEN
      RAISE EXCEPTION 'A new teleconsultation starts held, unpaid and not started.';
    END IF;
    -- A child books with a parent or guardian.
    IF age((NEW.starts_at AT TIME ZONE 'Africa/Lagos')::date, NEW.date_of_birth) < interval '18 years'
       AND (NEW.guardian_name IS NULL OR NEW.guardian_relationship IS NULL OR NEW.guardian_phone IS NULL) THEN
      RAISE EXCEPTION 'A patient under 18 needs a parent or guardian''s name, relationship and phone.';
    END IF;
    NEW.failed_pin_attempts := 0;
    NEW.pin_failures_total := 0;
    NEW.locked_until := NULL;
    NEW.access_count := 0;
    NEW.amount_received := 0;
    NEW.reschedule_count := 0;
    NEW.staff_reschedule_count := 0;
    NEW.moved_from := NULL;
    RETURN NEW;
  END IF;

  IF NEW.reference IS DISTINCT FROM OLD.reference OR NEW.hospital_id IS DISTINCT FROM OLD.hospital_id
     OR NEW.clinician_id IS DISTINCT FROM OLD.clinician_id OR NEW.fee_quoted IS DISTINCT FROM OLD.fee_quoted
     OR NEW.patient_name IS DISTINCT FROM OLD.patient_name OR NEW.date_of_birth IS DISTINCT FROM OLD.date_of_birth
     OR NEW.phone IS DISTINCT FROM OLD.phone OR NEW.consent_hash IS DISTINCT FROM OLD.consent_hash
     OR NEW.consent_version IS DISTINCT FROM OLD.consent_version OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'The clinician, fee, patient details and consent of a teleconsultation cannot be changed.';
  END IF;

  -- The counters only ever go up by one, and only with a change of time.
  v_moved := NEW.starts_at IS DISTINCT FROM OLD.starts_at OR NEW.ends_at IS DISTINCT FROM OLD.ends_at;
  v_patient_move := NEW.reschedule_count = OLD.reschedule_count + 1 AND NEW.staff_reschedule_count = OLD.staff_reschedule_count;
  v_staff_move := NEW.staff_reschedule_count = OLD.staff_reschedule_count + 1 AND NEW.reschedule_count = OLD.reschedule_count;
  IF v_moved THEN
    IF NOT (v_patient_move OR v_staff_move) THEN
      RAISE EXCEPTION 'The time of a teleconsultation changes only by rescheduling.';
    END IF;
    IF OLD.booking_status NOT IN ('held', 'confirmed') OR NEW.booking_status IS DISTINCT FROM OLD.booking_status
       OR OLD.call_status <> 'not_started' THEN
      RAISE EXCEPTION 'Only a held or confirmed teleconsultation that has not started can be moved.';
    END IF;
    IF NEW.ends_at - NEW.starts_at IS DISTINCT FROM OLD.ends_at - OLD.starts_at THEN
      RAISE EXCEPTION 'A moved teleconsultation keeps its length.';
    END IF;
    IF NEW.moved_from IS DISTINCT FROM OLD.starts_at THEN
      RAISE EXCEPTION 'A moved teleconsultation records the time it moved from.';
    END IF;
  ELSIF NEW.reschedule_count IS DISTINCT FROM OLD.reschedule_count
     OR NEW.staff_reschedule_count IS DISTINCT FROM OLD.staff_reschedule_count
     OR NEW.moved_from IS DISTINCT FROM OLD.moved_from THEN
    RAISE EXCEPTION 'The reschedule counts of a teleconsultation change only with its time.';
  END IF;

  -- The invoice id is given once.
  IF OLD.invoice_id IS NOT NULL AND NEW.invoice_id IS DISTINCT FROM OLD.invoice_id THEN
    RAISE EXCEPTION 'The invoice of a teleconsultation cannot be changed.';
  END IF;
  -- Money received only goes up (a refund is recorded, not subtracted).
  IF NEW.amount_received < OLD.amount_received THEN
    RAISE EXCEPTION 'The money received on a teleconsultation cannot go down.';
  END IF;

  IF NEW.booking_status IS DISTINCT FROM OLD.booking_status AND NOT (
       (OLD.booking_status = 'held' AND NEW.booking_status IN ('confirmed', 'expired', 'cancelled', 'rescheduled'))
    OR (OLD.booking_status = 'expired' AND NEW.booking_status = 'confirmed')
    OR (OLD.booking_status = 'confirmed' AND NEW.booking_status IN (
          'completed', 'cancelled', 'rescheduled', 'no_show_patient', 'no_show_clinician', 'technical_failure'))) THEN
    RAISE EXCEPTION 'A teleconsultation cannot go from % to %.', OLD.booking_status, NEW.booking_status;
  END IF;

  IF NEW.payment_status IS DISTINCT FROM OLD.payment_status AND NOT (
       (OLD.payment_status = 'unpaid' AND NEW.payment_status IN ('proof_submitted', 'waived'))
    OR (OLD.payment_status = 'proof_submitted' AND NEW.payment_status IN ('confirmed', 'rejected', 'underpaid', 'refund_due'))
    OR (OLD.payment_status IN ('rejected', 'underpaid') AND NEW.payment_status IN ('proof_submitted', 'waived'))
    OR (OLD.payment_status IN ('confirmed', 'underpaid') AND NEW.payment_status = 'refund_due')
    OR (OLD.payment_status = 'refund_due' AND NEW.payment_status = 'refunded')) THEN
    RAISE EXCEPTION 'A teleconsultation payment cannot go from % to %.', OLD.payment_status, NEW.payment_status;
  END IF;

  IF NEW.call_status IS DISTINCT FROM OLD.call_status AND NOT (
       (OLD.call_status = 'not_started' AND NEW.call_status = 'patient_waiting')
    OR (OLD.call_status = 'patient_waiting' AND NEW.call_status = 'in_progress')
    OR (OLD.call_status = 'in_progress' AND NEW.call_status = 'ended')) THEN
    RAISE EXCEPTION 'A teleconsultation call cannot go from % to %.', OLD.call_status, NEW.call_status;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ── Free times, leaving out the booking being moved ─────────────────────────

-- As app_teleconsult_free_slots, but the booking p_except does not block (its
-- own time and the gap around it count as free while it is being moved).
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
        t := t + v_step;
      END LOOP;
    END LOOP;
    d := d + 1;
  END LOOP;
END;
$$;

-- The four-argument form (booking, reserve, late payments) is the same with no exception.
CREATE OR REPLACE FUNCTION public.app_teleconsult_free_slots(p_clinician TEXT, p_hospital TEXT, p_from DATE, p_to DATE)
RETURNS SETOF TIMESTAMPTZ
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT s FROM public.app_teleconsult_free_slots(p_clinician, p_hospital, p_from, p_to, NULL::text) s
$$;

-- ── What the patient's page shows (Phase 2 view + rescheduling) ─────────────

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

-- ── Moving a booking (shared by the patient and staff functions) ────────────

-- Under the clinician's lock: the new time must be free now (ignoring this
-- booking). Returns NULL when moved, else 'slot_taken'. The caller has checked
-- who may move it and has the booking row locked.
CREATE OR REPLACE FUNCTION public.app_teleconsult_move(p_booking TEXT, p_starts TIMESTAMPTZ, p_by TEXT)
RETURNS TEXT
LANGUAGE plpgsql
VOLATILE
SET search_path = public, pg_temp
AS $$
DECLARE
  b public.teleconsult_bookings%ROWTYPE;
  v_day DATE;
BEGIN
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = p_booking;
  PERFORM pg_advisory_xact_lock(hashtext('app_teleconsult_clinician:' || b.clinician_id));
  PERFORM public.app_teleconsult_expire(b.clinician_id);
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = p_booking;
  IF p_starts IS NULL OR p_starts = b.starts_at THEN RETURN 'same_time'; END IF;
  v_day := (p_starts AT TIME ZONE 'Africa/Lagos')::date;
  IF NOT EXISTS (SELECT 1 FROM public.app_teleconsult_free_slots(b.clinician_id, b.hospital_id, v_day, v_day, b.id) s
                  WHERE s = p_starts) THEN
    RETURN 'slot_taken';
  END IF;
  UPDATE public.teleconsult_bookings
     SET starts_at = p_starts,
         ends_at = p_starts + (b.ends_at - b.starts_at),
         moved_from = b.starts_at,
         reschedule_count = reschedule_count + CASE WHEN p_by = 'patient' THEN 1 ELSE 0 END,
         staff_reschedule_count = staff_reschedule_count + CASE WHEN p_by = 'staff' THEN 1 ELSE 0 END,
         -- A hold never outlives the appointment it holds.
         hold_expires_at = CASE WHEN booking_status = 'held' THEN least(hold_expires_at, p_starts) ELSE hold_expires_at END
   WHERE id = b.id;
  RETURN NULL;
END;
$$;

-- Free times for the move, seven days from p_from (Lagos dates), the current time left out.
CREATE OR REPLACE FUNCTION public.app_teleconsult_move_slots(p_booking TEXT, p_from DATE)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  b public.teleconsult_bookings%ROWTYPE;
  v_from DATE := greatest(coalesce(p_from, public.app_teleconsult_lagos_today()), public.app_teleconsult_lagos_today());
  v_slots JSONB;
BEGIN
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = p_booking;
  SELECT coalesce(jsonb_agg(s ORDER BY s), '[]'::jsonb) INTO v_slots
    FROM public.app_teleconsult_free_slots(b.clinician_id, b.hospital_id, v_from, v_from + 6, b.id) s
   WHERE s <> b.starts_at;
  RETURN jsonb_build_object('ok', true, 'from', v_from, 'to', v_from + 6, 'slots', v_slots, 'current', b.starts_at, 'server_now', now());
END;
$$;

-- ── The patient (anonymous, link + PIN) ─────────────────────────────────────

CREATE OR REPLACE FUNCTION public.app_teleconsult_reschedule_slots(p_token TEXT, p_pin TEXT, p_from DATE DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c RECORD;
  b public.teleconsult_bookings%ROWTYPE;
  v_gate JSONB;
BEGIN
  IF coalesce(p_token, '') !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_teleconsult_client();
  SELECT * INTO b FROM public.teleconsult_bookings
   WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  IF NOT FOUND OR b.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  v_gate := public.app_teleconsult_gate(b, p_pin, c.ip);
  IF v_gate IS NOT NULL THEN RETURN v_gate; END IF;
  IF NOT (public.app_teleconsult_patient_view(b) ->> 'can_reschedule')::boolean THEN
    RETURN jsonb_build_object('ok', false, 'error', 'cannot_reschedule');
  END IF;
  RETURN public.app_teleconsult_move_slots(b.id, p_from);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_patient_reschedule(p_token TEXT, p_pin TEXT, p_starts TIMESTAMPTZ)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c RECORD;
  b public.teleconsult_bookings%ROWTYPE;
  v_gate JSONB;
  v_from TIMESTAMPTZ;
  v_refused TEXT;
BEGIN
  IF coalesce(p_token, '') !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_teleconsult_client();
  SELECT * INTO b FROM public.teleconsult_bookings
   WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND OR b.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  v_gate := public.app_teleconsult_gate(b, p_pin, c.ip);
  IF v_gate IS NOT NULL THEN RETURN v_gate; END IF;
  IF NOT (public.app_teleconsult_patient_view(b) ->> 'can_reschedule')::boolean THEN
    RETURN jsonb_build_object('ok', false, 'error', 'cannot_reschedule');
  END IF;
  v_from := b.starts_at;
  v_refused := public.app_teleconsult_move(b.id, p_starts, 'patient');
  IF v_refused IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', v_refused);
  END IF;
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = b.id;
  PERFORM public.app_teleconsult_log(b.id, 'patient', NULL, NULL, 'rescheduled_by_patient',
    jsonb_build_object('from', v_from, 'to', b.starts_at), c.ip);
  RETURN public.app_teleconsult_patient_view(b);
END;
$$;

-- ── Staff (the 'book' role) ─────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.app_teleconsult_staff_move_slots(p_booking TEXT, p_from DATE DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  b public.teleconsult_bookings%ROWTYPE;
  me RECORD;
BEGIN
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = p_booking;
  IF NOT FOUND THEN RAISE EXCEPTION 'That booking was not found.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('book', b.hospital_id);
  RETURN public.app_teleconsult_move_slots(b.id, p_from);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_staff_reschedule(p_booking TEXT, p_starts TIMESTAMPTZ, p_reason TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  b public.teleconsult_bookings%ROWTYPE;
  me RECORD;
  v_reason TEXT := btrim(coalesce(p_reason, ''));
  v_from TIMESTAMPTZ;
  v_refused TEXT;
BEGIN
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = p_booking;
  IF NOT FOUND THEN RAISE EXCEPTION 'That booking was not found.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('book', b.hospital_id);
  IF length(v_reason) < 3 OR length(v_reason) > 300 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'reason');
  END IF;
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = p_booking FOR UPDATE;
  IF public.app_teleconsult_hold_lapsed(b.booking_status, b.payment_status, b.hold_expires_at)
     OR b.booking_status NOT IN ('held', 'confirmed') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_movable', 'booking_status', b.booking_status);
  END IF;
  IF b.call_status <> 'not_started' OR b.starts_at <= now() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'started');
  END IF;
  IF b.payment_status IN ('refund_due', 'refunded') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_movable', 'booking_status', b.booking_status);
  END IF;
  v_from := b.starts_at;
  v_refused := public.app_teleconsult_move(b.id, p_starts, 'staff');
  IF v_refused IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', v_refused);
  END IF;
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = b.id;
  PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name, 'rescheduled_by_staff',
    jsonb_build_object('from', v_from, 'to', b.starts_at, 'reason', left(v_reason, 300)));
  RETURN jsonb_build_object('ok', true, 'starts_at', b.starts_at, 'ends_at', b.ends_at, 'moved_from', v_from);
END;
$$;

-- ── Privileges ──────────────────────────────────────────────────────────────
GRANT SELECT (staff_reschedule_count, moved_from, reschedule_count) ON public.teleconsult_bookings TO authenticated;

REVOKE ALL ON FUNCTION public.app_teleconsult_bookings_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_free_slots(TEXT, TEXT, DATE, DATE) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_free_slots(TEXT, TEXT, DATE, DATE, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_patient_view(public.teleconsult_bookings) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_move(TEXT, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_move_slots(TEXT, DATE) FROM PUBLIC, anon, authenticated;

-- The patient's functions.
REVOKE ALL ON FUNCTION public.app_teleconsult_reschedule_slots(TEXT, TEXT, DATE) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_teleconsult_patient_reschedule(TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_reschedule_slots(TEXT, TEXT, DATE) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_patient_reschedule(TEXT, TEXT, TIMESTAMPTZ) TO anon, authenticated;

-- The staff functions: members only (the role is checked inside).
REVOKE ALL ON FUNCTION public.app_teleconsult_staff_move_slots(TEXT, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_staff_reschedule(TEXT, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_staff_move_slots(TEXT, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_staff_reschedule(TEXT, TIMESTAMPTZ, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
