-- ============================================================================
-- Per-problem progress tracking (stage A)
--
-- New patient table (hospital-scoped, class 'patient' in
-- supabase/manual/20261020100000_hospital_scoping.sql):
--   problem_progress   one dated event in the course of a tracked problem
--                      (Dexie problemProgress): an intervention, the response
--                      to it, a complication, a review (a signed follow-up
--                      writes one per problem it reviewed) or a note. Without
--                      problem_id it is a general progress note on the
--                      patient. Entries accumulate; clinical_problems.last_review
--                      only mirrors the newest one that set a status.
--
-- Also:
--   clinical_plan_items.problem_id   the problem an investigation / treatment
--                      is for (linked at signing, re-assignable).
--   The clerking's prose summary needs no column: it is a field of the
--   clinical_encounters.clerking JSONB block (clerking->'proseSummary').
--
-- ACCESS
--   Exactly as clerking_plans: members-only now; when hospital scoping is
--   already on, the scoped policy is created directly, so a new table is never
--   wider than its neighbours. A progress entry is part of the clinical
--   record: no client deletes it (RESTRICTIVE, named app_* so the RLS lockdown
--   and the scoping keep it).
--
-- Additive and idempotent — safe to run and to re-run. Run by hand in the
-- Supabase SQL editor.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.problem_progress (
  id                         TEXT PRIMARY KEY,
  patient_id                 TEXT NOT NULL,
  hospital_id                TEXT,
  problem_id                 TEXT,                    -- clinical_problems.id; NULL = general progress note
  encounter_id               TEXT,                    -- the follow-up that wrote a review entry
  at                         TIMESTAMPTZ NOT NULL,    -- when the event happened
  kind                       TEXT NOT NULL,
  intervention               TEXT,
  intervention_plan_item_id  TEXT,                    -- clinical_plan_items.id it carried out
  response                   TEXT,
  complication               JSONB,                   -- {name, anticipated, severity}
  status                     TEXT,                    -- the problem's status after this entry
  note                       TEXT,
  photo_ids                  JSONB,                   -- stage B: clinical photographs
  author_id                  TEXT NOT NULL,
  author_name                TEXT,
  author_role                TEXT,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT problem_progress_kind_chk CHECK (kind IN ('intervention', 'response', 'complication', 'review', 'note')),
  CONSTRAINT problem_progress_response_chk CHECK (response IS NULL OR response IN ('improved', 'unchanged', 'worse', 'resolved', 'adverse_effect')),
  CONSTRAINT problem_progress_status_chk CHECK (status IS NULL OR status IN ('active', 'improving', 'worsening', 'resolved', 'ruled_out')),
  CONSTRAINT problem_progress_complication_chk CHECK (
    complication IS NULL OR (
      jsonb_typeof(complication) = 'object'
      AND COALESCE(complication->>'severity', 'mild') IN ('mild', 'moderate', 'severe'))),
  CONSTRAINT problem_progress_photos_chk CHECK (photo_ids IS NULL OR jsonb_typeof(photo_ids) = 'array')
);
CREATE INDEX IF NOT EXISTS idx_problem_progress_patient ON public.problem_progress (patient_id);
CREATE INDEX IF NOT EXISTS idx_problem_progress_problem ON public.problem_progress (problem_id);
CREATE INDEX IF NOT EXISTS idx_problem_progress_updated ON public.problem_progress (updated_at);

-- The problem each plan item is for.
DO $$
BEGIN
  IF to_regclass('public.clinical_plan_items') IS NOT NULL THEN
    ALTER TABLE public.clinical_plan_items ADD COLUMN IF NOT EXISTS problem_id TEXT;
    CREATE INDEX IF NOT EXISTS idx_clinical_plan_items_problem ON public.clinical_plan_items (problem_id);
  ELSE
    RAISE NOTICE 'skipped %: table not present', 'clinical_plan_items';
  END IF;
END $$;

-- ── updated_at ──────────────────────────────────────────────────────────────
-- The device stamps updated_at and sync compares it, so the trigger only fills
-- it when a writer left it out; it never overrides the device's value.
CREATE OR REPLACE FUNCTION public.app_problem_progress_touch()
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

DROP TRIGGER IF EXISTS app_problem_progress_touch ON public.problem_progress;
CREATE TRIGGER app_problem_progress_touch
  BEFORE INSERT OR UPDATE ON public.problem_progress
  FOR EACH ROW EXECUTE FUNCTION public.app_problem_progress_touch();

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
  EXECUTE 'ALTER TABLE public.problem_progress ENABLE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS app_members_all ON public.problem_progress';
  EXECUTE 'DROP POLICY IF EXISTS app_scoped_all ON public.problem_progress';
  IF scoped THEN
    EXECUTE format('CREATE POLICY app_scoped_all ON public.problem_progress FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', expr, expr);
  ELSE
    EXECUTE 'CREATE POLICY app_members_all ON public.problem_progress FOR ALL TO authenticated '
            'USING (public.is_app_member()) WITH CHECK (public.is_app_member())';
  END IF;
END $$;

-- A progress entry is part of the clinical record: no client deletes it.
DROP POLICY IF EXISTS app_problem_progress_no_delete ON public.problem_progress;
CREATE POLICY app_problem_progress_no_delete ON public.problem_progress AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

GRANT SELECT, INSERT, UPDATE ON public.problem_progress TO authenticated;
GRANT ALL ON public.problem_progress TO service_role;

NOTIFY pgrst, 'reload schema';
