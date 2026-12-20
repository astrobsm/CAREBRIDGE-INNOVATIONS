-- ============================================================================
-- Treatment plan sections
--
-- The New treatment plan page now builds a structured plan (owner request
-- 19 Dec 2026): diagnoses (ICD-10-CM with a comment), investigations with how
-- often, nursing care, risk assessment and monitoring with how often,
-- nutrition, the prescriptions it made (real prescriptions, linked by line),
-- every wound with its own site, stage, phase, dressings and debridement,
-- physiotherapy and planned procedures; and the "done" ticks that show what
-- is due today and what is overdue.
--
-- Existing table, one new column:
--   treatment_plans.care_plan   JSONB (src/domains/treatment-planning/carePlan/types.ts).
--                               NULL on every plan made before this, and on
--                               admission plans.
--
-- Without this column the device keeps the sections locally and the sync
-- drops the field (PGRST204 handling), so other devices would see a plan with
-- no sections: run this before the page is used on more than one device.
--
-- ACCESS
--   No new table and no policy or grant change: treatment_plans keeps its
--   existing policies (members-only / hospital-scoped) and grants. Nothing is
--   granted to anon here.
--
-- Additive and idempotent: safe to run and to re-run. Run by hand in the
-- Supabase SQL editor.
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.treatment_plans') IS NOT NULL THEN
    ALTER TABLE public.treatment_plans ADD COLUMN IF NOT EXISTS care_plan JSONB;   -- carePlan
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'treatment_plans_care_plan_chk') THEN
      ALTER TABLE public.treatment_plans ADD CONSTRAINT treatment_plans_care_plan_chk
        CHECK (care_plan IS NULL OR (
          jsonb_typeof(care_plan) = 'object'
          AND care_plan->>'version' = '1'
          AND octet_length(care_plan::text) <= 524288
          AND jsonb_typeof(COALESCE(care_plan->'nutrition', '{}'::jsonb)) = 'object'
          AND jsonb_typeof(COALESCE(care_plan->'nutrition'->'monitoring', '[]'::jsonb)) = 'array'
          AND jsonb_array_length(COALESCE(care_plan->'nutrition'->'monitoring', '[]'::jsonb)) <= 200
          AND jsonb_typeof(COALESCE(care_plan->'done', '[]'::jsonb)) = 'array'
          AND jsonb_array_length(COALESCE(care_plan->'done', '[]'::jsonb)) <= 2000
          AND jsonb_typeof(COALESCE(care_plan->'diagnoses', '[]'::jsonb)) = 'array'
          AND jsonb_array_length(COALESCE(care_plan->'diagnoses', '[]'::jsonb)) <= 200
          AND jsonb_typeof(COALESCE(care_plan->'investigations', '[]'::jsonb)) = 'array'
          AND jsonb_array_length(COALESCE(care_plan->'investigations', '[]'::jsonb)) <= 200
          AND jsonb_typeof(COALESCE(care_plan->'nursing', '[]'::jsonb)) = 'array'
          AND jsonb_array_length(COALESCE(care_plan->'nursing', '[]'::jsonb)) <= 200
          AND jsonb_typeof(COALESCE(care_plan->'risks', '[]'::jsonb)) = 'array'
          AND jsonb_array_length(COALESCE(care_plan->'risks', '[]'::jsonb)) <= 200
          AND jsonb_typeof(COALESCE(care_plan->'monitoring', '[]'::jsonb)) = 'array'
          AND jsonb_array_length(COALESCE(care_plan->'monitoring', '[]'::jsonb)) <= 200
          AND jsonb_typeof(COALESCE(care_plan->'medicines', '[]'::jsonb)) = 'array'
          AND jsonb_array_length(COALESCE(care_plan->'medicines', '[]'::jsonb)) <= 200
          AND jsonb_typeof(COALESCE(care_plan->'wounds', '[]'::jsonb)) = 'array'
          AND jsonb_array_length(COALESCE(care_plan->'wounds', '[]'::jsonb)) <= 200
          AND jsonb_typeof(COALESCE(care_plan->'physio', '[]'::jsonb)) = 'array'
          AND jsonb_array_length(COALESCE(care_plan->'physio', '[]'::jsonb)) <= 200
          AND jsonb_typeof(COALESCE(care_plan->'procedures', '[]'::jsonb)) = 'array'
          AND jsonb_array_length(COALESCE(care_plan->'procedures', '[]'::jsonb)) <= 200));
    END IF;
  ELSE
    RAISE NOTICE 'skipped %: table not present', 'treatment_plans';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

-- Read-only check (shown in the SQL editor's results): the new column and its rule.
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'treatment_plans' AND column_name = 'care_plan';
