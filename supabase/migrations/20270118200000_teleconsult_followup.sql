-- Teleconsultation: invite the patient for a video follow-up, from the call.
--
-- After signing the note, the clinician (or a hospital administrator) can
-- invite the patient back for a follow-up by video:
--   * The invitation is a pilot invitation (20270115100000), made from the
--     booking on the server: the patient's phone number and name, the matched
--     patient record and the same doctor are taken from the booking, never
--     from the page. It works whether or not booking is by invitation only.
--   * It is marked as a follow-up (visit_kind 'follow_up'), remembers the
--     booking it came from, and carries a suggested date ("around", 1, 2, 4
--     or 6 weeks from today, Lagos time). The suggestion is shown to the
--     patient; it does not limit which times they can book.
--   * It lasts until 14 days after the suggested date (at least 14 days, as
--     other invitations), is used once, for that phone number, and staff can
--     revoke it from the Invitations tab like any invitation.
--   * One open follow-up invitation per booking. Practice (rehearsal)
--     bookings never make a real invitation: they are refused.
--   * Logged on the original booking ('followup_invited').
--   * The booking page shows the patient that this is a follow-up, with the
--     suggested date, and offers the follow-up fee only (when the doctor has
--     one). The fee itself is still decided on the server from the kind of
--     visit, as before.
--
-- No new table. Three columns on teleconsult_invitations; the deletion run is
-- unchanged (invitations go 1 year after they were used, revoked or ran out).
--
-- Run AFTER 20270117100000_teleconsult_rehearsal.sql. Additive and safe to run again.

DO $$
BEGIN
  IF to_regclass('public.teleconsult_invitations') IS NULL THEN
    RAISE EXCEPTION 'Run 20270115100000_teleconsult_pilot_invites.sql first.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'teleconsult_bookings' AND column_name = 'is_rehearsal') THEN
    RAISE EXCEPTION 'Run 20270117100000_teleconsult_rehearsal.sql first (then this file).';
  END IF;
END $$;

-- ── New columns ─────────────────────────────────────────────────────────────
ALTER TABLE public.teleconsult_invitations ADD COLUMN IF NOT EXISTS from_booking_id TEXT;
ALTER TABLE public.teleconsult_invitations ADD COLUMN IF NOT EXISTS visit_kind TEXT;
ALTER TABLE public.teleconsult_invitations ADD COLUMN IF NOT EXISTS follow_up_around DATE;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'teleconsult_invitations_followup'
                    AND conrelid = 'public.teleconsult_invitations'::regclass) THEN
    ALTER TABLE public.teleconsult_invitations ADD CONSTRAINT teleconsult_invitations_followup CHECK (
      (visit_kind IS NULL OR visit_kind = 'follow_up')
      AND ((from_booking_id IS NULL AND follow_up_around IS NULL)
           OR (from_booking_id IS NOT NULL AND visit_kind = 'follow_up' AND follow_up_around IS NOT NULL)));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS teleconsult_invitations_from_idx ON public.teleconsult_invitations (from_booking_id)
  WHERE from_booking_id IS NOT NULL;

-- ── Staff: invite for a video follow-up ─────────────────────────────────────
-- The token is returned once and never again.
CREATE OR REPLACE FUNCTION public.app_teleconsult_followup_invite(p_booking TEXT, p_weeks INTEGER)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  b public.teleconsult_bookings%ROWTYPE;
  me RECORD;
  v_open public.teleconsult_invitations%ROWTYPE;
  v_clinician TEXT;
  v_around DATE;
  v_expires TIMESTAMPTZ;
  v_token TEXT := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_id TEXT := gen_random_uuid()::text;
BEGIN
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = p_booking FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'That booking was not found.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('view', b.hospital_id);
  IF me.id IS DISTINCT FROM b.clinician_id AND NOT public.app_teleconsult_role_can(me.role, 'manage') THEN
    RAISE EXCEPTION 'Only % or a hospital administrator can invite this patient for a follow-up.', b.clinician_name USING ERRCODE = '42501';
  END IF;
  -- A practice booking is not a real patient: never a real invitation.
  IF b.is_rehearsal THEN
    RETURN jsonb_build_object('ok', false, 'error', 'practice');
  END IF;
  IF b.signed_at IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_signed');
  END IF;
  IF p_weeks IS NULL OR p_weeks NOT IN (1, 2, 4, 6) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'weeks');
  END IF;
  IF b.phone_key IS NULL OR b.phone_key !~ '^[0-9]{10}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'phone');
  END IF;

  -- One open follow-up invitation per booking (revoke it to make another).
  SELECT * INTO v_open FROM public.teleconsult_invitations i
   WHERE i.from_booking_id = b.id AND i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()
   ORDER BY i.created_at DESC LIMIT 1;
  IF v_open.id IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'open', 'id', v_open.id, 'expires_at', v_open.expires_at,
                              'around', v_open.follow_up_around);
  END IF;

  -- The same doctor, while they still take video consultations here.
  SELECT cl.user_id INTO v_clinician FROM public.teleconsult_clinicians cl
   WHERE cl.hospital_id = b.hospital_id AND cl.user_id = b.clinician_id AND cl.active;

  v_around := public.app_teleconsult_lagos_today() + p_weeks * 7;
  v_expires := greatest(now() + interval '14 days', ((v_around + 14)::timestamp AT TIME ZONE 'Africa/Lagos'));

  INSERT INTO public.teleconsult_invitations (id, hospital_id, token_hash, phone, phone_key, patient_name, patient_id,
    clinician_id, created_by, created_by_name, expires_at, from_booking_id, visit_kind, follow_up_around)
  VALUES (v_id, b.hospital_id, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), b.phone, b.phone_key,
    CASE WHEN char_length(btrim(b.patient_name)) BETWEEN 2 AND 120 THEN btrim(b.patient_name) END, b.patient_id,
    v_clinician, me.id, me.name, v_expires, b.id, 'follow_up', v_around);

  PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name, 'followup_invited',
    jsonb_build_object('invitation', v_id, 'weeks', p_weeks, 'around', v_around));

  RETURN jsonb_build_object('ok', true, 'id', v_id, 'token', v_token, 'expires_at', v_expires, 'around', v_around,
    'phone', b.phone, 'patient_name', b.patient_name, 'clinician_name', CASE WHEN v_clinician IS NOT NULL THEN b.clinician_name END);
END;
$$;

-- ── Public: what an invitation link fills in ────────────────────────────────
-- Redefined by 20270118200000: also says whether it is a follow-up, and the
-- suggested date. Everything else is unchanged.
-- What an invitation link fills in. Never the phone number (only its last
-- four digits, so the patient knows which number to type).
CREATE OR REPLACE FUNCTION public.app_teleconsult_public_invite(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c RECORD;
  v_ip TEXT;
  v_gate TEXT;
  v_inv public.teleconsult_invitations%ROWTYPE;
  v_clinician TEXT;
BEGIN
  SELECT * INTO c FROM public.app_teleconsult_client();
  v_ip := coalesce(c.ip, 'unknown');
  v_gate := public.app_teleconsult_intake_gate('invite', v_ip);
  IF v_gate IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', v_gate);
  END IF;
  IF coalesce(p_token, '') ~ '^[0-9a-f]{64}$' THEN
    SELECT * INTO v_inv FROM public.teleconsult_invitations
     WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  END IF;
  IF v_inv.id IS NULL OR v_inv.used_at IS NOT NULL OR v_inv.revoked_at IS NOT NULL OR v_inv.expires_at <= now() THEN
    INSERT INTO public.teleconsult_intake_log (form, ok, reason, ip, user_agent) VALUES ('invite', false, 'invite_invalid', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  IF NOT public.app_teleconsult_ready(v_inv.hospital_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'closed');
  END IF;
  SELECT cl.public_id::text INTO v_clinician FROM public.teleconsult_clinicians cl
   WHERE cl.hospital_id = v_inv.hospital_id AND cl.user_id = v_inv.clinician_id AND cl.active;
  RETURN jsonb_build_object(
    'ok', true,
    'hospital_id', v_inv.hospital_id,
    'clinician_id', v_clinician,
    'patient_name', v_inv.patient_name,
    'phone_end', right(v_inv.phone_key, 4),
    'visit_kind', v_inv.visit_kind,
    'around', v_inv.follow_up_around,
    'expires_at', v_inv.expires_at);
END;
$$;

-- ── Staff: the hospital's invitations ───────────────────────────────────────
-- Redefined by 20270118200000: also which booking a follow-up came from, and
-- its suggested date. Everything else is unchanged.
-- The hospital's invitations: open ones, and the rest from the last 90 days.
-- Never the token.
CREATE OR REPLACE FUNCTION public.app_teleconsult_invites(p_hospital TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
  v_items JSONB;
BEGIN
  SELECT * INTO me FROM public.app_teleconsult_require('book', p_hospital);
  SELECT coalesce(jsonb_agg(x ORDER BY (x ->> 'created_at') DESC), '[]'::jsonb) INTO v_items FROM (
    SELECT jsonb_build_object(
      'id', i.id, 'phone', i.phone, 'patient_name', i.patient_name, 'patient_id', i.patient_id,
      'clinician_id', i.clinician_id, 'clinician_name', cl.display_name,
      'created_by_name', i.created_by_name, 'created_at', i.created_at, 'expires_at', i.expires_at,
      'used_at', i.used_at, 'booking_id', i.booking_id, 'booking_reference', b.reference,
      'revoked_at', i.revoked_at, 'revoked_by_name', i.revoked_by_name,
      'visit_kind', i.visit_kind, 'around', i.follow_up_around,
      'from_booking_id', i.from_booking_id, 'from_reference', fb.reference,
      'status', CASE WHEN i.used_at IS NOT NULL THEN 'used' WHEN i.revoked_at IS NOT NULL THEN 'revoked'
                     WHEN i.expires_at <= now() THEN 'expired' ELSE 'open' END) AS x
      FROM public.teleconsult_invitations i
      LEFT JOIN public.teleconsult_clinicians cl ON cl.hospital_id = i.hospital_id AND cl.user_id = i.clinician_id
      LEFT JOIN public.teleconsult_bookings b ON b.id = i.booking_id
      LEFT JOIN public.teleconsult_bookings fb ON fb.id = i.from_booking_id
     WHERE i.hospital_id = p_hospital
       AND (i.created_at > now() - interval '90 days' OR (i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()))
     ORDER BY i.created_at DESC
     LIMIT 200) q;
  RETURN jsonb_build_object('ok', true, 'items', v_items);
END;
$$;

-- ── Function privileges ─────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.app_teleconsult_followup_invite(TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_followup_invite(TEXT, INTEGER) TO authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_public_invite(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_public_invite(TEXT) TO anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_invites(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_invites(TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
