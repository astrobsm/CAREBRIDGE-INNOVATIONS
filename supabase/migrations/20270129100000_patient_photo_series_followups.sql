-- ============================================================================
-- Photo series follow-ups (owner request, 25 Dec 2026)
--
-- "Put back on list": a photo ticked off as analysed can go back on the
-- patient's "To analyse" list. Each step is kept on the photo row itself, so
-- it syncs with the photo (offline first) and needs no table of its own:
--
--   analysis_log   JSON array, oldest first, of
--                  {"action": "analysed" | "put_back", "at": ISO time,
--                   "byId": user id, "byName": name as shown}
--
-- analysed_at / analysed_by_id / analysed_by_name (20270127100000) still say
-- who last ticked it off; they are cleared when the photo is put back, and
-- the history keeps both steps.
--
-- Additive and idempotent: one column and one check, no data changed, no
-- policy changed (the table's existing access rules cover the column). Safe
-- to run and to re-run. Run by hand in the Supabase SQL editor, AFTER
-- 20270127100000_patient_photo_analysis.sql.
--
-- Until this has run, the app still works: sync drops the column the cloud
-- does not have yet, so the history stays on the device that made it. After
-- running it: update devices, then Re-send all.
--
-- (The other two follow-ups, series side by side and series photos on ward
-- links, need no SQL.)
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.patient_photos') IS NULL THEN
    RAISE EXCEPTION 'patient_photos does not exist: run 20261129130000_patient_photos.sql first';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'patient_photos' AND column_name = 'analysis_status'
  ) THEN
    RAISE EXCEPTION 'patient_photos.analysis_status is missing: run 20270127100000_patient_photo_analysis.sql first';
  END IF;

  ALTER TABLE public.patient_photos ADD COLUMN IF NOT EXISTS analysis_log JSONB;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'patient_photos_analysis_log_chk') THEN
    ALTER TABLE public.patient_photos ADD CONSTRAINT patient_photos_analysis_log_chk
      CHECK (analysis_log IS NULL OR jsonb_typeof(analysis_log) = 'array');
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
