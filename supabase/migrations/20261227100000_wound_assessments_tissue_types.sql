-- ============================================================================
-- Wound Progress Monitor: new tissue types (16 Dec 2026)
-- ============================================================================
-- The owner's choices for the wound bed:
--   eschar            its own share, beside necrotic
--   exposed bone      its own traced share
--   exposed tendon    its own traced share
--   exposed hardware  its own traced share (plate, screw, wire, mesh)
--   foreign body      a tick-box finding with a note; not a share
--
-- Adds six columns to wound_assessments. Nothing else changes: the access
-- policies, triggers and existing rows are untouched, and existing rows read
-- the new columns as empty (NULL).
--
-- Idempotent: safe to run and to re-run. Run by hand in the Supabase SQL editor.
-- ============================================================================

ALTER TABLE public.wound_assessments
  ADD COLUMN IF NOT EXISTS eschar_pct NUMERIC,
  ADD COLUMN IF NOT EXISTS exposed_bone_pct NUMERIC,
  ADD COLUMN IF NOT EXISTS exposed_tendon_pct NUMERIC,
  ADD COLUMN IF NOT EXISTS exposed_hardware_pct NUMERIC,
  ADD COLUMN IF NOT EXISTS foreign_body BOOLEAN,
  ADD COLUMN IF NOT EXISTS foreign_body_note TEXT;

-- Let the API see the new columns straight away.
NOTIFY pgrst, 'reload schema';
