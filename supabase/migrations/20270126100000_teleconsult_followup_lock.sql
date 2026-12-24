-- Teleconsultation: a follow-up stays with the same doctor (20270126100000).
--
-- A follow-up invitation (teleconsult_invitations.from_booking_id set, from
-- 20270118200000) names the doctor who saw the patient. Before this file the
-- booking page preselected that doctor but the patient could pick another, and
-- the server accepted it. Now the server refuses another doctor
-- (error 'invite_clinician') while the invitation's doctor still takes video
-- consultations at the hospital. If that doctor has stopped (or the invitation
-- names no doctor), any doctor may still be chosen, so the invitation is never
-- left unusable. Pilot invitations (no from_booking_id) are unchanged.
--
-- Only app_teleconsult_reserve is redefined. Every line of its previous version
-- (20270120100000_teleconsult_tidy.sql) is kept, in order; one block is added
-- after the follow-up kind check. No table or data changes.
--
-- Run AFTER 20270122100000_teleconsult_feedback.sql. Safe to run again.

DO $$
BEGIN
  IF to_regclass('public.teleconsult_feedback') IS NULL THEN
    RAISE EXCEPTION 'Run 20270122100000_teleconsult_feedback.sql first (then this file).';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'app_teleconsult_reserve'
       AND p.prosrc LIKE '%v_inv.visit_kind IS NOT NULL%'
  ) THEN
    RAISE EXCEPTION 'Run 20270120100000_teleconsult_tidy.sql first (then this file).';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_reserve(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c RECORD;
  cfg public.teleconsult_settings%ROWTYPE;
  cl public.teleconsult_clinicians%ROWTYPE;
  v_ip TEXT;
  v_gate TEXT;
  v_problem TEXT;
  v_start TIMESTAMPTZ;
  v_end TIMESTAMPTZ;
  v_fee NUMERIC;
  v_ref TEXT;
  v_id TEXT := gen_random_uuid()::text;
  v_token TEXT := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_salt TEXT := replace(gen_random_uuid()::text, '-', '');
  v_phone_key TEXT;
  v_holds INTEGER;
  v_tries INTEGER := 0;
  v_hold TIMESTAMPTZ;
  v_minor BOOLEAN;
  c_min_fill_seconds CONSTANT INTEGER := 8;
  c_holds_per_phone CONSTANT INTEGER := 2;
  v_invite TEXT := nullif(btrim(coalesce(p_payload ->> 'invite', '')), '');
  v_inv public.teleconsult_invitations%ROWTYPE;
BEGIN
  SELECT * INTO c FROM public.app_teleconsult_client();
  v_ip := coalesce(c.ip, 'unknown');
  DELETE FROM public.teleconsult_intake_log WHERE at < now() - interval '30 days';

  v_gate := public.app_teleconsult_intake_gate('reserve', v_ip);
  IF v_gate IS NOT NULL THEN
    INSERT INTO public.teleconsult_intake_log (form, ok, reason, ip, user_agent) VALUES ('reserve', false, v_gate, v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', v_gate);
  END IF;

  -- Honeypot or too fast for a person: answer as if it worked, store nothing.
  IF btrim(coalesce(p_payload ->> 'website', '')) <> ''
     OR coalesce(CASE WHEN (p_payload ->> 'fillSeconds') ~ '^[0-9]{1,6}(\.[0-9]+)?$' THEN (p_payload ->> 'fillSeconds')::numeric END,
                 c_min_fill_seconds) < c_min_fill_seconds THEN
    INSERT INTO public.teleconsult_intake_log (form, ok, reason, ip, user_agent)
    VALUES ('reserve', false, CASE WHEN btrim(coalesce(p_payload ->> 'website', '')) <> '' THEN 'honeypot' ELSE 'too_fast' END, v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', true, 'reference', public.app_teleconsult_reference(), 'token', v_token,
                              'hold_expires_at', now() + interval '60 minutes');
  END IF;

  v_problem := public.app_teleconsult_reserve_problem(p_payload - 'invite');
  IF v_problem IS NOT NULL THEN
    INSERT INTO public.teleconsult_intake_log (form, ok, reason, ip, user_agent) VALUES ('reserve', false, 'bad_payload', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
  END IF;

  IF NOT public.app_teleconsult_ready(p_payload ->> 'hospitalId') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'closed');
  END IF;
  SELECT * INTO cfg FROM public.teleconsult_settings WHERE hospital_id = p_payload ->> 'hospitalId';
  SELECT * INTO cl FROM public.teleconsult_clinicians
   WHERE public_id = (p_payload ->> 'clinicianId')::uuid AND hospital_id = cfg.hospital_id AND active;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'clinician');
  END IF;
  -- The fee is the server's, never the page's.
  v_fee := CASE p_payload ->> 'visitKind' WHEN 'new' THEN cl.fee_new ELSE cl.fee_follow_up END;
  IF v_fee IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_offered');
  END IF;

  v_start := (p_payload ->> 'startsAt')::timestamptz;
  v_end := v_start + make_interval(mins => cfg.slot_minutes);
  v_phone_key := public.app_teleconsult_phone_key(p_payload -> 'patient' ->> 'phone');

  -- Pilot invitations. Locked until this booking commits, so one invitation
  -- makes one booking. Unknown, used, expired, revoked, another hospital's or
  -- another phone's: all get the same answer.
  IF v_invite IS NOT NULL THEN
    IF v_invite ~ '^[0-9a-f]{64}$' THEN
      SELECT * INTO v_inv FROM public.teleconsult_invitations
       WHERE token_hash = encode(sha256(convert_to(v_invite, 'UTF8')), 'hex') FOR UPDATE;
    END IF;
    IF v_inv.id IS NULL OR v_inv.hospital_id <> cfg.hospital_id OR v_inv.used_at IS NOT NULL
       OR v_inv.revoked_at IS NOT NULL OR v_inv.expires_at <= now() OR v_inv.phone_key <> v_phone_key THEN
      INSERT INTO public.teleconsult_intake_log (form, ok, reason, ip, user_agent) VALUES ('reserve', false, 'invite_invalid', v_ip, c.user_agent);
      RETURN jsonb_build_object('ok', false, 'error', 'invite_invalid');
    END IF;
  ELSIF cfg.invite_only THEN
    INSERT INTO public.teleconsult_intake_log (form, ok, reason, ip, user_agent) VALUES ('reserve', false, 'invite_required', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'invite_required');
  END IF;

  -- A follow-up invitation decides the kind of visit, and so the fee, whatever
  -- the page sent (20270120100000). The rest of the function reads the kind
  -- from the payload, so the payload is corrected here.
  IF v_inv.visit_kind IS NOT NULL AND p_payload ->> 'visitKind' IS DISTINCT FROM v_inv.visit_kind THEN
    p_payload := jsonb_set(p_payload, '{visitKind}', to_jsonb(v_inv.visit_kind));
    v_fee := CASE p_payload ->> 'visitKind' WHEN 'new' THEN cl.fee_new ELSE cl.fee_follow_up END;
    IF v_fee IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'error', 'not_offered');
    END IF;
  END IF;

  -- A follow-up invitation is with the doctor who saw the patient
  -- (20270126100000): another doctor is refused while that doctor still takes
  -- video consultations at this hospital. When they no longer do (or the
  -- invitation names no doctor), any doctor may be chosen.
  IF v_inv.from_booking_id IS NOT NULL AND v_inv.clinician_id IS NOT NULL
     AND cl.user_id IS DISTINCT FROM v_inv.clinician_id
     AND EXISTS (SELECT 1 FROM public.teleconsult_clinicians x
                  WHERE x.hospital_id = cfg.hospital_id AND x.user_id = v_inv.clinician_id AND x.active) THEN
    INSERT INTO public.teleconsult_intake_log (form, ok, reason, ip, user_agent) VALUES ('reserve', false, 'invite_clinician', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'invite_clinician');
  END IF;

  -- One reserve at a time per clinician, so two people cannot take one slot.
  PERFORM pg_advisory_xact_lock(hashtext('app_teleconsult_clinician:' || cl.user_id));
  PERFORM public.app_teleconsult_expire(cl.user_id);

  -- At most two unpaid holds per phone number, so nobody can block the diary.
  SELECT count(*) INTO v_holds FROM public.teleconsult_bookings b
   WHERE b.phone_key = v_phone_key AND b.booking_status = 'held' AND b.payment_status = 'unpaid' AND b.hold_expires_at > now();
  IF v_holds >= c_holds_per_phone THEN
    INSERT INTO public.teleconsult_intake_log (form, ok, reason, ip, user_agent) VALUES ('reserve', false, 'too_many_holds', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'too_many_holds');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.app_teleconsult_free_slots(cl.user_id, cfg.hospital_id,
                   (v_start AT TIME ZONE 'Africa/Lagos')::date, (v_start AT TIME ZONE 'Africa/Lagos')::date) s
                  WHERE s = v_start) THEN
    INSERT INTO public.teleconsult_intake_log (form, ok, reason, ip, user_agent) VALUES ('reserve', false, 'slot_taken', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'slot_taken');
  END IF;

  v_hold := now() + make_interval(mins => cfg.pay_window_minutes);
  v_minor := age((v_start AT TIME ZONE 'Africa/Lagos')::date, (p_payload -> 'patient' ->> 'dateOfBirth')::date) < interval '18 years';
  LOOP
    v_tries := v_tries + 1;
    v_ref := public.app_teleconsult_reference();
    BEGIN
      INSERT INTO public.teleconsult_bookings (
        id, reference, hospital_id, clinician_id, clinician_name, visit_kind,
        patient_name, date_of_birth, sex, phone, phone_key, email, hospital_number,
        guardian_name, guardian_relationship, guardian_phone, reason,
        starts_at, ends_at, fee_quoted, token_hash, pin_salt, pin_hash, hold_expires_at,
        consent_version, consent_hash, consent_at, safety_confirmed_at, created_ip, created_user_agent)
      VALUES (
        v_id, v_ref, cfg.hospital_id, cl.user_id, cl.display_name, p_payload ->> 'visitKind',
        btrim(p_payload -> 'patient' ->> 'fullName'), (p_payload -> 'patient' ->> 'dateOfBirth')::date,
        p_payload -> 'patient' ->> 'sex', btrim(p_payload -> 'patient' ->> 'phone'), v_phone_key,
        nullif(btrim(coalesce(p_payload -> 'patient' ->> 'email', '')), ''),
        nullif(btrim(coalesce(p_payload -> 'patient' ->> 'hospitalNumber', '')), ''),
        CASE WHEN v_minor THEN btrim(p_payload -> 'guardian' ->> 'name') END,
        CASE WHEN v_minor THEN btrim(p_payload -> 'guardian' ->> 'relationship') END,
        CASE WHEN v_minor THEN btrim(p_payload -> 'guardian' ->> 'phone') END,
        btrim(p_payload ->> 'reason'),
        v_start, v_end, v_fee,
        encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), v_salt,
        encode(sha256(convert_to(v_salt || ':' || (p_payload ->> 'pin'), 'UTF8')), 'hex'),
        v_hold, p_payload -> 'consent' ->> 'version', p_payload -> 'consent' ->> 'hash', now(), now(),
        c.ip, c.user_agent);
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      -- The slot index means someone else holds this start (cannot happen under
      -- the lock, kept as the backstop); a reference clash just tries again.
      IF EXISTS (SELECT 1 FROM public.teleconsult_bookings b
                  WHERE b.clinician_id = cl.user_id AND b.starts_at = v_start AND b.booking_status IN ('held', 'confirmed')) THEN
        RETURN jsonb_build_object('ok', false, 'error', 'slot_taken');
      END IF;
      IF v_tries >= 5 THEN RAISE; END IF;
    END;
  END LOOP;

  PERFORM public.app_teleconsult_log(v_id, 'patient', NULL, NULL, 'reserved',
    jsonb_build_object('reference', v_ref, 'visit_kind', p_payload ->> 'visitKind'), c.ip);
  INSERT INTO public.teleconsult_intake_log (form, ok, reason, ip, user_agent, reference) VALUES ('reserve', true, 'held', v_ip, c.user_agent, v_ref);

  IF v_inv.id IS NOT NULL THEN
    UPDATE public.teleconsult_invitations SET used_at = now(), booking_id = v_id WHERE id = v_inv.id;
    PERFORM public.app_teleconsult_log(v_id, 'patient', NULL, NULL, 'invitation_used',
      jsonb_build_object('invitation', v_inv.id, 'invited_by', v_inv.created_by_name, 'invited_at', v_inv.created_at), c.ip);
    -- The record staff chose when they invited the patient.
    IF v_inv.patient_id IS NOT NULL THEN
      UPDATE public.teleconsult_bookings SET patient_id = v_inv.patient_id WHERE id = v_id;
      PERFORM public.app_teleconsult_log(v_id, 'staff', v_inv.created_by, v_inv.created_by_name, 'patient_linked',
        jsonb_build_object('previous', NULL, 'via', 'invitation'));
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', true, 'reference', v_ref, 'token', v_token,
    'starts_at', v_start, 'ends_at', v_end, 'amount', v_fee, 'hold_expires_at', v_hold,
    'clinician_name', cl.display_name,
    'bank', jsonb_build_object('bank_name', cfg.bank_name, 'account_name', cfg.account_name, 'account_number', cfg.account_number));
END;
$$;

REVOKE ALL ON FUNCTION public.app_teleconsult_reserve(JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_reserve(JSONB) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
