-- ============================================================================
-- Fluid balance (input / output) chart
--
-- New patient table (hospital-scoped, class 'patient' in
-- supabase/manual/20261020100000_hospital_scoping.sql):
--   fluid_balance_entries   one row per entry on the patient's fluid chart
--                      (Dexie fluidBalanceEntries, src/domains/fluids):
--                        direction 'in'      intake: IV fluid, IV drug /
--                                            flush volume, oral, NG / PEG feed,
--                                            other. An IV infusion is one row:
--                                            started (infusion_status
--                                            'running', started_at, rate,
--                                            bag volume), then finished or
--                                            stopped with the actual volume
--                                            (at = the end time).
--                        direction 'out'     output: urine, drain (named in
--                                            site), vomit, NG aspirate, stool,
--                                            wound / burn exudate, blood loss,
--                                            other; colour, odour, character
--                                            in characteristics (JSONB).
--                        direction 'target'  a doctor's daily target or fluid
--                                            restriction for the patient, with
--                                            the reason (note); the latest one
--                                            applies, 'cleared' returns to the
--                                            calculated requirement.
--   A wrong entry is never deleted: it is marked entered in error
--   (entered_in_error_at / _by / _reason) and left out of every total.
--
-- ACCESS
--   Exactly as mdt_entries: members-only now; when hospital scoping is already
--   on, the scoped policy is created directly, so the table is never wider
--   than its neighbours. Part of the clinical record: no client deletes it
--   (RESTRICTIVE, named app_* so the RLS lockdown and the scoping keep it).
--   anon is given nothing.
--
-- Additive and idempotent — safe to run and to re-run. Run by hand in the
-- Supabase SQL editor.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.fluid_balance_entries (
  id                         TEXT PRIMARY KEY,
  patient_id                 TEXT NOT NULL,
  hospital_id                TEXT,
  admission_id               TEXT,
  direction                  TEXT NOT NULL,
  category                   TEXT NOT NULL,
  route                      TEXT,                    -- urine: voided / catheter / nephrostomy
  site                       TEXT,                    -- the drain's name, e.g. "Right thigh drain"
  fluid_type                 TEXT,                    -- e.g. 'normal_saline', 'pap', or free text for "other"
  volume_ml                  INTEGER,                 -- NULL only while an infusion is running
  estimated                  BOOLEAN,                 -- an estimated volume (stool, exudate)
  at                         TIMESTAMPTZ NOT NULL,    -- time of the entry; for an infusion, when it ended
  started_at                 TIMESTAMPTZ,             -- infusion start
  rate_ml_per_hour           NUMERIC,
  bag_volume_ml              INTEGER,
  infusion_status            TEXT,
  characteristics            JSONB,                   -- {colour, odour, character, clots, notes}
  target_ml_per_day          INTEGER,                 -- direction 'target'
  target_kind                TEXT,                    -- direction 'target'
  note                       TEXT,                    -- free text; for a target, the reason
  recorded_by                TEXT NOT NULL,
  recorded_by_name           TEXT,
  recorded_by_role           TEXT,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  entered_in_error_at        TIMESTAMPTZ,
  entered_in_error_by        TEXT,
  entered_in_error_reason    TEXT,
  CONSTRAINT fluid_balance_entries_direction_chk CHECK (direction IN ('in', 'out', 'target')),
  CONSTRAINT fluid_balance_entries_category_chk CHECK (
    (direction = 'in' AND category IN ('iv_fluid', 'iv_drug', 'oral', 'enteral', 'other_in'))
    OR (direction = 'out' AND category IN ('urine', 'drain', 'vomit', 'ng_aspirate', 'stool', 'exudate', 'blood_loss', 'other_out'))
    OR (direction = 'target' AND category = 'target')),
  CONSTRAINT fluid_balance_entries_volume_chk CHECK (volume_ml IS NULL OR (volume_ml >= 0 AND volume_ml <= 20000)),
  CONSTRAINT fluid_balance_entries_volume_needed_chk CHECK (direction = 'target' OR volume_ml IS NOT NULL OR coalesce(infusion_status, '') = 'running'),
  CONSTRAINT fluid_balance_entries_rate_chk CHECK (rate_ml_per_hour IS NULL OR (rate_ml_per_hour > 0 AND rate_ml_per_hour <= 2000)),
  CONSTRAINT fluid_balance_entries_bag_chk CHECK (bag_volume_ml IS NULL OR (bag_volume_ml > 0 AND bag_volume_ml <= 5000)),
  CONSTRAINT fluid_balance_entries_infusion_chk CHECK (infusion_status IS NULL OR (
    infusion_status IN ('running', 'completed', 'stopped') AND direction = 'in' AND category = 'iv_fluid'
    AND started_at IS NOT NULL AND rate_ml_per_hour IS NOT NULL)),
  CONSTRAINT fluid_balance_entries_started_chk CHECK (started_at IS NULL OR started_at <= at),
  CONSTRAINT fluid_balance_entries_characteristics_chk CHECK (characteristics IS NULL OR jsonb_typeof(characteristics) = 'object'),
  CONSTRAINT fluid_balance_entries_target_chk CHECK (direction <> 'target' OR (
    target_kind IS NOT NULL AND target_kind IN ('target', 'restriction', 'cleared')
    AND (target_kind = 'cleared' OR (target_ml_per_day IS NOT NULL AND target_ml_per_day > 0 AND target_ml_per_day <= 10000)))),
  CONSTRAINT fluid_balance_entries_error_chk CHECK (entered_in_error_at IS NULL OR length(btrim(coalesce(entered_in_error_reason, ''))) > 0)
);
CREATE INDEX IF NOT EXISTS idx_fluid_balance_entries_patient ON public.fluid_balance_entries (patient_id);
CREATE INDEX IF NOT EXISTS idx_fluid_balance_entries_at ON public.fluid_balance_entries (at);
CREATE INDEX IF NOT EXISTS idx_fluid_balance_entries_updated ON public.fluid_balance_entries (updated_at);

-- ── updated_at ──────────────────────────────────────────────────────────────
-- The device stamps updated_at and sync compares it, so the trigger only fills
-- it when a writer left it out; it never overrides the device's value.
CREATE OR REPLACE FUNCTION public.app_fluid_balance_entries_touch()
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

DROP TRIGGER IF EXISTS app_fluid_balance_entries_touch ON public.fluid_balance_entries;
CREATE TRIGGER app_fluid_balance_entries_touch
  BEFORE INSERT OR UPDATE ON public.fluid_balance_entries
  FOR EACH ROW EXECUTE FUNCTION public.app_fluid_balance_entries_touch();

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
  EXECUTE 'ALTER TABLE public.fluid_balance_entries ENABLE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS app_members_all ON public.fluid_balance_entries';
  EXECUTE 'DROP POLICY IF EXISTS app_scoped_all ON public.fluid_balance_entries';
  IF scoped THEN
    EXECUTE format('CREATE POLICY app_scoped_all ON public.fluid_balance_entries FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', expr, expr);
  ELSE
    EXECUTE 'CREATE POLICY app_members_all ON public.fluid_balance_entries FOR ALL TO authenticated '
            'USING (public.is_app_member()) WITH CHECK (public.is_app_member())';
  END IF;
END $$;

-- Part of the clinical record: no client deletes it (a wrong entry is marked
-- entered in error instead).
DROP POLICY IF EXISTS app_fluid_balance_entries_no_delete ON public.fluid_balance_entries;
CREATE POLICY app_fluid_balance_entries_no_delete ON public.fluid_balance_entries AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

-- Exactly these grants, whatever the schema defaults gave: anon nothing,
-- members read / add / correct (no DELETE, no TRUNCATE).
REVOKE ALL ON public.fluid_balance_entries FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.fluid_balance_entries TO authenticated;
GRANT ALL ON public.fluid_balance_entries TO service_role;

NOTIFY pgrst, 'reload schema';
