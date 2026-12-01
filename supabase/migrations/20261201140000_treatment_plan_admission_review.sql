-- ============================================================================
-- Admission plan review
--
-- When a patient is admitted the app drafts ONE treatment plan for the
-- admission (src/domains/admissions/plan): the current medicines, care
-- orders, investigations awaiting results, staged care pathways, fluids and
-- consumables, for the admitting doctor to continue, modify or stop and then
-- approve. It is an ordinary treatment_plans row:
--   related_entity_type = 'admission', related_entity_id = the admission id,
--   status = 'pending_review' until approved, then 'active'.
--
-- Existing table, one new column:
--   treatment_plans.admission_review   JSONB: the imported items (each with
--                       its source), the header (allergies and reactions,
--                       active problems, implants), the doctor's decisions,
--                       and the approval (approvedAt / approvedById /
--                       approvedByName). NULL on every other plan.
--
-- Without this column the device keeps the review locally and the sync drops
-- the field (PGRST204 handling), so other devices would see a plan with no
-- items: run this before the feature is used on more than one device.
--
-- ACCESS
--   No new table and no policy or grant change: treatment_plans keeps its
--   existing policies (members-only / hospital-scoped) and grants. Nothing is
--   granted to anon here.
--
-- Additive and idempotent — safe to run and to re-run. Run by hand in the
-- Supabase SQL editor.
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.treatment_plans') IS NOT NULL THEN
    ALTER TABLE public.treatment_plans ADD COLUMN IF NOT EXISTS admission_review JSONB;   -- admissionReview
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'treatment_plans_admission_review_chk') THEN
      ALTER TABLE public.treatment_plans ADD CONSTRAINT treatment_plans_admission_review_chk
        CHECK (admission_review IS NULL OR (
          jsonb_typeof(admission_review) = 'object'
          AND COALESCE(admission_review->>'admissionId', '') <> ''
          AND COALESCE(admission_review->>'state', '') IN ('pending_review', 'approved')
          AND jsonb_typeof(COALESCE(admission_review->'items', '[]'::jsonb)) = 'array'
          AND jsonb_typeof(COALESCE(admission_review->'decisions', '[]'::jsonb)) = 'array'
          AND (admission_review->>'state' <> 'approved' OR COALESCE(admission_review->>'approvedAt', '') <> '')));
    END IF;
    -- Finding an admission's plan, and the plans awaiting review.
    CREATE INDEX IF NOT EXISTS idx_treatment_plans_admission_pending
      ON public.treatment_plans (related_entity_id)
      WHERE related_entity_type = 'admission';
  ELSE
    RAISE NOTICE 'skipped %: table not present', 'treatment_plans';
  END IF;
END $$;

-- Read-only check (shown in the SQL editor's results): any CHECK rule on
-- treatment_plans that could refuse status 'pending_review' or
-- related_entity_type 'admission'. Expected: only treatment_plans_admission_review_chk.
SELECT conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid = 'public.treatment_plans'::regclass AND contype = 'c'
ORDER BY conname;
