-- Teleconsultation: prescriptions and test requests on the patient's page (20270125100000).
--
-- After signing the note, the clinician who held the consultation can release
-- the papers issued during it (prescriptions written with the call's encounter
-- id, and investigation request forms with the same id) to the patient's
-- private page (link + PIN). The patient's phone cannot read the clinic's
-- records, so each release is a frozen copy made on the clinician's device:
--
--   * teleconsult_paper_releases: one row per release of one paper (a title,
--     the lines, a note; its sha256; when, by whom; version 1, 2, ... per
--     paper). A withdrawal is a row too (no content). Append-only: rows are
--     never changed, and are deleted only with their booking by the retention
--     purge (practice bookings after 7 days; signed real bookings are kept).
--   * app_teleconsult_release_papers(p_booking, p_papers): the signing
--     clinician only, after signing. An unchanged paper is not released again.
--   * app_teleconsult_withdraw_paper(p_booking, p_key): the signing clinician
--     takes a paper off the patient's page (the history keeps it).
--   * app_teleconsult_paper_history(p_booking): every version, for the
--     clinician or a hospital administrator of that hospital.
--   * app_teleconsult_patient_papers(p_token, p_pin): the patient's page; the
--     latest version of each paper that is not withdrawn. Same link + PIN gate
--     and lock-out as the summary.
--
-- Practice bookings may release papers (staff rehearse the whole flow).
--
-- No existing function is redefined. Run AFTER 20270122100000_teleconsult_feedback.sql.
-- Safe to run again.

DO $$
BEGIN
  IF to_regclass('public.teleconsult_feedback') IS NULL THEN
    RAISE EXCEPTION 'Run 20270122100000_teleconsult_feedback.sql first (then this file).';
  END IF;
  IF to_regprocedure('public.app_teleconsult_purging()') IS NULL
     OR to_regprocedure('public.app_teleconsult_gate(public.teleconsult_bookings, text, text)') IS NULL THEN
    RAISE EXCEPTION 'Run the earlier teleconsultation files first (see the runbook, section 1).';
  END IF;
END $$;

-- ── 1. The releases ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.teleconsult_paper_releases (
  id BIGSERIAL PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES public.teleconsult_bookings (id) ON DELETE CASCADE,
  hospital_id TEXT NOT NULL,
  paper_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  version INTEGER NOT NULL,
  withdrawn BOOLEAN NOT NULL DEFAULT false,
  content JSONB,
  content_sha256 TEXT,
  released_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  released_by_name TEXT,
  CONSTRAINT teleconsult_paper_releases_version UNIQUE (booking_id, paper_key, version),
  CONSTRAINT teleconsult_paper_releases_key CHECK (paper_key ~ '^(rx|test):[A-Za-z0-9_-]{1,64}$'),
  CONSTRAINT teleconsult_paper_releases_kind CHECK (kind IN ('prescription', 'test_request')),
  CONSTRAINT teleconsult_paper_releases_version_chk CHECK (version >= 1),
  CONSTRAINT teleconsult_paper_releases_content CHECK (
    (withdrawn AND content IS NULL AND content_sha256 IS NULL)
    OR (NOT withdrawn AND jsonb_typeof(content) = 'object' AND octet_length(content::text) <= 16000
        AND content_sha256 ~ '^[0-9a-f]{64}$'))
);
CREATE INDEX IF NOT EXISTS teleconsult_paper_releases_booking_idx
  ON public.teleconsult_paper_releases (booking_id, paper_key, version DESC);

ALTER TABLE public.teleconsult_paper_releases ENABLE ROW LEVEL SECURITY;
-- No policies: no client reads or writes the table; the functions below do.
REVOKE ALL ON public.teleconsult_paper_releases FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.teleconsult_paper_releases_id_seq FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('teleconsult_paper_releases', 'service_only', NULL, NULL, NULL, NULL)
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- Append-only: never changed; deleted only by the retention purge (with its booking).
CREATE OR REPLACE FUNCTION public.app_teleconsult_paper_releases_append_only()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND public.app_teleconsult_purging() THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'A released paper cannot be changed or deleted. Release a corrected one, or take it off the patient''s page.';
END;
$$;

DROP TRIGGER IF EXISTS teleconsult_paper_releases_append_only ON public.teleconsult_paper_releases;
CREATE TRIGGER teleconsult_paper_releases_append_only
  BEFORE UPDATE OR DELETE ON public.teleconsult_paper_releases
  FOR EACH ROW EXECUTE FUNCTION public.app_teleconsult_paper_releases_append_only();

-- ── 2. Checking one paper ───────────────────────────────────────────────────
-- A paper: {key, kind, content: {title, date?, items: [{name, detail?, plain?}], note?}}.
-- Returns the problem, or NULL when it is acceptable.
CREATE OR REPLACE FUNCTION public.app_teleconsult_paper_problem(p JSONB)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  c JSONB := p -> 'content';
  it JSONB;
BEGIN
  IF jsonb_typeof(p) <> 'object' THEN RETURN 'paper'; END IF;
  IF coalesce(p ->> 'key', '') !~ '^(rx|test):[A-Za-z0-9_-]{1,64}$' THEN RETURN 'key'; END IF;
  IF coalesce(p ->> 'kind', '') NOT IN ('prescription', 'test_request') THEN RETURN 'kind'; END IF;
  IF (p ->> 'kind' = 'prescription') <> (p ->> 'key' LIKE 'rx:%') THEN RETURN 'kind'; END IF;
  IF jsonb_typeof(c) IS DISTINCT FROM 'object' OR octet_length(c::text) > 16000 THEN RETURN 'content'; END IF;
  IF char_length(btrim(coalesce(c ->> 'title', ''))) NOT BETWEEN 1 AND 80 THEN RETURN 'title'; END IF;
  IF c ? 'date' AND char_length(coalesce(c ->> 'date', '')) > 40 THEN RETURN 'date'; END IF;
  IF c ? 'note' AND char_length(coalesce(c ->> 'note', '')) > 1000 THEN RETURN 'note'; END IF;
  IF jsonb_typeof(c -> 'items') IS DISTINCT FROM 'array' OR jsonb_array_length(c -> 'items') NOT BETWEEN 1 AND 30 THEN
    RETURN 'items';
  END IF;
  FOR it IN SELECT value FROM jsonb_array_elements(c -> 'items') LOOP
    IF jsonb_typeof(it) <> 'object'
       OR char_length(btrim(coalesce(it ->> 'name', ''))) NOT BETWEEN 1 AND 120
       OR char_length(coalesce(it ->> 'detail', '')) > 300
       OR char_length(coalesce(it ->> 'plain', '')) > 300 THEN
      RETURN 'item';
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;

-- The latest version of each paper of a booking (withdrawn ones included).
CREATE OR REPLACE FUNCTION public.app_teleconsult_papers_now(p_booking TEXT)
RETURNS SETOF public.teleconsult_paper_releases
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT DISTINCT ON (r.paper_key) r.*
    FROM public.teleconsult_paper_releases r
   WHERE r.booking_id = p_booking
   ORDER BY r.paper_key, r.version DESC
$$;

-- What the clinician sees after a release or withdrawal.
CREATE OR REPLACE FUNCTION public.app_teleconsult_papers_staff_view(p_booking TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object('ok', true, 'papers', coalesce(jsonb_agg(jsonb_build_object(
           'key', n.paper_key, 'kind', n.kind, 'version', n.version, 'withdrawn', n.withdrawn,
           'content', n.content, 'sha256', n.content_sha256,
           'released_at', n.released_at, 'released_by_name', n.released_by_name)
         ORDER BY n.released_at DESC, n.paper_key), '[]'::jsonb))
    FROM public.app_teleconsult_papers_now(p_booking) n
$$;

-- ── 3. Release (the signing clinician, after signing) ───────────────────────
CREATE OR REPLACE FUNCTION public.app_teleconsult_release_papers(p_booking TEXT, p_papers JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  b public.teleconsult_bookings%ROWTYPE;
  me RECORD;
  p JSONB;
  v_problem TEXT;
  v_sha TEXT;
  v_prev public.teleconsult_paper_releases%ROWTYPE;
  v_count INTEGER := 0;
BEGIN
  b := public.app_teleconsult_my_call(p_booking);
  SELECT * INTO me FROM public.app_teleconsult_me();
  IF b.signed_at IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_signed');
  END IF;
  IF jsonb_typeof(p_papers) IS DISTINCT FROM 'array' OR jsonb_array_length(p_papers) NOT BETWEEN 1 AND 20 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'papers');
  END IF;
  -- Check them all before releasing any.
  FOR p IN SELECT value FROM jsonb_array_elements(p_papers) LOOP
    v_problem := public.app_teleconsult_paper_problem(p);
    IF v_problem IS NOT NULL THEN
      RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
    END IF;
  END LOOP;
  IF (SELECT count(DISTINCT value ->> 'key') FROM jsonb_array_elements(p_papers)) <> jsonb_array_length(p_papers) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'duplicate');
  END IF;
  IF (SELECT count(*) FROM (
        SELECT paper_key FROM public.app_teleconsult_papers_now(b.id)
        UNION SELECT value ->> 'key' FROM jsonb_array_elements(p_papers)) k) > 20 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'too_many');
  END IF;

  FOR p IN SELECT value FROM jsonb_array_elements(p_papers) LOOP
    v_sha := encode(sha256(convert_to((p -> 'content')::text, 'UTF8')), 'hex');
    v_prev := NULL;
    SELECT * INTO v_prev FROM public.app_teleconsult_papers_now(b.id) n WHERE n.paper_key = p ->> 'key';
    -- The same paper, unchanged and still on the page: nothing to do.
    CONTINUE WHEN v_prev.id IS NOT NULL AND NOT v_prev.withdrawn AND v_prev.content_sha256 = v_sha;
    INSERT INTO public.teleconsult_paper_releases
      (booking_id, hospital_id, paper_key, kind, version, withdrawn, content, content_sha256, released_at, released_by_name)
    VALUES
      (b.id, b.hospital_id, p ->> 'key', p ->> 'kind', coalesce(v_prev.version, 0) + 1, false,
       p -> 'content', v_sha, now(), me.name);
    v_count := v_count + 1;
  END LOOP;

  IF v_count > 0 THEN
    PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name, 'papers_released', jsonb_build_object('count', v_count));
  END IF;
  RETURN public.app_teleconsult_papers_staff_view(b.id) || jsonb_build_object('released', v_count);
END;
$$;

-- ── 4. Take a paper off the patient's page ──────────────────────────────────
CREATE OR REPLACE FUNCTION public.app_teleconsult_withdraw_paper(p_booking TEXT, p_key TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  b public.teleconsult_bookings%ROWTYPE;
  me RECORD;
  v_prev public.teleconsult_paper_releases%ROWTYPE;
BEGIN
  b := public.app_teleconsult_my_call(p_booking);
  SELECT * INTO me FROM public.app_teleconsult_me();
  SELECT * INTO v_prev FROM public.app_teleconsult_papers_now(b.id) n WHERE n.paper_key = p_key;
  IF v_prev.id IS NULL OR v_prev.withdrawn THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_released');
  END IF;
  INSERT INTO public.teleconsult_paper_releases
    (booking_id, hospital_id, paper_key, kind, version, withdrawn, content, content_sha256, released_at, released_by_name)
  VALUES (b.id, b.hospital_id, v_prev.paper_key, v_prev.kind, v_prev.version + 1, true, NULL, NULL, now(), me.name);
  PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name, 'paper_withdrawn', jsonb_build_object('kind', v_prev.kind));
  RETURN public.app_teleconsult_papers_staff_view(b.id);
END;
$$;

-- ── 5. Every version, for the clinician or a hospital admin ─────────────────
CREATE OR REPLACE FUNCTION public.app_teleconsult_paper_history(p_booking TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  b public.teleconsult_bookings%ROWTYPE;
  me RECORD;
BEGIN
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = p_booking;
  IF NOT FOUND THEN RAISE EXCEPTION 'That booking was not found.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('view', b.hospital_id);
  IF me.id IS DISTINCT FROM b.clinician_id AND NOT public.app_teleconsult_role_can(me.role, 'manage') THEN
    RAISE EXCEPTION 'Only % or a hospital administrator can see the papers released for this consultation.', b.clinician_name
      USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('ok', true, 'versions', coalesce((
    SELECT jsonb_agg(jsonb_build_object(
             'key', r.paper_key, 'kind', r.kind, 'version', r.version, 'withdrawn', r.withdrawn,
             'content', r.content, 'sha256', r.content_sha256,
             'released_at', r.released_at, 'released_by_name', r.released_by_name)
           ORDER BY r.released_at DESC, r.paper_key, r.version DESC)
      FROM public.teleconsult_paper_releases r WHERE r.booking_id = b.id), '[]'::jsonb));
END;
$$;

-- ── 6. The patient's page (link + PIN) ──────────────────────────────────────
CREATE OR REPLACE FUNCTION public.app_teleconsult_patient_papers(p_token TEXT, p_pin TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c RECORD;
  b public.teleconsult_bookings%ROWTYPE;
  v_gate JSONB;
  v_cl RECORD;
BEGIN
  IF coalesce(p_token, '') !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_teleconsult_client();
  SELECT * INTO b FROM public.teleconsult_bookings
   WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND OR b.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  v_gate := public.app_teleconsult_gate(b, p_pin, c.ip);
  IF v_gate IS NOT NULL THEN RETURN v_gate; END IF;
  IF b.failed_pin_attempts <> 0 OR b.locked_until IS NOT NULL THEN
    UPDATE public.teleconsult_bookings SET failed_pin_attempts = 0, locked_until = NULL
     WHERE id = b.id RETURNING * INTO b;
  END IF;
  SELECT title, mdcn_number INTO v_cl FROM public.teleconsult_clinicians
   WHERE hospital_id = b.hospital_id AND user_id = b.clinician_id;
  RETURN jsonb_build_object('ok', true,
    'patient_name', b.patient_name, 'date_of_birth', b.date_of_birth,
    'clinician_name', b.clinician_name, 'clinician_title', v_cl.title, 'mdcn_number', v_cl.mdcn_number,
    'reference', b.reference, 'starts_at', b.starts_at,
    'papers', coalesce((
      SELECT jsonb_agg(jsonb_build_object('key', n.paper_key, 'kind', n.kind, 'version', n.version,
               'content', n.content, 'sha256', n.content_sha256, 'released_at', n.released_at)
             ORDER BY n.kind, n.released_at, n.paper_key)
        FROM public.app_teleconsult_papers_now(b.id) n WHERE NOT n.withdrawn), '[]'::jsonb));
END;
$$;

REVOKE ALL ON FUNCTION public.app_teleconsult_paper_releases_append_only() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_paper_problem(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_papers_now(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_papers_staff_view(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_release_papers(TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_withdraw_paper(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_paper_history(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_patient_papers(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_release_papers(TEXT, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_withdraw_paper(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_paper_history(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_patient_papers(TEXT, TEXT) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
