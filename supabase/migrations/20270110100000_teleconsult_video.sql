-- ============================================================================
-- Teleconsultation, Phase 3: the video call (owner's master prompt; LiveKit
-- Cloud chosen by the owner, 22 Dec 2026)
--
-- Builds on 20270107100000_teleconsult_booking.sql, 20270108100000_teleconsult_payment.sql
-- and 20270109100000_teleconsult_reschedule.sql (run those first).
--
-- The database decides who may join; the server function
-- (api/teleconsult-token.js) only turns a yes into a 10-minute LiveKit token.
--
--   Patient (link + PIN): only a confirmed booking whose fee is paid or
--     waived, from 15 minutes before the start to 30 minutes after the end,
--     until the call is ended. Joining puts the patient in the waiting room
--     (call 'patient_waiting'); they get a token only once the clinician has
--     admitted them (call 'in_progress'). After a drop they rejoin directly.
--   Clinician: only the booking's own clinician, same window and payment
--     rule, and only once the booking is matched to a patient record.
--     Admits the patient, may switch to audio or to a phone call, ends the call.
--   LiveKit webhook (service role only): who joined and left, recorded once
--     per event id.
--
-- No recording, no transcription, no AI. The text chat is not stored.
--
-- This file replaces NO earlier function: the booking guard and the patient
-- view stay as they are. A separate trigger keeps the room name and the
-- identities fixed once given.
--
-- New columns on teleconsult_bookings: patient_waiting_at, patient_joined_at,
--   clinician_joined_at, patient_identity, clinician_identity, ended_by_name.
--   (room_name, admitted_at, ended_at, call_mode exist since Phase 1.)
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
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'teleconsult_bookings' AND column_name = 'moved_from') THEN
    RAISE EXCEPTION 'Run 20270109100000_teleconsult_reschedule.sql first.';
  END IF;
END $$;

ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS patient_waiting_at TIMESTAMPTZ;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS patient_joined_at TIMESTAMPTZ;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS clinician_joined_at TIMESTAMPTZ;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS patient_identity TEXT;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS clinician_identity TEXT;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS ended_by_name TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS teleconsult_bookings_room_name_key
  ON public.teleconsult_bookings (room_name) WHERE room_name IS NOT NULL;

-- One row per LiveKit webhook event id (LiveKit retries; the trail records it once).
CREATE UNIQUE INDEX IF NOT EXISTS teleconsult_events_provider_id_key
  ON public.teleconsult_events ((detail ->> 'lk_id')) WHERE actor_kind = 'provider' AND detail ? 'lk_id';

-- ── The room name and the identities are given once ─────────────────────────

CREATE OR REPLACE FUNCTION public.app_teleconsult_call_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF (OLD.room_name IS NOT NULL AND NEW.room_name IS DISTINCT FROM OLD.room_name)
     OR (OLD.patient_identity IS NOT NULL AND NEW.patient_identity IS DISTINCT FROM OLD.patient_identity)
     OR (OLD.clinician_identity IS NOT NULL AND NEW.clinician_identity IS DISTINCT FROM OLD.clinician_identity)
     OR (OLD.admitted_at IS NOT NULL AND NEW.admitted_at IS DISTINCT FROM OLD.admitted_at)
     OR (OLD.ended_at IS NOT NULL AND NEW.ended_at IS DISTINCT FROM OLD.ended_at) THEN
    RAISE EXCEPTION 'The video room, identities and call times of a teleconsultation are set once.';
  END IF;
  IF NEW.call_status = 'in_progress' AND NEW.admitted_at IS NULL THEN
    RAISE EXCEPTION 'A call is in progress only once the clinician has admitted the patient.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS app_teleconsult_call_guard ON public.teleconsult_bookings;
CREATE TRIGGER app_teleconsult_call_guard
  BEFORE UPDATE ON public.teleconsult_bookings
  FOR EACH ROW EXECUTE FUNCTION public.app_teleconsult_call_guard();

-- ── Who may be in the call now ──────────────────────────────────────────────

-- NULL = may join now; otherwise why not ('not_confirmed', 'not_paid',
-- 'too_early', 'too_late', 'ended').
CREATE OR REPLACE FUNCTION public.app_teleconsult_join_refusal(b public.teleconsult_bookings)
RETURNS TEXT
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN b.booking_status <> 'confirmed' THEN 'not_confirmed'
    WHEN b.payment_status NOT IN ('confirmed', 'waived') THEN 'not_paid'
    WHEN b.call_status = 'ended' THEN 'ended'
    WHEN now() < b.starts_at - interval '15 minutes' THEN 'too_early'
    WHEN now() > b.ends_at + interval '30 minutes' THEN 'too_late'
  END
$$;

-- A random name for a room or an identity (no patient details in either).
CREATE OR REPLACE FUNCTION public.app_teleconsult_random_name(p_prefix TEXT)
RETURNS TEXT
LANGUAGE sql
VOLATILE
SET search_path = public, pg_temp
AS $$
  SELECT p_prefix || '-' || left(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), 40)
$$;

-- What the call screens need (staff screen; the patient's comes from patient_join).
CREATE OR REPLACE FUNCTION public.app_teleconsult_call_view(b public.teleconsult_bookings)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'booking_id', b.id, 'reference', b.reference,
    'starts_at', b.starts_at, 'ends_at', b.ends_at,
    'call_status', b.call_status, 'call_mode', coalesce(b.call_mode, 'video'),
    'patient_waiting_at', b.patient_waiting_at, 'admitted_at', b.admitted_at, 'ended_at', b.ended_at,
    'patient_joined_at', b.patient_joined_at, 'clinician_joined_at', b.clinician_joined_at,
    'join_opens_at', b.starts_at - interval '15 minutes', 'join_closes_at', b.ends_at + interval '30 minutes',
    'refusal', public.app_teleconsult_join_refusal(b), 'server_now', now())
$$;

-- ── The patient (anonymous, link + PIN) ─────────────────────────────────────

-- Join (and keep asking while waiting). Puts the patient in the waiting room;
-- returns the room and identity only once admitted. Safe to repeat.
CREATE OR REPLACE FUNCTION public.app_teleconsult_patient_join(p_token TEXT, p_pin TEXT)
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
  IF b.failed_pin_attempts <> 0 OR b.locked_until IS NOT NULL THEN
    UPDATE public.teleconsult_bookings SET failed_pin_attempts = 0, locked_until = NULL
     WHERE id = b.id RETURNING * INTO b;
  END IF;
  v_refused := public.app_teleconsult_join_refusal(b);
  IF v_refused IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', v_refused,
      'opens_at', b.starts_at - interval '15 minutes', 'server_now', now());
  END IF;
  IF b.patient_identity IS NULL OR b.room_name IS NULL OR b.call_status = 'not_started' THEN
    UPDATE public.teleconsult_bookings
       SET room_name = coalesce(room_name, public.app_teleconsult_random_name('tc')),
           patient_identity = coalesce(patient_identity, public.app_teleconsult_random_name('p')),
           call_status = CASE WHEN call_status = 'not_started' THEN 'patient_waiting' ELSE call_status END,
           patient_waiting_at = coalesce(patient_waiting_at, now())
     WHERE id = b.id
    RETURNING * INTO b;
    PERFORM public.app_teleconsult_log(b.id, 'patient', NULL, NULL, 'patient_waiting', NULL, c.ip);
  END IF;
  IF b.call_status = 'in_progress' THEN
    RETURN jsonb_build_object('ok', true, 'state', 'admitted', 'room', b.room_name, 'identity', b.patient_identity,
      'name', split_part(btrim(b.patient_name), ' ', 1), 'clinician_name', b.clinician_name,
      'call_mode', coalesce(b.call_mode, 'video'), 'ends_at', b.ends_at, 'server_now', now());
  END IF;
  RETURN jsonb_build_object('ok', true, 'state', 'waiting', 'clinician_name', b.clinician_name,
    'clinician_here', b.clinician_joined_at IS NOT NULL, 'starts_at', b.starts_at, 'server_now', now());
END;
$$;

-- ── The clinician (the booking's own clinician only) ────────────────────────

-- The booking, locked, after checking the caller is its clinician. Raises otherwise.
CREATE OR REPLACE FUNCTION public.app_teleconsult_my_call(p_booking TEXT)
RETURNS public.teleconsult_bookings
LANGUAGE plpgsql
VOLATILE
SET search_path = public, pg_temp
AS $$
DECLARE
  b public.teleconsult_bookings%ROWTYPE;
  me RECORD;
BEGIN
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = p_booking;
  IF NOT FOUND THEN RAISE EXCEPTION 'That booking was not found.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('view', b.hospital_id);
  IF me.id IS DISTINCT FROM b.clinician_id THEN
    RAISE EXCEPTION 'Only % can hold this video consultation.', b.clinician_name USING ERRCODE = '42501';
  END IF;
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = p_booking FOR UPDATE;
  RETURN b;
END;
$$;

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
  IF b.patient_id IS NULL THEN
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

-- The staff screen's poll: is the patient waiting?
CREATE OR REPLACE FUNCTION public.app_teleconsult_staff_call_state(p_booking TEXT)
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
  SELECT * INTO me FROM public.app_teleconsult_require('view', b.hospital_id);
  IF me.id IS DISTINCT FROM b.clinician_id THEN
    RAISE EXCEPTION 'Only % can hold this video consultation.', b.clinician_name USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('ok', true, 'call', public.app_teleconsult_call_view(b));
END;
$$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_admit(p_booking TEXT)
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
BEGIN
  b := public.app_teleconsult_my_call(p_booking);
  SELECT * INTO me FROM public.app_teleconsult_me();
  IF b.call_status = 'in_progress' THEN
    RETURN jsonb_build_object('ok', true, 'call', public.app_teleconsult_call_view(b));
  END IF;
  v_refused := public.app_teleconsult_join_refusal(b);
  IF v_refused IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', v_refused, 'call', public.app_teleconsult_call_view(b));
  END IF;
  IF b.call_status <> 'patient_waiting' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_waiting', 'call', public.app_teleconsult_call_view(b));
  END IF;
  UPDATE public.teleconsult_bookings SET call_status = 'in_progress', admitted_at = now() WHERE id = b.id RETURNING * INTO b;
  PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name, 'patient_admitted');
  RETURN jsonb_build_object('ok', true, 'call', public.app_teleconsult_call_view(b));
END;
$$;

-- Video, audio only, or a phone call instead (recorded for the clinical note).
-- Returns the room name for 'phone', so the server function closes the room.
CREATE OR REPLACE FUNCTION public.app_teleconsult_set_call_mode(p_booking TEXT, p_mode TEXT)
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
  IF p_mode IS NULL OR p_mode NOT IN ('video', 'audio', 'phone') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'mode');
  END IF;
  b := public.app_teleconsult_my_call(p_booking);
  SELECT * INTO me FROM public.app_teleconsult_me();
  IF b.call_status = 'ended' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ended', 'call', public.app_teleconsult_call_view(b));
  END IF;
  IF coalesce(b.call_mode, 'video') IS DISTINCT FROM p_mode THEN
    UPDATE public.teleconsult_bookings SET call_mode = p_mode WHERE id = b.id RETURNING * INTO b;
    PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name, 'call_mode', jsonb_build_object('mode', p_mode));
  END IF;
  -- A phone call: the server closes the video room (so the patient's page moves on).
  IF p_mode = 'phone' THEN
    RETURN jsonb_build_object('ok', true, 'room', b.room_name, 'call', public.app_teleconsult_call_view(b));
  END IF;
  RETURN jsonb_build_object('ok', true, 'call', public.app_teleconsult_call_view(b));
END;
$$;

-- End the call. Returns the room name so the server function can close the room.
CREATE OR REPLACE FUNCTION public.app_teleconsult_end_call(p_booking TEXT)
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
  IF b.call_status = 'ended' THEN
    RETURN jsonb_build_object('ok', true, 'room', b.room_name, 'call', public.app_teleconsult_call_view(b));
  END IF;
  IF b.call_status <> 'in_progress' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_started', 'call', public.app_teleconsult_call_view(b));
  END IF;
  UPDATE public.teleconsult_bookings
     SET call_status = 'ended', ended_at = now(), ended_by_name = me.name, call_mode = coalesce(call_mode, 'video')
   WHERE id = b.id RETURNING * INTO b;
  PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name, 'call_ended', jsonb_build_object('mode', b.call_mode));
  RETURN jsonb_build_object('ok', true, 'room', b.room_name, 'call', public.app_teleconsult_call_view(b));
END;
$$;

-- ── The LiveKit webhook (service role only) ─────────────────────────────────

CREATE OR REPLACE FUNCTION public.app_teleconsult_video_event(p_id TEXT, p_event TEXT, p_room TEXT, p_identity TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  b public.teleconsult_bookings%ROWTYPE;
  v_who TEXT;
  v_event TEXT;
BEGIN
  IF coalesce(p_id, '') = '' OR p_event IS NULL OR p_event NOT IN ('participant_joined', 'participant_left', 'room_finished', 'room_started') THEN
    RETURN jsonb_build_object('ok', true, 'ignored', true);
  END IF;
  SELECT * INTO b FROM public.teleconsult_bookings WHERE room_name = p_room FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', true, 'ignored', true); END IF;
  v_who := CASE WHEN p_identity IS NOT NULL AND p_identity = b.patient_identity THEN 'patient'
                WHEN p_identity IS NOT NULL AND p_identity = b.clinician_identity THEN 'clinician'
                WHEN p_identity IS NULL THEN NULL ELSE 'other' END;
  v_event := 'video_' || p_event;
  BEGIN
    INSERT INTO public.teleconsult_events (booking_id, actor_kind, event, detail)
    VALUES (b.id, 'provider', v_event, jsonb_build_object('lk_id', left(p_id, 100), 'who', v_who));
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('ok', true, 'duplicate', true);
  END;
  IF p_event = 'participant_joined' AND v_who = 'patient' AND b.patient_joined_at IS NULL THEN
    UPDATE public.teleconsult_bookings SET patient_joined_at = now() WHERE id = b.id;
  END IF;
  RETURN jsonb_build_object('ok', true);
END;
$$;

-- ── Privileges ──────────────────────────────────────────────────────────────
GRANT SELECT (patient_waiting_at, patient_joined_at, clinician_joined_at, ended_by_name)
  ON public.teleconsult_bookings TO authenticated;

REVOKE ALL ON FUNCTION public.app_teleconsult_call_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_join_refusal(public.teleconsult_bookings) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_random_name(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_call_view(public.teleconsult_bookings) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_my_call(TEXT) FROM PUBLIC, anon, authenticated;

-- The patient's function.
REVOKE ALL ON FUNCTION public.app_teleconsult_patient_join(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_patient_join(TEXT, TEXT) TO anon, authenticated;

-- The clinician's functions: members only (the clinician is checked inside).
REVOKE ALL ON FUNCTION public.app_teleconsult_staff_join(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_staff_call_state(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_admit(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_set_call_mode(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_end_call(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_staff_join(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_staff_call_state(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_admit(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_set_call_mode(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_end_call(TEXT) TO authenticated;

-- The webhook: the server only.
REVOKE ALL ON FUNCTION public.app_teleconsult_video_event(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_video_event(TEXT, TEXT, TEXT, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
