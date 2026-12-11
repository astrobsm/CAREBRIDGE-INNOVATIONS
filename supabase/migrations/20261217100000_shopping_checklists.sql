-- ============================================================================
-- Saved shopping checklists
--
-- WHAT THIS DOES, IN PLAIN ENGLISH
--   The Shopping Checklist page used to make a PDF and keep nothing. It now
--   saves each checklist on the device and sends it to the cloud, so the
--   patient's record can list it and any device can reopen it. This file
--   creates the cloud table those checklists go into. Nothing else changes.
--
-- New patient table (hospital-scoped, class 'patient' in
-- supabase/manual/20261020100000_hospital_scoping.sql):
--   shopping_checklists  one row per saved checklist: the patient (with the
--                        name and hospital number as they were when saved),
--                        the procedure, the items as a JSON array of
--                        {itemId, name, category, unit, quantity, variant},
--                        the notes, and whether it is a draft or finalised.
--
-- ACCESS
--   Exactly as patient_implants: members-only now; when hospital scoping is
--   already on, the scoped policy is created directly, so the new table is
--   never wider than its neighbours. No client deletes a saved checklist.
--   The public (anon) has no access at all.
--
-- Additive and idempotent: safe to run and to re-run. Run by hand in the
-- Supabase SQL editor.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.shopping_checklists (
  id               TEXT PRIMARY KEY,
  patient_id       TEXT NOT NULL,
  hospital_id      TEXT,
  patient_name     TEXT NOT NULL,
  hospital_number  TEXT,
  purpose          TEXT NOT NULL,
  procedure_name   TEXT,
  items            JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes            TEXT,
  status           TEXT NOT NULL DEFAULT 'draft',
  created_by       TEXT NOT NULL,
  created_by_name  TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT shopping_checklists_status_chk CHECK (status IN ('draft', 'finalised')),
  CONSTRAINT shopping_checklists_items_chk CHECK (jsonb_typeof(items) = 'array')
);
CREATE INDEX IF NOT EXISTS idx_shopping_checklists_patient ON public.shopping_checklists (patient_id);
CREATE INDEX IF NOT EXISTS idx_shopping_checklists_updated ON public.shopping_checklists (updated_at);

-- The device stamps updated_at and sync compares it, so the trigger only fills
-- it when a writer left it out; it never overrides the device's value.
CREATE OR REPLACE FUNCTION public.app_shopping_checklists_touch()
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

DROP TRIGGER IF EXISTS app_shopping_checklists_touch ON public.shopping_checklists;
CREATE TRIGGER app_shopping_checklists_touch
  BEFORE INSERT OR UPDATE ON public.shopping_checklists
  FOR EACH ROW EXECUTE FUNCTION public.app_shopping_checklists_touch();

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
  EXECUTE 'ALTER TABLE public.shopping_checklists ENABLE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS app_members_all ON public.shopping_checklists';
  EXECUTE 'DROP POLICY IF EXISTS app_scoped_all ON public.shopping_checklists';
  IF scoped THEN
    EXECUTE format('CREATE POLICY app_scoped_all ON public.shopping_checklists FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', expr, expr);
  ELSE
    EXECUTE 'CREATE POLICY app_members_all ON public.shopping_checklists FOR ALL TO authenticated '
            'USING (public.is_app_member()) WITH CHECK (public.is_app_member())';
  END IF;

  -- Registered for the scoping switch, so turning scoping on (or off) later
  -- treats this table like its neighbours.
  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('shopping_checklists', 'patient', 'patient_id', 'hospital_id', NULL, NULL)
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- A saved checklist stays in the record: no client deletes it.
DROP POLICY IF EXISTS app_shopping_checklists_no_delete ON public.shopping_checklists;
CREATE POLICY app_shopping_checklists_no_delete ON public.shopping_checklists AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

REVOKE ALL ON public.shopping_checklists FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.shopping_checklists TO authenticated;
GRANT ALL ON public.shopping_checklists TO service_role;

NOTIFY pgrst, 'reload schema';
