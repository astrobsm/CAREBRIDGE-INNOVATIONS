-- ============================================================================
-- Saved clerking templates (drafted for complaints with no built-in template)
--
-- New practice table (not patient data: not hospital-scoped):
--   clerking_condition_templates  one row per condition. When a doctor drafts
--                                 the clerking fields for a free-text complaint
--                                 (e.g. "Ingrown toe nail"), the fields are
--                                 saved here at once, so every device and every
--                                 doctor finds the condition in the complaint
--                                 search from then on (Dexie clerkingTemplates,
--                                 src/domains/clinical/clerkingPlan/savedTemplates.ts).
--                                 id = 'tpl_' + slug of the label; modules is
--                                 the validated question modules (the
--                                 clerking's own Question shape); status draft
--                                 until a clinician approves; an edit sends it
--                                 back to draft.
--   No patient name, number or answer is ever stored here: only the condition
--   name and its questions.
--
-- ACCESS
--   Every member reads, adds and updates (any doctor may draft, edit or
--   approve). No client deletes. Policies named app_* so the RLS lockdown keeps
--   them; hospital scoping class 'members'. anon is given nothing.
--
-- Additive and idempotent: safe to run and to re-run. Run by hand in the
-- Supabase SQL editor.
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.clerking_condition_templates (
  id                TEXT PRIMARY KEY,
  slug              TEXT NOT NULL,
  label             TEXT NOT NULL,
  modules           JSONB NOT NULL,
  status            TEXT NOT NULL DEFAULT 'draft',
  source            TEXT,
  drafted_at        TIMESTAMPTZ NOT NULL,
  drafted_by        TEXT,
  drafted_by_name   TEXT,
  approved_by       TEXT,
  approved_at       TIMESTAMPTZ,
  updated_by        TEXT,
  updated_by_name   TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT clerking_condition_templates_id_chk CHECK (id = 'tpl_' || slug),
  CONSTRAINT clerking_condition_templates_slug_chk CHECK (slug ~ '^[a-z0-9_]{1,60}$'),
  CONSTRAINT clerking_condition_templates_label_chk CHECK (length(btrim(label)) BETWEEN 1 AND 120),
  CONSTRAINT clerking_condition_templates_status_chk CHECK (status IN ('draft', 'approved')),
  CONSTRAINT clerking_condition_templates_approved_chk CHECK ((status = 'approved') = (approved_at IS NOT NULL)),
  CONSTRAINT clerking_condition_templates_modules_chk CHECK (
    jsonb_typeof(modules) = 'array' AND jsonb_array_length(modules) BETWEEN 1 AND 3
    AND octet_length(modules::text) <= 200000)
);
CREATE INDEX IF NOT EXISTS idx_clerking_condition_templates_updated ON public.clerking_condition_templates (updated_at);

-- updated_at: the device stamps it and sync compares it; the trigger only
-- fills it when a writer left it out.
CREATE OR REPLACE FUNCTION public.app_clerking_condition_templates_touch()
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

DROP TRIGGER IF EXISTS app_clerking_condition_templates_touch ON public.clerking_condition_templates;
CREATE TRIGGER app_clerking_condition_templates_touch
  BEFORE INSERT OR UPDATE ON public.clerking_condition_templates
  FOR EACH ROW EXECUTE FUNCTION public.app_clerking_condition_templates_touch();

-- Row level security: members read and write; nobody deletes.
ALTER TABLE public.clerking_condition_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS app_members_all ON public.clerking_condition_templates;
CREATE POLICY app_members_all ON public.clerking_condition_templates FOR ALL TO authenticated
  USING (public.is_app_member()) WITH CHECK (public.is_app_member());

DROP POLICY IF EXISTS app_clerking_condition_templates_no_delete ON public.clerking_condition_templates;
CREATE POLICY app_clerking_condition_templates_no_delete ON public.clerking_condition_templates AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

DO $$
BEGIN
  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('clerking_condition_templates', 'members', NULL, NULL, NULL, NULL)
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- Exactly these grants: anon nothing; members read / add / update (no DELETE, no TRUNCATE).
REVOKE ALL ON public.clerking_condition_templates FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.clerking_condition_templates TO authenticated;
GRANT ALL ON public.clerking_condition_templates TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Check: every row should say true.
SELECT 'table exists' AS check, to_regclass('public.clerking_condition_templates') IS NOT NULL AS ok
UNION ALL SELECT 'row level security on', relrowsecurity FROM pg_class WHERE oid = 'public.clerking_condition_templates'::regclass
UNION ALL SELECT 'members can read', has_table_privilege('authenticated', 'public.clerking_condition_templates', 'SELECT')
UNION ALL SELECT 'members cannot delete', NOT has_table_privilege('authenticated', 'public.clerking_condition_templates', 'DELETE')
UNION ALL SELECT 'public (anon) cannot read', NOT has_table_privilege('anon', 'public.clerking_condition_templates', 'SELECT');
