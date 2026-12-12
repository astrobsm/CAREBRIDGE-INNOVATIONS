-- ============================================================================
-- Public website: AstroHealth Services - Home Care (/astrohealth)
--
-- WHAT THIS DOES, IN PLAIN ENGLISH
--   The practice gets a public website at https://<the app>/astrohealth. It
--   is edited inside the EMR (Settings -> Website). This file creates where
--   the website's words, pictures, events and enquiries are kept:
--
--     site_content     one row per part of the website (the top banner,
--                      services, how it works, FAQs, contact details, ...).
--                      Each row has a DRAFT (what the editor is working on)
--                      and a PUBLISHED copy (what the public sees). Pressing
--                      "Publish" copies every draft to published at once.
--     site_events      events and programmes (title, dates, place, summary,
--                      full write-up, cover picture, optional video, a
--                      registration link). Only rows marked published show.
--     site_media       a list of the pictures and videos uploaded for the
--                      website (the files themselves are in storage).
--     site_enquiries   messages sent from the website's enquiry form, with a
--                      status (new / contacted / closed) and staff notes.
--     site_enquiry_log every attempt to send the form (kept 30 days), only
--                      for the spam limits. Nobody reads it from the app.
--
--   A storage bucket "site-media" holds the uploaded pictures and videos.
--   Anyone may VIEW its files (the website shows them); only the editors
--   below may add, replace or remove them. One file may be at most 50 MB.
--
-- WHO MAY DO WHAT
--   Edit the website, publish it, manage events, uploads and enquiries: the
--   members who may manage home care (app_home_care_can_manage(): admins,
--   doctors and nurses who coordinate care; super_admin) - the same people
--   who manage staff ID cards. Other signed-in members may read the drafts
--   and events, but not the enquiries (they hold the public's phone numbers).
--
--   The public (anon) has NO access to any of these tables. It reaches them
--   only through two functions:
--     app_site_public()                 the PUBLISHED content and the
--                                       published events; never drafts.
--     app_site_enquiry_submit(payload)  sends one enquiry. Limits: a hidden
--                                       "website" field (bots fill it) and a
--                                       form filled in under 4 seconds are
--                                       thanked but not stored; at most 3
--                                       enquiries a day from one phone
--                                       number, 10 attempts an hour from one
--                                       internet address, and 30 enquiries
--                                       an hour in total; name 2-100
--                                       characters, phone 7-15 digits,
--                                       message 5-2000 characters.
--
-- New tables (classified in supabase/manual/20261020100000_hospital_scoping.sql):
--   site_content, site_events, site_media, site_enquiries   class 'members'
--     (practice-wide; writes narrowed by RESTRICTIVE app_site_* policies,
--     which survive re-applying the RLS lockdown and the hospital scoping)
--   site_enquiry_log                                        class 'service_only'
--
-- Additive and idempotent: safe to run and to re-run. Touches no existing
-- table. Run by hand in the Supabase SQL editor AFTER the home-care
-- migrations (it uses app_home_care_can_manage from
-- 20261208100000_home_care_settings_photos_reports.sql; without it nobody
-- can edit, and the public page still works).
-- ============================================================================

-- ── Who may edit the website ────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.app_site_can_edit()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ok BOOLEAN := false;
BEGIN
  IF to_regprocedure('public.is_app_member()') IS NULL
     OR to_regprocedure('public.app_home_care_can_manage()') IS NULL THEN
    RETURN false;
  END IF;
  EXECUTE 'SELECT public.is_app_member() AND public.app_home_care_can_manage()' INTO v_ok;
  RETURN coalesce(v_ok, false);
END;
$$;

-- The caller's internet address and browser (for the spam limits).
CREATE OR REPLACE FUNCTION public.app_site_client()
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

-- ── The website's words and pictures: one row per part, draft + published ──
CREATE TABLE IF NOT EXISTS public.site_content (
  key                    TEXT PRIMARY KEY,
  draft                  JSONB NOT NULL DEFAULT '{}'::jsonb,
  published              JSONB,
  draft_updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  draft_updated_by       TEXT,
  draft_updated_by_name  TEXT,
  published_at           TIMESTAMPTZ,
  published_by           TEXT,
  published_by_name      TEXT,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT site_content_key_chk CHECK (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  CONSTRAINT site_content_draft_chk CHECK (jsonb_typeof(draft) = 'object' AND octet_length(draft::text) <= 200000),
  CONSTRAINT site_content_published_chk CHECK (published IS NULL OR (jsonb_typeof(published) = 'object' AND octet_length(published::text) <= 200000)),
  CONSTRAINT site_content_names_chk CHECK (length(coalesce(draft_updated_by_name, '')) <= 120 AND length(coalesce(published_by_name, '')) <= 120)
);

-- ── Events and programmes ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.site_events (
  id                  TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  slug                TEXT NOT NULL,
  kind                TEXT NOT NULL DEFAULT 'event',
  title               TEXT NOT NULL,
  start_date          DATE NOT NULL,
  start_time          TEXT,
  end_date            DATE,
  end_time            TEXT,
  location            TEXT,
  summary             TEXT,
  description         TEXT,
  cover               JSONB,
  video               JSONB,
  registration_url    TEXT,
  registration_label  TEXT,
  published           BOOLEAN NOT NULL DEFAULT false,
  created_by          TEXT,
  created_by_name     TEXT,
  updated_by          TEXT,
  updated_by_name     TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT site_events_slug_key UNIQUE (slug),
  CONSTRAINT site_events_slug_chk CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 80),
  CONSTRAINT site_events_kind_chk CHECK (kind IN ('event', 'programme')),
  CONSTRAINT site_events_title_chk CHECK (length(btrim(title)) BETWEEN 1 AND 160),
  CONSTRAINT site_events_time_chk CHECK ((start_time IS NULL OR start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
                                         AND (end_time IS NULL OR end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')),
  CONSTRAINT site_events_dates_chk CHECK (end_date IS NULL OR end_date >= start_date),
  CONSTRAINT site_events_text_chk CHECK (length(coalesce(location, '')) <= 200 AND length(coalesce(summary, '')) <= 400
                                         AND length(coalesce(description, '')) <= 10000 AND length(coalesce(registration_label, '')) <= 60
                                         AND length(coalesce(created_by_name, '')) <= 120 AND length(coalesce(updated_by_name, '')) <= 120),
  CONSTRAINT site_events_link_chk CHECK (registration_url IS NULL OR (length(registration_url) <= 500 AND registration_url ~* '^(https?://|mailto:|tel:)')),
  CONSTRAINT site_events_media_chk CHECK ((cover IS NULL OR jsonb_typeof(cover) = 'object') AND (video IS NULL OR jsonb_typeof(video) = 'object')
                                          AND octet_length(coalesce(cover::text, '')) <= 4000 AND octet_length(coalesce(video::text, '')) <= 4000)
);
CREATE INDEX IF NOT EXISTS idx_site_events_published_start ON public.site_events (published, start_date DESC);

-- ── Uploaded pictures and videos (the files are in the site-media bucket) ──
CREATE TABLE IF NOT EXISTS public.site_media (
  id               TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  kind             TEXT NOT NULL,
  path             TEXT NOT NULL,
  small_path       TEXT,
  poster_path      TEXT,
  mime             TEXT NOT NULL,
  bytes            BIGINT NOT NULL DEFAULT 0,
  width            INTEGER,
  height           INTEGER,
  alt              TEXT,
  created_by       TEXT,
  created_by_name  TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT site_media_path_key UNIQUE (path),
  CONSTRAINT site_media_kind_chk CHECK (kind IN ('image', 'video')),
  CONSTRAINT site_media_path_chk CHECK (path ~ '^[A-Za-z0-9][A-Za-z0-9/_.-]{0,199}$' AND position('..' IN path) = 0
                                        AND (small_path IS NULL OR (small_path ~ '^[A-Za-z0-9][A-Za-z0-9/_.-]{0,199}$' AND position('..' IN small_path) = 0))
                                        AND (poster_path IS NULL OR (poster_path ~ '^[A-Za-z0-9][A-Za-z0-9/_.-]{0,199}$' AND position('..' IN poster_path) = 0))),
  CONSTRAINT site_media_mime_chk CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime')),
  CONSTRAINT site_media_bytes_chk CHECK (bytes BETWEEN 0 AND 52428800),
  CONSTRAINT site_media_text_chk CHECK (length(coalesce(alt, '')) <= 300 AND length(coalesce(created_by_name, '')) <= 120)
);
CREATE INDEX IF NOT EXISTS idx_site_media_created ON public.site_media (created_at DESC);

-- ── Enquiries from the website's form ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.site_enquiries (
  id               TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  reference        TEXT NOT NULL,
  name             TEXT NOT NULL,
  phone            TEXT NOT NULL,
  phone_key        TEXT NOT NULL,
  email            TEXT,
  topic            TEXT,
  area             TEXT,
  message          TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'new',
  notes            TEXT,
  handled_by       TEXT,
  handled_by_name  TEXT,
  ip               TEXT,
  user_agent       TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT site_enquiries_reference_key UNIQUE (reference),
  CONSTRAINT site_enquiries_status_chk CHECK (status IN ('new', 'contacted', 'closed')),
  CONSTRAINT site_enquiries_text_chk CHECK (length(name) BETWEEN 2 AND 100 AND length(phone) <= 30 AND length(phone_key) BETWEEN 7 AND 15
                                            AND length(coalesce(email, '')) <= 254 AND length(coalesce(topic, '')) <= 60
                                            AND length(coalesce(area, '')) <= 120 AND length(message) BETWEEN 5 AND 2000
                                            AND length(coalesce(notes, '')) <= 4000 AND length(coalesce(handled_by_name, '')) <= 120)
);
CREATE INDEX IF NOT EXISTS idx_site_enquiries_created ON public.site_enquiries (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_site_enquiries_phone ON public.site_enquiries (phone_key, created_at);

CREATE TABLE IF NOT EXISTS public.site_enquiry_log (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  ok          BOOLEAN NOT NULL,
  reason      TEXT NOT NULL,
  ip          TEXT,
  phone_key   TEXT,
  user_agent  TEXT,
  at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_site_enquiry_log_ip ON public.site_enquiry_log (ip, at);
CREATE INDEX IF NOT EXISTS idx_site_enquiry_log_at ON public.site_enquiry_log (at);

-- ── Guards on what a client may change ──────────────────────────────────────
-- site_content: the published copy changes only through app_site_publish().
CREATE OR REPLACE FUNCTION public.app_site_content_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF coalesce(current_setting('app.site_publishing', true), '') <> 'on' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.published := NULL;
      NEW.published_at := NULL;
      NEW.published_by := NULL;
      NEW.published_by_name := NULL;
    ELSE
      NEW.published := OLD.published;
      NEW.published_at := OLD.published_at;
      NEW.published_by := OLD.published_by;
      NEW.published_by_name := OLD.published_by_name;
    END IF;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
    NEW.draft_updated_at := now();
  ELSE
    NEW.key := OLD.key;
    NEW.created_at := OLD.created_at;
    IF NEW.draft IS DISTINCT FROM OLD.draft THEN
      NEW.draft_updated_at := now();
    ELSE
      NEW.draft_updated_at := OLD.draft_updated_at;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS app_site_content_guard ON public.site_content;
CREATE TRIGGER app_site_content_guard BEFORE INSERT OR UPDATE ON public.site_content
  FOR EACH ROW EXECUTE FUNCTION public.app_site_content_guard();

CREATE OR REPLACE FUNCTION public.app_site_events_stamp()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.slug := lower(btrim(NEW.slug));
  NEW.updated_at := now();
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
  ELSE
    NEW.created_at := OLD.created_at;
    NEW.created_by := OLD.created_by;
    NEW.created_by_name := OLD.created_by_name;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS app_site_events_stamp ON public.site_events;
CREATE TRIGGER app_site_events_stamp BEFORE INSERT OR UPDATE ON public.site_events
  FOR EACH ROW EXECUTE FUNCTION public.app_site_events_stamp();

-- site_enquiries: staff change only the status, the notes and who handled it.
CREATE OR REPLACE FUNCTION public.app_site_enquiries_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.id := OLD.id;
  NEW.reference := OLD.reference;
  NEW.name := OLD.name;
  NEW.phone := OLD.phone;
  NEW.phone_key := OLD.phone_key;
  NEW.email := OLD.email;
  NEW.topic := OLD.topic;
  NEW.area := OLD.area;
  NEW.message := OLD.message;
  NEW.ip := OLD.ip;
  NEW.user_agent := OLD.user_agent;
  NEW.created_at := OLD.created_at;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS app_site_enquiries_guard ON public.site_enquiries;
CREATE TRIGGER app_site_enquiries_guard BEFORE UPDATE ON public.site_enquiries
  FOR EACH ROW EXECUTE FUNCTION public.app_site_enquiries_guard();

-- ── Privileges ──────────────────────────────────────────────────────────────
REVOKE ALL ON public.site_content, public.site_events, public.site_media, public.site_enquiries, public.site_enquiry_log
  FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.site_content, public.site_events, public.site_media, public.site_enquiries, public.site_enquiry_log TO service_role;
GRANT SELECT ON public.site_content TO authenticated;
GRANT INSERT (key, draft, draft_updated_by, draft_updated_by_name) ON public.site_content TO authenticated;
GRANT UPDATE (key, draft, draft_updated_by, draft_updated_by_name) ON public.site_content TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.site_events TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.site_media TO authenticated;
GRANT SELECT, DELETE ON public.site_enquiries TO authenticated;
GRANT UPDATE (status, notes, handled_by, handled_by_name) ON public.site_enquiries TO authenticated;

-- ── Row level security ──────────────────────────────────────────────────────
DO $$
DECLARE
  t TEXT;
BEGIN
  -- Practice-wide tables: members read (as the lockdown would make them);
  -- the RESTRICTIVE policies below narrow every write to the editors.
  FOREACH t IN ARRAY ARRAY['site_content', 'site_events', 'site_media', 'site_enquiries'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS app_members_all ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS app_scoped_all ON public.%I', t);
    EXECUTE format('CREATE POLICY app_members_all ON public.%I FOR ALL TO authenticated '
                   'USING (public.is_app_member()) WITH CHECK (public.is_app_member())', t);
    EXECUTE format('DROP POLICY IF EXISTS app_site_edit_insert ON public.%I', t);
    EXECUTE format('CREATE POLICY app_site_edit_insert ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated '
                   'WITH CHECK (public.app_site_can_edit())', t);
    EXECUTE format('DROP POLICY IF EXISTS app_site_edit_update ON public.%I', t);
    EXECUTE format('CREATE POLICY app_site_edit_update ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated '
                   'USING (public.app_site_can_edit()) WITH CHECK (public.app_site_can_edit())', t);
    EXECUTE format('DROP POLICY IF EXISTS app_site_edit_delete ON public.%I', t);
    EXECUTE format('CREATE POLICY app_site_edit_delete ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated '
                   'USING (public.app_site_can_edit())', t);
  END LOOP;

  -- No client access at all to the attempts log.
  ALTER TABLE public.site_enquiry_log ENABLE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS app_members_all ON public.site_enquiry_log;
  DROP POLICY IF EXISTS app_scoped_all ON public.site_enquiry_log;
  DROP POLICY IF EXISTS app_server_only ON public.site_enquiry_log;
  CREATE POLICY app_server_only ON public.site_enquiry_log AS RESTRICTIVE FOR ALL TO authenticated USING (false) WITH CHECK (false);

  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('site_content',     'members',      NULL, NULL, NULL, NULL),
        ('site_events',      'members',      NULL, NULL, NULL, NULL),
        ('site_media',       'members',      NULL, NULL, NULL, NULL),
        ('site_enquiries',   'members',      NULL, NULL, NULL, NULL),
        ('site_enquiry_log', 'service_only', NULL, NULL, NULL, NULL)
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- Enquiries hold the public's phone numbers: only the editors read them, and
-- they arrive only through app_site_enquiry_submit().
DROP POLICY IF EXISTS app_site_enquiries_read ON public.site_enquiries;
CREATE POLICY app_site_enquiries_read ON public.site_enquiries AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.app_site_can_edit());
DROP POLICY IF EXISTS app_site_enquiries_no_insert ON public.site_enquiries;
CREATE POLICY app_site_enquiries_no_insert ON public.site_enquiries AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (false);
-- A draft is never deleted (an empty draft means "the starter text").
DROP POLICY IF EXISTS app_site_content_no_delete ON public.site_content;
CREATE POLICY app_site_content_no_delete ON public.site_content AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

-- ── Publish: every draft becomes the public copy, in one go ────────────────
CREATE OR REPLACE FUNCTION public.app_site_publish(p_actor_name TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_n INTEGER := 0;
  v_now TIMESTAMPTZ := now();
  v_uid TEXT;
BEGIN
  IF NOT public.app_site_can_edit() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'forbidden');
  END IF;
  IF to_regprocedure('auth.uid()') IS NOT NULL THEN
    EXECUTE 'SELECT auth.uid()::text' INTO v_uid;
  END IF;
  PERFORM set_config('app.site_publishing', 'on', true);
  UPDATE public.site_content
     SET published = draft,
         published_at = v_now,
         published_by = v_uid,
         published_by_name = left(nullif(btrim(coalesce(p_actor_name, '')), ''), 120)
   WHERE published IS DISTINCT FROM draft;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  PERFORM set_config('app.site_publishing', 'off', true);
  RETURN jsonb_build_object('ok', true, 'published', v_n, 'published_at', v_now);
END;
$$;

-- ── The public page's read: published content and published events only ───
CREATE OR REPLACE FUNCTION public.app_site_public()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'ok', true,
    'content', coalesce((SELECT jsonb_object_agg(c.key, c.published) FROM public.site_content c WHERE c.published IS NOT NULL), '{}'::jsonb),
    'published_at', (SELECT max(c.published_at) FROM public.site_content c WHERE c.published IS NOT NULL),
    'events', coalesce((
      SELECT jsonb_agg(e.j ORDER BY e.start_date DESC, e.slug)
        FROM (SELECT ev.start_date, ev.slug,
                     jsonb_build_object(
                       'slug', ev.slug, 'kind', ev.kind, 'title', ev.title,
                       'start_date', ev.start_date, 'start_time', ev.start_time,
                       'end_date', ev.end_date, 'end_time', ev.end_time,
                       'location', ev.location, 'summary', ev.summary, 'description', ev.description,
                       'cover', ev.cover, 'video', ev.video,
                       'registration_url', ev.registration_url, 'registration_label', ev.registration_label,
                       'updated_at', ev.updated_at) AS j
                FROM public.site_events ev
               WHERE ev.published IS TRUE
               ORDER BY ev.start_date DESC, ev.slug
               LIMIT 200) e), '[]'::jsonb)
  );
$$;

-- ── The enquiry form ────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.app_site_enquiry_submit(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c RECORD;
  v_ip TEXT;
  v_name TEXT;
  v_phone TEXT;
  v_key TEXT;
  v_email TEXT;
  v_topic TEXT;
  v_area TEXT;
  v_message TEXT;
  v_fill NUMERIC;
  v_ref TEXT;
  v_tries INTEGER := 0;
  v_now TIMESTAMPTZ := now();
  c_min_fill_seconds CONSTANT INTEGER := 4;
  c_ip_per_hour CONSTANT INTEGER := 10;
  c_phone_per_day CONSTANT INTEGER := 3;
  c_all_per_hour CONSTANT INTEGER := 30;
BEGIN
  SELECT * INTO c FROM public.app_site_client();
  v_ip := coalesce(c.ip, 'unknown');
  DELETE FROM public.site_enquiry_log WHERE at < v_now - interval '30 days';

  -- One internet address: at most 10 attempts an hour (every attempt counts).
  IF (SELECT count(*) FROM public.site_enquiry_log WHERE ip = v_ip AND at > v_now - interval '1 hour') >= c_ip_per_hour THEN
    INSERT INTO public.site_enquiry_log (ok, reason, ip, user_agent) VALUES (false, 'rate_limited_ip', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'rate_limited');
  END IF;

  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' OR octet_length(p_payload::text) > 8000
     OR EXISTS (SELECT 1 FROM jsonb_object_keys(p_payload) k
                 WHERE k NOT IN ('name', 'phone', 'email', 'topic', 'area', 'message', 'website', 'fillSeconds')) THEN
    INSERT INTO public.site_enquiry_log (ok, reason, ip, user_agent) VALUES (false, 'bad_payload', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'form');
  END IF;

  -- Honeypot, or too fast for a person: thank the bot, store nothing.
  BEGIN
    v_fill := (p_payload ->> 'fillSeconds')::numeric;
  EXCEPTION WHEN OTHERS THEN
    v_fill := NULL;
  END;
  IF btrim(coalesce(p_payload ->> 'website', '')) <> '' OR coalesce(v_fill, 0) < c_min_fill_seconds THEN
    INSERT INTO public.site_enquiry_log (ok, reason, ip, user_agent)
    VALUES (false, CASE WHEN btrim(coalesce(p_payload ->> 'website', '')) <> '' THEN 'honeypot' ELSE 'too_fast' END, v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', true, 'reference', 'ENQ-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6)), 'submitted_at', v_now);
  END IF;

  v_name := btrim(coalesce(p_payload ->> 'name', ''));
  v_phone := btrim(coalesce(p_payload ->> 'phone', ''));
  v_key := right(regexp_replace(v_phone, '[^0-9]', '', 'g'), 10);
  v_email := nullif(btrim(coalesce(p_payload ->> 'email', '')), '');
  v_topic := nullif(btrim(coalesce(p_payload ->> 'topic', '')), '');
  v_area := nullif(btrim(coalesce(p_payload ->> 'area', '')), '');
  v_message := btrim(coalesce(p_payload ->> 'message', ''));

  IF length(v_name) < 2 OR length(v_name) > 100 THEN
    INSERT INTO public.site_enquiry_log (ok, reason, ip, user_agent) VALUES (false, 'bad_payload', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'name');
  END IF;
  IF length(v_phone) > 30 OR v_phone !~ '^\+?[0-9 ()-]+$'
     OR length(regexp_replace(v_phone, '[^0-9]', '', 'g')) NOT BETWEEN 7 AND 15 THEN
    INSERT INTO public.site_enquiry_log (ok, reason, ip, user_agent) VALUES (false, 'bad_payload', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'phone');
  END IF;
  IF v_email IS NOT NULL AND (length(v_email) > 254 OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') THEN
    INSERT INTO public.site_enquiry_log (ok, reason, ip, user_agent) VALUES (false, 'bad_payload', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'email');
  END IF;
  IF length(coalesce(v_topic, '')) > 60 OR length(coalesce(v_area, '')) > 120 THEN
    INSERT INTO public.site_enquiry_log (ok, reason, ip, user_agent) VALUES (false, 'bad_payload', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', CASE WHEN length(coalesce(v_topic, '')) > 60 THEN 'topic' ELSE 'area' END);
  END IF;
  IF length(v_message) < 5 OR length(v_message) > 2000 THEN
    INSERT INTO public.site_enquiry_log (ok, reason, ip, user_agent) VALUES (false, 'bad_payload', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'message');
  END IF;

  -- One phone number: at most 3 enquiries a day.
  IF (SELECT count(*) FROM public.site_enquiries WHERE phone_key = v_key AND created_at > v_now - interval '1 day') >= c_phone_per_day THEN
    INSERT INTO public.site_enquiry_log (ok, reason, ip, phone_key, user_agent) VALUES (false, 'rate_limited_phone', v_ip, v_key, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'rate_limited');
  END IF;
  -- Everyone together: at most 30 enquiries an hour.
  IF (SELECT count(*) FROM public.site_enquiries WHERE created_at > v_now - interval '1 hour') >= c_all_per_hour THEN
    INSERT INTO public.site_enquiry_log (ok, reason, ip, phone_key, user_agent) VALUES (false, 'busy', v_ip, v_key, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'busy');
  END IF;

  LOOP
    v_tries := v_tries + 1;
    v_ref := 'ENQ-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
    BEGIN
      INSERT INTO public.site_enquiries (reference, name, phone, phone_key, email, topic, area, message, status, ip, user_agent, created_at, updated_at)
      VALUES (v_ref, v_name, v_phone, v_key, v_email, v_topic, v_area, v_message, 'new', c.ip, c.user_agent, v_now, v_now);
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      IF v_tries >= 5 THEN RAISE; END IF;
    END;
  END LOOP;

  INSERT INTO public.site_enquiry_log (ok, reason, ip, phone_key, user_agent) VALUES (true, 'stored', v_ip, v_key, c.user_agent);
  RETURN jsonb_build_object('ok', true, 'reference', v_ref, 'submitted_at', v_now);
END;
$$;

-- ── Function privileges ─────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.app_site_client() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_site_content_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_site_events_stamp() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_site_enquiries_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_site_can_edit() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_site_publish(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_site_public() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_site_enquiry_submit(JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_site_can_edit() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_site_publish(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_site_public() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_site_enquiry_submit(JSONB) TO anon, authenticated, service_role;

-- ── Storage: the site-media bucket (public read; editors write) ─────────────
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('site-media', 'site-media', true, 52428800,
            ARRAY['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime'])
    ON CONFLICT (id) DO UPDATE
      SET public = true,
          file_size_limit = EXCLUDED.file_size_limit,
          allowed_mime_types = EXCLUDED.allowed_mime_types;
  END IF;

  IF to_regclass('storage.objects') IS NOT NULL THEN
    DROP POLICY IF EXISTS app_site_media_read ON storage.objects;
    CREATE POLICY app_site_media_read ON storage.objects FOR SELECT TO authenticated
      USING (bucket_id = 'site-media' AND public.app_site_can_edit());
    DROP POLICY IF EXISTS app_site_media_insert ON storage.objects;
    CREATE POLICY app_site_media_insert ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'site-media' AND public.app_site_can_edit());
    DROP POLICY IF EXISTS app_site_media_update ON storage.objects;
    CREATE POLICY app_site_media_update ON storage.objects FOR UPDATE TO authenticated
      USING (bucket_id = 'site-media' AND public.app_site_can_edit())
      WITH CHECK (bucket_id = 'site-media' AND public.app_site_can_edit());
    DROP POLICY IF EXISTS app_site_media_delete ON storage.objects;
    CREATE POLICY app_site_media_delete ON storage.objects FOR DELETE TO authenticated
      USING (bucket_id = 'site-media' AND public.app_site_can_edit());
  END IF;
END $$;

COMMENT ON TABLE public.site_content IS 'The public website (/astrohealth): one row per part, draft + published. Clients write only the draft; app_site_publish() copies drafts to published. See supabase/migrations/20261220100000_public_site.sql.';
COMMENT ON TABLE public.site_events IS 'Events and programmes on the public website. Only published rows reach the public, through app_site_public().';
COMMENT ON TABLE public.site_media IS 'Pictures and videos uploaded for the public website (files in the site-media storage bucket).';
COMMENT ON TABLE public.site_enquiries IS 'Enquiries from the public website''s form. Written only by app_site_enquiry_submit(); read and handled by the website editors.';
COMMENT ON TABLE public.site_enquiry_log IS 'Every attempt on the website''s enquiry form, for the spam limits. No client access; pruned after 30 days.';

NOTIFY pgrst, 'reload schema';
