-- ============================================================================
-- Home care: visit / duty tracking and weekly patient reports.
--
-- New tables (classified in supabase/manual/20261020100000_hospital_scoping.sql):
--   home_care_visit_links      one team member's visit-log link for the whole
--                              of the care: token hash, PIN hash, the frozen
--                              snapshot (duties, checklist, red flags, home
--                              GPS), counters and lock-out. Class 'patient'.
--   home_care_visit_link_log   every open / submit attempt. Class 'parent'.
--   home_care_visits           each visit recorded through a link: arrival and
--                              leaving (phone time, server time, GPS, distance
--                              from home), services, vitals, wound, medicines,
--                              red flags, notes / SBAR, the confirming name and
--                              signature, the flags, the coordinator's review.
--                              Class 'patient'.
--   home_care_duty_events      each WhatsApp chase or commendation sent by the
--                              coordinator (Dexie homeCareDutyEvents, synced).
--                              Class 'patient'.
--   home_care_reports          weekly reports to the patient: period, content,
--                              who approved, when sent (Dexie homeCareReports,
--                              synced). Class 'patient'.
--
-- VISIT LINKS (same design as the home-care links of 20261205120000, but a
-- separate table: the one-answer links keep their rules untouched)
--   anon: NO table access. Three SECURITY DEFINER functions only:
--     app_home_care_visit_link_status(p_token)             -> { needs_pin, expired_or_invalid }
--     app_home_care_visit_open(p_token, p_pin)             -> the snapshot + the member's own past visits
--     app_home_care_visit_submit(p_token, p_pin, p_payload) -> { ok, visit_id, flags, ... } or a reason
--   Token kept as sha256; PIN (4 digits) as sha256(salt || ':' || pin). Five
--   wrong PINs lock the link for 15 minutes; fifteen in all revoke it. A link
--   lasts what the app asked (the end / review date plus 7 days), clamped to
--   between 1 day and 120 days. One live visit link per member per enrolment.
--   MANY submissions per link: each visit carries the phone's own id
--   (clientVisitId); 'arrive' (optional, when online) creates the visit with
--   the server's arrival time, 'complete' fills it (or creates it when the
--   arrival never reached the server). Re-sending is harmless (idempotent).
--   At most 20 visits per link per Lagos day. Payload at most 250 kB.
--
-- FLAGS (computed here, the same rules as src/domains/home-care/visits/geo.ts)
--   away_arrive / away_leave   distance from the home GPS minus the phone's
--                              stated accuracy > 300 m
--   poor_accuracy              accuracy worse than 500 m
--   no_location_*              location refused or unavailable
--   no_home_gps                the enrolment has no home GPS (nothing checked)
--   clock                      phone clock > 10 minutes from the server's
--   late_entry                 entered more than 12 h after leaving
--   short_visit                under half the planned minutes
--   red_flag                   any red-flag question answered "yes" (urgent)
--
-- ACCESS
--   members: visit links create / list / revoke; the log read; visits read and
--   reviewed (status reviewed | queried, review note) only; duty events and
--   reports read / add / update (sync), never deleted; a sent report and a
--   duty event never change. Members-only now, hospital-scoped when scoping
--   is on. Only the SECURITY DEFINER functions write visits and the log.
--
-- Additive and idempotent: safe to run and to re-run. Run by hand in the
-- Supabase SQL editor AFTER 20261205120000_home_care.sql.
-- ============================================================================

-- ── Visit links ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.home_care_visit_links (
  id                   TEXT PRIMARY KEY,
  token_hash           TEXT NOT NULL,
  pin_hash             TEXT NOT NULL,
  pin_salt             TEXT NOT NULL,
  enrolment_id         TEXT NOT NULL,
  patient_id           TEXT NOT NULL,
  hospital_id          TEXT,
  member_key           TEXT NOT NULL,
  member_name          TEXT,
  member_phone         TEXT,
  member_role          TEXT,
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
  visit_count          INTEGER NOT NULL DEFAULT 0,
  last_visit_at        TIMESTAMPTZ,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT home_care_visit_links_token_hash_key UNIQUE (token_hash),
  CONSTRAINT home_care_visit_links_token_hash_chk CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT home_care_visit_links_pin_chk CHECK (pin_hash ~ '^[0-9a-f]{64}$' AND pin_salt ~ '^[0-9a-f]{16,64}$'),
  CONSTRAINT home_care_visit_links_key_chk CHECK (length(member_key) BETWEEN 1 AND 80),
  CONSTRAINT home_care_visit_links_hash_chk CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT home_care_visit_links_expiry_chk CHECK (expires_at > created_at),
  CONSTRAINT home_care_visit_links_snapshot_chk CHECK (jsonb_typeof(snapshot) = 'object' AND octet_length(snapshot::text) <= 400000),
  CONSTRAINT home_care_visit_links_counts_chk CHECK (access_count >= 0 AND failed_pin_attempts >= 0 AND pin_failures_total >= 0 AND visit_count >= 0)
);
CREATE INDEX IF NOT EXISTS idx_home_care_visit_links_enrolment ON public.home_care_visit_links (enrolment_id, member_key, created_at);
CREATE INDEX IF NOT EXISTS idx_home_care_visit_links_patient ON public.home_care_visit_links (patient_id);

CREATE TABLE IF NOT EXISTS public.home_care_visit_link_log (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  link_id     TEXT NOT NULL REFERENCES public.home_care_visit_links (id) ON DELETE CASCADE,
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  ok          BOOLEAN NOT NULL,
  reason      TEXT NOT NULL,                          -- opened | arrived | submitted | resent | wrong_pin | pin_required | locked | expired | revoked | limit | bad_payload
  ip          TEXT,
  user_agent  TEXT
);
CREATE INDEX IF NOT EXISTS idx_home_care_visit_link_log_link ON public.home_care_visit_link_log (link_id, at);

-- ── Visits ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.home_care_visits (
  id                         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  client_visit_id            TEXT NOT NULL,
  link_id                    TEXT NOT NULL REFERENCES public.home_care_visit_links (id) ON DELETE RESTRICT,
  enrolment_id               TEXT NOT NULL,
  patient_id                 TEXT NOT NULL,
  hospital_id                TEXT,
  member_key                 TEXT NOT NULL,
  member_name                TEXT,
  member_role                TEXT,
  status                     TEXT NOT NULL DEFAULT 'in_progress',
  arrive                     JSONB NOT NULL,          -- { deviceAt, serverAt, lat, lng, accuracyM, distanceM, error }
  leave                      JSONB,
  duration_minutes           INTEGER,
  planned_minutes            INTEGER,
  device_submitted_at        TIMESTAMPTZ,
  submitted_at               TIMESTAMPTZ,
  clock_skew_seconds         INTEGER,
  services                   JSONB,                   -- { items: [{ id, text, done }], other }
  vitals                     JSONB,
  wound                      JSONB,
  medicines                  JSONB,
  red_flags                  JSONB,                   -- [{ id, sign, action, present }]
  urgent                     BOOLEAN NOT NULL DEFAULT false,
  notes                      TEXT,
  handover                   JSONB,                   -- SBAR for the next visitor
  confirmed_by_name          TEXT,
  confirmed_by_relationship  TEXT,
  signature                  TEXT,                    -- base64 PNG
  flags                      TEXT[] NOT NULL DEFAULT '{}',
  device                     TEXT,
  ip                         TEXT,
  user_agent                 TEXT,
  review_note                TEXT,
  reviewed_by                TEXT,
  reviewed_by_name           TEXT,
  reviewed_at                TIMESTAMPTZ,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT home_care_visits_client_key UNIQUE (link_id, client_visit_id),
  CONSTRAINT home_care_visits_status_chk CHECK (status IN ('in_progress', 'submitted', 'reviewed', 'queried')),
  CONSTRAINT home_care_visits_query_chk CHECK (status <> 'queried' OR length(btrim(coalesce(review_note, ''))) > 0),
  CONSTRAINT home_care_visits_size_chk CHECK (octet_length(coalesce(signature, '')) <= 160000
    AND octet_length(coalesce(services, '{}'::jsonb)::text) + octet_length(coalesce(notes, '')) <= 100000)
);
CREATE INDEX IF NOT EXISTS idx_home_care_visits_enrolment ON public.home_care_visits (enrolment_id, member_key, created_at);
CREATE INDEX IF NOT EXISTS idx_home_care_visits_patient ON public.home_care_visits (patient_id);
CREATE INDEX IF NOT EXISTS idx_home_care_visits_updated ON public.home_care_visits (updated_at);

-- ── Chases and commendations ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.home_care_duty_events (
  id               TEXT PRIMARY KEY,
  enrolment_id     TEXT NOT NULL,
  patient_id       TEXT NOT NULL,
  hospital_id      TEXT,
  member_key       TEXT NOT NULL,
  member_name      TEXT,
  kind             TEXT NOT NULL,
  duty_key         TEXT NOT NULL,
  visit_id         TEXT,
  due_at           TIMESTAMPTZ,
  message          TEXT NOT NULL,
  channel          TEXT NOT NULL DEFAULT 'whatsapp',
  created_by       TEXT NOT NULL,
  created_by_name  TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT home_care_duty_events_kind_chk CHECK (kind IN ('chase', 'commend')),
  CONSTRAINT home_care_duty_events_size_chk CHECK (length(message) <= 4000 AND length(duty_key) <= 200)
);
CREATE INDEX IF NOT EXISTS idx_home_care_duty_events_enrolment ON public.home_care_duty_events (enrolment_id, duty_key);
CREATE INDEX IF NOT EXISTS idx_home_care_duty_events_updated ON public.home_care_duty_events (updated_at);

-- ── Weekly reports ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.home_care_reports (
  id                TEXT PRIMARY KEY,
  enrolment_id      TEXT NOT NULL,
  patient_id        TEXT NOT NULL,
  hospital_id       TEXT,
  period_start      DATE NOT NULL,
  period_end        DATE NOT NULL,
  status            TEXT NOT NULL DEFAULT 'draft',
  content           JSONB NOT NULL DEFAULT '{}'::jsonb,
  body              TEXT,
  include_hiv       BOOLEAN NOT NULL DEFAULT false,
  assisted          BOOLEAN NOT NULL DEFAULT false,
  recipient_name    TEXT,
  recipient_phone   TEXT,
  approved_by       TEXT,
  approved_by_name  TEXT,
  approved_at       TIMESTAMPTZ,
  sent_at           TIMESTAMPTZ,
  sent_by_name      TEXT,
  created_by        TEXT NOT NULL,
  created_by_name   TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT home_care_reports_status_chk CHECK (status IN ('draft', 'approved', 'sent')),
  CONSTRAINT home_care_reports_period_chk CHECK (period_end >= period_start),
  CONSTRAINT home_care_reports_size_chk CHECK (jsonb_typeof(content) = 'object' AND octet_length(content::text) + octet_length(coalesce(body, '')) <= 300000),
  CONSTRAINT home_care_reports_sent_chk CHECK (status <> 'sent' OR (sent_at IS NOT NULL AND approved_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_home_care_reports_enrolment ON public.home_care_reports (enrolment_id, period_end);
CREATE INDEX IF NOT EXISTS idx_home_care_reports_updated ON public.home_care_reports (updated_at);

-- ── Server-side rules ───────────────────────────────────────────────────────

-- Visit links: credited to the signed-in member, start clean, expiry clamped
-- (1 day .. 120 days), one live link per member per enrolment; once revoked
-- it stays revoked; the snapshot never changes.
CREATE OR REPLACE FUNCTION public.app_home_care_visit_links_guard()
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
    NEW.visit_count := 0; NEW.last_visit_at := NULL;
    IF NEW.snapshot_at IS NULL OR NEW.snapshot_at > now() + interval '10 minutes' THEN
      NEW.snapshot_at := now();
    END IF;
    UPDATE public.home_care_visit_links
       SET revoked_at = now(), revoked_reason = 'replaced'
     WHERE enrolment_id = NEW.enrolment_id AND member_key = NEW.member_key
       AND revoked_at IS NULL AND id <> NEW.id;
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
  NEW.enrolment_id := OLD.enrolment_id; NEW.patient_id := OLD.patient_id; NEW.member_key := OLD.member_key;
  NEW.created_at := OLD.created_at; NEW.created_by := OLD.created_by; NEW.expires_at := OLD.expires_at;
  NEW.snapshot := OLD.snapshot; NEW.snapshot_at := OLD.snapshot_at; NEW.content_hash := OLD.content_hash;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS app_home_care_visit_links_guard ON public.home_care_visit_links;
CREATE TRIGGER app_home_care_visit_links_guard
  BEFORE INSERT OR UPDATE ON public.home_care_visit_links
  FOR EACH ROW EXECUTE FUNCTION public.app_home_care_visit_links_guard();

-- Visits: a signed-in member may only review (submitted -> reviewed | queried,
-- with a note to query); everything recorded stays as sent. The SECURITY
-- DEFINER submit function (run as the owner) completes in-progress visits.
CREATE OR REPLACE FUNCTION public.app_home_care_visits_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me TEXT;
  v_status TEXT := NEW.status;
  v_note TEXT := NEW.review_note;
  v_name TEXT := NEW.reviewed_by_name;
BEGIN
  NEW.updated_at := now();
  IF current_user IN ('authenticated', 'anon') THEN
    IF to_regprocedure('public.app_user_id()') IS NOT NULL THEN
      EXECUTE 'SELECT public.app_user_id()' INTO v_me;
    END IF;
    IF OLD.status = 'in_progress' THEN
      RAISE EXCEPTION 'This visit has not been completed yet.' USING ERRCODE = '22023';
    END IF;
    IF v_status NOT IN ('submitted', 'reviewed', 'queried') THEN
      RAISE EXCEPTION 'Unknown review status.' USING ERRCODE = '22023';
    END IF;
    IF v_status = 'queried' AND coalesce(btrim(v_note), '') = '' THEN
      RAISE EXCEPTION 'Write the query for the team member.' USING ERRCODE = '22023';
    END IF;
    NEW := OLD;
    NEW.status := v_status;
    NEW.review_note := nullif(btrim(coalesce(v_note, '')), '');
    NEW.reviewed_by := coalesce(v_me, OLD.reviewed_by);
    NEW.reviewed_by_name := v_name;
    NEW.reviewed_at := now();
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS app_home_care_visits_guard ON public.home_care_visits;
CREATE TRIGGER app_home_care_visits_guard
  BEFORE UPDATE ON public.home_care_visits
  FOR EACH ROW EXECUTE FUNCTION public.app_home_care_visits_guard();

-- Duty events: written once, never changed (a re-sent upsert keeps the original).
CREATE OR REPLACE FUNCTION public.app_home_care_duty_events_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me TEXT;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RETURN OLD;
  END IF;
  IF to_regprocedure('public.app_user_id()') IS NOT NULL THEN
    EXECUTE 'SELECT public.app_user_id()' INTO v_me;
  END IF;
  NEW.created_by := coalesce(v_me, NEW.created_by);
  NEW.updated_at := coalesce(NEW.updated_at, now());
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS app_home_care_duty_events_guard ON public.home_care_duty_events;
CREATE TRIGGER app_home_care_duty_events_guard
  BEFORE INSERT OR UPDATE ON public.home_care_duty_events
  FOR EACH ROW EXECUTE FUNCTION public.app_home_care_duty_events_guard();

-- Reports: editable while a draft; once sent, what was sent never changes.
CREATE OR REPLACE FUNCTION public.app_home_care_reports_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.updated_at IS NULL THEN NEW.updated_at := now(); END IF;
  IF TG_OP = 'UPDATE' AND OLD.sent_at IS NOT NULL THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS app_home_care_reports_guard ON public.home_care_reports;
CREATE TRIGGER app_home_care_reports_guard
  BEFORE INSERT OR UPDATE ON public.home_care_reports
  FOR EACH ROW EXECUTE FUNCTION public.app_home_care_reports_guard();

-- ── Privileges ──────────────────────────────────────────────────────────────
REVOKE ALL ON public.home_care_visit_links FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.home_care_visit_link_log FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.home_care_visits FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.home_care_duty_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.home_care_reports FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.home_care_visit_links, public.home_care_visit_link_log, public.home_care_visits,
             public.home_care_duty_events, public.home_care_reports TO service_role;

-- Never readable from the API: token_hash, pin_hash, pin_salt, the snapshot.
GRANT SELECT (id, enrolment_id, patient_id, hospital_id, member_key, member_name, member_phone, member_role, patient_name,
              created_by, created_by_name, created_at, expires_at, revoked_at, revoked_by, revoked_reason, snapshot_at,
              content_hash, access_count, last_accessed_at, pin_failures_total, locked_until, visit_count, last_visit_at, updated_at)
  ON public.home_care_visit_links TO authenticated;
GRANT INSERT (id, token_hash, pin_hash, pin_salt, enrolment_id, patient_id, hospital_id, member_key, member_name, member_phone,
              member_role, patient_name, created_by, created_by_name, expires_at, snapshot, snapshot_at, content_hash)
  ON public.home_care_visit_links TO authenticated;
GRANT UPDATE (revoked_at, revoked_by, revoked_reason) ON public.home_care_visit_links TO authenticated;
GRANT SELECT ON public.home_care_visit_link_log TO authenticated;
GRANT SELECT ON public.home_care_visits TO authenticated;
GRANT UPDATE (status, review_note, reviewed_by_name) ON public.home_care_visits TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.home_care_duty_events TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.home_care_reports TO authenticated;

-- ── Row level security ──────────────────────────────────────────────────────
DO $$
DECLARE
  scoped BOOLEAN := false;
  expr TEXT := 'public.app_can_access_patient(patient_id::text, hospital_id::text)';
  log_child TEXT := 'public.is_app_member() AND EXISTS (SELECT 1 FROM public.home_care_visit_links l WHERE l.id = link_id)';
  t TEXT;
BEGIN
  IF to_regclass('app_private.access_policy_state') IS NOT NULL
     AND to_regprocedure('public.app_can_access_patient(text,text)') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM app_private.access_policy_state WHERE hospital_scoped IS TRUE)'
      INTO scoped;
  END IF;

  FOREACH t IN ARRAY ARRAY['home_care_visit_links', 'home_care_visits', 'home_care_duty_events', 'home_care_reports'] LOOP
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

  EXECUTE 'ALTER TABLE public.home_care_visit_link_log ENABLE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS app_members_all ON public.home_care_visit_link_log';
  EXECUTE 'DROP POLICY IF EXISTS app_scoped_all ON public.home_care_visit_link_log';
  IF scoped THEN
    EXECUTE format('CREATE POLICY app_scoped_all ON public.home_care_visit_link_log FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', log_child, log_child);
  ELSE
    EXECUTE 'CREATE POLICY app_members_all ON public.home_care_visit_link_log FOR ALL TO authenticated '
            'USING (public.is_app_member()) WITH CHECK (public.is_app_member())';
  END IF;

  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('home_care_visit_links',     'patient', 'patient_id', 'hospital_id', NULL,      NULL),
        ('home_care_visit_link_log',  'parent',  NULL,         NULL,          'link_id', 'home_care_visit_links'),
        ('home_care_visits',          'patient', 'patient_id', 'hospital_id', NULL,      NULL),
        ('home_care_duty_events',     'patient', 'patient_id', 'hospital_id', NULL,      NULL),
        ('home_care_reports',         'patient', 'patient_id', 'hospital_id', NULL,      NULL)
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- Part of the clinical record: nothing here is deleted by a client; only the
-- SECURITY DEFINER functions write visits and the log.
DROP POLICY IF EXISTS app_home_care_visit_links_no_delete ON public.home_care_visit_links;
CREATE POLICY app_home_care_visit_links_no_delete ON public.home_care_visit_links AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_home_care_visits_no_insert ON public.home_care_visits;
CREATE POLICY app_home_care_visits_no_insert ON public.home_care_visits AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (false);
DROP POLICY IF EXISTS app_home_care_visits_no_delete ON public.home_care_visits;
CREATE POLICY app_home_care_visits_no_delete ON public.home_care_visits AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_home_care_duty_events_no_delete ON public.home_care_duty_events;
CREATE POLICY app_home_care_duty_events_no_delete ON public.home_care_duty_events AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_home_care_reports_no_delete ON public.home_care_reports;
CREATE POLICY app_home_care_reports_no_delete ON public.home_care_reports AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_home_care_visit_log_no_insert ON public.home_care_visit_link_log;
CREATE POLICY app_home_care_visit_log_no_insert ON public.home_care_visit_link_log AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (false);
DROP POLICY IF EXISTS app_home_care_visit_log_no_update ON public.home_care_visit_link_log;
CREATE POLICY app_home_care_visit_log_no_update ON public.home_care_visit_link_log AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_home_care_visit_log_no_delete ON public.home_care_visit_link_log;
CREATE POLICY app_home_care_visit_log_no_delete ON public.home_care_visit_link_log AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

-- ── Internal helpers (not callable by anon or members) ──────────────────────

CREATE OR REPLACE FUNCTION public.app_home_care_visit_log(p_link TEXT, p_ok BOOLEAN, p_reason TEXT, p_ip TEXT, p_ua TEXT)
RETURNS VOID
LANGUAGE sql
VOLATILE
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.home_care_visit_link_log (link_id, ok, reason, ip, user_agent) VALUES (p_link, p_ok, p_reason, p_ip, p_ua);
$$;

-- Check the link and the PIN of an already locked (FOR UPDATE) link row.
-- NULL = the PIN is right.
CREATE OR REPLACE FUNCTION public.app_home_care_visit_gate(l public.home_care_visit_links, p_pin TEXT, p_ip TEXT, p_ua TEXT)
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
    PERFORM public.app_home_care_visit_log(l.id, false, CASE WHEN l.revoked_at IS NOT NULL THEN 'revoked' ELSE 'expired' END, p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  IF l.locked_until IS NOT NULL AND l.locked_until > now() THEN
    PERFORM public.app_home_care_visit_log(l.id, false, 'locked', p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'locked', 'locked_until', l.locked_until);
  END IF;
  IF p_pin IS NULL OR btrim(p_pin) = '' THEN
    PERFORM public.app_home_care_visit_log(l.id, false, 'pin_required', p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'pin_required');
  END IF;
  IF btrim(p_pin) ~ '^[0-9]{4}$'
     AND encode(sha256(convert_to(l.pin_salt || ':' || btrim(p_pin), 'UTF8')), 'hex') = l.pin_hash THEN
    RETURN NULL;
  END IF;
  v_fail := l.failed_pin_attempts + 1;
  v_total := l.pin_failures_total + 1;
  PERFORM public.app_home_care_visit_log(l.id, false, 'wrong_pin', p_ip, p_ua);
  IF v_total >= c_max_total THEN
    UPDATE public.home_care_visit_links
       SET failed_pin_attempts = 0, pin_failures_total = v_total, locked_until = NULL, revoked_at = now(), revoked_reason = 'pin_failures'
     WHERE id = l.id;
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  ELSIF v_fail >= c_max_consecutive THEN
    UPDATE public.home_care_visit_links
       SET failed_pin_attempts = 0, pin_failures_total = v_total, locked_until = now() + c_lock
     WHERE id = l.id;
    RETURN jsonb_build_object('ok', false, 'error', 'locked', 'locked_until', now() + c_lock);
  END IF;
  UPDATE public.home_care_visit_links SET failed_pin_attempts = v_fail, pin_failures_total = v_total WHERE id = l.id;
  RETURN jsonb_build_object('ok', false, 'error', 'wrong_pin', 'attempts_left', c_max_consecutive - v_fail);
END;
$$;

-- Great-circle distance in metres (haversine), as geo.ts.
CREATE OR REPLACE FUNCTION public.app_home_care_distance_m(lat1 DOUBLE PRECISION, lng1 DOUBLE PRECISION, lat2 DOUBLE PRECISION, lng2 DOUBLE PRECISION)
RETURNS DOUBLE PRECISION
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT 2 * 6371000 * asin(least(1, sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2)
    + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2))))
$$;

-- A location from the phone: a fix in range, or a known reason for none.
CREATE OR REPLACE FUNCTION public.app_home_care_visit_loc_ok(j JSONB)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN coalesce(jsonb_typeof(j), 'missing') <> 'object' THEN false
    WHEN j ? 'error' THEN coalesce(j ->> 'error', '') IN ('denied', 'unavailable', 'timeout', 'unsupported')
    ELSE coalesce(jsonb_typeof(j -> 'lat'), '') = 'number' AND coalesce(jsonb_typeof(j -> 'lng'), '') = 'number'
         AND coalesce(jsonb_typeof(j -> 'accuracyM'), '') = 'number'
         AND (j ->> 'lat')::numeric BETWEEN -90 AND 90 AND (j ->> 'lng')::numeric BETWEEN -180 AND 180
         AND (j ->> 'accuracyM')::numeric BETWEEN 0 AND 100000
  END
$$;

-- A device time: ISO, not more than 8 days old nor 1 day ahead.
CREATE OR REPLACE FUNCTION public.app_home_care_visit_time_ok(j JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  t TIMESTAMPTZ;
BEGIN
  IF coalesce(jsonb_typeof(j), 'missing') <> 'string' OR length(j #>> '{}') > 40 THEN RETURN false; END IF;
  BEGIN
    t := (j #>> '{}')::timestamptz;
  EXCEPTION WHEN OTHERS THEN
    RETURN false;
  END;
  RETURN t BETWEEN now() - interval '8 days' AND now() + interval '1 day';
END;
$$;

-- A number in range, or absent.
CREATE OR REPLACE FUNCTION public.app_home_care_visit_num_ok(j JSONB, lo NUMERIC, hi NUMERIC)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT j IS NULL OR (jsonb_typeof(j) = 'number' AND (j #>> '{}')::numeric BETWEEN lo AND hi)
$$;

-- What is wrong with a visit payload, or NULL. Mirrors
-- src/domains/home-care/visits/visitValidate.ts, against the link's snapshot.
CREATE OR REPLACE FUNCTION public.app_home_care_visit_problem(l public.home_care_visit_links, p JSONB)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  doc JSONB := l.snapshot -> 'document';
  k TEXT;
  x JSONB;
  r JSONB;
  v JSONB;
BEGIN
  IF public.app_home_care_jt(p) <> 'object' THEN RETURN 'not an object'; END IF;
  IF octet_length(p::text) > 250000 THEN RETURN 'too large'; END IF;
  IF coalesce(p ->> 'kind', '') <> 'visit' THEN RETURN 'kind'; END IF;
  FOR k IN SELECT jsonb_object_keys(p) LOOP
    IF k NOT IN ('v', 'kind', 'phase', 'clientVisitId', 'arrive', 'leave', 'deviceSubmittedAt', 'services', 'vitals', 'wound',
                 'medicines', 'redFlags', 'notes', 'handover', 'confirmation', 'device') THEN
      RETURN 'unknown field ' || left(k, 40);
    END IF;
  END LOOP;
  IF coalesce(p ->> 'phase', '') NOT IN ('arrive', 'complete') THEN RETURN 'phase'; END IF;
  IF coalesce(p ->> 'clientVisitId', '') !~ '^[A-Za-z0-9-]{8,64}$' THEN RETURN 'visit id'; END IF;
  IF NOT public.app_home_care_visit_time_ok(p -> 'deviceSubmittedAt') THEN RETURN 'time'; END IF;
  IF NOT public.app_home_care_opt_str(p -> 'device', 300) THEN RETURN 'device'; END IF;
  IF public.app_home_care_jt(p -> 'arrive') <> 'object' OR NOT public.app_home_care_visit_time_ok(p -> 'arrive' -> 'deviceAt') THEN RETURN 'arrival time'; END IF;
  IF NOT public.app_home_care_visit_loc_ok(p -> 'arrive' -> 'location') THEN RETURN 'arrival location'; END IF;
  IF p ->> 'phase' = 'arrive' THEN RETURN NULL; END IF;

  IF public.app_home_care_jt(p -> 'leave') <> 'object' OR NOT public.app_home_care_visit_time_ok(p -> 'leave' -> 'deviceAt') THEN RETURN 'leaving time'; END IF;
  IF NOT public.app_home_care_visit_loc_ok(p -> 'leave' -> 'location') THEN RETURN 'leaving location'; END IF;
  IF (p -> 'leave' ->> 'deviceAt')::timestamptz < (p -> 'arrive' ->> 'deviceAt')::timestamptz THEN RETURN 'leaving before arrival'; END IF;

  x := p -> 'services';
  IF public.app_home_care_jt(x) <> 'object' OR public.app_home_care_jt(x -> 'done') <> 'array' OR jsonb_array_length(x -> 'done') > 40 THEN RETURN 'services'; END IF;
  IF NOT public.app_home_care_opt_str(x -> 'other', 500) THEN RETURN 'services'; END IF;
  FOR r IN SELECT jsonb_array_elements(x -> 'done') LOOP
    IF public.app_home_care_jt(r) <> 'string' OR NOT EXISTS (
         SELECT 1 FROM jsonb_array_elements(coalesce(doc -> 'services', '[]'::jsonb)) s WHERE s ->> 'id' = r #>> '{}') THEN
      RETURN 'services';
    END IF;
  END LOOP;
  IF jsonb_array_length(x -> 'done') = 0 AND coalesce(btrim(x ->> 'other'), '') = '' THEN RETURN 'no services'; END IF;

  v := p -> 'vitals';
  IF v IS NOT NULL THEN
    IF public.app_home_care_jt(v) <> 'object' THEN RETURN 'vitals'; END IF;
    IF NOT (public.app_home_care_visit_num_ok(v -> 'sbp', 40, 300) AND public.app_home_care_visit_num_ok(v -> 'dbp', 15, 200)
        AND public.app_home_care_visit_num_ok(v -> 'hr', 20, 260) AND public.app_home_care_visit_num_ok(v -> 'temp', 25, 45)
        AND public.app_home_care_visit_num_ok(v -> 'spo2', 50, 100) AND public.app_home_care_visit_num_ok(v -> 'rr', 3, 90)
        AND public.app_home_care_visit_num_ok(v -> 'glucose', 0.5, 60) AND public.app_home_care_visit_num_ok(v -> 'pain', 0, 10)
        AND public.app_home_care_opt_str(v -> 'painTool', 40)) THEN
      RETURN 'vitals';
    END IF;
  END IF;

  v := p -> 'wound';
  IF v IS NOT NULL THEN
    IF public.app_home_care_jt(v) <> 'object' THEN RETURN 'wound'; END IF;
    IF NOT (public.app_home_care_visit_num_ok(v -> 'lengthCm', 0, 100) AND public.app_home_care_visit_num_ok(v -> 'widthCm', 0, 100)
        AND public.app_home_care_visit_num_ok(v -> 'depthCm', 0, 50)
        AND public.app_home_care_opt_str(v -> 'dressing', 200) AND public.app_home_care_opt_str(v -> 'note', 500)) THEN
      RETURN 'wound';
    END IF;
    IF v ? 'exudate' AND coalesce(v ->> 'exudate', '') NOT IN ('none', 'light', 'moderate', 'heavy') THEN RETURN 'wound'; END IF;
    IF v ? 'infectionSigns' AND (public.app_home_care_jt(v -> 'infectionSigns') <> 'array' OR jsonb_array_length(v -> 'infectionSigns') > 10) THEN RETURN 'wound'; END IF;
  END IF;

  v := p -> 'medicines';
  IF v IS NOT NULL THEN
    IF public.app_home_care_jt(v) <> 'array' OR jsonb_array_length(v) > 30 THEN RETURN 'medicines'; END IF;
    FOR r IN SELECT jsonb_array_elements(v) LOOP
      IF public.app_home_care_jt(r) <> 'object' OR NOT public.app_home_care_str_ok(r -> 'name', 1, 120)
         OR coalesce(r ->> 'time', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
         OR public.app_home_care_jt(r -> 'given') <> 'boolean' OR NOT public.app_home_care_opt_str(r -> 'note', 200) THEN
        RETURN 'medicines';
      END IF;
    END LOOP;
  END IF;

  -- Every red-flag question of the link answered.
  IF public.app_home_care_jt(p -> 'redFlags') <> 'array' OR jsonb_array_length(p -> 'redFlags') > 60 THEN RETURN 'red flags'; END IF;
  FOR r IN SELECT jsonb_array_elements(coalesce(doc -> 'redFlags', '[]'::jsonb)) LOOP
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p -> 'redFlags') a
                    WHERE a ->> 'id' = r ->> 'id' AND jsonb_typeof(a -> 'present') = 'boolean') THEN
      RETURN 'red flags';
    END IF;
  END LOOP;

  IF NOT public.app_home_care_opt_str(p -> 'notes', 2000) THEN RETURN 'notes'; END IF;
  v := p -> 'handover';
  IF v IS NOT NULL AND (public.app_home_care_jt(v) <> 'object' OR NOT (public.app_home_care_opt_str(v -> 's', 600)
      AND public.app_home_care_opt_str(v -> 'b', 600) AND public.app_home_care_opt_str(v -> 'a', 600) AND public.app_home_care_opt_str(v -> 'r', 600))) THEN
    RETURN 'handover';
  END IF;
  v := p -> 'confirmation';
  IF public.app_home_care_jt(v) <> 'object' OR NOT public.app_home_care_str_ok(v -> 'name', 2, 120)
     OR NOT public.app_home_care_opt_str(v -> 'relationship', 60) THEN
    RETURN 'confirmation';
  END IF;
  IF v ? 'signature' THEN
    x := v -> 'signature';
    IF public.app_home_care_jt(x) <> 'object' OR coalesce(x ->> 'mime', '') <> 'image/png' OR public.app_home_care_jt(x -> 'data') <> 'string'
       OR length(x ->> 'data') < 200 OR length(x ->> 'data') > 150000 OR (x ->> 'data') !~ '^[A-Za-z0-9+/]+={0,2}$' THEN
      RETURN 'signature';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

-- A recorded point with its distance from home and its flag.
CREATE OR REPLACE FUNCTION public.app_home_care_visit_point(p_stamp JSONB, p_home JSONB, p_server_at TIMESTAMPTZ, p_which TEXT)
RETURNS JSONB
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  loc JSONB := p_stamp -> 'location';
  d DOUBLE PRECISION;
  acc DOUBLE PRECISION;
  flag TEXT := NULL;
  pt JSONB;
BEGIN
  pt := jsonb_build_object('deviceAt', p_stamp ->> 'deviceAt', 'serverAt', p_server_at);
  IF loc ? 'error' OR NOT (loc ? 'lat') THEN
    RETURN pt || jsonb_build_object('error', coalesce(loc ->> 'error', 'unavailable'), 'flag', 'no_location_' || p_which);
  END IF;
  acc := (loc ->> 'accuracyM')::double precision;
  pt := pt || jsonb_build_object('lat', (loc ->> 'lat')::numeric, 'lng', (loc ->> 'lng')::numeric, 'accuracyM', round(acc::numeric));
  IF p_home IS NULL OR jsonb_typeof(p_home -> 'lat') <> 'number' OR jsonb_typeof(p_home -> 'lng') <> 'number' THEN
    RETURN pt || jsonb_build_object('flag', 'no_home_gps');
  END IF;
  d := public.app_home_care_distance_m((loc ->> 'lat')::double precision, (loc ->> 'lng')::double precision,
                                       (p_home ->> 'lat')::double precision, (p_home ->> 'lng')::double precision);
  IF acc > 500 THEN flag := 'poor_accuracy';
  ELSIF d - acc > 300 THEN flag := 'away_' || p_which;
  END IF;
  RETURN pt || jsonb_build_object('distanceM', round(d::numeric), 'flag', flag);
END;
$$;

-- ── The three functions an anonymous team member may call ───────────────────
-- Unknown, expired and revoked links all answer the same way.

CREATE OR REPLACE FUNCTION public.app_home_care_visit_link_status(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l public.home_care_visit_links%ROWTYPE;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', true);
  END IF;
  SELECT * INTO l FROM public.home_care_visit_links WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  IF NOT FOUND OR l.revoked_at IS NOT NULL OR l.expires_at <= now() THEN
    RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', true);
  END IF;
  RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', false);
END;
$$;

-- The member's own past visits on this enrolment (any of their links).
CREATE OR REPLACE FUNCTION public.app_home_care_visit_own(l public.home_care_visit_links)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(x ORDER BY x ->> 'arrived_at' DESC), '[]'::jsonb) FROM (
    SELECT jsonb_build_object(
      'id', v.id, 'status', v.status,
      'arrived_at', coalesce(v.arrive ->> 'serverAt', v.arrive ->> 'deviceAt'),
      'left_at', v.leave ->> 'deviceAt',
      'duration_minutes', v.duration_minutes,
      'services_done', coalesce((SELECT jsonb_agg(i ->> 'text') FROM jsonb_array_elements(coalesce(v.services -> 'items', '[]'::jsonb)) i
                                  WHERE (i -> 'done') = 'true'::jsonb), '[]'::jsonb),
      'urgent', v.urgent, 'flags', to_jsonb(v.flags),
      'review_note', CASE WHEN v.status = 'queried' THEN v.review_note END) AS x
      FROM public.home_care_visits v
     WHERE v.enrolment_id = l.enrolment_id AND v.member_key = l.member_key
     ORDER BY v.created_at DESC
     LIMIT 40) q
$$;

CREATE OR REPLACE FUNCTION public.app_home_care_visit_open(p_token TEXT, p_pin TEXT)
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
  v_today INTEGER;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_home_care_client();
  SELECT * INTO l FROM public.home_care_visit_links WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  v_err := public.app_home_care_visit_gate(l, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;

  UPDATE public.home_care_visit_links
     SET access_count = access_count + 1, last_accessed_at = now(), failed_pin_attempts = 0, locked_until = NULL
   WHERE id = l.id;
  PERFORM public.app_home_care_visit_log(l.id, true, 'opened', c.ip, c.user_agent);
  SELECT count(*) INTO v_today FROM public.home_care_visits
   WHERE link_id = l.id AND (created_at AT TIME ZONE 'Africa/Lagos')::date = (now() AT TIME ZONE 'Africa/Lagos')::date;

  RETURN jsonb_build_object(
    'ok', true,
    'link', jsonb_build_object('member_name', l.member_name, 'shared_by', l.created_by_name, 'created_at', l.created_at,
                               'expires_at', l.expires_at, 'content_hash', l.content_hash, 'server_now', now(),
                               'today_count', v_today, 'daily_limit', 20),
    'snapshot', l.snapshot,
    'visits', public.app_home_care_visit_own(l));
END;
$$;

CREATE OR REPLACE FUNCTION public.app_home_care_visit_submit(p_token TEXT, p_pin TEXT, p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l public.home_care_visit_links%ROWTYPE;
  ex public.home_care_visits%ROWTYPE;
  c RECORD;
  v_err JSONB;
  v_problem TEXT;
  v_now TIMESTAMPTZ := now();
  doc JSONB;
  home JSONB;
  v_today INTEGER;
  c_max_per_day CONSTANT INTEGER := 20;
  a_pt JSONB;
  l_pt JSONB;
  v_flags TEXT[] := '{}';
  v_skew INTEGER;
  v_minutes INTEGER;
  v_planned INTEGER;
  v_services JSONB;
  v_flags_json JSONB;
  v_urgent BOOLEAN := false;
  v_id TEXT;
  v_sig TEXT;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_home_care_client();
  SELECT * INTO l FROM public.home_care_visit_links WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  v_err := public.app_home_care_visit_gate(l, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;

  v_problem := public.app_home_care_visit_problem(l, p_payload);
  IF v_problem IS NOT NULL THEN
    UPDATE public.home_care_visit_links SET failed_pin_attempts = 0 WHERE id = l.id;
    PERFORM public.app_home_care_visit_log(l.id, false, 'bad_payload', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
  END IF;

  doc := l.snapshot -> 'document';
  home := doc -> 'patient' -> 'home';
  SELECT * INTO ex FROM public.home_care_visits WHERE link_id = l.id AND client_visit_id = p_payload ->> 'clientVisitId' FOR UPDATE;

  -- Re-sent after it already reached us: answer as before, change nothing.
  IF FOUND AND (p_payload ->> 'phase' = 'arrive' OR ex.status <> 'in_progress') THEN
    PERFORM public.app_home_care_visit_log(l.id, true, 'resent', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', true, 'visit_id', ex.id, 'phase', p_payload ->> 'phase', 'already', true,
                              'server_at', coalesce(ex.submitted_at, ex.created_at), 'flags', to_jsonb(ex.flags), 'urgent', ex.urgent);
  END IF;

  IF NOT FOUND THEN
    SELECT count(*) INTO v_today FROM public.home_care_visits
     WHERE link_id = l.id AND (created_at AT TIME ZONE 'Africa/Lagos')::date = (v_now AT TIME ZONE 'Africa/Lagos')::date;
    IF v_today >= c_max_per_day THEN
      PERFORM public.app_home_care_visit_log(l.id, false, 'limit', c.ip, c.user_agent);
      RETURN jsonb_build_object('ok', false, 'error', 'limit');
    END IF;
  END IF;

  v_skew := round(extract(epoch FROM (v_now - (p_payload ->> 'deviceSubmittedAt')::timestamptz)))::integer;

  IF p_payload ->> 'phase' = 'arrive' THEN
    a_pt := public.app_home_care_visit_point(p_payload -> 'arrive', home, v_now, 'arrive');
    IF a_pt ->> 'flag' IS NOT NULL THEN v_flags := array_append(v_flags, a_pt ->> 'flag'); END IF;
    IF abs(v_skew) > 600 THEN v_flags := array_append(v_flags, 'clock'); END IF;
    INSERT INTO public.home_care_visits (client_visit_id, link_id, enrolment_id, patient_id, hospital_id, member_key, member_name,
                                         member_role, status, arrive, clock_skew_seconds, flags, device, ip, user_agent)
    VALUES (p_payload ->> 'clientVisitId', l.id, l.enrolment_id, l.patient_id, l.hospital_id, l.member_key, l.member_name,
            l.member_role, 'in_progress', a_pt - 'flag', v_skew, v_flags, left(p_payload ->> 'device', 300), c.ip, c.user_agent)
    RETURNING id INTO v_id;
    UPDATE public.home_care_visit_links SET failed_pin_attempts = 0, locked_until = NULL WHERE id = l.id;
    PERFORM public.app_home_care_visit_log(l.id, true, 'arrived', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', true, 'visit_id', v_id, 'phase', 'arrive', 'server_at', v_now,
                              'flags', to_jsonb(v_flags), 'distance_m', a_pt -> 'distanceM');
  END IF;

  -- complete: arrival (keeping the server's arrival time if it reached us), leaving, the rest.
  a_pt := public.app_home_care_visit_point(p_payload -> 'arrive', home, CASE WHEN ex.id IS NOT NULL THEN (ex.arrive ->> 'serverAt')::timestamptz END, 'arrive');
  l_pt := public.app_home_care_visit_point(p_payload -> 'leave', home, v_now, 'leave');
  IF a_pt ->> 'flag' IS NOT NULL THEN v_flags := array_append(v_flags, a_pt ->> 'flag'); END IF;
  IF l_pt ->> 'flag' IS NOT NULL AND NOT (l_pt ->> 'flag' = ANY (v_flags)) THEN v_flags := array_append(v_flags, l_pt ->> 'flag'); END IF;
  IF abs(v_skew) > 600 THEN v_flags := array_append(v_flags, 'clock'); END IF;
  IF v_now - ((p_payload -> 'leave' ->> 'deviceAt')::timestamptz + make_interval(secs => v_skew)) > interval '12 hours' THEN
    v_flags := array_append(v_flags, 'late_entry');
  END IF;
  v_minutes := round(extract(epoch FROM ((p_payload -> 'leave' ->> 'deviceAt')::timestamptz - (p_payload -> 'arrive' ->> 'deviceAt')::timestamptz)) / 60)::integer;
  v_planned := CASE WHEN jsonb_typeof(doc -> 'member' -> 'visitMinutes') = 'number' THEN (doc -> 'member' ->> 'visitMinutes')::numeric::integer END;
  IF v_planned IS NOT NULL AND v_planned > 0 AND v_minutes < v_planned * 0.5 THEN v_flags := array_append(v_flags, 'short_visit'); END IF;

  SELECT jsonb_build_object('items', coalesce(jsonb_agg(jsonb_build_object('id', s ->> 'id', 'text', s ->> 'text',
                              'done', (p_payload -> 'services' -> 'done') ? (s ->> 'id'))), '[]'::jsonb),
                            'other', nullif(btrim(coalesce(p_payload -> 'services' ->> 'other', '')), ''))
    INTO v_services FROM jsonb_array_elements(coalesce(doc -> 'services', '[]'::jsonb)) s;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', r ->> 'id', 'sign', r ->> 'sign', 'action', r ->> 'action',
                    'present', coalesce((SELECT (a -> 'present') = 'true'::jsonb FROM jsonb_array_elements(p_payload -> 'redFlags') a
                                          WHERE a ->> 'id' = r ->> 'id' LIMIT 1), false))), '[]'::jsonb)
    INTO v_flags_json FROM jsonb_array_elements(coalesce(doc -> 'redFlags', '[]'::jsonb)) r;
  v_urgent := EXISTS (SELECT 1 FROM jsonb_array_elements(v_flags_json) f WHERE (f -> 'present') = 'true'::jsonb);
  IF v_urgent THEN v_flags := array_append(v_flags, 'red_flag'); END IF;
  v_sig := p_payload -> 'confirmation' -> 'signature' ->> 'data';

  IF ex.id IS NULL THEN
    INSERT INTO public.home_care_visits (client_visit_id, link_id, enrolment_id, patient_id, hospital_id, member_key, member_name, member_role,
                                         status, arrive, created_at)
    VALUES (p_payload ->> 'clientVisitId', l.id, l.enrolment_id, l.patient_id, l.hospital_id, l.member_key, l.member_name, l.member_role,
            'in_progress', a_pt - 'flag', v_now)
    RETURNING id INTO v_id;
  ELSE
    v_id := ex.id;
  END IF;

  UPDATE public.home_care_visits SET
    status = 'submitted',
    arrive = a_pt - 'flag',
    leave = l_pt - 'flag',
    duration_minutes = v_minutes,
    planned_minutes = v_planned,
    device_submitted_at = (p_payload ->> 'deviceSubmittedAt')::timestamptz,
    submitted_at = v_now,
    clock_skew_seconds = v_skew,
    services = v_services,
    vitals = p_payload -> 'vitals',
    wound = p_payload -> 'wound',
    medicines = p_payload -> 'medicines',
    red_flags = v_flags_json,
    urgent = v_urgent,
    notes = nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''),
    handover = p_payload -> 'handover',
    confirmed_by_name = btrim(p_payload -> 'confirmation' ->> 'name'),
    confirmed_by_relationship = nullif(btrim(coalesce(p_payload -> 'confirmation' ->> 'relationship', '')), ''),
    signature = v_sig,
    flags = v_flags,
    device = left(p_payload ->> 'device', 300),
    ip = c.ip,
    user_agent = c.user_agent
  WHERE id = v_id;

  UPDATE public.home_care_visit_links
     SET visit_count = visit_count + 1, last_visit_at = v_now, failed_pin_attempts = 0, locked_until = NULL
   WHERE id = l.id;
  PERFORM public.app_home_care_visit_log(l.id, true, 'submitted', c.ip, c.user_agent);
  RETURN jsonb_build_object('ok', true, 'visit_id', v_id, 'phase', 'complete', 'server_at', v_now, 'flags', to_jsonb(v_flags),
                            'urgent', v_urgent, 'duration_minutes', v_minutes,
                            'arrive_distance_m', a_pt -> 'distanceM', 'leave_distance_m', l_pt -> 'distanceM');
END;
$$;

REVOKE ALL ON FUNCTION public.app_home_care_visit_links_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_visits_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_duty_events_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_reports_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_visit_log(TEXT, BOOLEAN, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_visit_gate(public.home_care_visit_links, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_distance_m(DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_visit_loc_ok(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_visit_time_ok(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_visit_num_ok(JSONB, NUMERIC, NUMERIC) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_visit_problem(public.home_care_visit_links, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_visit_point(JSONB, JSONB, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_visit_own(public.home_care_visit_links) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_visit_link_status(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_visit_open(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_visit_submit(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_home_care_visit_link_status(TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_home_care_visit_open(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_home_care_visit_submit(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;

COMMENT ON TABLE public.home_care_visit_links IS 'Visit-log links (one per home-care team member): PIN required, many visits, up to 120 days. Opened by anon only through app_home_care_visit_open() / app_home_care_visit_submit(); see supabase/migrations/20261206140000_home_care_visits.sql.';
COMMENT ON TABLE public.home_care_visits IS 'Home-care visits recorded at the patient''s home: arrival / leaving GPS and times, services, vitals, red flags, confirmation, flags; reviewed by the coordinator.';
COMMENT ON TABLE public.home_care_visit_link_log IS 'Every open / submit attempt on a visit-log link (written only by the app_home_care_visit_* functions).';
COMMENT ON TABLE public.home_care_duty_events IS 'WhatsApp chases and commendations sent to home-care team members, per duty.';
COMMENT ON TABLE public.home_care_reports IS 'Weekly home-care reports to the patient / family: drafted, approved and sent; unchanged once sent.';

NOTIFY pgrst, 'reload schema';
