-- ============================================================================
-- Risk assessments (Caprini, Braden) and adverse events (stage D)
--
-- calculator_results (existing; class 'patient' in
-- supabase/manual/20261020100000_hospital_scoping.sql) becomes the ONE history
-- of risk assessments: every Caprini and Braden, from registration, admission,
-- the clerking, a follow-up, the ward round, the pre-op workflow, a procedure
-- review or the calculator saved to the patient (src/domains/riskScores).
-- It was declared and synced but never written; these columns are added:
--   context            registration | clerking | follow_up | admission |
--                      ward_round | pre_op | post_op | calculator
--   admission_id       the admission it was done in
--   surgery_id         the operation it was done for (pre-op / post-op)
--   score, band        the score as a number and its band id (result_value
--                      keeps the score as text)
--   calculated_by_role
--
-- New patient table (hospital-scoped, class 'patient'):
--   adverse_events     a side effect of a medicine given (linked to the MAR
--                      administration: chart_id, administration_id) or a
--                      reaction to an intervention (a dressing, contrast, a
--                      graft donor site, a flap, a procedure: surgery_id,
--                      plan_item_id, progress_entry_id), with severity, the
--                      action taken, and a doctor's review (confirmed /
--                      refuted). A confirmed reaction is added to the
--                      patient's allergy list only when the doctor chooses
--                      (added_to_allergies, allergy_text) — never automatically.
--
-- ACCESS
--   Exactly as problem_progress: members-only now; when hospital scoping is
--   already on, the scoped policy is created directly, so neither table is
--   ever wider than its neighbours. Both are part of the clinical record: no
--   client deletes them (RESTRICTIVE, named app_* so the RLS lockdown and the
--   scoping keep it). The old open "public_access" policy of
--   calculator_results (supabase-new-tables-migration.sql), if it is still
--   there, is dropped.
--
-- Additive and idempotent — safe to run and to re-run. Run by hand in the
-- Supabase SQL editor.
-- ============================================================================

-- ── calculator_results ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.calculator_results (
  id                         TEXT PRIMARY KEY,
  patient_id                 TEXT,
  patient_name               TEXT,
  hospital_id                TEXT,
  encounter_id               TEXT,
  calculator_type            TEXT NOT NULL,
  calculator_name            TEXT NOT NULL,
  input_values               JSONB NOT NULL DEFAULT '{}'::jsonb,
  result_value               TEXT NOT NULL,
  result_interpretation      TEXT NOT NULL,
  risk_level                 TEXT,
  recommendations            JSONB DEFAULT '[]'::jsonb,
  calculated_by              TEXT NOT NULL,
  calculated_by_name         TEXT,
  calculated_at              TEXT NOT NULL,
  notes                      TEXT,
  created_at                 TIMESTAMPTZ DEFAULT now(),
  updated_at                 TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE public.calculator_results ADD COLUMN IF NOT EXISTS context TEXT;
ALTER TABLE public.calculator_results ADD COLUMN IF NOT EXISTS admission_id TEXT;
ALTER TABLE public.calculator_results ADD COLUMN IF NOT EXISTS surgery_id TEXT;
ALTER TABLE public.calculator_results ADD COLUMN IF NOT EXISTS score NUMERIC;
ALTER TABLE public.calculator_results ADD COLUMN IF NOT EXISTS band TEXT;
ALTER TABLE public.calculator_results ADD COLUMN IF NOT EXISTS calculated_by_role TEXT;
CREATE INDEX IF NOT EXISTS idx_calculator_results_patient ON public.calculator_results (patient_id);
CREATE INDEX IF NOT EXISTS idx_calculator_results_type ON public.calculator_results (calculator_type);
CREATE INDEX IF NOT EXISTS idx_calculator_results_updated ON public.calculator_results (updated_at);

-- ── adverse_events ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.adverse_events (
  id                         TEXT PRIMARY KEY,
  patient_id                 TEXT NOT NULL,
  hospital_id                TEXT,
  admission_id               TEXT,
  kind                       TEXT NOT NULL,
  drug                       TEXT,
  drug_key                   TEXT,
  dose                       TEXT,
  route                      TEXT,
  chart_id                   TEXT,                    -- medication_charts.id
  administration_id          TEXT,                    -- the MAR administration (inside the chart's JSONB)
  scheduled_medication_id    TEXT,
  prescription_id            TEXT,
  intervention               TEXT,
  intervention_type          TEXT,
  surgery_id                 TEXT,
  plan_item_id               TEXT,                    -- clinical_plan_items.id
  progress_entry_id          TEXT,                    -- problem_progress.id
  effects                    JSONB NOT NULL DEFAULT '[]'::jsonb,
  description                TEXT,
  severity                   TEXT NOT NULL,
  action                     TEXT NOT NULL,
  treatment                  TEXT,
  onset_at                   TIMESTAMPTZ NOT NULL,
  status                     TEXT NOT NULL,
  reported_by                TEXT NOT NULL,
  reported_by_name           TEXT,
  reported_by_role           TEXT,
  reviewed_by                TEXT,
  reviewed_by_name           TEXT,
  reviewed_at                TIMESTAMPTZ,
  review_note                TEXT,
  added_to_allergies         BOOLEAN,
  allergy_text               TEXT,
  error_reason               TEXT,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT adverse_events_kind_chk CHECK (kind IN ('medication', 'intervention')),
  CONSTRAINT adverse_events_severity_chk CHECK (severity IN ('mild', 'moderate', 'severe', 'life_threatening')),
  CONSTRAINT adverse_events_action_chk CHECK (action IN ('continued', 'held', 'stopped', 'treated')),
  CONSTRAINT adverse_events_status_chk CHECK (status IN ('reported', 'confirmed', 'refuted', 'entered_in_error')),
  CONSTRAINT adverse_events_effects_chk CHECK (jsonb_typeof(effects) = 'array')
);
CREATE INDEX IF NOT EXISTS idx_adverse_events_patient ON public.adverse_events (patient_id);
CREATE INDEX IF NOT EXISTS idx_adverse_events_status ON public.adverse_events (status);
CREATE INDEX IF NOT EXISTS idx_adverse_events_updated ON public.adverse_events (updated_at);

-- ── updated_at ──────────────────────────────────────────────────────────────
-- The device stamps updated_at and sync compares it, so the trigger only fills
-- it when a writer left it out; it never overrides the device's value.
CREATE OR REPLACE FUNCTION public.app_adverse_events_touch()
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

DROP TRIGGER IF EXISTS app_adverse_events_touch ON public.adverse_events;
CREATE TRIGGER app_adverse_events_touch
  BEFORE INSERT OR UPDATE ON public.adverse_events
  FOR EACH ROW EXECUTE FUNCTION public.app_adverse_events_touch();

-- ── Row level security ──────────────────────────────────────────────────────
-- Scoped by patient when hospital scoping is on (the same expression
-- app_private.apply_hospital_scoping() writes for class 'patient'),
-- members-only otherwise. Never open.
DROP POLICY IF EXISTS "public_access" ON public.calculator_results;

DO $$
DECLARE
  scoped BOOLEAN := false;
  expr TEXT := 'public.app_can_access_patient(patient_id::text, hospital_id::text)';
  t TEXT;
BEGIN
  -- The scoping state table only exists once hospital scoping is installed.
  -- Postgres resolves every table a statement names before running it, so it
  -- is read through EXECUTE, and only when it is there.
  IF to_regclass('app_private.access_policy_state') IS NOT NULL
     AND to_regprocedure('public.app_can_access_patient(text,text)') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM app_private.access_policy_state WHERE hospital_scoped IS TRUE)'
      INTO scoped;
  END IF;
  FOREACH t IN ARRAY ARRAY['calculator_results', 'adverse_events'] LOOP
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
END $$;

-- Part of the clinical record: no client deletes them.
DROP POLICY IF EXISTS app_calculator_results_no_delete ON public.calculator_results;
CREATE POLICY app_calculator_results_no_delete ON public.calculator_results AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_adverse_events_no_delete ON public.adverse_events;
CREATE POLICY app_adverse_events_no_delete ON public.adverse_events AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

GRANT SELECT, INSERT, UPDATE ON public.calculator_results TO authenticated;
GRANT ALL ON public.calculator_results TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.adverse_events TO authenticated;
GRANT ALL ON public.adverse_events TO service_role;

NOTIFY pgrst, 'reload schema';
