-- ============================================================================
-- Pre-operative package and e-consent (surgery/preop)
--
-- No new table. surgeries gains:
--   preop_package               JSONB  Surgery.preopPackage: the package built
--                               when the operation is booked (investigations,
--                               pre-op counselling, fasting, medicines, post-op
--                               care plan, post-op counselling), the consent
--                               draft, the template last applied / pending,
--                               and every signed consent version (frozen
--                               content, its SHA-256 and the PDF's SHA-256,
--                               status signed / superseded / withdrawn).
--                               Signature images are NOT here: the signed PDF
--                               is a scanned_documents row (encounter_id = the
--                               surgery, extracted field eConsentRecordId).
--   procedure_review_module_id  TEXT   the procedure-review module the
--                               operation is for (stored link; it used to be
--                               matched by name and date only)
--   review_encounter_id         TEXT   the pre-op procedure review
--                               (clinical_encounters.id) it was planned from
--
-- ACCESS
--   Unchanged: the columns inherit the surgeries table's row level security
--   (and hospital scoping, when on). No policy is created or changed here.
--   Without these columns the sync's unknown-column handling would silently
--   drop the package on push, and the signed consent record would never reach
--   another device.
--
-- Additive and idempotent — safe to run and to re-run. Run by hand in the
-- Supabase SQL editor.
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.surgeries') IS NOT NULL THEN
    ALTER TABLE public.surgeries ADD COLUMN IF NOT EXISTS preop_package JSONB;               -- preopPackage
    ALTER TABLE public.surgeries ADD COLUMN IF NOT EXISTS procedure_review_module_id TEXT;   -- procedureReviewModuleId
    ALTER TABLE public.surgeries ADD COLUMN IF NOT EXISTS review_encounter_id TEXT;          -- reviewEncounterId
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'surgeries_preop_package_chk') THEN
      ALTER TABLE public.surgeries ADD CONSTRAINT surgeries_preop_package_chk
        CHECK (preop_package IS NULL OR (
          jsonb_typeof(preop_package) = 'object'
          AND jsonb_typeof(COALESCE(preop_package->'consents', '[]'::jsonb)) = 'array'
          AND jsonb_typeof(COALESCE(preop_package->'sections', '[]'::jsonb)) = 'array'));
    END IF;
    CREATE INDEX IF NOT EXISTS idx_surgeries_review_encounter ON public.surgeries (review_encounter_id);
  ELSE
    RAISE NOTICE 'skipped %: table not present', 'surgeries';
  END IF;
END $$;
