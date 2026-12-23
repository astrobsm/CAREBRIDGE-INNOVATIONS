-- Teleconsultation Phase 5: hardening.
--
--   * Fix: app_teleconsult_reschedule_slots read the booking without locking
--     it, so wrong PINs sent at the same moment were counted as one. Twelve
--     parallel guesses counted as two and never locked the link. It now locks
--     the row like every other link + PIN function.
--   * The rate limits take the caller's address from cf-connecting-ip first
--     (set by the platform's edge and not by the browser), then the first
--     x-forwarded-for entry as before.
--   * Staff can close a link, issue a new link (with a new PIN), or set a new
--     PIN (master prompt section 10). Each is logged. The new link and PIN are
--     shown to the staff member once and never stored in readable form.
--   * Call events with no patient details: the pre-call safety checks were
--     done, the emergency panel was opened, an in-person review was asked for.
--   * Receipt pictures for the payments roles only (master prompt section 10).
--     Every member could read them from the table. Staff keep the receipt's
--     details; the picture comes through app_teleconsult_proof_image, which
--     checks the role and logs each view. The sender's network address and
--     browser are no longer readable by staff either.
--
-- Run AFTER the booking, payment, reschedule, video and clinical files.
-- Additive and safe to run again. Replaces app_teleconsult_client() and
-- app_teleconsult_reschedule_slots() with fixed versions (same signatures).

DO $$
BEGIN
  IF to_regclass('public.teleconsult_bookings') IS NULL THEN
    RAISE EXCEPTION 'Run 20270107100000_teleconsult_booking.sql first.';
  END IF;
  IF to_regprocedure('public.app_teleconsult_move_slots(text, date)') IS NULL THEN
    RAISE EXCEPTION 'Run 20270109100000_teleconsult_reschedule.sql first.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'teleconsult_bookings' AND column_name = 'signed_at') THEN
    RAISE EXCEPTION 'Run 20270111100000_teleconsult_clinical.sql first.';
  END IF;
END $$;

-- ── The caller's address, for the rate limits ───────────────────────────────
-- cf-connecting-ip is written by the edge in front of the API; a browser
-- cannot set it. The first x-forwarded-for entry can be chosen by the sender.
CREATE OR REPLACE FUNCTION public.app_teleconsult_client()
RETURNS TABLE (ip TEXT, user_agent TEXT)
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_headers JSON;
BEGIN
  BEGIN
    v_headers := nullif(current_setting('request.headers', true), '')::json;
  EXCEPTION WHEN OTHERS THEN
    v_headers := NULL;
  END;
  ip := nullif(left(btrim(split_part(coalesce(
          nullif(btrim(v_headers ->> 'cf-connecting-ip'), ''),
          nullif(btrim(v_headers ->> 'x-forwarded-for'), ''),
          v_headers ->> 'x-real-ip', ''), ',', 1)), 64), '');
  user_agent := left(v_headers ->> 'user-agent', 300);
  RETURN NEXT;
END;
$$;

-- ── Fix: lock the booking while its PIN is checked ──────────────────────────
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
   WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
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

-- ── Staff: close a link, issue a new one, set a new PIN ─────────────────────

-- The caller may manage this booking's link (the roles that may cancel it).
CREATE OR REPLACE FUNCTION public.app_teleconsult_link_staff(p_booking TEXT, p_reason TEXT)
RETURNS TABLE (booking_id TEXT, actor_id TEXT, actor_name TEXT, reason TEXT)
LANGUAGE plpgsql
VOLATILE
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
  b public.teleconsult_bookings%ROWTYPE;
  v_reason TEXT := btrim(coalesce(p_reason, ''));
BEGIN
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = p_booking FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'That teleconsultation was not found.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('view', b.hospital_id);
  IF NOT (public.app_teleconsult_role_can(me.role, 'book') OR public.app_teleconsult_role_can(me.role, 'payments')) THEN
    RAISE EXCEPTION 'Your role cannot change a patient''s link.' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_reason) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'Give the reason.'; END IF;
  booking_id := b.id; actor_id := me.id; actor_name := me.name; reason := v_reason;
  RETURN NEXT;
END;
$$;

-- Four random digits.
CREATE OR REPLACE FUNCTION public.app_teleconsult_random_pin()
RETURNS TEXT
LANGUAGE sql
VOLATILE
SET search_path = public, pg_temp
AS $$
  SELECT lpad((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint % 10000)::text, 4, '0')
$$;

-- Close the link: it answers like an unknown link from now on.
CREATE OR REPLACE FUNCTION public.app_teleconsult_revoke_link(p_booking TEXT, p_reason TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s RECORD;
BEGIN
  SELECT * INTO s FROM public.app_teleconsult_link_staff(p_booking, p_reason);
  UPDATE public.teleconsult_bookings SET revoked_at = now(), revoked_reason = 'revoked'
   WHERE id = s.booking_id AND revoked_at IS NULL;
  PERFORM public.app_teleconsult_log(s.booking_id, 'staff', s.actor_id, s.actor_name, 'link_revoked_by_staff',
    jsonb_build_object('reason', left(s.reason, 300)));
  RETURN jsonb_build_object('ok', true);
END;
$$;

-- A new link AND a new PIN (the old link stops working at once). Also the way
-- back for a link closed after too many wrong PINs. Shown once to staff.
CREATE OR REPLACE FUNCTION public.app_teleconsult_reissue_link(p_booking TEXT, p_reason TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s RECORD;
  v_token TEXT := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_salt TEXT := replace(gen_random_uuid()::text, '-', '');
  v_pin TEXT := public.app_teleconsult_random_pin();
BEGIN
  SELECT * INTO s FROM public.app_teleconsult_link_staff(p_booking, p_reason);
  UPDATE public.teleconsult_bookings SET
    token_hash = encode(sha256(convert_to(v_token, 'UTF8')), 'hex'),
    pin_salt = v_salt,
    pin_hash = encode(sha256(convert_to(v_salt || ':' || v_pin, 'UTF8')), 'hex'),
    failed_pin_attempts = 0, pin_failures_total = 0, locked_until = NULL,
    revoked_at = NULL, revoked_reason = NULL
  WHERE id = s.booking_id;
  PERFORM public.app_teleconsult_log(s.booking_id, 'staff', s.actor_id, s.actor_name, 'link_reissued',
    jsonb_build_object('reason', left(s.reason, 300)));
  RETURN jsonb_build_object('ok', true, 'token', v_token, 'pin', v_pin);
END;
$$;

-- A new PIN on the same link (the patient forgot it, or it is locked).
-- A closed link needs a new link instead: whoever has it may know the PIN.
CREATE OR REPLACE FUNCTION public.app_teleconsult_reset_pin(p_booking TEXT, p_reason TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s RECORD;
  b public.teleconsult_bookings%ROWTYPE;
  v_salt TEXT := replace(gen_random_uuid()::text, '-', '');
  v_pin TEXT := public.app_teleconsult_random_pin();
BEGIN
  SELECT * INTO s FROM public.app_teleconsult_link_staff(p_booking, p_reason);
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = s.booking_id;
  IF b.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'link_closed');
  END IF;
  UPDATE public.teleconsult_bookings SET
    pin_salt = v_salt,
    pin_hash = encode(sha256(convert_to(v_salt || ':' || v_pin, 'UTF8')), 'hex'),
    failed_pin_attempts = 0, locked_until = NULL
  WHERE id = s.booking_id;
  PERFORM public.app_teleconsult_log(s.booking_id, 'staff', s.actor_id, s.actor_name, 'pin_reset',
    jsonb_build_object('reason', left(s.reason, 300)));
  RETURN jsonb_build_object('ok', true, 'pin', v_pin);
END;
$$;

-- ── Call events from the clinician's page (no patient details) ──────────────
CREATE OR REPLACE FUNCTION public.app_teleconsult_call_event(p_booking TEXT, p_event TEXT)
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
  IF p_event IS NULL OR p_event NOT IN ('safety_checked', 'emergency_opened', 'in_person_needed') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'event');
  END IF;
  b := public.app_teleconsult_my_booking(p_booking);
  SELECT * INTO me FROM public.app_teleconsult_me();
  PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name, p_event, NULL);
  RETURN jsonb_build_object('ok', true, 'at', now());
END;
$$;

-- ── Receipt pictures: the payments roles only ─────────────────────────────
CREATE OR REPLACE FUNCTION public.app_teleconsult_proof_image(p_proof TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  p public.teleconsult_payment_proofs%ROWTYPE;
  me RECORD;
BEGIN
  SELECT * INTO p FROM public.teleconsult_payment_proofs WHERE id = p_proof;
  IF NOT FOUND THEN RAISE EXCEPTION 'That receipt was not found.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('payments', p.hospital_id);
  PERFORM public.app_teleconsult_log(p.booking_id, 'staff', me.id, me.name, 'receipt_viewed', NULL);
  RETURN jsonb_build_object('ok', true, 'mime', p.mime, 'data', p.data);
END;
$$;

-- Every column but the picture, the network address and the browser.
REVOKE SELECT ON public.teleconsult_payment_proofs FROM authenticated;
GRANT SELECT (id, booking_id, hospital_id, payer_name, amount_claimed, paid_on, reference, note, mime, bytes,
              width, height, image_sha256, same_image_as, late, status, decided_amount, for_refund,
              decided_at, decided_by, decided_by_name, decision_note, created_at, updated_at)
  ON public.teleconsult_payment_proofs TO authenticated;

-- ── Privileges ──────────────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.app_teleconsult_client() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_link_staff(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_random_pin() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.app_teleconsult_reschedule_slots(TEXT, TEXT, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_reschedule_slots(TEXT, TEXT, DATE) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.app_teleconsult_revoke_link(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_reissue_link(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_reset_pin(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_call_event(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_proof_image(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_revoke_link(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_reissue_link(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_reset_pin(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_call_event(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_proof_image(TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
