-- ============================================================================
-- Team briefing on the team links, read-only (owner's request, 20 Dec 2026)
--
-- Staff devices build the patient briefing slideshow from the record and
-- publish it here whenever what the slides say changes
-- (src/domains/briefing/publish.ts). The team links show it read-only, with
-- no download:
--   nurse link for admitted patients  -> that patient's ward briefing
--                                        (only while still assigned AND
--                                        admitted), the full copy
--   home care visit link (a member)   -> the enrolment's briefing (only
--                                        while home care is active): the full
--                                        copy when HIV is shared with that
--                                        member (their own choice, else the
--                                        role default: doctor, nurse, wound
--                                        care nurse, pharmacist), otherwise
--                                        the copy without HIV
--   caregiver link                    -> the copy without HIV, always
--
-- New table:
--   patient_briefings   one row per patient, place and copy:
--                       id = <setting>:<admission or enrolment id>:<full|no_hiv>.
--                       Class 'patient'. Staff insert and update (never
--                       delete); who published it and when are set here.
--
-- anon: NO table access. Three SECURITY DEFINER functions only, each checking
-- the link and PIN exactly as the link's own open function does (the same
-- gate, so wrong PINs count towards the same lock-out):
--   app_ward_nurse_briefing(p_token, p_pin, p_patient_id)
--   app_home_care_visit_briefing(p_token, p_pin)
--   app_home_care_family_briefing(p_token, p_pin)
--   -> { ok: true, briefing: <deck or null>, published_at } or { ok: false, error }
--
-- Additive and idempotent: safe to run and to re-run. Run by hand in the
-- Supabase SQL editor AFTER 20261231120000_ward_nurse_links.sql.
-- ============================================================================

BEGIN;

DO $$
BEGIN
  IF to_regprocedure('public.app_home_care_client()') IS NULL THEN
    RAISE EXCEPTION 'Run 20261205120000_home_care.sql first (app_home_care_client).';
  END IF;
  IF to_regprocedure('public.app_ward_nurse_gate(public.ward_nurse_links,text,text,text)') IS NULL THEN
    RAISE EXCEPTION 'Run 20261231120000_ward_nurse_links.sql first (app_ward_nurse_gate).';
  END IF;
  IF to_regprocedure('public.app_home_care_visit_gate(public.home_care_visit_links,text,text,text)') IS NULL THEN
    RAISE EXCEPTION 'Run 20261206140000_home_care_visits.sql first (app_home_care_visit_gate).';
  END IF;
  IF to_regprocedure('public.app_home_care_family_gate(public.home_care_family_links,text,text,text)') IS NULL THEN
    RAISE EXCEPTION 'Run 20261229100000_home_care_family_link.sql first (app_home_care_family_gate).';
  END IF;
END $$;

-- ── Table ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.patient_briefings (
  id                  TEXT PRIMARY KEY,
  patient_id          TEXT NOT NULL,
  hospital_id         TEXT,
  setting             TEXT NOT NULL,
  scope_id            TEXT NOT NULL,
  variant             TEXT NOT NULL,
  deck                JSONB NOT NULL,
  content_hash        TEXT NOT NULL,
  built_at            TIMESTAMPTZ NOT NULL,
  published_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_by        TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT patient_briefings_setting_chk CHECK (setting IN ('ward', 'home_care')),
  CONSTRAINT patient_briefings_variant_chk CHECK (variant IN ('full', 'no_hiv')),
  CONSTRAINT patient_briefings_id_chk CHECK (id = setting || ':' || scope_id || ':' || variant),
  CONSTRAINT patient_briefings_deck_chk CHECK (coalesce(jsonb_typeof(deck), '') = 'object' AND coalesce(jsonb_typeof(deck -> 'slides'), '') = 'array'),
  CONSTRAINT patient_briefings_size_chk CHECK (octet_length(deck::text) <= 600000),
  CONSTRAINT patient_briefings_hash_chk CHECK (length(content_hash) BETWEEN 8 AND 64)
);
CREATE INDEX IF NOT EXISTS idx_patient_briefings_patient ON public.patient_briefings (patient_id);
CREATE INDEX IF NOT EXISTS idx_patient_briefings_scope ON public.patient_briefings (setting, scope_id, variant);

-- Who published and when are set here, never taken from the client; the place
-- a row describes never changes.
CREATE OR REPLACE FUNCTION public.app_patient_briefings_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me TEXT;
BEGIN
  IF to_regprocedure('public.app_user_id()') IS NOT NULL THEN
    EXECUTE 'SELECT public.app_user_id()' INTO v_me;
  END IF;
  IF NEW.built_at > now() + interval '10 minutes' THEN
    NEW.built_at := now();
  END IF;
  NEW.published_at := now();
  NEW.published_by := v_me;
  NEW.updated_at := now();
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
  ELSE
    NEW.created_at := OLD.created_at;
    IF NEW.id <> OLD.id OR NEW.patient_id <> OLD.patient_id OR NEW.setting <> OLD.setting
       OR NEW.scope_id <> OLD.scope_id OR NEW.variant <> OLD.variant THEN
      RAISE EXCEPTION 'A briefing row keeps its patient and place.' USING ERRCODE = '22023';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.app_patient_briefings_guard() FROM PUBLIC;
DROP TRIGGER IF EXISTS trg_patient_briefings_guard ON public.patient_briefings;
CREATE TRIGGER trg_patient_briefings_guard BEFORE INSERT OR UPDATE ON public.patient_briefings
  FOR EACH ROW EXECUTE FUNCTION public.app_patient_briefings_guard();

-- ── Access ──────────────────────────────────────────────────────────────────
REVOKE ALL ON public.patient_briefings FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.patient_briefings TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.patient_briefings TO authenticated;

DO $$
DECLARE
  scoped BOOLEAN := false;
  pexpr TEXT := 'public.app_can_access_patient(patient_id::text, hospital_id::text)';
BEGIN
  IF to_regclass('app_private.access_policy_state') IS NOT NULL
     AND to_regprocedure('public.app_can_access_patient(text,text)') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM app_private.access_policy_state WHERE hospital_scoped IS TRUE)'
      INTO scoped;
  END IF;
  ALTER TABLE public.patient_briefings ENABLE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS app_members_all ON public.patient_briefings;
  DROP POLICY IF EXISTS app_scoped_all ON public.patient_briefings;
  IF NOT scoped THEN
    EXECUTE 'CREATE POLICY app_members_all ON public.patient_briefings FOR ALL TO authenticated '
            'USING (public.is_app_member()) WITH CHECK (public.is_app_member())';
  ELSE
    EXECUTE format('CREATE POLICY app_scoped_all ON public.patient_briefings FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', pexpr, pexpr);
  END IF;

  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('patient_briefings', 'patient', 'patient_id', 'hospital_id', NULL, NULL)
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- Staff never delete a briefing (the next publish replaces it).
DROP POLICY IF EXISTS app_patient_briefings_no_delete ON public.patient_briefings;
CREATE POLICY app_patient_briefings_no_delete ON public.patient_briefings AS RESTRICTIVE FOR DELETE TO authenticated USING (false);

-- ── The links' read-only functions ──────────────────────────────────────────
-- The stored deck and when it was published, or nulls.
CREATE OR REPLACE FUNCTION public.app_patient_briefing_of(p_setting TEXT, p_scope TEXT, p_variant TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(
    (SELECT jsonb_build_object('ok', true, 'briefing', b.deck, 'published_at', b.published_at)
       FROM public.patient_briefings b
      WHERE b.id = p_setting || ':' || p_scope || ':' || p_variant),
    jsonb_build_object('ok', true, 'briefing', NULL, 'published_at', NULL));
$$;

CREATE OR REPLACE FUNCTION public.app_ward_nurse_briefing(p_token TEXT, p_pin TEXT, p_patient_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l public.ward_nurse_links%ROWTYPE;
  c RECORD;
  v_err JSONB;
  v_adm TEXT;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_home_care_client();
  SELECT * INTO l FROM public.ward_nurse_links WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  v_err := public.app_ward_nurse_gate(l, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;
  UPDATE public.ward_nurse_links SET failed_pin_attempts = 0, locked_until = NULL WHERE id = l.id;

  SELECT lp.admission_id INTO v_adm
    FROM public.ward_nurse_link_patients lp
    JOIN public.admissions a ON a.id::text = lp.admission_id AND a.patient_id::text = lp.patient_id
   WHERE lp.link_id = l.id AND lp.removed_at IS NULL AND lp.patient_id = coalesce(p_patient_id, '') AND a.status = 'active'
   LIMIT 1;
  IF v_adm IS NULL THEN
    PERFORM public.app_ward_nurse_log(l.id, false, 'briefing_not_assigned', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'not_assigned');
  END IF;
  PERFORM public.app_ward_nurse_log(l.id, true, 'briefing', c.ip, c.user_agent);
  RETURN public.app_patient_briefing_of('ward', v_adm, 'full');
END;
$$;

CREATE OR REPLACE FUNCTION public.app_home_care_visit_briefing(p_token TEXT, p_pin TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l public.home_care_visit_links%ROWTYPE;
  c RECORD;
  v_err JSONB;
  v_status TEXT;
  v_team JSONB;
  v_member JSONB;
  v_hiv BOOLEAN := false;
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

  SELECT e.status, e.team INTO v_status, v_team FROM public.home_care_enrolments e WHERE e.id = l.enrolment_id;
  IF coalesce(v_status, '') <> 'active' THEN
    PERFORM public.app_home_care_visit_log(l.id, false, 'briefing_not_active', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'not_active');
  END IF;
  -- HIV is shared with this member: their own choice, else their role's default
  -- (src/domains/home-care/conditions.ts hivSharedWith). A member no longer on
  -- the team gets the copy without HIV.
  IF jsonb_typeof(v_team) = 'array' THEN
    SELECT m INTO v_member FROM jsonb_array_elements(v_team) m WHERE m ->> 'id' = l.member_key LIMIT 1;
  END IF;
  IF v_member IS NOT NULL THEN
    IF jsonb_typeof(v_member -> 'shareHivInfo') = 'boolean' THEN
      v_hiv := (v_member ->> 'shareHivInfo')::boolean;
    ELSE
      v_hiv := coalesce(v_member ->> 'role', '') IN ('doctor', 'nurse', 'wound_care_nurse', 'pharmacist');
    END IF;
  END IF;
  PERFORM public.app_home_care_visit_log(l.id, true, 'briefing', c.ip, c.user_agent);
  RETURN public.app_patient_briefing_of('home_care', l.enrolment_id, CASE WHEN v_hiv THEN 'full' ELSE 'no_hiv' END);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_home_care_family_briefing(p_token TEXT, p_pin TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l public.home_care_family_links%ROWTYPE;
  c RECORD;
  v_err JSONB;
  v_status TEXT;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_home_care_client();
  SELECT * INTO l FROM public.home_care_family_links WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  v_err := public.app_home_care_family_gate(l, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;
  UPDATE public.home_care_family_links SET failed_pin_attempts = 0, locked_until = NULL WHERE id = l.id;

  SELECT e.status INTO v_status FROM public.home_care_enrolments e WHERE e.id = l.enrolment_id;
  IF coalesce(v_status, '') <> 'active' THEN
    PERFORM public.app_home_care_family_log(l.id, false, 'briefing_not_active', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'not_active');
  END IF;
  PERFORM public.app_home_care_family_log(l.id, true, 'briefing', c.ip, c.user_agent);
  -- Caregivers never see HIV, the same rule as their chart link.
  RETURN public.app_patient_briefing_of('home_care', l.enrolment_id, 'no_hiv');
END;
$$;

REVOKE ALL ON FUNCTION public.app_patient_briefing_of(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_ward_nurse_briefing(TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_visit_briefing(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_family_briefing(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_ward_nurse_briefing(TEXT, TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_home_care_visit_briefing(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_home_care_family_briefing(TEXT, TEXT) TO anon, authenticated, service_role;

COMMENT ON TABLE public.patient_briefings IS 'The team briefing slideshow as last published by a staff device (src/domains/briefing/publish.ts). Read by anon only through app_ward_nurse_briefing() / app_home_care_visit_briefing() / app_home_care_family_briefing(); see supabase/migrations/20270101100000_patient_briefings.sql.';

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Check: the table, its policies, and the three functions anon may call.
SELECT 'patient_briefings' AS item, to_regclass('public.patient_briefings') IS NOT NULL AS present
UNION ALL SELECT 'app_ward_nurse_briefing', to_regprocedure('public.app_ward_nurse_briefing(text,text,text)') IS NOT NULL
UNION ALL SELECT 'app_home_care_visit_briefing', to_regprocedure('public.app_home_care_visit_briefing(text,text)') IS NOT NULL
UNION ALL SELECT 'app_home_care_family_briefing', to_regprocedure('public.app_home_care_family_briefing(text,text)') IS NOT NULL
UNION ALL SELECT 'anon cannot read the table', NOT has_table_privilege('anon', 'public.patient_briefings', 'SELECT');
