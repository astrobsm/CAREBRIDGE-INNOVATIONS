-- ============================================================================
-- Prescribing safety check
--
-- Before any medicine is prescribed or added to a treatment plan, the
-- prescriber answers a per-patient checklist of the allergies and conditions
-- that change drug choice (src/domains/medications/safety): penicillin,
-- cephalosporin, sulphonamide ("sulphur"), NSAID, opioid… allergies; G6PD
-- deficiency (Yes / No / Not tested), peptic ulcer disease or GI bleed,
-- asthma, kidney and liver disease, pregnancy and breastfeeding (females
-- 12–55), sickle cell disease, bleeding risk, heart failure, IHD, epilepsy,
-- myasthenia, long QT, porphyria, angle-closure glaucoma. Each medicine is
-- then screened against the answers.
--
-- Existing table, one new column:
--   patients.prescribing_safety   JSONB: { version: 1, answers: { <itemId>:
--                       { answer, detail?, at, by, byName?, fromRecord? } },
--                       updatedAt, updatedBy, lastConfirmedAt / By / ByName,
--                       history: [ { itemId, answer, previous?, at, by } ] }.
--                       NULL until the check is first done.
--
-- Overrides (a contraindicated medicine prescribed with a typed reason) are
-- kept on the medicine line itself, in prescriptions.medications[].
-- safetyOverrides (kind 'prescribing_safety'), which is already JSONB: no
-- change there.
--
-- Without this column the device keeps the answers locally and the sync drops
-- the field (PGRST204 handling), so other devices would ask the check again:
-- run this before the feature is used on more than one device.
--
-- ACCESS
--   No new table and no policy or grant change: patients keeps its existing
--   policies and grants. Nothing is granted to anon here.
--
-- Additive and idempotent — safe to run and to re-run. Run by hand in the
-- Supabase SQL editor.
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.patients') IS NOT NULL THEN
    ALTER TABLE public.patients ADD COLUMN IF NOT EXISTS prescribing_safety JSONB;   -- prescribingSafety
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'patients_prescribing_safety_chk') THEN
      ALTER TABLE public.patients ADD CONSTRAINT patients_prescribing_safety_chk
        CHECK (prescribing_safety IS NULL OR (
          jsonb_typeof(prescribing_safety) = 'object'
          AND jsonb_typeof(COALESCE(prescribing_safety->'answers', '{}'::jsonb)) = 'object'
          AND jsonb_typeof(COALESCE(prescribing_safety->'history', '[]'::jsonb)) = 'array'));
    END IF;
  ELSE
    RAISE NOTICE 'skipped %: table not present', 'patients';
  END IF;
END $$;
