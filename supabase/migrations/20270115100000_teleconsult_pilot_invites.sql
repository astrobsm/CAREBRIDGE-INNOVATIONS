-- Teleconsultation: pilot mode (booking by invitation only).
--
-- For the pilot with known follow-up patients (launch checklist, section 3):
--   * Settings → "Invitation only" (per hospital, off by default). When on,
--     the public booking page holds a time only for someone with an open
--     invitation; everyone else is told booking is by invitation.
--   * Staff who may book (the 'book' role) invite one Nigerian mobile number,
--     with an optional name, patient record and doctor. They get a link,
--     /teleconsult/book?invite=<token>, once, to send themselves (WhatsApp or
--     copy). Nothing is sent automatically.
--   * The token is 64 hex characters; only its sha256 is kept (as booking
--     links). An invitation lasts 14 days, makes one booking, needs the same
--     phone number, and staff can revoke it. Unknown, used, expired, revoked
--     and wrong-phone invitations all get the same answer.
--   * When the invitation names a patient record, the booking is matched to it.
--   * An invitation also works when the hospital is not invitation-only: it
--     fills in the doctor and the name.
--   * Kept: the purge deletes invitations 1 year after they were used,
--     revoked or ran out (the booking keeps its own history line).
--
-- New table (classified in app_private.hospital_scoping_classes when present):
--   teleconsult_invitations   class 'service_only' (no client access; the
--                             functions below check the role and the hospital)
--
-- Run AFTER every earlier teleconsultation file, last of all
-- 20270113100000_teleconsult_notify_retention.sql. Additive and safe to run again.

DO $$
BEGIN
  IF to_regclass('public.teleconsult_bookings') IS NULL THEN
    RAISE EXCEPTION 'Run 20270107100000_teleconsult_booking.sql first.';
  END IF;
  IF to_regprocedure('public.app_teleconsult_purge()') IS NULL THEN
    RAISE EXCEPTION 'Run 20270113100000_teleconsult_notify_retention.sql first.';
  END IF;
END $$;

-- ── New column and table ────────────────────────────────────────────────────
ALTER TABLE public.teleconsult_settings ADD COLUMN IF NOT EXISTS invite_only BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.teleconsult_purge_log ADD COLUMN IF NOT EXISTS invitations INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.teleconsult_invitations (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  hospital_id TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  phone TEXT NOT NULL,
  phone_key TEXT NOT NULL,
  patient_name TEXT,
  patient_id TEXT,
  clinician_id TEXT,
  created_by TEXT NOT NULL,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  booking_id TEXT,
  revoked_at TIMESTAMPTZ,
  revoked_by TEXT,
  revoked_by_name TEXT,
  CONSTRAINT teleconsult_invitations_token UNIQUE (token_hash),
  CONSTRAINT teleconsult_invitations_shape CHECK (
    token_hash ~ '^[0-9a-f]{64}$' AND phone_key ~ '^[0-9]{10}$' AND char_length(phone) BETWEEN 7 AND 20
    AND (patient_name IS NULL OR char_length(patient_name) BETWEEN 2 AND 120)
    AND expires_at > created_at),
  CONSTRAINT teleconsult_invitations_once CHECK (
    (used_at IS NULL OR booking_id IS NOT NULL) AND NOT (used_at IS NOT NULL AND revoked_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS teleconsult_invitations_hospital_idx ON public.teleconsult_invitations (hospital_id, created_at DESC);

REVOKE ALL ON public.teleconsult_invitations FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.teleconsult_invitations TO service_role;
ALTER TABLE public.teleconsult_invitations ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('teleconsult_invitations', 'service_only', NULL, NULL, NULL, NULL)
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- ── Public: the booking page ────────────────────────────────────────────────

-- Which hospitals take teleconsultation bookings, and (for one) the clinicians.
-- Redefined by 20270115100000: also says whether booking is by invitation only.
CREATE OR REPLACE FUNCTION public.app_teleconsult_public_options(p_hospital TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_open JSONB;
  v_pick TEXT := nullif(btrim(coalesce(p_hospital, '')), '');
  cfg public.teleconsult_settings%ROWTYPE;
  v_clinicians JSONB;
BEGIN
  IF to_regclass('public.hospitals') IS NOT NULL THEN
    EXECUTE $q$
      SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.hospital_id, 'name', coalesce(h.name::text, 'Our practice')) ORDER BY h.name), '[]'::jsonb)
        FROM public.teleconsult_settings s LEFT JOIN public.hospitals h ON h.id::text = s.hospital_id
       WHERE public.app_teleconsult_ready(s.hospital_id)
    $q$ INTO v_open;
  ELSE
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.hospital_id, 'name', 'Our practice')), '[]'::jsonb) INTO v_open
      FROM public.teleconsult_settings s WHERE public.app_teleconsult_ready(s.hospital_id);
  END IF;

  IF v_pick IS NULL AND jsonb_array_length(v_open) = 1 THEN
    v_pick := v_open -> 0 ->> 'id';
  END IF;
  IF v_pick IS NULL OR NOT public.app_teleconsult_ready(v_pick) THEN
    RETURN jsonb_build_object('ok', true, 'open', jsonb_array_length(v_open) > 0, 'hospitals', v_open, 'hospital_id', NULL);
  END IF;

  SELECT * INTO cfg FROM public.teleconsult_settings WHERE hospital_id = v_pick;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', c.public_id, 'name', c.display_name, 'title', c.title, 'mdcn_number', c.mdcn_number,
           'fee_new', c.fee_new, 'fee_follow_up', c.fee_follow_up) ORDER BY c.display_name), '[]'::jsonb)
    INTO v_clinicians
    FROM public.teleconsult_clinicians c
   WHERE c.hospital_id = v_pick AND c.active AND (c.fee_new IS NOT NULL OR c.fee_follow_up IS NOT NULL)
     AND EXISTS (SELECT 1 FROM public.teleconsult_availability a
                  WHERE a.clinician_id = c.user_id AND a.hospital_id = c.hospital_id AND a.active AND a.kind IN ('weekly', 'opening'));

  RETURN jsonb_build_object(
    'ok', true, 'open', true, 'hospitals', v_open, 'hospital_id', v_pick,
    'invite_only', coalesce(cfg.invite_only, false),
    'clinicians', v_clinicians,
    'slot_minutes', cfg.slot_minutes,
    'pay_window_minutes', cfg.pay_window_minutes,
    'min_lead_hours', cfg.min_lead_hours,
    'max_days_ahead', cfg.max_days_ahead,
    'free_change_hours', cfg.free_change_hours,
    'emergency_number', cfg.emergency_number,
    'today', public.app_teleconsult_lagos_today(),
    'server_now', now());
END;
$$;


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
    'expires_at', v_inv.expires_at);
END;
$$;

-- Hold a slot. Returns the private link's token (once), the reference and the bank details.
-- Redefined by 20270115100000 (pilot invitations): an 'invite' token in the
-- payload must be open, of this hospital and for the same phone number, and
-- is used up by the booking; when the hospital takes bookings by invitation
-- only, a booking without one is refused. Everything else is unchanged.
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


-- ── Staff ───────────────────────────────────────────────────────────────────

-- Booking by invitation only, on or off (hospital admin).
CREATE OR REPLACE FUNCTION public.app_teleconsult_set_invite_only(p_hospital TEXT, p_on BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
BEGIN
  IF nullif(btrim(coalesce(p_hospital, '')), '') IS NULL THEN RAISE EXCEPTION 'Choose the hospital.'; END IF;
  IF p_on IS NULL THEN RAISE EXCEPTION 'Choose on or off.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('manage', p_hospital);
  INSERT INTO public.teleconsult_settings (hospital_id) VALUES (p_hospital) ON CONFLICT (hospital_id) DO NOTHING;
  UPDATE public.teleconsult_settings
     SET invite_only = p_on, updated_by = me.id, updated_by_name = me.name, updated_at = now()
   WHERE hospital_id = p_hospital;
  RETURN jsonb_build_object('ok', true, 'invite_only', p_on);
END;
$$;

-- Invite one patient. The link's token is returned once and never again.
CREATE OR REPLACE FUNCTION public.app_teleconsult_create_invite(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
  v_hospital TEXT := nullif(btrim(coalesce(p ->> 'hospitalId', '')), '');
  v_phone TEXT := btrim(coalesce(p ->> 'phone', ''));
  v_key TEXT;
  v_name TEXT := nullif(btrim(coalesce(p ->> 'patientName', '')), '');
  v_patient TEXT := nullif(btrim(coalesce(p ->> 'patientId', '')), '');
  v_clinician TEXT := nullif(btrim(coalesce(p ->> 'clinicianId', '')), '');
  v_token TEXT := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_id TEXT := gen_random_uuid()::text;
  v_expires TIMESTAMPTZ := now() + interval '14 days';
  k TEXT;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'Fill in the invitation.'; END IF;
  FOR k IN SELECT jsonb_object_keys(p) LOOP
    IF k NOT IN ('hospitalId', 'phone', 'patientName', 'patientId', 'clinicianId') THEN
      RAISE EXCEPTION 'Unknown field %.', k;
    END IF;
  END LOOP;
  IF v_hospital IS NULL THEN RAISE EXCEPTION 'Choose the hospital.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('book', v_hospital);
  v_key := public.app_teleconsult_phone_key(v_phone);
  IF v_key IS NULL OR char_length(v_phone) > 20 THEN
    RAISE EXCEPTION 'Enter the patient''s Nigerian mobile number, for example 0803 123 4567.';
  END IF;
  IF v_name IS NOT NULL AND char_length(v_name) NOT BETWEEN 2 AND 120 THEN
    RAISE EXCEPTION 'The name must be 2 to 120 characters.';
  END IF;
  IF v_patient IS NOT NULL THEN
    IF to_regclass('public.patients') IS NOT NULL THEN
      IF NOT EXISTS (SELECT 1 FROM public.patients pt WHERE pt.id::text = v_patient) THEN
        RAISE EXCEPTION 'That patient record has not reached the server yet. Sync this device, then try again.';
      END IF;
    END IF;
    IF to_regprocedure('public.app_can_access_patient(text,text)') IS NOT NULL THEN
      IF NOT public.app_can_access_patient(v_patient, v_hospital) THEN
        RAISE EXCEPTION 'That patient belongs to another hospital.' USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  IF v_clinician IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.teleconsult_clinicians cl WHERE cl.hospital_id = v_hospital AND cl.user_id = v_clinician AND cl.active) THEN
    RAISE EXCEPTION 'That doctor does not take video consultations here.';
  END IF;

  INSERT INTO public.teleconsult_invitations (id, hospital_id, token_hash, phone, phone_key, patient_name, patient_id,
    clinician_id, created_by, created_by_name, expires_at)
  VALUES (v_id, v_hospital, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), v_phone, v_key, v_name, v_patient,
    v_clinician, me.id, me.name, v_expires);
  RETURN jsonb_build_object('ok', true, 'id', v_id, 'token', v_token, 'expires_at', v_expires);
END;
$$;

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
      'status', CASE WHEN i.used_at IS NOT NULL THEN 'used' WHEN i.revoked_at IS NOT NULL THEN 'revoked'
                     WHEN i.expires_at <= now() THEN 'expired' ELSE 'open' END) AS x
      FROM public.teleconsult_invitations i
      LEFT JOIN public.teleconsult_clinicians cl ON cl.hospital_id = i.hospital_id AND cl.user_id = i.clinician_id
      LEFT JOIN public.teleconsult_bookings b ON b.id = i.booking_id
     WHERE i.hospital_id = p_hospital
       AND (i.created_at > now() - interval '90 days' OR (i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()))
     ORDER BY i.created_at DESC
     LIMIT 200) q;
  RETURN jsonb_build_object('ok', true, 'items', v_items);
END;
$$;

-- Revoke an invitation that has not been used.
CREATE OR REPLACE FUNCTION public.app_teleconsult_revoke_invite(p_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
  v_inv public.teleconsult_invitations%ROWTYPE;
BEGIN
  SELECT * INTO v_inv FROM public.teleconsult_invitations WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'That invitation was not found.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('book', v_inv.hospital_id);
  IF v_inv.used_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'used');
  END IF;
  IF v_inv.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'already', true);
  END IF;
  UPDATE public.teleconsult_invitations SET revoked_at = now(), revoked_by = me.id, revoked_by_name = me.name WHERE id = p_id;
  RETURN jsonb_build_object('ok', true);
END;
$$;

-- ── The deletion run (redefined: step 5, pilot invitations) ────────────────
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
  v_gone TEXT[];
  r RECORD;
BEGIN
  -- One run at a time.
  IF NOT pg_try_advisory_xact_lock(hashtext('app_teleconsult_purge')) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'busy');
  END IF;
  PERFORM set_config('app.teleconsult_purge', 'on', true);

  -- Close lapsed holds first, so their keeping period can start.
  PERFORM public.app_teleconsult_expire(NULL);

  -- 1. Receipt pictures, 90 days after the decision.
  FOR r IN
    UPDATE public.teleconsult_payment_proofs
       SET data = '', image_deleted_at = now()
     WHERE status <> 'pending' AND image_deleted_at IS NULL
       AND decided_at < now() - public.app_teleconsult_keep('receipt_picture')
    RETURNING booking_id
  LOOP
    v_pictures := v_pictures + 1;
    PERFORM public.app_teleconsult_log(r.booking_id, 'system', NULL, NULL, 'receipt_picture_deleted', NULL);
  END LOOP;

  -- 2. Transcripts, 30 days after the note was signed.
  FOR r IN
    WITH gone AS (
      DELETE FROM public.teleconsult_transcript_parts t
       USING public.teleconsult_bookings b
       WHERE b.id = t.booking_id AND b.signed_at IS NOT NULL
         AND b.signed_at < now() - public.app_teleconsult_keep('transcript')
      RETURNING t.booking_id)
    SELECT booking_id, count(*) AS parts FROM gone GROUP BY booking_id
  LOOP
    v_transcripts := v_transcripts + 1;
    PERFORM public.app_teleconsult_log(r.booking_id, 'system', NULL, NULL, 'transcript_deleted',
      jsonb_build_object('parts', r.parts));
  END LOOP;

  -- 3. Bookings that never became a visit, 1 year after the booking time.
  SELECT coalesce(array_agg(b.id), '{}') INTO v_gone
    FROM public.teleconsult_bookings b
   WHERE b.booking_status IN ('expired', 'cancelled', 'rescheduled', 'no_show_patient', 'no_show_clinician', 'technical_failure')
     AND b.signed_at IS NULL AND b.encounter_id IS NULL
     AND b.payment_status <> 'refund_due'
     AND greatest(b.ends_at, b.updated_at) < now() - public.app_teleconsult_keep('unfinished');
  IF cardinality(v_gone) > 0 THEN
    DELETE FROM public.teleconsult_events WHERE booking_id = ANY (v_gone);
    DELETE FROM public.teleconsult_payment_proofs WHERE booking_id = ANY (v_gone);
    DELETE FROM public.teleconsult_transcript_parts WHERE booking_id = ANY (v_gone);
    DELETE FROM public.teleconsult_bookings WHERE id = ANY (v_gone);
    GET DIAGNOSTICS v_bookings = ROW_COUNT;
  END IF;

  -- 4. Old push claims.
  DELETE FROM public.teleconsult_alert_pushes WHERE at < now() - public.app_teleconsult_keep('alert');
  GET DIAGNOSTICS v_alerts = ROW_COUNT;

  -- 5. Pilot invitations (20270115100000), 1 year after they were used,
  --    revoked or ran out. The booking keeps its own 'invitation_used' line.
  DELETE FROM public.teleconsult_invitations
   WHERE coalesce(used_at, revoked_at, expires_at) < now() - public.app_teleconsult_keep('unfinished');
  GET DIAGNOSTICS v_invites = ROW_COUNT;

  INSERT INTO public.teleconsult_purge_log (receipt_pictures, transcripts, bookings, alerts, invitations)
  VALUES (v_pictures, v_transcripts, v_bookings, v_alerts, v_invites);
  DELETE FROM public.teleconsult_purge_log WHERE at < now() - interval '2 years';

  PERFORM set_config('app.teleconsult_purge', 'off', true);
  RETURN jsonb_build_object('ok', true, 'receipt_pictures', v_pictures, 'transcripts', v_transcripts,
    'bookings', v_bookings, 'alerts', v_alerts, 'invitations', v_invites);
END;
$$;

-- ── Function privileges ─────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.app_teleconsult_purge() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_public_options(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_teleconsult_reserve(JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_teleconsult_public_invite(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_public_options(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_reserve(JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_public_invite(TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.app_teleconsult_set_invite_only(TEXT, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_create_invite(JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_invites(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_revoke_invite(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_set_invite_only(TEXT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_create_invite(JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_invites(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_revoke_invite(TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
