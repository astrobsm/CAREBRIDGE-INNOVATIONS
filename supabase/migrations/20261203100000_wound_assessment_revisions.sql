-- ============================================================================
-- Wound assessments: edit history
--
-- A recorded wound assessment can now be adjusted (the outline re-traced, the
-- figures or the clinical findings corrected, the visit's date fixed). Each
-- edit is kept on the assessment itself, so the record shows what was changed,
-- by whom, when and why:
--
--   wound_assessments.revisions   JSONB array, oldest first, of
--                                 { at, by, byName, reason,
--                                   changes: [{ field, from, to }] }
--                                 (camelCase keys, as the app writes them)
--
-- Only changed fields are listed, and photographs are summarised rather than
-- copied, so the history stays small. The photographs themselves — now also
-- the unannotated frame (sourceImageData) and the scale line, so an outline
-- can be re-traced — live in the existing photos JSONB column and need no
-- change here.
--
-- Nullable, no default: assessments never edited have none. Additive only;
-- the row security already on this table covers the new column. Until this is
-- applied the app keeps the history on the device and the sync layer skips
-- the column (PGRST204).
-- ============================================================================

ALTER TABLE public.wound_assessments ADD COLUMN IF NOT EXISTS revisions jsonb;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'wound_assessments_revisions_is_array_chk') THEN
    ALTER TABLE public.wound_assessments ADD CONSTRAINT wound_assessments_revisions_is_array_chk
      CHECK (revisions IS NULL OR jsonb_typeof(revisions) = 'array');
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
