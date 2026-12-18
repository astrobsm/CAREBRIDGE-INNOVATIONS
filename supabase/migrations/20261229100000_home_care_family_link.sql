-- ============================================================================
-- Home care: the family link. The family ticks off the care tasks the plan
-- gives them (turning, diaper care, mouth care...), each with the time; the
-- turns make the turning chart.
--
-- New tables (classified in app_private.hospital_scoping_classes below):
--   home_care_family_links      the family's link for the whole of the care:
--                               token hash, PIN hash, the frozen snapshot (the
--                               family's tasks and their steps, the warning
--                               signs), counters and lock-out. Class 'patient'.
--   home_care_family_link_log   every open / tick attempt. Class 'parent'.
--   home_care_family_ticks      each task the family ticked: which task, when
--                               it was done (the phone's time corrected by the
--                               server clock), who did it, the details (turned
--                               to which side, skin, diaper wet / soiled), a
--                               note, the flags. Class 'patient'.
--
-- FAMILY LINKS (same design as the visit links of 20261206140000)
--   anon: NO table access. Three SECURITY DEFINER functions only:
--     app_home_care_family_link_status(p_token)            -> { needs_pin, expired_or_invalid }
--     app_home_care_family_open(p_token, p_pin)            -> the snapshot + the last 3 days of ticks
--     app_home_care_family_tick(p_token, p_pin, p_payload) -> { ok, tick_id, done_at, flags } or a reason
--   Token kept as sha256; PIN (4 digits) as sha256(salt || ':' || pin). Five
--   wrong PINs lock the link for 15 minutes; fifteen in all revoke it. A link
--   lasts 1 to 120 days. One live family link per enrolment. Each tick carries
--   the phone's own id (clientTickId): re-sending is harmless. At most 80
--   ticks per link per Lagos day. Payload at most 4 kB.
--
-- FLAGS
--   clock        the phone clock is more than 10 minutes from the server's
--   late_entry   ticked more than 6 hours after it was done
--
-- ACCESS
--   members: family links create / list / revoke; the log and the ticks read
--   only. Members-only now, hospital-scoped when scoping is on. Only the
--   SECURITY DEFINER functions write ticks and the log.
--
-- Additive and idempotent: safe to run and to re-run. Run by hand in the
-- Supabase SQL editor AFTER 20261206140000_home_care_visits.sql.
-- ============================================================================

-- ── Family links ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.home_care_family_links (
  id                   TEXT PRIMARY KEY,
  token_hash           TEXT NOT NULL,
  pin_hash             TEXT NOT NULL,
  pin_salt             TEXT NOT NULL,
  enrolment_id         TEXT NOT NULL,
  patient_id           TEXT NOT NULL,
  hospital_id          TEXT,
  family_name          TEXT,
  family_phone         TEXT,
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
  content_hash         TEXT NOT NULL,
  access_count         INTEGER NOT NULL DEFAULT 0,
  last_accessed_at     TIMESTAMPTZ,
  failed_pin_attempts  INTEGER NOT NULL DEFAULT 0,
  pin_failures_total   INTEGER NOT NULL DEFAULT 0,
  locked_until         TIMESTAMPTZ,
  tick_count           INTEGER NOT NULL DEFAULT 0,
  last_tick_at         TIMESTAMPTZ,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT home_care_family_links_token_hash_key UNIQUE (token_hash),
  CONSTRAINT home_care_family_links_token_hash_chk CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT home_care_family_links_pin_chk CHECK (pin_hash ~ '^[0-9a-f]{64}$' AND pin_salt ~ '^[0-9a-f]{16,64}$'),
  CONSTRAINT home_care_family_links_hash_chk CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT home_care_family_links_expiry_chk CHECK (expires_at > created_at),
  CONSTRAINT home_care_family_links_snapshot_chk CHECK (jsonb_typeof(snapshot) = 'object' AND octet_length(snapshot::text) <= 200000),
  CONSTRAINT home_care_family_links_counts_chk CHECK (access_count >= 0 AND failed_pin_attempts >= 0 AND pin_failures_total >= 0 AND tick_count >= 0)
);
CREATE INDEX IF NOT EXISTS idx_home_care_family_links_enrolment ON public.home_care_family_links (enrolment_id, created_at);
CREATE INDEX IF NOT EXISTS idx_home_care_family_links_patient ON public.home_care_family_links (patient_id);

CREATE TABLE IF NOT EXISTS public.home_care_family_link_log (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  link_id     TEXT NOT NULL REFERENCES public.home_care_family_links (id) ON DELETE CASCADE,
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  ok          BOOLEAN NOT NULL,
  reason      TEXT NOT NULL,                          -- opened | ticked | resent | wrong_pin | pin_required | locked | expired | revoked | limit | bad_payload
  ip          TEXT,
  user_agent  TEXT
);
CREATE INDEX IF NOT EXISTS idx_home_care_family_link_log_link ON public.home_care_family_link_log (link_id, at);

-- ── Ticks ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.home_care_family_ticks (
  id                  TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  client_tick_id      TEXT NOT NULL,
  link_id             TEXT NOT NULL REFERENCES public.home_care_family_links (id) ON DELETE RESTRICT,
  enrolment_id        TEXT NOT NULL,
  patient_id          TEXT NOT NULL,
  hospital_id         TEXT,
  task_id             TEXT NOT NULL,
  task_kind           TEXT NOT NULL,
  task_title          TEXT,
  done_at             TIMESTAMPTZ NOT NULL,           -- the phone's time, corrected by the server clock
  device_done_at      TIMESTAMPTZ,
  clock_skew_seconds  INTEGER,
  done_by_name        TEXT NOT NULL,
  details             JSONB,
  note                TEXT,
  flags               TEXT[] NOT NULL DEFAULT '{}',
  ip                  TEXT,
  user_agent          TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT home_care_family_ticks_client_key UNIQUE (link_id, client_tick_id),
  CONSTRAINT home_care_family_ticks_size_chk CHECK (octet_length(coalesce(details, '{}'::jsonb)::text) + octet_length(coalesce(note, '')) <= 4000)
);
CREATE INDEX IF NOT EXISTS idx_home_care_family_ticks_enrolment ON public.home_care_family_ticks (enrolment_id, done_at);
CREATE INDEX IF NOT EXISTS idx_home_care_family_ticks_patient ON public.home_care_family_ticks (patient_id);
CREATE INDEX IF NOT EXISTS idx_home_care_family_ticks_updated ON public.home_care_family_ticks (updated_at);

-- ── Server-side rules ───────────────────────────────────────────────────────

-- Family links: credited to the signed-in member, start clean, expiry clamped
-- (1 day .. 120 days), one live family link per enrolment; once revoked it
-- stays revoked; the snapshot never changes.
CREATE OR REPLACE FUNCTION public.app_home_care_family_links_guard()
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
    IF NEW.expires_at IS NULL OR NEW.expires_at < now() + interval '1 day' THEN
      NEW.expires_at := now() + interval '30 days';
    ELSIF NEW.expires_at > now() + interval '120 days' THEN
      NEW.expires_at := now() + interval '120 days';
    END IF;
    NEW.revoked_at := NULL; NEW.revoked_by := NULL; NEW.revoked_reason := NULL;
    NEW.access_count := 0; NEW.last_accessed_at := NULL;
    NEW.failed_pin_attempts := 0; NEW.pin_failures_total := 0; NEW.locked_until := NULL;
    NEW.tick_count := 0; NEW.last_tick_at := NULL;
    IF NEW.snapshot_at IS NULL OR NEW.snapshot_at > now() + interval '10 minutes' THEN
      NEW.snapshot_at := now();
    END IF;
    UPDATE public.home_care_family_links
       SET revoked_at = now(), revoked_reason = 'replaced'
     WHERE enrolment_id = NEW.enrolment_id AND revoked_at IS NULL AND id <> NEW.id;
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
  NEW.enrolment_id := OLD.enrolment_id; NEW.patient_id := OLD.patient_id;
  NEW.created_at := OLD.created_at; NEW.created_by := OLD.created_by; NEW.expires_at := OLD.expires_at;
  NEW.snapshot := OLD.snapshot; NEW.snapshot_at := OLD.snapshot_at; NEW.content_hash := OLD.content_hash;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS app_home_care_family_links_guard ON public.home_care_family_links;
CREATE TRIGGER app_home_care_family_links_guard
  BEFORE INSERT OR UPDATE ON public.home_care_family_links
  FOR EACH ROW EXECUTE FUNCTION public.app_home_care_family_links_guard();

-- ── Privileges ──────────────────────────────────────────────────────────────
REVOKE ALL ON public.home_care_family_links FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.home_care_family_link_log FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.home_care_family_ticks FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.home_care_family_links, public.home_care_family_link_log, public.home_care_family_ticks TO service_role;

-- Never readable from the API: token_hash, pin_hash, pin_salt, the snapshot.
GRANT SELECT (id, enrolment_id, patient_id, hospital_id, family_name, family_phone, patient_name, created_by, created_by_name,
              created_at, expires_at, revoked_at, revoked_by, revoked_reason, snapshot_at, content_hash, access_count,
              last_accessed_at, pin_failures_total, locked_until, tick_count, last_tick_at, updated_at)
  ON public.home_care_family_links TO authenticated;
GRANT INSERT (id, token_hash, pin_hash, pin_salt, enrolment_id, patient_id, hospital_id, family_name, family_phone,
              patient_name, created_by, created_by_name, expires_at, snapshot, snapshot_at, content_hash)
  ON public.home_care_family_links TO authenticated;
GRANT UPDATE (revoked_at, revoked_by, revoked_reason) ON public.home_care_family_links TO authenticated;
GRANT SELECT ON public.home_care_family_link_log TO authenticated;
GRANT SELECT (id, client_tick_id, link_id, enrolment_id, patient_id, hospital_id, task_id, task_kind, task_title, done_at,
              device_done_at, clock_skew_seconds, done_by_name, details, note, flags, created_at, updated_at)
  ON public.home_care_family_ticks TO authenticated;

-- ── Row level security ──────────────────────────────────────────────────────
DO $$
DECLARE
  scoped BOOLEAN := false;
  expr TEXT := 'public.app_can_access_patient(patient_id::text, hospital_id::text)';
  log_child TEXT := 'public.is_app_member() AND EXISTS (SELECT 1 FROM public.home_care_family_links l WHERE l.id = link_id)';
  t TEXT;
BEGIN
  IF to_regclass('app_private.access_policy_state') IS NOT NULL
     AND to_regprocedure('public.app_can_access_patient(text,text)') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM app_private.access_policy_state WHERE hospital_scoped IS TRUE)'
      INTO scoped;
  END IF;

  FOREACH t IN ARRAY ARRAY['home_care_family_links', 'home_care_family_ticks'] LOOP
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

  EXECUTE 'ALTER TABLE public.home_care_family_link_log ENABLE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS app_members_all ON public.home_care_family_link_log';
  EXECUTE 'DROP POLICY IF EXISTS app_scoped_all ON public.home_care_family_link_log';
  IF scoped THEN
    EXECUTE format('CREATE POLICY app_scoped_all ON public.home_care_family_link_log FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', log_child, log_child);
  ELSE
    EXECUTE 'CREATE POLICY app_members_all ON public.home_care_family_link_log FOR ALL TO authenticated '
            'USING (public.is_app_member()) WITH CHECK (public.is_app_member())';
  END IF;

  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('home_care_family_links',    'patient', 'patient_id', 'hospital_id', NULL,      NULL),
        ('home_care_family_link_log', 'parent',  NULL,         NULL,          'link_id', 'home_care_family_links'),
        ('home_care_family_ticks',    'patient', 'patient_id', 'hospital_id', NULL,      NULL)
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- Part of the clinical record: nothing here is deleted by a client; only the
-- SECURITY DEFINER functions write ticks and the log.
DROP POLICY IF EXISTS app_home_care_family_links_no_delete ON public.home_care_family_links;
CREATE POLICY app_home_care_family_links_no_delete ON public.home_care_family_links AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_home_care_family_ticks_no_insert ON public.home_care_family_ticks;
CREATE POLICY app_home_care_family_ticks_no_insert ON public.home_care_family_ticks AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (false);
DROP POLICY IF EXISTS app_home_care_family_ticks_no_update ON public.home_care_family_ticks;
CREATE POLICY app_home_care_family_ticks_no_update ON public.home_care_family_ticks AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_home_care_family_ticks_no_delete ON public.home_care_family_ticks;
CREATE POLICY app_home_care_family_ticks_no_delete ON public.home_care_family_ticks AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_home_care_family_log_no_insert ON public.home_care_family_link_log;
CREATE POLICY app_home_care_family_log_no_insert ON public.home_care_family_link_log AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (false);
DROP POLICY IF EXISTS app_home_care_family_log_no_update ON public.home_care_family_link_log;
CREATE POLICY app_home_care_family_log_no_update ON public.home_care_family_link_log AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_home_care_family_log_no_delete ON public.home_care_family_link_log;
CREATE POLICY app_home_care_family_log_no_delete ON public.home_care_family_link_log AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

-- ── Internal helpers (not callable by anon or members) ──────────────────────

CREATE OR REPLACE FUNCTION public.app_home_care_family_log(p_link TEXT, p_ok BOOLEAN, p_reason TEXT, p_ip TEXT, p_ua TEXT)
RETURNS VOID
LANGUAGE sql
VOLATILE
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.home_care_family_link_log (link_id, ok, reason, ip, user_agent) VALUES (p_link, p_ok, p_reason, p_ip, p_ua);
$$;

-- Check the link and the PIN of an already locked (FOR UPDATE) link row.
-- NULL = the PIN is right.
CREATE OR REPLACE FUNCTION public.app_home_care_family_gate(l public.home_care_family_links, p_pin TEXT, p_ip TEXT, p_ua TEXT)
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
  IF l.revoked_at IS NOT NULL OR l.expires_at <= now() THEN
    PERFORM public.app_home_care_family_log(l.id, false, CASE WHEN l.revoked_at IS NOT NULL THEN 'revoked' ELSE 'expired' END, p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  IF l.locked_until IS NOT NULL AND l.locked_until > now() THEN
    PERFORM public.app_home_care_family_log(l.id, false, 'locked', p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'locked', 'locked_until', l.locked_until);
  END IF;
  IF p_pin IS NULL OR btrim(p_pin) = '' THEN
    PERFORM public.app_home_care_family_log(l.id, false, 'pin_required', p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'pin_required');
  END IF;
  IF btrim(p_pin) ~ '^[0-9]{4}$'
     AND encode(sha256(convert_to(l.pin_salt || ':' || btrim(p_pin), 'UTF8')), 'hex') = l.pin_hash THEN
    RETURN NULL;
  END IF;
  v_fail := l.failed_pin_attempts + 1;
  v_total := l.pin_failures_total + 1;
  PERFORM public.app_home_care_family_log(l.id, false, 'wrong_pin', p_ip, p_ua);
  IF v_total >= c_max_total THEN
    UPDATE public.home_care_family_links
       SET failed_pin_attempts = 0, pin_failures_total = v_total, locked_until = NULL, revoked_at = now(), revoked_reason = 'pin_failures'
     WHERE id = l.id;
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  ELSIF v_fail >= c_max_consecutive THEN
    UPDATE public.home_care_family_links
       SET failed_pin_attempts = 0, pin_failures_total = v_total, locked_until = now() + c_lock
     WHERE id = l.id;
    RETURN jsonb_build_object('ok', false, 'error', 'locked', 'locked_until', now() + c_lock);
  END IF;
  UPDATE public.home_care_family_links SET failed_pin_attempts = v_fail, pin_failures_total = v_total WHERE id = l.id;
  RETURN jsonb_build_object('ok', false, 'error', 'wrong_pin', 'attempts_left', c_max_consecutive - v_fail);
END;
$$;

-- A tick payload's problem, or NULL (the same rules as src/domains/home-care/family/familyValidate.ts).
CREATE OR REPLACE FUNCTION public.app_home_care_family_problem(l public.home_care_family_links, p JSONB)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  k TEXT;
  task JSONB;
  d JSONB;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN RETURN 'payload'; END IF;
  IF octet_length(p::text) > 4000 THEN RETURN 'too large'; END IF;
  FOR k IN SELECT jsonb_object_keys(p) LOOP
    IF k NOT IN ('v', 'kind', 'clientTickId', 'taskId', 'doneAt', 'deviceSubmittedAt', 'doneBy', 'details', 'note') THEN
      RETURN 'unknown field';
    END IF;
  END LOOP;
  IF p -> 'v' IS DISTINCT FROM '1'::jsonb OR p ->> 'kind' IS DISTINCT FROM 'family_tick' THEN RETURN 'version'; END IF;
  IF coalesce(p ->> 'clientTickId', '') !~ '^[A-Za-z0-9_-]{8,80}$' THEN RETURN 'clientTickId'; END IF;
  SELECT t INTO task FROM jsonb_array_elements(coalesce(l.snapshot -> 'document' -> 'tasks', '[]'::jsonb)) t
   WHERE t ->> 'id' = p ->> 'taskId' LIMIT 1;
  IF task IS NULL THEN RETURN 'task'; END IF;
  BEGIN
    IF (p ->> 'doneAt')::timestamptz IS NULL OR (p ->> 'deviceSubmittedAt')::timestamptz IS NULL THEN RETURN 'time'; END IF;
  EXCEPTION WHEN OTHERS THEN
    RETURN 'time';
  END;
  IF (p ->> 'doneAt')::timestamptz > (p ->> 'deviceSubmittedAt')::timestamptz + interval '5 minutes' THEN RETURN 'time'; END IF;
  IF jsonb_typeof(p -> 'doneBy') IS DISTINCT FROM 'string' OR length(btrim(p ->> 'doneBy')) NOT BETWEEN 1 AND 120 THEN RETURN 'doneBy'; END IF;
  IF p ? 'note' AND p -> 'note' <> 'null'::jsonb AND (jsonb_typeof(p -> 'note') <> 'string' OR length(p ->> 'note') > 500) THEN RETURN 'note'; END IF;
  d := p -> 'details';
  IF d IS NOT NULL AND d <> 'null'::jsonb THEN
    IF jsonb_typeof(d) <> 'object' THEN RETURN 'details'; END IF;
    FOR k IN SELECT jsonb_object_keys(d) LOOP
      IF k = 'position' AND task ->> 'kind' = 'reposition' AND d ->> 'position' IN ('left', 'back', 'right') THEN CONTINUE; END IF;
      IF k = 'skin' AND task ->> 'kind' IN ('reposition', 'continence') AND d ->> 'skin' IN ('ok', 'red') THEN CONTINUE; END IF;
      IF k = 'output' AND task ->> 'kind' = 'continence' AND d ->> 'output' IN ('dry', 'urine', 'stool', 'both') THEN CONTINUE; END IF;
      RETURN 'details';
    END LOOP;
  END IF;
  RETURN NULL;
END;
$$;

-- The last 3 days of ticks on this enrolment (any family link), newest first.
CREATE OR REPLACE FUNCTION public.app_home_care_family_recent(l public.home_care_family_links)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(x ORDER BY x ->> 'done_at' DESC), '[]'::jsonb) FROM (
    SELECT jsonb_build_object('id', t.id, 'client_tick_id', t.client_tick_id, 'task_id', t.task_id, 'task_kind', t.task_kind,
                              'done_at', t.done_at, 'done_by_name', t.done_by_name, 'details', t.details, 'note', t.note) AS x
      FROM public.home_care_family_ticks t
     WHERE t.enrolment_id = l.enrolment_id AND t.done_at > now() - interval '3 days'
     ORDER BY t.done_at DESC
     LIMIT 300) q
$$;

-- ── The three functions an anonymous family member may call ─────────────────
-- Unknown, expired and revoked links all answer the same way.

CREATE OR REPLACE FUNCTION public.app_home_care_family_link_status(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l public.home_care_family_links%ROWTYPE;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', true);
  END IF;
  SELECT * INTO l FROM public.home_care_family_links WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  IF NOT FOUND OR l.revoked_at IS NOT NULL OR l.expires_at <= now() THEN
    RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', true);
  END IF;
  RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', false);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_home_care_family_open(p_token TEXT, p_pin TEXT)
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
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_home_care_client();
  SELECT * INTO l FROM public.home_care_family_links WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  v_err := public.app_home_care_family_gate(l, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;

  UPDATE public.home_care_family_links
     SET access_count = access_count + 1, last_accessed_at = now(), failed_pin_attempts = 0, locked_until = NULL
   WHERE id = l.id;
  PERFORM public.app_home_care_family_log(l.id, true, 'opened', c.ip, c.user_agent);
  RETURN jsonb_build_object(
    'ok', true,
    'link', jsonb_build_object('family_name', l.family_name, 'shared_by', l.created_by_name, 'created_at', l.created_at,
                               'expires_at', l.expires_at, 'content_hash', l.content_hash, 'server_now', now(), 'daily_limit', 80),
    'snapshot', l.snapshot,
    'ticks', public.app_home_care_family_recent(l));
END;
$$;

CREATE OR REPLACE FUNCTION public.app_home_care_family_tick(p_token TEXT, p_pin TEXT, p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l public.home_care_family_links%ROWTYPE;
  ex public.home_care_family_ticks%ROWTYPE;
  c RECORD;
  v_err JSONB;
  v_problem TEXT;
  v_now TIMESTAMPTZ := now();
  task JSONB;
  v_today INTEGER;
  c_max_per_day CONSTANT INTEGER := 80;
  v_skew INTEGER;
  v_done TIMESTAMPTZ;
  v_flags TEXT[] := '{}';
  v_id TEXT;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_home_care_client();
  SELECT * INTO l FROM public.home_care_family_links WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  v_err := public.app_home_care_family_gate(l, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;

  v_problem := public.app_home_care_family_problem(l, p_payload);
  IF v_problem IS NOT NULL THEN
    UPDATE public.home_care_family_links SET failed_pin_attempts = 0 WHERE id = l.id;
    PERFORM public.app_home_care_family_log(l.id, false, 'bad_payload', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
  END IF;

  -- Re-sent after it already reached us: answer as before, change nothing.
  SELECT * INTO ex FROM public.home_care_family_ticks WHERE link_id = l.id AND client_tick_id = p_payload ->> 'clientTickId';
  IF FOUND THEN
    PERFORM public.app_home_care_family_log(l.id, true, 'resent', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', true, 'tick_id', ex.id, 'already', true, 'done_at', ex.done_at, 'flags', to_jsonb(ex.flags));
  END IF;

  SELECT count(*) INTO v_today FROM public.home_care_family_ticks
   WHERE link_id = l.id AND (created_at AT TIME ZONE 'Africa/Lagos')::date = (v_now AT TIME ZONE 'Africa/Lagos')::date;
  IF v_today >= c_max_per_day THEN
    PERFORM public.app_home_care_family_log(l.id, false, 'limit', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'limit');
  END IF;

  -- The phone's time, corrected by how far its clock is from the server's.
  v_skew := round(extract(epoch FROM (v_now - (p_payload ->> 'deviceSubmittedAt')::timestamptz)))::integer;
  v_done := (p_payload ->> 'doneAt')::timestamptz + make_interval(secs => v_skew);
  IF v_done > v_now THEN v_done := v_now; END IF;
  IF v_done < v_now - interval '48 hours' THEN
    PERFORM public.app_home_care_family_log(l.id, false, 'bad_payload', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'too old');
  END IF;
  IF abs(v_skew) > 600 THEN v_flags := array_append(v_flags, 'clock'); END IF;
  IF v_now - v_done > interval '6 hours' THEN v_flags := array_append(v_flags, 'late_entry'); END IF;

  SELECT t INTO task FROM jsonb_array_elements(l.snapshot -> 'document' -> 'tasks') t WHERE t ->> 'id' = p_payload ->> 'taskId' LIMIT 1;
  INSERT INTO public.home_care_family_ticks (client_tick_id, link_id, enrolment_id, patient_id, hospital_id, task_id, task_kind, task_title,
                                             done_at, device_done_at, clock_skew_seconds, done_by_name, details, note, flags, ip, user_agent)
  VALUES (p_payload ->> 'clientTickId', l.id, l.enrolment_id, l.patient_id, l.hospital_id, task ->> 'id', task ->> 'kind', left(task ->> 'title', 200),
          v_done, (p_payload ->> 'doneAt')::timestamptz, v_skew, btrim(p_payload ->> 'doneBy'),
          CASE WHEN p_payload -> 'details' = 'null'::jsonb THEN NULL ELSE p_payload -> 'details' END,
          nullif(btrim(coalesce(p_payload ->> 'note', '')), ''), v_flags, c.ip, c.user_agent)
  RETURNING id INTO v_id;

  UPDATE public.home_care_family_links
     SET tick_count = tick_count + 1, last_tick_at = v_now, failed_pin_attempts = 0, locked_until = NULL
   WHERE id = l.id;
  PERFORM public.app_home_care_family_log(l.id, true, 'ticked', c.ip, c.user_agent);
  RETURN jsonb_build_object('ok', true, 'tick_id', v_id, 'done_at', v_done, 'flags', to_jsonb(v_flags));
END;
$$;

REVOKE ALL ON FUNCTION public.app_home_care_family_links_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_family_log(TEXT, BOOLEAN, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_family_gate(public.home_care_family_links, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_family_problem(public.home_care_family_links, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_family_recent(public.home_care_family_links) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_family_link_status(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_family_open(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_family_tick(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_home_care_family_link_status(TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_home_care_family_open(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_home_care_family_tick(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;

COMMENT ON TABLE public.home_care_family_links IS 'The family''s home-care task link (one live per enrolment): PIN required, many ticks, up to 120 days. Opened by anon only through app_home_care_family_open() / app_home_care_family_tick(); see supabase/migrations/20261229100000_home_care_family_link.sql.';
COMMENT ON TABLE public.home_care_family_ticks IS 'Care tasks the family ticked off (turning, diaper care, mouth care...): when, who, details; the turning chart.';
COMMENT ON TABLE public.home_care_family_link_log IS 'Every open / tick attempt on a family link (written only by the app_home_care_family_* functions).';

NOTIFY pgrst, 'reload schema';
