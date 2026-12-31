-- ============================================================================
-- Translation check links (owner's request, 30 Dec 2026; built 31 Dec 2026)
--
-- One link and PIN per handout language (Nigerian Pidgin, Igbo, Yoruba,
-- Hausa), open for 7 days; a new link for the same language replaces the old
-- one ("renew"). A fluent speaker opens it, sees the English beside the
-- translation line by line, and for each line either ticks it correct or types
-- a correction, giving their name. Nothing they send changes a handout: the
-- owner approves or rejects each correction in the app (Settings), and only an
-- approved correction replaces the printed text. A language's handouts lose
-- the "have a fluent speaker check this" note once every line they use is
-- ticked correct or carries an approved correction.
--
-- The lines themselves live in the app (the handout wording files); the
-- server stores only what the checker sent, with the English and the
-- translation exactly as they were shown, so a later change of wording makes
-- an old tick stale instead of silently confirming new text.
--
-- New tables (both class 'hospital'):
--   translation_check_links    token hash, PIN hash, language, who made it,
--                              expiry (1 to 7 days), counters, lock-out.
--   translation_check_reviews  every tick or correction sent on a link, and
--                              the owner's decision on a correction.
--   translation_check_log      every open / send attempt.
--
-- anon: NO table access. Three SECURITY DEFINER functions only:
--   app_translation_check_status(p_token)               -> { needs_pin, expired_or_invalid, language }
--   app_translation_check_open(p_token, p_pin)          -> the language and the checks already sent for it
--   app_translation_check_submit(p_token, p_pin, p_review) -> { ok, review_id } or a reason
-- Token kept as sha256; PIN (4 digits) as sha256(salt || ':' || pin), the
-- same scheme as the nurse links. Five wrong PINs lock the link for 15
-- minutes; fifteen in all withdraw it. At most 3000 lines sent per link per
-- Lagos day. Each line carries the phone's own id: re-sending is harmless.
--
-- Members (signed in): read links and reviews; make and withdraw links;
-- decide a correction (approved / rejected, with the text to print). Nothing
-- is ever deleted.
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
CREATE TABLE IF NOT EXISTS public.translation_check_links (
  id                   TEXT PRIMARY KEY,
  token_hash           TEXT NOT NULL,
  pin_hash             TEXT NOT NULL,
  pin_salt             TEXT NOT NULL,
  hospital_id          TEXT,
  language             TEXT NOT NULL,
  checker_label        TEXT,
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
  review_count         INTEGER NOT NULL DEFAULT 0,
  last_review_at       TIMESTAMPTZ,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT translation_check_links_token_hash_key UNIQUE (token_hash),
  CONSTRAINT translation_check_links_token_hash_chk CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT translation_check_links_pin_chk CHECK (pin_hash ~ '^[0-9a-f]{64}$' AND pin_salt ~ '^[0-9a-f]{16,64}$'),
  CONSTRAINT translation_check_links_language_chk CHECK (language IN ('pcm', 'ig', 'yo', 'ha')),
  CONSTRAINT translation_check_links_label_chk CHECK (checker_label IS NULL OR length(btrim(checker_label)) BETWEEN 1 AND 120),
  CONSTRAINT translation_check_links_expiry_chk CHECK (expires_at > created_at),
  CONSTRAINT translation_check_links_counts_chk CHECK (access_count >= 0 AND failed_pin_attempts >= 0 AND pin_failures_total >= 0 AND review_count >= 0)
);
CREATE INDEX IF NOT EXISTS idx_translation_check_links_hospital ON public.translation_check_links (hospital_id, language, created_at);

CREATE TABLE IF NOT EXISTS public.translation_check_reviews (
  id                  TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  client_review_id    TEXT NOT NULL,
  link_id             TEXT NOT NULL REFERENCES public.translation_check_links (id) ON DELETE RESTRICT,
  hospital_id         TEXT,
  language            TEXT NOT NULL,
  string_key          TEXT NOT NULL,
  english_text        TEXT NOT NULL,
  shown_text          TEXT NOT NULL,
  verdict             TEXT NOT NULL,                   -- 'correct' | 'correction'
  correction_text     TEXT,
  checker_name        TEXT NOT NULL,
  ip                  TEXT,
  user_agent          TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  decision            TEXT,                            -- NULL (waiting) | 'approved' | 'rejected'; corrections only
  approved_text       TEXT,
  decided_by          TEXT,
  decided_by_name     TEXT,
  decided_at          TIMESTAMPTZ,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT translation_check_reviews_client_key UNIQUE (link_id, client_review_id),
  CONSTRAINT translation_check_reviews_language_chk CHECK (language IN ('pcm', 'ig', 'yo', 'ha')),
  CONSTRAINT translation_check_reviews_key_chk CHECK (string_key ~ '^[A-Za-z0-9_.]{1,160}$'),
  CONSTRAINT translation_check_reviews_verdict_chk CHECK (verdict IN ('correct', 'correction')),
  CONSTRAINT translation_check_reviews_correction_chk CHECK (
    (verdict = 'correct' AND correction_text IS NULL)
    OR (verdict = 'correction' AND correction_text IS NOT NULL AND length(btrim(correction_text)) BETWEEN 1 AND 2000)),
  CONSTRAINT translation_check_reviews_text_chk CHECK (length(english_text) BETWEEN 1 AND 2000 AND length(shown_text) BETWEEN 1 AND 2000),
  CONSTRAINT translation_check_reviews_name_chk CHECK (length(btrim(checker_name)) BETWEEN 1 AND 120),
  CONSTRAINT translation_check_reviews_decision_chk CHECK (
    (decision IS NULL AND approved_text IS NULL)
    OR (verdict = 'correction' AND decision = 'rejected' AND approved_text IS NULL)
    OR (verdict = 'correction' AND decision = 'approved' AND approved_text IS NOT NULL AND length(btrim(approved_text)) BETWEEN 1 AND 2000))
);
CREATE INDEX IF NOT EXISTS idx_translation_check_reviews_lang ON public.translation_check_reviews (hospital_id, language, string_key, created_at);
CREATE INDEX IF NOT EXISTS idx_translation_check_reviews_link ON public.translation_check_reviews (link_id, created_at);

CREATE TABLE IF NOT EXISTS public.translation_check_log (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  link_id     TEXT NOT NULL REFERENCES public.translation_check_links (id) ON DELETE CASCADE,
  hospital_id TEXT,
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  ok          BOOLEAN NOT NULL,
  reason      TEXT NOT NULL,
  ip          TEXT,
  user_agent  TEXT
);
CREATE INDEX IF NOT EXISTS idx_translation_check_log_link ON public.translation_check_log (link_id, at);

-- ── Server-side rules for what members write ────────────────────────────────

-- Links: credited to the signed-in member, start clean, expiry clamped (1 to
-- 7 days, 7 when not given); a new link for the same language (and hospital)
-- replaces the old; once withdrawn it stays withdrawn; who, the language and
-- the hashes never change.
CREATE OR REPLACE FUNCTION public.app_translation_check_links_guard()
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
    NEW.checker_label := nullif(btrim(coalesce(NEW.checker_label, '')), '');
    IF NEW.expires_at IS NULL OR NEW.expires_at < now() + interval '1 day' OR NEW.expires_at > now() + interval '7 days' THEN
      NEW.expires_at := now() + interval '7 days';
    END IF;
    NEW.revoked_at := NULL; NEW.revoked_by := NULL; NEW.revoked_reason := NULL;
    NEW.access_count := 0; NEW.last_accessed_at := NULL;
    NEW.failed_pin_attempts := 0; NEW.pin_failures_total := 0; NEW.locked_until := NULL;
    NEW.review_count := 0; NEW.last_review_at := NULL;
    UPDATE public.translation_check_links
       SET revoked_at = now(), revoked_reason = 'replaced'
     WHERE revoked_at IS NULL AND id <> NEW.id AND language = NEW.language
       AND hospital_id IS NOT DISTINCT FROM NEW.hospital_id;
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
  NEW.id := OLD.id;
  NEW.token_hash := OLD.token_hash; NEW.pin_hash := OLD.pin_hash; NEW.pin_salt := OLD.pin_salt;
  NEW.language := OLD.language; NEW.hospital_id := OLD.hospital_id; NEW.checker_label := OLD.checker_label;
  NEW.created_at := OLD.created_at; NEW.created_by := OLD.created_by; NEW.created_by_name := OLD.created_by_name;
  NEW.expires_at := OLD.expires_at;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.app_translation_check_links_guard() FROM PUBLIC;
DROP TRIGGER IF EXISTS app_translation_check_links_guard ON public.translation_check_links;
CREATE TRIGGER app_translation_check_links_guard
  BEFORE INSERT OR UPDATE ON public.translation_check_links
  FOR EACH ROW EXECUTE FUNCTION public.app_translation_check_links_guard();

-- Reviews: only the decision can be written by a member, only on a
-- correction, credited to the signed-in member; what the checker sent never
-- changes. (Inserts come only from app_translation_check_submit.)
CREATE OR REPLACE FUNCTION public.app_translation_check_reviews_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now(); NEW.updated_at := now();
    NEW.decision := NULL; NEW.approved_text := NULL; NEW.decided_by := NULL; NEW.decided_by_name := NULL; NEW.decided_at := NULL;
    RETURN NEW;
  END IF;
  IF to_regprocedure('public.app_user_id()') IS NOT NULL THEN
    EXECUTE 'SELECT public.app_user_id()' INTO v_me;
  END IF;
  NEW.id := OLD.id; NEW.client_review_id := OLD.client_review_id; NEW.link_id := OLD.link_id; NEW.hospital_id := OLD.hospital_id;
  NEW.language := OLD.language; NEW.string_key := OLD.string_key; NEW.english_text := OLD.english_text; NEW.shown_text := OLD.shown_text;
  NEW.verdict := OLD.verdict; NEW.correction_text := OLD.correction_text; NEW.checker_name := OLD.checker_name;
  NEW.ip := OLD.ip; NEW.user_agent := OLD.user_agent; NEW.created_at := OLD.created_at;
  NEW.updated_at := now();
  IF OLD.verdict <> 'correction' THEN
    NEW.decision := NULL; NEW.approved_text := NULL; NEW.decided_by := NULL; NEW.decided_by_name := NULL; NEW.decided_at := NULL;
    RETURN NEW;
  END IF;
  IF NEW.decision IS DISTINCT FROM OLD.decision OR NEW.approved_text IS DISTINCT FROM OLD.approved_text THEN
    IF NEW.decision IS NOT NULL AND NEW.decision NOT IN ('approved', 'rejected') THEN
      RAISE EXCEPTION 'translation_check_bad_decision: approved or rejected only' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.decision = 'rejected' OR NEW.decision IS NULL THEN NEW.approved_text := NULL; END IF;
    IF NEW.decision = 'approved' THEN NEW.approved_text := btrim(coalesce(NEW.approved_text, OLD.correction_text)); END IF;
    NEW.decided_at := CASE WHEN NEW.decision IS NULL THEN NULL ELSE now() END;
    NEW.decided_by := CASE WHEN NEW.decision IS NULL THEN NULL ELSE coalesce(v_me, NEW.decided_by) END;
    IF NEW.decision IS NULL THEN NEW.decided_by_name := NULL; END IF;
  ELSE
    NEW.decided_at := OLD.decided_at; NEW.decided_by := OLD.decided_by; NEW.decided_by_name := OLD.decided_by_name;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.app_translation_check_reviews_guard() FROM PUBLIC;
DROP TRIGGER IF EXISTS app_translation_check_reviews_guard ON public.translation_check_reviews;
CREATE TRIGGER app_translation_check_reviews_guard
  BEFORE INSERT OR UPDATE ON public.translation_check_reviews
  FOR EACH ROW EXECUTE FUNCTION public.app_translation_check_reviews_guard();

-- ── Access ──────────────────────────────────────────────────────────────────
REVOKE ALL ON public.translation_check_links FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.translation_check_reviews FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.translation_check_log FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.translation_check_links, public.translation_check_reviews, public.translation_check_log TO service_role;

-- Never readable from the API: token_hash, pin_hash, pin_salt.
GRANT SELECT (id, hospital_id, language, checker_label, created_by, created_by_name, created_at, expires_at, revoked_at, revoked_by,
              revoked_reason, access_count, last_accessed_at, pin_failures_total, locked_until, review_count, last_review_at, updated_at)
  ON public.translation_check_links TO authenticated;
GRANT INSERT (id, token_hash, pin_hash, pin_salt, hospital_id, language, checker_label, created_by, created_by_name, expires_at)
  ON public.translation_check_links TO authenticated;
GRANT UPDATE (revoked_at, revoked_by, revoked_reason) ON public.translation_check_links TO authenticated;
GRANT SELECT (id, client_review_id, link_id, hospital_id, language, string_key, english_text, shown_text, verdict, correction_text,
              checker_name, created_at, decision, approved_text, decided_by, decided_by_name, decided_at, updated_at)
  ON public.translation_check_reviews TO authenticated;
GRANT UPDATE (decision, approved_text, decided_by, decided_by_name) ON public.translation_check_reviews TO authenticated;
GRANT SELECT ON public.translation_check_log TO authenticated;

DO $$
DECLARE
  scoped BOOLEAN := false;
  hexpr TEXT := 'public.app_can_access_hospital(hospital_id::text)';
  t TEXT;
BEGIN
  IF to_regclass('app_private.access_policy_state') IS NOT NULL
     AND to_regprocedure('public.app_can_access_hospital(text)') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM app_private.access_policy_state WHERE hospital_scoped IS TRUE)'
      INTO scoped;
  END IF;

  FOREACH t IN ARRAY ARRAY['translation_check_links', 'translation_check_reviews', 'translation_check_log'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS app_members_all ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS app_scoped_all ON public.%I', t);
    IF NOT scoped THEN
      EXECUTE format('CREATE POLICY app_members_all ON public.%I FOR ALL TO authenticated '
                     'USING (public.is_app_member()) WITH CHECK (public.is_app_member())', t);
    ELSE
      EXECUTE format('CREATE POLICY app_scoped_all ON public.%I FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', t, hexpr, hexpr);
    END IF;
  END LOOP;

  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('translation_check_links',   'hospital', NULL, 'hospital_id', NULL, NULL),
        ('translation_check_reviews', 'hospital', NULL, 'hospital_id', NULL, NULL),
        ('translation_check_log',     'hospital', NULL, 'hospital_id', NULL, NULL)
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- Nothing here is deleted by a client; only the SECURITY DEFINER functions
-- write reviews and the log.
DROP POLICY IF EXISTS app_translation_check_links_no_delete ON public.translation_check_links;
CREATE POLICY app_translation_check_links_no_delete ON public.translation_check_links AS RESTRICTIVE FOR DELETE TO authenticated USING (false);
DROP POLICY IF EXISTS app_translation_check_reviews_no_insert ON public.translation_check_reviews;
CREATE POLICY app_translation_check_reviews_no_insert ON public.translation_check_reviews AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS app_translation_check_reviews_no_delete ON public.translation_check_reviews;
CREATE POLICY app_translation_check_reviews_no_delete ON public.translation_check_reviews AS RESTRICTIVE FOR DELETE TO authenticated USING (false);
DROP POLICY IF EXISTS app_translation_check_log_no_insert ON public.translation_check_log;
CREATE POLICY app_translation_check_log_no_insert ON public.translation_check_log AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS app_translation_check_log_no_update ON public.translation_check_log;
CREATE POLICY app_translation_check_log_no_update ON public.translation_check_log AS RESTRICTIVE FOR UPDATE TO authenticated USING (false);
DROP POLICY IF EXISTS app_translation_check_log_no_delete ON public.translation_check_log;
CREATE POLICY app_translation_check_log_no_delete ON public.translation_check_log AS RESTRICTIVE FOR DELETE TO authenticated USING (false);

-- ── Internal helpers (not callable by anon or members) ──────────────────────

CREATE OR REPLACE FUNCTION public.app_translation_check_logit(p_link TEXT, p_ok BOOLEAN, p_reason TEXT, p_ip TEXT, p_ua TEXT)
RETURNS VOID
LANGUAGE sql
VOLATILE
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.translation_check_log (link_id, hospital_id, ok, reason, ip, user_agent)
  SELECT p_link, l.hospital_id, p_ok, p_reason, p_ip, p_ua FROM public.translation_check_links l WHERE l.id = p_link;
$$;

-- Check the link and the PIN of an already locked (FOR UPDATE) link row. NULL = the PIN is right.
CREATE OR REPLACE FUNCTION public.app_translation_check_gate(l public.translation_check_links, p_pin TEXT, p_ip TEXT, p_ua TEXT)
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
    PERFORM public.app_translation_check_logit(l.id, false, CASE WHEN l.revoked_at IS NOT NULL THEN 'revoked' ELSE 'expired' END, p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  IF l.locked_until IS NOT NULL AND l.locked_until > now() THEN
    PERFORM public.app_translation_check_logit(l.id, false, 'locked', p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'locked', 'locked_until', l.locked_until);
  END IF;
  IF p_pin IS NULL OR btrim(p_pin) = '' THEN
    PERFORM public.app_translation_check_logit(l.id, false, 'pin_required', p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'pin_required');
  END IF;
  IF btrim(p_pin) ~ '^[0-9]{4}$'
     AND encode(sha256(convert_to(l.pin_salt || ':' || btrim(p_pin), 'UTF8')), 'hex') = l.pin_hash THEN
    RETURN NULL;
  END IF;
  v_fail := l.failed_pin_attempts + 1;
  v_total := l.pin_failures_total + 1;
  PERFORM public.app_translation_check_logit(l.id, false, 'wrong_pin', p_ip, p_ua);
  IF v_total >= 15 THEN
    UPDATE public.translation_check_links
       SET failed_pin_attempts = 0, pin_failures_total = v_total, locked_until = NULL, revoked_at = now(), revoked_reason = 'pin_failures'
     WHERE id = l.id;
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  ELSIF v_fail >= 5 THEN
    UPDATE public.translation_check_links SET failed_pin_attempts = 0, pin_failures_total = v_total, locked_until = now() + interval '15 minutes' WHERE id = l.id;
    RETURN jsonb_build_object('ok', false, 'error', 'locked', 'locked_until', now() + interval '15 minutes');
  END IF;
  UPDATE public.translation_check_links SET failed_pin_attempts = v_fail, pin_failures_total = v_total WHERE id = l.id;
  RETURN jsonb_build_object('ok', false, 'error', 'wrong_pin', 'attempts_left', 5 - v_fail);
END;
$$;

-- The checks already sent for this language (all links of the same hospital):
-- the newest per line, plus the newest approved correction per line.
CREATE OR REPLACE FUNCTION public.app_translation_check_state(p_hospital TEXT, p_language TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'latest', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'key', r.string_key, 'english', r.english_text, 'shown', r.shown_text, 'verdict', r.verdict,
               'correction', r.correction_text, 'decision', r.decision, 'checker', r.checker_name, 'at', r.created_at)
             ORDER BY r.string_key)
        FROM (SELECT DISTINCT ON (string_key) * FROM public.translation_check_reviews
               WHERE language = p_language AND hospital_id IS NOT DISTINCT FROM p_hospital
               ORDER BY string_key, created_at DESC, id DESC) r), '[]'::jsonb),
    'approved', coalesce((
      SELECT jsonb_agg(jsonb_build_object('key', a.string_key, 'english', a.english_text, 'text', a.approved_text, 'at', a.decided_at)
             ORDER BY a.string_key)
        FROM (SELECT DISTINCT ON (string_key) * FROM public.translation_check_reviews
               WHERE language = p_language AND hospital_id IS NOT DISTINCT FROM p_hospital AND decision = 'approved'
               ORDER BY string_key, decided_at DESC, id DESC) a), '[]'::jsonb)
  );
$$;

-- ── The checker's three functions (anon) ────────────────────────────────────

CREATE OR REPLACE FUNCTION public.app_translation_check_status(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l public.translation_check_links%ROWTYPE;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', true);
  END IF;
  SELECT * INTO l FROM public.translation_check_links WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  IF NOT FOUND OR l.revoked_at IS NOT NULL OR l.expires_at <= now() THEN
    RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', true);
  END IF;
  RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', false, 'language', l.language);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_translation_check_open(p_token TEXT, p_pin TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l public.translation_check_links%ROWTYPE;
  c RECORD;
  v_err JSONB;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_home_care_client();
  SELECT * INTO l FROM public.translation_check_links WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  v_err := public.app_translation_check_gate(l, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;
  UPDATE public.translation_check_links
     SET access_count = access_count + 1, last_accessed_at = now(), failed_pin_attempts = 0, locked_until = NULL
   WHERE id = l.id;
  PERFORM public.app_translation_check_logit(l.id, true, 'opened', c.ip, c.user_agent);
  RETURN jsonb_build_object(
    'ok', true,
    'link', jsonb_build_object('language', l.language, 'expires_at', l.expires_at, 'checker_label', l.checker_label),
    'state', public.app_translation_check_state(l.hospital_id, l.language)
  );
END;
$$;

-- p_review: { clientReviewId, key, english, shown, verdict: 'correct'|'correction', correction?, checkerName }
CREATE OR REPLACE FUNCTION public.app_translation_check_submit(p_token TEXT, p_pin TEXT, p_review JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l public.translation_check_links%ROWTYPE;
  c RECORD;
  v_err JSONB;
  v_id TEXT;
  v_client TEXT;
  v_key TEXT;
  v_en TEXT;
  v_shown TEXT;
  v_verdict TEXT;
  v_corr TEXT;
  v_name TEXT;
  v_today INTEGER;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  IF p_review IS NULL OR jsonb_typeof(p_review) <> 'object' OR octet_length(p_review::text) > 12000 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'review');
  END IF;
  SELECT * INTO c FROM public.app_home_care_client();
  SELECT * INTO l FROM public.translation_check_links WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  v_err := public.app_translation_check_gate(l, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;

  v_client := p_review ->> 'clientReviewId';
  v_key := p_review ->> 'key';
  v_en := p_review ->> 'english';
  v_shown := p_review ->> 'shown';
  v_verdict := p_review ->> 'verdict';
  v_corr := nullif(btrim(coalesce(p_review ->> 'correction', '')), '');
  v_name := nullif(btrim(coalesce(p_review ->> 'checkerName', '')), '');
  IF v_client IS NULL OR v_client !~ '^[A-Za-z0-9_-]{8,80}$' THEN RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'clientReviewId'); END IF;
  IF v_key IS NULL OR v_key !~ '^[A-Za-z0-9_.]{1,160}$' THEN RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'key'); END IF;
  IF v_en IS NULL OR length(v_en) NOT BETWEEN 1 AND 2000 OR v_shown IS NULL OR length(v_shown) NOT BETWEEN 1 AND 2000 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'text');
  END IF;
  IF v_verdict IS NULL OR v_verdict NOT IN ('correct', 'correction') THEN RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'verdict'); END IF;
  IF v_verdict = 'correction' AND (v_corr IS NULL OR length(v_corr) > 2000) THEN RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'correction'); END IF;
  IF v_verdict = 'correct' THEN v_corr := NULL; END IF;
  IF v_name IS NULL OR length(v_name) > 120 THEN RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'checkerName'); END IF;

  -- Sent before (the phone re-sent it): the same answer, nothing added.
  SELECT id INTO v_id FROM public.translation_check_reviews WHERE link_id = l.id AND client_review_id = v_client;
  IF FOUND THEN RETURN jsonb_build_object('ok', true, 'review_id', v_id, 'already', true); END IF;

  SELECT count(*) INTO v_today FROM public.translation_check_reviews
   WHERE link_id = l.id AND created_at >= date_trunc('day', now() AT TIME ZONE 'Africa/Lagos') AT TIME ZONE 'Africa/Lagos';
  IF v_today >= 3000 THEN
    PERFORM public.app_translation_check_logit(l.id, false, 'too_many', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'too_many', 'max', 3000);
  END IF;

  INSERT INTO public.translation_check_reviews (client_review_id, link_id, hospital_id, language, string_key, english_text, shown_text,
                                                verdict, correction_text, checker_name, ip, user_agent)
  VALUES (v_client, l.id, l.hospital_id, l.language, v_key, v_en, v_shown, v_verdict, v_corr, v_name, c.ip, c.user_agent)
  RETURNING id INTO v_id;
  UPDATE public.translation_check_links SET review_count = review_count + 1, last_review_at = now(), failed_pin_attempts = 0 WHERE id = l.id;
  PERFORM public.app_translation_check_logit(l.id, true, v_verdict, c.ip, c.user_agent);
  RETURN jsonb_build_object('ok', true, 'review_id', v_id);
END;
$$;

REVOKE ALL ON FUNCTION public.app_translation_check_logit(TEXT, BOOLEAN, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_translation_check_gate(public.translation_check_links, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_translation_check_state(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_translation_check_status(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_translation_check_open(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_translation_check_submit(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_translation_check_status(TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_translation_check_open(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_translation_check_submit(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;

COMMENT ON TABLE public.translation_check_links IS 'A fluent speaker''s link to check one handout language (PIN, 7 days, a new link replaces the old). Opened by anon only through app_translation_check_open() / app_translation_check_submit(); see supabase/migrations/20270131100000_translation_check_links.sql.';
COMMENT ON TABLE public.translation_check_reviews IS 'Every tick or correction sent on a translation check link, with the English and translation as shown, and the owner''s decision on a correction.';
COMMENT ON TABLE public.translation_check_log IS 'Every open / send attempt on a translation check link (written only by the app_translation_check_* functions).';

NOTIFY pgrst, 'reload schema';
