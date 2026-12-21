-- ============================================================================
-- Family briefing links (owner's request, 21 Dec 2026)
--
-- Staff share a patient's briefing slideshow with the family through a public
-- link protected by a 4-digit PIN. The link opens at most TWICE; after that
-- (or when it expires, at most 30 days, 7 by default, or is revoked) it no
-- longer opens, and staff make a new one if needed.
--
-- What the family sees is a FROZEN copy built on the staff device when the
-- link was made (src/domains/briefing/family/shareService.ts): the copy
-- without HIV and without any photograph (the same rule as the caregiver
-- links), read-only, without the presenter notes.
--
-- New tables (classified in supabase/manual/20261020100000_hospital_scoping.sql):
--   briefing_family_shares     one link: token hash, PIN hash and salt, the
--                              deck, openings used, PIN lock-out, expiry and
--                              revocation. Class 'patient'.
--   briefing_family_share_log  every open attempt: when, opened or why not,
--                              IP and user agent. Written only by the open
--                              function. Class 'parent'.
--
-- anon: NO table access. Two SECURITY DEFINER functions only:
--   app_family_briefing_status(p_token)       -> { ok, needs_pin, views_left } or { ok: false, error }
--   app_open_family_briefing(p_token, p_pin)  -> { ok, deck, share } or { ok: false, error }
-- A refused attempt never raises (that would roll back the log and the PIN
-- counters). Five wrong PINs in a row lock the link for 15 minutes; fifteen
-- in all revoke it. A correct PIN uses one of the two openings.
--
-- authenticated members: create, list and revoke links for patients they can
-- access (members-only now, hospital-scoped when scoping is on). Column
-- privileges keep the token hash, PIN hash, salt and the deck unreadable from
-- the API, and the counters writable only by the open function. No client
-- deletes a link or a log row.
--
-- Additive and idempotent: safe to run and to re-run. Run by hand in the
-- Supabase SQL editor. No pgcrypto: hashing uses the built-in sha256().
-- ============================================================================

BEGIN;

-- ── Tables ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.briefing_family_shares (
  id                   TEXT PRIMARY KEY,
  token_hash           TEXT NOT NULL,
  pin_hash             TEXT NOT NULL,
  pin_salt             TEXT NOT NULL,
  patient_id           TEXT NOT NULL,
  hospital_id          TEXT,
  setting              TEXT NOT NULL,
  scope_id             TEXT,                          -- the admission or enrolment the briefing was for
  patient_name         TEXT,
  family_name          TEXT,                          -- who it is for (shown to staff, and on the family's page)
  created_by           TEXT NOT NULL,
  created_by_name      TEXT,
  consent_confirmed_at TIMESTAMPTZ NOT NULL,          -- the patient (or guardian) agreed to share with this family member
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at           TIMESTAMPTZ NOT NULL,
  revoked_at           TIMESTAMPTZ,
  revoked_by           TEXT,
  revoked_reason       TEXT,                          -- 'revoked' (by a member) | 'pin_failures'
  deck                 JSONB NOT NULL,
  deck_at              TIMESTAMPTZ NOT NULL,
  max_views            INTEGER NOT NULL DEFAULT 2,
  view_count           INTEGER NOT NULL DEFAULT 0,
  last_viewed_at       TIMESTAMPTZ,
  failed_pin_attempts  INTEGER NOT NULL DEFAULT 0,
  pin_failures_total   INTEGER NOT NULL DEFAULT 0,
  locked_until         TIMESTAMPTZ,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT briefing_family_shares_token_hash_key UNIQUE (token_hash),
  CONSTRAINT briefing_family_shares_token_hash_chk CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT briefing_family_shares_pin_chk CHECK (pin_hash ~ '^[0-9a-f]{64}$' AND pin_salt ~ '^[0-9a-f]{16,64}$'),
  CONSTRAINT briefing_family_shares_setting_chk CHECK (setting IN ('ward', 'home_care')),
  CONSTRAINT briefing_family_shares_expiry_chk CHECK (expires_at > created_at),
  CONSTRAINT briefing_family_shares_deck_chk CHECK (
    coalesce(jsonb_typeof(deck), '') = 'object' AND coalesce(jsonb_typeof(deck -> 'slides'), '') = 'array'
    AND octet_length(deck::text) <= 600000),
  CONSTRAINT briefing_family_shares_views_chk CHECK (max_views = 2 AND view_count >= 0 AND view_count <= max_views),
  CONSTRAINT briefing_family_shares_counts_chk CHECK (failed_pin_attempts >= 0 AND pin_failures_total >= 0)
);
CREATE INDEX IF NOT EXISTS idx_briefing_family_shares_patient ON public.briefing_family_shares (patient_id);
CREATE INDEX IF NOT EXISTS idx_briefing_family_shares_created ON public.briefing_family_shares (created_at);

CREATE TABLE IF NOT EXISTS public.briefing_family_share_log (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  share_id    TEXT NOT NULL REFERENCES public.briefing_family_shares (id) ON DELETE CASCADE,
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  ok          BOOLEAN NOT NULL,
  reason      TEXT NOT NULL,                          -- opened | wrong_pin | pin_required | locked | used_up | expired | revoked
  ip          TEXT,
  user_agent  TEXT
);
CREATE INDEX IF NOT EXISTS idx_briefing_family_share_log_share ON public.briefing_family_share_log (share_id, at);

-- ── What a member may write ─────────────────────────────────────────────────
-- A link opens at most twice, lasts at most 30 days, starts unrevoked with
-- clean counters and is credited to the signed-in member. A member may only
-- revoke it afterwards: the deck, the patient and the counters never change
-- from the API.
CREATE OR REPLACE FUNCTION public.app_briefing_family_shares_guard()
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
    NEW.consent_confirmed_at := now();
    NEW.revoked_at := NULL;
    NEW.revoked_by := NULL;
    NEW.revoked_reason := NULL;
    NEW.max_views := 2;
    NEW.view_count := 0;
    NEW.last_viewed_at := NULL;
    NEW.failed_pin_attempts := 0;
    NEW.pin_failures_total := 0;
    NEW.locked_until := NULL;
    IF NEW.expires_at IS NULL OR NEW.expires_at <= now() OR NEW.expires_at > now() + interval '30 days 10 minutes' THEN
      RAISE EXCEPTION 'A family briefing link must expire within 30 days.' USING ERRCODE = '22023';
    END IF;
    IF NEW.deck_at IS NULL OR NEW.deck_at > now() + interval '10 minutes' THEN
      NEW.deck_at := now();
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE: only revoking (and the open function's counters, which run as
  -- the owner with the guard's checks below kept).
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
  NEW.id := OLD.id;
  NEW.token_hash := OLD.token_hash;
  NEW.pin_hash := OLD.pin_hash;
  NEW.pin_salt := OLD.pin_salt;
  NEW.patient_id := OLD.patient_id;
  NEW.setting := OLD.setting;
  NEW.deck := OLD.deck;
  NEW.deck_at := OLD.deck_at;
  NEW.max_views := OLD.max_views;
  NEW.created_at := OLD.created_at;
  NEW.created_by := OLD.created_by;
  NEW.consent_confirmed_at := OLD.consent_confirmed_at;
  NEW.expires_at := OLD.expires_at;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.app_briefing_family_shares_guard() FROM PUBLIC;
DROP TRIGGER IF EXISTS app_briefing_family_shares_guard ON public.briefing_family_shares;
CREATE TRIGGER app_briefing_family_shares_guard
  BEFORE INSERT OR UPDATE ON public.briefing_family_shares
  FOR EACH ROW EXECUTE FUNCTION public.app_briefing_family_shares_guard();

-- ── Privileges: anon nothing; members only the columns they need ────────────
REVOKE ALL ON public.briefing_family_shares FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.briefing_family_share_log FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.briefing_family_shares, public.briefing_family_share_log TO service_role;

GRANT SELECT (id, patient_id, hospital_id, setting, scope_id, patient_name, family_name, created_by, created_by_name,
              consent_confirmed_at, created_at, expires_at, revoked_at, revoked_by, revoked_reason, deck_at, max_views, view_count,
              last_viewed_at, failed_pin_attempts, pin_failures_total, locked_until, updated_at)
  ON public.briefing_family_shares TO authenticated;
GRANT INSERT (id, token_hash, pin_hash, pin_salt, patient_id, hospital_id, setting, scope_id, patient_name,
              family_name, created_by, created_by_name, consent_confirmed_at, expires_at, deck, deck_at)
  ON public.briefing_family_shares TO authenticated;
GRANT UPDATE (revoked_at, revoked_by, revoked_reason) ON public.briefing_family_shares TO authenticated;
GRANT SELECT ON public.briefing_family_share_log TO authenticated;

-- ── Row level security ──────────────────────────────────────────────────────
-- Scoped by patient when hospital scoping is on, members-only otherwise (the
-- same arrangement as patient_review_shares).
DO $$
DECLARE
  scoped BOOLEAN := false;
  expr TEXT := 'public.app_can_access_patient(patient_id::text, hospital_id::text)';
  child TEXT := 'public.is_app_member() AND EXISTS (SELECT 1 FROM public.briefing_family_shares s WHERE s.id = share_id)';
BEGIN
  IF to_regclass('app_private.access_policy_state') IS NOT NULL
     AND to_regprocedure('public.app_can_access_patient(text,text)') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM app_private.access_policy_state WHERE hospital_scoped IS TRUE)'
      INTO scoped;
  END IF;

  EXECUTE 'ALTER TABLE public.briefing_family_shares ENABLE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS app_members_all ON public.briefing_family_shares';
  EXECUTE 'DROP POLICY IF EXISTS app_scoped_all ON public.briefing_family_shares';
  IF scoped THEN
    EXECUTE format('CREATE POLICY app_scoped_all ON public.briefing_family_shares FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', expr, expr);
  ELSE
    EXECUTE 'CREATE POLICY app_members_all ON public.briefing_family_shares FOR ALL TO authenticated '
            'USING (public.is_app_member()) WITH CHECK (public.is_app_member())';
  END IF;

  EXECUTE 'ALTER TABLE public.briefing_family_share_log ENABLE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS app_members_all ON public.briefing_family_share_log';
  EXECUTE 'DROP POLICY IF EXISTS app_scoped_all ON public.briefing_family_share_log';
  IF scoped THEN
    EXECUTE format('CREATE POLICY app_scoped_all ON public.briefing_family_share_log FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', child, child);
  ELSE
    EXECUTE 'CREATE POLICY app_members_all ON public.briefing_family_share_log FOR ALL TO authenticated '
            'USING (public.is_app_member()) WITH CHECK (public.is_app_member())';
  END IF;

  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('briefing_family_shares',    'patient', 'patient_id', 'hospital_id', NULL,       NULL),
        ('briefing_family_share_log', 'parent',  NULL,         NULL,          'share_id', 'briefing_family_shares')
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

DROP POLICY IF EXISTS app_briefing_family_no_delete ON public.briefing_family_shares;
CREATE POLICY app_briefing_family_no_delete ON public.briefing_family_shares AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_briefing_family_log_no_insert ON public.briefing_family_share_log;
CREATE POLICY app_briefing_family_log_no_insert ON public.briefing_family_share_log AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (false);
DROP POLICY IF EXISTS app_briefing_family_log_no_update ON public.briefing_family_share_log;
CREATE POLICY app_briefing_family_log_no_update ON public.briefing_family_share_log AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_briefing_family_log_no_delete ON public.briefing_family_share_log;
CREATE POLICY app_briefing_family_log_no_delete ON public.briefing_family_share_log AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

-- ── The two functions the family's page calls ───────────────────────────────
-- An unknown, expired or revoked link gets the same answer ('invalid'), so a
-- caller learns nothing about which it was. Only a holder of the real link is
-- told it was used up.

-- Whether the link can still open, and how many openings are left. Changes
-- nothing, logs nothing, needs no PIN.
CREATE OR REPLACE FUNCTION public.app_family_briefing_status(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s public.briefing_family_shares%ROWTYPE;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO s FROM public.briefing_family_shares
   WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  IF NOT FOUND OR s.revoked_at IS NOT NULL OR s.expires_at <= now() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  IF s.view_count >= s.max_views THEN
    RETURN jsonb_build_object('ok', false, 'error', 'used_up');
  END IF;
  RETURN jsonb_build_object('ok', true, 'needs_pin', true, 'views_left', s.max_views - s.view_count,
                            'locked_until', CASE WHEN s.locked_until > now() THEN s.locked_until END);
END;
$$;

-- Open the link: check it, check the PIN, use one opening, log the attempt,
-- return the deck. The row is locked FOR UPDATE, so two openings at once
-- cannot both slip past the count.
CREATE OR REPLACE FUNCTION public.app_open_family_briefing(p_token TEXT, p_pin TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s public.briefing_family_shares%ROWTYPE;
  v_headers JSON;
  v_ip TEXT;
  v_ua TEXT;
  v_fail INTEGER;
  v_total INTEGER;
  c_max_consecutive CONSTANT INTEGER := 5;
  c_lock CONSTANT INTERVAL := interval '15 minutes';
  c_max_total CONSTANT INTEGER := 15;
BEGIN
  BEGIN
    v_headers := nullif(current_setting('request.headers', true), '')::json;
  EXCEPTION WHEN OTHERS THEN
    v_headers := NULL;
  END;
  v_ip := nullif(left(btrim(split_part(coalesce(v_headers ->> 'x-forwarded-for', v_headers ->> 'cf-connecting-ip', v_headers ->> 'x-real-ip', ''), ',', 1)), 64), '');
  v_ua := left(v_headers ->> 'user-agent', 300);

  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO s FROM public.briefing_family_shares
   WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;

  IF s.revoked_at IS NOT NULL OR s.expires_at <= now() THEN
    INSERT INTO public.briefing_family_share_log (share_id, ok, reason, ip, user_agent)
    VALUES (s.id, false, CASE WHEN s.revoked_at IS NOT NULL THEN 'revoked' ELSE 'expired' END, v_ip, v_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  IF s.view_count >= s.max_views THEN
    INSERT INTO public.briefing_family_share_log (share_id, ok, reason, ip, user_agent)
    VALUES (s.id, false, 'used_up', v_ip, v_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'used_up');
  END IF;
  IF s.locked_until IS NOT NULL AND s.locked_until > now() THEN
    INSERT INTO public.briefing_family_share_log (share_id, ok, reason, ip, user_agent)
    VALUES (s.id, false, 'locked', v_ip, v_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'locked', 'locked_until', s.locked_until);
  END IF;
  IF p_pin IS NULL OR btrim(p_pin) = '' THEN
    INSERT INTO public.briefing_family_share_log (share_id, ok, reason, ip, user_agent)
    VALUES (s.id, false, 'pin_required', v_ip, v_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'pin_required');
  END IF;
  IF btrim(p_pin) !~ '^[0-9]{4}$'
     OR encode(sha256(convert_to(s.pin_salt || ':' || btrim(p_pin), 'UTF8')), 'hex') <> s.pin_hash THEN
    v_fail := s.failed_pin_attempts + 1;
    v_total := s.pin_failures_total + 1;
    INSERT INTO public.briefing_family_share_log (share_id, ok, reason, ip, user_agent)
    VALUES (s.id, false, 'wrong_pin', v_ip, v_ua);
    IF v_total >= c_max_total THEN
      -- Too many guesses in all: the link is finished; staff make a new one.
      UPDATE public.briefing_family_shares
         SET failed_pin_attempts = 0, pin_failures_total = v_total, locked_until = NULL,
             revoked_at = now(), revoked_reason = 'pin_failures'
       WHERE id = s.id;
      RETURN jsonb_build_object('ok', false, 'error', 'invalid');
    ELSIF v_fail >= c_max_consecutive THEN
      UPDATE public.briefing_family_shares
         SET failed_pin_attempts = 0, pin_failures_total = v_total, locked_until = now() + c_lock
       WHERE id = s.id;
      RETURN jsonb_build_object('ok', false, 'error', 'locked', 'locked_until', now() + c_lock);
    END IF;
    UPDATE public.briefing_family_shares
       SET failed_pin_attempts = v_fail, pin_failures_total = v_total
     WHERE id = s.id;
    RETURN jsonb_build_object('ok', false, 'error', 'wrong_pin', 'attempts_left', c_max_consecutive - v_fail);
  END IF;

  UPDATE public.briefing_family_shares
     SET view_count = view_count + 1, last_viewed_at = now(), failed_pin_attempts = 0, locked_until = NULL
   WHERE id = s.id;
  INSERT INTO public.briefing_family_share_log (share_id, ok, reason, ip, user_agent)
  VALUES (s.id, true, 'opened', v_ip, v_ua);

  RETURN jsonb_build_object(
    'ok', true,
    'deck', s.deck,
    'share', jsonb_build_object(
      'patient_name', s.patient_name,
      'family_name', s.family_name,
      'shared_by', s.created_by_name,
      'deck_at', s.deck_at,
      'expires_at', s.expires_at,
      'view_number', s.view_count + 1,
      'max_views', s.max_views));
END;
$$;

REVOKE ALL ON FUNCTION public.app_family_briefing_status(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_open_family_briefing(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_family_briefing_status(TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_open_family_briefing(TEXT, TEXT) TO anon, authenticated, service_role;

COMMENT ON TABLE public.briefing_family_shares IS
  'Family briefing links: PIN-protected, open at most twice, frozen deck without HIV or photos. Opened by anon only through app_open_family_briefing(); see supabase/migrations/20270102100000_briefing_family_shares.sql.';
COMMENT ON TABLE public.briefing_family_share_log IS 'Every open attempt on a family briefing link (written only by app_open_family_briefing).';

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Check: the tables, the two functions the family's page calls, and that anon cannot read either table.
SELECT 'briefing_family_shares' AS item, to_regclass('public.briefing_family_shares') IS NOT NULL AS present
UNION ALL SELECT 'briefing_family_share_log', to_regclass('public.briefing_family_share_log') IS NOT NULL
UNION ALL SELECT 'app_family_briefing_status', to_regprocedure('public.app_family_briefing_status(text)') IS NOT NULL
UNION ALL SELECT 'app_open_family_briefing', to_regprocedure('public.app_open_family_briefing(text,text)') IS NOT NULL
UNION ALL SELECT 'anon cannot read the links', NOT has_table_privilege('anon', 'public.briefing_family_shares', 'SELECT')
UNION ALL SELECT 'anon cannot read the log', NOT has_table_privilege('anon', 'public.briefing_family_share_log', 'SELECT');
