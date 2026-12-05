-- ============================================================================
-- Home care: the two OPEN links, and the needs-assessment step.
--
--   /home-care-apply   anyone may apply for home care (a patient, or a parent /
--                      relative / carer for them);
--   /home-care-join    anyone may offer to join the home-care team.
--
-- One practice-wide URL each, shared on WhatsApp, flyers and the website. NO
-- token and NO PIN: the protection is (1) anon reaches only three SECURITY
-- DEFINER functions, never a table; (2) strict server-side validation and a
-- size cap; (3) a honeypot field and a minimum fill time (bots are told "thank
-- you" and nothing is stored); (4) rate limits per IP and overall; and (5)
-- every form is stored as PENDING and reviewed by staff before anything
-- happens — nothing reaches the medical record until a member of staff
-- accepts an application (the app then registers or matches the patient and
-- creates a draft enrolment) or approves a team profile.
--
-- Needs this migration first: 20261205120000_home_care.sql (home_care_enrolments
-- and the app_home_care_jt / _str_ok / _opt_str / _phone_ok helpers).
--
-- New tables (classified in supabase/manual/20261020100000_hospital_scoping.sql):
--   home_care_applications     one application: the signed payload (JSONB) and
--                              the columns the review list needs; pending ->
--                              accepted (linked to the patient and the draft
--                              enrolment) | declined (reason) | spam.
--                              Class 'patient' (patient_id once accepted; until
--                              then the row's hospital_id decides).
--   home_care_team_profiles    one "join the team" profile: pending ->
--                              approved (the TeamEditor directory) | rejected
--                              (reason) | spam. Class 'hospital'.
--   home_care_intake_log       every submit attempt (ok or refused, with the
--                              reason and the IP): the rate limits count it.
--                              Class 'service_only' (no client access).
--   home_care_public_config    ONE row: the practice name / phone / WhatsApp /
--                              email / address the open pages show, the
--                              hospital the forms are filed under, and two
--                              switches to pause either form. Edited here, in
--                              the SQL editor. Class 'service_only'.
--
-- ROUTING AND SCOPING FOR AN OPEN LINK
--   The practice has one hospital: the submit functions stamp every row with
--   home_care_public_config.hospital_id. This migration fills it when the
--   hospitals table has exactly one row; otherwise it stays NULL, which means
--   "every member" (as for legacy rows), until the owner sets it:
--     UPDATE public.home_care_public_config SET hospital_id = '<hospital id>';
--
-- anon: three functions, nothing else.
--   app_home_care_public_info()           -> practice name / phone / WhatsApp / email / address, open switches
--   app_home_care_apply_submit(p_payload) -> { ok, reference: 'HC-XXXXXX', submitted_at } or a reason
--   app_home_care_join_submit(p_payload)  -> { ok, reference: 'HT-XXXXXX', submitted_at } or a reason
--
-- RATE LIMITS (constants in app_home_care_intake_gate):
--   per IP, stored forms:     3 an hour, 10 a day           (each form separately)
--   per IP, refused attempts: 20 an hour (bad payloads, honeypot, too fast)
--   overall, stored forms:    200 applications a day, 100 team profiles a day
--   Over a limit: { ok: false, error: 'rate_limited' } and nothing stored.
-- SIZE: the whole payload at most 250 KB; everything but the signature image at
--   most 32 KB; the signature PNG (base64) 200 to 200 000 characters.
--
-- SIGNATURES: each form is signed on the page. The payload carries the signer's
-- typed name, the device time, the consent text version and the SHA-256 the
-- page computed over the form (src/domains/home-care/intake.ts,
-- intakeContentHash); the server requires them and stores the server time.
-- Staff screens re-compute the hash. The application signature confirms the
-- application and its consents only; the care agreement is signed later on
-- the plan link.
--
-- ACCESS (authenticated members, hospital-scoped when scoping is on): read
-- both tables; update ONLY the decision columns. No client inserts or deletes
-- anything here. Column privileges keep the IP / user agent readable (for
-- spam review) but not writable.
--
-- ALSO: home_care_enrolments gains `assessment` (the needs assessment, JSONB)
-- and `application_id` (the application it came from).
--
-- RETENTION: the privacy notice on the form promises that an application that
-- does not go ahead is deleted within 12 months. No client can delete; the
-- owner deletes them here, e.g. once a month:
--   DELETE FROM public.home_care_applications
--    WHERE status IN ('declined', 'spam') AND submitted_at < now() - interval '12 months';
-- The submit functions prune the attempt log after 30 days.
--
-- Additive and idempotent: safe to run and to re-run. Run by hand in the
-- Supabase SQL editor.
-- ============================================================================

-- ── Enrolments: the needs assessment and the application it came from ──────
ALTER TABLE public.home_care_enrolments ADD COLUMN IF NOT EXISTS assessment JSONB;
ALTER TABLE public.home_care_enrolments ADD COLUMN IF NOT EXISTS application_id TEXT;
CREATE INDEX IF NOT EXISTS idx_home_care_enrolments_application ON public.home_care_enrolments (application_id);

-- ── The public configuration (one row) ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.home_care_public_config (
  id                 BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  practice_name      TEXT,
  practice_phone     TEXT,
  practice_whatsapp  TEXT,
  practice_email     TEXT,
  practice_address   TEXT,
  hospital_id        TEXT,
  applications_open  BOOLEAN NOT NULL DEFAULT TRUE,
  team_signup_open   BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO public.home_care_public_config (id, practice_name, practice_phone, practice_email, practice_address)
VALUES (TRUE, 'AstroHEALTH Services', '+234 902 872 4839', 'info.astrohealth@gmail.com', 'Enugu, Nigeria')
ON CONFLICT (id) DO NOTHING;

-- One hospital: file the open forms under it.
DO $$
DECLARE
  n INTEGER;
  h TEXT;
BEGIN
  IF to_regclass('public.hospitals') IS NOT NULL THEN
    EXECUTE 'SELECT count(*), min(id::text) FROM public.hospitals' INTO n, h;
    IF n = 1 THEN
      UPDATE public.home_care_public_config SET hospital_id = h, updated_at = now() WHERE id AND hospital_id IS NULL;
    END IF;
  END IF;
END $$;

-- ── Applications ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.home_care_applications (
  id               TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  reference        TEXT NOT NULL,
  hospital_id      TEXT,
  patient_name     TEXT NOT NULL,
  contact_phone    TEXT,                               -- the patient's phone, else the applicant's
  applicant_role   TEXT NOT NULL,                      -- patient | parent_guardian | relative_carer
  applicant_name   TEXT,
  applicant_phone  TEXT,
  care_needs       TEXT[] NOT NULL DEFAULT '{}',
  lga              TEXT,
  state            TEXT,
  payload          JSONB NOT NULL,
  content_hash     TEXT NOT NULL,
  consent_version  TEXT NOT NULL,
  signer_name      TEXT NOT NULL,
  submitted_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  status           TEXT NOT NULL DEFAULT 'pending',
  reviewed_by      TEXT,
  reviewed_by_name TEXT,
  reviewed_at      TIMESTAMPTZ,
  decision_note    TEXT,
  patient_id       TEXT,
  enrolment_id     TEXT,
  ip               TEXT,
  user_agent       TEXT,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT home_care_applications_reference_key UNIQUE (reference),
  CONSTRAINT home_care_applications_reference_chk CHECK (reference ~ '^HC-[A-HJ-NP-Z2-9]{6}$'),
  CONSTRAINT home_care_applications_status_chk CHECK (status IN ('pending', 'accepted', 'declined', 'spam')),
  CONSTRAINT home_care_applications_role_chk CHECK (applicant_role IN ('patient', 'parent_guardian', 'relative_carer')),
  CONSTRAINT home_care_applications_payload_chk CHECK (jsonb_typeof(payload) = 'object' AND octet_length(payload::text) <= 260000),
  CONSTRAINT home_care_applications_hash_chk CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT home_care_applications_accepted_chk CHECK (status <> 'accepted' OR (patient_id IS NOT NULL AND enrolment_id IS NOT NULL)),
  CONSTRAINT home_care_applications_declined_chk CHECK (status <> 'declined' OR length(btrim(coalesce(decision_note, ''))) > 0)
);
CREATE INDEX IF NOT EXISTS idx_home_care_applications_status ON public.home_care_applications (status, submitted_at);
CREATE INDEX IF NOT EXISTS idx_home_care_applications_patient ON public.home_care_applications (patient_id);

-- ── Team profiles ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.home_care_team_profiles (
  id                        TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  reference                 TEXT NOT NULL,
  hospital_id               TEXT,
  name                      TEXT NOT NULL,
  role                      TEXT NOT NULL,
  phone                     TEXT NOT NULL,
  email                     TEXT,
  registration_body         TEXT,
  registration_number       TEXT,
  registration_expires_on   DATE,
  home_area                 TEXT,
  competencies              TEXT[] NOT NULL DEFAULT '{}',
  fee_per_visit             NUMERIC,
  payload                   JSONB NOT NULL,
  content_hash              TEXT NOT NULL,
  consent_version           TEXT NOT NULL,
  signer_name               TEXT NOT NULL,
  submitted_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  status                    TEXT NOT NULL DEFAULT 'pending',
  reviewed_by               TEXT,
  reviewed_by_name          TEXT,
  reviewed_at               TIMESTAMPTZ,
  decision_note             TEXT,
  registration_verified_on  DATE,
  verification_note         TEXT,
  ip                        TEXT,
  user_agent                TEXT,
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT home_care_team_profiles_reference_key UNIQUE (reference),
  CONSTRAINT home_care_team_profiles_reference_chk CHECK (reference ~ '^HT-[A-HJ-NP-Z2-9]{6}$'),
  CONSTRAINT home_care_team_profiles_status_chk CHECK (status IN ('pending', 'approved', 'rejected', 'spam')),
  CONSTRAINT home_care_team_profiles_payload_chk CHECK (jsonb_typeof(payload) = 'object' AND octet_length(payload::text) <= 260000),
  CONSTRAINT home_care_team_profiles_hash_chk CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT home_care_team_profiles_rejected_chk CHECK (status <> 'rejected' OR length(btrim(coalesce(decision_note, ''))) > 0)
);
CREATE INDEX IF NOT EXISTS idx_home_care_team_profiles_status ON public.home_care_team_profiles (status, submitted_at);

-- ── Every submit attempt (for the rate limits) ─────────────────────────────
CREATE TABLE IF NOT EXISTS public.home_care_intake_log (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  form        TEXT NOT NULL,                           -- apply | join
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  ok          BOOLEAN NOT NULL,
  reason      TEXT NOT NULL,                           -- stored | rate_limited | closed | bad_payload | honeypot | too_fast
  ip          TEXT NOT NULL DEFAULT 'unknown',
  user_agent  TEXT,
  reference   TEXT,
  CONSTRAINT home_care_intake_log_form_chk CHECK (form IN ('apply', 'join'))
);
CREATE INDEX IF NOT EXISTS idx_home_care_intake_log_ip ON public.home_care_intake_log (form, ip, at);
CREATE INDEX IF NOT EXISTS idx_home_care_intake_log_at ON public.home_care_intake_log (form, at);

-- ── Decisions: what staff may change, and how ──────────────────────────────

-- An application: pending -> accepted (patient and enrolment linked) |
-- declined (a reason) | spam; spam may be put back to pending. Accepted and
-- declined are final. What was sent never changes.
CREATE OR REPLACE FUNCTION public.app_home_care_applications_guard()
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
  NEW.updated_at := now();
  IF OLD.status IN ('accepted', 'declined') THEN
    RAISE EXCEPTION 'This application has already been decided.' USING ERRCODE = '22023';
  END IF;
  IF OLD.status = 'spam' AND NEW.status NOT IN ('spam', 'pending') THEN
    RAISE EXCEPTION 'Put the application back to pending before deciding it.' USING ERRCODE = '22023';
  END IF;
  IF NEW.status = 'declined' AND coalesce(btrim(NEW.decision_note), '') = '' THEN
    RAISE EXCEPTION 'Give a reason for declining the application.' USING ERRCODE = '22023';
  END IF;
  IF NEW.status = 'accepted' AND (NEW.patient_id IS NULL OR NEW.enrolment_id IS NULL) THEN
    RAISE EXCEPTION 'An accepted application must be linked to the patient and the enrolment.' USING ERRCODE = '22023';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.reviewed_at := now();
    NEW.reviewed_by := coalesce(v_me, NEW.reviewed_by);
  ELSE
    NEW.reviewed_at := OLD.reviewed_at;
    NEW.reviewed_by := OLD.reviewed_by;
  END IF;
  IF NEW.status <> 'accepted' THEN
    NEW.patient_id := NULL;
    NEW.enrolment_id := NULL;
  END IF;
  NEW.id := OLD.id;
  NEW.reference := OLD.reference;
  NEW.hospital_id := OLD.hospital_id;
  NEW.patient_name := OLD.patient_name;
  NEW.contact_phone := OLD.contact_phone;
  NEW.applicant_role := OLD.applicant_role;
  NEW.applicant_name := OLD.applicant_name;
  NEW.applicant_phone := OLD.applicant_phone;
  NEW.care_needs := OLD.care_needs;
  NEW.lga := OLD.lga;
  NEW.state := OLD.state;
  NEW.payload := OLD.payload;
  NEW.content_hash := OLD.content_hash;
  NEW.consent_version := OLD.consent_version;
  NEW.signer_name := OLD.signer_name;
  NEW.submitted_at := OLD.submitted_at;
  NEW.ip := OLD.ip;
  NEW.user_agent := OLD.user_agent;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS app_home_care_applications_guard ON public.home_care_applications;
CREATE TRIGGER app_home_care_applications_guard
  BEFORE UPDATE ON public.home_care_applications
  FOR EACH ROW EXECUTE FUNCTION public.app_home_care_applications_guard();

-- A team profile: pending -> approved | rejected (a reason) | spam; an
-- approved profile may later be rejected (taken out of the directory, with a
-- reason); spam may be put back to pending. Rejected is final. The
-- verification date / note may be recorded while pending or approved.
CREATE OR REPLACE FUNCTION public.app_home_care_team_profiles_guard()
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
  NEW.updated_at := now();
  IF OLD.status = 'rejected' THEN
    RAISE EXCEPTION 'This team profile has already been rejected.' USING ERRCODE = '22023';
  END IF;
  IF OLD.status = 'approved' AND NEW.status NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'An approved profile can only be taken out of the directory (rejected with a reason).' USING ERRCODE = '22023';
  END IF;
  IF OLD.status = 'spam' AND NEW.status NOT IN ('spam', 'pending') THEN
    RAISE EXCEPTION 'Put the profile back to pending before deciding it.' USING ERRCODE = '22023';
  END IF;
  IF NEW.status = 'rejected' AND coalesce(btrim(NEW.decision_note), '') = '' THEN
    RAISE EXCEPTION 'Give a reason for rejecting the profile.' USING ERRCODE = '22023';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.reviewed_at := now();
    NEW.reviewed_by := coalesce(v_me, NEW.reviewed_by);
  ELSE
    NEW.reviewed_at := OLD.reviewed_at;
    NEW.reviewed_by := OLD.reviewed_by;
  END IF;
  NEW.id := OLD.id;
  NEW.reference := OLD.reference;
  NEW.hospital_id := OLD.hospital_id;
  NEW.name := OLD.name;
  NEW.role := OLD.role;
  NEW.phone := OLD.phone;
  NEW.email := OLD.email;
  NEW.registration_body := OLD.registration_body;
  NEW.registration_number := OLD.registration_number;
  NEW.registration_expires_on := OLD.registration_expires_on;
  NEW.home_area := OLD.home_area;
  NEW.competencies := OLD.competencies;
  NEW.fee_per_visit := OLD.fee_per_visit;
  NEW.payload := OLD.payload;
  NEW.content_hash := OLD.content_hash;
  NEW.consent_version := OLD.consent_version;
  NEW.signer_name := OLD.signer_name;
  NEW.submitted_at := OLD.submitted_at;
  NEW.ip := OLD.ip;
  NEW.user_agent := OLD.user_agent;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS app_home_care_team_profiles_guard ON public.home_care_team_profiles;
CREATE TRIGGER app_home_care_team_profiles_guard
  BEFORE UPDATE ON public.home_care_team_profiles
  FOR EACH ROW EXECUTE FUNCTION public.app_home_care_team_profiles_guard();

-- ── Privileges ──────────────────────────────────────────────────────────────
REVOKE ALL ON public.home_care_applications FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.home_care_team_profiles FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.home_care_intake_log FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.home_care_public_config FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.home_care_applications, public.home_care_team_profiles, public.home_care_intake_log, public.home_care_public_config TO service_role;

GRANT SELECT ON public.home_care_applications TO authenticated;
GRANT UPDATE (status, decision_note, reviewed_by, reviewed_by_name, patient_id, enrolment_id) ON public.home_care_applications TO authenticated;
GRANT SELECT ON public.home_care_team_profiles TO authenticated;
GRANT UPDATE (status, decision_note, reviewed_by, reviewed_by_name, registration_verified_on, verification_note) ON public.home_care_team_profiles TO authenticated;

-- ── Row level security ──────────────────────────────────────────────────────
DO $$
DECLARE
  scoped BOOLEAN := false;
  app_expr TEXT := 'public.app_can_access_patient(patient_id::text, hospital_id::text)';
  prof_expr TEXT := 'public.app_can_access_hospital(hospital_id::text)';
  t TEXT;
BEGIN
  IF to_regclass('app_private.access_policy_state') IS NOT NULL
     AND to_regprocedure('public.app_can_access_patient(text,text)') IS NOT NULL
     AND to_regprocedure('public.app_can_access_hospital(text)') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM app_private.access_policy_state WHERE hospital_scoped IS TRUE)'
      INTO scoped;
  END IF;

  FOREACH t IN ARRAY ARRAY['home_care_applications', 'home_care_team_profiles'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS app_members_all ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS app_scoped_all ON public.%I', t);
    IF scoped THEN
      EXECUTE format('CREATE POLICY app_scoped_all ON public.%I FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', t,
                     CASE WHEN t = 'home_care_applications' THEN app_expr ELSE prof_expr END,
                     CASE WHEN t = 'home_care_applications' THEN app_expr ELSE prof_expr END);
    ELSE
      EXECUTE format('CREATE POLICY app_members_all ON public.%I FOR ALL TO authenticated '
                     'USING (public.is_app_member()) WITH CHECK (public.is_app_member())', t);
    END IF;
  END LOOP;

  -- No client access at all: RLS on, no permissive policy, no grants.
  FOREACH t IN ARRAY ARRAY['home_care_intake_log', 'home_care_public_config'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS app_members_all ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS app_scoped_all ON public.%I', t);
  END LOOP;

  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('home_care_applications',   'patient',      'patient_id', 'hospital_id', NULL, NULL),
        ('home_care_team_profiles',  'hospital',     NULL,         'hospital_id', NULL, NULL),
        ('home_care_intake_log',     'service_only', NULL,         NULL,          NULL, NULL),
        ('home_care_public_config',  'service_only', NULL,         NULL,          NULL, NULL)
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- Only the SECURITY DEFINER functions insert; no client deletes anything.
DROP POLICY IF EXISTS app_home_care_applications_no_insert ON public.home_care_applications;
CREATE POLICY app_home_care_applications_no_insert ON public.home_care_applications AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (false);
DROP POLICY IF EXISTS app_home_care_applications_no_delete ON public.home_care_applications;
CREATE POLICY app_home_care_applications_no_delete ON public.home_care_applications AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_home_care_team_profiles_no_insert ON public.home_care_team_profiles;
CREATE POLICY app_home_care_team_profiles_no_insert ON public.home_care_team_profiles AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (false);
DROP POLICY IF EXISTS app_home_care_team_profiles_no_delete ON public.home_care_team_profiles;
CREATE POLICY app_home_care_team_profiles_no_delete ON public.home_care_team_profiles AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

-- ── Validation helpers (not callable by anon or members) ───────────────────

-- The first key of an object that is not allowed, or NULL.
CREATE OR REPLACE FUNCTION public.app_home_care_unknown_key(j JSONB, p_allowed TEXT[])
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$ SELECT k FROM jsonb_object_keys(j) AS k WHERE NOT (k = ANY (p_allowed)) LIMIT 1 $$;

-- An array of distinct allowed ids, at most p_max.
CREATE OR REPLACE FUNCTION public.app_home_care_ids_ok(j JSONB, p_allowed TEXT[], p_max INTEGER)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$ SELECT CASE WHEN coalesce(jsonb_typeof(j), 'missing') <> 'array' THEN false
                  ELSE jsonb_array_length(j) <= p_max
                       AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(j) e
                                        WHERE jsonb_typeof(e) <> 'string' OR NOT ((e #>> '{}') = ANY (p_allowed)))
                       AND (SELECT count(DISTINCT e #>> '{}') FROM jsonb_array_elements(j) e) = jsonb_array_length(j) END $$;

-- The length of a JSON array, or -1 when it is not one.
CREATE OR REPLACE FUNCTION public.app_home_care_len(j JSONB)
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$ SELECT CASE WHEN coalesce(jsonb_typeof(j), 'missing') = 'array' THEN jsonb_array_length(j) ELSE -1 END $$;

-- A JSON number as numeric, or NULL when it is not a number.
CREATE OR REPLACE FUNCTION public.app_home_care_num(j JSONB)
RETURNS NUMERIC
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$ SELECT CASE WHEN coalesce(jsonb_typeof(j), 'missing') = 'number' THEN (j #>> '{}')::numeric END $$;

-- The first key of a JSON value that is not an allowed key; '' when the value is not an object.
CREATE OR REPLACE FUNCTION public.app_home_care_bad_object(j JSONB, p_allowed TEXT[])
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$ SELECT CASE WHEN coalesce(jsonb_typeof(j), 'missing') <> 'object' THEN ''
                  ELSE public.app_home_care_unknown_key(j, p_allowed) END $$;

-- A real calendar date written YYYY-MM-DD, or NULL when it is not one.
CREATE OR REPLACE FUNCTION public.app_home_care_day(j JSONB)
RETURNS DATE
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  d DATE;
BEGIN
  IF coalesce(jsonb_typeof(j), 'missing') <> 'string' OR (j #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$' THEN
    RETURN NULL;
  END IF;
  d := to_date(j #>> '{}', 'YYYY-MM-DD');
  IF to_char(d, 'YYYY-MM-DD') <> (j #>> '{}') THEN
    RETURN NULL;
  END IF;
  RETURN d;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$;

-- Absent, empty, or a phone number.
CREATE OR REPLACE FUNCTION public.app_home_care_opt_phone(j JSONB)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$ SELECT j IS NULL OR j = '""'::jsonb OR public.app_home_care_phone_ok(j) $$;

-- Absent, empty, or an email address.
CREATE OR REPLACE FUNCTION public.app_home_care_opt_email(j JSONB)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$ SELECT j IS NULL OR j = '""'::jsonb
             OR (jsonb_typeof(j) = 'string' AND length(j #>> '{}') <= 160 AND btrim(j #>> '{}') ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$') $$;

-- The signature, the version and the size: shared by both forms.
-- Mirrors commonProblem() in src/domains/home-care/intake.ts.
CREATE OR REPLACE FUNCTION public.app_home_care_intake_common_problem(p JSONB, p_version TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  s JSONB := p -> 'signature';
  k TEXT;
  c_text_max CONSTANT INTEGER := 32000;        -- everything but the signature image, bytes
  c_total_max CONSTANT INTEGER := 250000;      -- the whole payload, bytes
  c_sig_min CONSTANT INTEGER := 200;           -- signature PNG, base64 characters
  c_sig_max CONSTANT INTEGER := 200000;
BEGIN
  IF (p -> 'v') IS DISTINCT FROM '1'::jsonb THEN RETURN 'version'; END IF;
  IF coalesce(p ->> 'consentVersion', '') <> p_version THEN RETURN 'consent version'; END IF;
  IF coalesce(p ->> 'contentHash', '') !~ '^[0-9a-f]{64}$' THEN RETURN 'content hash'; END IF;
  IF NOT public.app_home_care_opt_str(p -> 'website', 200) THEN RETURN 'website'; END IF;
  IF p ? 'fillSeconds' AND coalesce(public.app_home_care_num(p -> 'fillSeconds'), -1) < 0 THEN RETURN 'fill time'; END IF;
  IF NOT public.app_home_care_opt_str(p -> 'device', 300) THEN RETURN 'device'; END IF;
  IF public.app_home_care_jt(s) <> 'object' THEN RETURN 'signature'; END IF;
  k := public.app_home_care_unknown_key(s, ARRAY['signerName', 'signedAt', 'mime', 'data']);
  IF k IS NOT NULL THEN RETURN 'unknown field signature.' || left(k, 40); END IF;
  IF NOT public.app_home_care_str_ok(s -> 'signerName', 2, 120) OR btrim(s ->> 'signerName') !~ '\s' THEN RETURN 'signer name'; END IF;
  IF public.app_home_care_jt(s -> 'signedAt') <> 'string' OR length(s ->> 'signedAt') > 40 THEN RETURN 'signature'; END IF;
  IF coalesce(s ->> 'mime', '') <> 'image/png' OR public.app_home_care_jt(s -> 'data') <> 'string' THEN RETURN 'signature'; END IF;
  IF length(s ->> 'data') < c_sig_min OR length(s ->> 'data') > c_sig_max OR (s ->> 'data') !~ '^[A-Za-z0-9+/]+={0,2}$' THEN RETURN 'signature'; END IF;
  IF octet_length(p::text) > c_total_max THEN RETURN 'too large'; END IF;
  IF octet_length((p #- '{signature,data}')::text) > c_text_max THEN RETURN 'too large'; END IF;
  RETURN NULL;
END;
$$;

-- What is wrong with an application, or NULL. Mirrors applicationProblem()
-- in src/domains/home-care/intake.ts (the honeypot is handled by the caller).
CREATE OR REPLACE FUNCTION public.app_home_care_apply_problem(p JSONB)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  k TEXT;
  a JSONB; pt JSONB; ad JSONB; c JSONB; cl JSONB; h JSONB; pr JSONB; g JSONB;
  v_role TEXT;
  v_dob DATE;
  v_age INTEGER;
  v_required TEXT[];
  care_needs CONSTANT TEXT[] := ARRAY['wound_care', 'post_op', 'nursing', 'physiotherapy', 'nutrition', 'injections_iv',
                                      'catheter_stoma', 'palliative', 'elderly', 'child', 'other'];
  conditions CONSTANT TEXT[] := ARRAY['diabetes', 'hypertension', 'sickle_cell', 'stroke', 'heart', 'kidney', 'cancer',
                                      'asthma_copd', 'epilepsy', 'dementia', 'pressure_sores'];
  consents CONSTANT TEXT[] := ARRAY['data_processing', 'contact', 'accurate', 'meds_lab_excluded', 'not_emergency',
                                    'relative_authority', 'parental_responsibility'];
  days CONSTANT TEXT[] := ARRAY['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
BEGIN
  IF public.app_home_care_jt(p) <> 'object' THEN RETURN 'not an object'; END IF;
  k := public.app_home_care_unknown_key(p, ARRAY['v', 'kind', 'applicant', 'patient', 'address', 'care', 'clinical', 'home',
                                                 'preferences', 'consents', 'consentVersion', 'signature', 'contentHash',
                                                 'website', 'fillSeconds', 'device']);
  IF k IS NOT NULL THEN RETURN 'unknown field ' || left(k, 40); END IF;
  IF coalesce(p ->> 'kind', '') <> 'application' THEN RETURN 'kind'; END IF;

  a := p -> 'applicant';
  IF public.app_home_care_jt(a) <> 'object' THEN RETURN 'applicant'; END IF;
  k := public.app_home_care_unknown_key(a, ARRAY['role', 'name', 'phone', 'relationship', 'email']);
  IF k IS NOT NULL THEN RETURN 'unknown field applicant.' || left(k, 40); END IF;
  v_role := coalesce(a ->> 'role', '');
  IF v_role NOT IN ('patient', 'parent_guardian', 'relative_carer') THEN RETURN 'applicant role'; END IF;
  IF v_role <> 'patient' THEN
    IF NOT public.app_home_care_str_ok(a -> 'name', 2, 120) THEN RETURN 'applicant name'; END IF;
    IF NOT public.app_home_care_phone_ok(a -> 'phone') THEN RETURN 'applicant phone'; END IF;
    IF NOT public.app_home_care_str_ok(a -> 'relationship', 2, 60) THEN RETURN 'relationship'; END IF;
  ELSIF NOT public.app_home_care_opt_str(a -> 'name', 120) OR NOT public.app_home_care_opt_str(a -> 'relationship', 60)
        OR NOT public.app_home_care_opt_phone(a -> 'phone') THEN
    RETURN 'applicant';
  END IF;
  IF NOT public.app_home_care_opt_email(a -> 'email') THEN RETURN 'applicant email'; END IF;

  pt := p -> 'patient';
  IF public.app_home_care_jt(pt) <> 'object' THEN RETURN 'patient'; END IF;
  k := public.app_home_care_unknown_key(pt, ARRAY['fullName', 'dateOfBirth', 'ageYears', 'sex', 'phone', 'altPhone', 'email',
                                                  'existingPatient', 'hospitalNumber']);
  IF k IS NOT NULL THEN RETURN 'unknown field patient.' || left(k, 40); END IF;
  IF NOT public.app_home_care_str_ok(pt -> 'fullName', 2, 120) OR btrim(pt ->> 'fullName') !~ '\s' THEN RETURN 'patient name'; END IF;
  IF pt ? 'dateOfBirth' THEN
    v_dob := public.app_home_care_day(pt -> 'dateOfBirth');
    IF v_dob IS NULL OR v_dob < DATE '1900-01-01' OR v_dob > current_date THEN RETURN 'date of birth'; END IF;
    IF pt ? 'ageYears' THEN RETURN 'age'; END IF;
    v_age := date_part('year', age(current_date, v_dob))::int;
  ELSE
    IF public.app_home_care_jt(pt -> 'ageYears') <> 'number' OR (pt ->> 'ageYears') !~ '^\d{1,3}$' THEN
      RETURN 'age';
    END IF;
    v_age := (pt ->> 'ageYears')::int;
    IF v_age > 120 THEN RETURN 'age'; END IF;
  END IF;
  IF coalesce(pt ->> 'sex', '') NOT IN ('male', 'female') THEN RETURN 'sex'; END IF;
  IF v_role = 'patient' AND NOT public.app_home_care_phone_ok(pt -> 'phone') THEN RETURN 'patient phone'; END IF;
  IF v_role <> 'patient' AND NOT public.app_home_care_opt_phone(pt -> 'phone') THEN RETURN 'patient phone'; END IF;
  IF NOT public.app_home_care_opt_phone(pt -> 'altPhone') THEN RETURN 'alternative phone'; END IF;
  IF NOT public.app_home_care_opt_email(pt -> 'email') THEN RETURN 'patient email'; END IF;
  IF coalesce(pt ->> 'existingPatient', '') NOT IN ('yes', 'no', 'unsure') THEN RETURN 'existing patient'; END IF;
  IF NOT public.app_home_care_opt_str(pt -> 'hospitalNumber', 40) THEN RETURN 'hospital number'; END IF;

  -- A child (under 18) is applied for by a parent or legal guardian, never by
  -- the child or anyone else; "parent / guardian" is for a child only.
  IF v_age < 18 AND v_role <> 'parent_guardian' THEN RETURN 'child applicant'; END IF;
  IF v_role = 'parent_guardian' AND v_age >= 18 THEN RETURN 'guardian of adult'; END IF;

  ad := p -> 'address';
  IF public.app_home_care_jt(ad) <> 'object' THEN RETURN 'address'; END IF;
  k := public.app_home_care_unknown_key(ad, ARRAY['house', 'landmark', 'lga', 'state', 'gps']);
  IF k IS NOT NULL THEN RETURN 'unknown field address.' || left(k, 40); END IF;
  IF NOT public.app_home_care_str_ok(ad -> 'house', 5, 200) THEN RETURN 'house address'; END IF;
  IF NOT public.app_home_care_opt_str(ad -> 'landmark', 200) THEN RETURN 'landmark'; END IF;
  IF NOT public.app_home_care_str_ok(ad -> 'lga', 2, 80) THEN RETURN 'lga'; END IF;
  IF NOT public.app_home_care_str_ok(ad -> 'state', 2, 80) THEN RETURN 'state'; END IF;
  IF ad ? 'gps' THEN
    g := ad -> 'gps';
    IF public.app_home_care_bad_object(g, ARRAY['lat', 'lng', 'accuracyM']) IS NOT NULL THEN RETURN 'location'; END IF;
    IF coalesce(abs(public.app_home_care_num(g -> 'lat')), 999) > 90 OR coalesce(abs(public.app_home_care_num(g -> 'lng')), 999) > 180 THEN
      RETURN 'location';
    END IF;
    IF g ? 'accuracyM' AND coalesce(public.app_home_care_num(g -> 'accuracyM'), -1) NOT BETWEEN 0 AND 100000 THEN
      RETURN 'location';
    END IF;
  END IF;

  c := p -> 'care';
  IF public.app_home_care_jt(c) <> 'object' THEN RETURN 'care'; END IF;
  k := public.app_home_care_unknown_key(c, ARRAY['needs', 'otherNeed', 'description']);
  IF k IS NOT NULL THEN RETURN 'unknown field care.' || left(k, 40); END IF;
  IF NOT public.app_home_care_ids_ok(c -> 'needs', care_needs, 11) OR public.app_home_care_len(c -> 'needs') < 1 THEN RETURN 'care needs'; END IF;
  IF (c -> 'needs') ? 'other' THEN
    IF NOT public.app_home_care_str_ok(c -> 'otherNeed', 2, 200) THEN RETURN 'other need'; END IF;
  ELSIF c ? 'otherNeed' THEN
    RETURN 'other need';
  END IF;
  IF NOT public.app_home_care_str_ok(c -> 'description', 10, 2000) THEN RETURN 'description'; END IF;

  cl := p -> 'clinical';
  IF public.app_home_care_jt(cl) <> 'object' THEN RETURN 'clinical'; END IF;
  k := public.app_home_care_unknown_key(cl, ARRAY['diagnosis', 'recentSurgery', 'referrer', 'medicines', 'allergies',
                                                  'conditions', 'otherCondition']);
  IF k IS NOT NULL THEN RETURN 'unknown field clinical.' || left(k, 40); END IF;
  IF NOT public.app_home_care_opt_str(cl -> 'diagnosis', 400) THEN RETURN 'diagnosis'; END IF;
  IF NOT public.app_home_care_opt_str(cl -> 'recentSurgery', 400) THEN RETURN 'recentSurgery'; END IF;
  IF NOT public.app_home_care_opt_str(cl -> 'referrer', 400) THEN RETURN 'referrer'; END IF;
  IF NOT public.app_home_care_opt_str(cl -> 'allergies', 400) THEN RETURN 'allergies'; END IF;
  IF NOT public.app_home_care_opt_str(cl -> 'otherCondition', 400) THEN RETURN 'otherCondition'; END IF;
  IF NOT public.app_home_care_opt_str(cl -> 'medicines', 1500) THEN RETURN 'medicines'; END IF;
  IF NOT public.app_home_care_ids_ok(cl -> 'conditions', conditions, 11) THEN RETURN 'conditions'; END IF;

  h := p -> 'home';
  IF public.app_home_care_jt(h) <> 'object' THEN RETURN 'home'; END IF;
  k := public.app_home_care_unknown_key(h, ARRAY['mobility', 'livesWith']);
  IF k IS NOT NULL THEN RETURN 'unknown field home.' || left(k, 40); END IF;
  IF coalesce(h ->> 'mobility', '') NOT IN ('unaided', 'with_help', 'bedbound') THEN RETURN 'mobility'; END IF;
  IF NOT public.app_home_care_opt_str(h -> 'livesWith', 200) THEN RETURN 'lives with'; END IF;

  pr := p -> 'preferences';
  IF public.app_home_care_jt(pr) <> 'object' THEN RETURN 'preferences'; END IF;
  k := public.app_home_care_unknown_key(pr, ARRAY['startDate', 'days', 'times', 'notes', 'heardFrom']);
  IF k IS NOT NULL THEN RETURN 'unknown field preferences.' || left(k, 40); END IF;
  IF pr ? 'startDate' AND public.app_home_care_day(pr -> 'startDate') IS NULL THEN RETURN 'start date'; END IF;
  IF NOT public.app_home_care_ids_ok(pr -> 'days', days, 7) THEN RETURN 'days'; END IF;
  IF pr ? 'times' AND coalesce(pr ->> 'times', '') NOT IN ('morning', 'afternoon', 'evening', 'any') THEN RETURN 'times'; END IF;
  IF NOT public.app_home_care_opt_str(pr -> 'notes', 1500) THEN RETURN 'notes'; END IF;
  IF pr ? 'heardFrom' AND coalesce(pr ->> 'heardFrom', '') NOT IN ('whatsapp', 'flyer', 'website', 'doctor', 'friend_family',
                                                                   'social_media', 'existing_patient', 'other') THEN
    RETURN 'heard from';
  END IF;

  -- Every statement shown for this applicant must be ticked (meds_lab_excluded included).
  IF NOT public.app_home_care_ids_ok(p -> 'consents', consents, 7) THEN RETURN 'consents'; END IF;
  v_required := ARRAY['data_processing', 'contact', 'accurate', 'meds_lab_excluded', 'not_emergency']
             || CASE v_role WHEN 'relative_carer' THEN ARRAY['relative_authority']
                            WHEN 'parent_guardian' THEN ARRAY['parental_responsibility']
                            ELSE ARRAY[]::TEXT[] END;
  FOREACH k IN ARRAY v_required LOOP
    IF NOT ((p -> 'consents') ? k) THEN RETURN 'consents'; END IF;
  END LOOP;

  RETURN public.app_home_care_intake_common_problem(p, 'HC-APPLY-2026.12-v1');
END;
$$;

-- What is wrong with a team profile, or NULL. Mirrors teamProfileProblem().
CREATE OR REPLACE FUNCTION public.app_home_care_join_problem(p JSONB)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  k TEXT;
  r JSONB; av JSONB; x JSONB;
  v_role TEXT;
  roles CONSTANT TEXT[] := ARRAY['nurse', 'doctor', 'physiotherapist', 'dietician', 'wound_care_nurse', 'care_assistant',
                                 'occupational_therapist', 'pharmacist', 'phlebotomist', 'other'];
  competencies CONSTANT TEXT[] := ARRAY['paediatric', 'elderly', 'wound_care', 'palliative', 'iv_therapy', 'injections',
                                        'stoma_catheter', 'pressure_care', 'diabetes', 'tube_feeding', 'tracheostomy',
                                        'rehabilitation', 'nutrition', 'phlebotomy', 'mental_health'];
  consents CONSTANT TEXT[] := ARRAY['data_directory', 'standards', 'confidentiality', 'declaration'];
  days CONSTANT TEXT[] := ARRAY['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
BEGIN
  IF public.app_home_care_jt(p) <> 'object' THEN RETURN 'not an object'; END IF;
  k := public.app_home_care_unknown_key(p, ARRAY['v', 'kind', 'name', 'role', 'roleDetail', 'registration', 'qualifications',
                                                 'yearsExperience', 'competencies', 'otherCompetency', 'phone', 'email', 'homeArea',
                                                 'coverAreas', 'availability', 'feePerVisit', 'referees', 'consents',
                                                 'consentVersion', 'signature', 'contentHash', 'website', 'fillSeconds', 'device']);
  IF k IS NOT NULL THEN RETURN 'unknown field ' || left(k, 40); END IF;
  IF coalesce(p ->> 'kind', '') <> 'team_profile' THEN RETURN 'kind'; END IF;
  IF NOT public.app_home_care_str_ok(p -> 'name', 2, 120) OR btrim(p ->> 'name') !~ '\s' THEN RETURN 'name'; END IF;
  v_role := coalesce(p ->> 'role', '');
  IF NOT (v_role = ANY (roles)) THEN RETURN 'role'; END IF;
  IF v_role = 'other' AND NOT public.app_home_care_str_ok(p -> 'roleDetail', 2, 80) THEN RETURN 'role detail'; END IF;
  IF v_role <> 'other' AND NOT public.app_home_care_opt_str(p -> 'roleDetail', 80) THEN RETURN 'role detail'; END IF;
  r := p -> 'registration';
  IF r IS NOT NULL THEN
    IF public.app_home_care_bad_object(r, ARRAY['body', 'number', 'expiresOn']) IS NOT NULL THEN RETURN 'registration'; END IF;
    IF NOT public.app_home_care_opt_str(r -> 'body', 60) OR NOT public.app_home_care_opt_str(r -> 'number', 60) THEN RETURN 'registration'; END IF;
    IF r ? 'expiresOn' AND public.app_home_care_day(r -> 'expiresOn') IS NULL THEN RETURN 'registration expiry'; END IF;
  END IF;
  -- Registration is required for every role except care assistants and 'other'.
  IF v_role NOT IN ('care_assistant', 'other') THEN
    IF r IS NULL OR NOT public.app_home_care_str_ok(r -> 'body', 2, 60) OR NOT public.app_home_care_str_ok(r -> 'number', 2, 60) THEN
      RETURN 'registration';
    END IF;
  END IF;
  IF NOT public.app_home_care_opt_str(p -> 'qualifications', 1500) THEN RETURN 'qualifications'; END IF;
  IF p ? 'yearsExperience' AND (public.app_home_care_jt(p -> 'yearsExperience') <> 'number' OR (p ->> 'yearsExperience') !~ '^\d{1,2}$'
                                OR coalesce(public.app_home_care_num(p -> 'yearsExperience'), 99) > 60) THEN
    RETURN 'experience';
  END IF;
  IF NOT public.app_home_care_ids_ok(p -> 'competencies', competencies, 15) THEN RETURN 'competencies'; END IF;
  IF NOT public.app_home_care_opt_str(p -> 'otherCompetency', 200) THEN RETURN 'competencies'; END IF;
  IF NOT public.app_home_care_phone_ok(p -> 'phone') THEN RETURN 'phone'; END IF;
  IF NOT public.app_home_care_opt_email(p -> 'email') THEN RETURN 'email'; END IF;
  IF NOT public.app_home_care_str_ok(p -> 'homeArea', 2, 120) THEN RETURN 'home area'; END IF;
  IF NOT public.app_home_care_opt_str(p -> 'coverAreas', 400) THEN RETURN 'cover areas'; END IF;
  av := p -> 'availability';
  IF public.app_home_care_bad_object(av, ARRAY['days', 'times', 'notes']) IS NOT NULL THEN RETURN 'availability'; END IF;
  IF NOT public.app_home_care_ids_ok(av -> 'days', days, 7) OR public.app_home_care_len(av -> 'days') < 1 THEN RETURN 'availability'; END IF;
  IF av ? 'times' AND coalesce(av ->> 'times', '') NOT IN ('morning', 'afternoon', 'evening', 'any') THEN RETURN 'availability'; END IF;
  IF NOT public.app_home_care_opt_str(av -> 'notes', 400) THEN RETURN 'availability'; END IF;
  IF p ? 'feePerVisit' AND coalesce(public.app_home_care_num(p -> 'feePerVisit'), -1) NOT BETWEEN 0 AND 10000000 THEN
    RETURN 'fee';
  END IF;
  IF public.app_home_care_len(p -> 'referees') NOT BETWEEN 0 AND 2 THEN RETURN 'referees'; END IF;
  FOR x IN SELECT jsonb_array_elements(p -> 'referees') LOOP
    IF public.app_home_care_bad_object(x, ARRAY['name', 'phone', 'relationship']) IS NOT NULL THEN RETURN 'referees'; END IF;
    IF NOT public.app_home_care_str_ok(x -> 'name', 2, 120) OR NOT public.app_home_care_phone_ok(x -> 'phone')
       OR NOT public.app_home_care_str_ok(x -> 'relationship', 2, 80) THEN
      RETURN 'referees';
    END IF;
  END LOOP;
  IF NOT public.app_home_care_ids_ok(p -> 'consents', consents, 4) THEN RETURN 'consents'; END IF;
  FOREACH k IN ARRAY consents LOOP
    IF NOT ((p -> 'consents') ? k) THEN RETURN 'consents'; END IF;
  END LOOP;
  RETURN public.app_home_care_intake_common_problem(p, 'HC-JOIN-2026.12-v1');
END;
$$;

-- A short human reference: HC-XXXXXX (applications) or HT-XXXXXX (team), from
-- 32 unambiguous characters (no 0/O, 1/I).
CREATE OR REPLACE FUNCTION public.app_home_care_intake_reference(p_prefix TEXT)
RETURNS TEXT
LANGUAGE plpgsql
VOLATILE
SET search_path = public, pg_temp
AS $$
DECLARE
  c CONSTANT TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  b BYTEA := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
  r TEXT := '';
  i INTEGER;
BEGIN
  FOR i IN 0..5 LOOP
    r := r || substr(c, 1 + (get_byte(b, i) % 32), 1);
  END LOOP;
  RETURN p_prefix || '-' || r;
END;
$$;

-- The rate limits. NULL = allowed; otherwise the reason. Serialised per form
-- (advisory lock) so two submits at once cannot both slip under a limit.
CREATE OR REPLACE FUNCTION public.app_home_care_intake_gate(p_form TEXT, p_ip TEXT)
RETURNS TEXT
LANGUAGE plpgsql
VOLATILE
SET search_path = public, pg_temp
AS $$
DECLARE
  c_ip_per_hour CONSTANT INTEGER := 3;          -- stored forms per IP per hour
  c_ip_per_day CONSTANT INTEGER := 10;          -- stored forms per IP per day
  c_ip_failed_per_hour CONSTANT INTEGER := 20;  -- refused attempts per IP per hour
  c_global_apply_per_day CONSTANT INTEGER := 200;
  c_global_join_per_day CONSTANT INTEGER := 100;
  v_hour INTEGER;
  v_day INTEGER;
  v_failed INTEGER;
  v_global INTEGER;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('app_home_care_intake:' || p_form));
  SELECT count(*) FILTER (WHERE ok AND at > now() - interval '1 hour'),
         count(*) FILTER (WHERE ok),
         count(*) FILTER (WHERE NOT ok AND at > now() - interval '1 hour')
    INTO v_hour, v_day, v_failed
    FROM public.home_care_intake_log
   WHERE form = p_form AND ip = p_ip AND at > now() - interval '1 day';
  IF v_hour >= c_ip_per_hour OR v_day >= c_ip_per_day OR v_failed >= c_ip_failed_per_hour THEN
    RETURN 'rate_limited';
  END IF;
  SELECT count(*) INTO v_global
    FROM public.home_care_intake_log
   WHERE form = p_form AND ok AND at > now() - interval '1 day';
  -- The CASE is bracketed: PL/pgSQL ends an IF condition at the first bare THEN.
  IF v_global >= (CASE p_form WHEN 'apply' THEN c_global_apply_per_day ELSE c_global_join_per_day END) THEN
    RETURN 'rate_limited';
  END IF;
  RETURN NULL;
END;
$$;

-- ── The three functions anyone may call ────────────────────────────────────

CREATE OR REPLACE FUNCTION public.app_home_care_public_info()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  cfg public.home_care_public_config%ROWTYPE;
BEGIN
  SELECT * INTO cfg FROM public.home_care_public_config WHERE id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('practice_name', NULL, 'practice_phone', NULL, 'practice_whatsapp', NULL, 'practice_email', NULL,
                              'practice_address', NULL, 'applications_open', true, 'team_signup_open', true);
  END IF;
  RETURN jsonb_build_object(
    'practice_name', cfg.practice_name,
    'practice_phone', cfg.practice_phone,
    'practice_whatsapp', cfg.practice_whatsapp,
    'practice_email', cfg.practice_email,
    'practice_address', cfg.practice_address,
    'applications_open', cfg.applications_open,
    'team_signup_open', cfg.team_signup_open);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_home_care_apply_submit(p_payload JSONB)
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
  c_min_fill_seconds CONSTANT INTEGER := 5;
BEGIN
  SELECT * INTO c FROM public.app_home_care_client();
  v_ip := coalesce(c.ip, 'unknown');
  SELECT * INTO cfg FROM public.home_care_public_config WHERE id;
  DELETE FROM public.home_care_intake_log WHERE at < now() - interval '30 days';

  IF cfg.applications_open IS FALSE THEN
    INSERT INTO public.home_care_intake_log (form, ok, reason, ip, user_agent) VALUES ('apply', false, 'closed', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'closed');
  END IF;

  v_gate := public.app_home_care_intake_gate('apply', v_ip);
  IF v_gate IS NOT NULL THEN
    INSERT INTO public.home_care_intake_log (form, ok, reason, ip, user_agent) VALUES ('apply', false, v_gate, v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', v_gate);
  END IF;

  -- Honeypot or too fast for a person: thank the bot, store nothing.
  IF btrim(coalesce(p_payload ->> 'website', '')) <> ''
     OR coalesce(public.app_home_care_num(p_payload -> 'fillSeconds'), c_min_fill_seconds) < c_min_fill_seconds THEN
    INSERT INTO public.home_care_intake_log (form, ok, reason, ip, user_agent)
    VALUES ('apply', false, CASE WHEN btrim(coalesce(p_payload ->> 'website', '')) <> '' THEN 'honeypot' ELSE 'too_fast' END, v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', true, 'reference', public.app_home_care_intake_reference('HC'), 'submitted_at', v_now);
  END IF;

  v_problem := public.app_home_care_apply_problem(p_payload);
  IF v_problem IS NOT NULL THEN
    INSERT INTO public.home_care_intake_log (form, ok, reason, ip, user_agent) VALUES ('apply', false, 'bad_payload', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
  END IF;

  LOOP
    v_tries := v_tries + 1;
    v_ref := public.app_home_care_intake_reference('HC');
    BEGIN
      INSERT INTO public.home_care_applications (
        reference, hospital_id, patient_name, contact_phone, applicant_role, applicant_name, applicant_phone, care_needs,
        lga, state, payload, content_hash, consent_version, signer_name, submitted_at, status, ip, user_agent)
      VALUES (
        v_ref, cfg.hospital_id,
        btrim(p_payload -> 'patient' ->> 'fullName'),
        coalesce(nullif(btrim(coalesce(p_payload -> 'patient' ->> 'phone', '')), ''), nullif(btrim(coalesce(p_payload -> 'applicant' ->> 'phone', '')), '')),
        p_payload -> 'applicant' ->> 'role',
        nullif(btrim(coalesce(p_payload -> 'applicant' ->> 'name', '')), ''),
        nullif(btrim(coalesce(p_payload -> 'applicant' ->> 'phone', '')), ''),
        ARRAY(SELECT jsonb_array_elements_text(p_payload -> 'care' -> 'needs')),
        btrim(p_payload -> 'address' ->> 'lga'),
        btrim(p_payload -> 'address' ->> 'state'),
        p_payload, p_payload ->> 'contentHash', p_payload ->> 'consentVersion',
        btrim(p_payload -> 'signature' ->> 'signerName'),
        v_now, 'pending', c.ip, c.user_agent);
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      IF v_tries >= 5 THEN RAISE; END IF;
    END;
  END LOOP;

  INSERT INTO public.home_care_intake_log (form, ok, reason, ip, user_agent, reference) VALUES ('apply', true, 'stored', v_ip, c.user_agent, v_ref);
  RETURN jsonb_build_object('ok', true, 'reference', v_ref, 'submitted_at', v_now);
END;
$$;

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

  v_problem := public.app_home_care_join_problem(p_payload);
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
        home_area, competencies, fee_per_visit, payload, content_hash, consent_version, signer_name, submitted_at, status, ip, user_agent)
      VALUES (
        v_ref, cfg.hospital_id,
        btrim(p_payload ->> 'name'),
        p_payload ->> 'role',
        btrim(p_payload ->> 'phone'),
        nullif(btrim(coalesce(p_payload ->> 'email', '')), ''),
        nullif(btrim(coalesce(p_payload -> 'registration' ->> 'body', '')), ''),
        nullif(btrim(coalesce(p_payload -> 'registration' ->> 'number', '')), ''),
        public.app_home_care_day(p_payload -> 'registration' -> 'expiresOn'),
        btrim(p_payload ->> 'homeArea'),
        ARRAY(SELECT jsonb_array_elements_text(p_payload -> 'competencies')),
        CASE WHEN public.app_home_care_jt(p_payload -> 'feePerVisit') = 'number' THEN (p_payload ->> 'feePerVisit')::numeric END,
        p_payload, p_payload ->> 'contentHash', p_payload ->> 'consentVersion',
        btrim(p_payload -> 'signature' ->> 'signerName'),
        v_now, 'pending', c.ip, c.user_agent);
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      IF v_tries >= 5 THEN RAISE; END IF;
    END;
  END LOOP;

  INSERT INTO public.home_care_intake_log (form, ok, reason, ip, user_agent, reference) VALUES ('join', true, 'stored', v_ip, c.user_agent, v_ref);
  RETURN jsonb_build_object('ok', true, 'reference', v_ref, 'submitted_at', v_now);
END;
$$;

REVOKE ALL ON FUNCTION public.app_home_care_applications_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_team_profiles_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_unknown_key(JSONB, TEXT[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_ids_ok(JSONB, TEXT[], INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_day(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_opt_phone(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_opt_email(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_intake_common_problem(JSONB, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_len(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_num(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_bad_object(JSONB, TEXT[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_apply_problem(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_join_problem(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_intake_reference(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_intake_gate(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_public_info() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_apply_submit(JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_join_submit(JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_home_care_public_info() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_home_care_apply_submit(JSONB) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_home_care_join_submit(JSONB) TO anon, authenticated, service_role;

COMMENT ON TABLE public.home_care_applications IS 'Applications for home care from the open link /home-care-apply (src/domains/home-care/intake.ts). Written only by app_home_care_apply_submit(); pending until staff accept (patient + draft enrolment linked), decline or mark spam.';
COMMENT ON TABLE public.home_care_team_profiles IS 'Offers to join the home-care team from the open link /home-care-join. Written only by app_home_care_join_submit(); pending until staff approve (TeamEditor directory), reject or mark spam.';
COMMENT ON TABLE public.home_care_intake_log IS 'Every submit attempt on the two open home-care forms, for the rate limits (app_home_care_intake_gate). No client access; pruned after 30 days.';
COMMENT ON TABLE public.home_care_public_config IS 'One row: what the open home-care pages show (practice name, phone, WhatsApp, email, address), the hospital the forms are filed under, and the switches that pause either form. Edit in the SQL editor.';
COMMENT ON COLUMN public.home_care_enrolments.assessment IS 'The needs assessment (date, by whom, where, findings, needs, care level, home visit, completed) — must be complete before the plan is sent.';
COMMENT ON COLUMN public.home_care_enrolments.application_id IS 'The home_care_applications row this enrolment was created from, if any.';

NOTIFY pgrst, 'reload schema';
