-- ============================================================================
-- Assisted reviews of wound photographs
--
-- WHAT THIS DOES, IN PLAIN ENGLISH
--   A clinician can ask for an "Assisted review" of a wound photograph: a
--   draft of the wound's characteristics, the differential diagnosis and a
--   holistic treatment plan. A doctor edits it and approves it; only then does
--   it count as part of the record. This file creates the cloud table the
--   reviews are mirrored to, so every device sees them. The photographs are
--   NOT copied here: a review only points at them. Nothing else changes.
--
-- New patient table (hospital-scoped, class 'patient' in
-- supabase/manual/20261020100000_hospital_scoping.sql):
--   wound_reviews  one row per review: the photo(s) it looked at, the draft as
--                  it came back, the current (edited) text, its status (draft,
--                  approved, discarded), who asked for it, who last edited it
--                  and who approved it, under which role, when.
--
-- APPROVAL RULES (enforced here, not only in the app)
--   * An approval is recorded only by the signed-in person, under their own
--     role, and only a doctor may record one: super_admin, consultant,
--     surgeon, plastic_surgeon, senior_registrar, registrar, resident,
--     medical_officer, doctor (owner's choice, 14 Dec 2026).
--   * An approved review's text cannot change while it stays approved: an
--     edit sends it back to draft, and it needs approving again.
--   * A copy older than the stored one (a device that was offline) never
--     overwrites it, so a late draft cannot undo an approval.
--   * No client deletes a review (discarding is a status).
--
-- ACCESS
--   Exactly as scan_jobs: members-only now; when hospital scoping is already
--   on, the scoped policy is created directly, so the new table is never wider
--   than its neighbours. The public (anon) has no access at all.
--
-- Additive and idempotent: safe to run and to re-run. Touches no existing
-- table. Run by hand in the Supabase SQL editor.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.wound_reviews (
  id                 TEXT PRIMARY KEY,
  patient_id         TEXT NOT NULL,
  hospital_id        TEXT,
  source             TEXT NOT NULL,
  source_id          TEXT NOT NULL,
  wound_id           TEXT,
  photo_refs         JSONB NOT NULL DEFAULT '[]'::jsonb,
  body_site          TEXT,
  status             TEXT NOT NULL DEFAULT 'draft',
  draft              JSONB NOT NULL DEFAULT '{}'::jsonb,
  review             JSONB NOT NULL DEFAULT '{}'::jsonb,
  context            JSONB NOT NULL DEFAULT '{}'::jsonb,
  requested_by       TEXT NOT NULL,
  requested_by_name  TEXT,
  requested_at       TIMESTAMPTZ NOT NULL,
  edited_by          TEXT,
  edited_by_name     TEXT,
  edited_at          TIMESTAMPTZ,
  approved_by        TEXT,
  approved_by_name   TEXT,
  approved_role      TEXT,
  approved_at        TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT wound_reviews_source_chk CHECK (source IN ('wound_monitor', 'patient_photo', 'skin_graft')),
  CONSTRAINT wound_reviews_status_chk CHECK (status IN ('draft', 'approved', 'discarded')),
  CONSTRAINT wound_reviews_approval_chk CHECK (
    (status = 'approved' AND approved_by IS NOT NULL AND approved_role IS NOT NULL AND approved_at IS NOT NULL)
    OR (status <> 'approved' AND approved_by IS NULL AND approved_role IS NULL AND approved_at IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS idx_wound_reviews_patient ON public.wound_reviews (patient_id);
CREATE INDEX IF NOT EXISTS idx_wound_reviews_source ON public.wound_reviews (source_id);
CREATE INDEX IF NOT EXISTS idx_wound_reviews_updated ON public.wound_reviews (updated_at);

-- ── Who may approve ─────────────────────────────────────────────────────────
-- True when p_approved_by is the signed-in, active user, p_role is their own
-- role, and that role is a doctor's.
CREATE OR REPLACE FUNCTION public.app_is_own_wound_review_approval(p_approved_by TEXT, p_role TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users u
     WHERE u.auth_user_id = auth.uid()
       AND u.is_active IS TRUE
       AND u.id::text = p_approved_by
       AND u.role::text = p_role
       AND u.role::text IN ('super_admin', 'consultant', 'surgeon', 'plastic_surgeon', 'senior_registrar',
                            'registrar', 'resident', 'medical_officer', 'doctor')
  )
$$;
REVOKE ALL ON FUNCTION public.app_is_own_wound_review_approval(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_is_own_wound_review_approval(TEXT, TEXT) TO authenticated, service_role;

-- ── The approval rules ──────────────────────────────────────────────────────
-- The service role (server jobs, the SQL editor) is trusted and skips the
-- "own approval" check; everyone else is held to it.
CREATE OR REPLACE FUNCTION public.app_wound_reviews_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  trusted BOOLEAN := coalesce(auth.role(), '') = 'service_role' OR auth.uid() IS NULL;
  approval_changed BOOLEAN;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- A late copy (older than what is stored) never overwrites it.
    IF NEW.updated_at < OLD.updated_at THEN
      RETURN OLD;
    END IF;
    -- The request itself never changes.
    IF NEW.patient_id IS DISTINCT FROM OLD.patient_id
       OR NEW.source IS DISTINCT FROM OLD.source
       OR NEW.source_id IS DISTINCT FROM OLD.source_id
       OR NEW.draft IS DISTINCT FROM OLD.draft
       OR NEW.requested_by IS DISTINCT FROM OLD.requested_by
       OR NEW.requested_at IS DISTINCT FROM OLD.requested_at THEN
      RAISE EXCEPTION 'wound_reviews %: the request and the draft are kept as they were', OLD.id
        USING ERRCODE = 'check_violation';
    END IF;
    -- A discarded review stays discarded.
    IF OLD.status = 'discarded' AND NEW.status IS DISTINCT FROM 'discarded' THEN
      RAISE EXCEPTION 'wound_reviews %: a discarded review cannot be reopened', OLD.id
        USING ERRCODE = 'check_violation';
    END IF;
    -- An approved review's text cannot change while it stays approved.
    IF OLD.status = 'approved' AND NEW.status = 'approved'
       AND NEW.approved_by IS NOT DISTINCT FROM OLD.approved_by
       AND NEW.approved_at IS NOT DISTINCT FROM OLD.approved_at
       AND NEW.review IS DISTINCT FROM OLD.review THEN
      RAISE EXCEPTION 'wound_reviews %: an edited review must be approved again', OLD.id
        USING ERRCODE = 'check_violation';
    END IF;
    approval_changed := NEW.status = 'approved' AND (
      OLD.status IS DISTINCT FROM 'approved'
      OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
      OR NEW.approved_role IS DISTINCT FROM OLD.approved_role
      OR NEW.approved_at IS DISTINCT FROM OLD.approved_at);
  ELSE
    -- The sync sends rows as upserts: an INSERT of a row that already exists
    -- becomes an UPDATE, and the UPDATE branch above judges it against the
    -- stored copy. (Another device re-sending a doctor's approval is fine.)
    IF EXISTS (SELECT 1 FROM public.wound_reviews w WHERE w.id = NEW.id) THEN
      RETURN NEW;
    END IF;
    approval_changed := NEW.status = 'approved';
  END IF;

  IF approval_changed AND NOT trusted
     AND NOT public.app_is_own_wound_review_approval(NEW.approved_by, NEW.approved_role) THEN
    RAISE EXCEPTION 'wound_reviews %: only the signed-in doctor can record their own approval', NEW.id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS app_wound_reviews_guard ON public.wound_reviews;
CREATE TRIGGER app_wound_reviews_guard
  BEFORE INSERT OR UPDATE ON public.wound_reviews
  FOR EACH ROW EXECUTE FUNCTION public.app_wound_reviews_guard();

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
  EXECUTE 'ALTER TABLE public.wound_reviews ENABLE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS app_members_all ON public.wound_reviews';
  EXECUTE 'DROP POLICY IF EXISTS app_scoped_all ON public.wound_reviews';
  IF scoped THEN
    EXECUTE format('CREATE POLICY app_scoped_all ON public.wound_reviews FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', expr, expr);
  ELSE
    EXECUTE 'CREATE POLICY app_members_all ON public.wound_reviews FOR ALL TO authenticated '
            'USING (public.is_app_member()) WITH CHECK (public.is_app_member())';
  END IF;

  -- Registered for the scoping switch, so turning scoping on (or off) later
  -- treats this table like its neighbours.
  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('wound_reviews', 'patient', 'patient_id', 'hospital_id', NULL, NULL)
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- A review stays in the record (discarding is a status): no client deletes it.
DROP POLICY IF EXISTS app_wound_reviews_no_delete ON public.wound_reviews;
CREATE POLICY app_wound_reviews_no_delete ON public.wound_reviews AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

REVOKE ALL ON public.wound_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.wound_reviews TO authenticated;
GRANT ALL ON public.wound_reviews TO service_role;
REVOKE ALL ON FUNCTION public.app_wound_reviews_guard() FROM PUBLIC, anon;
