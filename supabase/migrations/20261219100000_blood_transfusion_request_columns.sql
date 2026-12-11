-- ============================================================================
-- Blood transfusion requests: the columns a saved request needs
--
-- WHAT THIS DOES, IN PLAIN ENGLISH
--   A blood transfusion request made on the Blood Transfusion page used to
--   live only on the screen: a reload, or another device, lost it. It is now
--   saved as a row in blood_transfusions (status 'requested') and the same
--   row is updated when the transfusion starts, as vitals are recorded, and
--   when it is completed or stopped for a reaction. The existing table has no
--   place yet for some of what the request holds, so this file adds those
--   columns. Nothing else changes.
--
-- New columns on public.blood_transfusions (all optional, all empty on the
-- rows that already exist):
--   products              every product requested, as JSON:
--                         [{ "productType": "packed_red_cells", "units": 2 }]
--                         (product_type still holds the first, for older readers)
--   hemoglobin_level      the haemoglobin given with the request (g/dL)
--   platelet_count        the platelet count given with the request
--   inr                   the INR given with the request
--   crossmatch_type       electronic / immediate_spin / full_crossmatch
--   special_requirements  JSON list, e.g. ["irradiated"]
--   consent_obtained      whether consent for transfusion was recorded
--   consent_date          when consent was recorded
--   consent_witness       who witnessed it
--
-- NOTHING IS ASSUMED
--   No column has a default. In particular consent_obtained has none: a row
--   where nobody recorded consent stays empty (NULL), it does not become
--   "false" or "true".
--
-- ACCESS
--   Unchanged. No policy, grant or index is touched; the new columns follow
--   the table's existing row level security.
--
-- ORDER
--   Update the app on every device and press Settings > Offline & Sync >
--   Re-send all first; then run this file; then press Re-send all again. Until
--   it is run, the app leaves these fields out of its uploads (and remembers
--   them), so the rest of each request is still saved in the cloud.
--
-- Additive and idempotent: safe to run and to re-run. Run by hand in the
-- Supabase SQL editor.
-- ============================================================================

ALTER TABLE public.blood_transfusions ADD COLUMN IF NOT EXISTS products JSONB;
ALTER TABLE public.blood_transfusions ADD COLUMN IF NOT EXISTS hemoglobin_level NUMERIC;
ALTER TABLE public.blood_transfusions ADD COLUMN IF NOT EXISTS platelet_count NUMERIC;
ALTER TABLE public.blood_transfusions ADD COLUMN IF NOT EXISTS inr NUMERIC;
ALTER TABLE public.blood_transfusions ADD COLUMN IF NOT EXISTS crossmatch_type TEXT;
ALTER TABLE public.blood_transfusions ADD COLUMN IF NOT EXISTS special_requirements JSONB;
ALTER TABLE public.blood_transfusions ADD COLUMN IF NOT EXISTS consent_obtained BOOLEAN;
ALTER TABLE public.blood_transfusions ADD COLUMN IF NOT EXISTS consent_date TIMESTAMPTZ;
ALTER TABLE public.blood_transfusions ADD COLUMN IF NOT EXISTS consent_witness TEXT;

-- Let the API see the new columns straight away.
NOTIFY pgrst, 'reload schema';
