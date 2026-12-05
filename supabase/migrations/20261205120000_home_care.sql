-- ============================================================================
-- Home care: enrolments, and the PIN-protected public links sent to each team
-- member (their duty, the patient, their fee) and to the patient or a
-- relative (the plan, the fees and the agreement, signed on the page).
--
-- New tables (classified in supabase/manual/20261020100000_hospital_scoping.sql):
--   home_care_enrolments         one patient's home-care enrolment (Dexie
--                                homeCareEnrolments, src/domains/home-care):
--                                the team, address, schedule, management plan,
--                                diet link, fees, payments, the patient link,
--                                the accepted signed agreement and the status
--                                history, as JSONB. Synced like the other
--                                clinical tables. Class 'patient'.
--   home_care_shares             one public link: token hash, PIN hash, the
--                                frozen snapshot (what the page shows) and its
--                                SHA-256, counters and lock-out. Class 'patient'.
--   home_care_share_access_log   every open / submit attempt. Class 'parent'.
--   home_care_submissions        what came back through a link: a team
--                                member's answer and fee, or the patient's
--                                signature; PENDING until the coordinator
--                                accepts it into the plan. Class 'patient'.
--
-- LINKS (same design as 20261130130000_ward_round_shares.sql)
--   anon: NO table access. Three SECURITY DEFINER functions only:
--     app_home_care_link_status(p_token)                  -> { needs_pin, expired_or_invalid }
--     app_home_care_link_open(p_token, p_pin)             -> the snapshot (+ the submission once sent), or a reason
--     app_home_care_link_submit(p_token, p_pin, p_payload) -> { ok, submission_id } or a reason
--   The raw token exists only in the link; the database keeps its sha256. The
--   PIN (4 digits, mandatory) is kept as sha256(salt || ':' || pin). Five wrong
--   PINs lock the link for 15 minutes; fifteen in all revoke it. A link lasts
--   what the sender chose, clamped here to between 1 hour and 31 days (14 days
--   when not given). ONE live link per invitee: a new link for the same
--   enrolment and recipient revokes the earlier one ('replaced'). One
--   submission per link (row lock + UNIQUE (share_id)). After submitting, the
--   link (with the PIN) shows the read-only signed copy / the answer sent.
--   The submit function validates the payload against the link's own snapshot
--   (required confirmations, clause ids, agreement version, content SHA-256).
--
-- COMMENCEMENT GUARD
--   An enrolment may become 'active' only when its agreement is an ACCEPTED
--   patient submission for this enrolment and the payments recorded (not
--   voided) cover required_upfront (> 0). The app enforces the same rule
--   (src/domains/home-care/lifecycle.ts); this keeps it true server-side.
--
-- ACCESS
--   authenticated members: enrolments read / add / update (no delete);
--   links create / list / revoke; access log read; submissions read and
--   decide. Members-only now, hospital-scoped when scoping is on. Column
--   privileges keep token hash, PIN hash, salt and snapshot unreadable through
--   the API. No client inserts a submission or deletes anything here.
--
-- Additive and idempotent: safe to run and to re-run. Run by hand in the
-- Supabase SQL editor. No pgcrypto: hashing uses the built-in sha256().
-- ============================================================================

-- ── Enrolments ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.home_care_enrolments (
  id                 TEXT PRIMARY KEY,
  patient_id         TEXT NOT NULL,
  hospital_id        TEXT,
  status             TEXT NOT NULL DEFAULT 'draft',
  coordinator_id     TEXT,
  coordinator_name   TEXT,
  coordinator_phone  TEXT,
  team               JSONB NOT NULL DEFAULT '[]'::jsonb,
  address            JSONB NOT NULL DEFAULT '{}'::jsonb,
  schedule           JSONB NOT NULL DEFAULT '{}'::jsonb,
  plan               JSONB NOT NULL DEFAULT '{}'::jsonb,
  diet               JSONB NOT NULL DEFAULT '{}'::jsonb,
  fees               JSONB NOT NULL DEFAULT '{}'::jsonb,
  payments           JSONB NOT NULL DEFAULT '[]'::jsonb,
  required_upfront   NUMERIC,
  paid_total         NUMERIC,
  patient_link       JSONB,
  agreement          JSONB,
  history            JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes              TEXT,
  activated_at       TIMESTAMPTZ,
  completed_at       TIMESTAMPTZ,
  withdrawn_at       TIMESTAMPTZ,
  withdrawn_reason   TEXT,
  created_by         TEXT NOT NULL,
  created_by_name    TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT home_care_enrolments_status_chk CHECK (status IN ('draft', 'team_invited', 'fees_received', 'plan_sent', 'signed', 'paid', 'active', 'completed', 'withdrawn')),
  CONSTRAINT home_care_enrolments_json_chk CHECK (
    jsonb_typeof(team) = 'array' AND jsonb_typeof(payments) = 'array' AND jsonb_typeof(history) = 'array'
    AND jsonb_typeof(address) = 'object' AND jsonb_typeof(schedule) = 'object' AND jsonb_typeof(plan) = 'object'
    AND jsonb_typeof(diet) = 'object' AND jsonb_typeof(fees) = 'object'),
  CONSTRAINT home_care_enrolments_team_chk CHECK (jsonb_array_length(team) <= 40),
  CONSTRAINT home_care_enrolments_agreement_chk CHECK (agreement IS NULL OR jsonb_typeof(agreement) IN ('object', 'null')),
  CONSTRAINT home_care_enrolments_size_chk CHECK (octet_length(plan::text) <= 300000 AND octet_length(coalesce(agreement, 'null'::jsonb)::text) <= 600000),
  CONSTRAINT home_care_enrolments_withdrawn_chk CHECK (status <> 'withdrawn' OR length(btrim(coalesce(withdrawn_reason, ''))) > 0)
);
CREATE INDEX IF NOT EXISTS idx_home_care_enrolments_patient ON public.home_care_enrolments (patient_id);
CREATE INDEX IF NOT EXISTS idx_home_care_enrolments_status ON public.home_care_enrolments (status);
CREATE INDEX IF NOT EXISTS idx_home_care_enrolments_updated ON public.home_care_enrolments (updated_at);

-- ── Links ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.home_care_shares (
  id                   TEXT PRIMARY KEY,
  token_hash           TEXT NOT NULL,
  pin_hash             TEXT NOT NULL,
  pin_salt             TEXT NOT NULL,
  enrolment_id         TEXT NOT NULL,
  patient_id           TEXT NOT NULL,
  hospital_id          TEXT,
  kind                 TEXT NOT NULL,                 -- 'member' | 'patient'
  recipient_key        TEXT NOT NULL,                 -- the team member's id, or 'patient'
  recipient_name       TEXT,
  recipient_phone      TEXT,
  patient_name         TEXT,
  created_by           TEXT NOT NULL,
  created_by_name      TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at           TIMESTAMPTZ NOT NULL,
  revoked_at           TIMESTAMPTZ,
  revoked_by           TEXT,
  revoked_reason       TEXT,                          -- 'revoked' | 'replaced' | 'pin_failures'
  snapshot             JSONB NOT NULL,
  snapshot_at          TIMESTAMPTZ,
  content_hash         TEXT NOT NULL,                 -- sha256 of the snapshot's document (computed by the app)
  access_count         INTEGER NOT NULL DEFAULT 0,
  last_accessed_at     TIMESTAMPTZ,
  failed_pin_attempts  INTEGER NOT NULL DEFAULT 0,
  pin_failures_total   INTEGER NOT NULL DEFAULT 0,
  locked_until         TIMESTAMPTZ,
  submitted_at         TIMESTAMPTZ,
  submission_id        TEXT,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT home_care_shares_token_hash_key UNIQUE (token_hash),
  CONSTRAINT home_care_shares_token_hash_chk CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT home_care_shares_pin_chk CHECK (pin_hash ~ '^[0-9a-f]{64}$' AND pin_salt ~ '^[0-9a-f]{16,64}$'),
  CONSTRAINT home_care_shares_kind_chk CHECK (kind IN ('member', 'patient') AND (kind <> 'patient' OR recipient_key = 'patient')),
  CONSTRAINT home_care_shares_key_chk CHECK (length(recipient_key) BETWEEN 1 AND 80),
  CONSTRAINT home_care_shares_hash_chk CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT home_care_shares_expiry_chk CHECK (expires_at > created_at),
  CONSTRAINT home_care_shares_snapshot_chk CHECK (jsonb_typeof(snapshot) = 'object' AND octet_length(snapshot::text) <= 600000),
  CONSTRAINT home_care_shares_counts_chk CHECK (access_count >= 0 AND failed_pin_attempts >= 0 AND pin_failures_total >= 0)
);
CREATE INDEX IF NOT EXISTS idx_home_care_shares_enrolment ON public.home_care_shares (enrolment_id, recipient_key, created_at);
CREATE INDEX IF NOT EXISTS idx_home_care_shares_patient ON public.home_care_shares (patient_id);

CREATE TABLE IF NOT EXISTS public.home_care_share_access_log (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  share_id    TEXT NOT NULL REFERENCES public.home_care_shares (id) ON DELETE CASCADE,
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  ok          BOOLEAN NOT NULL,
  reason      TEXT NOT NULL,                          -- opened | viewed_submitted | submitted | wrong_pin | pin_required | locked | expired | revoked | already_submitted | bad_payload
  ip          TEXT,
  user_agent  TEXT
);
CREATE INDEX IF NOT EXISTS idx_home_care_share_access_log_share ON public.home_care_share_access_log (share_id, at);

CREATE TABLE IF NOT EXISTS public.home_care_submissions (
  id               TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  share_id         TEXT NOT NULL REFERENCES public.home_care_shares (id) ON DELETE CASCADE,
  enrolment_id     TEXT NOT NULL,
  patient_id       TEXT NOT NULL,
  hospital_id      TEXT,
  kind             TEXT NOT NULL,
  recipient_key    TEXT NOT NULL,
  submitter_name   TEXT NOT NULL,
  submitter_phone  TEXT,
  content_hash     TEXT NOT NULL,                     -- the link's content hash the submission answered
  ip               TEXT,
  user_agent       TEXT,
  submitted_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  payload          JSONB NOT NULL,
  status           TEXT NOT NULL DEFAULT 'pending',
  decided_at       TIMESTAMPTZ,
  decided_by       TEXT,
  decided_by_name  TEXT,
  decision_note    TEXT,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT home_care_submissions_share_key UNIQUE (share_id),
  CONSTRAINT home_care_submissions_kind_chk CHECK (kind IN ('member', 'patient')),
  CONSTRAINT home_care_submissions_status_chk CHECK (status IN ('pending', 'accepted', 'rejected')),
  CONSTRAINT home_care_submissions_payload_chk CHECK (jsonb_typeof(payload) = 'object' AND octet_length(payload::text) <= 450000)
);
CREATE INDEX IF NOT EXISTS idx_home_care_submissions_enrolment ON public.home_care_submissions (enrolment_id, submitted_at);
CREATE INDEX IF NOT EXISTS idx_home_care_submissions_status ON public.home_care_submissions (status, submitted_at);

-- ── Server-side rules ───────────────────────────────────────────────────────

-- Enrolments: updated_at filled when a writer left it out (sync compares the
-- device's value, so it is never overridden); commencement is guarded.
CREATE OR REPLACE FUNCTION public.app_home_care_enrolments_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_paid NUMERIC;
BEGIN
  IF NEW.updated_at IS NULL THEN
    NEW.updated_at := now();
  END IF;
  IF NEW.status = 'active' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'active') THEN
    IF NEW.agreement IS NULL OR jsonb_typeof(NEW.agreement) <> 'object'
       OR coalesce(NEW.agreement ->> 'contentHash', '') !~ '^[0-9a-f]{64}$'
       OR NOT EXISTS (
         SELECT 1 FROM public.home_care_submissions s
          WHERE s.id = NEW.agreement ->> 'submissionId'
            AND s.enrolment_id = NEW.id
            AND s.kind = 'patient'
            AND s.status = 'accepted') THEN
      RAISE EXCEPTION 'Home care cannot start before the patient (or a relative) has signed the agreement and it has been accepted.' USING ERRCODE = '22023';
    END IF;
    SELECT coalesce(sum(CASE WHEN jsonb_typeof(p -> 'amount') = 'number' AND (p ->> 'voidedAt') IS NULL
                             THEN greatest((p ->> 'amount')::numeric, 0) ELSE 0 END), 0)
      INTO v_paid
      FROM jsonb_array_elements(NEW.payments) p;
    IF coalesce(NEW.required_upfront, 0) <= 0 OR v_paid < NEW.required_upfront THEN
      RAISE EXCEPTION 'Home care cannot start before the up-front payment is recorded in full.' USING ERRCODE = '22023';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS app_home_care_enrolments_guard ON public.home_care_enrolments;
CREATE TRIGGER app_home_care_enrolments_guard
  BEFORE INSERT OR UPDATE ON public.home_care_enrolments
  FOR EACH ROW EXECUTE FUNCTION public.app_home_care_enrolments_guard();

-- Links: credited to the signed-in member, start clean, expiry clamped, one
-- live link per invitee. Once revoked it stays revoked; the snapshot never changes.
CREATE OR REPLACE FUNCTION public.app_home_care_shares_guard()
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
    IF NEW.expires_at IS NULL OR NEW.expires_at < now() + interval '1 hour' THEN
      NEW.expires_at := now() + interval '14 days';
    ELSIF NEW.expires_at > now() + interval '31 days' THEN
      NEW.expires_at := now() + interval '31 days';
    END IF;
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
    IF NEW.snapshot_at IS NULL OR NEW.snapshot_at > now() + interval '10 minutes' THEN
      NEW.snapshot_at := now();
    END IF;
    -- One live link per invitee: the earlier one stops working.
    UPDATE public.home_care_shares
       SET revoked_at = now(), revoked_reason = 'replaced'
     WHERE enrolment_id = NEW.enrolment_id
       AND recipient_key = NEW.recipient_key
       AND revoked_at IS NULL
       AND id <> NEW.id;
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
  IF OLD.submitted_at IS NOT NULL THEN
    NEW.submitted_at := OLD.submitted_at;
    NEW.submission_id := OLD.submission_id;
  END IF;
  NEW.token_hash := OLD.token_hash;
  NEW.pin_hash := OLD.pin_hash;
  NEW.pin_salt := OLD.pin_salt;
  NEW.enrolment_id := OLD.enrolment_id;
  NEW.patient_id := OLD.patient_id;
  NEW.kind := OLD.kind;
  NEW.recipient_key := OLD.recipient_key;
  NEW.created_at := OLD.created_at;
  NEW.created_by := OLD.created_by;
  NEW.expires_at := OLD.expires_at;
  NEW.snapshot := OLD.snapshot;
  NEW.snapshot_at := OLD.snapshot_at;
  NEW.content_hash := OLD.content_hash;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS app_home_care_shares_guard ON public.home_care_shares;
CREATE TRIGGER app_home_care_shares_guard
  BEFORE INSERT OR UPDATE ON public.home_care_shares
  FOR EACH ROW EXECUTE FUNCTION public.app_home_care_shares_guard();

-- A submission is decided once: pending -> accepted | rejected (a rejection
-- needs a reason). What was sent never changes.
CREATE OR REPLACE FUNCTION public.app_home_care_submissions_guard()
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
    RAISE EXCEPTION 'This home-care response has already been decided.' USING ERRCODE = '22023';
  END IF;
  IF NEW.status NOT IN ('pending', 'accepted', 'rejected') THEN
    RAISE EXCEPTION 'Unknown status.' USING ERRCODE = '22023';
  END IF;
  IF NEW.status = 'rejected' AND coalesce(btrim(NEW.decision_note), '') = '' THEN
    RAISE EXCEPTION 'Give a reason for rejecting the response.' USING ERRCODE = '22023';
  END IF;
  IF NEW.status <> 'pending' THEN
    NEW.decided_at := now();
    NEW.decided_by := coalesce(v_me, NEW.decided_by);
  ELSE
    NEW.decided_at := NULL;
    NEW.decided_by := NULL;
  END IF;
  NEW.share_id := OLD.share_id;
  NEW.enrolment_id := OLD.enrolment_id;
  NEW.patient_id := OLD.patient_id;
  NEW.hospital_id := OLD.hospital_id;
  NEW.kind := OLD.kind;
  NEW.recipient_key := OLD.recipient_key;
  NEW.submitter_name := OLD.submitter_name;
  NEW.submitter_phone := OLD.submitter_phone;
  NEW.content_hash := OLD.content_hash;
  NEW.ip := OLD.ip;
  NEW.user_agent := OLD.user_agent;
  NEW.submitted_at := OLD.submitted_at;
  NEW.payload := OLD.payload;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS app_home_care_submissions_guard ON public.home_care_submissions;
CREATE TRIGGER app_home_care_submissions_guard
  BEFORE UPDATE ON public.home_care_submissions
  FOR EACH ROW EXECUTE FUNCTION public.app_home_care_submissions_guard();

-- ── Privileges ──────────────────────────────────────────────────────────────
REVOKE ALL ON public.home_care_enrolments FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.home_care_enrolments TO authenticated;
GRANT ALL ON public.home_care_enrolments TO service_role;

REVOKE ALL ON public.home_care_shares FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.home_care_share_access_log FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.home_care_submissions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.home_care_shares, public.home_care_share_access_log, public.home_care_submissions TO service_role;

-- Never readable from the API: token_hash, pin_hash, pin_salt, the snapshot.
GRANT SELECT (id, enrolment_id, patient_id, hospital_id, kind, recipient_key, recipient_name, recipient_phone,
              patient_name, created_by, created_by_name, created_at, expires_at, revoked_at, revoked_by, revoked_reason,
              snapshot_at, content_hash, access_count, last_accessed_at, failed_pin_attempts, pin_failures_total,
              locked_until, submitted_at, submission_id, updated_at)
  ON public.home_care_shares TO authenticated;
GRANT INSERT (id, token_hash, pin_hash, pin_salt, enrolment_id, patient_id, hospital_id, kind, recipient_key,
              recipient_name, recipient_phone, patient_name, created_by, created_by_name, expires_at, snapshot,
              snapshot_at, content_hash)
  ON public.home_care_shares TO authenticated;
GRANT UPDATE (revoked_at, revoked_by, revoked_reason) ON public.home_care_shares TO authenticated;

GRANT SELECT ON public.home_care_share_access_log TO authenticated;
GRANT SELECT ON public.home_care_submissions TO authenticated;
GRANT UPDATE (status, decided_by, decided_by_name, decision_note) ON public.home_care_submissions TO authenticated;

-- ── Row level security ──────────────────────────────────────────────────────
DO $$
DECLARE
  scoped BOOLEAN := false;
  expr TEXT := 'public.app_can_access_patient(patient_id::text, hospital_id::text)';
  log_child TEXT := 'public.is_app_member() AND EXISTS (SELECT 1 FROM public.home_care_shares s WHERE s.id = share_id)';
  t TEXT;
BEGIN
  IF to_regclass('app_private.access_policy_state') IS NOT NULL
     AND to_regprocedure('public.app_can_access_patient(text,text)') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM app_private.access_policy_state WHERE hospital_scoped IS TRUE)'
      INTO scoped;
  END IF;

  FOREACH t IN ARRAY ARRAY['home_care_enrolments', 'home_care_shares', 'home_care_submissions'] LOOP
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

  EXECUTE 'ALTER TABLE public.home_care_share_access_log ENABLE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS app_members_all ON public.home_care_share_access_log';
  EXECUTE 'DROP POLICY IF EXISTS app_scoped_all ON public.home_care_share_access_log';
  IF scoped THEN
    EXECUTE format('CREATE POLICY app_scoped_all ON public.home_care_share_access_log FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', log_child, log_child);
  ELSE
    EXECUTE 'CREATE POLICY app_members_all ON public.home_care_share_access_log FOR ALL TO authenticated '
            'USING (public.is_app_member()) WITH CHECK (public.is_app_member())';
  END IF;

  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('home_care_enrolments',        'patient', 'patient_id', 'hospital_id', NULL,       NULL),
        ('home_care_shares',            'patient', 'patient_id', 'hospital_id', NULL,       NULL),
        ('home_care_share_access_log',  'parent',  NULL,         NULL,          'share_id', 'home_care_shares'),
        ('home_care_submissions',       'patient', 'patient_id', 'hospital_id', NULL,       NULL)
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- Part of the clinical record: no client deletes an enrolment, a link, a
-- submission or a log row; only the SECURITY DEFINER functions write
-- submissions and the log.
DROP POLICY IF EXISTS app_home_care_enrolments_no_delete ON public.home_care_enrolments;
CREATE POLICY app_home_care_enrolments_no_delete ON public.home_care_enrolments AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_home_care_shares_no_delete ON public.home_care_shares;
CREATE POLICY app_home_care_shares_no_delete ON public.home_care_shares AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_home_care_submissions_no_insert ON public.home_care_submissions;
CREATE POLICY app_home_care_submissions_no_insert ON public.home_care_submissions AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (false);
DROP POLICY IF EXISTS app_home_care_submissions_no_delete ON public.home_care_submissions;
CREATE POLICY app_home_care_submissions_no_delete ON public.home_care_submissions AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_home_care_log_no_insert ON public.home_care_share_access_log;
CREATE POLICY app_home_care_log_no_insert ON public.home_care_share_access_log AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (false);
DROP POLICY IF EXISTS app_home_care_log_no_update ON public.home_care_share_access_log;
CREATE POLICY app_home_care_log_no_update ON public.home_care_share_access_log AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_home_care_log_no_delete ON public.home_care_share_access_log;
CREATE POLICY app_home_care_log_no_delete ON public.home_care_share_access_log AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

-- ── Internal helpers (not callable by anon or members) ──────────────────────

CREATE OR REPLACE FUNCTION public.app_home_care_client()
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
CREATE OR REPLACE FUNCTION public.app_home_care_link_gate(s public.home_care_shares, p_pin TEXT, p_ip TEXT, p_ua TEXT)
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
    INSERT INTO public.home_care_share_access_log (share_id, ok, reason, ip, user_agent)
    VALUES (s.id, false, CASE WHEN s.revoked_at IS NOT NULL THEN 'revoked' ELSE 'expired' END, p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  IF s.locked_until IS NOT NULL AND s.locked_until > now() THEN
    INSERT INTO public.home_care_share_access_log (share_id, ok, reason, ip, user_agent)
    VALUES (s.id, false, 'locked', p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'locked', 'locked_until', s.locked_until);
  END IF;
  IF p_pin IS NULL OR btrim(p_pin) = '' THEN
    INSERT INTO public.home_care_share_access_log (share_id, ok, reason, ip, user_agent)
    VALUES (s.id, false, 'pin_required', p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'pin_required');
  END IF;
  IF btrim(p_pin) ~ '^[0-9]{4}$'
     AND encode(sha256(convert_to(s.pin_salt || ':' || btrim(p_pin), 'UTF8')), 'hex') = s.pin_hash THEN
    RETURN NULL;
  END IF;

  v_fail := s.failed_pin_attempts + 1;
  v_total := s.pin_failures_total + 1;
  INSERT INTO public.home_care_share_access_log (share_id, ok, reason, ip, user_agent)
  VALUES (s.id, false, 'wrong_pin', p_ip, p_ua);
  IF v_total >= c_max_total THEN
    UPDATE public.home_care_shares
       SET failed_pin_attempts = 0, pin_failures_total = v_total, locked_until = NULL,
           revoked_at = now(), revoked_reason = 'pin_failures'
     WHERE id = s.id;
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  ELSIF v_fail >= c_max_consecutive THEN
    UPDATE public.home_care_shares
       SET failed_pin_attempts = 0, pin_failures_total = v_total, locked_until = now() + c_lock
     WHERE id = s.id;
    RETURN jsonb_build_object('ok', false, 'error', 'locked', 'locked_until', now() + c_lock);
  END IF;
  UPDATE public.home_care_shares
     SET failed_pin_attempts = v_fail, pin_failures_total = v_total
   WHERE id = s.id;
  RETURN jsonb_build_object('ok', false, 'error', 'wrong_pin', 'attempts_left', c_max_consecutive - v_fail);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_home_care_jt(j JSONB)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$ SELECT coalesce(jsonb_typeof(j), 'missing') $$;

-- A JSON string of p_min..p_max characters (p_min counted after trimming).
CREATE OR REPLACE FUNCTION public.app_home_care_str_ok(j JSONB, p_min INTEGER, p_max INTEGER)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$ SELECT CASE WHEN coalesce(jsonb_typeof(j), 'missing') <> 'string' THEN false
                  ELSE length(btrim(j #>> '{}')) >= p_min AND length(j #>> '{}') <= p_max END $$;

-- An absent key, or a string of at most p_max characters.
CREATE OR REPLACE FUNCTION public.app_home_care_opt_str(j JSONB, p_max INTEGER)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$ SELECT j IS NULL OR (jsonb_typeof(j) = 'string' AND length(j #>> '{}') <= p_max) $$;

CREATE OR REPLACE FUNCTION public.app_home_care_phone_ok(j JSONB)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$ SELECT coalesce(jsonb_typeof(j), 'missing') = 'string'
             AND btrim(j #>> '{}') ~ '^[0-9+() .-]{7,24}$'
             AND length(regexp_replace(j #>> '{}', '[^0-9]', '', 'g')) >= 7 $$;

-- What is wrong with a submission, or NULL. Mirrors
-- src/domains/home-care/validate.ts, checked against the link's own snapshot.
CREATE OR REPLACE FUNCTION public.app_home_care_payload_problem(s public.home_care_shares, p JSONB)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  k TEXT;
  x JSONB;
  r JSONB;
  doc JSONB := s.snapshot -> 'document';
  n NUMERIC;
BEGIN
  IF public.app_home_care_jt(p) <> 'object' THEN RETURN 'not an object'; END IF;
  IF octet_length(p::text) > 440000 THEN RETURN 'too large'; END IF;
  IF coalesce(p ->> 'kind', '') <> s.kind THEN RETURN 'kind'; END IF;
  IF p ? 'device' AND NOT public.app_home_care_opt_str(p -> 'device', 300) THEN RETURN 'device'; END IF;
  IF public.app_home_care_jt(p -> 'v') NOT IN ('number', 'missing') THEN RETURN 'version'; END IF;

  IF s.kind = 'member' THEN
    FOR k IN SELECT jsonb_object_keys(p) LOOP
      IF k NOT IN ('v', 'kind', 'decision', 'name', 'phone', 'registrationBody', 'registrationNumber', 'feePerVisit',
                   'availability', 'notes', 'declineReason', 'confirmations', 'device') THEN
        RETURN 'unknown field ' || left(k, 40);
      END IF;
    END LOOP;
    IF coalesce(p ->> 'decision', '') NOT IN ('accept', 'decline') THEN RETURN 'decision'; END IF;
    IF NOT public.app_home_care_str_ok(p -> 'name', 2, 120) THEN RETURN 'name'; END IF;
    IF NOT public.app_home_care_phone_ok(p -> 'phone') THEN RETURN 'phone'; END IF;
    IF NOT public.app_home_care_opt_str(p -> 'registrationBody', 60) THEN RETURN 'registration body'; END IF;
    IF NOT public.app_home_care_opt_str(p -> 'registrationNumber', 60) THEN RETURN 'registration number'; END IF;
    IF NOT public.app_home_care_opt_str(p -> 'availability', 500) THEN RETURN 'availability'; END IF;
    IF NOT public.app_home_care_opt_str(p -> 'notes', 1000) THEN RETURN 'notes'; END IF;
    IF NOT public.app_home_care_opt_str(p -> 'declineReason', 300) THEN RETURN 'decline reason'; END IF;
    IF public.app_home_care_jt(p -> 'confirmations') <> 'array' THEN RETURN 'confirmations'; END IF;
    IF jsonb_array_length(p -> 'confirmations') > 20 THEN RETURN 'confirmations'; END IF;
    FOR x IN SELECT jsonb_array_elements(p -> 'confirmations') LOOP
      IF NOT public.app_home_care_str_ok(x, 1, 40) THEN RETURN 'confirmations'; END IF;
    END LOOP;
    IF p ->> 'decision' = 'accept' THEN
      IF public.app_home_care_jt(p -> 'feePerVisit') <> 'number' THEN RETURN 'fee'; END IF;
      n := (p ->> 'feePerVisit')::numeric;
      IF n < 0 OR n > 10000000 THEN RETURN 'fee'; END IF;
      IF (doc -> 'member' -> 'registrationRequired') = 'true'::jsonb
         AND NOT public.app_home_care_str_ok(p -> 'registrationNumber', 1, 60) THEN
        RETURN 'registration number';
      END IF;
      IF public.app_home_care_jt(doc -> 'confirmations') = 'array' THEN
        FOR r IN SELECT jsonb_array_elements(doc -> 'confirmations') LOOP
          IF NOT ((p -> 'confirmations') ? (r ->> 'id')) THEN RETURN 'confirmations'; END IF;
        END LOOP;
      END IF;
    ELSIF p ? 'feePerVisit' THEN
      RETURN 'fee';
    END IF;
    RETURN NULL;
  END IF;

  -- patient
  FOR k IN SELECT jsonb_object_keys(p) LOOP
    IF k NOT IN ('v', 'kind', 'signer', 'clauses', 'signature', 'agreementVersion', 'contentHash', 'device') THEN
      RETURN 'unknown field ' || left(k, 40);
    END IF;
  END LOOP;
  r := p -> 'signer';
  IF public.app_home_care_jt(r) <> 'object' THEN RETURN 'signer'; END IF;
  FOR k IN SELECT jsonb_object_keys(r) LOOP
    IF k NOT IN ('name', 'capacity', 'relationship', 'reasonPatientNotSigning', 'phone',
                 'parentalResponsibility', 'childAssent', 'patientLacksCapacity', 'capacityConcern') THEN
      RETURN 'unknown signer field ' || left(k, 40);
    END IF;
  END LOOP;
  IF NOT public.app_home_care_str_ok(r -> 'name', 2, 120) OR btrim(r ->> 'name') !~ '\s' THEN RETURN 'signer name'; END IF;
  IF coalesce(r ->> 'capacity', '') NOT IN ('patient', 'parent_guardian', 'relative', 'legal_representative') THEN RETURN 'signer capacity'; END IF;
  -- A child (under 18, from the link's own document) is signed for by a
  -- parent or legal guardian with parental responsibility, never by the
  -- child; the child's assent is recorded from 7 years.
  IF coalesce(doc -> 'patient' ->> 'ageGroup', '') = 'child' THEN
    IF r ->> 'capacity' <> 'parent_guardian' THEN RETURN 'child signer'; END IF;
    IF (r -> 'parentalResponsibility') IS DISTINCT FROM 'true'::jsonb THEN RETURN 'parental responsibility'; END IF;
    IF (doc -> 'patient' -> 'assentExpected') = 'true'::jsonb
       AND coalesce(r ->> 'childAssent', '') NOT IN ('given', 'declined', 'unable') THEN
      RETURN 'assent';
    END IF;
  ELSIF r ->> 'capacity' = 'parent_guardian' THEN
    RETURN 'signer capacity';
  END IF;
  IF r ? 'childAssent' AND coalesce(r ->> 'childAssent', '') NOT IN ('given', 'declined', 'unable') THEN RETURN 'assent'; END IF;
  IF r ? 'parentalResponsibility' AND public.app_home_care_jt(r -> 'parentalResponsibility') <> 'boolean' THEN RETURN 'parental responsibility'; END IF;
  IF r ? 'patientLacksCapacity' AND public.app_home_care_jt(r -> 'patientLacksCapacity') <> 'boolean' THEN RETURN 'capacity question'; END IF;
  IF NOT public.app_home_care_opt_str(r -> 'capacityConcern', 300) THEN RETURN 'capacity concern'; END IF;
  IF r ->> 'capacity' <> 'patient' THEN
    IF NOT public.app_home_care_str_ok(r -> 'relationship', 2, 60) THEN RETURN 'relationship'; END IF;
    IF NOT public.app_home_care_str_ok(r -> 'reasonPatientNotSigning', 3, 300) THEN RETURN 'reason'; END IF;
    -- An adult signed for by someone else: was the patient unable to decide?
    IF coalesce(doc -> 'patient' ->> 'ageGroup', '') <> 'child' THEN
      IF public.app_home_care_jt(r -> 'patientLacksCapacity') <> 'boolean' THEN RETURN 'capacity question'; END IF;
      IF (r -> 'patientLacksCapacity') = 'true'::jsonb AND NOT public.app_home_care_str_ok(r -> 'capacityConcern', 3, 300) THEN
        RETURN 'capacity concern';
      END IF;
    END IF;
  END IF;
  IF r ? 'phone' AND coalesce(r ->> 'phone', '') <> '' AND NOT public.app_home_care_phone_ok(r -> 'phone') THEN RETURN 'signer phone'; END IF;
  IF public.app_home_care_jt(p -> 'clauses') <> 'array' THEN RETURN 'clauses'; END IF;
  IF jsonb_array_length(p -> 'clauses') > 30 THEN RETURN 'clauses'; END IF;
  FOR x IN SELECT jsonb_array_elements(p -> 'clauses') LOOP
    IF NOT public.app_home_care_str_ok(x, 1, 40) THEN RETURN 'clauses'; END IF;
  END LOOP;
  IF public.app_home_care_jt(doc -> 'agreement' -> 'clauses') <> 'array' THEN RETURN 'clauses'; END IF;
  FOR x IN SELECT jsonb_array_elements(doc -> 'agreement' -> 'clauses') LOOP
    IF NOT ((p -> 'clauses') ? (x ->> 'id')) THEN RETURN 'clauses'; END IF;
  END LOOP;
  x := p -> 'signature';
  IF public.app_home_care_jt(x) <> 'object' OR coalesce(x ->> 'mime', '') <> 'image/png'
     OR public.app_home_care_jt(x -> 'data') <> 'string' THEN
    RETURN 'signature';
  END IF;
  IF length(x ->> 'data') < 200 OR length(x ->> 'data') > 400000 OR (x ->> 'data') !~ '^[A-Za-z0-9+/]+={0,2}$' THEN
    RETURN 'signature';
  END IF;
  IF coalesce(p ->> 'agreementVersion', '') IS DISTINCT FROM coalesce(doc -> 'agreement' ->> 'version', '-') THEN RETURN 'version'; END IF;
  IF coalesce(p ->> 'contentHash', '') <> s.content_hash THEN RETURN 'content changed'; END IF;
  RETURN NULL;
END;
$$;

-- ── The three functions anonymous invitees may call ─────────────────────────
-- Unknown, expired and revoked links all answer the same way.

CREATE OR REPLACE FUNCTION public.app_home_care_link_status(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s public.home_care_shares%ROWTYPE;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', true);
  END IF;
  SELECT * INTO s FROM public.home_care_shares
   WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  IF NOT FOUND OR s.revoked_at IS NOT NULL OR s.expires_at <= now() THEN
    RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', true);
  END IF;
  RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', false);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_home_care_link_open(p_token TEXT, p_pin TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s public.home_care_shares%ROWTYPE;
  sub public.home_care_submissions%ROWTYPE;
  c RECORD;
  v_err JSONB;
  v_sub JSONB := NULL;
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

  UPDATE public.home_care_shares
     SET access_count = access_count + 1, last_accessed_at = now(), failed_pin_attempts = 0, locked_until = NULL
   WHERE id = s.id;

  IF s.submitted_at IS NOT NULL THEN
    SELECT * INTO sub FROM public.home_care_submissions WHERE share_id = s.id;
    IF FOUND THEN
      v_sub := jsonb_build_object('submitted_at', sub.submitted_at, 'status', sub.status, 'payload', sub.payload);
    END IF;
  END IF;
  INSERT INTO public.home_care_share_access_log (share_id, ok, reason, ip, user_agent)
  VALUES (s.id, true, CASE WHEN v_sub IS NULL THEN 'opened' ELSE 'viewed_submitted' END, c.ip, c.user_agent);

  RETURN jsonb_build_object(
    'ok', true,
    'share', jsonb_build_object(
      'kind', s.kind,
      'recipient_name', s.recipient_name,
      'shared_by', s.created_by_name,
      'created_at', s.created_at,
      'expires_at', s.expires_at,
      'snapshot_at', s.snapshot_at,
      'content_hash', s.content_hash),
    'snapshot', s.snapshot,
    'submission', v_sub);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_home_care_link_submit(p_token TEXT, p_pin TEXT, p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s public.home_care_shares%ROWTYPE;
  c RECORD;
  v_err JSONB;
  v_problem TEXT;
  v_id TEXT := gen_random_uuid()::text;
  v_now TIMESTAMPTZ := now();
  v_name TEXT;
  v_phone TEXT;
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

  IF s.submitted_at IS NOT NULL THEN
    INSERT INTO public.home_care_share_access_log (share_id, ok, reason, ip, user_agent)
    VALUES (s.id, false, 'already_submitted', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'submitted', 'submitted_at', s.submitted_at);
  END IF;

  v_problem := public.app_home_care_payload_problem(s, p_payload);
  IF v_problem IS NOT NULL THEN
    UPDATE public.home_care_shares SET failed_pin_attempts = 0 WHERE id = s.id;
    INSERT INTO public.home_care_share_access_log (share_id, ok, reason, ip, user_agent)
    VALUES (s.id, false, 'bad_payload', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
  END IF;

  IF s.kind = 'member' THEN
    v_name := btrim(p_payload ->> 'name');
    v_phone := btrim(p_payload ->> 'phone');
  ELSE
    v_name := btrim(p_payload -> 'signer' ->> 'name');
    v_phone := nullif(btrim(coalesce(p_payload -> 'signer' ->> 'phone', '')), '');
  END IF;

  INSERT INTO public.home_care_submissions (
    id, share_id, enrolment_id, patient_id, hospital_id, kind, recipient_key,
    submitter_name, submitter_phone, content_hash, ip, user_agent, submitted_at, payload, status)
  VALUES (
    v_id, s.id, s.enrolment_id, s.patient_id, s.hospital_id, s.kind, s.recipient_key,
    v_name, v_phone, s.content_hash, c.ip, c.user_agent, v_now, p_payload, 'pending');

  UPDATE public.home_care_shares
     SET submitted_at = v_now, submission_id = v_id, failed_pin_attempts = 0, locked_until = NULL
   WHERE id = s.id;
  INSERT INTO public.home_care_share_access_log (share_id, ok, reason, ip, user_agent)
  VALUES (s.id, true, 'submitted', c.ip, c.user_agent);

  RETURN jsonb_build_object('ok', true, 'submission_id', v_id, 'submitted_at', v_now);
END;
$$;

REVOKE ALL ON FUNCTION public.app_home_care_enrolments_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_shares_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_submissions_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_client() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_link_gate(public.home_care_shares, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_payload_problem(public.home_care_shares, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_jt(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_str_ok(JSONB, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_opt_str(JSONB, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_phone_ok(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_link_status(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_link_open(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_link_submit(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_home_care_link_status(TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_home_care_link_open(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_home_care_link_submit(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;

COMMENT ON TABLE public.home_care_enrolments IS 'Home-care enrolments (src/domains/home-care): team, address, schedule, plan, diet, fees, payments, signed agreement. Cannot become active until signed (accepted patient submission) and the up-front payment is recorded.';
COMMENT ON TABLE public.home_care_shares IS 'Public home-care links (team member duty / patient plan and agreement): PIN required, one live link per invitee, one submission. Opened by anon only through app_home_care_link_open() / app_home_care_link_submit(); see supabase/migrations/20261205120000_home_care.sql.';
COMMENT ON TABLE public.home_care_submissions IS 'A team member''s answer and fee, or the patient''s signed agreement, pending until the coordinator accepts or rejects it.';
COMMENT ON TABLE public.home_care_share_access_log IS 'Every open / submit attempt on a home-care link (written only by the app_home_care_link_* functions).';

NOTIFY pgrst, 'reload schema';
