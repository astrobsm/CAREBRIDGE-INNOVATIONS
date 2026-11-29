-- ============================================================================
-- Shared ward-round review links ("Share link" on the daily ward round)
--
-- When the owner cannot see an admitted patient on today's ward round, they
-- send a PUBLIC link (PIN sent separately) to a covering doctor or nurse. The
-- reviewer opens a focused, FROZEN snapshot of the patient's ward-round
-- context (built on the owner's device at send time), enters today's review,
-- and submits it ONCE. The submission lands as PENDING: nothing is actioned
-- until the owner approves it on their device, which then applies it exactly
-- like their own ward-round save.
--
-- Sibling of 20261128130000_patient_review_shares.sql (same token / PIN /
-- lock-out design), but:
--   - the PIN is mandatory;
--   - a link is valid for the day it was made only: the server sets expires_at
--     to the next local midnight (Africa/Lagos), whatever the client sends;
--   - one submission per link (row lock + UNIQUE (share_id)).
--
-- New tables (classified in supabase/manual/20261020100000_hospital_scoping.sql):
--   ward_round_shares              one link: token hash, PIN hash, the day's
--                                  snapshot (JSON, small thumbnails only),
--                                  counters and lock-out. Class 'patient'.
--   ward_round_share_access_log    every open / submit attempt (IP and user
--                                  agent from the request). Class 'parent'.
--   ward_round_submissions         the reviewer's submission: who (name, role,
--                                  phone, device, IP, user agent), what (the
--                                  payload, without photos), and the owner's
--                                  decision. Class 'patient'.
--   ward_round_submission_photos   up to 4 compressed photos of a submission.
--                                  Class 'parent'.
--
-- ACCESS
--   anon: NO table access. Three SECURITY DEFINER functions only:
--     app_ward_share_status(p_token)                 -> { needs_pin, expired_or_invalid }
--     app_ward_share_open(p_token, p_pin)            -> the snapshot, or a reason
--     app_ward_share_submit(p_token, p_pin, p_payload) -> { ok, submission_id } or a reason
--   The raw token exists only in the link; the database keeps its sha256. The
--   PIN is kept as sha256(salt || ':' || pin). Five wrong PINs lock the link
--   for 15 minutes; fifteen in all revoke it. The submit function checks the
--   PIN again (same counters) and validates the payload's shape and size.
--
--   authenticated members: create, list and revoke links, read the access log,
--   read submissions and their photos, and decide (approve / reject) a pending
--   submission — members-only now, hospital-scoped when scoping is on. Column
--   privileges keep the token hash, PIN hash and salt unreadable, and the
--   counters writable only by the functions. No client inserts a submission,
--   and no client deletes a link, a submission or a log row.
--
-- Additive and idempotent: safe to run and to re-run. Run by hand in the
-- Supabase SQL editor. No pgcrypto: hashing uses the built-in sha256().
-- ============================================================================

-- ── Tables ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.ward_round_shares (
  id                   TEXT PRIMARY KEY,
  token_hash           TEXT NOT NULL,                 -- sha256 hex of the link token
  pin_hash             TEXT NOT NULL,                 -- sha256 hex of pin_salt || ':' || PIN
  pin_salt             TEXT NOT NULL,
  patient_id           TEXT NOT NULL,
  hospital_id          TEXT,
  admission_id         TEXT,
  patient_name         TEXT,
  created_by           TEXT NOT NULL,
  created_by_name      TEXT,
  invitee_name         TEXT,                          -- optional: whom the owner sent it to
  invitee_phone        TEXT,
  round_day            TEXT,                          -- YYYY-MM-DD, Africa/Lagos; set by the server
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at           TIMESTAMPTZ NOT NULL,          -- next local midnight; set by the server
  revoked_at           TIMESTAMPTZ,
  revoked_by           TEXT,
  revoked_reason       TEXT,                          -- 'revoked' | 'pin_failures'
  snapshot             JSONB NOT NULL,
  snapshot_at          TIMESTAMPTZ,
  access_count         INTEGER NOT NULL DEFAULT 0,
  last_accessed_at     TIMESTAMPTZ,
  failed_pin_attempts  INTEGER NOT NULL DEFAULT 0,
  pin_failures_total   INTEGER NOT NULL DEFAULT 0,
  locked_until         TIMESTAMPTZ,
  submitted_at         TIMESTAMPTZ,                   -- set once, by app_ward_share_submit
  submission_id        TEXT,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ward_round_shares_token_hash_key UNIQUE (token_hash),
  CONSTRAINT ward_round_shares_token_hash_chk CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ward_round_shares_pin_chk CHECK (pin_hash ~ '^[0-9a-f]{64}$' AND pin_salt ~ '^[0-9a-f]{16,64}$'),
  CONSTRAINT ward_round_shares_expiry_chk CHECK (expires_at > created_at),
  CONSTRAINT ward_round_shares_snapshot_chk CHECK (jsonb_typeof(snapshot) = 'object' AND octet_length(snapshot::text) <= 1500000),
  CONSTRAINT ward_round_shares_counts_chk CHECK (access_count >= 0 AND failed_pin_attempts >= 0 AND pin_failures_total >= 0)
);
CREATE INDEX IF NOT EXISTS idx_ward_round_shares_patient ON public.ward_round_shares (patient_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ward_round_shares_day ON public.ward_round_shares (round_day);

-- The patient (or a relative) agreed to review by a covering clinician. The
-- client sends patient_agreed = true; the guard trigger refuses a new link
-- without it and stamps patient_agreed_at / patient_agreed_by itself (never a
-- client timestamp). Nullable only so that a re-run over rows made before
-- this rule does not fail; every new link has them.
ALTER TABLE public.ward_round_shares ADD COLUMN IF NOT EXISTS patient_agreed BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.ward_round_shares ADD COLUMN IF NOT EXISTS patient_agreed_at TIMESTAMPTZ;
ALTER TABLE public.ward_round_shares ADD COLUMN IF NOT EXISTS patient_agreed_by TEXT;

CREATE TABLE IF NOT EXISTS public.ward_round_share_access_log (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  share_id    TEXT NOT NULL REFERENCES public.ward_round_shares (id) ON DELETE CASCADE,
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  ok          BOOLEAN NOT NULL,
  reason      TEXT NOT NULL,                          -- opened | submitted | wrong_pin | pin_required | locked | expired | revoked | already_submitted | bad_payload
  ip          TEXT,
  user_agent  TEXT
);
CREATE INDEX IF NOT EXISTS idx_ward_round_share_access_log_share ON public.ward_round_share_access_log (share_id, at);

CREATE TABLE IF NOT EXISTS public.ward_round_submissions (
  id               TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  share_id         TEXT NOT NULL REFERENCES public.ward_round_shares (id) ON DELETE CASCADE,
  patient_id       TEXT NOT NULL,
  hospital_id      TEXT,
  admission_id     TEXT,
  round_day        TEXT,
  reviewer_name    TEXT NOT NULL,
  reviewer_role    TEXT NOT NULL,
  reviewer_phone   TEXT NOT NULL,
  reviewer_device  TEXT,                              -- as the reviewer's browser describes itself
  ip               TEXT,                              -- from the request headers
  user_agent       TEXT,
  submitted_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  payload          JSONB NOT NULL,                    -- the review, without photos
  photo_count      INTEGER NOT NULL DEFAULT 0,
  status           TEXT NOT NULL DEFAULT 'pending',
  decided_at       TIMESTAMPTZ,
  decided_by       TEXT,
  decided_by_name  TEXT,
  decision_note    TEXT,                              -- the reason, when rejected
  approved_payload JSONB,                             -- what was applied (after the owner's edits)
  applied_round_id TEXT,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ward_round_submissions_share_key UNIQUE (share_id),
  CONSTRAINT ward_round_submissions_role_chk CHECK (reviewer_role IN ('doctor', 'nurse', 'other')),
  CONSTRAINT ward_round_submissions_status_chk CHECK (status IN ('pending', 'approved', 'rejected')),
  CONSTRAINT ward_round_submissions_payload_chk CHECK (jsonb_typeof(payload) = 'object' AND octet_length(payload::text) <= 70000),
  CONSTRAINT ward_round_submissions_approved_chk CHECK (approved_payload IS NULL OR (jsonb_typeof(approved_payload) = 'object' AND octet_length(approved_payload::text) <= 140000)),
  CONSTRAINT ward_round_submissions_photos_chk CHECK (photo_count BETWEEN 0 AND 4)
);
CREATE INDEX IF NOT EXISTS idx_ward_round_submissions_patient ON public.ward_round_submissions (patient_id, submitted_at);
CREATE INDEX IF NOT EXISTS idx_ward_round_submissions_status ON public.ward_round_submissions (status, submitted_at);

CREATE TABLE IF NOT EXISTS public.ward_round_submission_photos (
  id             TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  submission_id  TEXT NOT NULL REFERENCES public.ward_round_submissions (id) ON DELETE CASCADE,
  seq            INTEGER NOT NULL,
  mime           TEXT NOT NULL DEFAULT 'image/jpeg',
  data           TEXT NOT NULL,                       -- base64, no "data:" prefix
  width          INTEGER,
  height         INTEGER,
  caption        TEXT,
  wound_id       TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ward_round_submission_photos_mime_chk CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT ward_round_submission_photos_data_chk CHECK (length(data) <= 620000 AND data ~ '^[A-Za-z0-9+/]+={0,2}$')
);
CREATE INDEX IF NOT EXISTS idx_ward_round_submission_photos_sub ON public.ward_round_submission_photos (submission_id, seq);

-- ── Server-side rules on what a member may write ────────────────────────────
-- A link is credited to the signed-in member, starts clean, and lasts until
-- the next local midnight (Africa/Lagos) — set here, never by the client.
-- Once revoked it stays revoked; its snapshot never changes.
CREATE OR REPLACE FUNCTION public.app_ward_shares_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me TEXT;
  v_local_day DATE := (now() AT TIME ZONE 'Africa/Lagos')::date;
BEGIN
  IF to_regprocedure('public.app_user_id()') IS NOT NULL THEN
    EXECUTE 'SELECT public.app_user_id()' INTO v_me;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
    NEW.updated_at := now();
    NEW.created_by := coalesce(v_me, NEW.created_by);
    NEW.round_day := to_char(v_local_day, 'YYYY-MM-DD');
    NEW.expires_at := ((v_local_day + 1)::timestamp) AT TIME ZONE 'Africa/Lagos';
    NEW.revoked_at := NULL;
    NEW.revoked_by := NULL;
    NEW.revoked_reason := NULL;
    NEW.access_count := 0;
    NEW.last_accessed_at := NULL;
    NEW.failed_pin_attempts := 0;
    NEW.pin_failures_total := 0;
    NEW.locked_until := NULL;
    NEW.submitted_at := NULL;
    NEW.submission_id := NULL;
    IF NEW.patient_agreed IS NOT TRUE THEN
      RAISE EXCEPTION 'Record that the patient (or a relative) agrees to review by a covering clinician.' USING ERRCODE = '22023';
    END IF;
    NEW.patient_agreed_at := now();
    NEW.patient_agreed_by := coalesce(v_me, NEW.created_by);
    IF NEW.snapshot_at IS NULL OR NEW.snapshot_at > now() + interval '10 minutes' THEN
      NEW.snapshot_at := now();
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE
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
  -- A submission, once recorded, stays recorded.
  IF OLD.submitted_at IS NOT NULL THEN
    NEW.submitted_at := OLD.submitted_at;
    NEW.submission_id := OLD.submission_id;
  END IF;
  NEW.token_hash := OLD.token_hash;
  NEW.pin_hash := OLD.pin_hash;
  NEW.pin_salt := OLD.pin_salt;
  NEW.patient_id := OLD.patient_id;
  NEW.admission_id := OLD.admission_id;
  NEW.round_day := OLD.round_day;
  NEW.created_at := OLD.created_at;
  NEW.created_by := OLD.created_by;
  NEW.expires_at := OLD.expires_at;
  NEW.snapshot := OLD.snapshot;
  NEW.snapshot_at := OLD.snapshot_at;
  NEW.patient_agreed := OLD.patient_agreed;
  NEW.patient_agreed_at := OLD.patient_agreed_at;
  NEW.patient_agreed_by := OLD.patient_agreed_by;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS app_ward_shares_guard ON public.ward_round_shares;
CREATE TRIGGER app_ward_shares_guard
  BEFORE INSERT OR UPDATE ON public.ward_round_shares
  FOR EACH ROW EXECUTE FUNCTION public.app_ward_shares_guard();

-- A submission is decided once: pending -> approved | rejected (a rejection
-- needs a reason). What the reviewer sent never changes.
CREATE OR REPLACE FUNCTION public.app_ward_submissions_guard()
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
    RAISE EXCEPTION 'This shared ward round has already been decided.' USING ERRCODE = '22023';
  END IF;
  IF NEW.status NOT IN ('pending', 'approved', 'rejected') THEN
    RAISE EXCEPTION 'Unknown status.' USING ERRCODE = '22023';
  END IF;
  IF NEW.status = 'rejected' AND coalesce(btrim(NEW.decision_note), '') = '' THEN
    RAISE EXCEPTION 'Give a reason for rejecting the shared ward round.' USING ERRCODE = '22023';
  END IF;
  IF NEW.status <> 'pending' THEN
    NEW.decided_at := now();
    NEW.decided_by := coalesce(v_me, NEW.decided_by);
  ELSE
    NEW.decided_at := NULL;
    NEW.decided_by := NULL;
    NEW.approved_payload := NULL;
    NEW.applied_round_id := NULL;
  END IF;
  IF NEW.status <> 'approved' THEN
    NEW.approved_payload := NULL;
    NEW.applied_round_id := NULL;
  END IF;
  NEW.share_id := OLD.share_id;
  NEW.patient_id := OLD.patient_id;
  NEW.hospital_id := OLD.hospital_id;
  NEW.admission_id := OLD.admission_id;
  NEW.round_day := OLD.round_day;
  NEW.reviewer_name := OLD.reviewer_name;
  NEW.reviewer_role := OLD.reviewer_role;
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
DROP TRIGGER IF EXISTS app_ward_submissions_guard ON public.ward_round_submissions;
CREATE TRIGGER app_ward_submissions_guard
  BEFORE UPDATE ON public.ward_round_submissions
  FOR EACH ROW EXECUTE FUNCTION public.app_ward_submissions_guard();

-- ── Privileges: anon nothing; members only the columns they need ────────────
REVOKE ALL ON public.ward_round_shares FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.ward_round_share_access_log FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.ward_round_submissions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.ward_round_submission_photos FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.ward_round_shares, public.ward_round_share_access_log,
             public.ward_round_submissions, public.ward_round_submission_photos TO service_role;

-- Never readable from the API: token_hash, pin_hash, pin_salt, the snapshot.
GRANT SELECT (id, patient_id, hospital_id, admission_id, patient_name, created_by, created_by_name,
              invitee_name, invitee_phone, round_day, created_at, expires_at, revoked_at, revoked_by,
              revoked_reason, snapshot_at, access_count, last_accessed_at, failed_pin_attempts,
              pin_failures_total, locked_until, submitted_at, submission_id, updated_at,
              patient_agreed, patient_agreed_at, patient_agreed_by)
  ON public.ward_round_shares TO authenticated;
GRANT INSERT (id, token_hash, pin_hash, pin_salt, patient_id, hospital_id, admission_id, patient_name,
              created_by, created_by_name, invitee_name, invitee_phone, expires_at, snapshot, snapshot_at,
              patient_agreed)
  ON public.ward_round_shares TO authenticated;
GRANT UPDATE (revoked_at, revoked_by, revoked_reason) ON public.ward_round_shares TO authenticated;

GRANT SELECT ON public.ward_round_share_access_log TO authenticated;

GRANT SELECT ON public.ward_round_submissions TO authenticated;
GRANT UPDATE (status, decided_by, decided_by_name, decision_note, approved_payload, applied_round_id)
  ON public.ward_round_submissions TO authenticated;

GRANT SELECT ON public.ward_round_submission_photos TO authenticated;

-- ── Row level security ──────────────────────────────────────────────────────
DO $$
DECLARE
  scoped BOOLEAN := false;
  expr TEXT := 'public.app_can_access_patient(patient_id::text, hospital_id::text)';
  log_child TEXT := 'public.is_app_member() AND EXISTS (SELECT 1 FROM public.ward_round_shares s WHERE s.id = share_id)';
  photo_child TEXT := 'public.is_app_member() AND EXISTS (SELECT 1 FROM public.ward_round_submissions w WHERE w.id = submission_id)';
  t TEXT;
BEGIN
  IF to_regclass('app_private.access_policy_state') IS NOT NULL
     AND to_regprocedure('public.app_can_access_patient(text,text)') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM app_private.access_policy_state WHERE hospital_scoped IS TRUE)'
      INTO scoped;
  END IF;

  FOREACH t IN ARRAY ARRAY['ward_round_shares', 'ward_round_submissions'] LOOP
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

  EXECUTE 'ALTER TABLE public.ward_round_share_access_log ENABLE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS app_members_all ON public.ward_round_share_access_log';
  EXECUTE 'DROP POLICY IF EXISTS app_scoped_all ON public.ward_round_share_access_log';
  EXECUTE 'ALTER TABLE public.ward_round_submission_photos ENABLE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS app_members_all ON public.ward_round_submission_photos';
  EXECUTE 'DROP POLICY IF EXISTS app_scoped_all ON public.ward_round_submission_photos';
  IF scoped THEN
    EXECUTE format('CREATE POLICY app_scoped_all ON public.ward_round_share_access_log FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', log_child, log_child);
    EXECUTE format('CREATE POLICY app_scoped_all ON public.ward_round_submission_photos FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', photo_child, photo_child);
  ELSE
    EXECUTE 'CREATE POLICY app_members_all ON public.ward_round_share_access_log FOR ALL TO authenticated '
            'USING (public.is_app_member()) WITH CHECK (public.is_app_member())';
    EXECUTE 'CREATE POLICY app_members_all ON public.ward_round_submission_photos FOR ALL TO authenticated '
            'USING (public.is_app_member()) WITH CHECK (public.is_app_member())';
  END IF;

  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('ward_round_shares',            'patient', 'patient_id', 'hospital_id', NULL,            NULL),
        ('ward_round_share_access_log',  'parent',  NULL,         NULL,          'share_id',      'ward_round_shares'),
        ('ward_round_submissions',       'patient', 'patient_id', 'hospital_id', NULL,            NULL),
        ('ward_round_submission_photos', 'parent',  NULL,         NULL,          'submission_id', 'ward_round_submissions')
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- The audit trail: no client deletes a link, a submission or a log row, and
-- only the SECURITY DEFINER functions write submissions, photos and the log.
DROP POLICY IF EXISTS app_ward_shares_no_delete ON public.ward_round_shares;
CREATE POLICY app_ward_shares_no_delete ON public.ward_round_shares AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_ward_submissions_no_insert ON public.ward_round_submissions;
CREATE POLICY app_ward_submissions_no_insert ON public.ward_round_submissions AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (false);
DROP POLICY IF EXISTS app_ward_submissions_no_delete ON public.ward_round_submissions;
CREATE POLICY app_ward_submissions_no_delete ON public.ward_round_submissions AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_ward_sub_photos_no_insert ON public.ward_round_submission_photos;
CREATE POLICY app_ward_sub_photos_no_insert ON public.ward_round_submission_photos AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (false);
DROP POLICY IF EXISTS app_ward_sub_photos_no_update ON public.ward_round_submission_photos;
CREATE POLICY app_ward_sub_photos_no_update ON public.ward_round_submission_photos AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_ward_sub_photos_no_delete ON public.ward_round_submission_photos;
CREATE POLICY app_ward_sub_photos_no_delete ON public.ward_round_submission_photos AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_ward_share_log_no_insert ON public.ward_round_share_access_log;
CREATE POLICY app_ward_share_log_no_insert ON public.ward_round_share_access_log AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (false);
DROP POLICY IF EXISTS app_ward_share_log_no_update ON public.ward_round_share_access_log;
CREATE POLICY app_ward_share_log_no_update ON public.ward_round_share_access_log AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_ward_share_log_no_delete ON public.ward_round_share_access_log;
CREATE POLICY app_ward_share_log_no_delete ON public.ward_round_share_access_log AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

-- ── Internal helpers (not callable by anon or members) ──────────────────────

-- The request's IP and user agent, from PostgREST's request headers.
CREATE OR REPLACE FUNCTION public.app_ward_share_client()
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

-- Check the link and the PIN of an already locked (FOR UPDATE) share row,
-- moving the counters and logging a refusal. NULL = the PIN is right.
CREATE OR REPLACE FUNCTION public.app_ward_share_gate(s public.ward_round_shares, p_pin TEXT, p_ip TEXT, p_ua TEXT)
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
    INSERT INTO public.ward_round_share_access_log (share_id, ok, reason, ip, user_agent)
    VALUES (s.id, false, CASE WHEN s.revoked_at IS NOT NULL THEN 'revoked' ELSE 'expired' END, p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  IF s.locked_until IS NOT NULL AND s.locked_until > now() THEN
    INSERT INTO public.ward_round_share_access_log (share_id, ok, reason, ip, user_agent)
    VALUES (s.id, false, 'locked', p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'locked', 'locked_until', s.locked_until);
  END IF;
  IF p_pin IS NULL OR btrim(p_pin) = '' THEN
    INSERT INTO public.ward_round_share_access_log (share_id, ok, reason, ip, user_agent)
    VALUES (s.id, false, 'pin_required', p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'pin_required');
  END IF;
  IF btrim(p_pin) ~ '^[0-9]{4}$'
     AND encode(sha256(convert_to(s.pin_salt || ':' || btrim(p_pin), 'UTF8')), 'hex') = s.pin_hash THEN
    RETURN NULL;
  END IF;

  v_fail := s.failed_pin_attempts + 1;
  v_total := s.pin_failures_total + 1;
  INSERT INTO public.ward_round_share_access_log (share_id, ok, reason, ip, user_agent)
  VALUES (s.id, false, 'wrong_pin', p_ip, p_ua);
  IF v_total >= c_max_total THEN
    UPDATE public.ward_round_shares
       SET failed_pin_attempts = 0, pin_failures_total = v_total, locked_until = NULL,
           revoked_at = now(), revoked_reason = 'pin_failures'
     WHERE id = s.id;
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  ELSIF v_fail >= c_max_consecutive THEN
    UPDATE public.ward_round_shares
       SET failed_pin_attempts = 0, pin_failures_total = v_total, locked_until = now() + c_lock
     WHERE id = s.id;
    RETURN jsonb_build_object('ok', false, 'error', 'locked', 'locked_until', now() + c_lock);
  END IF;
  UPDATE public.ward_round_shares
     SET failed_pin_attempts = v_fail, pin_failures_total = v_total
   WHERE id = s.id;
  RETURN jsonb_build_object('ok', false, 'error', 'wrong_pin', 'attempts_left', c_max_consecutive - v_fail);
END;
$$;

-- JSON type of a value, 'missing' for SQL NULL (an absent key), so that a
-- comparison never quietly evaluates to NULL and lets a bad value through.
CREATE OR REPLACE FUNCTION public.app_ward_jt(j JSONB)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$ SELECT coalesce(jsonb_typeof(j), 'missing') $$;

-- A JSON string of p_min..p_max characters (p_min counted after trimming).
CREATE OR REPLACE FUNCTION public.app_ward_str_ok(j JSONB, p_min INTEGER, p_max INTEGER)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$ SELECT CASE WHEN coalesce(jsonb_typeof(j), 'missing') <> 'string' THEN false
                  ELSE length(btrim(j #>> '{}')) >= p_min AND length(j #>> '{}') <= p_max END $$;

-- What is wrong with a submission payload, or NULL. Mirrors
-- src/domains/ward-share/validate.ts (the same limits, checked again here
-- because the page that sends it is public). Every array is type-checked in
-- its own statement before its length is read (Postgres does not promise to
-- short-circuit OR).
CREATE OR REPLACE FUNCTION public.app_ward_share_payload_problem(p JSONB)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  r JSONB;
  x JSONB;
  e JSONB;
  k TEXT;
  n NUMERIC;
  v_phone TEXT;
  v_total INTEGER := 0;
  v_entered BOOLEAN := false;
  -- vitals key -> [min, max]
  v_bounds JSONB := '{"temperature":[25,45],"pulse":[20,250],"systolic":[40,300],"diastolic":[20,200],
                      "respiratoryRate":[4,80],"spo2":[50,100],"pain":[0,10],"urineOutputMl":[0,20000],
                      "urinePeriodHours":[1,24]}'::jsonb;
BEGIN
  IF public.app_ward_jt(p) <> 'object' THEN RETURN 'not an object'; END IF;
  IF octet_length((p - 'photos')::text) > 65536 THEN RETURN 'too large'; END IF;
  FOR k IN SELECT jsonb_object_keys(p) LOOP
    IF k NOT IN ('v', 'reviewer', 'seenAt', 'vitals', 'problems', 'wounds', 'results', 'planSuggestions',
                 'generalNote', 'photoConsent', 'photos') THEN
      RETURN 'unknown field ' || left(k, 40);
    END IF;
  END LOOP;

  -- Who
  r := p -> 'reviewer';
  IF public.app_ward_jt(r) <> 'object' THEN RETURN 'reviewer missing'; END IF;
  IF NOT public.app_ward_str_ok(r -> 'name', 2, 120) THEN RETURN 'reviewer name'; END IF;
  IF coalesce(r ->> 'role', '') NOT IN ('doctor', 'nurse', 'other') THEN RETURN 'reviewer role'; END IF;
  IF public.app_ward_jt(r -> 'phone') <> 'string' THEN RETURN 'reviewer phone'; END IF;
  v_phone := btrim(r ->> 'phone');
  IF v_phone !~ '^[0-9+() .-]{7,24}$' OR length(regexp_replace(v_phone, '[^0-9]', '', 'g')) < 7 THEN RETURN 'reviewer phone'; END IF;
  IF r ? 'device' AND NOT public.app_ward_str_ok(r -> 'device', 0, 300) THEN RETURN 'reviewer device'; END IF;
  IF p ? 'seenAt' AND NOT public.app_ward_str_ok(p -> 'seenAt', 0, 40) THEN RETURN 'seenAt'; END IF;
  IF p ? 'v' AND public.app_ward_jt(p -> 'v') <> 'number' THEN RETURN 'version'; END IF;

  -- Vitals
  IF p ? 'vitals' AND public.app_ward_jt(p -> 'vitals') <> 'null' THEN
    IF public.app_ward_jt(p -> 'vitals') <> 'object' THEN RETURN 'vitals'; END IF;
    FOR k IN SELECT jsonb_object_keys(p -> 'vitals') LOOP
      IF k = 'note' THEN
        IF NOT public.app_ward_str_ok(p -> 'vitals' -> 'note', 0, 500) THEN RETURN 'vitals note'; END IF;
        IF btrim(p -> 'vitals' ->> 'note') <> '' THEN v_entered := true; END IF;
      ELSIF v_bounds ? k THEN
        IF public.app_ward_jt(p -> 'vitals' -> k) <> 'number' THEN RETURN 'vitals ' || k; END IF;
        n := (p -> 'vitals' ->> k)::numeric;
        IF n < (v_bounds -> k ->> 0)::numeric OR n > (v_bounds -> k ->> 1)::numeric THEN RETURN 'vitals ' || k || ' out of range'; END IF;
        v_entered := true;
      ELSE
        RETURN 'vitals field ' || left(k, 40);
      END IF;
    END LOOP;
  END IF;

  -- Problems
  IF p ? 'problems' THEN
    IF public.app_ward_jt(p -> 'problems') <> 'array' THEN RETURN 'problems'; END IF;
    IF jsonb_array_length(p -> 'problems') > 50 THEN RETURN 'problems'; END IF;
    FOR x IN SELECT jsonb_array_elements(p -> 'problems') LOOP
      IF public.app_ward_jt(x) <> 'object' THEN RETURN 'problem'; END IF;
      IF NOT public.app_ward_str_ok(x -> 'problemId', 1, 80) THEN RETURN 'problem id'; END IF;
      IF coalesce(x ->> 'status', '') NOT IN ('improving', 'same', 'worse', 'resolved') THEN RETURN 'problem status'; END IF;
      IF x ? 'note' AND NOT public.app_ward_str_ok(x -> 'note', 0, 1000) THEN RETURN 'problem note'; END IF;
      v_entered := true;
    END LOOP;
  END IF;

  -- Wounds
  IF p ? 'wounds' THEN
    IF public.app_ward_jt(p -> 'wounds') <> 'array' THEN RETURN 'wounds'; END IF;
    IF jsonb_array_length(p -> 'wounds') > 10 THEN RETURN 'wounds'; END IF;
    FOR x IN SELECT jsonb_array_elements(p -> 'wounds') LOOP
      IF public.app_ward_jt(x) <> 'object' THEN RETURN 'wound'; END IF;
      FOR k IN SELECT jsonb_object_keys(x) LOOP
        IF k IN ('lengthCm', 'widthCm', 'depthCm') THEN
          IF public.app_ward_jt(x -> k) <> 'number' THEN RETURN 'wound ' || k; END IF;
          IF (x ->> k)::numeric < 0 OR (x ->> k)::numeric > 200 THEN RETURN 'wound ' || k; END IF;
        ELSIF k IN ('woundBed', 'infectionSigns') THEN
          IF public.app_ward_jt(x -> k) <> 'array' THEN RETURN 'wound ' || k; END IF;
          IF jsonb_array_length(x -> k) > 10 THEN RETURN 'wound ' || k; END IF;
          FOR e IN SELECT jsonb_array_elements(x -> k) LOOP
            IF NOT public.app_ward_str_ok(e, 1, 40) THEN RETURN 'wound ' || k; END IF;
          END LOOP;
        ELSIF k = 'exudateAmount' THEN
          IF coalesce(x ->> k, '') NOT IN ('none', 'light', 'moderate', 'heavy') THEN RETURN 'wound exudate'; END IF;
        ELSIF k = 'woundId' THEN
          IF public.app_ward_jt(x -> k) NOT IN ('string', 'null') THEN RETURN 'wound id'; END IF;
          IF length(coalesce(x ->> k, '')) > 80 THEN RETURN 'wound id'; END IF;
        ELSIF k = 'label' THEN
          IF NOT public.app_ward_str_ok(x -> k, 0, 120) THEN RETURN 'wound label'; END IF;
        ELSIF k = 'note' THEN
          IF NOT public.app_ward_str_ok(x -> k, 0, 1000) THEN RETURN 'wound note'; END IF;
        ELSE
          RETURN 'wound field ' || left(k, 40);
        END IF;
      END LOOP;
      v_entered := true;
    END LOOP;
  END IF;

  -- New results seen today
  IF p ? 'results' THEN
    IF public.app_ward_jt(p -> 'results') <> 'array' THEN RETURN 'results'; END IF;
    IF jsonb_array_length(p -> 'results') > 30 THEN RETURN 'results'; END IF;
    FOR x IN SELECT jsonb_array_elements(p -> 'results') LOOP
      IF public.app_ward_jt(x) <> 'object' THEN RETURN 'result'; END IF;
      IF NOT public.app_ward_str_ok(x -> 'name', 1, 120) THEN RETURN 'result name'; END IF;
      IF public.app_ward_jt(x -> 'value') NOT IN ('string', 'number') THEN RETURN 'result value'; END IF;
      IF length(btrim(x ->> 'value')) < 1 OR length(x ->> 'value') > 60 THEN RETURN 'result value'; END IF;
      IF x ? 'unit' AND NOT public.app_ward_str_ok(x -> 'unit', 0, 30) THEN RETURN 'result unit'; END IF;
      IF x ? 'flag' AND coalesce(x ->> 'flag', '') NOT IN ('normal', 'high', 'low', 'critical') THEN RETURN 'result flag'; END IF;
      IF x ? 'note' AND NOT public.app_ward_str_ok(x -> 'note', 0, 300) THEN RETURN 'result note'; END IF;
      v_entered := true;
    END LOOP;
  END IF;

  -- Suggested plan changes
  IF p ? 'planSuggestions' THEN
    IF public.app_ward_jt(p -> 'planSuggestions') <> 'array' THEN RETURN 'plan suggestions'; END IF;
    IF jsonb_array_length(p -> 'planSuggestions') > 20 THEN RETURN 'plan suggestions'; END IF;
    FOR e IN SELECT jsonb_array_elements(p -> 'planSuggestions') LOOP
      IF NOT public.app_ward_str_ok(e, 1, 500) THEN RETURN 'plan suggestion'; END IF;
      v_entered := true;
    END LOOP;
  END IF;

  IF p ? 'generalNote' THEN
    IF NOT public.app_ward_str_ok(p -> 'generalNote', 0, 2000) THEN RETURN 'note'; END IF;
    IF btrim(p ->> 'generalNote') <> '' THEN v_entered := true; END IF;
  END IF;
  IF p ? 'photoConsent' AND public.app_ward_jt(p -> 'photoConsent') <> 'boolean' THEN RETURN 'photo consent'; END IF;

  -- Photos
  IF p ? 'photos' THEN
    IF public.app_ward_jt(p -> 'photos') <> 'array' THEN RETURN 'photos'; END IF;
    IF jsonb_array_length(p -> 'photos') > 4 THEN RETURN 'photos'; END IF;
    IF jsonb_array_length(p -> 'photos') > 0 AND (p -> 'photoConsent') IS DISTINCT FROM 'true'::jsonb THEN RETURN 'photo consent'; END IF;
    FOR x IN SELECT jsonb_array_elements(p -> 'photos') LOOP
      IF public.app_ward_jt(x) <> 'object' THEN RETURN 'photo'; END IF;
      IF coalesce(x ->> 'mime', '') NOT IN ('image/jpeg', 'image/png', 'image/webp') THEN RETURN 'photo type'; END IF;
      IF public.app_ward_jt(x -> 'data') <> 'string' THEN RETURN 'photo data'; END IF;
      IF length(x ->> 'data') > 620000 OR (x ->> 'data') !~ '^[A-Za-z0-9+/]+={0,2}$' THEN RETURN 'photo data'; END IF;
      IF x ? 'caption' AND NOT public.app_ward_str_ok(x -> 'caption', 0, 200) THEN RETURN 'photo caption'; END IF;
      IF x ? 'woundId' AND public.app_ward_jt(x -> 'woundId') NOT IN ('string', 'null') THEN RETURN 'photo wound'; END IF;
      IF x ? 'width' AND public.app_ward_jt(x -> 'width') <> 'number' THEN RETURN 'photo width'; END IF;
      IF x ? 'height' AND public.app_ward_jt(x -> 'height') <> 'number' THEN RETURN 'photo height'; END IF;
      v_total := v_total + length(x ->> 'data');
      v_entered := true;
    END LOOP;
    IF v_total > 2000000 THEN RETURN 'photos too large'; END IF;
  END IF;

  IF NOT v_entered THEN RETURN 'nothing entered'; END IF;
  RETURN NULL;
END;
$$;

-- ── The three functions anonymous reviewers may call ────────────────────────
-- Unknown, expired and revoked links all answer the same way.

CREATE OR REPLACE FUNCTION public.app_ward_share_status(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s public.ward_round_shares%ROWTYPE;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', true);
  END IF;
  SELECT * INTO s FROM public.ward_round_shares
   WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  IF NOT FOUND OR s.revoked_at IS NOT NULL OR s.expires_at <= now() THEN
    RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', true);
  END IF;
  RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', false);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_ward_share_open(p_token TEXT, p_pin TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s public.ward_round_shares%ROWTYPE;
  c RECORD;
  v_err JSONB;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_ward_share_client();
  SELECT * INTO s FROM public.ward_round_shares
   WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  v_err := public.app_ward_share_gate(s, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;

  UPDATE public.ward_round_shares
     SET access_count = access_count + 1, last_accessed_at = now(), failed_pin_attempts = 0, locked_until = NULL
   WHERE id = s.id;
  IF s.submitted_at IS NOT NULL THEN
    INSERT INTO public.ward_round_share_access_log (share_id, ok, reason, ip, user_agent)
    VALUES (s.id, false, 'already_submitted', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'submitted', 'submitted_at', s.submitted_at);
  END IF;
  INSERT INTO public.ward_round_share_access_log (share_id, ok, reason, ip, user_agent)
  VALUES (s.id, true, 'opened', c.ip, c.user_agent);

  RETURN jsonb_build_object(
    'ok', true,
    'share', jsonb_build_object(
      'patient_name', s.patient_name,
      'shared_by', s.created_by_name,
      'invitee_name', s.invitee_name,
      'created_at', s.created_at,
      'expires_at', s.expires_at,
      'snapshot_at', s.snapshot_at),
    'snapshot', s.snapshot);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_ward_share_submit(p_token TEXT, p_pin TEXT, p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s public.ward_round_shares%ROWTYPE;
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
  SELECT * INTO c FROM public.app_ward_share_client();
  SELECT * INTO s FROM public.ward_round_shares
   WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  v_err := public.app_ward_share_gate(s, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;

  IF s.submitted_at IS NOT NULL THEN
    INSERT INTO public.ward_round_share_access_log (share_id, ok, reason, ip, user_agent)
    VALUES (s.id, false, 'already_submitted', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'submitted', 'submitted_at', s.submitted_at);
  END IF;

  v_problem := public.app_ward_share_payload_problem(p_payload);
  IF v_problem IS NOT NULL THEN
    UPDATE public.ward_round_shares SET failed_pin_attempts = 0 WHERE id = s.id;
    INSERT INTO public.ward_round_share_access_log (share_id, ok, reason, ip, user_agent)
    VALUES (s.id, false, 'bad_payload', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
  END IF;

  v_photos := coalesce(p_payload -> 'photos', '[]'::jsonb);
  INSERT INTO public.ward_round_submissions (
    id, share_id, patient_id, hospital_id, admission_id, round_day,
    reviewer_name, reviewer_role, reviewer_phone, reviewer_device, ip, user_agent,
    submitted_at, payload, photo_count, status)
  VALUES (
    v_id, s.id, s.patient_id, s.hospital_id, s.admission_id, s.round_day,
    btrim(p_payload -> 'reviewer' ->> 'name'), p_payload -> 'reviewer' ->> 'role', btrim(p_payload -> 'reviewer' ->> 'phone'),
    left(p_payload -> 'reviewer' ->> 'device', 300), c.ip, c.user_agent,
    v_now, p_payload - 'photos', jsonb_array_length(v_photos), 'pending');

  FOR x IN SELECT jsonb_array_elements(v_photos) LOOP
    INSERT INTO public.ward_round_submission_photos (submission_id, seq, mime, data, width, height, caption, wound_id)
    VALUES (v_id, i, x ->> 'mime', x ->> 'data',
            CASE WHEN jsonb_typeof(x -> 'width') = 'number' THEN least((x ->> 'width')::numeric, 10000)::integer END,
            CASE WHEN jsonb_typeof(x -> 'height') = 'number' THEN least((x ->> 'height')::numeric, 10000)::integer END,
            left(x ->> 'caption', 200), left(x ->> 'woundId', 80));
    i := i + 1;
  END LOOP;

  UPDATE public.ward_round_shares
     SET submitted_at = v_now, submission_id = v_id, failed_pin_attempts = 0, locked_until = NULL
   WHERE id = s.id;
  INSERT INTO public.ward_round_share_access_log (share_id, ok, reason, ip, user_agent)
  VALUES (s.id, true, 'submitted', c.ip, c.user_agent);

  RETURN jsonb_build_object('ok', true, 'submission_id', v_id, 'submitted_at', v_now);
END;
$$;

REVOKE ALL ON FUNCTION public.app_ward_shares_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_ward_submissions_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_ward_share_client() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_ward_share_gate(public.ward_round_shares, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_ward_share_payload_problem(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_ward_jt(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_ward_str_ok(JSONB, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_ward_share_status(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_ward_share_open(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_ward_share_submit(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_ward_share_status(TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_ward_share_open(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_ward_share_submit(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;

COMMENT ON TABLE public.ward_round_shares IS
  'Shared ward-round review links: one patient, today only (until local midnight), PIN required, one submission. Opened by anon only through app_ward_share_open() / app_ward_share_submit(); see supabase/migrations/20261130130000_ward_round_shares.sql.';
COMMENT ON TABLE public.ward_round_submissions IS 'A shared ward-round review, pending until the owner approves (applied on their device) or rejects it.';
COMMENT ON TABLE public.ward_round_submission_photos IS 'Photos of a shared ward-round review (compressed, base64), at most 4.';
COMMENT ON TABLE public.ward_round_share_access_log IS 'Every open / submit attempt on a shared ward-round link (written only by the app_ward_share_* functions).';

NOTIFY pgrst, 'reload schema';
