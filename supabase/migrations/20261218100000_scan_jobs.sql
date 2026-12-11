-- ============================================================================
-- Scan jobs (offline-first scanning)
--
-- WHAT THIS DOES, IN PLAIN ENGLISH
--   A scanned page (a lab slip, an MDT note, a handwritten field) is now saved
--   on the device first and read by Claude when the network allows; the
--   clinician then confirms what was read. Each scan is a "scan job". This
--   file creates the cloud table the jobs are mirrored to, so another device
--   can see a patient's scans (the page images themselves travel as patient
--   photos, in patient_photos, as before). Nothing else changes.
--
-- New patient table (hospital-scoped, class 'patient' in
-- supabase/manual/20261020100000_hospital_scoping.sql):
--   scan_jobs  one row per scan: its status (queued, reading, failed, ready,
--              applied, discarded), which form it is for, the patient (with
--              the name and hospital number as they were when scanned), the
--              page references (patient photo ids), what Claude read (fields
--              as JSON, and the raw text), who scanned it and who applied it.
--
-- STATUS NEVER MOVES BACKWARDS
--   Devices send their copy late (an offline queue), so a BEFORE UPDATE
--   trigger keeps the order queued/reading < failed < ready < applied/
--   discarded: applied and discarded are final; failed may go back to
--   queued/reading (Retry); queued and reading may swap (a read deferred).
--   When an update would move a job backwards, the stored status and its
--   result (fields, raw text, confidence, error, attempts, applied by/at) are
--   kept, and updated_at moves just past both copies so every device pulls
--   the stored status back.
--
-- ACCESS
--   Exactly as shopping_checklists: members-only now; when hospital scoping
--   is already on, the scoped policy is created directly, so the new table is
--   never wider than its neighbours. No client deletes a scan job (discarding
--   is a status). The public (anon) has no access at all.
--
-- Additive and idempotent: safe to run and to re-run. Touches no existing
-- table. Run by hand in the Supabase SQL editor.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.scan_jobs (
  id               TEXT PRIMARY KEY,
  status           TEXT NOT NULL DEFAULT 'queued',
  target           TEXT NOT NULL,
  label            TEXT,
  document_type    TEXT,
  patient_id       TEXT NOT NULL,
  hospital_id      TEXT,
  patient_name     TEXT,
  hospital_number  TEXT,
  return_path      TEXT,
  page_refs        JSONB NOT NULL DEFAULT '[]'::jsonb,
  mime             TEXT,
  device_id        TEXT,
  attempts         INTEGER NOT NULL DEFAULT 0,
  last_error       TEXT,
  fields           JSONB,
  raw_text         TEXT,
  confidence       NUMERIC,
  created_by       TEXT NOT NULL,
  created_by_name  TEXT,
  applied_by       TEXT,
  applied_by_name  TEXT,
  applied_at       TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT scan_jobs_status_chk CHECK (status IN ('queued', 'reading', 'failed', 'ready', 'applied', 'discarded')),
  CONSTRAINT scan_jobs_page_refs_chk CHECK (jsonb_typeof(page_refs) = 'array')
);
CREATE INDEX IF NOT EXISTS idx_scan_jobs_patient_created ON public.scan_jobs (patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_scan_jobs_hospital_number_created ON public.scan_jobs (lower(hospital_number), created_at DESC);
CREATE INDEX IF NOT EXISTS idx_scan_jobs_updated ON public.scan_jobs (updated_at);

-- The device stamps updated_at and sync compares it, so this only fills it
-- when a writer left it out; it never overrides the device's value.
CREATE OR REPLACE FUNCTION public.app_scan_jobs_touch()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.updated_at IS NULL THEN
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS app_scan_jobs_touch ON public.scan_jobs;
CREATE TRIGGER app_scan_jobs_touch
  BEFORE INSERT OR UPDATE ON public.scan_jobs
  FOR EACH ROW EXECUTE FUNCTION public.app_scan_jobs_touch();

-- Status order (the same rule as statusMayMove in src/domains/scan-queue/records.ts).
CREATE OR REPLACE FUNCTION public.app_scan_jobs_rank(s TEXT)
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE s
    WHEN 'queued' THEN 0 WHEN 'reading' THEN 1 WHEN 'failed' THEN 2
    WHEN 'ready' THEN 3 WHEN 'applied' THEN 4 WHEN 'discarded' THEN 4
    ELSE -1 END
$$;

CREATE OR REPLACE FUNCTION public.app_scan_jobs_order()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  may_move BOOLEAN;
  later TIMESTAMPTZ;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    may_move := true;
  ELSIF OLD.status IN ('applied', 'discarded') THEN
    may_move := false;                                     -- final
  ELSIF OLD.status IN ('queued', 'reading', 'failed') AND NEW.status IN ('queued', 'reading') THEN
    may_move := true;                                      -- read started or deferred; Retry after failed
  ELSE
    may_move := public.app_scan_jobs_rank(NEW.status) > public.app_scan_jobs_rank(OLD.status);
  END IF;

  IF may_move THEN
    RETURN NEW;
  END IF;

  -- A late update: keep the stored status and everything that goes with it.
  NEW.status          := OLD.status;
  NEW.fields          := OLD.fields;
  NEW.raw_text        := OLD.raw_text;
  NEW.confidence      := OLD.confidence;
  NEW.last_error      := OLD.last_error;
  NEW.attempts        := OLD.attempts;
  NEW.applied_by      := OLD.applied_by;
  NEW.applied_by_name := OLD.applied_by_name;
  NEW.applied_at      := OLD.applied_at;
  IF OLD.status IN ('applied', 'discarded') THEN
    -- Final: the page references stay as they were applied with too.
    NEW.page_refs := OLD.page_refs;
  END IF;
  -- Newer than both copies, so the device that sent the stale one pulls the
  -- stored status back (sync keeps the newer updated_at).
  later := GREATEST(COALESCE(OLD.updated_at, now()), COALESCE(NEW.updated_at, now()));
  NEW.updated_at := later + interval '1 millisecond';
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS app_scan_jobs_order ON public.scan_jobs;
CREATE TRIGGER app_scan_jobs_order
  BEFORE UPDATE ON public.scan_jobs
  FOR EACH ROW EXECUTE FUNCTION public.app_scan_jobs_order();

-- ── Row level security ──────────────────────────────────────────────────────
-- Scoped by patient when hospital scoping is on (the same expression
-- app_private.apply_hospital_scoping() writes for class 'patient'),
-- members-only otherwise. Never open.
DO $$
DECLARE
  scoped BOOLEAN := false;
  expr TEXT := 'public.app_can_access_patient(patient_id::text, hospital_id::text)';
BEGIN
  -- The scoping state table only exists once hospital scoping is installed.
  -- Postgres resolves every table a statement names before running it, so it
  -- is read through EXECUTE, and only when it is there.
  IF to_regclass('app_private.access_policy_state') IS NOT NULL
     AND to_regprocedure('public.app_can_access_patient(text,text)') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM app_private.access_policy_state WHERE hospital_scoped IS TRUE)'
      INTO scoped;
  END IF;
  EXECUTE 'ALTER TABLE public.scan_jobs ENABLE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS app_members_all ON public.scan_jobs';
  EXECUTE 'DROP POLICY IF EXISTS app_scoped_all ON public.scan_jobs';
  IF scoped THEN
    EXECUTE format('CREATE POLICY app_scoped_all ON public.scan_jobs FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', expr, expr);
  ELSE
    EXECUTE 'CREATE POLICY app_members_all ON public.scan_jobs FOR ALL TO authenticated '
            'USING (public.is_app_member()) WITH CHECK (public.is_app_member())';
  END IF;

  -- Registered for the scoping switch, so turning scoping on (or off) later
  -- treats this table like its neighbours.
  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('scan_jobs', 'patient', 'patient_id', 'hospital_id', NULL, NULL)
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- A scan stays in the record (discarding is a status): no client deletes it.
DROP POLICY IF EXISTS app_scan_jobs_no_delete ON public.scan_jobs;
CREATE POLICY app_scan_jobs_no_delete ON public.scan_jobs AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

REVOKE ALL ON public.scan_jobs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.scan_jobs TO authenticated;
GRANT ALL ON public.scan_jobs TO service_role;
REVOKE ALL ON FUNCTION public.app_scan_jobs_rank(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_scan_jobs_rank(TEXT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
