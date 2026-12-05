-- Home care visits: a visit is flagged "late_entry" when it is logged more than
-- 6 hours after the member left the patient (was 12 hours). Owner decision,
-- 2026-12-05. Redefines only app_home_care_visit_submit; everything else in
-- 20261206140000_home_care_visits.sql is unchanged. Safe to re-run.

CREATE OR REPLACE FUNCTION public.app_home_care_visit_submit(p_token TEXT, p_pin TEXT, p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l public.home_care_visit_links%ROWTYPE;
  ex public.home_care_visits%ROWTYPE;
  c RECORD;
  v_err JSONB;
  v_problem TEXT;
  v_now TIMESTAMPTZ := now();
  doc JSONB;
  home JSONB;
  v_today INTEGER;
  c_max_per_day CONSTANT INTEGER := 20;
  a_pt JSONB;
  l_pt JSONB;
  v_flags TEXT[] := '{}';
  v_skew INTEGER;
  v_minutes INTEGER;
  v_planned INTEGER;
  v_services JSONB;
  v_flags_json JSONB;
  v_urgent BOOLEAN := false;
  v_id TEXT;
  v_sig TEXT;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_home_care_client();
  SELECT * INTO l FROM public.home_care_visit_links WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  v_err := public.app_home_care_visit_gate(l, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;

  v_problem := public.app_home_care_visit_problem(l, p_payload);
  IF v_problem IS NOT NULL THEN
    UPDATE public.home_care_visit_links SET failed_pin_attempts = 0 WHERE id = l.id;
    PERFORM public.app_home_care_visit_log(l.id, false, 'bad_payload', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
  END IF;

  doc := l.snapshot -> 'document';
  home := doc -> 'patient' -> 'home';
  SELECT * INTO ex FROM public.home_care_visits WHERE link_id = l.id AND client_visit_id = p_payload ->> 'clientVisitId' FOR UPDATE;

  -- Re-sent after it already reached us: answer as before, change nothing.
  IF FOUND AND (p_payload ->> 'phase' = 'arrive' OR ex.status <> 'in_progress') THEN
    PERFORM public.app_home_care_visit_log(l.id, true, 'resent', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', true, 'visit_id', ex.id, 'phase', p_payload ->> 'phase', 'already', true,
                              'server_at', coalesce(ex.submitted_at, ex.created_at), 'flags', to_jsonb(ex.flags), 'urgent', ex.urgent);
  END IF;

  IF NOT FOUND THEN
    SELECT count(*) INTO v_today FROM public.home_care_visits
     WHERE link_id = l.id AND (created_at AT TIME ZONE 'Africa/Lagos')::date = (v_now AT TIME ZONE 'Africa/Lagos')::date;
    IF v_today >= c_max_per_day THEN
      PERFORM public.app_home_care_visit_log(l.id, false, 'limit', c.ip, c.user_agent);
      RETURN jsonb_build_object('ok', false, 'error', 'limit');
    END IF;
  END IF;

  v_skew := round(extract(epoch FROM (v_now - (p_payload ->> 'deviceSubmittedAt')::timestamptz)))::integer;

  IF p_payload ->> 'phase' = 'arrive' THEN
    a_pt := public.app_home_care_visit_point(p_payload -> 'arrive', home, v_now, 'arrive');
    IF a_pt ->> 'flag' IS NOT NULL THEN v_flags := array_append(v_flags, a_pt ->> 'flag'); END IF;
    IF abs(v_skew) > 600 THEN v_flags := array_append(v_flags, 'clock'); END IF;
    INSERT INTO public.home_care_visits (client_visit_id, link_id, enrolment_id, patient_id, hospital_id, member_key, member_name,
                                         member_role, status, arrive, clock_skew_seconds, flags, device, ip, user_agent)
    VALUES (p_payload ->> 'clientVisitId', l.id, l.enrolment_id, l.patient_id, l.hospital_id, l.member_key, l.member_name,
            l.member_role, 'in_progress', a_pt - 'flag', v_skew, v_flags, left(p_payload ->> 'device', 300), c.ip, c.user_agent)
    RETURNING id INTO v_id;
    UPDATE public.home_care_visit_links SET failed_pin_attempts = 0, locked_until = NULL WHERE id = l.id;
    PERFORM public.app_home_care_visit_log(l.id, true, 'arrived', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', true, 'visit_id', v_id, 'phase', 'arrive', 'server_at', v_now,
                              'flags', to_jsonb(v_flags), 'distance_m', a_pt -> 'distanceM');
  END IF;

  -- complete: arrival (keeping the server's arrival time if it reached us), leaving, the rest.
  a_pt := public.app_home_care_visit_point(p_payload -> 'arrive', home, CASE WHEN ex.id IS NOT NULL THEN (ex.arrive ->> 'serverAt')::timestamptz END, 'arrive');
  l_pt := public.app_home_care_visit_point(p_payload -> 'leave', home, v_now, 'leave');
  IF a_pt ->> 'flag' IS NOT NULL THEN v_flags := array_append(v_flags, a_pt ->> 'flag'); END IF;
  IF l_pt ->> 'flag' IS NOT NULL AND NOT (l_pt ->> 'flag' = ANY (v_flags)) THEN v_flags := array_append(v_flags, l_pt ->> 'flag'); END IF;
  IF abs(v_skew) > 600 THEN v_flags := array_append(v_flags, 'clock'); END IF;
  IF v_now - ((p_payload -> 'leave' ->> 'deviceAt')::timestamptz + make_interval(secs => v_skew)) > interval '6 hours' THEN
    v_flags := array_append(v_flags, 'late_entry');
  END IF;
  v_minutes := round(extract(epoch FROM ((p_payload -> 'leave' ->> 'deviceAt')::timestamptz - (p_payload -> 'arrive' ->> 'deviceAt')::timestamptz)) / 60)::integer;
  v_planned := CASE WHEN jsonb_typeof(doc -> 'member' -> 'visitMinutes') = 'number' THEN (doc -> 'member' ->> 'visitMinutes')::numeric::integer END;
  IF v_planned IS NOT NULL AND v_planned > 0 AND v_minutes < v_planned * 0.5 THEN v_flags := array_append(v_flags, 'short_visit'); END IF;

  SELECT jsonb_build_object('items', coalesce(jsonb_agg(jsonb_build_object('id', s ->> 'id', 'text', s ->> 'text',
                              'done', (p_payload -> 'services' -> 'done') ? (s ->> 'id'))), '[]'::jsonb),
                            'other', nullif(btrim(coalesce(p_payload -> 'services' ->> 'other', '')), ''))
    INTO v_services FROM jsonb_array_elements(coalesce(doc -> 'services', '[]'::jsonb)) s;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', r ->> 'id', 'sign', r ->> 'sign', 'action', r ->> 'action',
                    'present', coalesce((SELECT (a -> 'present') = 'true'::jsonb FROM jsonb_array_elements(p_payload -> 'redFlags') a
                                          WHERE a ->> 'id' = r ->> 'id' LIMIT 1), false))), '[]'::jsonb)
    INTO v_flags_json FROM jsonb_array_elements(coalesce(doc -> 'redFlags', '[]'::jsonb)) r;
  v_urgent := EXISTS (SELECT 1 FROM jsonb_array_elements(v_flags_json) f WHERE (f -> 'present') = 'true'::jsonb);
  IF v_urgent THEN v_flags := array_append(v_flags, 'red_flag'); END IF;
  v_sig := p_payload -> 'confirmation' -> 'signature' ->> 'data';

  IF ex.id IS NULL THEN
    INSERT INTO public.home_care_visits (client_visit_id, link_id, enrolment_id, patient_id, hospital_id, member_key, member_name, member_role,
                                         status, arrive, created_at)
    VALUES (p_payload ->> 'clientVisitId', l.id, l.enrolment_id, l.patient_id, l.hospital_id, l.member_key, l.member_name, l.member_role,
            'in_progress', a_pt - 'flag', v_now)
    RETURNING id INTO v_id;
  ELSE
    v_id := ex.id;
  END IF;

  UPDATE public.home_care_visits SET
    status = 'submitted',
    arrive = a_pt - 'flag',
    leave = l_pt - 'flag',
    duration_minutes = v_minutes,
    planned_minutes = v_planned,
    device_submitted_at = (p_payload ->> 'deviceSubmittedAt')::timestamptz,
    submitted_at = v_now,
    clock_skew_seconds = v_skew,
    services = v_services,
    vitals = p_payload -> 'vitals',
    wound = p_payload -> 'wound',
    medicines = p_payload -> 'medicines',
    red_flags = v_flags_json,
    urgent = v_urgent,
    notes = nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''),
    handover = p_payload -> 'handover',
    confirmed_by_name = btrim(p_payload -> 'confirmation' ->> 'name'),
    confirmed_by_relationship = nullif(btrim(coalesce(p_payload -> 'confirmation' ->> 'relationship', '')), ''),
    signature = v_sig,
    flags = v_flags,
    device = left(p_payload ->> 'device', 300),
    ip = c.ip,
    user_agent = c.user_agent
  WHERE id = v_id;

  UPDATE public.home_care_visit_links
     SET visit_count = visit_count + 1, last_visit_at = v_now, failed_pin_attempts = 0, locked_until = NULL
   WHERE id = l.id;
  PERFORM public.app_home_care_visit_log(l.id, true, 'submitted', c.ip, c.user_agent);
  RETURN jsonb_build_object('ok', true, 'visit_id', v_id, 'phase', 'complete', 'server_at', v_now, 'flags', to_jsonb(v_flags),
                            'urgent', v_urgent, 'duration_minutes', v_minutes,
                            'arrive_distance_m', a_pt -> 'distanceM', 'leave_distance_m', l_pt -> 'distanceM');
END;
$$;

REVOKE ALL ON FUNCTION public.app_home_care_visit_submit(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_home_care_visit_submit(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;
