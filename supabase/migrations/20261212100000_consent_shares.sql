-- ============================================================================
-- PIN-protected consent links (owner, 6 Dec 2026)
--
-- The surgeon sends the patient a link to the written consent for ONE
-- operation. On their own phone the patient (or, for a child or a patient who
-- cannot decide, a parent / guardian) reads the consent, writes the
-- teach-back in their own words, asks questions or asks to speak to the
-- surgeon, chooses the anaesthetic and the photography / blood / specimen
-- items the consent asks about, and signs with a finger. Nothing is final
-- until the surgeon countersigns on the staff device, which runs the same
-- signing path as on-screen signing (a frozen, hashed, PDF'd consent).
--
-- Same token / PIN / lock-out design as 20261211100000_surgery_shares.sql:
--   - the raw token is only in the link; the database keeps its sha256;
--   - the PIN (4 digits, sent separately) is kept as sha256(salt || ':' || pin);
--   - 5 wrong PINs lock the link for 15 minutes; 15 in all revoke it;
--   - unknown, expired and revoked links all answer 'invalid'.
-- Differences:
--   - the link lasts 7 days (the app sends it); the server keeps it between
--     1 hour and 14 days;
--   - one live link per operation: a new one replaces the old;
--   - ONE signed submission per link (later ones are refused); the patient
--     can still reopen the link to read the consent;
--   - the signature (PNG) is stored in the submission row, never returned to
--     the public page;
--   - draft_hash (the hash of the consent text when the link was made) is
--     copied out of the snapshot so the surgeon's device can refuse to
--     countersign a consent whose text has changed since.
--
-- New tables (classified in app_private.hospital_scoping_classes when present):
--   consent_shares              class 'patient'
--   consent_share_access_log    class 'parent' (share_id)
--   consent_share_submissions   class 'patient'
--
-- anon: NO table access; only app_consent_share_status / _open / _submit.
-- Additive and idempotent: safe to run and re-run in the Supabase SQL editor.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.consent_shares (
  id                   TEXT PRIMARY KEY,
  token_hash           TEXT NOT NULL,
  pin_hash             TEXT NOT NULL,
  pin_salt             TEXT NOT NULL,
  surgery_id           TEXT NOT NULL,
  patient_id           TEXT NOT NULL,
  hospital_id          TEXT,
  patient_name         TEXT,
  procedure_name       TEXT,
  draft_hash           TEXT NOT NULL,
  created_by           TEXT NOT NULL,
  created_by_name      TEXT,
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
  CONSTRAINT consent_shares_token_hash_key UNIQUE (token_hash),
  CONSTRAINT consent_shares_token_hash_chk CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT consent_shares_pin_chk CHECK (pin_hash ~ '^[0-9a-f]{64}$' AND pin_salt ~ '^[0-9a-f]{16,64}$'),
  CONSTRAINT consent_shares_draft_hash_chk CHECK (draft_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT consent_shares_expiry_chk CHECK (expires_at > created_at),
  CONSTRAINT consent_shares_snapshot_chk CHECK (jsonb_typeof(snapshot) = 'object' AND octet_length(snapshot::text) <= 400000),
  CONSTRAINT consent_shares_counts_chk CHECK (access_count >= 0 AND failed_pin_attempts >= 0 AND pin_failures_total >= 0 AND submission_count BETWEEN 0 AND 1)
);
CREATE INDEX IF NOT EXISTS idx_consent_shares_surgery ON public.consent_shares (surgery_id, created_at);
CREATE INDEX IF NOT EXISTS idx_consent_shares_patient ON public.consent_shares (patient_id, created_at);

CREATE TABLE IF NOT EXISTS public.consent_share_access_log (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  share_id    TEXT NOT NULL REFERENCES public.consent_shares (id) ON DELETE CASCADE,
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  ok          BOOLEAN NOT NULL,
  reason      TEXT NOT NULL,          -- opened | submitted | wrong_pin | pin_required | locked | expired | revoked | already_signed | bad_payload
  ip          TEXT,
  user_agent  TEXT
);
CREATE INDEX IF NOT EXISTS idx_consent_share_access_log_share ON public.consent_share_access_log (share_id, at);

CREATE TABLE IF NOT EXISTS public.consent_share_submissions (
  id                 TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  share_id           TEXT NOT NULL REFERENCES public.consent_shares (id) ON DELETE CASCADE,
  surgery_id         TEXT NOT NULL,
  patient_id         TEXT NOT NULL,
  hospital_id        TEXT,
  draft_hash         TEXT NOT NULL,
  signed_by          TEXT NOT NULL,
  signer_name        TEXT NOT NULL,
  signer_phone       TEXT NOT NULL,
  signer_device      TEXT,
  ip                 TEXT,
  user_agent         TEXT,
  submitted_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  payload            JSONB NOT NULL,                  -- without the signature
  signature_png      TEXT NOT NULL,                   -- base64 PNG, never sent back to the public page
  status             TEXT NOT NULL DEFAULT 'pending',
  decided_at         TIMESTAMPTZ,
  decided_by         TEXT,
  decided_by_name    TEXT,
  decision_note      TEXT,
  consent_record_id  TEXT,                            -- the SignedConsentRecord made on countersigning
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT consent_share_submissions_one_per_link UNIQUE (share_id),
  CONSTRAINT consent_share_submissions_signed_by_chk CHECK (signed_by IN ('patient', 'representative')),
  CONSTRAINT consent_share_submissions_status_chk CHECK (status IN ('pending', 'accepted', 'rejected')),
  CONSTRAINT consent_share_submissions_payload_chk CHECK (jsonb_typeof(payload) = 'object' AND octet_length(payload::text) <= 60000),
  CONSTRAINT consent_share_submissions_signature_chk CHECK (
    length(signature_png) BETWEEN 64 AND 300000 AND left(signature_png, 11) = 'iVBORw0KGgo' AND signature_png ~ '^[A-Za-z0-9+/]+={0,2}$')
);
CREATE INDEX IF NOT EXISTS idx_consent_share_submissions_surgery ON public.consent_share_submissions (surgery_id, status, submitted_at);

-- ── What a member may write ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.app_consent_shares_guard()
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
    -- The app sends 7 days; keep it within 1 hour .. 14 days.
    NEW.expires_at := least(greatest(coalesce(NEW.expires_at, now() + interval '7 days'), now() + interval '1 hour'), now() + interval '14 days');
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
    -- The countersigning check reads draft_hash: it is the snapshot's, never sent separately.
    NEW.draft_hash := NEW.snapshot ->> 'draftHash';
    IF NEW.snapshot_at IS NULL OR NEW.snapshot_at > now() + interval '10 minutes' THEN
      NEW.snapshot_at := now();
    END IF;
    -- One live link per operation.
    UPDATE public.consent_shares
       SET revoked_at = now(), revoked_reason = 'replaced'
     WHERE surgery_id = NEW.surgery_id AND revoked_at IS NULL AND id <> NEW.id;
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
  NEW.token_hash := OLD.token_hash;
  NEW.pin_hash := OLD.pin_hash;
  NEW.pin_salt := OLD.pin_salt;
  NEW.surgery_id := OLD.surgery_id;
  NEW.patient_id := OLD.patient_id;
  NEW.draft_hash := OLD.draft_hash;
  NEW.created_at := OLD.created_at;
  NEW.created_by := OLD.created_by;
  NEW.expires_at := OLD.expires_at;
  NEW.snapshot := OLD.snapshot;
  NEW.snapshot_at := OLD.snapshot_at;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS app_consent_shares_guard ON public.consent_shares;
CREATE TRIGGER app_consent_shares_guard
  BEFORE INSERT OR UPDATE ON public.consent_shares
  FOR EACH ROW EXECUTE FUNCTION public.app_consent_shares_guard();

-- A submission is decided once: pending -> accepted | rejected (rejecting needs a reason).
CREATE OR REPLACE FUNCTION public.app_consent_submissions_guard()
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
    RAISE EXCEPTION 'This signed consent has already been decided.' USING ERRCODE = '22023';
  END IF;
  IF NEW.status = 'rejected' AND coalesce(btrim(NEW.decision_note), '') = '' THEN
    RAISE EXCEPTION 'Give a reason for rejecting the signed consent.' USING ERRCODE = '22023';
  END IF;
  IF NEW.status <> 'pending' THEN
    NEW.decided_at := now();
    NEW.decided_by := coalesce(v_me, NEW.decided_by);
  ELSE
    NEW.decided_at := NULL;
    NEW.decided_by := NULL;
    NEW.decided_by_name := NULL;
  END IF;
  IF NEW.status <> 'accepted' THEN
    NEW.consent_record_id := NULL;
  END IF;
  NEW.share_id := OLD.share_id;
  NEW.surgery_id := OLD.surgery_id;
  NEW.patient_id := OLD.patient_id;
  NEW.hospital_id := OLD.hospital_id;
  NEW.draft_hash := OLD.draft_hash;
  NEW.signed_by := OLD.signed_by;
  NEW.signer_name := OLD.signer_name;
  NEW.signer_phone := OLD.signer_phone;
  NEW.signer_device := OLD.signer_device;
  NEW.ip := OLD.ip;
  NEW.user_agent := OLD.user_agent;
  NEW.submitted_at := OLD.submitted_at;
  NEW.payload := OLD.payload;
  NEW.signature_png := OLD.signature_png;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS app_consent_submissions_guard ON public.consent_share_submissions;
CREATE TRIGGER app_consent_submissions_guard
  BEFORE UPDATE ON public.consent_share_submissions
  FOR EACH ROW EXECUTE FUNCTION public.app_consent_submissions_guard();

-- ── Privileges ──────────────────────────────────────────────────────────────
REVOKE ALL ON public.consent_shares FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.consent_share_access_log FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.consent_share_submissions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.consent_shares, public.consent_share_access_log, public.consent_share_submissions TO service_role;

GRANT SELECT (id, surgery_id, patient_id, hospital_id, patient_name, procedure_name, draft_hash, created_by, created_by_name,
              invitee_phone, created_at, expires_at, revoked_at, revoked_by, revoked_reason, snapshot_at,
              access_count, last_accessed_at, failed_pin_attempts, pin_failures_total, locked_until,
              submission_count, last_submitted_at, updated_at)
  ON public.consent_shares TO authenticated;
GRANT INSERT (id, token_hash, pin_hash, pin_salt, surgery_id, patient_id, hospital_id, patient_name, procedure_name,
              created_by, created_by_name, invitee_phone, expires_at, snapshot, snapshot_at)
  ON public.consent_shares TO authenticated;
GRANT UPDATE (revoked_at, revoked_by, revoked_reason) ON public.consent_shares TO authenticated;
GRANT SELECT ON public.consent_share_access_log TO authenticated;
GRANT SELECT ON public.consent_share_submissions TO authenticated;
GRANT UPDATE (status, decided_by, decided_by_name, decision_note, consent_record_id) ON public.consent_share_submissions TO authenticated;

-- ── Row level security (members; hospital-scoped when scoping is on) ────────
DO $$
DECLARE
  scoped BOOLEAN := false;
  expr TEXT := 'public.app_can_access_patient(patient_id::text, hospital_id::text)';
  log_child TEXT := 'public.is_app_member() AND EXISTS (SELECT 1 FROM public.consent_shares s WHERE s.id = share_id)';
  t TEXT;
BEGIN
  IF to_regclass('app_private.access_policy_state') IS NOT NULL
     AND to_regprocedure('public.app_can_access_patient(text,text)') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM app_private.access_policy_state WHERE hospital_scoped IS TRUE)' INTO scoped;
  END IF;

  FOREACH t IN ARRAY ARRAY['consent_shares', 'consent_share_submissions'] LOOP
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

  ALTER TABLE public.consent_share_access_log ENABLE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS app_members_all ON public.consent_share_access_log;
  DROP POLICY IF EXISTS app_scoped_all ON public.consent_share_access_log;
  IF scoped THEN
    EXECUTE format('CREATE POLICY app_scoped_all ON public.consent_share_access_log FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', log_child, log_child);
  ELSE
    EXECUTE 'CREATE POLICY app_members_all ON public.consent_share_access_log FOR ALL TO authenticated '
            'USING (public.is_app_member()) WITH CHECK (public.is_app_member())';
  END IF;

  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('consent_shares',            'patient', 'patient_id', 'hospital_id', NULL,       NULL),
        ('consent_share_access_log',  'parent',  NULL,         NULL,          'share_id', 'consent_shares'),
        ('consent_share_submissions', 'patient', 'patient_id', 'hospital_id', NULL,       NULL)
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- Audit trail: nobody deletes; only the functions write submissions and the log.
DROP POLICY IF EXISTS app_consent_shares_no_delete ON public.consent_shares;
CREATE POLICY app_consent_shares_no_delete ON public.consent_shares AS RESTRICTIVE FOR DELETE TO authenticated USING (false);
DROP POLICY IF EXISTS app_consent_subs_no_insert ON public.consent_share_submissions;
CREATE POLICY app_consent_subs_no_insert ON public.consent_share_submissions AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS app_consent_subs_no_delete ON public.consent_share_submissions;
CREATE POLICY app_consent_subs_no_delete ON public.consent_share_submissions AS RESTRICTIVE FOR DELETE TO authenticated USING (false);
DROP POLICY IF EXISTS app_consent_log_no_insert ON public.consent_share_access_log;
CREATE POLICY app_consent_log_no_insert ON public.consent_share_access_log AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS app_consent_log_no_update ON public.consent_share_access_log;
CREATE POLICY app_consent_log_no_update ON public.consent_share_access_log AS RESTRICTIVE FOR UPDATE TO authenticated USING (false);
DROP POLICY IF EXISTS app_consent_log_no_delete ON public.consent_share_access_log;
CREATE POLICY app_consent_log_no_delete ON public.consent_share_access_log AS RESTRICTIVE FOR DELETE TO authenticated USING (false);

-- ── Internal helpers ────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.app_consent_share_client()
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

CREATE OR REPLACE FUNCTION public.app_consent_share_gate(s public.consent_shares, p_pin TEXT, p_ip TEXT, p_ua TEXT)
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
    INSERT INTO public.consent_share_access_log (share_id, ok, reason, ip, user_agent)
    VALUES (s.id, false, CASE WHEN s.revoked_at IS NOT NULL THEN 'revoked' ELSE 'expired' END, p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  IF s.locked_until IS NOT NULL AND s.locked_until > now() THEN
    INSERT INTO public.consent_share_access_log (share_id, ok, reason, ip, user_agent) VALUES (s.id, false, 'locked', p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'locked', 'locked_until', s.locked_until);
  END IF;
  IF p_pin IS NULL OR btrim(p_pin) = '' THEN
    INSERT INTO public.consent_share_access_log (share_id, ok, reason, ip, user_agent) VALUES (s.id, false, 'pin_required', p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'pin_required');
  END IF;
  IF btrim(p_pin) ~ '^[0-9]{4}$'
     AND encode(sha256(convert_to(s.pin_salt || ':' || btrim(p_pin), 'UTF8')), 'hex') = s.pin_hash THEN
    RETURN NULL;
  END IF;

  v_fail := s.failed_pin_attempts + 1;
  v_total := s.pin_failures_total + 1;
  INSERT INTO public.consent_share_access_log (share_id, ok, reason, ip, user_agent) VALUES (s.id, false, 'wrong_pin', p_ip, p_ua);
  IF v_total >= c_max_total THEN
    UPDATE public.consent_shares
       SET failed_pin_attempts = 0, pin_failures_total = v_total, locked_until = NULL, revoked_at = now(), revoked_reason = 'pin_failures'
     WHERE id = s.id;
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  ELSIF v_fail >= c_max_consecutive THEN
    UPDATE public.consent_shares
       SET failed_pin_attempts = 0, pin_failures_total = v_total, locked_until = now() + c_lock
     WHERE id = s.id;
    RETURN jsonb_build_object('ok', false, 'error', 'locked', 'locked_until', now() + c_lock);
  END IF;
  UPDATE public.consent_shares SET failed_pin_attempts = v_fail, pin_failures_total = v_total WHERE id = s.id;
  RETURN jsonb_build_object('ok', false, 'error', 'wrong_pin', 'attempts_left', c_max_consecutive - v_fail);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_consent_jt(j JSONB)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$ SELECT coalesce(jsonb_typeof(j), 'missing') $$;

CREATE OR REPLACE FUNCTION public.app_consent_str_ok(j JSONB, p_min INTEGER, p_max INTEGER)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$ SELECT CASE WHEN coalesce(jsonb_typeof(j), 'missing') <> 'string' THEN false
                  ELSE length(btrim(j #>> '{}')) >= p_min AND length(j #>> '{}') <= p_max END $$;

-- Mirrors src/domains/consent-share/validate.ts (consentPayloadProblem). The
-- size limit is a little looser than the page's (jsonb text adds spaces).
CREATE OR REPLACE FUNCTION public.app_consent_share_payload_problem(p JSONB, p_snapshot JSONB)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  k TEXT;
  r JSONB;
  g JSONB;
  v_phone TEXT;
  v_data TEXT;
  v_minor BOOLEAN := coalesce(p_snapshot -> 'patient' ->> 'minor', 'false') = 'true';
  v_options JSONB := CASE WHEN jsonb_typeof(p_snapshot -> 'consent' -> 'anaesthesiaOptions') = 'array'
                          THEN p_snapshot -> 'consent' -> 'anaesthesiaOptions' ELSE '[]'::jsonb END;
  v_photo BOOLEAN := coalesce(p_snapshot -> 'consent' ->> 'photography', 'false') = 'true';
  v_blood BOOLEAN := coalesce(p_snapshot -> 'consent' ->> 'bloodProducts', 'unlikely') <> 'unlikely';
  v_specimen BOOLEAN := coalesce(p_snapshot -> 'consent' ->> 'specimen', 'false') = 'true';
BEGIN
  IF public.app_consent_jt(p) <> 'object' THEN RETURN 'not an object'; END IF;
  FOR k IN SELECT jsonb_object_keys(p) LOOP
    IF k NOT IN ('v', 'kind', 'signer', 'signedBy', 'representative', 'teachBack', 'questions', 'questionsChoice', 'anaesthesiaAgreed',
                 'photographyConsent', 'bloodConsent', 'specimenAcknowledged', 'signature') THEN
      RETURN 'unknown field ' || left(k, 40);
    END IF;
  END LOOP;
  IF coalesce(p ->> 'kind', '') <> 'consent' THEN RETURN 'wrong kind for this link'; END IF;
  IF public.app_consent_jt(p -> 'v') <> 'number' THEN RETURN 'version'; END IF;
  IF octet_length((p - 'signature')::text) > 48000 THEN RETURN 'too large'; END IF;

  r := p -> 'signer';
  IF public.app_consent_jt(r) <> 'object' THEN RETURN 'signer missing'; END IF;
  FOR k IN SELECT jsonb_object_keys(r) LOOP
    IF k NOT IN ('name', 'phone', 'device') THEN RETURN 'signer field ' || left(k, 40); END IF;
  END LOOP;
  IF NOT public.app_consent_str_ok(r -> 'name', 2, 120) THEN RETURN 'signer name'; END IF;
  IF public.app_consent_jt(r -> 'phone') <> 'string' THEN RETURN 'signer phone'; END IF;
  v_phone := btrim(r ->> 'phone');
  IF v_phone !~ '^[0-9+() .-]{7,24}$' OR length(regexp_replace(v_phone, '[^0-9]', '', 'g')) < 7 THEN RETURN 'signer phone'; END IF;
  IF r ? 'device' AND NOT public.app_consent_str_ok(r -> 'device', 0, 300) THEN RETURN 'signer device'; END IF;

  IF coalesce(p ->> 'signedBy', '') NOT IN ('patient', 'representative') OR public.app_consent_jt(p -> 'signedBy') <> 'string' THEN RETURN 'who signs'; END IF;
  IF p ->> 'signedBy' = 'patient' THEN
    IF p ? 'representative' THEN RETURN 'representative not expected'; END IF;
    IF v_minor THEN RETURN 'a child is consented by a parent or guardian'; END IF;
  ELSE
    r := p -> 'representative';
    IF public.app_consent_jt(r) <> 'object' THEN RETURN 'representative missing'; END IF;
    FOR k IN SELECT jsonb_object_keys(r) LOOP
      IF k NOT IN ('relationship', 'reason', 'capacity') THEN RETURN 'representative field ' || left(k, 40); END IF;
    END LOOP;
    IF NOT public.app_consent_str_ok(r -> 'relationship', 2, 80) THEN RETURN 'representative relationship'; END IF;
    IF NOT public.app_consent_str_ok(r -> 'reason', 2, 300) THEN RETURN 'representative reason'; END IF;
    IF public.app_consent_jt(r -> 'capacity') <> 'string' OR (r ->> 'capacity') NOT IN ('child', 'lacks_capacity') THEN RETURN 'representative capacity'; END IF;
    IF v_minor AND r ->> 'capacity' <> 'child' THEN RETURN 'representative capacity'; END IF;
  END IF;

  IF NOT public.app_consent_str_ok(p -> 'teachBack', 10, 4000) THEN RETURN 'teach-back'; END IF;
  IF p ? 'questions' AND NOT public.app_consent_str_ok(p -> 'questions', 0, 4000) THEN RETURN 'questions'; END IF;
  IF public.app_consent_jt(p -> 'questionsChoice') <> 'string' OR (p ->> 'questionsChoice') NOT IN ('none', 'speak_to_surgeon') THEN RETURN 'questions choice'; END IF;

  IF NOT public.app_consent_str_ok(p -> 'anaesthesiaAgreed', 1, 200) THEN RETURN 'anaesthetic'; END IF;
  IF jsonb_array_length(v_options) > 0 AND NOT (v_options @> jsonb_build_array(p -> 'anaesthesiaAgreed')) THEN RETURN 'anaesthetic'; END IF;

  IF v_photo THEN
    IF public.app_consent_jt(p -> 'photographyConsent') <> 'string' OR (p ->> 'photographyConsent') NOT IN ('yes', 'no') THEN RETURN 'photography'; END IF;
  ELSIF p ? 'photographyConsent' THEN RETURN 'photography not asked';
  END IF;
  IF v_blood THEN
    IF public.app_consent_jt(p -> 'bloodConsent') <> 'string' OR (p ->> 'bloodConsent') NOT IN ('yes', 'no') THEN RETURN 'blood'; END IF;
  ELSIF p ? 'bloodConsent' THEN RETURN 'blood not asked';
  END IF;
  IF v_specimen THEN
    IF public.app_consent_jt(p -> 'specimenAcknowledged') <> 'boolean' OR (p ->> 'specimenAcknowledged') <> 'true' THEN RETURN 'specimen'; END IF;
  ELSIF p ? 'specimenAcknowledged' THEN RETURN 'specimen not asked';
  END IF;

  g := p -> 'signature';
  IF public.app_consent_jt(g) <> 'object' THEN RETURN 'signature missing'; END IF;
  FOR k IN SELECT jsonb_object_keys(g) LOOP
    IF k NOT IN ('mime', 'data') THEN RETURN 'signature field ' || left(k, 40); END IF;
  END LOOP;
  IF public.app_consent_jt(g -> 'mime') <> 'string' OR g ->> 'mime' <> 'image/png' THEN RETURN 'signature type'; END IF;
  IF public.app_consent_jt(g -> 'data') <> 'string' THEN RETURN 'signature data'; END IF;
  v_data := g ->> 'data';
  IF length(v_data) < 64 OR length(v_data) > 300000 OR left(v_data, 11) <> 'iVBORw0KGgo' OR v_data !~ '^[A-Za-z0-9+/]+={0,2}$' THEN
    RETURN 'signature data';
  END IF;
  RETURN NULL;
END;
$$;

-- ── The three functions the public page may call ────────────────────────────
CREATE OR REPLACE FUNCTION public.app_consent_share_status(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s public.consent_shares%ROWTYPE;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', true);
  END IF;
  SELECT * INTO s FROM public.consent_shares WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  IF NOT FOUND OR s.revoked_at IS NOT NULL OR s.expires_at <= now() THEN
    RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', true);
  END IF;
  RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', false);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_consent_share_open(p_token TEXT, p_pin TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s public.consent_shares%ROWTYPE;
  c RECORD;
  v_err JSONB;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_consent_share_client();
  SELECT * INTO s FROM public.consent_shares WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  v_err := public.app_consent_share_gate(s, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;

  UPDATE public.consent_shares
     SET access_count = access_count + 1, last_accessed_at = now(), failed_pin_attempts = 0, locked_until = NULL
   WHERE id = s.id;
  INSERT INTO public.consent_share_access_log (share_id, ok, reason, ip, user_agent) VALUES (s.id, true, 'opened', c.ip, c.user_agent);

  -- Never the signature or the answers: only whether (and when) it was signed.
  RETURN jsonb_build_object(
    'ok', true,
    'share', jsonb_build_object(
      'shared_by', s.created_by_name,
      'created_at', s.created_at,
      'expires_at', s.expires_at,
      'snapshot_at', s.snapshot_at,
      'submitted', s.submission_count > 0,
      'submitted_at', s.last_submitted_at),
    'snapshot', s.snapshot);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_consent_share_submit(p_token TEXT, p_pin TEXT, p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s public.consent_shares%ROWTYPE;
  c RECORD;
  v_err JSONB;
  v_problem TEXT;
  v_id TEXT := gen_random_uuid()::text;
  v_now TIMESTAMPTZ := now();
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_consent_share_client();
  SELECT * INTO s FROM public.consent_shares WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  v_err := public.app_consent_share_gate(s, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;

  IF s.submission_count >= 1 THEN
    INSERT INTO public.consent_share_access_log (share_id, ok, reason, ip, user_agent) VALUES (s.id, false, 'already_signed', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'already_signed', 'submitted_at', s.last_submitted_at);
  END IF;

  v_problem := public.app_consent_share_payload_problem(p_payload, s.snapshot);
  IF v_problem IS NOT NULL THEN
    UPDATE public.consent_shares SET failed_pin_attempts = 0 WHERE id = s.id;
    INSERT INTO public.consent_share_access_log (share_id, ok, reason, ip, user_agent) VALUES (s.id, false, 'bad_payload', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
  END IF;

  INSERT INTO public.consent_share_submissions (
    id, share_id, surgery_id, patient_id, hospital_id, draft_hash, signed_by,
    signer_name, signer_phone, signer_device, ip, user_agent, submitted_at, payload, signature_png, status)
  VALUES (
    v_id, s.id, s.surgery_id, s.patient_id, s.hospital_id, s.draft_hash, p_payload ->> 'signedBy',
    btrim(p_payload -> 'signer' ->> 'name'), btrim(p_payload -> 'signer' ->> 'phone'), left(p_payload -> 'signer' ->> 'device', 300),
    c.ip, c.user_agent, v_now, p_payload - 'signature', p_payload -> 'signature' ->> 'data', 'pending');

  UPDATE public.consent_shares
     SET submission_count = submission_count + 1, last_submitted_at = v_now, failed_pin_attempts = 0, locked_until = NULL
   WHERE id = s.id;
  INSERT INTO public.consent_share_access_log (share_id, ok, reason, ip, user_agent) VALUES (s.id, true, 'submitted', c.ip, c.user_agent);
  RETURN jsonb_build_object('ok', true, 'submission_id', v_id, 'submitted_at', v_now);
END;
$$;

REVOKE ALL ON FUNCTION public.app_consent_shares_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_consent_submissions_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_consent_share_client() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_consent_share_gate(public.consent_shares, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_consent_share_payload_problem(JSONB, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_consent_jt(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_consent_str_ok(JSONB, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_consent_share_status(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_consent_share_open(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_consent_share_submit(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_consent_share_status(TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_consent_share_open(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_consent_share_submit(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;

COMMENT ON TABLE public.consent_shares IS
  'PIN-protected consent links: the patient reads and signs the surgical consent on their phone; the surgeon countersigns on the staff device. anon reaches them only through app_consent_share_*; see supabase/migrations/20261212100000_consent_shares.sql.';
COMMENT ON TABLE public.consent_share_submissions IS 'The consent a patient signed through a link (one per link); pending until the surgeon countersigns (filed on their device) or rejects it.';

NOTIFY pgrst, 'reload schema';
