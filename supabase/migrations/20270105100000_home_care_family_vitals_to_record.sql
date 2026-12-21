-- ============================================================================
-- Home care: caregiver-link vital signs go into the patient's vital signs
-- record (owner's request, 21 Dec 2026: "enter the vital sign that will
-- reflect in the database and be fetched in the patient's data").
--
-- No new tables, no new columns. This replaces ONE function (last defined in
-- 20261231110000_home_care_family_vitals_io.sql), word for word the same
-- except one more step:
--
--   app_home_care_family_tick(token, pin, payload)  a vital signs entry is
--       ALSO written to public.vital_signs, as the nurse link does
--       (20261231120000_ward_nurse_links.sql): id 'hcfam-<tick id>',
--       recorded_by 'family-link:<link id>', notes "Entered on the caregiver
--       link by <name>", recorded_at = when it was done. If that write fails,
--       the caregiver's entry is still kept and the log says
--       'vitals_record_failed'.
--
-- Then, once: readings already entered on caregiver links are copied into
-- vital_signs the same way (skipped if already there).
--
-- Additive and idempotent: safe to run and to re-run. Run by hand in the
-- Supabase SQL editor AFTER 20261231110000_home_care_family_vitals_io.sql.
-- ============================================================================

DO $$
BEGIN
  IF to_regprocedure('public.app_home_care_family_tick(text, text, jsonb)') IS NULL THEN
    RAISE EXCEPTION 'Run 20261231110000_home_care_family_vitals_io.sql first.';
  END IF;
END $$;

-- ── Tick: as before, plus the vital signs record ────────────────────────────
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

  UPDATE public.home_care_family_links
     SET tick_count = tick_count + 1, last_tick_at = v_now, failed_pin_attempts = 0, locked_until = NULL
   WHERE id = l.id;
  PERFORM public.app_home_care_family_log(l.id, true, 'ticked', c.ip, c.user_agent);
  RETURN jsonb_build_object('ok', true, 'tick_id', v_id, 'done_at', v_done, 'flags', to_jsonb(v_flags));
END;
$$;

REVOKE ALL ON FUNCTION public.app_home_care_family_tick(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_home_care_family_tick(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;

-- ── Once: readings already entered on caregiver links ───────────────────────
DO $$
BEGIN
  IF to_regclass('public.vital_signs') IS NOT NULL THEN
    INSERT INTO public.vital_signs (id, patient_id, temperature, pulse, heart_rate, respiratory_rate, blood_pressure_systolic, blood_pressure_diastolic,
                                    oxygen_saturation, pain_score, blood_glucose, weight, notes, recorded_by, recorded_at, created_at, updated_at)
    SELECT 'hcfam-' || t.id, t.patient_id, (t.details ->> 'temp')::numeric, (t.details ->> 'pulse')::numeric, (t.details ->> 'pulse')::numeric,
           (t.details ->> 'rr')::numeric, (t.details ->> 'sbp')::numeric, (t.details ->> 'dbp')::numeric, (t.details ->> 'spo2')::numeric,
           (t.details ->> 'pain')::numeric, (t.details ->> 'glucose')::numeric, (t.details ->> 'weightKg')::numeric,
           left(concat_ws(' · ', 'Entered on the caregiver link by ' || left(t.done_by_name, 120), t.note), 600),
           'family-link:' || t.link_id, t.done_at, now(), now()
      FROM public.home_care_family_ticks t
     WHERE t.task_kind = 'vitals' AND jsonb_typeof(t.details) = 'object'
       AND NOT EXISTS (SELECT 1 FROM public.vital_signs v WHERE v.id = 'hcfam-' || t.id);
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
