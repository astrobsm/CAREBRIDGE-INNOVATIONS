-- ============================================================================
-- Home care: caregiver-link medicine doses go straight onto the patient's
-- medication chart (owner's request, 22 Dec 2026: "make the caregiver doses
-- go straight to the chart").
--
-- Until now (PR #212) a dose reached the chart only when a staff member
-- opened the Family tasks panel or the Medications tab. Now the server puts
-- it there when the caregiver saves it.
--
-- No new tables, no new columns.
--
--   app_home_care_family_dose_to_chart(tick)  NEW, internal (no EXECUTE for
--       anon / authenticated). For a medicine entry: the prescription line of
--       its task (home_care_enrolments.plan.careTasks[].rx), then that day's
--       chart, mar-<patient>-<yyyy-mm-dd> (Lagos day; made if the patient has
--       none, as the app makes a clinic chart), then the row of that line
--       (same prescription, same medication id or name; added if missing,
--       its times read from the written frequency as the app does), then the
--       dose: id 'hcfam-<tick id>' (never twice: the app's copy of PR #212
--       uses the same id), outside the schedule at the time given, given /
--       refused / withheld (= not given) with the reason, "(caregiver link)".
--       Returns what it did: charted, already, no_rx, skipped.
--
--   app_home_care_family_tick(token, pin, payload)  replaced (last defined in
--       20270105100000_home_care_family_vitals_to_record.sql), word for word
--       the same except one more step: a medicine entry is put on the chart.
--
-- Then, once: medicine entries of the last 7 days not yet on a chart.
--
-- Additive and idempotent: safe to run and to re-run. Run by hand in the
-- Supabase SQL editor AFTER 20270105100000_home_care_family_vitals_to_record.sql.
-- ============================================================================

DO $$
BEGIN
  IF to_regprocedure('public.app_home_care_family_tick(text, text, jsonb)') IS NULL THEN
    RAISE EXCEPTION 'Run 20270105100000_home_care_family_vitals_to_record.sql first.';
  END IF;
  IF to_regclass('public.medication_charts') IS NULL THEN
    RAISE EXCEPTION 'public.medication_charts is missing.';
  END IF;
END $$;

-- ── Frequency → chart times (as src/domains/mdt/prescription.ts chartSchedule
--    and medParse.ts frequencyCode; unreadable: three times a day) ───────────
CREATE OR REPLACE FUNCTION public.app_chart_schedule(p_frequency TEXT)
RETURNS JSONB
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  s TEXT := lower(btrim(coalesce(p_frequency, '')));
BEGIN
  IF s ~ '\ystat\y|\yonce only\y|\ysingle dose\y' THEN RETURN '{"frequency":"stat","times":[]}';
  ELSIF s ~ '\yprn\y|as needed|when needed|as required|if needed' THEN RETURN '{"frequency":"as_needed","times":[]}';
  ELSIF s ~ '\yweekly\y|once a week|/week' THEN RETURN '{"frequency":"weekly","times":["08:00"]}';
  ELSIF s ~ '\y(qds|qid)\y|four times|\y6[ -]?hourly|\yq6h\y|every 6 ?h(ours)?' THEN RETURN '{"frequency":"four_times_daily","times":["06:00","12:00","18:00","00:00"]}';
  ELSIF s ~ '\y(tds|tid)\y|three times|thrice|\y8[ -]?hourly|\yq8h\y|every 8 ?h(ours)?' THEN RETURN '{"frequency":"thrice_daily","times":["08:00","14:00","20:00"]}';
  ELSIF s ~ '\y(bd|bid)\y|twice|\y12[ -]?hourly|\yq12h\y|every 12 ?h(ours)?' THEN RETURN '{"frequency":"twice_daily","times":["08:00","20:00"]}';
  ELSIF s ~ '\yq4h\y|\y4[ -]?hourly|every 4 ?h(ours)?' THEN RETURN '{"frequency":"every_4_hours","times":["02:00","06:00","10:00","14:00","18:00","22:00"]}';
  ELSIF s ~ '\yq2h\y|\y2[ -]?hourly|every 2 ?h(ours)?' THEN RETURN '{"frequency":"thrice_daily","times":["08:00","14:00","20:00"]}';
  ELSIF s ~ '\ynocte\y|at night|at bedtime' THEN RETURN '{"frequency":"at_bedtime","times":["22:00"]}';
  ELSIF s ~ '\ymane\y|in the morning' THEN RETURN '{"frequency":"once_daily","times":["08:00"]}';
  ELSIF s ~ '\y(od|qd|daily|once a day|once daily|24[ -]?hourly|q24h|every 24 ?h(ours)?)\y' THEN RETURN '{"frequency":"once_daily","times":["08:00"]}';
  END IF;
  RETURN '{"frequency":"thrice_daily","times":["08:00","14:00","20:00"]}';
END $$;

-- ── Route → chart route (as chartRoute: unknown → other) ────────────────────
CREATE OR REPLACE FUNCTION public.app_chart_route(p_route TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN r IN ('oral', 'iv', 'im', 'sc', 'topical', 'rectal', 'sublingual', 'inhalation', 'ophthalmic', 'otic', 'nasal', 'transdermal', 'other') THEN r
    WHEN r IN ('nebulization', 'nebulisation') THEN 'inhalation'
    WHEN r = 'topical nasal' THEN 'nasal'
    WHEN r ~ '\y(po|oral(ly)?|by mouth|per os|tab(let)?s?|caps?(ule)?s?|syrup|susp(ension)?)\y' THEN 'oral'
    WHEN r ~ '\y(iv|intravenous(ly)?|infusion)\y' THEN 'iv'
    WHEN r ~ '\y(im|intramuscular(ly)?)\y' THEN 'im'
    WHEN r ~ '\y(sc|s/c|subcut(aneous(ly)?)?|sub-cut)\y' THEN 'sc'
    WHEN r ~ '\y(pr|rectal(ly)?)\y|suppos' THEN 'rectal'
    WHEN r ~ '\y(sl|sublingual(ly)?)\y' THEN 'sublingual'
    WHEN r ~ '\y(inh(aled|alation)?|neb(ulis(ed|ation))?|puffs?)\y' THEN 'inhalation'
    WHEN r ~ '\y(eye|ophthalmic|oc(ular)?)\y' THEN 'ophthalmic'
    WHEN r ~ '\y(ear|otic)\y' THEN 'otic'
    WHEN r ~ '\y(nasal|intranasal)\y' THEN 'nasal'
    WHEN r ~ '\y(topical(ly)?|cream|ointment|gel|skin|apply)\y' THEN 'topical'
    ELSE 'other' END
  FROM (SELECT lower(btrim(coalesce(p_route, ''))) AS r) x
$$;

-- ── One caregiver medicine entry onto the chart ─────────────────────────────
CREATE OR REPLACE FUNCTION public.app_home_care_family_dose_to_chart(t public.home_care_family_ticks)
RETURNS TEXT
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  rx JSONB;
  v_pid TEXT;
  v_rest TEXT;
  v_mid TEXT;
  v_name TEXT;
  v_norm TEXT;
  v_day DATE;
  v_chart TEXT;
  v_type TEXT;
  v_date_txt TEXT;
  ch public.medication_charts%ROWTYPE;
  v_rows JSONB;
  r JSONB;
  v_sched JSONB;
  v_outcome TEXT;
  v_status TEXT;
  v_reason TEXT;
  v_who TEXT;
  v_note TEXT;
  v_time TEXT;
  v_now TIMESTAMPTZ := now();
  v_given INTEGER;
  v_total NUMERIC;
BEGIN
  IF t.id IS NULL OR t.task_kind IS DISTINCT FROM 'medicine' OR to_regclass('public.medication_charts') IS NULL THEN RETURN 'skipped'; END IF;

  -- The prescription line of the task (the plan on the enrolment).
  SELECT x -> 'rx' INTO rx
    FROM public.home_care_enrolments e,
         jsonb_array_elements(CASE WHEN jsonb_typeof(e.plan -> 'careTasks') = 'array' THEN e.plan -> 'careTasks' ELSE '[]'::jsonb END) x
   WHERE e.id = t.enrolment_id AND x ->> 'id' = t.task_id
   LIMIT 1;
  IF rx IS NULL OR jsonb_typeof(rx) <> 'object' OR coalesce(rx ->> 'prescriptionId', '') = '' THEN RETURN 'no_rx'; END IF;
  v_pid := rx ->> 'prescriptionId';
  -- The line key: <prescription id>|<medication id>, or <prescription id>|name:<name>.
  v_rest := CASE WHEN position('|' IN coalesce(rx ->> 'key', '')) > 0 THEN substr(rx ->> 'key', position('|' IN rx ->> 'key') + 1) ELSE '' END;
  v_mid := CASE WHEN v_rest <> '' AND v_rest NOT LIKE 'name:%' THEN v_rest END;
  v_name := coalesce(nullif(btrim(rx ->> 'name'), ''), 'Medicine');
  v_norm := lower(regexp_replace(btrim(v_name), '\s+', ' ', 'g'));

  -- That day's chart (Lagos day), made when the patient has none.
  v_day := (t.done_at AT TIME ZONE 'Africa/Lagos')::date;
  v_chart := 'mar-' || t.patient_id || '-' || to_char(v_day, 'YYYY-MM-DD');
  SELECT format_type(a.atttypid, a.atttypmod) INTO v_type
    FROM pg_attribute a WHERE a.attrelid = 'public.medication_charts'::regclass AND a.attname = 'chart_date' AND NOT a.attisdropped;
  -- As the app stores it: the local midnight (a DATE column takes the day itself).
  v_date_txt := CASE WHEN v_type = 'date' THEN to_char(v_day, 'YYYY-MM-DD')
                     ELSE to_char((v_day::timestamp AT TIME ZONE 'Africa/Lagos') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END;
  EXECUTE format(
    'INSERT INTO public.medication_charts (id, patient_id, hospital_id, admission_id, chart_date, shift_type, assigned_nurse_id, assigned_nurse_name,
                                          scheduled_medications, administrations, total_scheduled, total_administered, compliance_rate, is_completed,
                                          sync_status, created_at, updated_at)
     VALUES ($1, $2, $3, '''', CAST($4 AS %s), ''morning'', '''', '''', ''[]''::jsonb, ''[]''::jsonb, 0, 0, 0, false, ''synced'', $5, $5)
     ON CONFLICT (id) DO NOTHING', coalesce(v_type, 'date'))
  USING v_chart, t.patient_id, coalesce(t.hospital_id, ''), v_date_txt, v_now;
  SELECT * INTO ch FROM public.medication_charts WHERE id = v_chart FOR UPDATE;
  IF NOT FOUND THEN RETURN 'skipped'; END IF;

  -- Already there (re-run, or the app copied it first).
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ch.administrations) = 'array' THEN ch.administrations ELSE '[]'::jsonb END) x
              WHERE x ->> 'id' = 'hcfam-' || t.id) THEN
    RETURN 'already';
  END IF;

  -- The row of the line: same prescription and the same medication id or
  -- name; one still running at the time of the dose first.
  v_rows := CASE WHEN jsonb_typeof(ch.scheduled_medications) = 'array' THEN ch.scheduled_medications ELSE '[]'::jsonb END;
  SELECT x INTO r FROM jsonb_array_elements(v_rows) x
   WHERE x ->> 'prescriptionId' = v_pid
     AND ((v_mid IS NOT NULL AND x ->> 'medicationId' = v_mid)
          OR lower(regexp_replace(btrim(coalesce(x ->> 'medicationName', '')), '\s+', ' ', 'g')) = v_norm)
   ORDER BY (coalesce(x ->> 'endDate', '') = '') DESC, x ->> 'endDate' DESC
   LIMIT 1;
  IF r IS NULL THEN
    v_sched := public.app_chart_schedule(rx ->> 'frequency');
    r := jsonb_strip_nulls(jsonb_build_object(
      'id', 'hcrow-' || md5(v_pid || '|' || coalesce(v_mid, v_norm)),
      'prescriptionId', v_pid, 'medicationId', v_mid, 'medicationName', v_name,
      'dosage', coalesce(rx ->> 'dosage', ''), 'route', public.app_chart_route(rx ->> 'route'),
      'frequency', v_sched ->> 'frequency', 'scheduledTimes', v_sched -> 'times',
      'startDate', rx -> 'startedAt', 'specialInstructions', nullif(btrim(coalesce(rx ->> 'instructions', '')), ''),
      'prescribedBy', '', 'prescribedByName', '',
      'createdAt', to_jsonb(v_now), 'updatedAt', to_jsonb(v_now)));
    v_rows := v_rows || jsonb_build_array(r);
  END IF;

  -- The dose, as the app's copy (src/domains/home-care/family/caregiverDoses.ts) builds it.
  v_outcome := CASE WHEN t.details ->> 'med' IN ('given', 'refused', 'missed') THEN t.details ->> 'med' ELSE 'given' END;
  v_status := CASE v_outcome WHEN 'refused' THEN 'refused' WHEN 'missed' THEN 'withheld' ELSE 'given' END;
  v_who := coalesce(nullif(left(btrim(coalesce(t.done_by_name, '')), 120), ''), 'Caregiver');
  v_note := nullif(btrim(coalesce(t.note, '')), '');
  v_reason := CASE v_outcome WHEN 'refused' THEN 'Refused by the patient (caregiver link)' WHEN 'missed' THEN 'Not given (caregiver link)' END;
  IF v_reason IS NOT NULL AND v_note IS NOT NULL THEN v_reason := v_reason || ': ' || v_note; END IF;
  v_time := to_char(t.done_at AT TIME ZONE 'Africa/Lagos', 'HH24:MI');

  UPDATE public.medication_charts
     SET scheduled_medications = v_rows,
         administrations = CASE WHEN jsonb_typeof(administrations) = 'array' THEN administrations ELSE '[]'::jsonb END
           || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
                'id', 'hcfam-' || t.id, 'chartId', ch.id, 'scheduledMedicationId', r ->> 'id',
                'medicationName', r ->> 'medicationName', 'dosage', r ->> 'dosage', 'route', r ->> 'route',
                'scheduledTime', v_time, 'actualTime', v_time, 'status', v_status, 'unscheduled', true,
                'reasonNotGiven', left(v_reason, 600),
                'administeredBy', 'family-link:' || t.link_id, 'administeredByName', v_who || ' (caregiver link)',
                'notes', left(concat_ws(' · ', 'Entered on the caregiver link by ' || v_who, CASE WHEN v_outcome = 'given' THEN v_note END), 600),
                'createdAt', to_jsonb(v_now), 'updatedAt', to_jsonb(v_now)))),
         updated_at = v_now
   WHERE id = ch.id;
  SELECT count(*) INTO v_given FROM public.medication_charts m, jsonb_array_elements(m.administrations) x
   WHERE m.id = ch.id AND x ->> 'status' IN ('given', 'self_administered');
  -- Doses due today across the rows (the app recomputes it exactly when it opens the chart).
  SELECT coalesce(sum(jsonb_array_length(CASE WHEN jsonb_typeof(x -> 'scheduledTimes') = 'array' THEN x -> 'scheduledTimes' ELSE '[]'::jsonb END)), 0)
    INTO v_total FROM jsonb_array_elements(v_rows) x;
  v_total := GREATEST(coalesce(ch.total_scheduled, 0), v_total);
  UPDATE public.medication_charts
     SET total_scheduled = v_total, total_administered = v_given,
         compliance_rate = CASE WHEN v_total > 0 THEN LEAST(100, round(v_given / v_total * 100)) ELSE 0 END
   WHERE id = ch.id;
  RETURN 'charted';
END;
$$;

REVOKE ALL ON FUNCTION public.app_home_care_family_dose_to_chart(public.home_care_family_ticks) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_family_dose_to_chart(public.home_care_family_ticks) FROM anon, authenticated;

-- ── Tick: as before, plus the medication chart ──────────────────────────────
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
                                      oxygen_saturation, pain_score, blood_glucose, weight, notes, recorded_by, recorded_at, created_at, updated_at)
      SELECT 'hcfam-' || v_id, l.patient_id, (v_d ->> 'temp')::numeric, (v_d ->> 'pulse')::numeric, (v_d ->> 'pulse')::numeric, (v_d ->> 'rr')::numeric,
             (v_d ->> 'sbp')::numeric, (v_d ->> 'dbp')::numeric, (v_d ->> 'spo2')::numeric, (v_d ->> 'pain')::numeric, (v_d ->> 'glucose')::numeric,
             (v_d ->> 'weightKg')::numeric,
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

REVOKE ALL ON FUNCTION public.app_home_care_family_tick(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_home_care_family_tick(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;

-- ── Once: medicine entries of the last 7 days not yet on a chart ────────────
DO $$
DECLARE
  t public.home_care_family_ticks%ROWTYPE;
  n INTEGER := 0;
BEGIN
  FOR t IN SELECT * FROM public.home_care_family_ticks
            WHERE task_kind = 'medicine' AND done_at > now() - interval '7 days' ORDER BY done_at LOOP
    BEGIN
      IF public.app_home_care_family_dose_to_chart(t) = 'charted' THEN n := n + 1; END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'caregiver dose % not charted: %', t.id, SQLERRM;
    END;
  END LOOP;
  RAISE NOTICE 'caregiver doses put on the medication chart: %', n;
END $$;

NOTIFY pgrst, 'reload schema';
