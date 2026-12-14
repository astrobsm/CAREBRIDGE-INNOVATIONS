-- ============================================================================
-- Assisted review, stage 2: scar and NPWT photos (15 Dec 2026)
-- ============================================================================
-- Stage 1 (20261223100000_wound_reviews.sql) reviews wound-monitor, patient
-- and skin-graft photos. Stage 2 adds two more places a reviewed photo can
-- live:
--   scar_assessment  an assessment in the Scar Monitor (scarAssessments)
--   npwt_session     an NPWT session's progress photo (npwtSessions)
-- Burn photos are reviewed from the patient's photo gallery (source
-- patient_photo), so they need nothing here.
--
-- This only widens the CHECK on wound_reviews.source. The trigger, the
-- approval rules and the access policies are unchanged.
--
-- Idempotent: safe to run and to re-run. Run by hand in the Supabase SQL editor.
-- ============================================================================

ALTER TABLE public.wound_reviews DROP CONSTRAINT IF EXISTS wound_reviews_source_chk;
ALTER TABLE public.wound_reviews ADD CONSTRAINT wound_reviews_source_chk
  CHECK (source IN ('wound_monitor', 'patient_photo', 'skin_graft', 'scar_assessment', 'npwt_session'));
