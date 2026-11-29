-- ============================================================================
-- Clinical photographs, lab results entry and the patient-page ward round
-- (stage B)
--
-- New patient table (hospital-scoped, class 'patient' in
-- supabase/manual/20261020100000_hospital_scoping.sql):
--   patient_photos     one clinical photograph, wound photo, photographed lab
--                      slip, document or other image on the patient's record
--                      (Dexie patientPhotos). Optionally linked to a tracked
--                      problem, a problem_progress entry (whose photo_ids list
--                      it) or an investigation (the slip its results were read
--                      from). Wound-monitor and skin-graft photos are NOT
--                      copied here; they stay on their own tables.
--
-- Also (additive columns, each guarded):
--   problem_progress.round_id      the patient-page ward round that wrote the
--                                  entry (one id per save)
--   problem_progress.tasks         that ward round's tasks for the day
--   investigations.problem_id      the tracked problem the results are for
--   investigations.plan_item_id    the accepted plan item they answer
--   investigations.entry_mode      'typed' or 'scan' (read by Claude, confirmed)
--
-- ACCESS
--   Exactly as problem_progress: members-only now; when hospital scoping is
--   already on, the scoped policy is created directly, so a new table is never
--   wider than its neighbours. A photograph is part of the clinical record: no
--   client deletes it (RESTRICTIVE, named app_* so the RLS lockdown and the
--   scoping keep it).
--
-- Additive and idempotent — safe to run and to re-run. Run by hand in the
-- Supabase SQL editor.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.patient_photos (
  id                         TEXT PRIMARY KEY,
  patient_id                 TEXT NOT NULL,
  hospital_id                TEXT,
  taken_at                   TIMESTAMPTZ NOT NULL,    -- when the photograph was taken
  kind                       TEXT NOT NULL,
  body_site                  TEXT,
  view                       TEXT,
  problem_id                 TEXT,                    -- clinical_problems.id
  progress_entry_id          TEXT,                    -- problem_progress.id
  investigation_id           TEXT,                    -- investigations.id (lab slip)
  caption                    TEXT,
  consent_for_photography    BOOLEAN NOT NULL DEFAULT false,
  data_url                   TEXT NOT NULL,           -- compressed JPEG, long edge <= 1600 px, <= ~600 KB
  thumb_data_url             TEXT NOT NULL,           -- ~320 px thumbnail
  width                      INTEGER,
  height                     INTEGER,
  bytes                      INTEGER,
  author_id                  TEXT NOT NULL,
  author_name                TEXT,
  author_role                TEXT,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT patient_photos_kind_chk CHECK (kind IN ('clinical', 'wound', 'lab_slip', 'document', 'other')),
  CONSTRAINT patient_photos_image_chk CHECK (data_url LIKE 'data:image/%' AND thumb_data_url LIKE 'data:image/%')
);
CREATE INDEX IF NOT EXISTS idx_patient_photos_patient ON public.patient_photos (patient_id);
CREATE INDEX IF NOT EXISTS idx_patient_photos_problem ON public.patient_photos (problem_id);
CREATE INDEX IF NOT EXISTS idx_patient_photos_investigation ON public.patient_photos (investigation_id);
CREATE INDEX IF NOT EXISTS idx_patient_photos_updated ON public.patient_photos (updated_at);

-- The ward round that wrote a progress entry, and its tasks.
DO $$
BEGIN
  IF to_regclass('public.problem_progress') IS NOT NULL THEN
    ALTER TABLE public.problem_progress ADD COLUMN IF NOT EXISTS round_id TEXT;
    ALTER TABLE public.problem_progress ADD COLUMN IF NOT EXISTS tasks JSONB;
    CREATE INDEX IF NOT EXISTS idx_problem_progress_round ON public.problem_progress (round_id);
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'problem_progress_tasks_chk') THEN
      ALTER TABLE public.problem_progress ADD CONSTRAINT problem_progress_tasks_chk CHECK (tasks IS NULL OR jsonb_typeof(tasks) = 'array');
    END IF;
  ELSE
    RAISE NOTICE 'skipped %: table not present', 'problem_progress';
  END IF;
END $$;

-- The problem / plan item a set of results is for, and how it was entered.
DO $$
BEGIN
  IF to_regclass('public.investigations') IS NOT NULL THEN
    ALTER TABLE public.investigations ADD COLUMN IF NOT EXISTS problem_id TEXT;
    ALTER TABLE public.investigations ADD COLUMN IF NOT EXISTS plan_item_id TEXT;
    ALTER TABLE public.investigations ADD COLUMN IF NOT EXISTS entry_mode TEXT;
  ELSE
    RAISE NOTICE 'skipped %: table not present', 'investigations';
  END IF;
END $$;

-- ── updated_at ──────────────────────────────────────────────────────────────
-- The device stamps updated_at and sync compares it, so the trigger only fills
-- it when a writer left it out; it never overrides the device's value.
CREATE OR REPLACE FUNCTION public.app_patient_photos_touch()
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

DROP TRIGGER IF EXISTS app_patient_photos_touch ON public.patient_photos;
CREATE TRIGGER app_patient_photos_touch
  BEFORE INSERT OR UPDATE ON public.patient_photos
  FOR EACH ROW EXECUTE FUNCTION public.app_patient_photos_touch();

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
  EXECUTE 'ALTER TABLE public.patient_photos ENABLE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS app_members_all ON public.patient_photos';
  EXECUTE 'DROP POLICY IF EXISTS app_scoped_all ON public.patient_photos';
  IF scoped THEN
    EXECUTE format('CREATE POLICY app_scoped_all ON public.patient_photos FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', expr, expr);
  ELSE
    EXECUTE 'CREATE POLICY app_members_all ON public.patient_photos FOR ALL TO authenticated '
            'USING (public.is_app_member()) WITH CHECK (public.is_app_member())';
  END IF;
END $$;

-- A photograph is part of the clinical record: no client deletes it.
DROP POLICY IF EXISTS app_patient_photos_no_delete ON public.patient_photos;
CREATE POLICY app_patient_photos_no_delete ON public.patient_photos AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

GRANT SELECT, INSERT, UPDATE ON public.patient_photos TO authenticated;
GRANT ALL ON public.patient_photos TO service_role;

NOTIFY pgrst, 'reload schema';
