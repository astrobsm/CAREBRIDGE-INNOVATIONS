-- ============================================================================
-- Prior treatment and staged care
--
-- The "Treatment so far" history of each presenting complaint needs NO
-- column: it is a field of the clerking JSONB block
-- (clinical_encounters.clerking->'data'->'complaints'[i]->'priorTreatment').
-- A follow-up's pathway reviews ride the same way (clerking->'data'->'pathways').
--
-- Existing table:
--   clinical_problems.pathway   JSONB: the staged care pathway a problem
--                       follows (template, current stage, when it began, the
--                       doctor's gate ticks, the wound state, and the history
--                       of every start / advance / setback). Stage changes
--                       also write problem_progress entries.
--
-- New patient table (hospital-scoped, class 'patient' in
-- supabase/manual/20261020100000_hospital_scoping.sql):
--   patient_implants    the implant register's corrections and additions.
--                       The register itself is derived on the device from the
--                       treatment histories and this practice's operations; a
--                       row with derived_key corrects a derived implant
--                       (removed, not present, site), a row without one adds
--                       an implant by hand.
--
-- ACCESS
--   Exactly as problem_progress: members-only now; when hospital scoping is
--   already on, the scoped policy is created directly, so the new table is
--   never wider than its neighbours. A register row is part of the clinical
--   record: no client deletes it ("not_present" marks an error), RESTRICTIVE
--   and named app_* so the RLS lockdown and the scoping keep it.
--
-- Additive and idempotent — safe to run and to re-run. Run by hand in the
-- Supabase SQL editor.
-- ============================================================================

-- ── clinical_problems.pathway ───────────────────────────────────────────────
DO $$
BEGIN
  IF to_regclass('public.clinical_problems') IS NOT NULL THEN
    ALTER TABLE public.clinical_problems ADD COLUMN IF NOT EXISTS pathway JSONB;   -- pathway
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'clinical_problems_pathway_chk') THEN
      ALTER TABLE public.clinical_problems ADD CONSTRAINT clinical_problems_pathway_chk
        CHECK (pathway IS NULL OR (
          jsonb_typeof(pathway) = 'object'
          AND COALESCE(pathway->>'templateId', '') <> ''
          AND COALESCE(pathway->>'stageId', '') <> ''
          AND COALESCE(pathway->>'status', 'active') IN ('active', 'completed')
          AND jsonb_typeof(COALESCE(pathway->'history', '[]'::jsonb)) = 'array'));
    END IF;
  ELSE
    RAISE NOTICE 'skipped %: table not present', 'clinical_problems';
  END IF;
END $$;

-- ── patient_implants ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.patient_implants (
  id            TEXT PRIMARY KEY,
  patient_id    TEXT NOT NULL,
  hospital_id   TEXT,
  derived_key   TEXT,                    -- the derived implant this row corrects; NULL = added by hand
  type          TEXT NOT NULL,           -- implant type (vocabulary IMPLANT_TYPES label)
  site          TEXT,
  side          TEXT,
  placed_on     JSONB,                   -- {value: 'YYYY[-MM[-DD]]', precision: 'day'|'month'|'year'}
  placed_where  TEXT,
  status        TEXT NOT NULL DEFAULT 'in_situ',
  removed_on    JSONB,
  note          TEXT,
  author_id     TEXT NOT NULL,
  author_name   TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT patient_implants_status_chk CHECK (status IN ('in_situ', 'removed', 'not_present')),
  CONSTRAINT patient_implants_side_chk CHECK (side IS NULL OR side IN ('Left', 'Right', 'Bilateral', 'Midline', 'Not applicable')),
  CONSTRAINT patient_implants_dates_chk CHECK (
    (placed_on IS NULL OR jsonb_typeof(placed_on) = 'object')
    AND (removed_on IS NULL OR jsonb_typeof(removed_on) = 'object'))
);
CREATE INDEX IF NOT EXISTS idx_patient_implants_patient ON public.patient_implants (patient_id);
CREATE INDEX IF NOT EXISTS idx_patient_implants_updated ON public.patient_implants (updated_at);

-- The device stamps updated_at and sync compares it, so the trigger only fills
-- it when a writer left it out; it never overrides the device's value.
CREATE OR REPLACE FUNCTION public.app_patient_implants_touch()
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

DROP TRIGGER IF EXISTS app_patient_implants_touch ON public.patient_implants;
CREATE TRIGGER app_patient_implants_touch
  BEFORE INSERT OR UPDATE ON public.patient_implants
  FOR EACH ROW EXECUTE FUNCTION public.app_patient_implants_touch();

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
  EXECUTE 'ALTER TABLE public.patient_implants ENABLE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS app_members_all ON public.patient_implants';
  EXECUTE 'DROP POLICY IF EXISTS app_scoped_all ON public.patient_implants';
  IF scoped THEN
    EXECUTE format('CREATE POLICY app_scoped_all ON public.patient_implants FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', expr, expr);
  ELSE
    EXECUTE 'CREATE POLICY app_members_all ON public.patient_implants FOR ALL TO authenticated '
            'USING (public.is_app_member()) WITH CHECK (public.is_app_member())';
  END IF;
END $$;

-- A register row is part of the clinical record: no client deletes it.
DROP POLICY IF EXISTS app_patient_implants_no_delete ON public.patient_implants;
CREATE POLICY app_patient_implants_no_delete ON public.patient_implants AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

REVOKE ALL ON public.patient_implants FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.patient_implants TO authenticated;
GRANT ALL ON public.patient_implants TO service_role;

NOTIFY pgrst, 'reload schema';
