-- ============================================================================
-- Staff ID cards: printable ID cards for the home-care team and app staff,
-- with a QR code that anyone can scan to check the card is genuine.
--
-- WHAT THIS DOES, IN PLAIN ENGLISH
--   1. Every person who is given a card gets a Staff ID the first time, in
--      order, and keeps it for ever (it is never reused, not even after the
--      person leaves):
--        AHS-HC-0001, AHS-HC-0002 ...  the home-care team (approved team
--                                      profiles from /home-care-join)
--        AHS-ST-0001, AHS-ST-0002 ...  app staff (people who sign in)
--      The number is handed out here, on the server, one at a time, so two
--      phones issuing cards at the same moment can never get the same number.
--      That is why issuing a card needs the internet.
--   2. A card (staff_id_cards) records what was printed: name, role, band
--      ("HOME CARE" or "STAFF"), the phone on the back, a small copy of the
--      photo, when it was issued and when it expires (12 months unless the
--      issuer chooses otherwise). One current card per person.
--        Re-issue   same Staff ID, a new QR code; the old card is revoked
--                   ("replaced"), so scanning the old card says NOT VALID.
--        Revoke     with a reason; scanning it says NOT VALID.
--   3. The QR code opens https://<the app>/verify-staff/<code>. That page
--      needs no sign-in and shows ONLY: the photo, name, role, Staff ID,
--      band, the valid-until date, and a big VALID or NOT VALID (revoked,
--      replaced or expired). Never the phone number or anything else.
--      The code in the QR is made from a secret kept in this database and the
--      card's id; only its SHA-256 is stored on the card, so a copy of the
--      table cannot be turned back into working QR codes. The app can ask
--      for the code again (to re-print a card) through app_staff_card_token,
--      which answers only a member who may issue cards, or the person whose
--      own staff card it is.
--   4. Card settings (staff_id_card_settings, one row per hospital or one
--      'practice' row): the practice logo and the signatory's signature
--      (optional small images), the signatory's name and title, the tagline,
--      the footer line and how many months a card is valid for.
--
-- WHO MAY DO WHAT
--   Issue, re-issue and revoke cards, and change the card settings: the
--   members who may manage home care (app_home_care_can_manage(): admins,
--   doctors and nurses who coordinate care; super_admin). Everyone signed in
--   may READ the cards and settings of their hospital (scoped like the other
--   home-care tables). Nobody writes the cards, Staff IDs or counters
--   directly: only the functions below.
--
-- anon (the verify page): NO table access. One SECURITY DEFINER function:
--   app_staff_card_verify(p_token) -> the public fields and the status, or
--   { ok: false, error: 'not_found' | 'invalid' | 'rate_limited' }. Every
--   look-up is logged (IP, browser, which card); at most 60 look-ups per
--   10 minutes and 20 unknown codes per hour from one IP address.
--
-- New tables (classified in supabase/manual/20261020100000_hospital_scoping.sql):
--   staff_id_cards           class 'hospital'
--   staff_ids                class 'hospital'
--   staff_id_card_settings   class 'hospital'
--   staff_id_sequences       class 'service_only' (the counters)
--   staff_id_card_verify_log class 'service_only'
--   staff_id_card_secret     class 'service_only' (the QR secret)
--
-- Additive and idempotent: safe to run and to re-run. Run by hand in the
-- Supabase SQL editor AFTER the home-care migrations (it uses
-- app_home_care_can_manage, app_home_care_client and
-- app_home_care_headshot_problem from 20261205120000_home_care.sql,
-- 20261208100000_home_care_settings_photos_reports.sql and
-- 20261215100000_staff_headshots.sql).
-- ============================================================================

-- ── The counters: the last number handed out, per prefix ───────────────────
CREATE TABLE IF NOT EXISTS public.staff_id_sequences (
  prefix       TEXT PRIMARY KEY,
  last_value   INTEGER NOT NULL DEFAULT 0,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT staff_id_sequences_prefix_chk CHECK (prefix IN ('AHS-HC', 'AHS-ST')),
  CONSTRAINT staff_id_sequences_value_chk CHECK (last_value BETWEEN 0 AND 99999)
);

-- ── One Staff ID per person, for ever ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.staff_ids (
  staff_id      TEXT PRIMARY KEY,
  kind          TEXT NOT NULL,                       -- 'team' | 'staff'
  subject_id    TEXT NOT NULL,                       -- the team profile id or the user id
  hospital_id   TEXT,
  name          TEXT,                                -- the name when the number was handed out
  allocated_by  TEXT,
  allocated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT staff_ids_subject_key UNIQUE (kind, subject_id),
  CONSTRAINT staff_ids_kind_chk CHECK (kind IN ('team', 'staff')),
  CONSTRAINT staff_ids_format_chk CHECK (staff_id ~ '^AHS-(HC|ST)-[0-9]{4,5}$')
);

-- ── The cards ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.staff_id_cards (
  id                TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  staff_id          TEXT NOT NULL REFERENCES public.staff_ids (staff_id) ON DELETE RESTRICT,
  kind              TEXT NOT NULL,                   -- 'team' | 'staff'
  subject_id        TEXT NOT NULL,
  hospital_id       TEXT,
  name              TEXT NOT NULL,
  role_label        TEXT NOT NULL,
  band              TEXT NOT NULL,                   -- 'HOME CARE' | 'STAFF'
  contact_phone     TEXT,                            -- printed on the back; never shown by the verify page
  photo_mime        TEXT NOT NULL,
  photo_data        TEXT NOT NULL,                   -- a small copy of the headshot (base64, no data: prefix)
  token_hash        TEXT NOT NULL,                   -- sha256 hex of the QR code; the code itself is never stored
  replaces_card_id  TEXT,
  issued_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  issued_by         TEXT,
  issued_by_name    TEXT,
  expires_at        TIMESTAMPTZ NOT NULL,
  revoked_at        TIMESTAMPTZ,
  revoked_by        TEXT,
  revoked_by_name   TEXT,
  revoked_reason    TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT staff_id_cards_token_key UNIQUE (token_hash),
  CONSTRAINT staff_id_cards_kind_chk CHECK (kind IN ('team', 'staff')),
  CONSTRAINT staff_id_cards_band_chk CHECK (band IN ('HOME CARE', 'STAFF')),
  CONSTRAINT staff_id_cards_text_chk CHECK (length(name) BETWEEN 1 AND 120 AND length(role_label) BETWEEN 1 AND 60
                                            AND length(coalesce(contact_phone, '')) <= 40 AND length(coalesce(revoked_reason, '')) <= 300),
  CONSTRAINT staff_id_cards_photo_chk CHECK (photo_mime IN ('image/jpeg', 'image/png') AND length(photo_data) BETWEEN 200 AND 80000),
  CONSTRAINT staff_id_cards_dates_chk CHECK (expires_at > issued_at),
  CONSTRAINT staff_id_cards_revoked_chk CHECK ((revoked_at IS NULL) = (revoked_reason IS NULL))
);
-- One current (not revoked) card per person.
CREATE UNIQUE INDEX IF NOT EXISTS staff_id_cards_one_current ON public.staff_id_cards (kind, subject_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_staff_id_cards_staff_id ON public.staff_id_cards (staff_id);
CREATE INDEX IF NOT EXISTS idx_staff_id_cards_issued ON public.staff_id_cards (issued_at);

-- ── Look-ups from the verify page ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.staff_id_card_verify_log (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  card_id     TEXT,
  ok          BOOLEAN NOT NULL,
  reason      TEXT NOT NULL,
  ip          TEXT,
  user_agent  TEXT,
  at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_staff_id_card_verify_log_ip ON public.staff_id_card_verify_log (ip, at);
CREATE INDEX IF NOT EXISTS idx_staff_id_card_verify_log_card ON public.staff_id_card_verify_log (card_id, at);

-- ── The card settings ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.staff_id_card_settings (
  id               TEXT PRIMARY KEY,
  hospital_id      TEXT,
  settings         JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by       TEXT,
  updated_by_name  TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT staff_id_card_settings_id_chk CHECK (id = coalesce(nullif(btrim(hospital_id), ''), 'practice')),
  CONSTRAINT staff_id_card_settings_json_chk CHECK (jsonb_typeof(settings) = 'object' AND octet_length(settings::text) <= 700000)
);

-- ── The QR secret (one row; nobody but these functions reads it) ────────────
CREATE TABLE IF NOT EXISTS public.staff_id_card_secret (
  id          BOOLEAN PRIMARY KEY DEFAULT true,
  secret      TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT staff_id_card_secret_one_row CHECK (id),
  CONSTRAINT staff_id_card_secret_len_chk CHECK (length(secret) >= 64)
);
INSERT INTO public.staff_id_card_secret (id, secret)
VALUES (true, encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text || gen_random_uuid()::text || clock_timestamp()::text, 'UTF8')), 'hex')
              || encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text || random()::text, 'UTF8')), 'hex'))
ON CONFLICT (id) DO NOTHING;

-- ── Privileges ──────────────────────────────────────────────────────────────
REVOKE ALL ON public.staff_id_sequences, public.staff_ids, public.staff_id_cards, public.staff_id_card_verify_log,
              public.staff_id_card_settings, public.staff_id_card_secret FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.staff_id_sequences, public.staff_ids, public.staff_id_cards, public.staff_id_card_verify_log,
             public.staff_id_card_settings, public.staff_id_card_secret TO service_role;
GRANT SELECT ON public.staff_id_cards, public.staff_ids TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.staff_id_card_settings TO authenticated;

-- ── Row level security ──────────────────────────────────────────────────────
DO $$
DECLARE
  scoped BOOLEAN := false;
  t TEXT;
  hosp_expr TEXT := 'public.app_can_access_hospital(hospital_id::text)';
BEGIN
  IF to_regclass('app_private.access_policy_state') IS NOT NULL
     AND to_regprocedure('public.app_can_access_patient(text,text)') IS NOT NULL
     AND to_regprocedure('public.app_can_access_hospital(text)') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM app_private.access_policy_state WHERE hospital_scoped IS TRUE)'
      INTO scoped;
  END IF;

  FOREACH t IN ARRAY ARRAY['staff_id_cards', 'staff_ids', 'staff_id_card_settings'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS app_members_all ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS app_scoped_all ON public.%I', t);
    IF scoped THEN
      EXECUTE format('CREATE POLICY app_scoped_all ON public.%I FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', t, hosp_expr, hosp_expr);
    ELSE
      EXECUTE format('CREATE POLICY app_members_all ON public.%I FOR ALL TO authenticated '
                     'USING (public.is_app_member()) WITH CHECK (public.is_app_member())', t);
    END IF;
  END LOOP;

  -- No client access at all; the RESTRICTIVE policy survives re-applying the
  -- RLS lockdown and the hospital scoping.
  FOREACH t IN ARRAY ARRAY['staff_id_sequences', 'staff_id_card_verify_log', 'staff_id_card_secret'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS app_members_all ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS app_scoped_all ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS app_server_only ON public.%I', t);
    EXECUTE format('CREATE POLICY app_server_only ON public.%I AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)', t);
  END LOOP;

  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('staff_id_cards',           'hospital',     NULL, 'hospital_id', NULL, NULL),
        ('staff_ids',                'hospital',     NULL, 'hospital_id', NULL, NULL),
        ('staff_id_card_settings',   'hospital',     NULL, 'hospital_id', NULL, NULL),
        ('staff_id_sequences',       'service_only', NULL, NULL,          NULL, NULL),
        ('staff_id_card_verify_log', 'service_only', NULL, NULL,          NULL, NULL),
        ('staff_id_card_secret',     'service_only', NULL, NULL,          NULL, NULL)
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- Cards and Staff IDs: only the SECURITY DEFINER functions write them.
DROP POLICY IF EXISTS app_staff_id_cards_no_insert ON public.staff_id_cards;
CREATE POLICY app_staff_id_cards_no_insert ON public.staff_id_cards AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS app_staff_id_cards_no_update ON public.staff_id_cards;
CREATE POLICY app_staff_id_cards_no_update ON public.staff_id_cards AS RESTRICTIVE FOR UPDATE TO authenticated USING (false);
DROP POLICY IF EXISTS app_staff_id_cards_no_delete ON public.staff_id_cards;
CREATE POLICY app_staff_id_cards_no_delete ON public.staff_id_cards AS RESTRICTIVE FOR DELETE TO authenticated USING (false);
DROP POLICY IF EXISTS app_staff_ids_no_insert ON public.staff_ids;
CREATE POLICY app_staff_ids_no_insert ON public.staff_ids AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS app_staff_ids_no_update ON public.staff_ids;
CREATE POLICY app_staff_ids_no_update ON public.staff_ids AS RESTRICTIVE FOR UPDATE TO authenticated USING (false);
DROP POLICY IF EXISTS app_staff_ids_no_delete ON public.staff_ids;
CREATE POLICY app_staff_ids_no_delete ON public.staff_ids AS RESTRICTIVE FOR DELETE TO authenticated USING (false);

-- Settings: only a member who may manage home care adds or changes them; never deleted.
DROP POLICY IF EXISTS app_staff_id_card_settings_manage_insert ON public.staff_id_card_settings;
CREATE POLICY app_staff_id_card_settings_manage_insert ON public.staff_id_card_settings AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (public.app_home_care_can_manage());
DROP POLICY IF EXISTS app_staff_id_card_settings_manage_update ON public.staff_id_card_settings;
CREATE POLICY app_staff_id_card_settings_manage_update ON public.staff_id_card_settings AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (public.app_home_care_can_manage()) WITH CHECK (public.app_home_care_can_manage());
DROP POLICY IF EXISTS app_staff_id_card_settings_no_delete ON public.staff_id_card_settings;
CREATE POLICY app_staff_id_card_settings_no_delete ON public.staff_id_card_settings AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

-- Settings: the row's hospital and creation time never change; the writer is
-- the signed-in member; the time is the server's.
CREATE OR REPLACE FUNCTION public.app_staff_id_card_settings_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me TEXT;
BEGIN
  NEW.updated_at := now();
  IF TG_OP = 'UPDATE' THEN
    NEW.id := OLD.id;
    NEW.hospital_id := OLD.hospital_id;
    NEW.created_at := OLD.created_at;
  END IF;
  IF current_user IN ('authenticated', 'anon') AND to_regprocedure('public.app_user_id()') IS NOT NULL THEN
    EXECUTE 'SELECT public.app_user_id()' INTO v_me;
    NEW.updated_by := coalesce(v_me, NEW.updated_by);
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS app_staff_id_card_settings_guard ON public.staff_id_card_settings;
CREATE TRIGGER app_staff_id_card_settings_guard
  BEFORE INSERT OR UPDATE ON public.staff_id_card_settings
  FOR EACH ROW EXECUTE FUNCTION public.app_staff_id_card_settings_guard();

-- ── Internal helpers (not callable by anon or members) ──────────────────────

-- The QR code of a card: made from the secret and the card's id (22
-- URL-safe characters, 132 bits: short, so the printed QR stays coarse enough
-- to scan). Only its sha256 is stored.
CREATE OR REPLACE FUNCTION public.app_staff_card_token_of(p_card_id TEXT)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT left(translate(encode(sha256(convert_to(s.secret || ':staff-card:' || p_card_id, 'UTF8')), 'base64'), '+/', '-_'), 22)
    FROM public.staff_id_card_secret s
   WHERE s.id
$$;

CREATE OR REPLACE FUNCTION public.app_staff_card_hash(p_token TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
$$;

-- Who is calling: { id, name } of the signed-in member (NULLs when unknown).
CREATE OR REPLACE FUNCTION public.app_staff_card_actor(OUT actor_id TEXT, OUT actor_name TEXT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF to_regprocedure('public.app_user_id()') IS NULL THEN RETURN; END IF;
  EXECUTE 'SELECT public.app_user_id()' INTO actor_id;
  IF actor_id IS NOT NULL AND to_regclass('public.users') IS NOT NULL THEN
    EXECUTE 'SELECT nullif(btrim(coalesce(first_name, '''') || '' '' || coalesce(last_name, '''')), '''') FROM public.users WHERE id::text = $1'
       INTO actor_name USING actor_id;
  END IF;
END;
$$;

-- May the caller reach this hospital? Always true unless hospital scoping is on.
CREATE OR REPLACE FUNCTION public.app_staff_card_hospital_ok(p_hospital TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_scoped BOOLEAN := false;
  v_ok BOOLEAN := true;
BEGIN
  IF to_regclass('app_private.access_policy_state') IS NOT NULL
     AND to_regprocedure('public.app_can_access_hospital(text)') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM app_private.access_policy_state WHERE hospital_scoped IS TRUE)' INTO v_scoped;
    IF v_scoped THEN
      EXECUTE 'SELECT public.app_can_access_hospital($1)' INTO v_ok USING p_hospital;
    END IF;
  END IF;
  RETURN coalesce(v_ok, false);
END;
$$;

-- The person a card is for, as the server knows them: name, hospital, phone,
-- and whether they may hold a card now (an approved team profile; an active
-- app user). found = false when there is no such person.
CREATE OR REPLACE FUNCTION public.app_staff_card_subject(p_kind TEXT, p_subject_id TEXT,
  OUT is_found BOOLEAN, OUT is_eligible BOOLEAN, OUT s_name TEXT, OUT s_hospital TEXT, OUT s_phone TEXT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_status TEXT;
  v_active BOOLEAN;
BEGIN
  is_found := false; is_eligible := false;
  IF p_kind = 'team' THEN
    SELECT btrim(p.name), p.hospital_id, btrim(p.phone), p.status
      INTO s_name, s_hospital, s_phone, v_status
      FROM public.home_care_team_profiles p WHERE p.id::text = p_subject_id;
    IF FOUND THEN is_found := true; is_eligible := v_status = 'approved'; END IF;
  ELSIF p_kind = 'staff' AND to_regclass('public.users') IS NOT NULL THEN
    EXECUTE 'SELECT nullif(btrim(coalesce(first_name, '''') || '' '' || coalesce(last_name, '''')), ''''), hospital_id::text,
                    nullif(btrim(coalesce(phone, '''')), ''''), is_active
               FROM public.users WHERE id::text = $1'
       INTO s_name, s_hospital, s_phone, v_active USING p_subject_id;
    IF v_active IS NOT NULL THEN is_found := true; is_eligible := v_active IS TRUE; END IF;
  END IF;
END;
$$;

-- What is wrong with a card photo, or NULL: the headshot rules, then JPEG or
-- PNG only (the PDF cannot draw WebP), at most 80 000 characters.
CREATE OR REPLACE FUNCTION public.app_staff_card_photo_problem(p JSONB)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v TEXT;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) = 'null' THEN RETURN 'missing'; END IF;
  v := public.app_home_care_headshot_problem(p);
  IF v IS NOT NULL THEN RETURN v; END IF;
  IF p ->> 'mime' NOT IN ('image/jpeg', 'image/png') THEN RETURN 'mime'; END IF;
  IF length(p ->> 'data') > 80000 THEN RETURN 'too large'; END IF;
  RETURN NULL;
END;
$$;

-- The card as the app reads it (everything but the token hash).
CREATE OR REPLACE FUNCTION public.app_staff_card_json(c public.staff_id_cards)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT to_jsonb(c) - 'token_hash'
$$;

-- Make a card (the caller has checked permission and the person). Hands out
-- the Staff ID the first time. Returns the new card and its QR code.
CREATE OR REPLACE FUNCTION public.app_staff_card_make(p_kind TEXT, p_subject_id TEXT, p_name TEXT, p_hospital TEXT, p_phone TEXT,
  p_role_label TEXT, p_photo JSONB, p_valid_months INTEGER, p_replaces TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_prefix TEXT := CASE WHEN p_kind = 'team' THEN 'AHS-HC' ELSE 'AHS-ST' END;
  v_sid TEXT;
  v_n INTEGER;
  v_actor RECORD;
  v_card public.staff_id_cards%ROWTYPE;
  v_id TEXT := gen_random_uuid()::text;
  v_token TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.app_staff_card_actor();
  -- One person at a time: a second phone issuing for the same person waits here.
  PERFORM pg_advisory_xact_lock(hashtext('staff-id:' || p_kind || ':' || p_subject_id));
  SELECT s.staff_id INTO v_sid FROM public.staff_ids s WHERE s.kind = p_kind AND s.subject_id = p_subject_id;
  IF v_sid IS NULL THEN
    INSERT INTO public.staff_id_sequences AS q (prefix, last_value) VALUES (v_prefix, 1)
    ON CONFLICT (prefix) DO UPDATE SET last_value = q.last_value + 1, updated_at = now()
    RETURNING q.last_value INTO v_n;
    v_sid := v_prefix || '-' || CASE WHEN v_n < 10000 THEN lpad(v_n::text, 4, '0') ELSE v_n::text END;
    INSERT INTO public.staff_ids (staff_id, kind, subject_id, hospital_id, name, allocated_by)
    VALUES (v_sid, p_kind, p_subject_id, p_hospital, p_name, v_actor.actor_id);
  END IF;

  v_token := public.app_staff_card_token_of(v_id);
  INSERT INTO public.staff_id_cards (id, staff_id, kind, subject_id, hospital_id, name, role_label, band, contact_phone,
                                     photo_mime, photo_data, token_hash, replaces_card_id, issued_by, issued_by_name, expires_at)
  VALUES (v_id, v_sid, p_kind, p_subject_id, p_hospital, left(p_name, 120), left(btrim(p_role_label), 60),
          CASE WHEN p_kind = 'team' THEN 'HOME CARE' ELSE 'STAFF' END, left(p_phone, 40),
          p_photo ->> 'mime', p_photo ->> 'data', public.app_staff_card_hash(v_token), p_replaces, v_actor.actor_id, v_actor.actor_name,
          now() + make_interval(months => p_valid_months))
  RETURNING * INTO v_card;
  RETURN jsonb_build_object('ok', true, 'card', public.app_staff_card_json(v_card), 'token', v_token);
END;
$$;

-- ── Members: issue, re-issue, revoke, the QR code for a re-print ───────────

-- Issue a card to a person who has none (or whose card has expired, which is
-- then marked replaced). Refused when they already hold a current card: the
-- app offers re-print or re-issue instead.
CREATE OR REPLACE FUNCTION public.app_staff_card_issue(p_kind TEXT, p_subject_id TEXT, p_role_label TEXT, p_photo JSONB, p_valid_months INTEGER DEFAULT 12)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s RECORD;
  v_actor RECORD;
  v_current public.staff_id_cards%ROWTYPE;
  v_problem TEXT;
BEGIN
  IF NOT public.app_home_care_can_manage() THEN RETURN jsonb_build_object('ok', false, 'error', 'forbidden'); END IF;
  IF coalesce(p_kind, '') NOT IN ('team', 'staff') OR coalesce(btrim(p_subject_id), '') = '' OR length(p_subject_id) > 100 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bad_input', 'detail', 'person');
  END IF;
  IF coalesce(btrim(p_role_label), '') = '' OR length(btrim(p_role_label)) > 60 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bad_input', 'detail', 'role');
  END IF;
  IF p_valid_months IS NULL OR p_valid_months NOT BETWEEN 1 AND 60 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bad_input', 'detail', 'valid_months');
  END IF;
  SELECT * INTO s FROM public.app_staff_card_subject(p_kind, p_subject_id);
  IF NOT s.is_found OR NOT public.app_staff_card_hospital_ok(s.s_hospital) THEN RETURN jsonb_build_object('ok', false, 'error', 'not_found'); END IF;
  IF NOT s.is_eligible THEN RETURN jsonb_build_object('ok', false, 'error', 'not_eligible'); END IF;
  IF s.s_name IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'bad_input', 'detail', 'name'); END IF;
  v_problem := public.app_staff_card_photo_problem(p_photo);
  IF v_problem IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', CASE WHEN v_problem = 'missing' THEN 'no_photo' ELSE 'bad_photo' END, 'detail', v_problem);
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('staff-card:' || p_kind || ':' || p_subject_id));
  SELECT * INTO v_current FROM public.staff_id_cards
   WHERE kind = p_kind AND subject_id = p_subject_id AND revoked_at IS NULL FOR UPDATE;
  IF FOUND THEN
    IF v_current.expires_at > now() THEN
      RETURN jsonb_build_object('ok', false, 'error', 'has_card', 'card_id', v_current.id, 'staff_id', v_current.staff_id);
    END IF;
    SELECT * INTO v_actor FROM public.app_staff_card_actor();
    UPDATE public.staff_id_cards SET revoked_at = now(), revoked_by = v_actor.actor_id, revoked_by_name = v_actor.actor_name,
           revoked_reason = 'replaced', updated_at = now()
     WHERE id = v_current.id;
  END IF;
  RETURN public.app_staff_card_make(p_kind, p_subject_id, s.s_name, s.s_hospital, s.s_phone, p_role_label, p_photo, p_valid_months, v_current.id);
END;
$$;

-- Re-issue: the same person and Staff ID, a new card and QR code; the card
-- named is revoked as 'replaced' (if it was not revoked already).
CREATE OR REPLACE FUNCTION public.app_staff_card_reissue(p_card_id TEXT, p_role_label TEXT, p_photo JSONB, p_valid_months INTEGER DEFAULT 12)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s RECORD;
  v_actor RECORD;
  v_old public.staff_id_cards%ROWTYPE;
  v_current public.staff_id_cards%ROWTYPE;
  v_problem TEXT;
BEGIN
  IF NOT public.app_home_care_can_manage() THEN RETURN jsonb_build_object('ok', false, 'error', 'forbidden'); END IF;
  SELECT * INTO v_old FROM public.staff_id_cards WHERE id = p_card_id;
  IF NOT FOUND OR NOT public.app_staff_card_hospital_ok(v_old.hospital_id) THEN RETURN jsonb_build_object('ok', false, 'error', 'not_found'); END IF;
  IF coalesce(btrim(p_role_label), '') = '' OR length(btrim(p_role_label)) > 60 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bad_input', 'detail', 'role');
  END IF;
  IF p_valid_months IS NULL OR p_valid_months NOT BETWEEN 1 AND 60 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bad_input', 'detail', 'valid_months');
  END IF;
  SELECT * INTO s FROM public.app_staff_card_subject(v_old.kind, v_old.subject_id);
  IF NOT s.is_found THEN RETURN jsonb_build_object('ok', false, 'error', 'not_found'); END IF;
  IF NOT s.is_eligible THEN RETURN jsonb_build_object('ok', false, 'error', 'not_eligible'); END IF;
  IF s.s_name IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'bad_input', 'detail', 'name'); END IF;
  v_problem := public.app_staff_card_photo_problem(p_photo);
  IF v_problem IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', CASE WHEN v_problem = 'missing' THEN 'no_photo' ELSE 'bad_photo' END, 'detail', v_problem);
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('staff-card:' || v_old.kind || ':' || v_old.subject_id));
  SELECT * INTO v_actor FROM public.app_staff_card_actor();
  -- Whatever card is current for this person now is replaced.
  SELECT * INTO v_current FROM public.staff_id_cards
   WHERE kind = v_old.kind AND subject_id = v_old.subject_id AND revoked_at IS NULL FOR UPDATE;
  IF FOUND THEN
    UPDATE public.staff_id_cards SET revoked_at = now(), revoked_by = v_actor.actor_id, revoked_by_name = v_actor.actor_name,
           revoked_reason = 'replaced', updated_at = now()
     WHERE id = v_current.id;
  END IF;
  RETURN public.app_staff_card_make(v_old.kind, v_old.subject_id, s.s_name, s.s_hospital, s.s_phone, p_role_label, p_photo, p_valid_months,
                                    coalesce(v_current.id, v_old.id));
END;
$$;

-- Revoke a card, with a reason (kept for the practice; the verify page says
-- only NOT VALID).
CREATE OR REPLACE FUNCTION public.app_staff_card_revoke(p_card_id TEXT, p_reason TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor RECORD;
  v_card public.staff_id_cards%ROWTYPE;
BEGIN
  IF NOT public.app_home_care_can_manage() THEN RETURN jsonb_build_object('ok', false, 'error', 'forbidden'); END IF;
  IF coalesce(btrim(p_reason), '') = '' OR length(btrim(p_reason)) > 300 OR btrim(p_reason) = 'replaced' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bad_input', 'detail', 'reason');
  END IF;
  SELECT * INTO v_card FROM public.staff_id_cards WHERE id = p_card_id FOR UPDATE;
  IF NOT FOUND OR NOT public.app_staff_card_hospital_ok(v_card.hospital_id) THEN RETURN jsonb_build_object('ok', false, 'error', 'not_found'); END IF;
  IF v_card.revoked_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'already_revoked'); END IF;
  SELECT * INTO v_actor FROM public.app_staff_card_actor();
  UPDATE public.staff_id_cards SET revoked_at = now(), revoked_by = v_actor.actor_id, revoked_by_name = v_actor.actor_name,
         revoked_reason = btrim(p_reason), updated_at = now()
   WHERE id = v_card.id
  RETURNING * INTO v_card;
  RETURN jsonb_build_object('ok', true, 'card', public.app_staff_card_json(v_card));
END;
$$;

-- The QR code of a card, to print it again: for a member who may issue cards,
-- or for the person whose own staff card it is.
CREATE OR REPLACE FUNCTION public.app_staff_card_token(p_card_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_card public.staff_id_cards%ROWTYPE;
  v_me TEXT;
BEGIN
  SELECT * INTO v_card FROM public.staff_id_cards WHERE id = p_card_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'not_found'); END IF;
  IF public.app_home_care_can_manage() AND public.app_staff_card_hospital_ok(v_card.hospital_id) THEN
    RETURN jsonb_build_object('ok', true, 'token', public.app_staff_card_token_of(v_card.id));
  END IF;
  SELECT a.actor_id INTO v_me FROM public.app_staff_card_actor() a;
  IF v_card.kind = 'staff' AND v_me IS NOT NULL AND v_card.subject_id = v_me THEN
    RETURN jsonb_build_object('ok', true, 'token', public.app_staff_card_token_of(v_card.id));
  END IF;
  RETURN jsonb_build_object('ok', false, 'error', 'forbidden');
END;
$$;

-- ── Anonymous: the verify page ──────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.app_staff_card_verify(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c RECORD;
  v_ip TEXT;
  v_card public.staff_id_cards%ROWTYPE;
  v_recent INTEGER;
  v_misses INTEGER;
  v_status TEXT;
  c_max_lookups CONSTANT INTEGER := 60;    -- per IP per 10 minutes
  c_max_misses CONSTANT INTEGER := 20;     -- unknown codes per IP per hour
BEGIN
  SELECT * INTO c FROM public.app_home_care_client();
  v_ip := coalesce(c.ip, 'unknown');
  DELETE FROM public.staff_id_card_verify_log WHERE at < now() - interval '90 days';

  SELECT count(*) FILTER (WHERE at > now() - interval '10 minutes'),
         count(*) FILTER (WHERE reason IN ('not_found', 'invalid'))
    INTO v_recent, v_misses
    FROM public.staff_id_card_verify_log
   WHERE ip = v_ip AND at > now() - interval '1 hour';
  IF v_recent >= c_max_lookups OR v_misses >= c_max_misses THEN
    INSERT INTO public.staff_id_card_verify_log (ok, reason, ip, user_agent) VALUES (false, 'rate_limited', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'rate_limited');
  END IF;

  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{20,128}$' THEN
    INSERT INTO public.staff_id_card_verify_log (ok, reason, ip, user_agent) VALUES (false, 'invalid', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO v_card FROM public.staff_id_cards WHERE token_hash = public.app_staff_card_hash(p_token);
  IF NOT FOUND THEN
    INSERT INTO public.staff_id_card_verify_log (ok, reason, ip, user_agent) VALUES (false, 'not_found', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;

  v_status := CASE
    WHEN v_card.revoked_at IS NOT NULL AND v_card.revoked_reason = 'replaced' THEN 'replaced'
    WHEN v_card.revoked_at IS NOT NULL THEN 'revoked'
    WHEN v_card.expires_at <= now() THEN 'expired'
    ELSE 'valid' END;
  INSERT INTO public.staff_id_card_verify_log (card_id, ok, reason, ip, user_agent) VALUES (v_card.id, true, v_status, v_ip, c.user_agent);
  RETURN jsonb_build_object(
    'ok', true,
    'status', v_status,
    'valid', v_status = 'valid',
    'name', v_card.name,
    'role_label', v_card.role_label,
    'staff_id', v_card.staff_id,
    'band', v_card.band,
    'photo_mime', v_card.photo_mime,
    'photo_data', v_card.photo_data,
    'issued_at', v_card.issued_at,
    'expires_at', v_card.expires_at,
    'checked_at', now());
END;
$$;

-- ── Function privileges ─────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.app_staff_id_card_settings_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_staff_card_token_of(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_staff_card_hash(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_staff_card_actor() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_staff_card_hospital_ok(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_staff_card_subject(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_staff_card_photo_problem(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_staff_card_json(public.staff_id_cards) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_staff_card_make(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, INTEGER, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_staff_card_issue(TEXT, TEXT, TEXT, JSONB, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_staff_card_reissue(TEXT, TEXT, JSONB, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_staff_card_revoke(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_staff_card_token(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_staff_card_verify(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_staff_card_issue(TEXT, TEXT, TEXT, JSONB, INTEGER) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_staff_card_reissue(TEXT, TEXT, JSONB, INTEGER) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_staff_card_revoke(TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_staff_card_token(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_staff_card_verify(TEXT) TO anon, authenticated, service_role;

COMMENT ON TABLE public.staff_id_cards IS 'Staff ID cards (home-care team and app staff). Written only by app_staff_card_issue / _reissue / _revoke; members read their hospital''s cards. token_hash is the sha256 of the QR code; the code itself is never stored. See supabase/migrations/20261216100000_staff_id_cards.sql.';
COMMENT ON TABLE public.staff_ids IS 'One Staff ID per person (kind, subject_id), handed out in order the first time a card is issued, never reused.';
COMMENT ON TABLE public.staff_id_sequences IS 'The last Staff ID number handed out, per prefix (AHS-HC, AHS-ST). Service only.';
COMMENT ON TABLE public.staff_id_card_verify_log IS 'Look-ups from the public verify page (/verify-staff/...), kept 90 days. Service only.';
COMMENT ON TABLE public.staff_id_card_settings IS 'Staff ID card settings (logo, signature, signatory, tagline, footer, validity), one row per hospital or ''practice''. Changed only by members who may manage home care.';
COMMENT ON TABLE public.staff_id_card_secret IS 'The secret the QR codes are made from. Read only by the card functions; never by a client.';

NOTIFY pgrst, 'reload schema';
