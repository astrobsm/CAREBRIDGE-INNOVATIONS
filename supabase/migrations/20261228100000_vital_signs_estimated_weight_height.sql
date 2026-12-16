-- ============================================================================
-- Vital signs: weight and height estimated from knee height and MUAC (16 Dec 2026)
-- ============================================================================
-- When a patient cannot be weighed or stood, the Vitals page now estimates the
-- weight from knee height + mid-upper arm circumference (Ross Laboratories)
-- and the height from knee height (Chumlea). The owner chose to save how each
-- value was obtained, so every other screen can mark it "est.".
--
--   knee_height_cm   heel-to-knee height, cm, when measured
--   muac_cm          mid-upper arm circumference, cm, when measured
--   weight_method    'measured' or 'knee_height_muac'  (NULL on older rows = measured)
--   height_method    'measured' or 'knee_height'       (NULL on older rows = measured)
--
-- Adds four nullable columns to vital_signs and two CHECKs on the method values.
-- Nothing else changes: the access policies, triggers and existing rows are
-- untouched.
--
-- Idempotent: safe to run and to re-run. Run by hand in the Supabase SQL editor.
-- ============================================================================

ALTER TABLE public.vital_signs
  ADD COLUMN IF NOT EXISTS knee_height_cm NUMERIC,
  ADD COLUMN IF NOT EXISTS muac_cm NUMERIC,
  ADD COLUMN IF NOT EXISTS weight_method TEXT,
  ADD COLUMN IF NOT EXISTS height_method TEXT;

ALTER TABLE public.vital_signs DROP CONSTRAINT IF EXISTS vital_signs_weight_method_chk;
ALTER TABLE public.vital_signs ADD CONSTRAINT vital_signs_weight_method_chk
  CHECK (weight_method IS NULL OR weight_method IN ('measured', 'knee_height_muac'));

ALTER TABLE public.vital_signs DROP CONSTRAINT IF EXISTS vital_signs_height_method_chk;
ALTER TABLE public.vital_signs ADD CONSTRAINT vital_signs_height_method_chk
  CHECK (height_method IS NULL OR height_method IN ('measured', 'knee_height'));

-- Let the API see the new columns straight away.
NOTIFY pgrst, 'reload schema';
