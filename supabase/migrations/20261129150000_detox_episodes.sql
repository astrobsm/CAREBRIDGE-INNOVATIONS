-- ============================================================================
-- Withdrawal monitoring episodes (substance use, CSUD-DSM)
--
-- New patient table (hospital-scoped, class 'patient' in
-- supabase/manual/20261020100000_hospital_scoping.sql):
--   detox_episodes     one withdrawal monitoring episode (Dexie detoxEpisodes),
--                      started from a substance-use assessment: substance,
--                      scale (CIWA-Ar / COWS / CIWA-B / none), protocol, care
--                      setting; when closed, the outcome and summary.
--
-- Also:
--   detox_monitoring_records gains the columns the monitoring tab writes: the
--                      episode, the entry kind (an observation, or a dose GIVEN
--                      by staff), the item-by-item scale answers and total,
--                      RASS, hydration, glucose, bedside signs, red flags and
--                      adverse effects. Without them the sync's unknown-column
--                      handling would silently drop those fields on push.
--   substance_use_assessments.dsm_criteria   the DSM-5 criteria met.
--
-- ACCESS
--   Exactly as problem_progress: members-only now; when hospital scoping is
--   already on, the scoped policy is created directly, so a new table is never
--   wider than its neighbours. An episode is part of the clinical record: no
--   client deletes it (RESTRICTIVE, named app_* so the RLS lockdown and the
--   scoping keep it).
--
-- Additive and idempotent — safe to run and to re-run. Run by hand in the
-- Supabase SQL editor.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.detox_episodes (
  id                  TEXT PRIMARY KEY,
  patient_id          TEXT NOT NULL,
  hospital_id         TEXT,
  assessment_id       TEXT NOT NULL,           -- substance_use_assessments.id
  substance_category  TEXT NOT NULL,
  substance_name      TEXT,
  scale               TEXT NOT NULL,
  protocol            TEXT NOT NULL,
  protocol_notes      TEXT,
  setting             TEXT NOT NULL,
  started_at          TIMESTAMPTZ NOT NULL,
  started_by          TEXT NOT NULL,
  started_by_name     TEXT,
  status              TEXT NOT NULL DEFAULT 'active',
  closed_at           TIMESTAMPTZ,
  closed_by           TEXT,
  closed_by_name      TEXT,
  outcome             TEXT,
  referred_to         TEXT,
  summary             TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT detox_episodes_scale_chk CHECK (scale IN ('CIWA-Ar', 'COWS', 'CIWA-B', 'none')),
  CONSTRAINT detox_episodes_protocol_chk CHECK (protocol IN ('symptom_triggered', 'fixed_dose_taper', 'opioid_agonist', 'supportive_only', 'other')),
  CONSTRAINT detox_episodes_setting_chk CHECK (setting IN ('inpatient_ward', 'hdu_icu', 'supervised_outpatient', 'outpatient_home')),
  CONSTRAINT detox_episodes_status_chk CHECK (status IN ('active', 'closed')),
  CONSTRAINT detox_episodes_outcome_chk CHECK (outcome IS NULL OR outcome IN ('completed', 'transferred', 'self_discharged', 'referred')),
  CONSTRAINT detox_episodes_closed_chk CHECK (status = 'active' OR (closed_at IS NOT NULL AND outcome IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_detox_episodes_patient ON public.detox_episodes (patient_id);
CREATE INDEX IF NOT EXISTS idx_detox_episodes_assessment ON public.detox_episodes (assessment_id);
CREATE INDEX IF NOT EXISTS idx_detox_episodes_status ON public.detox_episodes (status);
CREATE INDEX IF NOT EXISTS idx_detox_episodes_updated ON public.detox_episodes (updated_at);

-- The monitoring tab's fields on each observation / dose row.
DO $$
BEGIN
  IF to_regclass('public.detox_monitoring_records') IS NOT NULL THEN
    ALTER TABLE public.detox_monitoring_records ADD COLUMN IF NOT EXISTS episode_id TEXT;            -- detox_episodes.id
    ALTER TABLE public.detox_monitoring_records ADD COLUMN IF NOT EXISTS entry_kind TEXT;            -- 'observation' | 'dose'
    ALTER TABLE public.detox_monitoring_records ADD COLUMN IF NOT EXISTS recorded_by_name TEXT;
    ALTER TABLE public.detox_monitoring_records ADD COLUMN IF NOT EXISTS scale_type TEXT;            -- 'CIWA-Ar' | 'COWS' | 'CIWA-B'
    ALTER TABLE public.detox_monitoring_records ADD COLUMN IF NOT EXISTS scale_items JSONB;          -- {item id: score}
    ALTER TABLE public.detox_monitoring_records ADD COLUMN IF NOT EXISTS scale_total NUMERIC;
    ALTER TABLE public.detox_monitoring_records ADD COLUMN IF NOT EXISTS scale_not_done_reason TEXT;
    ALTER TABLE public.detox_monitoring_records ADD COLUMN IF NOT EXISTS glucose NUMERIC;            -- mmol/L
    ALTER TABLE public.detox_monitoring_records ADD COLUMN IF NOT EXISTS rass NUMERIC;               -- -5 .. +4
    ALTER TABLE public.detox_monitoring_records ADD COLUMN IF NOT EXISTS hydration TEXT;
    ALTER TABLE public.detox_monitoring_records ADD COLUMN IF NOT EXISTS clinical_signs JSONB;       -- string[]
    ALTER TABLE public.detox_monitoring_records ADD COLUMN IF NOT EXISTS red_flags JSONB;            -- string[]
    ALTER TABLE public.detox_monitoring_records ADD COLUMN IF NOT EXISTS adverse_effects JSONB;      -- string[]
    ALTER TABLE public.detox_monitoring_records ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ;
    ALTER TABLE public.detox_monitoring_records ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
    CREATE INDEX IF NOT EXISTS idx_detox_monitoring_episode ON public.detox_monitoring_records (episode_id);

    IF NOT EXISTS (SELECT 1 FROM pg_constraint
       WHERE conname = 'detox_monitoring_entry_kind_chk'
         AND conrelid = 'public.detox_monitoring_records'::regclass) THEN
      ALTER TABLE public.detox_monitoring_records
        ADD CONSTRAINT detox_monitoring_entry_kind_chk
        CHECK (entry_kind IS NULL OR entry_kind IN ('observation', 'dose')) NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
       WHERE conname = 'detox_monitoring_rass_range'
         AND conrelid = 'public.detox_monitoring_records'::regclass) THEN
      ALTER TABLE public.detox_monitoring_records
        ADD CONSTRAINT detox_monitoring_rass_range
        CHECK (rass IS NULL OR (rass >= -5 AND rass <= 4)) NOT VALID;
    END IF;
  ELSE
    RAISE NOTICE 'skipped %: table not present', 'detox_monitoring_records';
  END IF;
END $$;

-- The DSM-5 criteria met, on the assessment.
DO $$
BEGIN
  IF to_regclass('public.substance_use_assessments') IS NOT NULL THEN
    ALTER TABLE public.substance_use_assessments ADD COLUMN IF NOT EXISTS dsm_criteria JSONB;   -- string[]
  ELSE
    RAISE NOTICE 'skipped %: table not present', 'substance_use_assessments';
  END IF;
END $$;

-- ── updated_at ──────────────────────────────────────────────────────────────
-- The device stamps updated_at and sync compares it, so the trigger only fills
-- it when a writer left it out; it never overrides the device's value.
CREATE OR REPLACE FUNCTION public.app_detox_episodes_touch()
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

DROP TRIGGER IF EXISTS app_detox_episodes_touch ON public.detox_episodes;
CREATE TRIGGER app_detox_episodes_touch
  BEFORE INSERT OR UPDATE ON public.detox_episodes
  FOR EACH ROW EXECUTE FUNCTION public.app_detox_episodes_touch();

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
  EXECUTE 'ALTER TABLE public.detox_episodes ENABLE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS app_members_all ON public.detox_episodes';
  EXECUTE 'DROP POLICY IF EXISTS app_scoped_all ON public.detox_episodes';
  IF scoped THEN
    EXECUTE format('CREATE POLICY app_scoped_all ON public.detox_episodes FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', expr, expr);
  ELSE
    EXECUTE 'CREATE POLICY app_members_all ON public.detox_episodes FOR ALL TO authenticated '
            'USING (public.is_app_member()) WITH CHECK (public.is_app_member())';
  END IF;
END $$;

-- An episode is part of the clinical record: no client deletes it.
DROP POLICY IF EXISTS app_detox_episodes_no_delete ON public.detox_episodes;
CREATE POLICY app_detox_episodes_no_delete ON public.detox_episodes AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

GRANT SELECT, INSERT, UPDATE ON public.detox_episodes TO authenticated;
GRANT ALL ON public.detox_episodes TO service_role;

NOTIFY pgrst, 'reload schema';
