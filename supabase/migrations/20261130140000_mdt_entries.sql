-- ============================================================================
-- MDT entries and medication harmonisation
--
-- New patient table (hospital-scoped, class 'patient' in
-- supabase/manual/20261020100000_hospital_scoping.sql):
--   mdt_entries        the written review of a doctor from another specialty
--                      invited to see the patient (Dexie mdtEntries), recorded
--                      by our staff, typed or read from a photograph of the
--                      note (the photograph is a patient_photos row, kind
--                      'document', listed in scan->'photoIds'). It carries the
--                      recommendations and investigations advised (each with
--                      the clinician's accept / decline decision), the MDT
--                      prescription, and the medication harmonisation: the
--                      app's proposal against the patient's current medicines,
--                      the safety flags, and the doctor's line-by-line approval
--                      (harmonisation JSONB; harmonisation_status mirrors its
--                      status for the Today list).
--
-- Not mdt_meetings: a meeting is scheduled in the app among app users. An
-- entry made after one links it through mdt_meeting_id.
--
-- Also:
--   prescriptions.superseded_at / superseded_by   a prescription replaced by
--                      the harmonised prescription written at approval. Its
--                      status (pending / dispensed) is kept; superseded rows are
--                      no longer current medicines and no longer feed the
--                      medication chart.
--
-- ACCESS
--   Exactly as problem_progress: members-only now; when hospital scoping is
--   already on, the scoped policy is created directly, so a new table is never
--   wider than its neighbours. An MDT entry is part of the clinical record: no
--   client deletes it (RESTRICTIVE, named app_* so the RLS lockdown and the
--   scoping keep it).
--
-- Additive and idempotent — safe to run and to re-run. Run by hand in the
-- Supabase SQL editor.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.mdt_entries (
  id                         TEXT PRIMARY KEY,
  patient_id                 TEXT NOT NULL,
  hospital_id                TEXT,
  admission_id               TEXT,
  mdt_meeting_id             TEXT,                    -- mdt_meetings.id, when the review came from an in-app meeting
  specialty                  TEXT NOT NULL,
  mdt_doctor_name            TEXT NOT NULL,
  mdt_doctor_designation     TEXT,
  reviewed_at                TIMESTAMPTZ NOT NULL,    -- when the MDT doctor saw the patient
  setting                    TEXT NOT NULL,
  reason                     TEXT,                    -- reason for referral / question asked
  findings                   TEXT,
  impression                 TEXT,
  diagnoses                  JSONB NOT NULL DEFAULT '[]'::jsonb,
  recommendations            JSONB NOT NULL DEFAULT '[]'::jsonb,   -- [{id, text, unreadable?, decision?}]
  investigations             JSONB NOT NULL DEFAULT '[]'::jsonb,   -- same shape
  prescriptions              JSONB NOT NULL DEFAULT '[]'::jsonb,   -- [{id, action, drug, dose, route, frequency, duration, indication, unreadable?}]
  follow_up                  TEXT,
  input_mode                 TEXT NOT NULL,
  scan                       JSONB,                   -- {photoIds, unreadable, at}
  harmonisation_status       TEXT NOT NULL,
  harmonisation              JSONB NOT NULL,          -- proposal, flags, approvals, final list, prescription id
  author_id                  TEXT NOT NULL,
  author_name                TEXT,
  author_role                TEXT,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT mdt_entries_setting_chk CHECK (setting IN ('ward', 'clinic', 'theatre', 'emergency', 'icu', 'virtual', 'other')),
  CONSTRAINT mdt_entries_input_mode_chk CHECK (input_mode IN ('typed', 'scan')),
  CONSTRAINT mdt_entries_harmonisation_status_chk CHECK (harmonisation_status IN ('pending', 'approved', 'not_needed')),
  CONSTRAINT mdt_entries_lists_chk CHECK (
    jsonb_typeof(diagnoses) = 'array' AND jsonb_typeof(recommendations) = 'array'
    AND jsonb_typeof(investigations) = 'array' AND jsonb_typeof(prescriptions) = 'array'),
  CONSTRAINT mdt_entries_harmonisation_chk CHECK (jsonb_typeof(harmonisation) = 'object'),
  CONSTRAINT mdt_entries_scan_chk CHECK (scan IS NULL OR jsonb_typeof(scan) = 'object')
);
CREATE INDEX IF NOT EXISTS idx_mdt_entries_patient ON public.mdt_entries (patient_id);
CREATE INDEX IF NOT EXISTS idx_mdt_entries_harmonisation_status ON public.mdt_entries (harmonisation_status);
CREATE INDEX IF NOT EXISTS idx_mdt_entries_updated ON public.mdt_entries (updated_at);

-- Prescriptions replaced by a harmonised prescription.
DO $$
BEGIN
  IF to_regclass('public.prescriptions') IS NOT NULL THEN
    ALTER TABLE public.prescriptions ADD COLUMN IF NOT EXISTS superseded_at TIMESTAMPTZ;
    ALTER TABLE public.prescriptions ADD COLUMN IF NOT EXISTS superseded_by TEXT;
  ELSE
    RAISE NOTICE 'skipped %: table not present', 'prescriptions';
  END IF;
END $$;

-- ── updated_at ──────────────────────────────────────────────────────────────
-- The device stamps updated_at and sync compares it, so the trigger only fills
-- it when a writer left it out; it never overrides the device's value.
CREATE OR REPLACE FUNCTION public.app_mdt_entries_touch()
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

DROP TRIGGER IF EXISTS app_mdt_entries_touch ON public.mdt_entries;
CREATE TRIGGER app_mdt_entries_touch
  BEFORE INSERT OR UPDATE ON public.mdt_entries
  FOR EACH ROW EXECUTE FUNCTION public.app_mdt_entries_touch();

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
  EXECUTE 'ALTER TABLE public.mdt_entries ENABLE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS app_members_all ON public.mdt_entries';
  EXECUTE 'DROP POLICY IF EXISTS app_scoped_all ON public.mdt_entries';
  IF scoped THEN
    EXECUTE format('CREATE POLICY app_scoped_all ON public.mdt_entries FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', expr, expr);
  ELSE
    EXECUTE 'CREATE POLICY app_members_all ON public.mdt_entries FOR ALL TO authenticated '
            'USING (public.is_app_member()) WITH CHECK (public.is_app_member())';
  END IF;
END $$;

-- An MDT entry is part of the clinical record: no client deletes it.
DROP POLICY IF EXISTS app_mdt_entries_no_delete ON public.mdt_entries;
CREATE POLICY app_mdt_entries_no_delete ON public.mdt_entries AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

GRANT SELECT, INSERT, UPDATE ON public.mdt_entries TO authenticated;
GRANT ALL ON public.mdt_entries TO service_role;

NOTIFY pgrst, 'reload schema';
