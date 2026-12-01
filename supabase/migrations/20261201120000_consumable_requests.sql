-- ============================================================================
-- Consumable requests
--
-- New patient table (hospital-scoped, class 'patient' in
-- supabase/manual/20261020100000_hospital_scoping.sql):
--   consumable_requests   one row per request a doctor or nurse makes for a
--                         patient (Dexie consumableRequests,
--                         src/domains/consumables): the consumables picked
--                         from the master catalogue (cannulas, giving sets,
--                         syringes and needles, NG tubes, dressings...), one
--                         JSONB element per line:
--                           {id, itemId, name, variant, quantity, unit, note,
--                            sourcing 'in_hospital' | 'outside',
--                            dispensed, dispensedAt, dispensedBy, ...}
--                         Every request goes to the in-hospital pharmacy, which
--                         ticks each line dispensed. A line a doctor marked
--                         "patient to buy outside" (from the purchase list) is
--                         flagged there and not counted as to dispense.
--                         status follows the lines: pending /
--                         partially_dispensed / dispensed; cancelled with a
--                         reason (cancelled_at / _by / _reason).
--   A request is never deleted: it is cancelled.
--
-- ACCESS
--   Exactly as fluid_balance_entries: members-only now; when hospital scoping
--   is already on, the scoped policy is created directly, so the table is never
--   wider than its neighbours. Part of the clinical record: no client deletes
--   it (RESTRICTIVE, named app_* so the RLS lockdown and the scoping keep it).
--   anon is given nothing.
--
-- Additive and idempotent — safe to run and to re-run. Run by hand in the
-- Supabase SQL editor.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.consumable_requests (
  id                         TEXT PRIMARY KEY,
  patient_id                 TEXT NOT NULL,
  hospital_id                TEXT,
  admission_id               TEXT,
  lines                      JSONB NOT NULL,          -- one element per item requested (see above)
  status                     TEXT NOT NULL DEFAULT 'pending',
  requested_by               TEXT NOT NULL,
  requested_by_name          TEXT,
  requested_by_role          TEXT,
  notes                      TEXT,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  cancelled_at               TIMESTAMPTZ,
  cancelled_by               TEXT,
  cancelled_by_name          TEXT,
  cancelled_reason           TEXT,
  CONSTRAINT consumable_requests_status_chk CHECK (status IN ('pending', 'partially_dispensed', 'dispensed', 'cancelled')),
  CONSTRAINT consumable_requests_lines_chk CHECK (jsonb_typeof(lines) = 'array' AND jsonb_array_length(lines) BETWEEN 1 AND 100),
  CONSTRAINT consumable_requests_line_fields_chk CHECK (NOT jsonb_path_exists(lines,
    '$[*] ? (!exists(@.id) || !exists(@.name) || @.name.type() != "string"
            || !exists(@.quantity) || @.quantity.type() != "number" || @.quantity < 1 || @.quantity > 500
            || !exists(@.sourcing) || !(@.sourcing == "in_hospital" || @.sourcing == "outside"))')),
  CONSTRAINT consumable_requests_notes_chk CHECK (notes IS NULL OR length(notes) <= 500),
  CONSTRAINT consumable_requests_cancelled_chk CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL)),
  CONSTRAINT consumable_requests_cancel_reason_chk CHECK (cancelled_at IS NULL OR length(btrim(coalesce(cancelled_reason, ''))) > 0)
);
CREATE INDEX IF NOT EXISTS idx_consumable_requests_patient ON public.consumable_requests (patient_id);
CREATE INDEX IF NOT EXISTS idx_consumable_requests_status ON public.consumable_requests (status);
CREATE INDEX IF NOT EXISTS idx_consumable_requests_updated ON public.consumable_requests (updated_at);

-- ── updated_at ──────────────────────────────────────────────────────────────
-- The device stamps updated_at and sync compares it, so the trigger only fills
-- it when a writer left it out; it never overrides the device's value.
CREATE OR REPLACE FUNCTION public.app_consumable_requests_touch()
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

DROP TRIGGER IF EXISTS app_consumable_requests_touch ON public.consumable_requests;
CREATE TRIGGER app_consumable_requests_touch
  BEFORE INSERT OR UPDATE ON public.consumable_requests
  FOR EACH ROW EXECUTE FUNCTION public.app_consumable_requests_touch();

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
  EXECUTE 'ALTER TABLE public.consumable_requests ENABLE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS app_members_all ON public.consumable_requests';
  EXECUTE 'DROP POLICY IF EXISTS app_scoped_all ON public.consumable_requests';
  IF scoped THEN
    EXECUTE format('CREATE POLICY app_scoped_all ON public.consumable_requests FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', expr, expr);
  ELSE
    EXECUTE 'CREATE POLICY app_members_all ON public.consumable_requests FOR ALL TO authenticated '
            'USING (public.is_app_member()) WITH CHECK (public.is_app_member())';
  END IF;
END $$;

-- Part of the clinical record: no client deletes it (a request is cancelled
-- with a reason instead).
DROP POLICY IF EXISTS app_consumable_requests_no_delete ON public.consumable_requests;
CREATE POLICY app_consumable_requests_no_delete ON public.consumable_requests AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

-- Exactly these grants, whatever the schema defaults gave: anon nothing,
-- members read / add / update (no DELETE, no TRUNCATE).
REVOKE ALL ON public.consumable_requests FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.consumable_requests TO authenticated;
GRANT ALL ON public.consumable_requests TO service_role;

NOTIFY pgrst, 'reload schema';
