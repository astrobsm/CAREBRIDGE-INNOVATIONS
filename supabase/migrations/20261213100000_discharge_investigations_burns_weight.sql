-- Discharge investigations and the burns calculation weight as their own
-- columns (owner decisions, 7 Dec 2026). Safe to run twice.
--
-- discharge_summaries
--   investigations       JSONB array, one object per result put on the summary:
--                        {test, name, value, unit, flag, at, source, investigationId}
--                        (app field DischargeSummary.investigations)
--   investigations_note  free text typed under the picked results
--                        (app field DischargeSummary.investigationsNote)
--   The app still writes the same lines into hospital_course under
--   "Investigations during this admission:", so older readers keep showing them.
--
-- burn_assessments
--   weight_kg      the weight (kg) the fluids / nutrition were worked out on
--   weight_source  where it came from: the record (e.g. 'Vital signs') or 'Entered'
--   weight_at      when that record weight was taken (NULL when entered)
--   (app fields BurnAssessment.weightKg / weightSource / weightAt)
--
-- Without these columns the cloud sync drops the fields (PGRST204) and they
-- stay on the device that wrote them.

DO $$
BEGIN
  IF to_regclass('public.discharge_summaries') IS NOT NULL THEN
    ALTER TABLE public.discharge_summaries ADD COLUMN IF NOT EXISTS investigations JSONB;
    ALTER TABLE public.discharge_summaries ADD COLUMN IF NOT EXISTS investigations_note TEXT;
    -- Only on a JSONB column (an older column of another type is left alone),
    -- and NOT VALID: rows already there are not checked, new ones are.
    IF (SELECT data_type FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'discharge_summaries' AND column_name = 'investigations') <> 'jsonb' THEN
      RAISE WARNING 'discharge_summaries.investigations exists and is not JSONB: the app expects JSONB';
    ELSIF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'discharge_summaries_investigations_is_array'
        AND conrelid = 'public.discharge_summaries'::regclass
    ) THEN
      ALTER TABLE public.discharge_summaries
        ADD CONSTRAINT discharge_summaries_investigations_is_array
        CHECK (investigations IS NULL OR jsonb_typeof(investigations) = 'array') NOT VALID;
    END IF;
    COMMENT ON COLUMN public.discharge_summaries.investigations IS
      'Results put on the discharge summary: [{test, name, value, unit, flag, at, source, investigationId}] (app: investigations).';
    COMMENT ON COLUMN public.discharge_summaries.investigations_note IS
      'Free-text investigations typed on the discharge summary (app: investigationsNote).';
  ELSE
    RAISE NOTICE 'skipped: public.discharge_summaries not present';
  END IF;

  IF to_regclass('public.burn_assessments') IS NOT NULL THEN
    ALTER TABLE public.burn_assessments ADD COLUMN IF NOT EXISTS weight_kg NUMERIC;
    ALTER TABLE public.burn_assessments ADD COLUMN IF NOT EXISTS weight_source TEXT;
    ALTER TABLE public.burn_assessments ADD COLUMN IF NOT EXISTS weight_at TIMESTAMPTZ;
    IF (SELECT data_type FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'burn_assessments' AND column_name = 'weight_kg') <> 'numeric' THEN
      RAISE WARNING 'burn_assessments.weight_kg exists and is not NUMERIC: the app expects a number';
    ELSIF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'burn_assessments_weight_kg_positive'
        AND conrelid = 'public.burn_assessments'::regclass
    ) THEN
      ALTER TABLE public.burn_assessments
        ADD CONSTRAINT burn_assessments_weight_kg_positive
        CHECK (weight_kg IS NULL OR weight_kg > 0) NOT VALID;
    END IF;
    COMMENT ON COLUMN public.burn_assessments.weight_kg IS
      'Weight (kg) the burn fluids and nutrition were calculated on (app: weightKg). NULL on assessments saved before 7 Dec 2026.';
    COMMENT ON COLUMN public.burn_assessments.weight_source IS
      'Where the calculation weight came from: a record source such as Vital signs, or Entered (app: weightSource).';
    COMMENT ON COLUMN public.burn_assessments.weight_at IS
      'When the record weight was taken; NULL when the weight was entered on the form (app: weightAt).';
  ELSE
    RAISE NOTICE 'skipped: public.burn_assessments not present';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
