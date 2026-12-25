-- ============================================================================
-- Photo series and the "To analyse" list (owner request, 25 Dec 2026)
--
-- The patient page's "Photo series" quick action takes many photos of one
-- patient with the in-app camera and saves them as ordinary patient_photos
-- rows, marked "to analyse". These columns carry that mark:
--
--   series_id          the batch the photo was taken in (one id per save)
--   analysis_status    'to_analyse' or 'analysed' (NULL for every other photo)
--   analysed_at        when it was ticked off
--   analysed_by_id     who ticked it off (user id)
--   analysed_by_name   their name, as shown
--
-- Additive and idempotent: columns only, no data changed, no policy changed
-- (the table's existing access rules cover the new columns). Safe to run and
-- to re-run. Run by hand in the Supabase SQL editor.
--
-- Until this has run, the app still saves series photos: sync drops the
-- columns the cloud does not have yet, so the "to analyse" mark stays on the
-- device that took them. After running it: update devices, then Re-send all.
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.patient_photos') IS NULL THEN
    RAISE EXCEPTION 'patient_photos does not exist: run 20261129130000_patient_photos.sql first';
  END IF;

  ALTER TABLE public.patient_photos ADD COLUMN IF NOT EXISTS series_id        TEXT;
  ALTER TABLE public.patient_photos ADD COLUMN IF NOT EXISTS analysis_status  TEXT;
  ALTER TABLE public.patient_photos ADD COLUMN IF NOT EXISTS analysed_at      TIMESTAMPTZ;
  ALTER TABLE public.patient_photos ADD COLUMN IF NOT EXISTS analysed_by_id   TEXT;
  ALTER TABLE public.patient_photos ADD COLUMN IF NOT EXISTS analysed_by_name TEXT;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'patient_photos_analysis_status_chk') THEN
    ALTER TABLE public.patient_photos ADD CONSTRAINT patient_photos_analysis_status_chk
      CHECK (analysis_status IS NULL OR analysis_status IN ('to_analyse', 'analysed'));
  END IF;
END $$;

-- The list is read per patient; most photos have no status, so index only those that do.
CREATE INDEX IF NOT EXISTS idx_patient_photos_to_analyse
  ON public.patient_photos (patient_id)
  WHERE analysis_status = 'to_analyse';

NOTIFY pgrst, 'reload schema';
