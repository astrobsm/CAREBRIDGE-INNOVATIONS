-- ============================================================================
-- Home care: vital signs and an intake and output chart on the caregiver links
-- (owner's request, 20 Dec 2026).
--
-- No new tables, no new columns. This replaces four functions of the family
-- link (20261229100000_home_care_family_link.sql, 20261230100000_home_care_role_links.sql):
--
--   app_home_care_family_problem(link, payload)   also accepts
--       * a vital signs entry: sbp, dbp, pulse, temp, spo2, rr, glucose,
--         pain, weightKg (each optional, at least one; the blood pressure is
--         both numbers with the top one higher; the same ranges as the nurse's
--         visit link; temp, glucose and weight to one decimal)
--       * an intake and output entry: io ('in' | 'out'), what (in: drink,
--         tube, other_in; out: urine, vomit, stool, drain, other_out), ml
--         (whole, 0 to 3000), estimated (true), urineRoute (voided |
--         catheter, urine only), site (the drain's name, drain only), offered
--         (what drink, drink only)
--   app_home_care_vital_ok(key, value)               the range check (internal)
--   app_home_care_family_tick(token, pin, payload)   as before, and:
--       * every intake / output entry, and every drink or tube feed on the
--         feeding chart, is ALSO written to the patient's fluid chart
--         (fluid_balance_entries, the same chart the staff use, so the
--         Fluids tab shows one 24-hour balance). Recorded by
--         'family-link:<link id>', named "<name> (caregiver link)", role
--         'caregiver'. If that write fails the caregiver's entry is still
--         kept, and the log says 'fluid_chart_failed'.
--       * up to 150 entries per link per Lagos day (was 80: turning,
--         diapers, feeds, every drink and every output add up).
--   app_home_care_family_open(token, pin)            reports the new daily limit.
--
-- If fluid_balance_entries does not exist (20261130171500 not run), the
-- caregiver entries are kept on the link only.
--
-- Additive and idempotent: safe to run and to re-run. Run by hand in the
-- Supabase SQL editor AFTER 20261230100000_home_care_role_links.sql.
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.home_care_family_links') IS NULL THEN
    RAISE EXCEPTION 'Run 20261229100000_home_care_family_link.sql and 20261230100000_home_care_role_links.sql first.';
  END IF;
END $$;

-- ── A reading in its range (the same as familyTypes.ts VITAL_FIELDS) ────────
CREATE OR REPLACE FUNCTION public.app_home_care_vital_ok(k TEXT, x NUMERIC)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT x IS NOT NULL AND CASE k
    WHEN 'sbp'      THEN x BETWEEN 40 AND 300 AND x = round(x)
    WHEN 'dbp'      THEN x BETWEEN 15 AND 200 AND x = round(x)
    WHEN 'pulse'    THEN x BETWEEN 20 AND 260 AND x = round(x)
    WHEN 'temp'     THEN x BETWEEN 25 AND 45 AND x * 10 = round(x * 10)
    WHEN 'spo2'     THEN x BETWEEN 50 AND 100 AND x = round(x)
    WHEN 'rr'       THEN x BETWEEN 3 AND 90 AND x = round(x)
    WHEN 'glucose'  THEN x BETWEEN 0.5 AND 60 AND x * 10 = round(x * 10)
    WHEN 'pain'     THEN x BETWEEN 0 AND 10 AND x = round(x)
    WHEN 'weightKg' THEN x BETWEEN 0.5 AND 400 AND x * 10 = round(x * 10)
    ELSE false END
$$;
REVOKE ALL ON FUNCTION public.app_home_care_vital_ok(TEXT, NUMERIC) FROM PUBLIC, anon, authenticated;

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

-- ── Open: the new daily limit ───────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.app_home_care_family_open(p_token TEXT, p_pin TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l public.home_care_family_links%ROWTYPE;
  c RECORD;
  v_err JSONB;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_home_care_client();
  SELECT * INTO l FROM public.home_care_family_links WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  v_err := public.app_home_care_family_gate(l, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;

  UPDATE public.home_care_family_links
     SET access_count = access_count + 1, last_accessed_at = now(), failed_pin_attempts = 0, locked_until = NULL
   WHERE id = l.id;
  PERFORM public.app_home_care_family_log(l.id, true, 'opened', c.ip, c.user_agent);
  RETURN jsonb_build_object(
    'ok', true,
    'link', jsonb_build_object('family_name', l.family_name, 'shared_by', l.created_by_name, 'created_at', l.created_at,
                               'expires_at', l.expires_at, 'content_hash', l.content_hash, 'server_now', now(), 'daily_limit', 150),
    'snapshot', l.snapshot,
    'ticks', public.app_home_care_family_recent(l));
END;
$$;

-- ── Tick: as before, plus the fluid chart ───────────────────────────────────
CREATE OR REPLACE FUNCTION public.app_home_care_family_tick(p_token TEXT, p_pin TEXT, p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l public.home_care_family_links%ROWTYPE;
  ex public.home_care_family_ticks%ROWTYPE;
  c RECORD;
  v_err JSONB;
  v_problem TEXT;
  v_now TIMESTAMPTZ := now();
  task JSONB;
  v_today INTEGER;
  c_max_per_day CONSTANT INTEGER := 150;
  v_skew INTEGER;
  v_done TIMESTAMPTZ;
  v_flags TEXT[] := '{}';
  v_id TEXT;
  v_d JSONB;
  v_dir TEXT;
  v_cat TEXT;
  v_ml INTEGER;
  v_what TEXT;
  v_by TEXT;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_home_care_client();
  SELECT * INTO l FROM public.home_care_family_links WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  v_err := public.app_home_care_family_gate(l, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;

  v_problem := public.app_home_care_family_problem(l, p_payload);
  IF v_problem IS NOT NULL THEN
    UPDATE public.home_care_family_links SET failed_pin_attempts = 0 WHERE id = l.id;
    PERFORM public.app_home_care_family_log(l.id, false, 'bad_payload', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
  END IF;

  -- Re-sent after it already reached us: answer as before, change nothing.
  SELECT * INTO ex FROM public.home_care_family_ticks WHERE link_id = l.id AND client_tick_id = p_payload ->> 'clientTickId';
  IF FOUND THEN
    PERFORM public.app_home_care_family_log(l.id, true, 'resent', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', true, 'tick_id', ex.id, 'already', true, 'done_at', ex.done_at, 'flags', to_jsonb(ex.flags));
  END IF;

  SELECT count(*) INTO v_today FROM public.home_care_family_ticks
   WHERE link_id = l.id AND (created_at AT TIME ZONE 'Africa/Lagos')::date = (v_now AT TIME ZONE 'Africa/Lagos')::date;
  IF v_today >= c_max_per_day THEN
    PERFORM public.app_home_care_family_log(l.id, false, 'limit', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'limit');
  END IF;

  -- The phone's time, corrected by how far its clock is from the server's.
  v_skew := round(extract(epoch FROM (v_now - (p_payload ->> 'deviceSubmittedAt')::timestamptz)))::integer;
  v_done := (p_payload ->> 'doneAt')::timestamptz + make_interval(secs => v_skew);
  IF v_done > v_now THEN v_done := v_now; END IF;
  IF v_done < v_now - interval '48 hours' THEN
    PERFORM public.app_home_care_family_log(l.id, false, 'bad_payload', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'too old');
  END IF;
  IF abs(v_skew) > 600 THEN v_flags := array_append(v_flags, 'clock'); END IF;
  IF v_now - v_done > interval '6 hours' THEN v_flags := array_append(v_flags, 'late_entry'); END IF;

  SELECT t INTO task FROM jsonb_array_elements(l.snapshot -> 'document' -> 'tasks') t WHERE t ->> 'id' = p_payload ->> 'taskId' LIMIT 1;
  v_by := btrim(p_payload ->> 'doneBy');
  INSERT INTO public.home_care_family_ticks (client_tick_id, link_id, enrolment_id, patient_id, hospital_id, task_id, task_kind, task_title,
                                             done_at, device_done_at, clock_skew_seconds, done_by_name, details, note, flags, ip, user_agent)
  VALUES (p_payload ->> 'clientTickId', l.id, l.enrolment_id, l.patient_id, l.hospital_id, task ->> 'id', task ->> 'kind', left(task ->> 'title', 200),
          v_done, (p_payload ->> 'doneAt')::timestamptz, v_skew, v_by,
          CASE WHEN p_payload -> 'details' = 'null'::jsonb THEN NULL ELSE p_payload -> 'details' END,
          nullif(btrim(coalesce(p_payload ->> 'note', '')), ''), v_flags, c.ip, c.user_agent)
  RETURNING id INTO v_id;

  -- The patient's fluid chart: every intake / output entry, and the feeding
  -- chart's drinks and tube feeds (feed + flush). One row per tick, its id
  -- derived from the tick's, so it can never be written twice.
  v_d := p_payload -> 'details';
  IF to_regclass('public.fluid_balance_entries') IS NOT NULL AND jsonb_typeof(v_d) = 'object' THEN
    v_what := v_d ->> 'what';
    IF task ->> 'kind' = 'fluids' THEN
      v_dir := v_d ->> 'io';
      v_cat := CASE v_what WHEN 'drink' THEN 'oral' WHEN 'tube' THEN 'enteral' ELSE v_what END;
      v_ml := (v_d ->> 'ml')::integer;
    ELSIF task ->> 'kind' = 'feeding' AND v_d ->> 'feed' IN ('drink', 'tube') THEN
      v_dir := 'in';
      v_cat := CASE v_d ->> 'feed' WHEN 'drink' THEN 'oral' ELSE 'enteral' END;
      v_ml := (v_d ->> 'ml')::integer + CASE WHEN v_d ->> 'feed' = 'tube' THEN coalesce((v_d ->> 'flushMl')::integer, 0) ELSE 0 END;
    END IF;
    IF v_dir IS NOT NULL THEN
      BEGIN
        INSERT INTO public.fluid_balance_entries (id, patient_id, hospital_id, direction, category, route, site, fluid_type, volume_ml, estimated, at,
                                                  note, recorded_by, recorded_by_name, recorded_by_role, created_at, updated_at)
        VALUES ('hcfam-' || v_id, l.patient_id, l.hospital_id, v_dir, v_cat,
                CASE WHEN v_cat = 'urine' THEN v_d ->> 'urineRoute' END,
                CASE WHEN v_cat = 'drain' THEN left(btrim(v_d ->> 'site'), 60) END,
                nullif(left(btrim(coalesce(v_d ->> 'offered', '')), 120), ''),
                v_ml,
                CASE WHEN v_d -> 'estimated' = 'true'::jsonb THEN true END,
                v_done,
                left(concat_ws(' · ', 'Entered on the caregiver link',
                               CASE WHEN v_d ->> 'feed' = 'tube' AND coalesce((v_d ->> 'flushMl')::integer, 0) > 0
                                    THEN format('feed %s ml + flush %s ml', v_d ->> 'ml', v_d ->> 'flushMl') END,
                               nullif(btrim(coalesce(p_payload ->> 'note', '')), '')), 500),
                'family-link:' || l.id, left(v_by, 120) || ' (caregiver link)', 'caregiver', v_now, v_now)
        ON CONFLICT (id) DO NOTHING;
      EXCEPTION WHEN OTHERS THEN
        -- Never lose the caregiver's entry because the chart refused a copy.
        PERFORM public.app_home_care_family_log(l.id, false, 'fluid_chart_failed', c.ip, c.user_agent);
      END;
    END IF;
  END IF;

  UPDATE public.home_care_family_links
     SET tick_count = tick_count + 1, last_tick_at = v_now, failed_pin_attempts = 0, locked_until = NULL
   WHERE id = l.id;
  PERFORM public.app_home_care_family_log(l.id, true, 'ticked', c.ip, c.user_agent);
  RETURN jsonb_build_object('ok', true, 'tick_id', v_id, 'done_at', v_done, 'flags', to_jsonb(v_flags));
END;
$$;

REVOKE ALL ON FUNCTION public.app_home_care_family_open(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_family_tick(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_home_care_family_open(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_home_care_family_tick(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;

COMMENT ON TABLE public.home_care_family_ticks IS 'Care tasks the caregivers ticked off (turning, diaper care, feeding, mouth care, vital signs, intake and output...): when, who, details; the turning, feeding, vital signs and intake/output charts. Intake/output also goes to fluid_balance_entries (20261231110000).';

NOTIFY pgrst, 'reload schema';
