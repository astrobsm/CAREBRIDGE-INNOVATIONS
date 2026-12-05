-- ============================================================================
-- Home care: shared settings, photos on visits, weekly updates on the
-- patient's plan link.
--
-- New tables (classified in supabase/manual/20261020100000_hospital_scoping.sql):
--   home_care_settings       the practice's home-care settings (name, contacts,
--                            bank details, terms, safeguarding lead), ONE row
--                            per hospital (id = hospital_id), or one
--                            practice-wide row (id 'practice', no hospital).
--                            Dexie homeCareSettings, synced. Class 'hospital'.
--   home_care_visit_photos   photos a team member added to their own visit
--                            through the visit link (wound, dressing, meals...),
--                            JPEG / PNG / WebP as base64, at most 4 a visit.
--                            Class 'patient'.
--
-- SETTINGS
--   Every member who can reach the hospital reads its row; only a member whose
--   role passes the home-care 'manage' permission
--   (src/domains/home-care/permissions.ts) adds or changes it: RESTRICTIVE
--   insert / update policies on app_home_care_can_manage(), which survive the
--   hospital scoping (it replaces only permissive policies). Last write wins by
--   updated_at: an older copy pushed late never replaces a newer row. Never
--   deleted by a client.
--
-- PHOTOS
--   anon: NO table access. One more SECURITY DEFINER function:
--     app_home_care_visit_photo_add(p_token, p_pin, p_photo) -> { ok, photo_id } or a reason
--   The same token / PIN gate and lock-out as the visit functions. The photo
--   goes on the member's OWN visit (same enrolment and member, by the phone's
--   clientVisitId), recorded in the last 8 days. Checked here: mime (jpeg, png,
--   webp), base64, the file's magic bytes, at most 300 kB decoded, at most 4
--   photos a visit and 40 a Lagos day per link. Re-sending the same photo
--   (clientPhotoId) is harmless. Members read photos; nobody but the function
--   writes them.
--
-- WEEKLY UPDATES ON THE PLAN LINK
--   app_home_care_link_reports(p_token, p_pin, p_report_id) -> the SENT weekly
--   reports of the link's enrolment, newest first, or one report's photos.
--   Gated exactly as app_home_care_link_open (same gate, same lock-out). Only a
--   PATIENT link: a team member's duty link is refused. A report that includes
--   HIV information is never shown (the link may be held by family): only
--   { private: true, sent_at }, which the page shows as "An update was sent to
--   you privately." The clinician-only notes (notices, HIV consent) are never
--   returned. Photos the clinician chose for a report (content.photoIds, at
--   most 6, of the same enrolment) come one report at a time.
--
-- Additive and idempotent: safe to run and to re-run. Run by hand in the
-- Supabase SQL editor AFTER 20261205120000_home_care.sql,
-- 20261206100000_home_care_applications.sql, 20261206140000_home_care_visits.sql
-- and 20261207100000_home_care_visit_late_entry_6h.sql.
-- ============================================================================

-- ── Settings ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.home_care_settings (
  id               TEXT PRIMARY KEY,
  hospital_id      TEXT,
  settings         JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by       TEXT,
  updated_by_name  TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT home_care_settings_id_chk CHECK (id = coalesce(nullif(btrim(hospital_id), ''), 'practice')),
  CONSTRAINT home_care_settings_json_chk CHECK (jsonb_typeof(settings) = 'object' AND octet_length(settings::text) <= 20000)
);
CREATE INDEX IF NOT EXISTS idx_home_care_settings_updated ON public.home_care_settings (updated_at);

-- ── Visit photos ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.home_care_visit_photos (
  id               TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  visit_id         TEXT NOT NULL REFERENCES public.home_care_visits (id) ON DELETE RESTRICT,
  client_photo_id  TEXT NOT NULL,
  client_visit_id  TEXT NOT NULL,
  link_id          TEXT NOT NULL,
  enrolment_id     TEXT NOT NULL,
  patient_id       TEXT NOT NULL,
  hospital_id      TEXT,
  member_key       TEXT NOT NULL,
  member_name      TEXT,
  kind             TEXT NOT NULL DEFAULT 'other',
  caption          TEXT,
  mime             TEXT NOT NULL,
  data             TEXT NOT NULL,                     -- base64, no data: prefix
  bytes            INTEGER NOT NULL,
  width            INTEGER,
  height           INTEGER,
  taken_at         TIMESTAMPTZ,
  ip               TEXT,
  user_agent       TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT home_care_visit_photos_client_key UNIQUE (visit_id, client_photo_id),
  CONSTRAINT home_care_visit_photos_kind_chk CHECK (kind IN ('wound', 'dressing', 'meal', 'medicine', 'skin', 'home', 'other')),
  CONSTRAINT home_care_visit_photos_mime_chk CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT home_care_visit_photos_size_chk CHECK (bytes BETWEEN 1 AND 300000 AND length(data) <= 400000 AND length(coalesce(caption, '')) <= 140)
);
CREATE INDEX IF NOT EXISTS idx_home_care_visit_photos_visit ON public.home_care_visit_photos (visit_id);
CREATE INDEX IF NOT EXISTS idx_home_care_visit_photos_enrolment ON public.home_care_visit_photos (enrolment_id, created_at);
CREATE INDEX IF NOT EXISTS idx_home_care_visit_photos_link ON public.home_care_visit_photos (link_id, created_at);
CREATE INDEX IF NOT EXISTS idx_home_care_visit_photos_patient ON public.home_care_visit_photos (patient_id);

-- ── Who may change the settings ─────────────────────────────────────────────
-- The roles of canHomeCare(role, 'manage') in src/domains/home-care/permissions.ts
-- (super_admin may do all). Dynamic SQL: public.users and auth.uid() are
-- looked up when called, so the file also loads where they do not exist yet.
CREATE OR REPLACE FUNCTION public.app_home_care_can_manage()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ok BOOLEAN := false;
BEGIN
  IF to_regclass('public.users') IS NULL OR to_regprocedure('auth.uid()') IS NULL THEN
    RETURN false;
  END IF;
  EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.users u
                           WHERE u.auth_user_id::text = auth.uid()::text
                             AND u.is_active IS TRUE
                             AND u.role::text = ANY ($1))'
     INTO v_ok
    USING ARRAY['super_admin', 'hospital_admin', 'surgeon', 'plastic_surgeon', 'consultant', 'senior_registrar',
                'registrar', 'doctor', 'medical_officer', 'resident', 'nurse'];
  RETURN coalesce(v_ok, false);
END;
$$;

-- Settings: last write wins by updated_at (an older copy is ignored, the row
-- stays as it is); the row's hospital and creation time never change; the
-- writer is the signed-in member.
CREATE OR REPLACE FUNCTION public.app_home_care_settings_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me TEXT;
BEGIN
  IF NEW.updated_at IS NULL OR NEW.updated_at > now() + interval '10 minutes' THEN
    NEW.updated_at := now();
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.updated_at < OLD.updated_at THEN
      RETURN OLD;
    END IF;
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
DROP TRIGGER IF EXISTS app_home_care_settings_guard ON public.home_care_settings;
CREATE TRIGGER app_home_care_settings_guard
  BEFORE INSERT OR UPDATE ON public.home_care_settings
  FOR EACH ROW EXECUTE FUNCTION public.app_home_care_settings_guard();

-- ── Privileges ──────────────────────────────────────────────────────────────
REVOKE ALL ON public.home_care_settings FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.home_care_visit_photos FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.home_care_settings, public.home_care_visit_photos TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.home_care_settings TO authenticated;
GRANT SELECT ON public.home_care_visit_photos TO authenticated;

-- ── Row level security ──────────────────────────────────────────────────────
DO $$
DECLARE
  scoped BOOLEAN := false;
  photo_expr TEXT := 'public.app_can_access_patient(patient_id::text, hospital_id::text)';
  settings_expr TEXT := 'public.app_can_access_hospital(hospital_id::text)';
BEGIN
  IF to_regclass('app_private.access_policy_state') IS NOT NULL
     AND to_regprocedure('public.app_can_access_patient(text,text)') IS NOT NULL
     AND to_regprocedure('public.app_can_access_hospital(text)') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM app_private.access_policy_state WHERE hospital_scoped IS TRUE)'
      INTO scoped;
  END IF;

  EXECUTE 'ALTER TABLE public.home_care_visit_photos ENABLE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS app_members_all ON public.home_care_visit_photos';
  EXECUTE 'DROP POLICY IF EXISTS app_scoped_all ON public.home_care_visit_photos';
  EXECUTE 'ALTER TABLE public.home_care_settings ENABLE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS app_members_all ON public.home_care_settings';
  EXECUTE 'DROP POLICY IF EXISTS app_scoped_all ON public.home_care_settings';
  IF scoped THEN
    EXECUTE format('CREATE POLICY app_scoped_all ON public.home_care_visit_photos FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', photo_expr, photo_expr);
    EXECUTE format('CREATE POLICY app_scoped_all ON public.home_care_settings FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', settings_expr, settings_expr);
  ELSE
    EXECUTE 'CREATE POLICY app_members_all ON public.home_care_visit_photos FOR ALL TO authenticated '
            'USING (public.is_app_member()) WITH CHECK (public.is_app_member())';
    EXECUTE 'CREATE POLICY app_members_all ON public.home_care_settings FOR ALL TO authenticated '
            'USING (public.is_app_member()) WITH CHECK (public.is_app_member())';
  END IF;

  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('home_care_settings',      'hospital', NULL,         'hospital_id', NULL, NULL),
        ('home_care_visit_photos',  'patient',  'patient_id', 'hospital_id', NULL, NULL)
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- Settings: only a member who may manage home care adds or changes them; never deleted.
DROP POLICY IF EXISTS app_home_care_settings_manage_insert ON public.home_care_settings;
CREATE POLICY app_home_care_settings_manage_insert ON public.home_care_settings AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (public.app_home_care_can_manage());
DROP POLICY IF EXISTS app_home_care_settings_manage_update ON public.home_care_settings;
CREATE POLICY app_home_care_settings_manage_update ON public.home_care_settings AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (public.app_home_care_can_manage()) WITH CHECK (public.app_home_care_can_manage());
DROP POLICY IF EXISTS app_home_care_settings_no_delete ON public.home_care_settings;
CREATE POLICY app_home_care_settings_no_delete ON public.home_care_settings AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

-- Photos: part of the visit record; only the SECURITY DEFINER function writes them.
DROP POLICY IF EXISTS app_home_care_visit_photos_no_insert ON public.home_care_visit_photos;
CREATE POLICY app_home_care_visit_photos_no_insert ON public.home_care_visit_photos AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (false);
DROP POLICY IF EXISTS app_home_care_visit_photos_no_update ON public.home_care_visit_photos;
CREATE POLICY app_home_care_visit_photos_no_update ON public.home_care_visit_photos AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_home_care_visit_photos_no_delete ON public.home_care_visit_photos;
CREATE POLICY app_home_care_visit_photos_no_delete ON public.home_care_visit_photos AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

-- ── Internal helpers (not callable by anon or members) ──────────────────────

-- The file really is what its mime says (magic bytes).
CREATE OR REPLACE FUNCTION public.app_home_care_image_magic_ok(b BYTEA, p_mime TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(CASE p_mime
    WHEN 'image/jpeg' THEN substring(b FROM 1 FOR 3) = '\xffd8ff'::bytea
    WHEN 'image/png' THEN substring(b FROM 1 FOR 8) = '\x89504e470d0a1a0a'::bytea
    WHEN 'image/webp' THEN substring(b FROM 1 FOR 4) = '\x52494646'::bytea AND substring(b FROM 9 FOR 4) = '\x57454250'::bytea
    ELSE false
  END, false)
$$;

-- What is wrong with a photo, or NULL. Mirrors
-- src/domains/home-care/visits/photoRules.ts (photoPayloadProblem).
CREATE OR REPLACE FUNCTION public.app_home_care_visit_photo_problem(p JSONB)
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
    IF k NOT IN ('v', 'clientVisitId', 'clientPhotoId', 'kind', 'caption', 'mime', 'data', 'width', 'height', 'takenAt') THEN
      RETURN 'unknown field ' || left(k, 40);
    END IF;
  END LOOP;
  IF coalesce(p ->> 'clientVisitId', '') !~ '^[A-Za-z0-9-]{8,64}$' THEN RETURN 'visit id'; END IF;
  IF coalesce(p ->> 'clientPhotoId', '') !~ '^[A-Za-z0-9-]{8,64}$' THEN RETURN 'photo id'; END IF;
  IF coalesce(p ->> 'kind', '') NOT IN ('wound', 'dressing', 'meal', 'medicine', 'skin', 'home', 'other') THEN RETURN 'kind'; END IF;
  IF NOT public.app_home_care_opt_str(p -> 'caption', 140) THEN RETURN 'caption'; END IF;
  IF coalesce(p ->> 'mime', '') NOT IN ('image/jpeg', 'image/png', 'image/webp') THEN RETURN 'mime'; END IF;
  IF NOT (public.app_home_care_visit_num_ok(p -> 'width', 1, 8000) AND public.app_home_care_visit_num_ok(p -> 'height', 1, 8000)) THEN
    RETURN 'dimensions';
  END IF;
  IF p ? 'takenAt' AND NOT public.app_home_care_visit_time_ok(p -> 'takenAt') THEN RETURN 'time'; END IF;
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

-- The photos a report includes: content.photoIds, at most 6 short ids.
CREATE OR REPLACE FUNCTION public.app_home_care_report_photo_ids(p_content JSONB)
RETURNS TEXT[]
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE WHEN jsonb_typeof(p_content -> 'photoIds') <> 'array' THEN '{}'::TEXT[]
    ELSE coalesce((SELECT array_agg(x) FROM (
           SELECT e #>> '{}' AS x FROM jsonb_array_elements(p_content -> 'photoIds') e
            WHERE jsonb_typeof(e) = 'string' AND length(e #>> '{}') BETWEEN 1 AND 80
            LIMIT 6) q), '{}'::TEXT[])
  END
$$;

-- ── Anonymous: a photo on the member's own visit ────────────────────────────
CREATE OR REPLACE FUNCTION public.app_home_care_visit_photo_add(p_token TEXT, p_pin TEXT, p_photo JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l public.home_care_visit_links%ROWTYPE;
  v public.home_care_visits%ROWTYPE;
  c RECORD;
  v_err JSONB;
  v_problem TEXT;
  v_id TEXT;
  v_count INTEGER;
  v_today INTEGER;
  c_max_per_visit CONSTANT INTEGER := 4;
  c_max_per_day CONSTANT INTEGER := 40;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_home_care_client();
  SELECT * INTO l FROM public.home_care_visit_links WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  v_err := public.app_home_care_visit_gate(l, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;
  UPDATE public.home_care_visit_links SET failed_pin_attempts = 0, locked_until = NULL WHERE id = l.id;

  v_problem := public.app_home_care_visit_photo_problem(p_photo);
  IF v_problem IS NOT NULL THEN
    PERFORM public.app_home_care_visit_log(l.id, false, 'photo_bad_payload', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
  END IF;

  -- The member's own visit on this enrolment (any of their links).
  SELECT * INTO v FROM public.home_care_visits
   WHERE enrolment_id = l.enrolment_id AND member_key = l.member_key AND client_visit_id = p_photo ->> 'clientVisitId'
   ORDER BY created_at DESC
   LIMIT 1;
  IF NOT FOUND THEN
    PERFORM public.app_home_care_visit_log(l.id, false, 'photo_no_visit', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'no_visit');
  END IF;

  -- Re-sent after it already reached us: answer as before, change nothing.
  SELECT id INTO v_id FROM public.home_care_visit_photos WHERE visit_id = v.id AND client_photo_id = p_photo ->> 'clientPhotoId';
  IF FOUND THEN
    PERFORM public.app_home_care_visit_log(l.id, true, 'photo_resent', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', true, 'photo_id', v_id, 'already', true);
  END IF;

  IF v.created_at < now() - interval '8 days' THEN
    PERFORM public.app_home_care_visit_log(l.id, false, 'photo_too_late', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'too_late');
  END IF;
  SELECT count(*) INTO v_count FROM public.home_care_visit_photos WHERE visit_id = v.id;
  IF v_count >= c_max_per_visit THEN
    PERFORM public.app_home_care_visit_log(l.id, false, 'photo_too_many', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'too_many', 'max', c_max_per_visit);
  END IF;
  SELECT count(*) INTO v_today FROM public.home_care_visit_photos
   WHERE link_id = l.id AND (created_at AT TIME ZONE 'Africa/Lagos')::date = (now() AT TIME ZONE 'Africa/Lagos')::date;
  IF v_today >= c_max_per_day THEN
    PERFORM public.app_home_care_visit_log(l.id, false, 'photo_limit', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'limit');
  END IF;

  INSERT INTO public.home_care_visit_photos (visit_id, client_photo_id, client_visit_id, link_id, enrolment_id, patient_id, hospital_id,
                                             member_key, member_name, kind, caption, mime, data, bytes, width, height, taken_at, ip, user_agent)
  VALUES (v.id, p_photo ->> 'clientPhotoId', v.client_visit_id, l.id, v.enrolment_id, v.patient_id, v.hospital_id,
          v.member_key, v.member_name, p_photo ->> 'kind', nullif(btrim(coalesce(p_photo ->> 'caption', '')), ''), p_photo ->> 'mime',
          p_photo ->> 'data', octet_length(decode(p_photo ->> 'data', 'base64')),
          (p_photo ->> 'width')::numeric::integer, (p_photo ->> 'height')::numeric::integer,
          (p_photo ->> 'takenAt')::timestamptz, c.ip, c.user_agent)
  RETURNING id INTO v_id;
  PERFORM public.app_home_care_visit_log(l.id, true, 'photo', c.ip, c.user_agent);
  RETURN jsonb_build_object('ok', true, 'photo_id', v_id, 'count', v_count + 1);
END;
$$;

-- ── Anonymous: the weekly updates on the patient's plan link ────────────────
CREATE OR REPLACE FUNCTION public.app_home_care_link_reports(p_token TEXT, p_pin TEXT, p_report_id TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s public.home_care_shares%ROWTYPE;
  r public.home_care_reports%ROWTYPE;
  c RECORD;
  v_err JSONB;
  v_out JSONB;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_home_care_client();
  SELECT * INTO s FROM public.home_care_shares
   WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  v_err := public.app_home_care_link_gate(s, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;
  UPDATE public.home_care_shares SET failed_pin_attempts = 0, locked_until = NULL WHERE id = s.id;

  -- Only the patient's plan link; a team member's duty link never sees reports.
  IF s.kind <> 'patient' THEN
    INSERT INTO public.home_care_share_access_log (share_id, ok, reason, ip, user_agent)
    VALUES (s.id, false, 'reports_not_patient', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'not_available');
  END IF;

  IF p_report_id IS NULL THEN
    SELECT coalesce(jsonb_agg(x ORDER BY ord DESC, id DESC), '[]'::jsonb) INTO v_out FROM (
      SELECT rp.id, coalesce(rp.sent_at, rp.updated_at) AS ord,
             CASE WHEN rp.include_hiv IS NOT FALSE
               THEN jsonb_build_object('id', rp.id, 'private', true, 'sent_at', rp.sent_at)
               ELSE jsonb_build_object(
                 'id', rp.id, 'private', false, 'sent_at', rp.sent_at,
                 'period_start', rp.period_start, 'period_end', rp.period_end,
                 'title', rp.content -> 'title', 'greeting', rp.content -> 'greeting',
                 'sections', rp.content -> 'sections', 'closing', rp.content -> 'closing',
                 'progress', rp.content -> 'progress',
                 'photo_count', (SELECT count(*) FROM public.home_care_visit_photos ph
                                  WHERE ph.enrolment_id = s.enrolment_id
                                    AND ph.id = ANY (public.app_home_care_report_photo_ids(rp.content))))
             END AS x
        FROM public.home_care_reports rp
       WHERE rp.enrolment_id = s.enrolment_id AND rp.status = 'sent'
       ORDER BY coalesce(rp.sent_at, rp.updated_at) DESC
       LIMIT 60) q;
    INSERT INTO public.home_care_share_access_log (share_id, ok, reason, ip, user_agent)
    VALUES (s.id, true, 'reports', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', true, 'reports', v_out);
  END IF;

  -- One report's photos: a sent report of this enrolment without HIV information.
  IF p_report_id !~ '^[A-Za-z0-9_-]{1,80}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;
  SELECT * INTO r FROM public.home_care_reports
   WHERE id = p_report_id AND enrolment_id = s.enrolment_id AND status = 'sent' AND include_hiv IS FALSE;
  IF NOT FOUND THEN
    INSERT INTO public.home_care_share_access_log (share_id, ok, reason, ip, user_agent)
    VALUES (s.id, false, 'report_photos_not_found', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', ph.id, 'kind', ph.kind, 'caption', ph.caption, 'mime', ph.mime,
                                               'data', ph.data, 'taken_at', coalesce(ph.taken_at, ph.created_at))
                            ORDER BY coalesce(ph.taken_at, ph.created_at)), '[]'::jsonb)
    INTO v_out
    FROM public.home_care_visit_photos ph
   WHERE ph.enrolment_id = s.enrolment_id AND ph.id = ANY (public.app_home_care_report_photo_ids(r.content));
  INSERT INTO public.home_care_share_access_log (share_id, ok, reason, ip, user_agent)
  VALUES (s.id, true, 'report_photos', c.ip, c.user_agent);
  RETURN jsonb_build_object('ok', true, 'report_id', r.id, 'photos', v_out);
END;
$$;

REVOKE ALL ON FUNCTION public.app_home_care_settings_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_can_manage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_home_care_can_manage() TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.app_home_care_image_magic_ok(BYTEA, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_visit_photo_problem(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_report_photo_ids(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_visit_photo_add(TEXT, TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_link_reports(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_home_care_visit_photo_add(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_home_care_link_reports(TEXT, TEXT, TEXT) TO anon, authenticated, service_role;

COMMENT ON TABLE public.home_care_settings IS 'The practice''s home-care settings, one row per hospital (or ''practice''): shared by every device; changed only by members who may manage home care; last write wins by updated_at. See supabase/migrations/20261208100000_home_care_settings_photos_reports.sql.';
COMMENT ON TABLE public.home_care_visit_photos IS 'Photos a team member added to their own home-care visit through the visit link (at most 4 a visit). Written only by app_home_care_visit_photo_add().';

NOTIFY pgrst, 'reload schema';
