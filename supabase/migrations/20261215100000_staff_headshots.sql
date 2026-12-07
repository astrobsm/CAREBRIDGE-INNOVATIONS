-- ============================================================================
-- Staff headshots: a passport-style photo of each home-care team member, for
-- their profile (and, later, their ID card).
--
-- WHAT THIS DOES, IN PLAIN ENGLISH
--   1. The open "Join our home care team" form (/home-care-join) now sends a
--      headshot with the profile. It is kept in four new columns on
--      home_care_team_profiles (photo_mime, photo_data, photo_bytes, and the
--      size). The server keeps the photo OPTIONAL, so a page that was opened
--      (or cached) before this change can still send its profile; the new
--      page asks for it.
--   2. A team member who opens their invitation link (/home-care-link/...) or
--      their visit / duty link (/home-care-visit/...) is asked, after the PIN,
--      for a headshot if the practice has none for them yet. "Not now" is
--      allowed; they are asked again the next time they open a link. The photo
--      goes into a new table, home_care_member_photos: ONE current photo per
--      team member of an enrolment (a new one replaces the old).
--      A person counts as "already has a photo" when there is a photo for this
--      member of this enrolment, OR a photo for the same phone number (any
--      enrolment, same hospital), OR an approved team profile with a photo and
--      the same phone number - so the same person is not asked again on
--      another patient's link.
--   3. App users (staff who sign in) keep their photo in the existing
--      users.avatar column: nothing changes here for them.
--
-- anon (the public link pages): NO table access. One more SECURITY DEFINER
-- function:
--   app_home_care_member_photo(p_token, p_pin, p_kind, p_photo DEFAULT NULL)
--     p_kind 'invite' = a team member's invitation link (home_care_shares,
--                       kind 'member' only - the patient's plan link is
--                       refused);
--            'visit'  = a visit / duty link (home_care_visit_links).
--     Without p_photo: { ok, on_file } (is a photo on file for this person?).
--     With p_photo { mime, data, width, height }: checked (jpeg / png / webp,
--     base64, the file's magic bytes, at most 300 kB decoded) and stored;
--     { ok, on_file: true }.
--   The token / PIN gate and lock-out are the SAME as every other call on the
--   link (app_home_care_link_gate / app_home_care_visit_gate). Every call is
--   logged in the link's access log. At most 10 photos a day per link.
--
-- Members (authenticated) READ home_care_member_photos, scoped like
-- home_care_visit_photos (the patient's hospital when hospital scoping is on).
-- Nobody but the function writes it; no client inserts, changes or deletes.
--
-- Additive and idempotent: safe to run and to re-run. Run by hand in the
-- Supabase SQL editor AFTER the home-care migrations:
--   20261205120000_home_care.sql, 20261206100000_home_care_applications.sql,
--   20261206140000_home_care_visits.sql, 20261207100000_home_care_visit_late_entry_6h.sql,
--   20261208100000_home_care_settings_photos_reports.sql and
--   20261209100000_home_care_agreement_v3.sql.
-- ============================================================================

-- ── Team profiles: the headshot sent with the join form ────────────────────
ALTER TABLE public.home_care_team_profiles ADD COLUMN IF NOT EXISTS photo_mime TEXT;
ALTER TABLE public.home_care_team_profiles ADD COLUMN IF NOT EXISTS photo_data TEXT;      -- base64, no data: prefix
ALTER TABLE public.home_care_team_profiles ADD COLUMN IF NOT EXISTS photo_bytes INTEGER;
ALTER TABLE public.home_care_team_profiles ADD COLUMN IF NOT EXISTS photo_width INTEGER;
ALTER TABLE public.home_care_team_profiles ADD COLUMN IF NOT EXISTS photo_height INTEGER;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'home_care_team_profiles_photo_chk') THEN
    ALTER TABLE public.home_care_team_profiles ADD CONSTRAINT home_care_team_profiles_photo_chk CHECK (
      (photo_data IS NULL AND photo_mime IS NULL)
      OR (photo_mime IN ('image/jpeg', 'image/png', 'image/webp') AND length(photo_data) <= 400000
          AND coalesce(photo_bytes, 0) BETWEEN 1 AND 300000));
  END IF;
END $$;

-- ── One headshot per team member of an enrolment ───────────────────────────
CREATE TABLE IF NOT EXISTS public.home_care_member_photos (
  id                 TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  enrolment_id       TEXT NOT NULL,
  patient_id         TEXT NOT NULL,
  hospital_id        TEXT,
  member_key         TEXT NOT NULL,                     -- the team member's id in the enrolment
  member_name        TEXT,
  member_phone       TEXT,
  member_phone_norm  TEXT,                              -- app_home_care_phone_norm(member_phone)
  link_kind          TEXT NOT NULL,                     -- 'invite' | 'visit'
  link_id            TEXT NOT NULL,
  mime               TEXT NOT NULL,
  data               TEXT NOT NULL,                     -- base64, no data: prefix
  bytes              INTEGER NOT NULL,
  width              INTEGER,
  height             INTEGER,
  ip                 TEXT,
  user_agent         TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT home_care_member_photos_member_key UNIQUE (enrolment_id, member_key),
  CONSTRAINT home_care_member_photos_kind_chk CHECK (link_kind IN ('invite', 'visit')),
  CONSTRAINT home_care_member_photos_mime_chk CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT home_care_member_photos_size_chk CHECK (bytes BETWEEN 1 AND 300000 AND length(data) <= 400000)
);
CREATE INDEX IF NOT EXISTS idx_home_care_member_photos_phone ON public.home_care_member_photos (member_phone_norm);
CREATE INDEX IF NOT EXISTS idx_home_care_member_photos_patient ON public.home_care_member_photos (patient_id);
CREATE INDEX IF NOT EXISTS idx_home_care_member_photos_link ON public.home_care_member_photos (link_id, updated_at);

REVOKE ALL ON public.home_care_member_photos FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.home_care_member_photos TO service_role;
GRANT SELECT ON public.home_care_member_photos TO authenticated;

-- ── Row level security (as home_care_visit_photos) ─────────────────────────
DO $$
DECLARE
  scoped BOOLEAN := false;
  photo_expr TEXT := 'public.app_can_access_patient(patient_id::text, hospital_id::text)';
BEGIN
  IF to_regclass('app_private.access_policy_state') IS NOT NULL
     AND to_regprocedure('public.app_can_access_patient(text,text)') IS NOT NULL
     AND to_regprocedure('public.app_can_access_hospital(text)') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM app_private.access_policy_state WHERE hospital_scoped IS TRUE)'
      INTO scoped;
  END IF;

  EXECUTE 'ALTER TABLE public.home_care_member_photos ENABLE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS app_members_all ON public.home_care_member_photos';
  EXECUTE 'DROP POLICY IF EXISTS app_scoped_all ON public.home_care_member_photos';
  IF scoped THEN
    EXECUTE format('CREATE POLICY app_scoped_all ON public.home_care_member_photos FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', photo_expr, photo_expr);
  ELSE
    EXECUTE 'CREATE POLICY app_members_all ON public.home_care_member_photos FOR ALL TO authenticated '
            'USING (public.is_app_member()) WITH CHECK (public.is_app_member())';
  END IF;

  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('home_care_member_photos', 'patient', 'patient_id', 'hospital_id', NULL, NULL)
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- Only the SECURITY DEFINER function writes them.
DROP POLICY IF EXISTS app_home_care_member_photos_no_insert ON public.home_care_member_photos;
CREATE POLICY app_home_care_member_photos_no_insert ON public.home_care_member_photos AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (false);
DROP POLICY IF EXISTS app_home_care_member_photos_no_update ON public.home_care_member_photos;
CREATE POLICY app_home_care_member_photos_no_update ON public.home_care_member_photos AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_home_care_member_photos_no_delete ON public.home_care_member_photos;
CREATE POLICY app_home_care_member_photos_no_delete ON public.home_care_member_photos AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

-- ── Internal helpers (not callable by anon or members) ──────────────────────

-- A phone number reduced to compare: digits only, Nigerian numbers written
-- the local way (+234 803 ... -> 0803 ...). NULL when under 7 digits.
-- Mirrors normalisePhone() in src/domains/headshots/headshotRules.ts.
CREATE OR REPLACE FUNCTION public.app_home_care_phone_norm(p TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN d IS NULL OR length(d) < 7 THEN NULL
    WHEN d ~ '^234[0-9]{10}$' THEN '0' || substr(d, 4)
    WHEN d ~ '^[1-9][0-9]{9}$' THEN '0' || d
    ELSE d
  END
  FROM (SELECT regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') AS d) q
$$;

-- What is wrong with a headshot, or NULL. Mirrors headshotPayloadProblem()
-- in src/domains/headshots/headshotRules.ts (the same rules as a visit photo).
CREATE OR REPLACE FUNCTION public.app_home_care_headshot_problem(p JSONB)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  k TEXT;
  v_data TEXT;
  v_bin BYTEA;
BEGIN
  IF public.app_home_care_jt(p) <> 'object' THEN RETURN 'not an object'; END IF;
  IF octet_length(p::text) > 420000 THEN RETURN 'too large'; END IF;
  FOR k IN SELECT jsonb_object_keys(p) LOOP
    IF k NOT IN ('mime', 'data', 'width', 'height') THEN
      RETURN 'unknown field ' || left(k, 40);
    END IF;
  END LOOP;
  IF coalesce(p ->> 'mime', '') NOT IN ('image/jpeg', 'image/png', 'image/webp') THEN RETURN 'mime'; END IF;
  IF NOT (public.app_home_care_visit_num_ok(p -> 'width', 1, 8000) AND public.app_home_care_visit_num_ok(p -> 'height', 1, 8000)) THEN
    RETURN 'dimensions';
  END IF;
  IF public.app_home_care_jt(p -> 'data') <> 'string' THEN RETURN 'data'; END IF;
  v_data := p ->> 'data';
  IF length(v_data) > 400000 THEN RETURN 'too large'; END IF;
  IF length(v_data) < 200 OR length(v_data) % 4 <> 0 OR v_data !~ '^[A-Za-z0-9+/]+={0,2}$' THEN RETURN 'data'; END IF;
  BEGIN
    v_bin := decode(v_data, 'base64');
  EXCEPTION WHEN OTHERS THEN
    RETURN 'data';
  END;
  IF octet_length(v_bin) > 300000 THEN RETURN 'too large'; END IF;
  IF NOT public.app_home_care_image_magic_ok(v_bin, p ->> 'mime') THEN RETURN 'not an image'; END IF;
  RETURN NULL;
END;
$$;

-- Is a headshot on file for this person? This member of this enrolment, or
-- anyone with the same phone in the same hospital (a member photo, or an
-- approved team profile with a photo).
CREATE OR REPLACE FUNCTION public.app_home_care_headshot_on_file(p_enrolment TEXT, p_member TEXT, p_phone TEXT, p_hospital TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.home_care_member_photos WHERE enrolment_id = p_enrolment AND member_key = p_member)
      OR (public.app_home_care_phone_norm(p_phone) IS NOT NULL AND (
            EXISTS (SELECT 1 FROM public.home_care_member_photos
                     WHERE member_phone_norm = public.app_home_care_phone_norm(p_phone)
                       AND hospital_id IS NOT DISTINCT FROM p_hospital)
         OR EXISTS (SELECT 1 FROM public.home_care_team_profiles
                     WHERE status = 'approved' AND photo_data IS NOT NULL
                       AND public.app_home_care_phone_norm(phone) = public.app_home_care_phone_norm(p_phone)
                       AND hospital_id IS NOT DISTINCT FROM p_hospital)))
$$;

-- ── The join form: the same function, now taking an optional photo ─────────
-- From 20261206100000_home_care_applications.sql (its only definition); the
-- signature, SECURITY DEFINER, search_path and grants are unchanged. The
-- photo is taken out of the payload before the payload is checked and kept
-- (it is not part of what the applicant signs, and the payload stays small);
-- it is checked on its own and stored in the photo_* columns.
CREATE OR REPLACE FUNCTION public.app_home_care_join_submit(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c RECORD;
  cfg public.home_care_public_config%ROWTYPE;
  v_ip TEXT;
  v_gate TEXT;
  v_problem TEXT;
  v_ref TEXT;
  v_now TIMESTAMPTZ := now();
  v_tries INTEGER := 0;
  v_photo JSONB;
  v_body JSONB;
  c_min_fill_seconds CONSTANT INTEGER := 5;
BEGIN
  SELECT * INTO c FROM public.app_home_care_client();
  v_ip := coalesce(c.ip, 'unknown');
  SELECT * INTO cfg FROM public.home_care_public_config WHERE id;
  DELETE FROM public.home_care_intake_log WHERE at < now() - interval '30 days';

  IF cfg.team_signup_open IS FALSE THEN
    INSERT INTO public.home_care_intake_log (form, ok, reason, ip, user_agent) VALUES ('join', false, 'closed', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'closed');
  END IF;

  v_gate := public.app_home_care_intake_gate('join', v_ip);
  IF v_gate IS NOT NULL THEN
    INSERT INTO public.home_care_intake_log (form, ok, reason, ip, user_agent) VALUES ('join', false, v_gate, v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', v_gate);
  END IF;

  IF btrim(coalesce(p_payload ->> 'website', '')) <> ''
     OR coalesce(public.app_home_care_num(p_payload -> 'fillSeconds'), c_min_fill_seconds) < c_min_fill_seconds THEN
    INSERT INTO public.home_care_intake_log (form, ok, reason, ip, user_agent)
    VALUES ('join', false, CASE WHEN btrim(coalesce(p_payload ->> 'website', '')) <> '' THEN 'honeypot' ELSE 'too_fast' END, v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', true, 'reference', public.app_home_care_intake_reference('HT'), 'submitted_at', v_now);
  END IF;

  -- The headshot (optional here; the page asks for it) is checked on its own.
  IF public.app_home_care_jt(p_payload) = 'object' THEN
    v_photo := CASE WHEN public.app_home_care_jt(p_payload -> 'photo') IN ('missing', 'null') THEN NULL ELSE p_payload -> 'photo' END;
    v_body := p_payload - 'photo';
  ELSE
    v_body := p_payload;
  END IF;

  v_problem := public.app_home_care_join_problem(v_body);
  IF v_problem IS NULL AND v_photo IS NOT NULL THEN
    v_problem := public.app_home_care_headshot_problem(v_photo);
    IF v_problem IS NOT NULL THEN v_problem := 'photo: ' || v_problem; END IF;
  END IF;
  IF v_problem IS NOT NULL THEN
    INSERT INTO public.home_care_intake_log (form, ok, reason, ip, user_agent) VALUES ('join', false, 'bad_payload', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
  END IF;

  LOOP
    v_tries := v_tries + 1;
    v_ref := public.app_home_care_intake_reference('HT');
    BEGIN
      INSERT INTO public.home_care_team_profiles (
        reference, hospital_id, name, role, phone, email, registration_body, registration_number, registration_expires_on,
        home_area, competencies, fee_per_visit, payload, content_hash, consent_version, signer_name, submitted_at, status, ip, user_agent,
        photo_mime, photo_data, photo_bytes, photo_width, photo_height)
      VALUES (
        v_ref, cfg.hospital_id,
        btrim(v_body ->> 'name'),
        v_body ->> 'role',
        btrim(v_body ->> 'phone'),
        nullif(btrim(coalesce(v_body ->> 'email', '')), ''),
        nullif(btrim(coalesce(v_body -> 'registration' ->> 'body', '')), ''),
        nullif(btrim(coalesce(v_body -> 'registration' ->> 'number', '')), ''),
        public.app_home_care_day(v_body -> 'registration' -> 'expiresOn'),
        btrim(v_body ->> 'homeArea'),
        ARRAY(SELECT jsonb_array_elements_text(v_body -> 'competencies')),
        CASE WHEN public.app_home_care_jt(v_body -> 'feePerVisit') = 'number' THEN (v_body ->> 'feePerVisit')::numeric END,
        v_body, v_body ->> 'contentHash', v_body ->> 'consentVersion',
        btrim(v_body -> 'signature' ->> 'signerName'),
        v_now, 'pending', c.ip, c.user_agent,
        v_photo ->> 'mime', v_photo ->> 'data',
        CASE WHEN v_photo IS NOT NULL THEN octet_length(decode(v_photo ->> 'data', 'base64')) END,
        (v_photo ->> 'width')::numeric::integer, (v_photo ->> 'height')::numeric::integer);
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      IF v_tries >= 5 THEN RAISE; END IF;
    END;
  END LOOP;

  INSERT INTO public.home_care_intake_log (form, ok, reason, ip, user_agent, reference)
  VALUES ('join', true, CASE WHEN v_photo IS NULL THEN 'stored' ELSE 'stored_photo' END, v_ip, c.user_agent, v_ref);
  RETURN jsonb_build_object('ok', true, 'reference', v_ref, 'submitted_at', v_now);
END;
$$;

-- ── Anonymous: a team member's headshot, from their invitation or visit link ─
CREATE OR REPLACE FUNCTION public.app_home_care_member_photo(p_token TEXT, p_pin TEXT, p_kind TEXT, p_photo JSONB DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s public.home_care_shares%ROWTYPE;
  l public.home_care_visit_links%ROWTYPE;
  c RECORD;
  v_err JSONB;
  v_problem TEXT;
  v_link TEXT;
  v_enrolment TEXT;
  v_patient TEXT;
  v_hospital TEXT;
  v_member TEXT;
  v_name TEXT;
  v_phone TEXT;
  v_today INTEGER;
  c_max_per_day CONSTANT INTEGER := 10;          -- photos stored per link per day
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' OR coalesce(p_kind, '') NOT IN ('invite', 'visit') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_home_care_client();

  IF p_kind = 'invite' THEN
    SELECT * INTO s FROM public.home_care_shares
     WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
     FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
    v_err := public.app_home_care_link_gate(s, p_pin, c.ip, c.user_agent);
    IF v_err IS NOT NULL THEN RETURN v_err; END IF;
    UPDATE public.home_care_shares SET failed_pin_attempts = 0, locked_until = NULL WHERE id = s.id;
    -- A team member's invitation only: the patient's plan link is not a member.
    IF s.kind <> 'member' THEN
      INSERT INTO public.home_care_share_access_log (share_id, ok, reason, ip, user_agent)
      VALUES (s.id, false, 'headshot_not_member', c.ip, c.user_agent);
      RETURN jsonb_build_object('ok', false, 'error', 'not_available');
    END IF;
    v_link := s.id; v_enrolment := s.enrolment_id; v_patient := s.patient_id; v_hospital := s.hospital_id;
    v_member := s.recipient_key; v_name := s.recipient_name; v_phone := s.recipient_phone;
  ELSE
    SELECT * INTO l FROM public.home_care_visit_links
     WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
     FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
    v_err := public.app_home_care_visit_gate(l, p_pin, c.ip, c.user_agent);
    IF v_err IS NOT NULL THEN RETURN v_err; END IF;
    UPDATE public.home_care_visit_links SET failed_pin_attempts = 0, locked_until = NULL WHERE id = l.id;
    v_link := l.id; v_enrolment := l.enrolment_id; v_patient := l.patient_id; v_hospital := l.hospital_id;
    v_member := l.member_key; v_name := l.member_name; v_phone := l.member_phone;
  END IF;

  -- Is one on file?
  IF p_photo IS NULL OR jsonb_typeof(p_photo) = 'null' THEN
    IF p_kind = 'invite' THEN
      INSERT INTO public.home_care_share_access_log (share_id, ok, reason, ip, user_agent) VALUES (v_link, true, 'headshot_status', c.ip, c.user_agent);
    ELSE
      PERFORM public.app_home_care_visit_log(v_link, true, 'headshot_status', c.ip, c.user_agent);
    END IF;
    RETURN jsonb_build_object('ok', true, 'on_file', public.app_home_care_headshot_on_file(v_enrolment, v_member, v_phone, v_hospital));
  END IF;

  v_problem := public.app_home_care_headshot_problem(p_photo);
  IF v_problem IS NULL THEN
    SELECT count(*) INTO v_today FROM (
      SELECT 1 FROM public.home_care_share_access_log
       WHERE p_kind = 'invite' AND share_id = v_link AND ok AND reason = 'headshot' AND at > now() - interval '1 day'
      UNION ALL
      SELECT 1 FROM public.home_care_visit_link_log
       WHERE p_kind = 'visit' AND link_id = v_link AND ok AND reason = 'headshot' AND at > now() - interval '1 day') q;
    IF v_today >= c_max_per_day THEN v_problem := 'limit'; END IF;
  END IF;
  IF v_problem IS NOT NULL THEN
    IF p_kind = 'invite' THEN
      INSERT INTO public.home_care_share_access_log (share_id, ok, reason, ip, user_agent)
      VALUES (v_link, false, CASE WHEN v_problem = 'limit' THEN 'headshot_limit' ELSE 'headshot_bad_payload' END, c.ip, c.user_agent);
    ELSE
      PERFORM public.app_home_care_visit_log(v_link, false, CASE WHEN v_problem = 'limit' THEN 'headshot_limit' ELSE 'headshot_bad_payload' END, c.ip, c.user_agent);
    END IF;
    IF v_problem = 'limit' THEN RETURN jsonb_build_object('ok', false, 'error', 'limit'); END IF;
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
  END IF;

  INSERT INTO public.home_care_member_photos (enrolment_id, patient_id, hospital_id, member_key, member_name, member_phone, member_phone_norm,
                                              link_kind, link_id, mime, data, bytes, width, height, ip, user_agent)
  VALUES (v_enrolment, v_patient, v_hospital, v_member, v_name, v_phone, public.app_home_care_phone_norm(v_phone),
          p_kind, v_link, p_photo ->> 'mime', p_photo ->> 'data', octet_length(decode(p_photo ->> 'data', 'base64')),
          (p_photo ->> 'width')::numeric::integer, (p_photo ->> 'height')::numeric::integer, c.ip, c.user_agent)
  ON CONFLICT (enrolment_id, member_key) DO UPDATE SET
    patient_id = EXCLUDED.patient_id, hospital_id = EXCLUDED.hospital_id, member_name = EXCLUDED.member_name,
    member_phone = EXCLUDED.member_phone, member_phone_norm = EXCLUDED.member_phone_norm,
    link_kind = EXCLUDED.link_kind, link_id = EXCLUDED.link_id, mime = EXCLUDED.mime, data = EXCLUDED.data,
    bytes = EXCLUDED.bytes, width = EXCLUDED.width, height = EXCLUDED.height,
    ip = EXCLUDED.ip, user_agent = EXCLUDED.user_agent, updated_at = now();

  IF p_kind = 'invite' THEN
    INSERT INTO public.home_care_share_access_log (share_id, ok, reason, ip, user_agent) VALUES (v_link, true, 'headshot', c.ip, c.user_agent);
  ELSE
    PERFORM public.app_home_care_visit_log(v_link, true, 'headshot', c.ip, c.user_agent);
  END IF;
  RETURN jsonb_build_object('ok', true, 'on_file', true);
END;
$$;

REVOKE ALL ON FUNCTION public.app_home_care_phone_norm(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_headshot_problem(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_headshot_on_file(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_join_submit(JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_member_photo(TEXT, TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_home_care_join_submit(JSONB) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_home_care_member_photo(TEXT, TEXT, TEXT, JSONB) TO anon, authenticated, service_role;

COMMENT ON TABLE public.home_care_member_photos IS 'Headshots of home-care team members, sent from their invitation or visit link (app_home_care_member_photo). One current photo per (enrolment, member). Members read; only the function writes.';
COMMENT ON COLUMN public.home_care_team_profiles.photo_data IS 'The headshot sent with the join form (base64, no data: prefix); optional on the server, asked for by the page.';

NOTIFY pgrst, 'reload schema';
