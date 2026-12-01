-- ============================================================================
-- Owner sign-off answers
--
-- New practice table (not a patient table: not hospital-scoped):
--   owner_signoff_answers   one row per item the owner has answered in
--                           Settings -> Owner sign-off (Dexie
--                           ownerSignoffAnswers, src/domains/owner-signoff).
--                           item_id is the stable item key from
--                           src/domains/owner-signoff/data/items.ts:
--                             price:<consumable id>   a consumable price (₦)
--                             fee:<procedure id>      a surgeon's fee (₦) or
--                                                     "not offered"
--                             tube:, q:, dose:, rx:   lab tube, clinical
--                                                     question, dose check,
--                                                     reaction screen (Agree /
--                                                     Change + text)
--                           kind / value / text is the current answer; status
--                           draft or submitted. A SUBMITTED price or fee is
--                           applied to bills and estimates on every device;
--                           while a change is a draft, the last submitted
--                           answer (the newest element of history) applies.
--                           history: earlier submitted answers, one JSONB
--                           element each {kind, value, text, answeredBy,
--                           answeredAt, submittedBy, submittedAt, replacedAt}.
--   A row is never deleted: an answer is changed and re-submitted.
--
-- ACCESS
--   Every member reads (billing on any device uses the confirmed prices);
--   only the super administrator (the owner) adds or changes a row
--   (RESTRICTIVE, as nutrition_foods). No client deletes. Policies named app_*
--   so the RLS lockdown keeps them; hospital scoping class 'members' (not
--   patient data). anon is given nothing.
--
-- Additive and idempotent — safe to run and to re-run. Run by hand in the
-- Supabase SQL editor.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.owner_signoff_answers (
  id                         TEXT PRIMARY KEY,
  item_id                    TEXT NOT NULL,
  section                    TEXT NOT NULL,
  kind                       TEXT NOT NULL,
  value                      BIGINT,                  -- whole naira
  text                       TEXT,
  status                     TEXT NOT NULL DEFAULT 'draft',
  answered_by                TEXT NOT NULL,
  answered_by_name           TEXT,
  answered_at                TIMESTAMPTZ NOT NULL,
  submitted_by               TEXT,
  submitted_by_name          TEXT,
  submitted_at               TIMESTAMPTZ,
  history                    JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT owner_signoff_answers_id_chk CHECK (id = item_id),
  CONSTRAINT owner_signoff_answers_section_chk CHECK (section IN ('A', 'B', 'C', 'D', 'E', 'F')),
  CONSTRAINT owner_signoff_answers_kind_chk CHECK (kind IN ('agree', 'change', 'price', 'not_offered')),
  CONSTRAINT owner_signoff_answers_status_chk CHECK (status IN ('draft', 'submitted')),
  CONSTRAINT owner_signoff_answers_value_chk CHECK ((kind = 'price') = (value IS NOT NULL) AND (value IS NULL OR (value > 0 AND value <= 100000000))),
  CONSTRAINT owner_signoff_answers_change_text_chk CHECK (kind <> 'change' OR length(btrim(coalesce(text, ''))) > 0),
  CONSTRAINT owner_signoff_answers_text_chk CHECK (text IS NULL OR length(text) <= 2000),
  CONSTRAINT owner_signoff_answers_submitted_chk CHECK ((status = 'submitted') = (submitted_at IS NOT NULL)),
  CONSTRAINT owner_signoff_answers_history_chk CHECK (jsonb_typeof(history) = 'array')
);
CREATE INDEX IF NOT EXISTS idx_owner_signoff_answers_section ON public.owner_signoff_answers (section);
CREATE INDEX IF NOT EXISTS idx_owner_signoff_answers_updated ON public.owner_signoff_answers (updated_at);

-- ── updated_at ──────────────────────────────────────────────────────────────
-- The device stamps updated_at and sync compares it, so the trigger only fills
-- it when a writer left it out; it never overrides the device's value.
CREATE OR REPLACE FUNCTION public.app_owner_signoff_answers_touch()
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

DROP TRIGGER IF EXISTS app_owner_signoff_answers_touch ON public.owner_signoff_answers;
CREATE TRIGGER app_owner_signoff_answers_touch
  BEFORE INSERT OR UPDATE ON public.owner_signoff_answers
  FOR EACH ROW EXECUTE FUNCTION public.app_owner_signoff_answers_touch();

-- ── Row level security ──────────────────────────────────────────────────────
-- As the nutrition reference tables: the members policy the RLS lockdown and
-- the hospital scoping (class 'members') also write, narrowed by RESTRICTIVE
-- policies, so re-running either file can never open writes to every member.
ALTER TABLE public.owner_signoff_answers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS app_members_all ON public.owner_signoff_answers;
CREATE POLICY app_members_all ON public.owner_signoff_answers FOR ALL TO authenticated
  USING (public.is_app_member()) WITH CHECK (public.is_app_member());

-- Only the super administrator (the owner) answers.
DROP POLICY IF EXISTS app_owner_signoff_insert ON public.owner_signoff_answers;
CREATE POLICY app_owner_signoff_insert ON public.owner_signoff_answers AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (public.is_app_super_admin());

DROP POLICY IF EXISTS app_owner_signoff_update ON public.owner_signoff_answers;
CREATE POLICY app_owner_signoff_update ON public.owner_signoff_answers AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (public.is_app_super_admin()) WITH CHECK (public.is_app_super_admin());

-- Never deleted by a client: an answer is changed and re-submitted.
DROP POLICY IF EXISTS app_owner_signoff_answers_no_delete ON public.owner_signoff_answers;
CREATE POLICY app_owner_signoff_answers_no_delete ON public.owner_signoff_answers AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

-- Exactly these grants, whatever the schema defaults gave: anon nothing,
-- members read / add / update under the policies above (no DELETE, no TRUNCATE).
REVOKE ALL ON public.owner_signoff_answers FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.owner_signoff_answers TO authenticated;
GRANT ALL ON public.owner_signoff_answers TO service_role;

NOTIFY pgrst, 'reload schema';
