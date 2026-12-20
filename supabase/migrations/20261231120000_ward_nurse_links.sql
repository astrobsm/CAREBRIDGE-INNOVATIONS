-- ============================================================================
-- Nurse links for ADMITTED patients (owner's request, 20 Dec 2026)
--
-- One link and PIN per nurse. Staff assign admitted patients to the link; the
-- nurse charts on their phone and every entry goes STRAIGHT into the record
-- (owner's choice), credited "<name> (nurse link)":
--   vitals   -> vital_signs            (a full set, as the Vitals page asks)
--   fluid    -> fluid_balance_entries  (intake / output, with the admission)
--   dose     -> medication_charts      (an administration appended to the
--                                       day's chart mar-<patient>-<yyyy-MM-dd>,
--                                       the same union-by-id rows the app
--                                       merges; the pre-dose reaction questions
--                                       are asked, and a dose with any reaction
--                                       sign cannot be recorded as given here)
--   wound    -> wound_assessments      (a dressing record on a monitored
--                                       wound, NO measurements: area_cm2 is
--                                       left out, never 0)
--   photo    -> wound_assessments.photos (on the dressing record) or
--               patient_photos         (a photo on its own)
-- Nothing a staff member entered is ever changed: rows are only added (and a
-- dose only appended), never updated or deleted.
--
-- New tables:
--   ward_nurse_links           the nurse's link: token hash, PIN hash, who,
--                              expiry (1 to 30 days), counters, lock-out.
--                              Class 'hospital'.
--   ward_nurse_link_patients   which admitted patients the link shows; staff
--                              add and remove (removed rows are kept).
--                              Class 'patient'.
--   ward_nurse_link_log        every open / entry attempt (with the link's
--                              hospital). Class 'hospital'.
--   ward_nurse_entries         every entry made on a link: what, for whom,
--                              when, and which record row it wrote.
--                              Class 'patient'.
--
-- anon: NO table access. Four SECURITY DEFINER functions only:
--   app_ward_nurse_link_status(p_token)               -> { needs_pin, expired_or_invalid }
--   app_ward_nurse_open(p_token, p_pin)               -> the nurse's patients, live
--   app_ward_nurse_entry(p_token, p_pin, p_payload)   -> { ok, entry_id, ... } or a reason
--   app_ward_nurse_photo(p_token, p_pin, p_photo)     -> { ok, photo_id } or a reason
-- Token kept as sha256; PIN (4 digits) as sha256(salt || ':' || pin). Five
-- wrong PINs lock the link for 15 minutes; fifteen in all revoke it. Only
-- patients still assigned AND still admitted (admissions.status 'active') are
-- shown or accepted. Each entry carries the phone's own id: re-sending is
-- harmless. At most 300 entries and 60 photos per link per Lagos day.
--
-- Additive and idempotent: safe to run and to re-run. Run by hand in the
-- Supabase SQL editor AFTER 20261205120000_home_care.sql (app_home_care_client).
-- ============================================================================

DO $$
BEGIN
  IF to_regprocedure('public.app_home_care_client()') IS NULL THEN
    RAISE EXCEPTION 'Run 20261205120000_home_care.sql first (app_home_care_client).';
  END IF;
END $$;

-- ── Tables ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.ward_nurse_links (
  id                   TEXT PRIMARY KEY,
  token_hash           TEXT NOT NULL,
  pin_hash             TEXT NOT NULL,
  pin_salt             TEXT NOT NULL,
  hospital_id          TEXT,
  nurse_user_id        TEXT,
  nurse_name           TEXT NOT NULL,
  nurse_phone          TEXT,
  created_by           TEXT NOT NULL,
  created_by_name      TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at           TIMESTAMPTZ NOT NULL,
  revoked_at           TIMESTAMPTZ,
  revoked_by           TEXT,
  revoked_reason       TEXT,                          -- 'revoked' | 'replaced' | 'pin_failures'
  access_count         INTEGER NOT NULL DEFAULT 0,
  last_accessed_at     TIMESTAMPTZ,
  failed_pin_attempts  INTEGER NOT NULL DEFAULT 0,
  pin_failures_total   INTEGER NOT NULL DEFAULT 0,
  locked_until         TIMESTAMPTZ,
  entry_count          INTEGER NOT NULL DEFAULT 0,
  last_entry_at        TIMESTAMPTZ,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ward_nurse_links_token_hash_key UNIQUE (token_hash),
  CONSTRAINT ward_nurse_links_token_hash_chk CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ward_nurse_links_pin_chk CHECK (pin_hash ~ '^[0-9a-f]{64}$' AND pin_salt ~ '^[0-9a-f]{16,64}$'),
  CONSTRAINT ward_nurse_links_name_chk CHECK (length(btrim(nurse_name)) BETWEEN 1 AND 120),
  CONSTRAINT ward_nurse_links_expiry_chk CHECK (expires_at > created_at),
  CONSTRAINT ward_nurse_links_counts_chk CHECK (access_count >= 0 AND failed_pin_attempts >= 0 AND pin_failures_total >= 0 AND entry_count >= 0)
);
CREATE INDEX IF NOT EXISTS idx_ward_nurse_links_hospital ON public.ward_nurse_links (hospital_id, created_at);

CREATE TABLE IF NOT EXISTS public.ward_nurse_link_patients (
  id              TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  link_id         TEXT NOT NULL REFERENCES public.ward_nurse_links (id) ON DELETE RESTRICT,
  patient_id      TEXT NOT NULL,
  admission_id    TEXT NOT NULL,
  hospital_id     TEXT,
  added_by        TEXT NOT NULL,
  added_by_name   TEXT,
  added_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  removed_at      TIMESTAMPTZ,
  removed_by      TEXT,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_ward_nurse_link_patients_live ON public.ward_nurse_link_patients (link_id, patient_id) WHERE removed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_ward_nurse_link_patients_patient ON public.ward_nurse_link_patients (patient_id);

CREATE TABLE IF NOT EXISTS public.ward_nurse_link_log (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  link_id     TEXT NOT NULL REFERENCES public.ward_nurse_links (id) ON DELETE CASCADE,
  hospital_id TEXT,
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  ok          BOOLEAN NOT NULL,
  reason      TEXT NOT NULL,
  ip          TEXT,
  user_agent  TEXT
);
ALTER TABLE public.ward_nurse_link_log ADD COLUMN IF NOT EXISTS hospital_id TEXT;
CREATE INDEX IF NOT EXISTS idx_ward_nurse_link_log_link ON public.ward_nurse_link_log (link_id, at);

CREATE TABLE IF NOT EXISTS public.ward_nurse_entries (
  id                  TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  client_entry_id     TEXT NOT NULL,
  link_id             TEXT NOT NULL REFERENCES public.ward_nurse_links (id) ON DELETE RESTRICT,
  patient_id          TEXT NOT NULL,
  admission_id        TEXT,
  hospital_id         TEXT,
  kind                TEXT NOT NULL,                   -- vitals | fluid | dose | wound | photo
  done_at             TIMESTAMPTZ NOT NULL,
  device_done_at      TIMESTAMPTZ,
  clock_skew_seconds  INTEGER,
  done_by_name        TEXT NOT NULL,
  summary             TEXT,
  target_table        TEXT,
  target_id           TEXT,
  details             JSONB,
  flags               TEXT[] NOT NULL DEFAULT '{}',
  ip                  TEXT,
  user_agent          TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ward_nurse_entries_client_key UNIQUE (link_id, client_entry_id),
  CONSTRAINT ward_nurse_entries_kind_chk CHECK (kind IN ('vitals', 'fluid', 'dose', 'wound', 'photo')),
  CONSTRAINT ward_nurse_entries_size_chk CHECK (octet_length(coalesce(details, '{}'::jsonb)::text) <= 6000)
);
CREATE INDEX IF NOT EXISTS idx_ward_nurse_entries_patient ON public.ward_nurse_entries (patient_id, done_at);
CREATE INDEX IF NOT EXISTS idx_ward_nurse_entries_link ON public.ward_nurse_entries (link_id, created_at);

-- ── Server-side rules for what staff write ──────────────────────────────────

-- Links: credited to the signed-in member, start clean, expiry clamped (1 to
-- 30 days, 14 when not given); a new link for the same nurse (same user, or
-- with no user the same name) replaces the old; at most 40 open; once
-- revoked it stays revoked; who and the hashes never change.
CREATE OR REPLACE FUNCTION public.app_ward_nurse_links_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me TEXT;
  v_open INTEGER;
BEGIN
  IF to_regprocedure('public.app_user_id()') IS NOT NULL THEN
    EXECUTE 'SELECT public.app_user_id()' INTO v_me;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
    NEW.updated_at := now();
    NEW.created_by := coalesce(v_me, NEW.created_by);
    NEW.nurse_name := btrim(NEW.nurse_name);
    IF NEW.expires_at IS NULL OR NEW.expires_at < now() + interval '1 day' THEN
      NEW.expires_at := now() + interval '14 days';
    ELSIF NEW.expires_at > now() + interval '30 days' THEN
      NEW.expires_at := now() + interval '30 days';
    END IF;
    NEW.revoked_at := NULL; NEW.revoked_by := NULL; NEW.revoked_reason := NULL;
    NEW.access_count := 0; NEW.last_accessed_at := NULL;
    NEW.failed_pin_attempts := 0; NEW.pin_failures_total := 0; NEW.locked_until := NULL;
    NEW.entry_count := 0; NEW.last_entry_at := NULL;
    UPDATE public.ward_nurse_links
       SET revoked_at = now(), revoked_reason = 'replaced'
     WHERE revoked_at IS NULL AND id <> NEW.id
       AND ((NEW.nurse_user_id IS NOT NULL AND nurse_user_id = NEW.nurse_user_id)
         OR (NEW.nurse_user_id IS NULL AND nurse_user_id IS NULL AND lower(btrim(nurse_name)) = lower(NEW.nurse_name)));
    SELECT count(*) INTO v_open FROM public.ward_nurse_links WHERE revoked_at IS NULL AND expires_at > now() AND id <> NEW.id;
    IF v_open >= 40 THEN
      RAISE EXCEPTION 'ward_nurse_link_limit: 40 nurse links are open; withdraw one first' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  NEW.updated_at := now();
  IF OLD.revoked_at IS NOT NULL THEN
    NEW.revoked_at := OLD.revoked_at; NEW.revoked_by := OLD.revoked_by; NEW.revoked_reason := OLD.revoked_reason;
  ELSIF NEW.revoked_at IS NOT NULL THEN
    NEW.revoked_at := now();
    NEW.revoked_by := coalesce(v_me, NEW.revoked_by);
    NEW.revoked_reason := coalesce(NEW.revoked_reason, 'revoked');
  END IF;
  NEW.token_hash := OLD.token_hash; NEW.pin_hash := OLD.pin_hash; NEW.pin_salt := OLD.pin_salt;
  NEW.nurse_user_id := OLD.nurse_user_id; NEW.nurse_name := OLD.nurse_name; NEW.hospital_id := OLD.hospital_id;
  NEW.created_at := OLD.created_at; NEW.created_by := OLD.created_by; NEW.expires_at := OLD.expires_at;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.app_ward_nurse_links_guard() FROM PUBLIC;
DROP TRIGGER IF EXISTS app_ward_nurse_links_guard ON public.ward_nurse_links;
CREATE TRIGGER app_ward_nurse_links_guard
  BEFORE INSERT OR UPDATE ON public.ward_nurse_links
  FOR EACH ROW EXECUTE FUNCTION public.app_ward_nurse_links_guard();

-- Assignments: only to an open link, only an admission that is active and
-- belongs to the patient, at most 30 patients a link; afterwards only the
-- removal can be written, and a removal stays.
CREATE OR REPLACE FUNCTION public.app_ward_nurse_link_patients_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me TEXT;
  v_n INTEGER;
  v_ok BOOLEAN;
BEGIN
  IF to_regprocedure('public.app_user_id()') IS NOT NULL THEN
    EXECUTE 'SELECT public.app_user_id()' INTO v_me;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.added_at := now(); NEW.updated_at := now();
    NEW.added_by := coalesce(v_me, NEW.added_by);
    NEW.removed_at := NULL; NEW.removed_by := NULL;
    IF NOT EXISTS (SELECT 1 FROM public.ward_nurse_links l WHERE l.id = NEW.link_id AND l.revoked_at IS NULL AND l.expires_at > now()) THEN
      RAISE EXCEPTION 'ward_nurse_link_closed: this nurse link is withdrawn or expired' USING ERRCODE = 'check_violation';
    END IF;
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.admissions a WHERE a.id::text = $1 AND a.patient_id::text = $2 AND a.status = ''active'')'
      INTO v_ok USING NEW.admission_id, NEW.patient_id;
    IF NOT v_ok THEN
      RAISE EXCEPTION 'ward_nurse_not_admitted: only patients who are admitted now can be put on a nurse link' USING ERRCODE = 'check_violation';
    END IF;
    SELECT count(*) INTO v_n FROM public.ward_nurse_link_patients WHERE link_id = NEW.link_id AND removed_at IS NULL;
    IF v_n >= 30 THEN
      RAISE EXCEPTION 'ward_nurse_patient_limit: a nurse link holds at most 30 patients' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  NEW.updated_at := now();
  NEW.id := OLD.id; NEW.link_id := OLD.link_id; NEW.patient_id := OLD.patient_id; NEW.admission_id := OLD.admission_id;
  NEW.hospital_id := OLD.hospital_id; NEW.added_by := OLD.added_by; NEW.added_by_name := OLD.added_by_name; NEW.added_at := OLD.added_at;
  IF OLD.removed_at IS NOT NULL THEN
    NEW.removed_at := OLD.removed_at; NEW.removed_by := OLD.removed_by;
  ELSIF NEW.removed_at IS NOT NULL THEN
    NEW.removed_at := now(); NEW.removed_by := coalesce(v_me, NEW.removed_by);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.app_ward_nurse_link_patients_guard() FROM PUBLIC;
DROP TRIGGER IF EXISTS app_ward_nurse_link_patients_guard ON public.ward_nurse_link_patients;
CREATE TRIGGER app_ward_nurse_link_patients_guard
  BEFORE INSERT OR UPDATE ON public.ward_nurse_link_patients
  FOR EACH ROW EXECUTE FUNCTION public.app_ward_nurse_link_patients_guard();

-- ── Access ──────────────────────────────────────────────────────────────────
REVOKE ALL ON public.ward_nurse_links FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.ward_nurse_link_patients FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.ward_nurse_link_log FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.ward_nurse_entries FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.ward_nurse_links, public.ward_nurse_link_patients, public.ward_nurse_link_log, public.ward_nurse_entries TO service_role;

-- Never readable from the API: token_hash, pin_hash, pin_salt.
GRANT SELECT (id, hospital_id, nurse_user_id, nurse_name, nurse_phone, created_by, created_by_name, created_at, expires_at,
              revoked_at, revoked_by, revoked_reason, access_count, last_accessed_at, pin_failures_total, locked_until,
              entry_count, last_entry_at, updated_at)
  ON public.ward_nurse_links TO authenticated;
GRANT INSERT (id, token_hash, pin_hash, pin_salt, hospital_id, nurse_user_id, nurse_name, nurse_phone, created_by, created_by_name, expires_at)
  ON public.ward_nurse_links TO authenticated;
GRANT UPDATE (revoked_at, revoked_by, revoked_reason) ON public.ward_nurse_links TO authenticated;
GRANT SELECT, INSERT (id, link_id, patient_id, admission_id, hospital_id, added_by, added_by_name) ON public.ward_nurse_link_patients TO authenticated;
GRANT UPDATE (removed_at, removed_by) ON public.ward_nurse_link_patients TO authenticated;
GRANT SELECT ON public.ward_nurse_link_log TO authenticated;
GRANT SELECT (id, client_entry_id, link_id, patient_id, admission_id, hospital_id, kind, done_at, device_done_at, clock_skew_seconds,
              done_by_name, summary, target_table, target_id, details, flags, created_at, updated_at)
  ON public.ward_nurse_entries TO authenticated;

DO $$
DECLARE
  scoped BOOLEAN := false;
  pexpr TEXT := 'public.app_can_access_patient(patient_id::text, hospital_id::text)';
  hexpr TEXT := 'public.app_can_access_hospital(hospital_id::text)';
  t TEXT;
BEGIN
  IF to_regclass('app_private.access_policy_state') IS NOT NULL
     AND to_regprocedure('public.app_can_access_patient(text,text)') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM app_private.access_policy_state WHERE hospital_scoped IS TRUE)'
      INTO scoped;
  END IF;

  FOREACH t IN ARRAY ARRAY['ward_nurse_links', 'ward_nurse_link_patients', 'ward_nurse_entries', 'ward_nurse_link_log'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS app_members_all ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS app_scoped_all ON public.%I', t);
    IF NOT scoped THEN
      EXECUTE format('CREATE POLICY app_members_all ON public.%I FOR ALL TO authenticated '
                     'USING (public.is_app_member()) WITH CHECK (public.is_app_member())', t);
    ELSIF t IN ('ward_nurse_links', 'ward_nurse_link_log') AND to_regprocedure('public.app_can_access_hospital(text)') IS NOT NULL THEN
      EXECUTE format('CREATE POLICY app_scoped_all ON public.%I FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', t, hexpr, hexpr);
    ELSIF t IN ('ward_nurse_links', 'ward_nurse_link_log') THEN
      EXECUTE format('CREATE POLICY app_scoped_all ON public.%I FOR ALL TO authenticated USING (public.is_app_member()) WITH CHECK (public.is_app_member())', t);
    ELSE
      EXECUTE format('CREATE POLICY app_scoped_all ON public.%I FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', t, pexpr, pexpr);
    END IF;
  END LOOP;

  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('ward_nurse_links',         'hospital', NULL,         'hospital_id', NULL,      NULL),
        ('ward_nurse_link_patients', 'patient',  'patient_id', 'hospital_id', NULL,      NULL),
        ('ward_nurse_link_log',      'hospital', NULL,         'hospital_id', NULL,      NULL),
        ('ward_nurse_entries',       'patient',  'patient_id', 'hospital_id', NULL,      NULL)
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- Part of the record: nothing here is deleted by a client; only the SECURITY
-- DEFINER functions write entries and the log.
DROP POLICY IF EXISTS app_ward_nurse_links_no_delete ON public.ward_nurse_links;
CREATE POLICY app_ward_nurse_links_no_delete ON public.ward_nurse_links AS RESTRICTIVE FOR DELETE TO authenticated USING (false);
DROP POLICY IF EXISTS app_ward_nurse_link_patients_no_delete ON public.ward_nurse_link_patients;
CREATE POLICY app_ward_nurse_link_patients_no_delete ON public.ward_nurse_link_patients AS RESTRICTIVE FOR DELETE TO authenticated USING (false);
DROP POLICY IF EXISTS app_ward_nurse_entries_no_insert ON public.ward_nurse_entries;
CREATE POLICY app_ward_nurse_entries_no_insert ON public.ward_nurse_entries AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS app_ward_nurse_entries_no_update ON public.ward_nurse_entries;
CREATE POLICY app_ward_nurse_entries_no_update ON public.ward_nurse_entries AS RESTRICTIVE FOR UPDATE TO authenticated USING (false);
DROP POLICY IF EXISTS app_ward_nurse_entries_no_delete ON public.ward_nurse_entries;
CREATE POLICY app_ward_nurse_entries_no_delete ON public.ward_nurse_entries AS RESTRICTIVE FOR DELETE TO authenticated USING (false);
DROP POLICY IF EXISTS app_ward_nurse_log_no_insert ON public.ward_nurse_link_log;
CREATE POLICY app_ward_nurse_log_no_insert ON public.ward_nurse_link_log AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS app_ward_nurse_log_no_update ON public.ward_nurse_link_log;
CREATE POLICY app_ward_nurse_log_no_update ON public.ward_nurse_link_log AS RESTRICTIVE FOR UPDATE TO authenticated USING (false);
DROP POLICY IF EXISTS app_ward_nurse_log_no_delete ON public.ward_nurse_link_log;
CREATE POLICY app_ward_nurse_log_no_delete ON public.ward_nurse_link_log AS RESTRICTIVE FOR DELETE TO authenticated USING (false);

-- ── Internal helpers (not callable by anon or members) ──────────────────────

CREATE OR REPLACE FUNCTION public.app_ward_nurse_log(p_link TEXT, p_ok BOOLEAN, p_reason TEXT, p_ip TEXT, p_ua TEXT)
RETURNS VOID
LANGUAGE sql
VOLATILE
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.ward_nurse_link_log (link_id, hospital_id, ok, reason, ip, user_agent)
  SELECT p_link, l.hospital_id, p_ok, p_reason, p_ip, p_ua FROM public.ward_nurse_links l WHERE l.id = p_link;
$$;

-- Check the link and the PIN of an already locked (FOR UPDATE) link row. NULL = the PIN is right.
CREATE OR REPLACE FUNCTION public.app_ward_nurse_gate(l public.ward_nurse_links, p_pin TEXT, p_ip TEXT, p_ua TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_fail INTEGER;
  v_total INTEGER;
BEGIN
  IF l.revoked_at IS NOT NULL OR l.expires_at <= now() THEN
    PERFORM public.app_ward_nurse_log(l.id, false, CASE WHEN l.revoked_at IS NOT NULL THEN 'revoked' ELSE 'expired' END, p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  IF l.locked_until IS NOT NULL AND l.locked_until > now() THEN
    PERFORM public.app_ward_nurse_log(l.id, false, 'locked', p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'locked', 'locked_until', l.locked_until);
  END IF;
  IF p_pin IS NULL OR btrim(p_pin) = '' THEN
    PERFORM public.app_ward_nurse_log(l.id, false, 'pin_required', p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'pin_required');
  END IF;
  IF btrim(p_pin) ~ '^[0-9]{4}$'
     AND encode(sha256(convert_to(l.pin_salt || ':' || btrim(p_pin), 'UTF8')), 'hex') = l.pin_hash THEN
    RETURN NULL;
  END IF;
  v_fail := l.failed_pin_attempts + 1;
  v_total := l.pin_failures_total + 1;
  PERFORM public.app_ward_nurse_log(l.id, false, 'wrong_pin', p_ip, p_ua);
  IF v_total >= 15 THEN
    UPDATE public.ward_nurse_links
       SET failed_pin_attempts = 0, pin_failures_total = v_total, locked_until = NULL, revoked_at = now(), revoked_reason = 'pin_failures'
     WHERE id = l.id;
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  ELSIF v_fail >= 5 THEN
    UPDATE public.ward_nurse_links SET failed_pin_attempts = 0, pin_failures_total = v_total, locked_until = now() + interval '15 minutes' WHERE id = l.id;
    RETURN jsonb_build_object('ok', false, 'error', 'locked', 'locked_until', now() + interval '15 minutes');
  END IF;
  UPDATE public.ward_nurse_links SET failed_pin_attempts = v_fail, pin_failures_total = v_total WHERE id = l.id;
  RETURN jsonb_build_object('ok', false, 'error', 'wrong_pin', 'attempts_left', 5 - v_fail);
END;
$$;

-- The patient's admission when the link may chart for them: assigned, and the admission still active.
CREATE OR REPLACE FUNCTION public.app_ward_nurse_admission(p_link TEXT, p_patient TEXT)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_adm TEXT;
BEGIN
  SELECT a.id::text INTO v_adm
    FROM public.ward_nurse_link_patients lp
    JOIN public.admissions a ON a.id::text = lp.admission_id AND a.patient_id::text = lp.patient_id
   WHERE lp.link_id = p_link AND lp.patient_id = p_patient AND lp.removed_at IS NULL AND a.status = 'active'
   LIMIT 1;
  RETURN v_adm;
END;
$$;

-- The day's chart id, by the practice's clock (Africa/Lagos), as the app names it.
CREATE OR REPLACE FUNCTION public.app_ward_nurse_chart_id(p_patient TEXT, p_at TIMESTAMPTZ)
RETURNS TEXT
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT 'mar-' || p_patient || '-' || to_char(p_at AT TIME ZONE 'Africa/Lagos', 'YYYY-MM-DD')
$$;

-- What the nurse sees for one patient, live: who, where, allergies, today's
-- medicines and doses, the readings of the last 72 hours (for the trend
-- charts, at most 60), the fluids of the last 24 hours,
-- the wounds being monitored, and the last 24 hours of nurse-link entries.
CREATE OR REPLACE FUNCTION public.app_ward_nurse_patient(p_link TEXT, p_patient TEXT, p_admission TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  p RECORD;
  a RECORD;
  ch RECORD;
  v_chart JSONB;
  v_vitals JSONB;
  v_fluids JSONB;
  v_wounds JSONB;
  v_recent JSONB;
BEGIN
  SELECT * INTO p FROM public.patients WHERE id::text = p_patient;
  SELECT * INTO a FROM public.admissions WHERE id::text = p_admission;
  SELECT * INTO ch FROM public.medication_charts WHERE id = public.app_ward_nurse_chart_id(p_patient, now());
  IF FOUND THEN
    v_chart := jsonb_build_object('exists', true, 'id', ch.id,
      'rows', coalesce((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                 'id', r ->> 'id', 'medicationName', r ->> 'medicationName', 'dosage', r ->> 'dosage', 'route', r ->> 'route',
                 'frequency', r ->> 'frequency', 'scheduledTimes', r -> 'scheduledTimes', 'startDate', r -> 'startDate', 'endDate', r -> 'endDate',
                 'heldAt', r ->> 'heldAt', 'specialInstructions', r ->> 'specialInstructions')))
               FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ch.scheduled_medications) = 'array' THEN ch.scheduled_medications ELSE '[]'::jsonb END) r), '[]'::jsonb),
      'doses', coalesce((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                 'id', d ->> 'id', 'scheduledMedicationId', d ->> 'scheduledMedicationId', 'scheduledTime', d ->> 'scheduledTime',
                 'actualTime', d ->> 'actualTime', 'status', d ->> 'status', 'unscheduled', d -> 'unscheduled',
                 'administeredByName', d ->> 'administeredByName', 'reasonNotGiven', d ->> 'reasonNotGiven')))
               FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ch.administrations) = 'array' THEN ch.administrations ELSE '[]'::jsonb END) d), '[]'::jsonb));
  ELSE
    v_chart := jsonb_build_object('exists', false, 'id', public.app_ward_nurse_chart_id(p_patient, now()));
  END IF;
  SELECT coalesce(jsonb_agg(x ORDER BY x ->> 'at' DESC), '[]'::jsonb) INTO v_vitals FROM (
    SELECT jsonb_strip_nulls(jsonb_build_object('at', v.recorded_at, 'temp', v.temperature, 'pulse', v.pulse, 'rr', v.respiratory_rate,
             'sbp', v.blood_pressure_systolic, 'dbp', v.blood_pressure_diastolic, 'spo2', v.oxygen_saturation,
             'pain', v.pain_score, 'glucose', v.blood_glucose)) AS x
      FROM public.vital_signs v
     WHERE v.patient_id::text = p_patient AND v.recorded_at > now() - interval '72 hours'
     ORDER BY v.recorded_at DESC LIMIT 60) q;
  IF to_regclass('public.fluid_balance_entries') IS NOT NULL THEN
    EXECUTE $f$
      SELECT jsonb_build_object(
        'inMl', coalesce(sum(volume_ml) FILTER (WHERE direction = 'in'), 0),
        'outMl', coalesce(sum(volume_ml) FILTER (WHERE direction = 'out'), 0),
        'urineMl', coalesce(sum(volume_ml) FILTER (WHERE category = 'urine'), 0),
        'entries', coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('at', at, 'direction', direction, 'category', category, 'ml', volume_ml,
                                       'site', site, 'estimated', estimated, 'by', recorded_by_name)) ORDER BY at DESC)
                            FILTER (WHERE direction IN ('in', 'out')), '[]'::jsonb))
        FROM public.fluid_balance_entries
       WHERE patient_id = $1 AND entered_in_error_at IS NULL AND direction IN ('in', 'out')
         AND volume_ml IS NOT NULL AND at > now() - interval '24 hours'
    $f$ INTO v_fluids USING p_patient;
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', w.id, 'label', w.label, 'location', w.anatomical_location,
           'side', w.body_side, 'stage', w.stage, 'type', w.wound_type)) ORDER BY w.created_at), '[]'::jsonb)
    INTO v_wounds FROM public.monitored_wounds w WHERE w.patient_id::text = p_patient AND coalesce(w.status, 'active') = 'active';
  SELECT coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'at', e.done_at, 'by', e.done_by_name, 'summary', e.summary) ORDER BY e.done_at DESC), '[]'::jsonb)
    INTO v_recent FROM (SELECT * FROM public.ward_nurse_entries WHERE patient_id = p_patient AND done_at > now() - interval '24 hours' ORDER BY done_at DESC LIMIT 40) e;
  RETURN jsonb_strip_nulls(jsonb_build_object(
    'patientId', p_patient, 'admissionId', p_admission,
    'firstName', p.first_name, 'lastName', p.last_name, 'hospitalNumber', p.hospital_number,
    'dateOfBirth', p.date_of_birth, 'gender', p.gender,
    'ward', a.ward_name, 'bed', a.bed_number, 'admissionNumber', a.admission_number,
    'allergies', coalesce(to_jsonb(a.allergies), '[]'::jsonb) || coalesce(to_jsonb(p.allergies), '[]'::jsonb),
    'chart', v_chart, 'vitals', v_vitals, 'fluids', v_fluids, 'wounds', v_wounds, 'recent', v_recent));
EXCEPTION WHEN OTHERS THEN
  -- One patient's odd row never hides the others: show who it is, and that the record could not be read.
  RETURN jsonb_build_object('patientId', p_patient, 'admissionId', p_admission, 'error', 'unreadable');
END;
$$;

-- An entry payload's problem, or NULL (the same rules as src/domains/ward-nurse/wardNurseLogic.ts entryProblem).
CREATE OR REPLACE FUNCTION public.app_ward_nurse_problem(p JSONB)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  k TEXT;
  d JSONB;
  v_kind TEXT;
  v_n NUMERIC;
  v_in BOOLEAN;
  c_out CONSTANT TEXT[] := ARRAY['urine', 'drain', 'vomit', 'ng_aspirate', 'stool', 'exudate', 'blood_loss', 'other_out'];
  c_in CONSTANT TEXT[] := ARRAY['iv_fluid', 'iv_drug', 'oral', 'enteral', 'other_in'];
  c_signs CONSTANT TEXT[] := ARRAY['Erythema', 'Warmth', 'Swelling', 'Purulent discharge', 'Malodour', 'Increasing pain', 'Delayed healing', 'Friable granulation'];
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN RETURN 'payload'; END IF;
  IF octet_length(p::text) > 6000 THEN RETURN 'too large'; END IF;
  FOR k IN SELECT jsonb_object_keys(p) LOOP
    IF k NOT IN ('v', 'kind', 'clientEntryId', 'patientId', 'doneAt', 'deviceSubmittedAt', 'details', 'note') THEN RETURN 'unknown field'; END IF;
  END LOOP;
  IF p -> 'v' IS DISTINCT FROM '1'::jsonb THEN RETURN 'version'; END IF;
  v_kind := p ->> 'kind';
  IF v_kind IS NULL OR v_kind NOT IN ('vitals', 'fluid', 'dose', 'wound') THEN RETURN 'version'; END IF;
  IF coalesce(p ->> 'clientEntryId', '') !~ '^[A-Za-z0-9_-]{8,80}$' THEN RETURN 'clientEntryId'; END IF;
  IF jsonb_typeof(p -> 'patientId') IS DISTINCT FROM 'string' OR length(p ->> 'patientId') NOT BETWEEN 1 AND 100 THEN RETURN 'patient'; END IF;
  -- ISO times only: Postgres would also read words such as 'yesterday' or 'now'.
  IF coalesce(p ->> 'doneAt', '') !~ '^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)$'
     OR coalesce(p ->> 'deviceSubmittedAt', '') !~ '^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)$' THEN
    RETURN 'time';
  END IF;
  BEGIN
    IF (p ->> 'doneAt')::timestamptz IS NULL OR (p ->> 'deviceSubmittedAt')::timestamptz IS NULL THEN RETURN 'time'; END IF;
  EXCEPTION WHEN OTHERS THEN
    RETURN 'time';
  END;
  IF (p ->> 'doneAt')::timestamptz > (p ->> 'deviceSubmittedAt')::timestamptz + interval '5 minutes' THEN RETURN 'time'; END IF;
  IF p ? 'note' AND p -> 'note' <> 'null'::jsonb AND (jsonb_typeof(p -> 'note') <> 'string' OR length(p ->> 'note') > 500) THEN RETURN 'note'; END IF;
  d := p -> 'details';
  IF jsonb_typeof(d) IS DISTINCT FROM 'object' THEN RETURN 'details'; END IF;

  IF v_kind = 'vitals' THEN
    FOR k IN SELECT jsonb_object_keys(d) LOOP
      IF k NOT IN ('temp', 'pulse', 'rr', 'sbp', 'dbp', 'spo2', 'pain', 'glucose') THEN RETURN 'vitals'; END IF;
      IF jsonb_typeof(d -> k) <> 'number' THEN RETURN 'vitals'; END IF;
      v_n := (d ->> k)::numeric;
      v_in := CASE k
        WHEN 'temp'    THEN v_n BETWEEN 30 AND 45 AND v_n * 10 = round(v_n * 10)
        WHEN 'pulse'   THEN v_n BETWEEN 20 AND 250 AND v_n = round(v_n)
        WHEN 'rr'      THEN v_n BETWEEN 5 AND 60 AND v_n = round(v_n)
        WHEN 'sbp'     THEN v_n BETWEEN 50 AND 300 AND v_n = round(v_n)
        WHEN 'dbp'     THEN v_n BETWEEN 20 AND 200 AND v_n = round(v_n)
        WHEN 'spo2'    THEN v_n BETWEEN 50 AND 100 AND v_n = round(v_n)
        WHEN 'pain'    THEN v_n BETWEEN 0 AND 10 AND v_n = round(v_n)
        WHEN 'glucose' THEN v_n BETWEEN 0.5 AND 60 AND v_n * 10 = round(v_n * 10)
      END;
      IF NOT coalesce(v_in, false) THEN RETURN 'vitals'; END IF;
    END LOOP;
    -- A full set, as the Vitals page asks; the top number above the bottom one.
    IF NOT (d ?& ARRAY['temp', 'pulse', 'rr', 'sbp', 'dbp', 'spo2']) THEN RETURN 'vitals'; END IF;
    IF (d ->> 'sbp')::numeric <= (d ->> 'dbp')::numeric THEN RETURN 'vitals'; END IF;
    RETURN NULL;
  END IF;

  IF v_kind = 'fluid' THEN
    FOR k IN SELECT jsonb_object_keys(d) LOOP
      IF k = 'io' AND d ->> 'io' IN ('in', 'out') THEN CONTINUE; END IF;
      IF k = 'category' AND ((d ->> 'io' = 'in' AND d ->> 'category' = ANY (c_in)) OR (d ->> 'io' = 'out' AND d ->> 'category' = ANY (c_out))) THEN CONTINUE; END IF;
      IF k = 'ml' AND jsonb_typeof(d -> 'ml') = 'number' THEN
        IF (d ->> 'ml')::numeric BETWEEN 0 AND 5000 AND (d ->> 'ml')::numeric = round((d ->> 'ml')::numeric) THEN CONTINUE; END IF;
      END IF;
      IF k = 'estimated' AND d -> 'estimated' = 'true'::jsonb AND d ->> 'io' = 'out' THEN CONTINUE; END IF;
      IF k = 'route' AND d ->> 'category' = 'urine' AND d ->> 'route' IN ('voided', 'catheter', 'nephrostomy') THEN CONTINUE; END IF;
      IF k = 'site' AND d ->> 'category' = 'drain' AND jsonb_typeof(d -> 'site') = 'string' AND length(btrim(d ->> 'site')) BETWEEN 1 AND 60 THEN CONTINUE; END IF;
      IF k = 'fluidType' AND jsonb_typeof(d -> 'fluidType') = 'string' AND length(btrim(d ->> 'fluidType')) BETWEEN 1 AND 120 THEN CONTINUE; END IF;
      RETURN 'fluid';
    END LOOP;
    IF NOT (d ?& ARRAY['io', 'category', 'ml']) THEN RETURN 'fluid'; END IF;
    IF d ->> 'category' = 'drain' AND NOT d ? 'site' THEN RETURN 'fluid'; END IF;
    RETURN NULL;
  END IF;

  IF v_kind = 'dose' THEN
    FOR k IN SELECT jsonb_object_keys(d) LOOP
      IF k = 'rowId' AND jsonb_typeof(d -> 'rowId') = 'string' AND length(d ->> 'rowId') BETWEEN 1 AND 120 THEN CONTINUE; END IF;
      IF k = 'scheduledTime' AND (d -> 'scheduledTime' = 'null'::jsonb OR coalesce(d ->> 'scheduledTime', '') ~ '^([01][0-9]|2[0-4]):[0-5][0-9]$') THEN CONTINUE; END IF;
      IF k = 'status' AND d ->> 'status' IN ('given', 'withheld', 'refused', 'not_available', 'patient_away') THEN CONTINUE; END IF;
      IF k = 'reason' AND jsonb_typeof(d -> 'reason') = 'string' AND length(d ->> 'reason') <= 300 THEN CONTINUE; END IF;
      -- Nested: AND is not evaluated in order, and these calls throw on the wrong JSON type.
      IF k = 'screen' AND jsonb_typeof(d -> 'screen') = 'object' THEN
        IF jsonb_typeof(d -> 'screen' -> 'positives') = 'array' AND jsonb_typeof(d -> 'screen' -> 'none') = 'boolean' THEN
          IF jsonb_array_length(d -> 'screen' -> 'positives') <= 12
             AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d -> 'screen' -> 'positives') x WHERE jsonb_typeof(x) <> 'string' OR length(x #>> '{}') > 120)
             AND (SELECT count(*) FROM jsonb_object_keys(d -> 'screen')) = 2 THEN CONTINUE; END IF;
        END IF;
      END IF;
      RETURN 'dose';
    END LOOP;
    IF NOT (d ?& ARRAY['rowId', 'status']) THEN RETURN 'dose'; END IF;
    IF d ->> 'status' <> 'given' AND length(btrim(coalesce(d ->> 'reason', ''))) < 3 THEN RETURN 'dose reason'; END IF;
    IF d ->> 'status' = 'given' THEN
      -- The reaction questions are asked before every dose given; "none" and a sign cannot both be said.
      IF NOT d ? 'screen' THEN RETURN 'screen'; END IF;
      IF (d -> 'screen' -> 'none') = 'true'::jsonb AND jsonb_array_length(d -> 'screen' -> 'positives') > 0 THEN RETURN 'screen'; END IF;
      IF (d -> 'screen' -> 'none') = 'false'::jsonb AND jsonb_array_length(d -> 'screen' -> 'positives') = 0 THEN RETURN 'screen'; END IF;
      -- Any reaction sign: not given on the link; withhold it for the doctor.
      IF jsonb_array_length(d -> 'screen' -> 'positives') > 0 THEN RETURN 'reaction'; END IF;
    END IF;
    RETURN NULL;
  END IF;

  -- wound: a dressing record on a monitored wound.
  FOR k IN SELECT jsonb_object_keys(d) LOOP
    IF k = 'woundId' AND jsonb_typeof(d -> 'woundId') = 'string' AND length(d ->> 'woundId') BETWEEN 1 AND 120 THEN CONTINUE; END IF;
    IF k = 'dressing' AND jsonb_typeof(d -> 'dressing') = 'string' AND length(btrim(d ->> 'dressing')) BETWEEN 2 AND 300 THEN CONTINUE; END IF;
    IF k = 'exudate' AND d ->> 'exudate' IN ('none', 'light', 'moderate', 'heavy') THEN CONTINUE; END IF;
    IF k = 'infectionSigns' AND jsonb_typeof(d -> 'infectionSigns') = 'array' THEN
      IF jsonb_array_length(d -> 'infectionSigns') <= 8
         AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d -> 'infectionSigns') x WHERE jsonb_typeof(x) <> 'string' OR NOT ((x #>> '{}') = ANY (c_signs))) THEN CONTINUE; END IF;
    END IF;
    IF k = 'pain' AND jsonb_typeof(d -> 'pain') = 'number' THEN
      IF (d ->> 'pain')::numeric BETWEEN 0 AND 10 AND (d ->> 'pain')::numeric = round((d ->> 'pain')::numeric) THEN CONTINUE; END IF;
    END IF;
    RETURN 'wound';
  END LOOP;
  IF NOT (d ?& ARRAY['woundId', 'dressing']) THEN RETURN 'wound'; END IF;
  RETURN NULL;
END;
$$;

-- ── The four functions an anonymous nurse may call ──────────────────────────
-- Unknown, expired and revoked links all answer the same way.

CREATE OR REPLACE FUNCTION public.app_ward_nurse_link_status(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l public.ward_nurse_links%ROWTYPE;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', true);
  END IF;
  SELECT * INTO l FROM public.ward_nurse_links WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  IF NOT FOUND OR l.revoked_at IS NOT NULL OR l.expires_at <= now() THEN
    RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', true);
  END IF;
  RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', false);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_ward_nurse_open(p_token TEXT, p_pin TEXT)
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
  v_patients JSONB;
  v_gone INTEGER;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_home_care_client();
  SELECT * INTO l FROM public.ward_nurse_links WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  v_err := public.app_ward_nurse_gate(l, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;

  SELECT coalesce(jsonb_agg(public.app_ward_nurse_patient(l.id, lp.patient_id, lp.admission_id) ORDER BY lp.added_at), '[]'::jsonb)
    INTO v_patients
    FROM public.ward_nurse_link_patients lp
    JOIN public.admissions a ON a.id::text = lp.admission_id AND a.patient_id::text = lp.patient_id
   WHERE lp.link_id = l.id AND lp.removed_at IS NULL AND a.status = 'active';
  -- Assigned but no longer admitted (discharged, transferred...): left off, counted.
  SELECT count(*) INTO v_gone
    FROM public.ward_nurse_link_patients lp
    LEFT JOIN public.admissions a ON a.id::text = lp.admission_id
   WHERE lp.link_id = l.id AND lp.removed_at IS NULL AND coalesce(a.status, '') <> 'active';

  UPDATE public.ward_nurse_links
     SET access_count = access_count + 1, last_accessed_at = now(), failed_pin_attempts = 0, locked_until = NULL
   WHERE id = l.id;
  PERFORM public.app_ward_nurse_log(l.id, true, 'opened', c.ip, c.user_agent);
  RETURN jsonb_build_object(
    'ok', true,
    'link', jsonb_build_object('nurse_name', l.nurse_name, 'shared_by', l.created_by_name, 'created_at', l.created_at,
                               'expires_at', l.expires_at, 'server_now', now(),
                               'today', to_char(now() AT TIME ZONE 'Africa/Lagos', 'YYYY-MM-DD'), 'discharged', v_gone),
    'patients', v_patients);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_ward_nurse_entry(p_token TEXT, p_pin TEXT, p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l public.ward_nurse_links%ROWTYPE;
  ex public.ward_nurse_entries%ROWTYPE;
  c RECORD;
  ch RECORD;
  v_err JSONB;
  v_problem TEXT;
  v_now TIMESTAMPTZ := now();
  v_kind TEXT;
  v_patient TEXT;
  v_adm TEXT;
  v_hosp TEXT;
  v_today INTEGER;
  v_skew INTEGER;
  v_done TIMESTAMPTZ;
  v_flags TEXT[] := '{}';
  v_entry TEXT := gen_random_uuid()::text;
  v_target TEXT;
  v_table TEXT;
  v_summary TEXT;
  v_by TEXT;
  v_note TEXT;
  d JSONB;
  r JSONB;
  v_admin JSONB;
  v_given INTEGER;
  v_sched NUMERIC;
  v_ended TIMESTAMPTZ;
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

  v_problem := public.app_ward_nurse_problem(p_payload);
  IF v_problem IS NOT NULL THEN
    PERFORM public.app_ward_nurse_log(l.id, false, 'bad_payload', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
  END IF;

  -- Re-sent after it already reached us: answer as before, change nothing.
  SELECT * INTO ex FROM public.ward_nurse_entries WHERE link_id = l.id AND client_entry_id = p_payload ->> 'clientEntryId';
  IF FOUND THEN
    PERFORM public.app_ward_nurse_log(l.id, true, 'resent', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', true, 'entry_id', ex.id, 'already', true, 'done_at', ex.done_at, 'target_id', ex.target_id, 'flags', to_jsonb(ex.flags));
  END IF;

  v_patient := p_payload ->> 'patientId';
  v_adm := public.app_ward_nurse_admission(l.id, v_patient);
  IF v_adm IS NULL THEN
    PERFORM public.app_ward_nurse_log(l.id, false, 'not_assigned', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'not_assigned');
  END IF;
  SELECT hospital_id::text INTO v_hosp FROM public.admissions WHERE id::text = v_adm;

  SELECT count(*) INTO v_today FROM public.ward_nurse_entries
   WHERE link_id = l.id AND (created_at AT TIME ZONE 'Africa/Lagos')::date = (v_now AT TIME ZONE 'Africa/Lagos')::date;
  IF v_today >= 300 THEN
    PERFORM public.app_ward_nurse_log(l.id, false, 'limit', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'limit');
  END IF;

  -- The phone's time, corrected by how far its clock is from the server's.
  v_skew := round(extract(epoch FROM (v_now - (p_payload ->> 'deviceSubmittedAt')::timestamptz)))::integer;
  v_done := (p_payload ->> 'doneAt')::timestamptz + make_interval(secs => v_skew);
  IF v_done > v_now THEN v_done := v_now; END IF;
  IF v_done < v_now - interval '24 hours' THEN
    PERFORM public.app_ward_nurse_log(l.id, false, 'bad_payload', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'too old');
  END IF;
  IF abs(v_skew) > 600 THEN v_flags := array_append(v_flags, 'clock'); END IF;
  IF v_now - v_done > interval '2 hours' THEN v_flags := array_append(v_flags, 'late_entry'); END IF;

  v_kind := p_payload ->> 'kind';
  d := p_payload -> 'details';
  v_by := l.nurse_name || ' (nurse link)';
  v_note := nullif(btrim(coalesce(p_payload ->> 'note', '')), '');

  IF v_kind = 'vitals' THEN
    v_table := 'vital_signs';
    v_target := 'wnl-' || v_entry;
    INSERT INTO public.vital_signs (id, patient_id, temperature, pulse, heart_rate, respiratory_rate, blood_pressure_systolic, blood_pressure_diastolic,
                                    oxygen_saturation, pain_score, blood_glucose, notes, recorded_by, recorded_at, created_at, updated_at)
    VALUES (v_target, v_patient, (d ->> 'temp')::numeric, (d ->> 'pulse')::numeric, (d ->> 'pulse')::numeric, (d ->> 'rr')::numeric,
            (d ->> 'sbp')::numeric, (d ->> 'dbp')::numeric, (d ->> 'spo2')::numeric, (d ->> 'pain')::numeric, (d ->> 'glucose')::numeric,
            left(concat_ws(' · ', 'Charted on the nurse link by ' || l.nurse_name, v_note), 600),
            'nurse-link:' || l.id, v_done, v_now, v_now);
    v_summary := format('BP %s/%s, pulse %s, temp %s, RR %s, SpO2 %s%%', d ->> 'sbp', d ->> 'dbp', d ->> 'pulse', d ->> 'temp', d ->> 'rr', d ->> 'spo2');

  ELSIF v_kind = 'fluid' THEN
    IF to_regclass('public.fluid_balance_entries') IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'no fluid chart');
    END IF;
    v_table := 'fluid_balance_entries';
    v_target := 'wnl-' || v_entry;
    EXECUTE $f$
      INSERT INTO public.fluid_balance_entries (id, patient_id, hospital_id, admission_id, direction, category, route, site, fluid_type, volume_ml,
                                                estimated, at, note, recorded_by, recorded_by_name, recorded_by_role, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5 ->> 'io', $5 ->> 'category', $5 ->> 'route', btrim($5 ->> 'site'), nullif(btrim(coalesce($5 ->> 'fluidType', '')), ''),
              ($5 ->> 'ml')::integer, CASE WHEN $5 -> 'estimated' = 'true'::jsonb THEN true END, $6, $7, $8, $9, 'nurse', $10, $10)
    $f$ USING v_target, v_patient, v_hosp, v_adm, d, v_done,
              left(concat_ws(' · ', 'Charted on the nurse link', v_note), 500), 'nurse-link:' || l.id, left(v_by, 160), v_now;
    v_summary := format('%s: %s %s ml%s', CASE WHEN d ->> 'io' = 'in' THEN 'In' ELSE 'Out' END, replace(d ->> 'category', '_', ' '), d ->> 'ml',
                        CASE WHEN d ->> 'category' = 'drain' THEN ' (' || btrim(d ->> 'site') || ')' ELSE '' END);

  ELSIF v_kind = 'dose' THEN
    -- Only on today's chart, which the app makes for every admitted patient.
    SELECT * INTO ch FROM public.medication_charts WHERE id = public.app_ward_nurse_chart_id(v_patient, v_now) FOR UPDATE;
    IF NOT FOUND THEN
      PERFORM public.app_ward_nurse_log(l.id, false, 'no_chart', c.ip, c.user_agent);
      RETURN jsonb_build_object('ok', false, 'error', 'no_chart');
    END IF;
    SELECT x INTO r FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ch.scheduled_medications) = 'array' THEN ch.scheduled_medications ELSE '[]'::jsonb END) x
     WHERE x ->> 'id' = d ->> 'rowId' LIMIT 1;
    IF r IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'not on chart');
    END IF;
    IF d ->> 'status' = 'given' AND coalesce(r ->> 'heldAt', '') <> '' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'held');
    END IF;
    -- A line the doctor stopped (its end is past) takes no more records.
    v_ended := NULL;
    BEGIN
      v_ended := (r ->> 'endDate')::timestamptz;
    EXCEPTION WHEN OTHERS THEN v_ended := NULL;
    END;
    IF v_ended IS NOT NULL AND v_ended <= v_done THEN
      RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'stopped');
    END IF;
    IF coalesce(d ->> 'scheduledTime', '') <> '' THEN
      IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(r -> 'scheduledTimes') = 'array' THEN r -> 'scheduledTimes' ELSE '[]'::jsonb END) t
                      WHERE t = d ->> 'scheduledTime') THEN
        RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'not a dose time');
      END IF;
      -- One record per dose time: the time already has one (on any device or link).
      IF EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ch.administrations) = 'array' THEN ch.administrations ELSE '[]'::jsonb END) x
                  WHERE x ->> 'scheduledMedicationId' = r ->> 'id' AND x ->> 'scheduledTime' = d ->> 'scheduledTime'
                    AND (x -> 'unscheduled') IS DISTINCT FROM 'true'::jsonb) THEN
        RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'already recorded');
      END IF;
    END IF;
    v_target := 'wnl-' || v_entry;
    v_admin := jsonb_strip_nulls(jsonb_build_object(
      'id', v_target, 'chartId', ch.id, 'scheduledMedicationId', r ->> 'id',
      'medicationName', r ->> 'medicationName', 'dosage', r ->> 'dosage', 'route', r ->> 'route',
      'scheduledTime', coalesce(nullif(d ->> 'scheduledTime', ''), to_char(v_done AT TIME ZONE 'Africa/Lagos', 'HH24:MI')),
      'actualTime', to_char(v_done AT TIME ZONE 'Africa/Lagos', 'HH24:MI'),
      'status', d ->> 'status',
      'unscheduled', CASE WHEN coalesce(d ->> 'scheduledTime', '') = '' THEN true END,
      'reasonNotGiven', CASE WHEN d ->> 'status' <> 'given' THEN btrim(d ->> 'reason') END,
      'administeredBy', 'nurse-link:' || l.id, 'administeredByName', v_by,
      'notes', v_note,
      'reactionScreen', CASE WHEN d ? 'screen' THEN jsonb_build_object(
          'askedAt', to_jsonb(v_done), 'positives', d -> 'screen' -> 'positives', 'none', d -> 'screen' -> 'none',
          -- As src/domains/medications/reactionScreen.ts classifies the universal questions:
          -- swelling of the face / lips / tongue or difficult breathing is anaphylaxis, any other sign mild.
          'classification', CASE WHEN jsonb_array_length(d -> 'screen' -> 'positives') = 0 THEN 'none'
                                 WHEN EXISTS (SELECT 1 FROM jsonb_array_elements_text(d -> 'screen' -> 'positives') s
                                               WHERE s ~* 'swelling|breathing|wheez') THEN 'anaphylaxis'
                                 ELSE 'mild' END,
          'decision', CASE WHEN d ->> 'status' = 'given' THEN 'give' ELSE 'withhold_review' END) END,
      'createdAt', to_jsonb(v_now), 'updatedAt', to_jsonb(v_now)));
    UPDATE public.medication_charts
       SET administrations = CASE WHEN jsonb_typeof(administrations) = 'array' THEN administrations ELSE '[]'::jsonb END || jsonb_build_array(v_admin),
           updated_at = v_now
     WHERE id = ch.id;
    SELECT count(*) INTO v_given FROM public.medication_charts m, jsonb_array_elements(m.administrations) x
     WHERE m.id = ch.id AND x ->> 'status' IN ('given', 'self_administered');
    v_sched := coalesce(ch.total_scheduled, 0);
    UPDATE public.medication_charts
       SET total_administered = v_given,
           compliance_rate = CASE WHEN v_sched > 0 THEN LEAST(100, round(v_given / v_sched * 100)) ELSE 0 END
     WHERE id = ch.id;
    v_table := 'medication_charts';
    v_summary := format('%s %s%s: %s%s', r ->> 'medicationName', coalesce(r ->> 'dosage', ''),
                        CASE WHEN coalesce(d ->> 'scheduledTime', '') <> '' THEN ' (' || (d ->> 'scheduledTime') || ')' ELSE ' (extra dose)' END,
                        replace(d ->> 'status', '_', ' '), CASE WHEN d ->> 'status' <> 'given' THEN ' — ' || btrim(d ->> 'reason') ELSE '' END);

  ELSE
    -- A dressing on a monitored wound of this patient. No measurements: area_cm2 is left out (never 0).
    IF NOT EXISTS (SELECT 1 FROM public.monitored_wounds w WHERE w.id::text = d ->> 'woundId' AND w.patient_id::text = v_patient AND coalesce(w.status, 'active') = 'active') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'wound');
    END IF;
    v_table := 'wound_assessments';
    v_target := 'wnl-' || v_entry;
    INSERT INTO public.wound_assessments (id, wound_id, patient_id, assessed_by, assessed_at, exudate_amount, infection_signs, pain_level,
                                          dressing_type, clinical_description, photos, created_at, updated_at)
    VALUES (v_target, d ->> 'woundId', v_patient, 'nurse-link:' || l.id, v_done, d ->> 'exudate',
            CASE WHEN d ? 'infectionSigns' THEN d -> 'infectionSigns' END,
            (d ->> 'pain')::numeric, left(btrim(d ->> 'dressing'), 300),
            left(concat_ws(' · ', 'Dressing charted on the nurse link by ' || l.nurse_name, v_note), 1000),
            '[]'::jsonb, v_now, v_now);
    v_summary := format('Dressing (%s): %s', coalesce((SELECT coalesce(w.label, w.anatomical_location) FROM public.monitored_wounds w WHERE w.id::text = d ->> 'woundId'), 'wound'),
                        left(btrim(d ->> 'dressing'), 120));
  END IF;

  INSERT INTO public.ward_nurse_entries (id, client_entry_id, link_id, patient_id, admission_id, hospital_id, kind, done_at, device_done_at, clock_skew_seconds,
                                         done_by_name, summary, target_table, target_id, details, flags, ip, user_agent)
  VALUES (v_entry, p_payload ->> 'clientEntryId', l.id, v_patient, v_adm, v_hosp, v_kind, v_done, (p_payload ->> 'doneAt')::timestamptz, v_skew,
          l.nurse_name, left(v_summary, 300), v_table, v_target, d, v_flags, c.ip, c.user_agent);

  UPDATE public.ward_nurse_links SET entry_count = entry_count + 1, last_entry_at = v_now WHERE id = l.id;
  PERFORM public.app_ward_nurse_log(l.id, true, v_kind, c.ip, c.user_agent);
  RETURN jsonb_build_object('ok', true, 'entry_id', v_entry, 'done_at', v_done, 'target_id', v_target, 'flags', to_jsonb(v_flags));
END;
$$;

-- A photograph: on a dressing record made on this link (wound_assessments.photos,
-- at most 6), or on its own (patient_photos, kind 'wound' or 'clinical').
-- The patient's agreement to photographs is required.
CREATE OR REPLACE FUNCTION public.app_ward_nurse_photo(p_token TEXT, p_pin TEXT, p_photo JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l public.ward_nurse_links%ROWTYPE;
  c RECORD;
  e public.ward_nurse_entries%ROWTYPE;
  v_err JSONB;
  v_k TEXT;
  v_patient TEXT;
  v_adm TEXT;
  v_hosp TEXT;
  v_id TEXT;
  v_today INTEGER;
  v_n INTEGER;
  v_taken TIMESTAMPTZ;
  v_data TEXT;
  v_thumb TEXT;
  v_entry TEXT := gen_random_uuid()::text;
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

  -- The shape: ids, the image (JPEG, base64), its thumbnail, size, when, consent.
  IF p_photo IS NULL OR jsonb_typeof(p_photo) <> 'object' THEN RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'payload'); END IF;
  FOR v_k IN SELECT jsonb_object_keys(p_photo) LOOP
    IF v_k NOT IN ('v', 'clientPhotoId', 'entryClientId', 'patientId', 'site', 'kind', 'caption', 'data', 'thumb', 'width', 'height', 'takenAt', 'consent') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'unknown field');
    END IF;
  END LOOP;
  IF p_photo -> 'v' IS DISTINCT FROM '1'::jsonb
     OR coalesce(p_photo ->> 'clientPhotoId', '') !~ '^[A-Za-z0-9_-]{8,80}$'
     OR coalesce(p_photo ->> 'data', '') !~ '^[A-Za-z0-9+/]+=*$' OR length(p_photo ->> 'data') > 600000
     OR coalesce(p_photo ->> 'thumb', '') !~ '^[A-Za-z0-9+/]+=*$' OR length(p_photo ->> 'thumb') > 80000
     OR jsonb_typeof(p_photo -> 'width') <> 'number' OR jsonb_typeof(p_photo -> 'height') <> 'number'
     OR (p_photo -> 'consent') IS DISTINCT FROM 'true'::jsonb
     OR (p_photo ? 'caption' AND (jsonb_typeof(p_photo -> 'caption') <> 'string' OR length(p_photo ->> 'caption') > 200)) THEN
    PERFORM public.app_ward_nurse_log(l.id, false, 'photo_bad_payload', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', CASE WHEN (p_photo -> 'consent') IS DISTINCT FROM 'true'::jsonb THEN 'consent' ELSE 'photo' END);
  END IF;
  IF (p_photo ->> 'width')::numeric NOT BETWEEN 16 AND 4000 OR (p_photo ->> 'height')::numeric NOT BETWEEN 16 AND 4000 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'photo');
  END IF;
  IF coalesce(p_photo ->> 'takenAt', '') ~ '^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)$' THEN
    BEGIN
      v_taken := (p_photo ->> 'takenAt')::timestamptz;
    EXCEPTION WHEN OTHERS THEN v_taken := NULL;
    END;
  END IF;
  v_taken := least(coalesce(v_taken, now()), now());
  v_data := 'data:image/jpeg;base64,' || (p_photo ->> 'data');
  v_thumb := 'data:image/jpeg;base64,' || (p_photo ->> 'thumb');

  -- Re-sent after it already reached us.
  SELECT * INTO e FROM public.ward_nurse_entries WHERE link_id = l.id AND client_entry_id = p_photo ->> 'clientPhotoId';
  IF FOUND THEN
    PERFORM public.app_ward_nurse_log(l.id, true, 'photo_resent', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', true, 'photo_id', e.target_id, 'already', true);
  END IF;

  SELECT count(*) INTO v_today FROM public.ward_nurse_entries
   WHERE link_id = l.id AND kind = 'photo' AND (created_at AT TIME ZONE 'Africa/Lagos')::date = (now() AT TIME ZONE 'Africa/Lagos')::date;
  IF v_today >= 60 THEN
    PERFORM public.app_ward_nurse_log(l.id, false, 'photo_limit', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'limit');
  END IF;

  IF coalesce(p_photo ->> 'entryClientId', '') <> '' THEN
    -- On a dressing record made on this link.
    SELECT * INTO e FROM public.ward_nurse_entries WHERE link_id = l.id AND client_entry_id = p_photo ->> 'entryClientId' AND kind = 'wound';
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'no entry'); END IF;
    v_patient := e.patient_id;
    IF public.app_ward_nurse_admission(l.id, v_patient) IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'not_assigned'); END IF;
    SELECT jsonb_array_length(coalesce(photos, '[]'::jsonb)) INTO v_n FROM public.wound_assessments WHERE id = e.target_id FOR UPDATE;
    IF coalesce(v_n, 0) >= 6 THEN RETURN jsonb_build_object('ok', false, 'error', 'too_many', 'max', 6); END IF;
    v_id := 'wnlp-' || v_entry;
    UPDATE public.wound_assessments
       SET photos = coalesce(photos, '[]'::jsonb) || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
             'id', v_id, 'imageData', v_data, 'caption', nullif(btrim(coalesce(p_photo ->> 'caption', '')), ''),
             'takenAt', to_jsonb(v_taken), 'widthPx', (p_photo ->> 'width')::numeric::integer, 'heightPx', (p_photo ->> 'height')::numeric::integer,
             'consentForPhotography', true))),
           updated_at = now()
     WHERE id = e.target_id;
    INSERT INTO public.ward_nurse_entries (id, client_entry_id, link_id, patient_id, admission_id, hospital_id, kind, done_at, done_by_name, summary, target_table, target_id, ip, user_agent)
    VALUES (v_entry, p_photo ->> 'clientPhotoId', l.id, v_patient, e.admission_id, e.hospital_id, 'photo', v_taken, l.nurse_name,
            'Photo on the dressing record', 'wound_assessments', v_id, c.ip, c.user_agent);
  ELSE
    -- On its own: the patient's photographs.
    v_patient := p_photo ->> 'patientId';
    IF coalesce(v_patient, '') = '' OR coalesce(p_photo ->> 'kind', '') NOT IN ('wound', 'clinical')
       OR jsonb_typeof(p_photo -> 'site') IS DISTINCT FROM 'string' OR length(btrim(p_photo ->> 'site')) NOT BETWEEN 2 AND 80 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'site');
    END IF;
    v_adm := public.app_ward_nurse_admission(l.id, v_patient);
    IF v_adm IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'not_assigned'); END IF;
    SELECT hospital_id::text INTO v_hosp FROM public.admissions WHERE id::text = v_adm;
    v_id := 'wnlp-' || v_entry;
    INSERT INTO public.patient_photos (id, patient_id, hospital_id, taken_at, kind, body_site, caption, consent_for_photography, data_url, thumb_data_url,
                                       width, height, bytes, author_id, author_name, author_role, created_at, updated_at)
    VALUES (v_id, v_patient, v_hosp, v_taken, p_photo ->> 'kind', left(btrim(p_photo ->> 'site'), 80),
            left(concat_ws(' · ', nullif(btrim(coalesce(p_photo ->> 'caption', '')), ''), 'Taken on the nurse link by ' || l.nurse_name), 300),
            true, v_data, v_thumb, (p_photo ->> 'width')::numeric::integer, (p_photo ->> 'height')::numeric::integer,
            octet_length(decode(p_photo ->> 'data', 'base64')), 'nurse-link:' || l.id, l.nurse_name || ' (nurse link)', 'nurse', now(), now());
    INSERT INTO public.ward_nurse_entries (id, client_entry_id, link_id, patient_id, admission_id, hospital_id, kind, done_at, done_by_name, summary, target_table, target_id, ip, user_agent)
    VALUES (v_entry, p_photo ->> 'clientPhotoId', l.id, v_patient, v_adm, v_hosp, 'photo', v_taken, l.nurse_name,
            'Photo: ' || left(btrim(p_photo ->> 'site'), 80), 'patient_photos', v_id, c.ip, c.user_agent);
  END IF;
  UPDATE public.ward_nurse_links SET entry_count = entry_count + 1, last_entry_at = now() WHERE id = l.id;
  PERFORM public.app_ward_nurse_log(l.id, true, 'photo', c.ip, c.user_agent);
  RETURN jsonb_build_object('ok', true, 'photo_id', v_id);
END;
$$;

REVOKE ALL ON FUNCTION public.app_ward_nurse_log(TEXT, BOOLEAN, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_ward_nurse_gate(public.ward_nurse_links, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_ward_nurse_admission(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_ward_nurse_chart_id(TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_ward_nurse_patient(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_ward_nurse_problem(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_ward_nurse_link_status(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_ward_nurse_open(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_ward_nurse_entry(TEXT, TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_ward_nurse_photo(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_ward_nurse_link_status(TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_ward_nurse_open(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_ward_nurse_entry(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_ward_nurse_photo(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;

COMMENT ON TABLE public.ward_nurse_links IS 'A nurse''s charting link for admitted patients (one per nurse, PIN, up to 30 days). Opened by anon only through app_ward_nurse_open() / app_ward_nurse_entry() / app_ward_nurse_photo(); see supabase/migrations/20261231120000_ward_nurse_links.sql.';
COMMENT ON TABLE public.ward_nurse_link_patients IS 'Which admitted patients a nurse link shows (removed rows kept).';
COMMENT ON TABLE public.ward_nurse_entries IS 'Every entry made on a nurse link and the record row it wrote (vital_signs, fluid_balance_entries, medication_charts, wound_assessments, patient_photos).';
COMMENT ON TABLE public.ward_nurse_link_log IS 'Every open / entry attempt on a nurse link (written only by the app_ward_nurse_* functions).';

NOTIFY pgrst, 'reload schema';
