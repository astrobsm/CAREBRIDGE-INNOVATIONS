-- ============================================================================
-- "Not available" on vital signs: the charts and the link pages (26 Dec 2026)
-- ============================================================================
-- The owner asked that a vital sign which could not be taken is marked "Not
-- available" instead of being typed, guessed or saved as 0.
--
--   vital_signs.field_status  JSONB, nullable. Which readings on the set were
--                             marked "Not available", keyed by the app's field
--                             names, e.g. {"temperature": "not_available"}.
--                             The reading itself stays NULL. Written by the
--                             Vitals page, follow-up and post-op monitoring
--                             (through sync) and by the two links below.
--
-- Two small helpers (not callable from the API):
--   app_vital_field_status(na)   the link's notAvailable list → field_status
--   app_vital_na_ok(d, allowed)  a notAvailable list is valid: an array of
--                                allowed keys, no repeats, none also entered
--
-- Four link functions are redefined. Each is its latest definition carried
-- over line for line, with only these changes:
--   app_ward_nurse_problem        a vitals entry may leave out a core reading
--                                 that it marks "Not available"; at least one
--                                 real reading is still required
--   app_ward_nurse_entry          writes field_status; the summary says n/a
--   app_home_care_family_problem  accepts notAvailable on a vitals tick
--   app_home_care_family_tick     writes field_status on the vital_signs copy
-- Their grants are re-stated unchanged.
--
-- "Request" on staff links is NOT added: the only lab-type value on any staff
-- link is capillary glucose, a bedside reading (no Request, owner rule).
--
-- Additive and idempotent: safe to run and to re-run. Run by hand in the
-- Supabase SQL editor.
-- ============================================================================

ALTER TABLE public.vital_signs ADD COLUMN IF NOT EXISTS field_status JSONB;

-- ── The link's notAvailable list as field_status ───────────────────────────
CREATE OR REPLACE FUNCTION public.app_vital_field_status(na JSONB)
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE WHEN jsonb_typeof(na) = 'array' AND jsonb_array_length(na) > 0 THEN (
    SELECT nullif(jsonb_object_agg(m.app_key, 'not_available'), '{}'::jsonb)
      FROM jsonb_array_elements_text(na) x
      JOIN (VALUES ('temp', 'temperature'), ('pulse', 'pulse'), ('rr', 'respiratoryRate'), ('sbp', 'bloodPressureSystolic'),
                   ('dbp', 'bloodPressureDiastolic'), ('spo2', 'oxygenSaturation'), ('pain', 'painScore'), ('glucose', 'bloodGlucose')) m(link_key, app_key)
        ON m.link_key = x
  ) END
$$;

-- ── A notAvailable list is valid ───────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.app_vital_na_ok(d JSONB, allowed TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_typeof(d -> 'notAvailable') = 'array'
     AND jsonb_array_length(d -> 'notAvailable') BETWEEN 1 AND array_length(allowed, 1)
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d -> 'notAvailable') x
                      WHERE jsonb_typeof(x) <> 'string' OR NOT (x #>> '{}') = ANY (allowed) OR d ? (x #>> '{}'))
     AND (SELECT count(DISTINCT x) = count(*) FROM jsonb_array_elements_text(d -> 'notAvailable') x)
$$;

REVOKE ALL ON FUNCTION public.app_vital_field_status(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_vital_na_ok(JSONB, TEXT[]) FROM PUBLIC, anon, authenticated;

-- ── app_ward_nurse_problem (latest definition, with the changes above) ──
CREATE OR REPLACE FUNCTION public.app_ward_nurse_problem(p JSONB)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  k TEXT;
  d JSONB;
  v_kind TEXT;
  v_n NUMERIC;
  v_in BOOLEAN;
  c_out CONSTANT TEXT[] := ARRAY['urine', 'drain', 'vomit', 'ng_aspirate', 'stool', 'exudate', 'blood_loss', 'other_out'];
  c_in CONSTANT TEXT[] := ARRAY['iv_fluid', 'iv_drug', 'oral', 'enteral', 'other_in'];
  c_signs CONSTANT TEXT[] := ARRAY['Erythema', 'Warmth', 'Swelling', 'Purulent discharge', 'Malodour', 'Increasing pain', 'Delayed healing', 'Friable granulation'];
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN RETURN 'payload'; END IF;
  IF octet_length(p::text) > 6000 THEN RETURN 'too large'; END IF;
  FOR k IN SELECT jsonb_object_keys(p) LOOP
    IF k NOT IN ('v', 'kind', 'clientEntryId', 'patientId', 'doneAt', 'deviceSubmittedAt', 'details', 'note') THEN RETURN 'unknown field'; END IF;
  END LOOP;
  IF p -> 'v' IS DISTINCT FROM '1'::jsonb THEN RETURN 'version'; END IF;
  v_kind := p ->> 'kind';
  IF v_kind IS NULL OR v_kind NOT IN ('vitals', 'fluid', 'dose', 'wound') THEN RETURN 'version'; END IF;
  IF coalesce(p ->> 'clientEntryId', '') !~ '^[A-Za-z0-9_-]{8,80}$' THEN RETURN 'clientEntryId'; END IF;
  IF jsonb_typeof(p -> 'patientId') IS DISTINCT FROM 'string' OR length(p ->> 'patientId') NOT BETWEEN 1 AND 100 THEN RETURN 'patient'; END IF;
  -- ISO times only: Postgres would also read words such as 'yesterday' or 'now'.
  IF coalesce(p ->> 'doneAt', '') !~ '^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)$'
     OR coalesce(p ->> 'deviceSubmittedAt', '') !~ '^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)$' THEN
    RETURN 'time';
  END IF;
  BEGIN
    IF (p ->> 'doneAt')::timestamptz IS NULL OR (p ->> 'deviceSubmittedAt')::timestamptz IS NULL THEN RETURN 'time'; END IF;
  EXCEPTION WHEN OTHERS THEN
    RETURN 'time';
  END;
  IF (p ->> 'doneAt')::timestamptz > (p ->> 'deviceSubmittedAt')::timestamptz + interval '5 minutes' THEN RETURN 'time'; END IF;
  IF p ? 'note' AND p -> 'note' <> 'null'::jsonb AND (jsonb_typeof(p -> 'note') <> 'string' OR length(p ->> 'note') > 500) THEN RETURN 'note'; END IF;
  d := p -> 'details';
  IF jsonb_typeof(d) IS DISTINCT FROM 'object' THEN RETURN 'details'; END IF;

  IF v_kind = 'vitals' THEN
    FOR k IN SELECT jsonb_object_keys(d) LOOP
      -- Readings marked "Not available" (checked after the loop).
      IF k = 'notAvailable' THEN CONTINUE; END IF;
      IF k NOT IN ('temp', 'pulse', 'rr', 'sbp', 'dbp', 'spo2', 'pain', 'glucose') THEN RETURN 'vitals'; END IF;
      IF jsonb_typeof(d -> k) <> 'number' THEN RETURN 'vitals'; END IF;
      v_n := (d ->> k)::numeric;
      v_in := CASE k
        WHEN 'temp'    THEN v_n BETWEEN 30 AND 45 AND v_n * 10 = round(v_n * 10)
        WHEN 'pulse'   THEN v_n BETWEEN 20 AND 250 AND v_n = round(v_n)
        WHEN 'rr'      THEN v_n BETWEEN 5 AND 60 AND v_n = round(v_n)
        WHEN 'sbp'     THEN v_n BETWEEN 50 AND 300 AND v_n = round(v_n)
        WHEN 'dbp'     THEN v_n BETWEEN 20 AND 200 AND v_n = round(v_n)
        WHEN 'spo2'    THEN v_n BETWEEN 50 AND 100 AND v_n = round(v_n)
        WHEN 'pain'    THEN v_n BETWEEN 0 AND 10 AND v_n = round(v_n)
        WHEN 'glucose' THEN v_n BETWEEN 0.5 AND 60 AND v_n * 10 = round(v_n * 10)
      END;
      IF NOT coalesce(v_in, false) THEN RETURN 'vitals'; END IF;
    END LOOP;
    IF d ? 'notAvailable' AND NOT public.app_vital_na_ok(d, ARRAY['temp', 'pulse', 'rr', 'sbp', 'dbp', 'spo2', 'pain', 'glucose']) THEN RETURN 'vitals'; END IF;
    -- A full set, as the Vitals page asks: each core reading, or marked "Not available";
    -- at least one real reading; the top number above the bottom one.
    IF EXISTS (SELECT 1 FROM unnest(ARRAY['temp', 'pulse', 'rr', 'sbp', 'dbp', 'spo2']) x
                WHERE NOT d ? x AND NOT coalesce(d -> 'notAvailable', '[]'::jsonb) ? x) THEN RETURN 'vitals'; END IF;
    IF NOT (d ?| ARRAY['temp', 'pulse', 'rr', 'sbp', 'dbp', 'spo2', 'pain', 'glucose']) THEN RETURN 'vitals'; END IF;
    IF d ? 'sbp' AND d ? 'dbp' AND (d ->> 'sbp')::numeric <= (d ->> 'dbp')::numeric THEN RETURN 'vitals'; END IF;
    RETURN NULL;
  END IF;

  IF v_kind = 'fluid' THEN
    FOR k IN SELECT jsonb_object_keys(d) LOOP
      IF k = 'io' AND d ->> 'io' IN ('in', 'out') THEN CONTINUE; END IF;
      IF k = 'category' AND ((d ->> 'io' = 'in' AND d ->> 'category' = ANY (c_in)) OR (d ->> 'io' = 'out' AND d ->> 'category' = ANY (c_out))) THEN CONTINUE; END IF;
      IF k = 'ml' AND jsonb_typeof(d -> 'ml') = 'number' THEN
        IF (d ->> 'ml')::numeric BETWEEN 0 AND 5000 AND (d ->> 'ml')::numeric = round((d ->> 'ml')::numeric) THEN CONTINUE; END IF;
      END IF;
      IF k = 'estimated' AND d -> 'estimated' = 'true'::jsonb AND d ->> 'io' = 'out' THEN CONTINUE; END IF;
      IF k = 'route' AND d ->> 'category' = 'urine' AND d ->> 'route' IN ('voided', 'catheter', 'nephrostomy') THEN CONTINUE; END IF;
      IF k = 'site' AND d ->> 'category' = 'drain' AND jsonb_typeof(d -> 'site') = 'string' AND length(btrim(d ->> 'site')) BETWEEN 1 AND 60 THEN CONTINUE; END IF;
      IF k = 'fluidType' AND jsonb_typeof(d -> 'fluidType') = 'string' AND length(btrim(d ->> 'fluidType')) BETWEEN 1 AND 120 THEN CONTINUE; END IF;
      RETURN 'fluid';
    END LOOP;
    IF NOT (d ?& ARRAY['io', 'category', 'ml']) THEN RETURN 'fluid'; END IF;
    IF d ->> 'category' = 'drain' AND NOT d ? 'site' THEN RETURN 'fluid'; END IF;
    RETURN NULL;
  END IF;

  IF v_kind = 'dose' THEN
    FOR k IN SELECT jsonb_object_keys(d) LOOP
      IF k = 'rowId' AND jsonb_typeof(d -> 'rowId') = 'string' AND length(d ->> 'rowId') BETWEEN 1 AND 120 THEN CONTINUE; END IF;
      IF k = 'scheduledTime' AND (d -> 'scheduledTime' = 'null'::jsonb OR coalesce(d ->> 'scheduledTime', '') ~ '^([01][0-9]|2[0-4]):[0-5][0-9]$') THEN CONTINUE; END IF;
      IF k = 'status' AND d ->> 'status' IN ('given', 'withheld', 'refused', 'not_available', 'patient_away') THEN CONTINUE; END IF;
      IF k = 'reason' AND jsonb_typeof(d -> 'reason') = 'string' AND length(d ->> 'reason') <= 300 THEN CONTINUE; END IF;
      -- Nested: AND is not evaluated in order, and these calls throw on the wrong JSON type.
      IF k = 'screen' AND jsonb_typeof(d -> 'screen') = 'object' THEN
        IF jsonb_typeof(d -> 'screen' -> 'positives') = 'array' AND jsonb_typeof(d -> 'screen' -> 'none') = 'boolean' THEN
          IF jsonb_array_length(d -> 'screen' -> 'positives') <= 12
             AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d -> 'screen' -> 'positives') x WHERE jsonb_typeof(x) <> 'string' OR length(x #>> '{}') > 120)
             AND (SELECT count(*) FROM jsonb_object_keys(d -> 'screen')) = 2 THEN CONTINUE; END IF;
        END IF;
      END IF;
      RETURN 'dose';
    END LOOP;
    IF NOT (d ?& ARRAY['rowId', 'status']) THEN RETURN 'dose'; END IF;
    IF d ->> 'status' <> 'given' AND length(btrim(coalesce(d ->> 'reason', ''))) < 3 THEN RETURN 'dose reason'; END IF;
    IF d ->> 'status' = 'given' THEN
      -- The reaction questions are asked before every dose given; "none" and a sign cannot both be said.
      IF NOT d ? 'screen' THEN RETURN 'screen'; END IF;
      IF (d -> 'screen' -> 'none') = 'true'::jsonb AND jsonb_array_length(d -> 'screen' -> 'positives') > 0 THEN RETURN 'screen'; END IF;
      IF (d -> 'screen' -> 'none') = 'false'::jsonb AND jsonb_array_length(d -> 'screen' -> 'positives') = 0 THEN RETURN 'screen'; END IF;
      -- Any reaction sign: not given on the link; withhold it for the doctor.
      IF jsonb_array_length(d -> 'screen' -> 'positives') > 0 THEN RETURN 'reaction'; END IF;
    END IF;
    RETURN NULL;
  END IF;

  -- wound: a dressing record on a monitored wound.
  FOR k IN SELECT jsonb_object_keys(d) LOOP
    IF k = 'woundId' AND jsonb_typeof(d -> 'woundId') = 'string' AND length(d ->> 'woundId') BETWEEN 1 AND 120 THEN CONTINUE; END IF;
    IF k = 'dressing' AND jsonb_typeof(d -> 'dressing') = 'string' AND length(btrim(d ->> 'dressing')) BETWEEN 2 AND 300 THEN CONTINUE; END IF;
    IF k = 'exudate' AND d ->> 'exudate' IN ('none', 'light', 'moderate', 'heavy') THEN CONTINUE; END IF;
    IF k = 'infectionSigns' AND jsonb_typeof(d -> 'infectionSigns') = 'array' THEN
      IF jsonb_array_length(d -> 'infectionSigns') <= 8
         AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d -> 'infectionSigns') x WHERE jsonb_typeof(x) <> 'string' OR NOT ((x #>> '{}') = ANY (c_signs))) THEN CONTINUE; END IF;
    END IF;
    IF k = 'pain' AND jsonb_typeof(d -> 'pain') = 'number' THEN
      IF (d ->> 'pain')::numeric BETWEEN 0 AND 10 AND (d ->> 'pain')::numeric = round((d ->> 'pain')::numeric) THEN CONTINUE; END IF;
    END IF;
    RETURN 'wound';
  END LOOP;
  IF NOT (d ?& ARRAY['woundId', 'dressing']) THEN RETURN 'wound'; END IF;
  RETURN NULL;
END;
$$;

-- ── app_ward_nurse_entry (latest definition, with the changes above) ──
CREATE OR REPLACE FUNCTION public.app_ward_nurse_entry(p_token TEXT, p_pin TEXT, p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l public.ward_nurse_links%ROWTYPE;
  ex public.ward_nurse_entries%ROWTYPE;
  c RECORD;
  ch RECORD;
  v_err JSONB;
  v_problem TEXT;
  v_now TIMESTAMPTZ := now();
  v_kind TEXT;
  v_patient TEXT;
  v_adm TEXT;
  v_hosp TEXT;
  v_today INTEGER;
  v_skew INTEGER;
  v_done TIMESTAMPTZ;
  v_flags TEXT[] := '{}';
  v_entry TEXT := gen_random_uuid()::text;
  v_target TEXT;
  v_table TEXT;
  v_summary TEXT;
  v_by TEXT;
  v_note TEXT;
  d JSONB;
  r JSONB;
  v_admin JSONB;
  v_given INTEGER;
  v_sched NUMERIC;
  v_ended TIMESTAMPTZ;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_home_care_client();
  SELECT * INTO l FROM public.ward_nurse_links WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  v_err := public.app_ward_nurse_gate(l, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;
  UPDATE public.ward_nurse_links SET failed_pin_attempts = 0, locked_until = NULL WHERE id = l.id;

  v_problem := public.app_ward_nurse_problem(p_payload);
  IF v_problem IS NOT NULL THEN
    PERFORM public.app_ward_nurse_log(l.id, false, 'bad_payload', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
  END IF;

  -- Re-sent after it already reached us: answer as before, change nothing.
  SELECT * INTO ex FROM public.ward_nurse_entries WHERE link_id = l.id AND client_entry_id = p_payload ->> 'clientEntryId';
  IF FOUND THEN
    PERFORM public.app_ward_nurse_log(l.id, true, 'resent', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', true, 'entry_id', ex.id, 'already', true, 'done_at', ex.done_at, 'target_id', ex.target_id, 'flags', to_jsonb(ex.flags));
  END IF;

  v_patient := p_payload ->> 'patientId';
  v_adm := public.app_ward_nurse_admission(l.id, v_patient);
  IF v_adm IS NULL THEN
    PERFORM public.app_ward_nurse_log(l.id, false, 'not_assigned', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'not_assigned');
  END IF;
  SELECT hospital_id::text INTO v_hosp FROM public.admissions WHERE id::text = v_adm;

  SELECT count(*) INTO v_today FROM public.ward_nurse_entries
   WHERE link_id = l.id AND (created_at AT TIME ZONE 'Africa/Lagos')::date = (v_now AT TIME ZONE 'Africa/Lagos')::date;
  IF v_today >= 300 THEN
    PERFORM public.app_ward_nurse_log(l.id, false, 'limit', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'limit');
  END IF;

  -- The phone's time, corrected by how far its clock is from the server's.
  v_skew := round(extract(epoch FROM (v_now - (p_payload ->> 'deviceSubmittedAt')::timestamptz)))::integer;
  v_done := (p_payload ->> 'doneAt')::timestamptz + make_interval(secs => v_skew);
  IF v_done > v_now THEN v_done := v_now; END IF;
  IF v_done < v_now - interval '24 hours' THEN
    PERFORM public.app_ward_nurse_log(l.id, false, 'bad_payload', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'too old');
  END IF;
  IF abs(v_skew) > 600 THEN v_flags := array_append(v_flags, 'clock'); END IF;
  IF v_now - v_done > interval '2 hours' THEN v_flags := array_append(v_flags, 'late_entry'); END IF;

  v_kind := p_payload ->> 'kind';
  d := p_payload -> 'details';
  v_by := l.nurse_name || ' (nurse link)';
  v_note := nullif(btrim(coalesce(p_payload ->> 'note', '')), '');

  IF v_kind = 'vitals' THEN
    v_table := 'vital_signs';
    v_target := 'wnl-' || v_entry;
    INSERT INTO public.vital_signs (id, patient_id, temperature, pulse, heart_rate, respiratory_rate, blood_pressure_systolic, blood_pressure_diastolic,
                                    oxygen_saturation, pain_score, blood_glucose, field_status, notes, recorded_by, recorded_at, created_at, updated_at)
    VALUES (v_target, v_patient, (d ->> 'temp')::numeric, (d ->> 'pulse')::numeric, (d ->> 'pulse')::numeric, (d ->> 'rr')::numeric,
            (d ->> 'sbp')::numeric, (d ->> 'dbp')::numeric, (d ->> 'spo2')::numeric, (d ->> 'pain')::numeric, (d ->> 'glucose')::numeric,
            public.app_vital_field_status(d -> 'notAvailable'),
            left(concat_ws(' · ', 'Charted on the nurse link by ' || l.nurse_name, v_note), 600),
            'nurse-link:' || l.id, v_done, v_now, v_now);
    -- A reading marked "Not available" reads n/a, never a number.
    v_summary := format('BP %s/%s, pulse %s, temp %s, RR %s, SpO2 %s%%', coalesce(d ->> 'sbp', 'n/a'), coalesce(d ->> 'dbp', 'n/a'), coalesce(d ->> 'pulse', 'n/a'),
                        coalesce(d ->> 'temp', 'n/a'), coalesce(d ->> 'rr', 'n/a'), coalesce(d ->> 'spo2', 'n/a'));

  ELSIF v_kind = 'fluid' THEN
    IF to_regclass('public.fluid_balance_entries') IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'no fluid chart');
    END IF;
    v_table := 'fluid_balance_entries';
    v_target := 'wnl-' || v_entry;
    EXECUTE $f$
      INSERT INTO public.fluid_balance_entries (id, patient_id, hospital_id, admission_id, direction, category, route, site, fluid_type, volume_ml,
                                                estimated, at, note, recorded_by, recorded_by_name, recorded_by_role, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5 ->> 'io', $5 ->> 'category', $5 ->> 'route', btrim($5 ->> 'site'), nullif(btrim(coalesce($5 ->> 'fluidType', '')), ''),
              ($5 ->> 'ml')::integer, CASE WHEN $5 -> 'estimated' = 'true'::jsonb THEN true END, $6, $7, $8, $9, 'nurse', $10, $10)
    $f$ USING v_target, v_patient, v_hosp, v_adm, d, v_done,
              left(concat_ws(' · ', 'Charted on the nurse link', v_note), 500), 'nurse-link:' || l.id, left(v_by, 160), v_now;
    v_summary := format('%s: %s %s ml%s', CASE WHEN d ->> 'io' = 'in' THEN 'In' ELSE 'Out' END, replace(d ->> 'category', '_', ' '), d ->> 'ml',
                        CASE WHEN d ->> 'category' = 'drain' THEN ' (' || btrim(d ->> 'site') || ')' ELSE '' END);

  ELSIF v_kind = 'dose' THEN
    -- Only on today's chart, which the app makes for every admitted patient.
    SELECT * INTO ch FROM public.medication_charts WHERE id = public.app_ward_nurse_chart_id(v_patient, v_now) FOR UPDATE;
    IF NOT FOUND THEN
      PERFORM public.app_ward_nurse_log(l.id, false, 'no_chart', c.ip, c.user_agent);
      RETURN jsonb_build_object('ok', false, 'error', 'no_chart');
    END IF;
    SELECT x INTO r FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ch.scheduled_medications) = 'array' THEN ch.scheduled_medications ELSE '[]'::jsonb END) x
     WHERE x ->> 'id' = d ->> 'rowId' LIMIT 1;
    IF r IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'not on chart');
    END IF;
    IF d ->> 'status' = 'given' AND coalesce(r ->> 'heldAt', '') <> '' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'held');
    END IF;
    -- A line the doctor stopped (its end is past) takes no more records.
    v_ended := NULL;
    BEGIN
      v_ended := (r ->> 'endDate')::timestamptz;
    EXCEPTION WHEN OTHERS THEN v_ended := NULL;
    END;
    IF v_ended IS NOT NULL AND v_ended <= v_done THEN
      RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'stopped');
    END IF;
    IF coalesce(d ->> 'scheduledTime', '') <> '' THEN
      IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(r -> 'scheduledTimes') = 'array' THEN r -> 'scheduledTimes' ELSE '[]'::jsonb END) t
                      WHERE t = d ->> 'scheduledTime') THEN
        RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'not a dose time');
      END IF;
      -- One record per dose time: the time already has one (on any device or link).
      IF EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ch.administrations) = 'array' THEN ch.administrations ELSE '[]'::jsonb END) x
                  WHERE x ->> 'scheduledMedicationId' = r ->> 'id' AND x ->> 'scheduledTime' = d ->> 'scheduledTime'
                    AND (x -> 'unscheduled') IS DISTINCT FROM 'true'::jsonb) THEN
        RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'already recorded');
      END IF;
    END IF;
    v_target := 'wnl-' || v_entry;
    v_admin := jsonb_strip_nulls(jsonb_build_object(
      'id', v_target, 'chartId', ch.id, 'scheduledMedicationId', r ->> 'id',
      'medicationName', r ->> 'medicationName', 'dosage', r ->> 'dosage', 'route', r ->> 'route',
      'scheduledTime', coalesce(nullif(d ->> 'scheduledTime', ''), to_char(v_done AT TIME ZONE 'Africa/Lagos', 'HH24:MI')),
      'actualTime', to_char(v_done AT TIME ZONE 'Africa/Lagos', 'HH24:MI'),
      'status', d ->> 'status',
      'unscheduled', CASE WHEN coalesce(d ->> 'scheduledTime', '') = '' THEN true END,
      'reasonNotGiven', CASE WHEN d ->> 'status' <> 'given' THEN btrim(d ->> 'reason') END,
      'administeredBy', 'nurse-link:' || l.id, 'administeredByName', v_by,
      'notes', v_note,
      'reactionScreen', CASE WHEN d ? 'screen' THEN jsonb_build_object(
          'askedAt', to_jsonb(v_done), 'positives', d -> 'screen' -> 'positives', 'none', d -> 'screen' -> 'none',
          -- As src/domains/medications/reactionScreen.ts classifies the universal questions:
          -- swelling of the face / lips / tongue or difficult breathing is anaphylaxis, any other sign mild.
          'classification', CASE WHEN jsonb_array_length(d -> 'screen' -> 'positives') = 0 THEN 'none'
                                 WHEN EXISTS (SELECT 1 FROM jsonb_array_elements_text(d -> 'screen' -> 'positives') s
                                               WHERE s ~* 'swelling|breathing|wheez') THEN 'anaphylaxis'
                                 ELSE 'mild' END,
          'decision', CASE WHEN d ->> 'status' = 'given' THEN 'give' ELSE 'withhold_review' END) END,
      'createdAt', to_jsonb(v_now), 'updatedAt', to_jsonb(v_now)));
    UPDATE public.medication_charts
       SET administrations = CASE WHEN jsonb_typeof(administrations) = 'array' THEN administrations ELSE '[]'::jsonb END || jsonb_build_array(v_admin),
           updated_at = v_now
     WHERE id = ch.id;
    SELECT count(*) INTO v_given FROM public.medication_charts m, jsonb_array_elements(m.administrations) x
     WHERE m.id = ch.id AND x ->> 'status' IN ('given', 'self_administered');
    v_sched := coalesce(ch.total_scheduled, 0);
    UPDATE public.medication_charts
       SET total_administered = v_given,
           compliance_rate = CASE WHEN v_sched > 0 THEN LEAST(100, round(v_given / v_sched * 100)) ELSE 0 END
     WHERE id = ch.id;
    v_table := 'medication_charts';
    v_summary := format('%s %s%s: %s%s', r ->> 'medicationName', coalesce(r ->> 'dosage', ''),
                        CASE WHEN coalesce(d ->> 'scheduledTime', '') <> '' THEN ' (' || (d ->> 'scheduledTime') || ')' ELSE ' (extra dose)' END,
                        replace(d ->> 'status', '_', ' '), CASE WHEN d ->> 'status' <> 'given' THEN ' — ' || btrim(d ->> 'reason') ELSE '' END);

  ELSE
    -- A dressing on a monitored wound of this patient. No measurements: area_cm2 is left out (never 0).
    IF NOT EXISTS (SELECT 1 FROM public.monitored_wounds w WHERE w.id::text = d ->> 'woundId' AND w.patient_id::text = v_patient AND coalesce(w.status, 'active') = 'active') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'wound');
    END IF;
    v_table := 'wound_assessments';
    v_target := 'wnl-' || v_entry;
    INSERT INTO public.wound_assessments (id, wound_id, patient_id, assessed_by, assessed_at, exudate_amount, infection_signs, pain_level,
                                          dressing_type, clinical_description, photos, created_at, updated_at)
    VALUES (v_target, d ->> 'woundId', v_patient, 'nurse-link:' || l.id, v_done, d ->> 'exudate',
            CASE WHEN d ? 'infectionSigns' THEN d -> 'infectionSigns' END,
            (d ->> 'pain')::numeric, left(btrim(d ->> 'dressing'), 300),
            left(concat_ws(' · ', 'Dressing charted on the nurse link by ' || l.nurse_name, v_note), 1000),
            '[]'::jsonb, v_now, v_now);
    v_summary := format('Dressing (%s): %s', coalesce((SELECT coalesce(w.label, w.anatomical_location) FROM public.monitored_wounds w WHERE w.id::text = d ->> 'woundId'), 'wound'),
                        left(btrim(d ->> 'dressing'), 120));
  END IF;

  INSERT INTO public.ward_nurse_entries (id, client_entry_id, link_id, patient_id, admission_id, hospital_id, kind, done_at, device_done_at, clock_skew_seconds,
                                         done_by_name, summary, target_table, target_id, details, flags, ip, user_agent)
  VALUES (v_entry, p_payload ->> 'clientEntryId', l.id, v_patient, v_adm, v_hosp, v_kind, v_done, (p_payload ->> 'doneAt')::timestamptz, v_skew,
          l.nurse_name, left(v_summary, 300), v_table, v_target, d, v_flags, c.ip, c.user_agent);

  UPDATE public.ward_nurse_links SET entry_count = entry_count + 1, last_entry_at = v_now WHERE id = l.id;
  PERFORM public.app_ward_nurse_log(l.id, true, v_kind, c.ip, c.user_agent);
  RETURN jsonb_build_object('ok', true, 'entry_id', v_entry, 'done_at', v_done, 'target_id', v_target, 'flags', to_jsonb(v_flags));
END;
$$;

-- ── app_home_care_family_problem (latest definition, with the changes above) ──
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
      -- Readings marked "Not available" (any of them, never weight; never one also entered).
      IF task ->> 'kind' = 'vitals' AND k = 'notAvailable'
         AND public.app_vital_na_ok(d, ARRAY['sbp', 'dbp', 'pulse', 'temp', 'spo2', 'rr', 'glucose', 'pain']) THEN CONTINUE; END IF;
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
  -- Vital signs: at least one reading, or a reading marked "Not available"; the blood
  -- pressure is both numbers (unless the other is marked), the top one higher.
  IF task ->> 'kind' = 'vitals' THEN
    IF d IS NULL OR d = 'null'::jsonb OR NOT (d ?| c_vitals OR jsonb_array_length(coalesce(d -> 'notAvailable', '[]'::jsonb)) > 0) THEN RETURN 'vitals'; END IF;
    IF (d ? 'sbp') <> (d ? 'dbp') AND NOT (coalesce(d -> 'notAvailable', '[]'::jsonb) ?| ARRAY['sbp', 'dbp']) THEN RETURN 'vitals'; END IF;
    IF d ? 'sbp' AND d ? 'dbp' AND (d ->> 'sbp')::numeric <= (d ->> 'dbp')::numeric THEN RETURN 'vitals'; END IF;
  END IF;
  -- Intake and output: in or out, what, and how many ml.
  IF task ->> 'kind' = 'fluids' AND (d IS NULL OR d = 'null'::jsonb OR NOT d ? 'io' OR NOT d ? 'what' OR NOT d ? 'ml') THEN RETURN 'fluids'; END IF;
  RETURN NULL;
END;
$$;

-- ── app_home_care_family_tick (latest definition, with the changes above) ──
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
  v_tick public.home_care_family_ticks%ROWTYPE;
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

  -- The patient's vital signs: every reading entered on the caregiver link is
  -- ALSO written to vital_signs (the record the Vitals page reads, the same
  -- way the nurse link writes it). One row per tick, its id derived from the
  -- tick's, so it can never be written twice.
  IF task ->> 'kind' = 'vitals' AND to_regclass('public.vital_signs') IS NOT NULL AND jsonb_typeof(v_d) = 'object' THEN
    BEGIN
      INSERT INTO public.vital_signs (id, patient_id, temperature, pulse, heart_rate, respiratory_rate, blood_pressure_systolic, blood_pressure_diastolic,
                                      oxygen_saturation, pain_score, blood_glucose, weight, field_status, notes, recorded_by, recorded_at, created_at, updated_at)
      SELECT 'hcfam-' || v_id, l.patient_id, (v_d ->> 'temp')::numeric, (v_d ->> 'pulse')::numeric, (v_d ->> 'pulse')::numeric, (v_d ->> 'rr')::numeric,
             (v_d ->> 'sbp')::numeric, (v_d ->> 'dbp')::numeric, (v_d ->> 'spo2')::numeric, (v_d ->> 'pain')::numeric, (v_d ->> 'glucose')::numeric,
             (v_d ->> 'weightKg')::numeric, public.app_vital_field_status(v_d -> 'notAvailable'),
             left(concat_ws(' · ', 'Entered on the caregiver link by ' || left(v_by, 120), nullif(btrim(coalesce(p_payload ->> 'note', '')), '')), 600),
             'family-link:' || l.id, v_done, v_now, v_now
       WHERE NOT EXISTS (SELECT 1 FROM public.vital_signs WHERE id = 'hcfam-' || v_id);
    EXCEPTION WHEN OTHERS THEN
      -- Never lose the caregiver's entry because the record refused a copy.
      PERFORM public.app_home_care_family_log(l.id, false, 'vitals_record_failed', c.ip, c.user_agent);
    END;
  END IF;

  -- The patient's medication chart: a medicine dose (given, refused, not
  -- given) is ALSO put on that day's chart, straight away
  -- (app_home_care_family_dose_to_chart). If that fails, the caregiver's
  -- entry is still kept and the log says 'dose_chart_failed'.
  IF task ->> 'kind' = 'medicine' THEN
    BEGIN
      SELECT * INTO v_tick FROM public.home_care_family_ticks WHERE id = v_id;
      PERFORM public.app_home_care_family_dose_to_chart(v_tick);
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.app_home_care_family_log(l.id, false, 'dose_chart_failed', c.ip, c.user_agent);
    END;
  END IF;

  UPDATE public.home_care_family_links
     SET tick_count = tick_count + 1, last_tick_at = v_now, failed_pin_attempts = 0, locked_until = NULL
   WHERE id = l.id;
  PERFORM public.app_home_care_family_log(l.id, true, 'ticked', c.ip, c.user_agent);
  RETURN jsonb_build_object('ok', true, 'tick_id', v_id, 'done_at', v_done, 'flags', to_jsonb(v_flags));
END;
$$;

-- Grants, unchanged.
REVOKE ALL ON FUNCTION public.app_ward_nurse_problem(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_ward_nurse_entry(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_ward_nurse_entry(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.app_home_care_family_problem(public.home_care_family_links, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_family_tick(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_home_care_family_tick(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;

-- Let the API see the new column straight away.
NOTIFY pgrst, 'reload schema';
