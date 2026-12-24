-- Teleconsultation after-visit summary: every release kept (20270121100000).
--
-- Since 20270111100000 the clinician who signed the note can release a
-- plain-language summary to the patient's private page
-- (app_teleconsult_release_summary). A corrected release overwrote the earlier
-- text in teleconsult_bookings.summary_text, so there was no record of what
-- the patient had been shown before.
--
-- This file keeps every release:
--   * teleconsult_summary_releases: one row per release (the text, its sha256,
--     when, by whom, version 1, 2, ...). Append-only: rows can never be
--     changed, and are deleted only with their booking by the retention purge
--     (practice bookings after 7 days; signed real bookings are never purged).
--   * A trigger on teleconsult_bookings writes the row whenever
--     summary_released_at is set or changes, so no existing function is
--     redefined. Summaries released before this file are copied in as
--     version 1 (the earlier corrections, if any, were not kept and cannot be
--     recovered).
--   * app_teleconsult_summary_history(p_booking): the versions, newest first,
--     for the booking's clinician or a hospital admin of that hospital.
--
-- What the patient sees is unchanged: the latest release
-- (app_teleconsult_patient_summary, PIN-checked, 20270111100000).
--
-- Run AFTER 20270120100000_teleconsult_tidy.sql. Safe to run again.

DO $$
BEGIN
  IF to_regclass('public.teleconsult_bookings') IS NULL
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_schema = 'public' AND table_name = 'teleconsult_bookings' AND column_name = 'summary_text') THEN
    RAISE EXCEPTION 'Run 20270111100000_teleconsult_clinical.sql first.';
  END IF;
  IF to_regprocedure('public.app_teleconsult_purging()') IS NULL THEN
    RAISE EXCEPTION 'Run 20270113100000_teleconsult_notify_retention.sql first.';
  END IF;
  -- 20270120100000 is the newest file before this one; it changed only
  -- app_teleconsult_reserve, so look for its follow-up block there.
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'app_teleconsult_reserve'
       AND p.prosrc LIKE '%v_inv.visit_kind IS NOT NULL%'
  ) THEN
    RAISE EXCEPTION 'Run 20270120100000_teleconsult_tidy.sql first (then this file).';
  END IF;
END $$;

-- ── 1. The releases ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.teleconsult_summary_releases (
  id BIGSERIAL PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES public.teleconsult_bookings (id) ON DELETE CASCADE,
  hospital_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  summary_text TEXT NOT NULL,
  text_sha256 TEXT NOT NULL,
  released_at TIMESTAMPTZ NOT NULL,
  released_by_name TEXT,
  backfilled BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT teleconsult_summary_releases_version UNIQUE (booking_id, version),
  CONSTRAINT teleconsult_summary_releases_text CHECK (char_length(summary_text) BETWEEN 1 AND 6000),
  CONSTRAINT teleconsult_summary_releases_sha CHECK (text_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT teleconsult_summary_releases_version_chk CHECK (version >= 1)
);
CREATE INDEX IF NOT EXISTS teleconsult_summary_releases_booking_idx ON public.teleconsult_summary_releases (booking_id, version DESC);

ALTER TABLE public.teleconsult_summary_releases ENABLE ROW LEVEL SECURITY;
-- No policies: no client reads or writes the table; the functions below do.
REVOKE ALL ON public.teleconsult_summary_releases FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.teleconsult_summary_releases_id_seq FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('teleconsult_summary_releases', 'service_only', NULL, NULL, NULL, NULL)
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- Append-only: never changed; deleted only by the retention purge (with its booking).
CREATE OR REPLACE FUNCTION public.app_teleconsult_summary_releases_append_only()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND public.app_teleconsult_purging() THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'A released summary cannot be changed or deleted. Release a corrected one instead.';
END;
$$;

DROP TRIGGER IF EXISTS teleconsult_summary_releases_append_only ON public.teleconsult_summary_releases;
CREATE TRIGGER teleconsult_summary_releases_append_only
  BEFORE UPDATE OR DELETE ON public.teleconsult_summary_releases
  FOR EACH ROW EXECUTE FUNCTION public.app_teleconsult_summary_releases_append_only();

-- ── 2. Every release is written down ────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.app_teleconsult_keep_summary_release()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_next INTEGER;
BEGIN
  IF NEW.summary_released_at IS NULL OR NEW.summary_text IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.summary_released_at IS NOT DISTINCT FROM NEW.summary_released_at
     AND OLD.summary_text IS NOT DISTINCT FROM NEW.summary_text THEN
    RETURN NEW;
  END IF;
  SELECT coalesce(max(version), 0) + 1 INTO v_next
    FROM public.teleconsult_summary_releases WHERE booking_id = NEW.id;
  INSERT INTO public.teleconsult_summary_releases
    (booking_id, hospital_id, version, summary_text, text_sha256, released_at, released_by_name)
  VALUES
    (NEW.id, NEW.hospital_id, v_next, NEW.summary_text,
     encode(sha256(convert_to(NEW.summary_text, 'UTF8')), 'hex'), NEW.summary_released_at, NEW.summary_released_by_name);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS teleconsult_bookings_keep_summary_release ON public.teleconsult_bookings;
CREATE TRIGGER teleconsult_bookings_keep_summary_release
  AFTER INSERT OR UPDATE OF summary_text, summary_released_at ON public.teleconsult_bookings
  FOR EACH ROW EXECUTE FUNCTION public.app_teleconsult_keep_summary_release();

-- Summaries released before this file: version 1 (only once).
INSERT INTO public.teleconsult_summary_releases
  (booking_id, hospital_id, version, summary_text, text_sha256, released_at, released_by_name, backfilled)
SELECT b.id, b.hospital_id, 1, b.summary_text, encode(sha256(convert_to(b.summary_text, 'UTF8')), 'hex'),
       b.summary_released_at, b.summary_released_by_name, true
  FROM public.teleconsult_bookings b
 WHERE b.summary_released_at IS NOT NULL AND b.summary_text IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM public.teleconsult_summary_releases r WHERE r.booking_id = b.id);

-- ── 3. The versions, for the clinician or a hospital admin ──────────────────
CREATE OR REPLACE FUNCTION public.app_teleconsult_summary_history(p_booking TEXT)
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
    RAISE EXCEPTION 'Only % or a hospital administrator can see the summaries released for this consultation.', b.clinician_name
      USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('ok', true, 'versions', coalesce((
    SELECT jsonb_agg(jsonb_build_object(
             'version', r.version, 'text', r.summary_text, 'sha256', r.text_sha256,
             'released_at', r.released_at, 'released_by_name', r.released_by_name, 'backfilled', r.backfilled)
           ORDER BY r.version DESC)
      FROM public.teleconsult_summary_releases r WHERE r.booking_id = b.id), '[]'::jsonb));
END;
$$;

REVOKE ALL ON FUNCTION public.app_teleconsult_summary_releases_append_only() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_keep_summary_release() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_summary_history(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_summary_history(TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
