-- ============================================================================
-- PIN-protected surgery links (owner, 6 Dec 2026)
--
--   kind 'anaesthetist'  an outside anaesthetist reviews the patient for ONE
--                        operation and fills the pre-anaesthetic review;
--   kind 'nurse'         ward nurses enter investigation results, vital signs
--                        of the last 48 hours and up to 2 ECG photos, and see
--                        (and tick) the consumables to prepare.
--
-- Same token / PIN / lock-out design as 20261130130000_ward_round_shares.sql:
--   - the raw token is only in the link; the database keeps its sha256;
--   - the PIN (4 digits, sent separately) is kept as sha256(salt || ':' || pin);
--   - 5 wrong PINs lock the link for 15 minutes; 15 in all revoke it;
--   - unknown, expired and revoked links all answer 'invalid'.
-- Differences:
--   - the link lasts until the day after the operation (the app sends it); the
--     server keeps it between 1 hour and 21 days;
--   - one live link per operation and kind: a new one replaces the old;
--   - up to 20 submissions per link (results arrive over days), each PENDING
--     until the surgeon accepts or rejects it on their device.
--
-- New tables (classified in app_private.hospital_scoping_classes when present):
--   surgery_shares                 class 'patient'
--   surgery_share_access_log       class 'parent' (share_id)
--   surgery_share_submissions      class 'patient'
--   surgery_share_submission_photos class 'parent' (submission_id)
--
-- anon: NO table access; only app_surgery_share_status / _open / _submit.
-- Additive and idempotent: safe to run and re-run in the Supabase SQL editor.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.surgery_shares (
  id                   TEXT PRIMARY KEY,
  kind                 TEXT NOT NULL,
  token_hash           TEXT NOT NULL,
  pin_hash             TEXT NOT NULL,
  pin_salt             TEXT NOT NULL,
  surgery_id           TEXT NOT NULL,
  patient_id           TEXT NOT NULL,
  hospital_id          TEXT,
  patient_name         TEXT,
  procedure_name       TEXT,
  created_by           TEXT NOT NULL,
  created_by_name      TEXT,
  invitee_name         TEXT,
  invitee_phone        TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at           TIMESTAMPTZ NOT NULL,
  revoked_at           TIMESTAMPTZ,
  revoked_by           TEXT,
  revoked_reason       TEXT,                          -- 'revoked' | 'replaced' | 'pin_failures'
  snapshot             JSONB NOT NULL,
  snapshot_at          TIMESTAMPTZ,
  access_count         INTEGER NOT NULL DEFAULT 0,
  last_accessed_at     TIMESTAMPTZ,
  failed_pin_attempts  INTEGER NOT NULL DEFAULT 0,
  pin_failures_total   INTEGER NOT NULL DEFAULT 0,
  locked_until         TIMESTAMPTZ,
  submission_count     INTEGER NOT NULL DEFAULT 0,
  last_submitted_at    TIMESTAMPTZ,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT surgery_shares_token_hash_key UNIQUE (token_hash),
  CONSTRAINT surgery_shares_kind_chk CHECK (kind IN ('anaesthetist', 'nurse')),
  CONSTRAINT surgery_shares_token_hash_chk CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT surgery_shares_pin_chk CHECK (pin_hash ~ '^[0-9a-f]{64}$' AND pin_salt ~ '^[0-9a-f]{16,64}$'),
  CONSTRAINT surgery_shares_expiry_chk CHECK (expires_at > created_at),
  CONSTRAINT surgery_shares_snapshot_chk CHECK (jsonb_typeof(snapshot) = 'object' AND octet_length(snapshot::text) <= 600000),
  CONSTRAINT surgery_shares_counts_chk CHECK (access_count >= 0 AND failed_pin_attempts >= 0 AND pin_failures_total >= 0 AND submission_count >= 0)
);
CREATE INDEX IF NOT EXISTS idx_surgery_shares_surgery ON public.surgery_shares (surgery_id, kind, created_at);
CREATE INDEX IF NOT EXISTS idx_surgery_shares_patient ON public.surgery_shares (patient_id, created_at);

CREATE TABLE IF NOT EXISTS public.surgery_share_access_log (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  share_id    TEXT NOT NULL REFERENCES public.surgery_shares (id) ON DELETE CASCADE,
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  ok          BOOLEAN NOT NULL,
  reason      TEXT NOT NULL,          -- opened | submitted | wrong_pin | pin_required | locked | expired | revoked | limit | bad_payload
  ip          TEXT,
  user_agent  TEXT
);
CREATE INDEX IF NOT EXISTS idx_surgery_share_access_log_share ON public.surgery_share_access_log (share_id, at);

CREATE TABLE IF NOT EXISTS public.surgery_share_submissions (
  id               TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  share_id         TEXT NOT NULL REFERENCES public.surgery_shares (id) ON DELETE CASCADE,
  kind             TEXT NOT NULL,
  surgery_id       TEXT NOT NULL,
  patient_id       TEXT NOT NULL,
  hospital_id      TEXT,
  reviewer_name    TEXT NOT NULL,
  reviewer_phone   TEXT NOT NULL,
  reviewer_device  TEXT,
  ip               TEXT,
  user_agent       TEXT,
  submitted_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  payload          JSONB NOT NULL,                    -- without photos
  photo_count      INTEGER NOT NULL DEFAULT 0,
  status           TEXT NOT NULL DEFAULT 'pending',
  decided_at       TIMESTAMPTZ,
  decided_by       TEXT,
  decided_by_name  TEXT,
  decision_note    TEXT,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT surgery_share_submissions_kind_chk CHECK (kind IN ('anaesthetist', 'nurse')),
  CONSTRAINT surgery_share_submissions_status_chk CHECK (status IN ('pending', 'accepted', 'rejected')),
  CONSTRAINT surgery_share_submissions_payload_chk CHECK (jsonb_typeof(payload) = 'object' AND octet_length(payload::text) <= 70000),
  CONSTRAINT surgery_share_submissions_photos_chk CHECK (photo_count BETWEEN 0 AND 2)
);
CREATE INDEX IF NOT EXISTS idx_surgery_share_submissions_surgery ON public.surgery_share_submissions (surgery_id, status, submitted_at);

CREATE TABLE IF NOT EXISTS public.surgery_share_submission_photos (
  id             TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  submission_id  TEXT NOT NULL REFERENCES public.surgery_share_submissions (id) ON DELETE CASCADE,
  seq            INTEGER NOT NULL,
  mime           TEXT NOT NULL DEFAULT 'image/jpeg',
  data           TEXT NOT NULL,
  width          INTEGER,
  height         INTEGER,
  caption        TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT surgery_share_submission_photos_mime_chk CHECK (mime = 'image/jpeg'),
  CONSTRAINT surgery_share_submission_photos_data_chk CHECK (length(data) <= 620000 AND data ~ '^[A-Za-z0-9+/]+={0,2}$')
);
CREATE INDEX IF NOT EXISTS idx_surgery_share_submission_photos_sub ON public.surgery_share_submission_photos (submission_id, seq);

-- ── What a member may write ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.app_surgery_shares_guard()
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

  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
    NEW.updated_at := now();
    NEW.created_by := coalesce(v_me, NEW.created_by);
    -- The app sends "the day after the operation"; keep it within 1 hour .. 21 days.
    NEW.expires_at := least(greatest(coalesce(NEW.expires_at, now() + interval '7 days'), now() + interval '1 hour'), now() + interval '21 days');
    NEW.revoked_at := NULL;
    NEW.revoked_by := NULL;
    NEW.revoked_reason := NULL;
    NEW.access_count := 0;
    NEW.last_accessed_at := NULL;
    NEW.failed_pin_attempts := 0;
    NEW.pin_failures_total := 0;
    NEW.locked_until := NULL;
    NEW.submission_count := 0;
    NEW.last_submitted_at := NULL;
    IF NEW.snapshot_at IS NULL OR NEW.snapshot_at > now() + interval '10 minutes' THEN
      NEW.snapshot_at := now();
    END IF;
    -- One live link per operation and kind.
    UPDATE public.surgery_shares
       SET revoked_at = now(), revoked_reason = 'replaced'
     WHERE surgery_id = NEW.surgery_id AND kind = NEW.kind AND revoked_at IS NULL AND id <> NEW.id;
    RETURN NEW;
  END IF;

  NEW.updated_at := now();
  IF OLD.revoked_at IS NOT NULL THEN
    NEW.revoked_at := OLD.revoked_at;
    NEW.revoked_by := OLD.revoked_by;
    NEW.revoked_reason := OLD.revoked_reason;
  ELSIF NEW.revoked_at IS NOT NULL THEN
    NEW.revoked_at := now();
    NEW.revoked_by := coalesce(v_me, NEW.revoked_by);
    NEW.revoked_reason := coalesce(NEW.revoked_reason, 'revoked');
  END IF;
  NEW.kind := OLD.kind;
  NEW.token_hash := OLD.token_hash;
  NEW.pin_hash := OLD.pin_hash;
  NEW.pin_salt := OLD.pin_salt;
  NEW.surgery_id := OLD.surgery_id;
  NEW.patient_id := OLD.patient_id;
  NEW.created_at := OLD.created_at;
  NEW.created_by := OLD.created_by;
  NEW.expires_at := OLD.expires_at;
  NEW.snapshot := OLD.snapshot;
  NEW.snapshot_at := OLD.snapshot_at;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS app_surgery_shares_guard ON public.surgery_shares;
CREATE TRIGGER app_surgery_shares_guard
  BEFORE INSERT OR UPDATE ON public.surgery_shares
  FOR EACH ROW EXECUTE FUNCTION public.app_surgery_shares_guard();

-- A submission is decided once: pending -> accepted | rejected (rejecting needs a reason).
CREATE OR REPLACE FUNCTION public.app_surgery_submissions_guard()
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
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'This link submission has already been decided.' USING ERRCODE = '22023';
  END IF;
  IF NEW.status = 'rejected' AND coalesce(btrim(NEW.decision_note), '') = '' THEN
    RAISE EXCEPTION 'Give a reason for rejecting the submission.' USING ERRCODE = '22023';
  END IF;
  IF NEW.status <> 'pending' THEN
    NEW.decided_at := now();
    NEW.decided_by := coalesce(v_me, NEW.decided_by);
  END IF;
  NEW.share_id := OLD.share_id;
  NEW.kind := OLD.kind;
  NEW.surgery_id := OLD.surgery_id;
  NEW.patient_id := OLD.patient_id;
  NEW.hospital_id := OLD.hospital_id;
  NEW.reviewer_name := OLD.reviewer_name;
  NEW.reviewer_phone := OLD.reviewer_phone;
  NEW.reviewer_device := OLD.reviewer_device;
  NEW.ip := OLD.ip;
  NEW.user_agent := OLD.user_agent;
  NEW.submitted_at := OLD.submitted_at;
  NEW.payload := OLD.payload;
  NEW.photo_count := OLD.photo_count;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS app_surgery_submissions_guard ON public.surgery_share_submissions;
CREATE TRIGGER app_surgery_submissions_guard
  BEFORE UPDATE ON public.surgery_share_submissions
  FOR EACH ROW EXECUTE FUNCTION public.app_surgery_submissions_guard();

-- ── Privileges ──────────────────────────────────────────────────────────────
REVOKE ALL ON public.surgery_shares FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.surgery_share_access_log FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.surgery_share_submissions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.surgery_share_submission_photos FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.surgery_shares, public.surgery_share_access_log,
             public.surgery_share_submissions, public.surgery_share_submission_photos TO service_role;

GRANT SELECT (id, kind, surgery_id, patient_id, hospital_id, patient_name, procedure_name, created_by, created_by_name,
              invitee_name, invitee_phone, created_at, expires_at, revoked_at, revoked_by, revoked_reason, snapshot_at,
              access_count, last_accessed_at, failed_pin_attempts, pin_failures_total, locked_until,
              submission_count, last_submitted_at, updated_at)
  ON public.surgery_shares TO authenticated;
GRANT INSERT (id, kind, token_hash, pin_hash, pin_salt, surgery_id, patient_id, hospital_id, patient_name, procedure_name,
              created_by, created_by_name, invitee_name, invitee_phone, expires_at, snapshot, snapshot_at)
  ON public.surgery_shares TO authenticated;
GRANT UPDATE (revoked_at, revoked_by, revoked_reason) ON public.surgery_shares TO authenticated;
GRANT SELECT ON public.surgery_share_access_log TO authenticated;
GRANT SELECT ON public.surgery_share_submissions TO authenticated;
GRANT UPDATE (status, decided_by, decided_by_name, decision_note) ON public.surgery_share_submissions TO authenticated;
GRANT SELECT ON public.surgery_share_submission_photos TO authenticated;

-- ── Row level security (members; hospital-scoped when scoping is on) ────────
DO $$
DECLARE
  scoped BOOLEAN := false;
  expr TEXT := 'public.app_can_access_patient(patient_id::text, hospital_id::text)';
  log_child TEXT := 'public.is_app_member() AND EXISTS (SELECT 1 FROM public.surgery_shares s WHERE s.id = share_id)';
  photo_child TEXT := 'public.is_app_member() AND EXISTS (SELECT 1 FROM public.surgery_share_submissions w WHERE w.id = submission_id)';
  t TEXT;
BEGIN
  IF to_regclass('app_private.access_policy_state') IS NOT NULL
     AND to_regprocedure('public.app_can_access_patient(text,text)') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM app_private.access_policy_state WHERE hospital_scoped IS TRUE)' INTO scoped;
  END IF;

  FOREACH t IN ARRAY ARRAY['surgery_shares', 'surgery_share_submissions'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS app_members_all ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS app_scoped_all ON public.%I', t);
    IF scoped THEN
      EXECUTE format('CREATE POLICY app_scoped_all ON public.%I FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', t, expr, expr);
    ELSE
      EXECUTE format('CREATE POLICY app_members_all ON public.%I FOR ALL TO authenticated '
                     'USING (public.is_app_member()) WITH CHECK (public.is_app_member())', t);
    END IF;
  END LOOP;

  FOREACH t IN ARRAY ARRAY['surgery_share_access_log', 'surgery_share_submission_photos'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS app_members_all ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS app_scoped_all ON public.%I', t);
    IF scoped THEN
      EXECUTE format('CREATE POLICY app_scoped_all ON public.%I FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', t,
                     CASE WHEN t = 'surgery_share_access_log' THEN log_child ELSE photo_child END,
                     CASE WHEN t = 'surgery_share_access_log' THEN log_child ELSE photo_child END);
    ELSE
      EXECUTE format('CREATE POLICY app_members_all ON public.%I FOR ALL TO authenticated '
                     'USING (public.is_app_member()) WITH CHECK (public.is_app_member())', t);
    END IF;
  END LOOP;

  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('surgery_shares',                  'patient', 'patient_id', 'hospital_id', NULL,            NULL),
        ('surgery_share_access_log',        'parent',  NULL,         NULL,          'share_id',      'surgery_shares'),
        ('surgery_share_submissions',       'patient', 'patient_id', 'hospital_id', NULL,            NULL),
        ('surgery_share_submission_photos', 'parent',  NULL,         NULL,          'submission_id', 'surgery_share_submissions')
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- Audit trail: nobody deletes; only the functions write submissions, photos and the log.
DROP POLICY IF EXISTS app_surgery_shares_no_delete ON public.surgery_shares;
CREATE POLICY app_surgery_shares_no_delete ON public.surgery_shares AS RESTRICTIVE FOR DELETE TO authenticated USING (false);
DROP POLICY IF EXISTS app_surgery_subs_no_insert ON public.surgery_share_submissions;
CREATE POLICY app_surgery_subs_no_insert ON public.surgery_share_submissions AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS app_surgery_subs_no_delete ON public.surgery_share_submissions;
CREATE POLICY app_surgery_subs_no_delete ON public.surgery_share_submissions AS RESTRICTIVE FOR DELETE TO authenticated USING (false);
DROP POLICY IF EXISTS app_surgery_photos_no_insert ON public.surgery_share_submission_photos;
CREATE POLICY app_surgery_photos_no_insert ON public.surgery_share_submission_photos AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS app_surgery_photos_no_update ON public.surgery_share_submission_photos;
CREATE POLICY app_surgery_photos_no_update ON public.surgery_share_submission_photos AS RESTRICTIVE FOR UPDATE TO authenticated USING (false);
DROP POLICY IF EXISTS app_surgery_photos_no_delete ON public.surgery_share_submission_photos;
CREATE POLICY app_surgery_photos_no_delete ON public.surgery_share_submission_photos AS RESTRICTIVE FOR DELETE TO authenticated USING (false);
DROP POLICY IF EXISTS app_surgery_log_no_insert ON public.surgery_share_access_log;
CREATE POLICY app_surgery_log_no_insert ON public.surgery_share_access_log AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS app_surgery_log_no_update ON public.surgery_share_access_log;
CREATE POLICY app_surgery_log_no_update ON public.surgery_share_access_log AS RESTRICTIVE FOR UPDATE TO authenticated USING (false);
DROP POLICY IF EXISTS app_surgery_log_no_delete ON public.surgery_share_access_log;
CREATE POLICY app_surgery_log_no_delete ON public.surgery_share_access_log AS RESTRICTIVE FOR DELETE TO authenticated USING (false);

-- ── Internal helpers ────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.app_surgery_share_client()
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
  ip := nullif(left(btrim(split_part(coalesce(v_headers ->> 'x-forwarded-for', v_headers ->> 'cf-connecting-ip', v_headers ->> 'x-real-ip', ''), ',', 1)), 64), '');
  user_agent := left(v_headers ->> 'user-agent', 300);
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public.app_surgery_share_gate(s public.surgery_shares, p_pin TEXT, p_ip TEXT, p_ua TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_fail INTEGER;
  v_total INTEGER;
  c_max_consecutive CONSTANT INTEGER := 5;
  c_lock CONSTANT INTERVAL := interval '15 minutes';
  c_max_total CONSTANT INTEGER := 15;
BEGIN
  IF s.revoked_at IS NOT NULL OR s.expires_at <= now() THEN
    INSERT INTO public.surgery_share_access_log (share_id, ok, reason, ip, user_agent)
    VALUES (s.id, false, CASE WHEN s.revoked_at IS NOT NULL THEN 'revoked' ELSE 'expired' END, p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  IF s.locked_until IS NOT NULL AND s.locked_until > now() THEN
    INSERT INTO public.surgery_share_access_log (share_id, ok, reason, ip, user_agent) VALUES (s.id, false, 'locked', p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'locked', 'locked_until', s.locked_until);
  END IF;
  IF p_pin IS NULL OR btrim(p_pin) = '' THEN
    INSERT INTO public.surgery_share_access_log (share_id, ok, reason, ip, user_agent) VALUES (s.id, false, 'pin_required', p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'pin_required');
  END IF;
  IF btrim(p_pin) ~ '^[0-9]{4}$'
     AND encode(sha256(convert_to(s.pin_salt || ':' || btrim(p_pin), 'UTF8')), 'hex') = s.pin_hash THEN
    RETURN NULL;
  END IF;

  v_fail := s.failed_pin_attempts + 1;
  v_total := s.pin_failures_total + 1;
  INSERT INTO public.surgery_share_access_log (share_id, ok, reason, ip, user_agent) VALUES (s.id, false, 'wrong_pin', p_ip, p_ua);
  IF v_total >= c_max_total THEN
    UPDATE public.surgery_shares
       SET failed_pin_attempts = 0, pin_failures_total = v_total, locked_until = NULL, revoked_at = now(), revoked_reason = 'pin_failures'
     WHERE id = s.id;
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  ELSIF v_fail >= c_max_consecutive THEN
    UPDATE public.surgery_shares
       SET failed_pin_attempts = 0, pin_failures_total = v_total, locked_until = now() + c_lock
     WHERE id = s.id;
    RETURN jsonb_build_object('ok', false, 'error', 'locked', 'locked_until', now() + c_lock);
  END IF;
  UPDATE public.surgery_shares SET failed_pin_attempts = v_fail, pin_failures_total = v_total WHERE id = s.id;
  RETURN jsonb_build_object('ok', false, 'error', 'wrong_pin', 'attempts_left', c_max_consecutive - v_fail);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_surgery_jt(j JSONB)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$ SELECT coalesce(jsonb_typeof(j), 'missing') $$;

CREATE OR REPLACE FUNCTION public.app_surgery_str_ok(j JSONB, p_min INTEGER, p_max INTEGER)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$ SELECT CASE WHEN coalesce(jsonb_typeof(j), 'missing') <> 'string' THEN false
                  ELSE length(btrim(j #>> '{}')) >= p_min AND length(j #>> '{}') <= p_max END $$;

-- Mirrors src/domains/surgery-share/validate.ts. Arrays are type-checked in
-- their own statement before their length is read.
CREATE OR REPLACE FUNCTION public.app_surgery_share_payload_problem(p_kind TEXT, p JSONB, p_snapshot JSONB)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  r JSONB;
  x JSONB;
  k TEXT;
  n NUMERIC;
  v_phone TEXT;
  v_any BOOLEAN;
  v_entered BOOLEAN := false;
  v_ids JSONB;
  v_bounds JSONB := '{"temperature":[25,45],"pulse":[20,250],"systolic":[40,300],"diastolic":[20,200],
                      "respiratoryRate":[4,80],"spo2":[50,100],"pain":[0,10]}'::jsonb;
  v_result_keys TEXT[] := ARRAY['haemoglobin','pcv','wbc','platelets','fbcDate','bloodGroup','bloodGroupDate',
    'fastingGlucose','randomGlucose','glucoseUnit','glucoseDate','hba1c','hba1cDate','sodium','potassium','chloride',
    'bicarbonate','electrolytesDate','urea','creatinine','creatinineUnit','renalDate','pt','inr','aptt','coagDate',
    'alt','ast','alp','albumin','tbili','lftsDate','hiv','hivDate','hepatitisB','hepatitisBDate','hepatitisC',
    'hepatitisCDate','urineProtein','urineGlucose','urineKetones','urineBlood','urineLeukocytes','urineNitrites',
    'urinalysisDate','ecg','ecgDate'];
  v_date_keys TEXT[] := ARRAY['fbcDate','bloodGroupDate','glucoseDate','hba1cDate','electrolytesDate','renalDate','coagDate',
    'lftsDate','hivDate','hepatitisBDate','hepatitisCDate','urinalysisDate','ecgDate'];
  v_options JSONB := '{"bloodGroup":["A+","A-","B+","B-","AB+","AB-","O+","O-"],"glucoseUnit":["mmol/L","mg/dL"],
    "creatinineUnit":["mg/dL","µmol/L"],"hiv":["Negative","Positive","Indeterminate"],
    "hepatitisB":["Negative","Positive","Indeterminate"],"hepatitisC":["Negative","Positive","Indeterminate"]}'::jsonb;
BEGIN
  IF public.app_surgery_jt(p) <> 'object' THEN RETURN 'not an object'; END IF;
  IF octet_length((p - 'photos')::text) > 65536 THEN RETURN 'too large'; END IF;
  IF coalesce(p ->> 'kind', '') <> p_kind THEN RETURN 'wrong kind for this link'; END IF;
  IF public.app_surgery_jt(p -> 'v') <> 'number' THEN RETURN 'version'; END IF;

  r := p -> 'reviewer';
  IF public.app_surgery_jt(r) <> 'object' THEN RETURN 'reviewer missing'; END IF;
  FOR k IN SELECT jsonb_object_keys(r) LOOP
    IF k NOT IN ('name', 'phone', 'device') THEN RETURN 'reviewer field ' || left(k, 40); END IF;
  END LOOP;
  IF NOT public.app_surgery_str_ok(r -> 'name', 2, 120) THEN RETURN 'reviewer name'; END IF;
  IF public.app_surgery_jt(r -> 'phone') <> 'string' THEN RETURN 'reviewer phone'; END IF;
  v_phone := btrim(r ->> 'phone');
  IF v_phone !~ '^[0-9+() .-]{7,24}$' OR length(regexp_replace(v_phone, '[^0-9]', '', 'g')) < 7 THEN RETURN 'reviewer phone'; END IF;
  IF r ? 'device' AND NOT public.app_surgery_str_ok(r -> 'device', 0, 300) THEN RETURN 'reviewer device'; END IF;

  IF p_kind = 'anaesthetist' THEN
    FOR k IN SELECT jsonb_object_keys(p) LOOP
      IF k NOT IN ('v', 'kind', 'reviewer', 'review') THEN RETURN 'unknown field ' || left(k, 40); END IF;
    END LOOP;
    r := p -> 'review';
    IF public.app_surgery_jt(r) <> 'object' THEN RETURN 'review missing'; END IF;
    FOR k IN SELECT jsonb_object_keys(r) LOOP
      IF k NOT IN ('asaClass', 'asaEmergency', 'mallampati', 'airwayNotes', 'notes', 'fitness', 'plannedAnaesthesia', 'planNotes', 'conditions') THEN
        RETURN 'review field ' || left(k, 40);
      END IF;
    END LOOP;
    IF public.app_surgery_jt(r -> 'asaClass') <> 'number' OR (r ->> 'asaClass') NOT IN ('1', '2', '3', '4', '5') THEN RETURN 'ASA class'; END IF;
    IF r ? 'asaEmergency' AND public.app_surgery_jt(r -> 'asaEmergency') <> 'boolean' THEN RETURN 'ASA emergency'; END IF;
    IF public.app_surgery_jt(r -> 'mallampati') <> 'number' OR (r ->> 'mallampati') NOT IN ('1', '2', '3', '4') THEN RETURN 'Mallampati'; END IF;
    IF coalesce(r ->> 'fitness', '') NOT IN ('fit', 'optimize', 'defer') THEN RETURN 'fitness'; END IF;
    IF r ? 'plannedAnaesthesia' AND coalesce(r ->> 'plannedAnaesthesia', '') NOT IN
       ('general', 'spinal', 'epidural', 'regional_block', 'local', 'sedation', 'combined') THEN RETURN 'planned anaesthesia'; END IF;
    IF r ? 'airwayNotes' AND NOT public.app_surgery_str_ok(r -> 'airwayNotes', 0, 4000) THEN RETURN 'airwayNotes'; END IF;
    IF r ? 'planNotes' AND NOT public.app_surgery_str_ok(r -> 'planNotes', 0, 4000) THEN RETURN 'planNotes'; END IF;
    IF r ? 'conditions' AND NOT public.app_surgery_str_ok(r -> 'conditions', 0, 4000) THEN RETURN 'conditions'; END IF;
    IF r ? 'notes' AND NOT public.app_surgery_str_ok(r -> 'notes', 0, 8000) THEN RETURN 'notes'; END IF;
    RETURN NULL;
  END IF;

  -- nurse
  FOR k IN SELECT jsonb_object_keys(p) LOOP
    IF k NOT IN ('v', 'kind', 'reviewer', 'results', 'vitals', 'prepared', 'consumablesNote', 'note', 'photos') THEN
      RETURN 'unknown field ' || left(k, 40);
    END IF;
  END LOOP;

  IF p ? 'results' THEN
    IF public.app_surgery_jt(p -> 'results') <> 'object' THEN RETURN 'results'; END IF;
    FOR k IN SELECT jsonb_object_keys(p -> 'results') LOOP
      IF NOT (k = ANY (v_result_keys)) THEN RETURN 'result ' || left(k, 40); END IF;
      IF NOT public.app_surgery_str_ok(p -> 'results' -> k, 1, 200) THEN RETURN 'result ' || k; END IF;
      IF v_options ? k AND NOT ((v_options -> k) ? (p -> 'results' ->> k)) THEN RETURN 'result ' || k; END IF;
      IF k = ANY (v_date_keys) THEN
        IF (p -> 'results' ->> k) !~ '^\d{4}-\d{2}-\d{2}$' THEN RETURN 'result ' || k || ' date'; END IF;
      ELSIF k NOT IN ('glucoseUnit', 'creatinineUnit') THEN
        v_entered := true;
      END IF;
    END LOOP;
  END IF;

  IF p ? 'vitals' THEN
    IF public.app_surgery_jt(p -> 'vitals') <> 'array' THEN RETURN 'vitals'; END IF;
    IF jsonb_array_length(p -> 'vitals') > 60 THEN RETURN 'too many vital-sign sets'; END IF;
    FOR x IN SELECT jsonb_array_elements(p -> 'vitals') LOOP
      IF public.app_surgery_jt(x) <> 'object' THEN RETURN 'vital-sign set'; END IF;
      IF public.app_surgery_jt(x -> 'at') <> 'string' OR (x ->> 'at') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}' THEN RETURN 'vital-sign time'; END IF;
      v_any := false;
      FOR k IN SELECT jsonb_object_keys(x) LOOP
        IF k = 'at' THEN CONTINUE; END IF;
        IF k = 'note' THEN
          IF NOT public.app_surgery_str_ok(x -> 'note', 0, 500) THEN RETURN 'vital-sign note'; END IF;
          CONTINUE;
        END IF;
        IF NOT (v_bounds ? k) THEN RETURN 'vital ' || left(k, 40); END IF;
        IF public.app_surgery_jt(x -> k) <> 'number' THEN RETURN 'vital ' || k || ' out of range'; END IF;
        n := (x ->> k)::numeric;
        IF n < (v_bounds -> k ->> 0)::numeric OR n > (v_bounds -> k ->> 1)::numeric THEN RETURN 'vital ' || k || ' out of range'; END IF;
        v_any := true;
      END LOOP;
      IF NOT v_any THEN RETURN 'empty vital-sign set'; END IF;
      v_entered := true;
    END LOOP;
  END IF;

  IF p ? 'prepared' THEN
    IF public.app_surgery_jt(p -> 'prepared') <> 'array' THEN RETURN 'prepared'; END IF;
    IF jsonb_array_length(p -> 'prepared') > 300 THEN RETURN 'prepared'; END IF;
    SELECT coalesce(jsonb_agg(c -> 'id'), '[]'::jsonb) INTO v_ids
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_snapshot -> 'consumables') = 'array' THEN p_snapshot -> 'consumables' ELSE '[]'::jsonb END) c;
    FOR x IN SELECT jsonb_array_elements(p -> 'prepared') LOOP
      IF NOT public.app_surgery_str_ok(x, 1, 80) THEN RETURN 'prepared item'; END IF;
      IF jsonb_array_length(v_ids) > 0 AND NOT (v_ids @> jsonb_build_array(x)) THEN RETURN 'prepared item'; END IF;
      v_entered := true;
    END LOOP;
  END IF;

  IF p ? 'consumablesNote' THEN
    IF NOT public.app_surgery_str_ok(p -> 'consumablesNote', 0, 4000) THEN RETURN 'consumablesNote'; END IF;
    IF btrim(p ->> 'consumablesNote') <> '' THEN v_entered := true; END IF;
  END IF;
  IF p ? 'note' THEN
    IF NOT public.app_surgery_str_ok(p -> 'note', 0, 4000) THEN RETURN 'note'; END IF;
    IF btrim(p ->> 'note') <> '' THEN v_entered := true; END IF;
  END IF;

  IF p ? 'photos' THEN
    IF public.app_surgery_jt(p -> 'photos') <> 'array' THEN RETURN 'photos'; END IF;
    IF jsonb_array_length(p -> 'photos') > 2 THEN RETURN 'photos'; END IF;
    FOR x IN SELECT jsonb_array_elements(p -> 'photos') LOOP
      IF public.app_surgery_jt(x) <> 'object' OR coalesce(x ->> 'mime', '') <> 'image/jpeg' THEN RETURN 'photo type'; END IF;
      IF public.app_surgery_jt(x -> 'data') <> 'string' THEN RETURN 'photo data'; END IF;
      IF length(x ->> 'data') > 620000 OR (x ->> 'data') !~ '^[A-Za-z0-9+/]+={0,2}$' THEN RETURN 'photo data'; END IF;
      IF x ? 'caption' AND NOT public.app_surgery_str_ok(x -> 'caption', 0, 200) THEN RETURN 'photo caption'; END IF;
      v_entered := true;
    END LOOP;
  END IF;

  IF NOT v_entered THEN RETURN 'nothing entered'; END IF;
  RETURN NULL;
END;
$$;

-- ── The three functions the public page may call ────────────────────────────
CREATE OR REPLACE FUNCTION public.app_surgery_share_status(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s public.surgery_shares%ROWTYPE;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', true);
  END IF;
  SELECT * INTO s FROM public.surgery_shares WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  IF NOT FOUND OR s.revoked_at IS NOT NULL OR s.expires_at <= now() THEN
    RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', true);
  END IF;
  RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', false, 'kind', s.kind);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_surgery_share_open(p_token TEXT, p_pin TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s public.surgery_shares%ROWTYPE;
  c RECORD;
  v_err JSONB;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_surgery_share_client();
  SELECT * INTO s FROM public.surgery_shares WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  v_err := public.app_surgery_share_gate(s, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;

  UPDATE public.surgery_shares
     SET access_count = access_count + 1, last_accessed_at = now(), failed_pin_attempts = 0, locked_until = NULL
   WHERE id = s.id;
  INSERT INTO public.surgery_share_access_log (share_id, ok, reason, ip, user_agent) VALUES (s.id, true, 'opened', c.ip, c.user_agent);

  RETURN jsonb_build_object(
    'ok', true,
    'share', jsonb_build_object(
      'kind', s.kind,
      'patient_name', s.patient_name,
      'procedure_name', s.procedure_name,
      'shared_by', s.created_by_name,
      'invitee_name', s.invitee_name,
      'created_at', s.created_at,
      'expires_at', s.expires_at,
      'snapshot_at', s.snapshot_at,
      'submission_count', s.submission_count,
      'last_submitted_at', s.last_submitted_at,
      'submissions_left', greatest(0, 20 - s.submission_count)),
    'snapshot', s.snapshot);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_surgery_share_submit(p_token TEXT, p_pin TEXT, p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s public.surgery_shares%ROWTYPE;
  c RECORD;
  v_err JSONB;
  v_problem TEXT;
  v_id TEXT := gen_random_uuid()::text;
  v_now TIMESTAMPTZ := now();
  v_photos JSONB;
  x JSONB;
  i INTEGER := 0;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_surgery_share_client();
  SELECT * INTO s FROM public.surgery_shares WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  v_err := public.app_surgery_share_gate(s, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;

  IF s.submission_count >= 20 THEN
    INSERT INTO public.surgery_share_access_log (share_id, ok, reason, ip, user_agent) VALUES (s.id, false, 'limit', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'limit');
  END IF;

  v_problem := public.app_surgery_share_payload_problem(s.kind, p_payload, s.snapshot);
  IF v_problem IS NOT NULL THEN
    UPDATE public.surgery_shares SET failed_pin_attempts = 0 WHERE id = s.id;
    INSERT INTO public.surgery_share_access_log (share_id, ok, reason, ip, user_agent) VALUES (s.id, false, 'bad_payload', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
  END IF;

  v_photos := CASE WHEN jsonb_typeof(p_payload -> 'photos') = 'array' THEN p_payload -> 'photos' ELSE '[]'::jsonb END;
  INSERT INTO public.surgery_share_submissions (
    id, share_id, kind, surgery_id, patient_id, hospital_id,
    reviewer_name, reviewer_phone, reviewer_device, ip, user_agent, submitted_at, payload, photo_count, status)
  VALUES (
    v_id, s.id, s.kind, s.surgery_id, s.patient_id, s.hospital_id,
    btrim(p_payload -> 'reviewer' ->> 'name'), btrim(p_payload -> 'reviewer' ->> 'phone'), left(p_payload -> 'reviewer' ->> 'device', 300),
    c.ip, c.user_agent, v_now, p_payload - 'photos', jsonb_array_length(v_photos), 'pending');

  FOR x IN SELECT jsonb_array_elements(v_photos) LOOP
    INSERT INTO public.surgery_share_submission_photos (submission_id, seq, mime, data, width, height, caption)
    VALUES (v_id, i, 'image/jpeg', x ->> 'data',
            CASE WHEN jsonb_typeof(x -> 'width') = 'number' THEN least((x ->> 'width')::numeric, 10000)::integer END,
            CASE WHEN jsonb_typeof(x -> 'height') = 'number' THEN least((x ->> 'height')::numeric, 10000)::integer END,
            left(x ->> 'caption', 200));
    i := i + 1;
  END LOOP;

  UPDATE public.surgery_shares
     SET submission_count = submission_count + 1, last_submitted_at = v_now, failed_pin_attempts = 0, locked_until = NULL
   WHERE id = s.id;
  INSERT INTO public.surgery_share_access_log (share_id, ok, reason, ip, user_agent) VALUES (s.id, true, 'submitted', c.ip, c.user_agent);
  RETURN jsonb_build_object('ok', true, 'submission_id', v_id, 'submitted_at', v_now);
END;
$$;

REVOKE ALL ON FUNCTION public.app_surgery_shares_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_surgery_submissions_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_surgery_share_client() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_surgery_share_gate(public.surgery_shares, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_surgery_share_payload_problem(TEXT, JSONB, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_surgery_jt(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_surgery_str_ok(JSONB, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_surgery_share_status(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_surgery_share_open(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_surgery_share_submit(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_surgery_share_status(TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_surgery_share_open(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_surgery_share_submit(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;

COMMENT ON TABLE public.surgery_shares IS
  'PIN-protected surgery links (anaesthetist review; nurses: results, 48 h vitals, ECG photo, consumables). anon reaches them only through app_surgery_share_*; see supabase/migrations/20261211100000_surgery_shares.sql.';
COMMENT ON TABLE public.surgery_share_submissions IS 'What a surgery link sent; pending until the surgeon accepts (applied on their device) or rejects it.';

NOTIFY pgrst, 'reload schema';
