-- ============================================================================
-- Wound classification: acute or chronic, then the wound type
--
-- Every module that classifies a wound now asks Acute or Chronic first and
-- then offers the wound types for that choice (src/data/woundClassification.ts).
-- These columns let the choice sync between devices:
--
--   monitored_wounds.wound_chronicity    'acute' | 'chronic' (the wound type
--                                         itself is the existing wound_type)
--   wounds.chronicity                    'acute' | 'chronic'
--   wounds.classification                the chosen wound type, e.g.
--                                         'Sickle cell leg ulcer' (type keeps
--                                         its coarse code for older readers)
--   npwt_sessions.wound_chronicity       'acute' | 'chronic'
--   npwt_sessions.wound_classification   the chosen wound type (wound_type
--                                         keeps its NPWT code)
--
-- Nullable, no default: older rows stay as they are, and the app reads
-- acute/chronic from the stored type where it can. Additive only; the row
-- security already on these tables covers the new columns.
-- ============================================================================

ALTER TABLE public.monitored_wounds ADD COLUMN IF NOT EXISTS wound_chronicity text;
ALTER TABLE public.wounds ADD COLUMN IF NOT EXISTS chronicity text;
ALTER TABLE public.wounds ADD COLUMN IF NOT EXISTS classification text;
ALTER TABLE public.npwt_sessions ADD COLUMN IF NOT EXISTS wound_chronicity text;
ALTER TABLE public.npwt_sessions ADD COLUMN IF NOT EXISTS wound_classification text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'monitored_wounds_wound_chronicity_chk') THEN
    ALTER TABLE public.monitored_wounds ADD CONSTRAINT monitored_wounds_wound_chronicity_chk
      CHECK (wound_chronicity IS NULL OR wound_chronicity IN ('acute', 'chronic'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'wounds_chronicity_chk') THEN
    ALTER TABLE public.wounds ADD CONSTRAINT wounds_chronicity_chk
      CHECK (chronicity IS NULL OR chronicity IN ('acute', 'chronic'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'npwt_sessions_wound_chronicity_chk') THEN
    ALTER TABLE public.npwt_sessions ADD CONSTRAINT npwt_sessions_wound_chronicity_chk
      CHECK (wound_chronicity IS NULL OR wound_chronicity IN ('acute', 'chronic'));
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
