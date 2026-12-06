-- Structured post-operative note (owner's spec, 6 Dec 2026).
-- One JSONB column on the existing post-op note: the structured operation
-- facts, skin-prep steps, drains, specimens, held medicines and post-op orders
-- (app field PostOperativeNote.structuredNote). Without it the cloud sync
-- drops the field and the structured note stays on the device that wrote it.
-- Safe to run twice.

DO $$
BEGIN
  IF to_regclass('public.post_operative_notes') IS NOT NULL THEN
    ALTER TABLE public.post_operative_notes ADD COLUMN IF NOT EXISTS structured_note JSONB;
    COMMENT ON COLUMN public.post_operative_notes.structured_note IS
      'Structured operation note and post-op orders (app: structuredNote). Checked by the app before saving.';
  ELSE
    RAISE NOTICE 'skipped: public.post_operative_notes not present';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
