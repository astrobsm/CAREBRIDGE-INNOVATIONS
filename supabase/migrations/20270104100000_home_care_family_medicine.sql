-- ============================================================================
-- Home care: the caregiver link records whether each medicine dose was given
-- (owner's request, 21 Dec 2026: "medications given, based on the patient's
-- prescription").
--
-- No new tables, no new columns, no new grants. This replaces ONE function
-- (last defined in 20261231110000_home_care_family_vitals_io.sql), word for
-- word the same except one more accepted detail:
--
--   app_home_care_family_problem(link, payload)   also accepts, on a medicine
--       task only, details.med = 'given' | 'refused' | 'missed'.
--
-- Entries without it (older pages) are still accepted, as before. The tick
-- function, the charts and the fluid chart are unchanged.
--
-- Additive and idempotent: safe to run and to re-run. Run by hand in the
-- Supabase SQL editor AFTER 20261231110000_home_care_family_vitals_io.sql.
-- ============================================================================

DO $$
BEGIN
  IF to_regprocedure('public.app_home_care_vital_ok(text, numeric)') IS NULL THEN
    RAISE EXCEPTION 'Run 20261231110000_home_care_family_vitals_io.sql first.';
  END IF;
END $$;

-- ── A tick payload's problem, or NULL ───────────────────────────────────────
-- The same rules as src/domains/home-care/family/familyLogic.ts familyTickProblem.
CREATE OR REPLACE FUNCTION public.app_home_care_family_problem(l public.home_care_family_links, p JSONB)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  k TEXT;
  task JSONB;
  d JSONB;
  v_feed TEXT;
  c_vitals CONSTANT TEXT[] := ARRAY['sbp', 'dbp', 'pulse', 'temp', 'spo2', 'rr', 'glucose', 'pain', 'weightKg'];
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN RETURN 'payload'; END IF;
  IF octet_length(p::text) > 4000 THEN RETURN 'too large'; END IF;
  FOR k IN SELECT jsonb_object_keys(p) LOOP
    IF k NOT IN ('v', 'kind', 'clientTickId', 'taskId', 'doneAt', 'deviceSubmittedAt', 'doneBy', 'details', 'note') THEN
      RETURN 'unknown field';
    END IF;
  END LOOP;
  IF p -> 'v' IS DISTINCT FROM '1'::jsonb OR p ->> 'kind' IS DISTINCT FROM 'family_tick' THEN RETURN 'version'; END IF;
  IF coalesce(p ->> 'clientTickId', '') !~ '^[A-Za-z0-9_-]{8,80}$' THEN RETURN 'clientTickId'; END IF;
  SELECT t INTO task FROM jsonb_array_elements(coalesce(l.snapshot -> 'document' -> 'tasks', '[]'::jsonb)) t
   WHERE t ->> 'id' = p ->> 'taskId' LIMIT 1;
  IF task IS NULL THEN RETURN 'task'; END IF;
  BEGIN
    IF (p ->> 'doneAt')::timestamptz IS NULL OR (p ->> 'deviceSubmittedAt')::timestamptz IS NULL THEN RETURN 'time'; END IF;
  EXCEPTION WHEN OTHERS THEN
    RETURN 'time';
  END;
  IF (p ->> 'doneAt')::timestamptz > (p ->> 'deviceSubmittedAt')::timestamptz + interval '5 minutes' THEN RETURN 'time'; END IF;
  IF jsonb_typeof(p -> 'doneBy') IS DISTINCT FROM 'string' OR length(btrim(p ->> 'doneBy')) NOT BETWEEN 1 AND 120 THEN RETURN 'doneBy'; END IF;
  IF p ? 'note' AND p -> 'note' <> 'null'::jsonb AND (jsonb_typeof(p -> 'note') <> 'string' OR length(p ->> 'note') > 500) THEN RETURN 'note'; END IF;
  d := p -> 'details';
  IF d IS NOT NULL AND d <> 'null'::jsonb THEN
    IF jsonb_typeof(d) <> 'object' THEN RETURN 'details'; END IF;
    v_feed := d ->> 'feed';
    FOR k IN SELECT jsonb_object_keys(d) LOOP
      IF k = 'position' AND task ->> 'kind' = 'reposition' AND d ->> 'position' IN ('left', 'back', 'right') THEN CONTINUE; END IF;
      IF k = 'skin' AND task ->> 'kind' IN ('reposition', 'continence') AND d ->> 'skin' IN ('ok', 'red') THEN CONTINUE; END IF;
      IF k = 'output' AND task ->> 'kind' = 'continence' AND d ->> 'output' IN ('dry', 'urine', 'stool', 'both') THEN CONTINUE; END IF;
      -- A medicine entry: given, refused by the patient, or not given.
      IF k = 'med' AND task ->> 'kind' = 'medicine' AND d ->> 'med' IN ('given', 'refused', 'missed') THEN CONTINUE; END IF;
      -- The feeding chart: a meal (what, how much eaten), a tube feed (ml and flush) or a drink (what, ml).
      IF task ->> 'kind' = 'feeding' THEN
        IF k = 'feed' AND v_feed IN ('meal', 'tube', 'drink') THEN CONTINUE; END IF;
        IF k = 'offered' AND v_feed IN ('meal', 'drink') AND jsonb_typeof(d -> 'offered') = 'string' AND length(d ->> 'offered') <= 120 THEN CONTINUE; END IF;
        IF k = 'eaten' AND v_feed = 'meal' AND d ->> 'eaten' IN ('all', 'three_quarters', 'half', 'quarter', 'none') THEN CONTINUE; END IF;
        IF k = 'ml' AND v_feed IN ('tube', 'drink') AND jsonb_typeof(d -> 'ml') = 'number'
           AND (d ->> 'ml')::numeric BETWEEN 0 AND 3000 AND (d ->> 'ml')::numeric = round((d ->> 'ml')::numeric) THEN CONTINUE; END IF;
        IF k = 'flushMl' AND v_feed = 'tube' AND jsonb_typeof(d -> 'flushMl') = 'number'
           AND (d ->> 'flushMl')::numeric BETWEEN 0 AND 1000 AND (d ->> 'flushMl')::numeric = round((d ->> 'flushMl')::numeric) THEN CONTINUE; END IF;
      END IF;
      -- Vital signs: each reading in its range.
      -- (the cast only after the type test: nested, since AND does not promise an order)
      IF task ->> 'kind' = 'vitals' AND k = ANY (c_vitals) AND jsonb_typeof(d -> k) = 'number' THEN
        IF public.app_home_care_vital_ok(k, (d ->> k)::numeric) THEN CONTINUE; END IF;
      END IF;
      -- The intake and output chart.
      IF task ->> 'kind' = 'fluids' THEN
        IF k = 'io' AND d ->> 'io' IN ('in', 'out') THEN CONTINUE; END IF;
        IF k = 'what' AND ((d ->> 'io' = 'in' AND d ->> 'what' IN ('drink', 'tube', 'other_in'))
                        OR (d ->> 'io' = 'out' AND d ->> 'what' IN ('urine', 'vomit', 'stool', 'drain', 'other_out'))) THEN CONTINUE; END IF;
        IF k = 'ml' AND jsonb_typeof(d -> 'ml') = 'number' THEN
          IF (d ->> 'ml')::numeric BETWEEN 0 AND 3000 AND (d ->> 'ml')::numeric = round((d ->> 'ml')::numeric) THEN CONTINUE; END IF;
        END IF;
        IF k = 'estimated' AND d -> 'estimated' = 'true'::jsonb THEN CONTINUE; END IF;
        IF k = 'urineRoute' AND d ->> 'what' = 'urine' AND d ->> 'urineRoute' IN ('voided', 'catheter') THEN CONTINUE; END IF;
        IF k = 'site' AND d ->> 'what' = 'drain' AND jsonb_typeof(d -> 'site') = 'string'
           AND length(btrim(d ->> 'site')) > 0 AND length(d ->> 'site') <= 60 THEN CONTINUE; END IF;
        IF k = 'offered' AND d ->> 'what' = 'drink' AND jsonb_typeof(d -> 'offered') = 'string' AND length(d ->> 'offered') <= 120 THEN CONTINUE; END IF;
      END IF;
      RETURN 'details';
    END LOOP;
  END IF;
  -- A feeding entry says what it was: a meal needs how much was eaten, a tube feed or drink its ml.
  IF task ->> 'kind' = 'feeding' THEN
    IF d IS NULL OR d = 'null'::jsonb OR v_feed IS NULL THEN RETURN 'details'; END IF;
    IF v_feed = 'meal' AND NOT d ? 'eaten' THEN RETURN 'details'; END IF;
    IF v_feed IN ('tube', 'drink') AND NOT d ? 'ml' THEN RETURN 'details'; END IF;
  END IF;
  -- Vital signs: at least one reading; the blood pressure is both numbers, the top one higher.
  IF task ->> 'kind' = 'vitals' THEN
    IF d IS NULL OR d = 'null'::jsonb OR NOT (d ?| c_vitals) THEN RETURN 'vitals'; END IF;
    IF (d ? 'sbp') <> (d ? 'dbp') THEN RETURN 'vitals'; END IF;
    IF d ? 'sbp' AND (d ->> 'sbp')::numeric <= (d ->> 'dbp')::numeric THEN RETURN 'vitals'; END IF;
  END IF;
  -- Intake and output: in or out, what, and how many ml.
  IF task ->> 'kind' = 'fluids' AND (d IS NULL OR d = 'null'::jsonb OR NOT d ? 'io' OR NOT d ? 'what' OR NOT d ? 'ml') THEN RETURN 'fluids'; END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.app_home_care_family_problem(public.home_care_family_links, JSONB) FROM PUBLIC, anon, authenticated;
