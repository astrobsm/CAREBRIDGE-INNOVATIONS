-- ============================================================================
-- Home care: the links for each role (owner's decisions, 19 Dec 2026)
-- ============================================================================
--
-- 1. Nurse visit link (home_care_visit_links, 20261206140000):
--      * the wound section records the formulary products used (ids from the
--        link's own snapshot) and the tissue types (percent of the bed);
--      * every medicine dose is given, refused or held, with a reason when
--        it was not given (the old `given` boolean stays, and must agree);
--      * up to 8 photos a visit (was 4).
--    app_home_care_visit_problem() and app_home_care_visit_photo_add() are
--    redefined whole; only those lines change.
--
-- 2. Caregiver chart links (home_care_family_links, 20261229100000):
--      * each caregiver or family member has their own link and PIN: a new
--        link replaces only the same person's link (same phone, or the same
--        name when there is no phone), at most 10 open per enrolment;
--      * a feeding chart: meals by mouth (what was offered, how much eaten),
--        tube feeds (ml, and the flush) and drinks (ml).
--
-- 3. Lab links (new): each lab team member has their own link and PIN for one
--    patient. They see the patient's home-care lab requests (made by the
--    plan's lab schedule, ids hclab-<enrolment>-...), mark "sample collected"
--    (time and place) and enter each result. Results go straight into
--    lab_requests.tests (the Laboratory page and the trend charts), marked
--    "entered on the lab link by <name>". Every entry is also kept, never
--    changed, in home_care_lab_entries.
--
-- Run once in the Supabase SQL editor. Safe to run again.
-- ============================================================================


-- ── 1. Nurse visit link ─────────────────────────────────────────────────────

-- What is wrong with a visit payload, or NULL. Mirrors
-- src/domains/home-care/visits/visitValidate.ts, against the link's snapshot.
CREATE OR REPLACE FUNCTION public.app_home_care_visit_problem(l public.home_care_visit_links, p JSONB)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  doc JSONB := l.snapshot -> 'document';
  k TEXT;
  x JSONB;
  r JSONB;
  v JSONB;
  v_sum NUMERIC;
BEGIN
  IF public.app_home_care_jt(p) <> 'object' THEN RETURN 'not an object'; END IF;
  IF octet_length(p::text) > 250000 THEN RETURN 'too large'; END IF;
  IF coalesce(p ->> 'kind', '') <> 'visit' THEN RETURN 'kind'; END IF;
  FOR k IN SELECT jsonb_object_keys(p) LOOP
    IF k NOT IN ('v', 'kind', 'phase', 'clientVisitId', 'arrive', 'leave', 'deviceSubmittedAt', 'services', 'vitals', 'wound',
                 'medicines', 'redFlags', 'notes', 'handover', 'confirmation', 'device') THEN
      RETURN 'unknown field ' || left(k, 40);
    END IF;
  END LOOP;
  IF coalesce(p ->> 'phase', '') NOT IN ('arrive', 'complete') THEN RETURN 'phase'; END IF;
  IF coalesce(p ->> 'clientVisitId', '') !~ '^[A-Za-z0-9-]{8,64}$' THEN RETURN 'visit id'; END IF;
  IF NOT public.app_home_care_visit_time_ok(p -> 'deviceSubmittedAt') THEN RETURN 'time'; END IF;
  IF NOT public.app_home_care_opt_str(p -> 'device', 300) THEN RETURN 'device'; END IF;
  IF public.app_home_care_jt(p -> 'arrive') <> 'object' OR NOT public.app_home_care_visit_time_ok(p -> 'arrive' -> 'deviceAt') THEN RETURN 'arrival time'; END IF;
  IF NOT public.app_home_care_visit_loc_ok(p -> 'arrive' -> 'location') THEN RETURN 'arrival location'; END IF;
  IF p ->> 'phase' = 'arrive' THEN RETURN NULL; END IF;

  IF public.app_home_care_jt(p -> 'leave') <> 'object' OR NOT public.app_home_care_visit_time_ok(p -> 'leave' -> 'deviceAt') THEN RETURN 'leaving time'; END IF;
  IF NOT public.app_home_care_visit_loc_ok(p -> 'leave' -> 'location') THEN RETURN 'leaving location'; END IF;
  IF (p -> 'leave' ->> 'deviceAt')::timestamptz < (p -> 'arrive' ->> 'deviceAt')::timestamptz THEN RETURN 'leaving before arrival'; END IF;

  x := p -> 'services';
  IF public.app_home_care_jt(x) <> 'object' OR public.app_home_care_jt(x -> 'done') <> 'array' OR jsonb_array_length(x -> 'done') > 40 THEN RETURN 'services'; END IF;
  IF NOT public.app_home_care_opt_str(x -> 'other', 500) THEN RETURN 'services'; END IF;
  FOR r IN SELECT jsonb_array_elements(x -> 'done') LOOP
    IF public.app_home_care_jt(r) <> 'string' OR NOT EXISTS (
         SELECT 1 FROM jsonb_array_elements(coalesce(doc -> 'services', '[]'::jsonb)) s WHERE s ->> 'id' = r #>> '{}') THEN
      RETURN 'services';
    END IF;
  END LOOP;
  IF jsonb_array_length(x -> 'done') = 0 AND coalesce(btrim(x ->> 'other'), '') = '' THEN RETURN 'no services'; END IF;

  v := p -> 'vitals';
  IF v IS NOT NULL THEN
    IF public.app_home_care_jt(v) <> 'object' THEN RETURN 'vitals'; END IF;
    IF NOT (public.app_home_care_visit_num_ok(v -> 'sbp', 40, 300) AND public.app_home_care_visit_num_ok(v -> 'dbp', 15, 200)
        AND public.app_home_care_visit_num_ok(v -> 'hr', 20, 260) AND public.app_home_care_visit_num_ok(v -> 'temp', 25, 45)
        AND public.app_home_care_visit_num_ok(v -> 'spo2', 50, 100) AND public.app_home_care_visit_num_ok(v -> 'rr', 3, 90)
        AND public.app_home_care_visit_num_ok(v -> 'glucose', 0.5, 60) AND public.app_home_care_visit_num_ok(v -> 'pain', 0, 10)
        AND public.app_home_care_opt_str(v -> 'painTool', 40)) THEN
      RETURN 'vitals';
    END IF;
  END IF;

  v := p -> 'wound';
  IF v IS NOT NULL THEN
    IF public.app_home_care_jt(v) <> 'object' THEN RETURN 'wound'; END IF;
    FOR k IN SELECT jsonb_object_keys(v) LOOP
      IF k NOT IN ('lengthCm', 'widthCm', 'depthCm', 'exudate', 'infectionSigns', 'dressing', 'note', 'products', 'tissue') THEN RETURN 'wound'; END IF;
    END LOOP;
    IF NOT (public.app_home_care_visit_num_ok(v -> 'lengthCm', 0, 100) AND public.app_home_care_visit_num_ok(v -> 'widthCm', 0, 100)
        AND public.app_home_care_visit_num_ok(v -> 'depthCm', 0, 50)
        AND public.app_home_care_opt_str(v -> 'dressing', 200) AND public.app_home_care_opt_str(v -> 'note', 500)) THEN
      RETURN 'wound';
    END IF;
    IF v ? 'exudate' AND coalesce(v ->> 'exudate', '') NOT IN ('none', 'light', 'moderate', 'heavy') THEN RETURN 'wound'; END IF;
    IF v ? 'infectionSigns' AND (public.app_home_care_jt(v -> 'infectionSigns') <> 'array' OR jsonb_array_length(v -> 'infectionSigns') > 10) THEN RETURN 'wound'; END IF;
    -- Products: the formulary products the link offers (its snapshot), each at most once.
    IF v ? 'products' THEN
      IF public.app_home_care_jt(v -> 'products') <> 'array' OR jsonb_array_length(v -> 'products') > 8 THEN RETURN 'wound products'; END IF;
      FOR r IN SELECT jsonb_array_elements(v -> 'products') LOOP
        IF public.app_home_care_jt(r) <> 'string' OR NOT EXISTS (
             SELECT 1 FROM jsonb_array_elements(coalesce(doc -> 'woundProducts', '[]'::jsonb)) s WHERE s ->> 'id' = r #>> '{}') THEN
          RETURN 'wound products';
        END IF;
      END LOOP;
      IF (SELECT count(DISTINCT e) FROM jsonb_array_elements_text(v -> 'products') e) <> jsonb_array_length(v -> 'products') THEN RETURN 'wound products'; END IF;
    END IF;
    -- Tissue: percent of the wound bed for each type; together at most 100.
    IF v ? 'tissue' THEN
      IF public.app_home_care_jt(v -> 'tissue') <> 'object' THEN RETURN 'wound tissue'; END IF;
      v_sum := 0;
      FOR k IN SELECT jsonb_object_keys(v -> 'tissue') LOOP
        IF k NOT IN ('granulation', 'slough', 'necrotic', 'eschar', 'epithelial')
           OR public.app_home_care_jt(v -> 'tissue' -> k) <> 'number'
           OR NOT public.app_home_care_visit_num_ok(v -> 'tissue' -> k, 0, 100) THEN
          RETURN 'wound tissue';
        END IF;
        v_sum := v_sum + (v -> 'tissue' ->> k)::numeric;
      END LOOP;
      IF v_sum > 100 THEN RETURN 'wound tissue'; END IF;
    END IF;
  END IF;

  v := p -> 'medicines';
  IF v IS NOT NULL THEN
    IF public.app_home_care_jt(v) <> 'array' OR jsonb_array_length(v) > 30 THEN RETURN 'medicines'; END IF;
    FOR r IN SELECT jsonb_array_elements(v) LOOP
      IF public.app_home_care_jt(r) <> 'object' OR NOT public.app_home_care_str_ok(r -> 'name', 1, 120)
         OR coalesce(r ->> 'time', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
         OR public.app_home_care_jt(r -> 'given') <> 'boolean' OR NOT public.app_home_care_opt_str(r -> 'note', 200)
         OR NOT public.app_home_care_opt_str(r -> 'id', 40) THEN
        RETURN 'medicines';
      END IF;
      FOR k IN SELECT jsonb_object_keys(r) LOOP
        IF k NOT IN ('id', 'name', 'time', 'given', 'note', 'status', 'reason') THEN RETURN 'medicines'; END IF;
      END LOOP;
      -- Each dose given, refused or held; not given needs the reason.
      IF r ? 'status' THEN
        IF coalesce(r ->> 'status', '') NOT IN ('given', 'refused', 'held') THEN RETURN 'medicines'; END IF;
        IF (r ->> 'given')::boolean IS DISTINCT FROM (r ->> 'status' = 'given') THEN RETURN 'medicines'; END IF;
        IF r ->> 'status' <> 'given' AND NOT public.app_home_care_str_ok(r -> 'reason', 2, 200) THEN RETURN 'medicine reason'; END IF;
      END IF;
      IF NOT public.app_home_care_opt_str(r -> 'reason', 200) THEN RETURN 'medicines'; END IF;
    END LOOP;
  END IF;

  -- Every red-flag question of the link answered.
  IF public.app_home_care_jt(p -> 'redFlags') <> 'array' OR jsonb_array_length(p -> 'redFlags') > 60 THEN RETURN 'red flags'; END IF;
  FOR r IN SELECT jsonb_array_elements(coalesce(doc -> 'redFlags', '[]'::jsonb)) LOOP
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p -> 'redFlags') a
                    WHERE a ->> 'id' = r ->> 'id' AND jsonb_typeof(a -> 'present') = 'boolean') THEN
      RETURN 'red flags';
    END IF;
  END LOOP;

  IF NOT public.app_home_care_opt_str(p -> 'notes', 2000) THEN RETURN 'notes'; END IF;
  v := p -> 'handover';
  IF v IS NOT NULL AND (public.app_home_care_jt(v) <> 'object' OR NOT (public.app_home_care_opt_str(v -> 's', 600)
      AND public.app_home_care_opt_str(v -> 'b', 600) AND public.app_home_care_opt_str(v -> 'a', 600) AND public.app_home_care_opt_str(v -> 'r', 600))) THEN
    RETURN 'handover';
  END IF;
  v := p -> 'confirmation';
  IF public.app_home_care_jt(v) <> 'object' OR NOT public.app_home_care_str_ok(v -> 'name', 2, 120)
     OR NOT public.app_home_care_opt_str(v -> 'relationship', 60) THEN
    RETURN 'confirmation';
  END IF;
  IF v ? 'signature' THEN
    x := v -> 'signature';
    IF public.app_home_care_jt(x) <> 'object' OR coalesce(x ->> 'mime', '') <> 'image/png' OR public.app_home_care_jt(x -> 'data') <> 'string'
       OR length(x ->> 'data') < 200 OR length(x ->> 'data') > 150000 OR (x ->> 'data') !~ '^[A-Za-z0-9+/]+={0,2}$' THEN
      RETURN 'signature';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.app_home_care_visit_problem(public.home_care_visit_links, JSONB) FROM PUBLIC, anon, authenticated;

-- A photo on the member's own visit: up to 8 a visit (was 4), 40 a day.
CREATE OR REPLACE FUNCTION public.app_home_care_visit_photo_add(p_token TEXT, p_pin TEXT, p_photo JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l public.home_care_visit_links%ROWTYPE;
  v public.home_care_visits%ROWTYPE;
  c RECORD;
  v_err JSONB;
  v_problem TEXT;
  v_id TEXT;
  v_count INTEGER;
  v_today INTEGER;
  c_max_per_visit CONSTANT INTEGER := 8;
  c_max_per_day CONSTANT INTEGER := 40;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_home_care_client();
  SELECT * INTO l FROM public.home_care_visit_links WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  v_err := public.app_home_care_visit_gate(l, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;
  UPDATE public.home_care_visit_links SET failed_pin_attempts = 0, locked_until = NULL WHERE id = l.id;

  v_problem := public.app_home_care_visit_photo_problem(p_photo);
  IF v_problem IS NOT NULL THEN
    PERFORM public.app_home_care_visit_log(l.id, false, 'photo_bad_payload', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
  END IF;

  -- The member's own visit on this enrolment (any of their links).
  SELECT * INTO v FROM public.home_care_visits
   WHERE enrolment_id = l.enrolment_id AND member_key = l.member_key AND client_visit_id = p_photo ->> 'clientVisitId'
   ORDER BY created_at DESC
   LIMIT 1;
  IF NOT FOUND THEN
    PERFORM public.app_home_care_visit_log(l.id, false, 'photo_no_visit', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'no_visit');
  END IF;

  -- Re-sent after it already reached us: answer as before, change nothing.
  SELECT id INTO v_id FROM public.home_care_visit_photos WHERE visit_id = v.id AND client_photo_id = p_photo ->> 'clientPhotoId';
  IF FOUND THEN
    PERFORM public.app_home_care_visit_log(l.id, true, 'photo_resent', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', true, 'photo_id', v_id, 'already', true);
  END IF;

  IF v.created_at < now() - interval '8 days' THEN
    PERFORM public.app_home_care_visit_log(l.id, false, 'photo_too_late', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'too_late');
  END IF;
  SELECT count(*) INTO v_count FROM public.home_care_visit_photos WHERE visit_id = v.id;
  IF v_count >= c_max_per_visit THEN
    PERFORM public.app_home_care_visit_log(l.id, false, 'photo_too_many', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'too_many', 'max', c_max_per_visit);
  END IF;
  SELECT count(*) INTO v_today FROM public.home_care_visit_photos
   WHERE link_id = l.id AND (created_at AT TIME ZONE 'Africa/Lagos')::date = (now() AT TIME ZONE 'Africa/Lagos')::date;
  IF v_today >= c_max_per_day THEN
    PERFORM public.app_home_care_visit_log(l.id, false, 'photo_limit', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'limit');
  END IF;

  INSERT INTO public.home_care_visit_photos (visit_id, client_photo_id, client_visit_id, link_id, enrolment_id, patient_id, hospital_id,
                                             member_key, member_name, kind, caption, mime, data, bytes, width, height, taken_at, ip, user_agent)
  VALUES (v.id, p_photo ->> 'clientPhotoId', v.client_visit_id, l.id, v.enrolment_id, v.patient_id, v.hospital_id,
          v.member_key, v.member_name, p_photo ->> 'kind', nullif(btrim(coalesce(p_photo ->> 'caption', '')), ''), p_photo ->> 'mime',
          p_photo ->> 'data', octet_length(decode(p_photo ->> 'data', 'base64')),
          (p_photo ->> 'width')::numeric::integer, (p_photo ->> 'height')::numeric::integer,
          (p_photo ->> 'takenAt')::timestamptz, c.ip, c.user_agent)
  RETURNING id INTO v_id;
  PERFORM public.app_home_care_visit_log(l.id, true, 'photo', c.ip, c.user_agent);
  RETURN jsonb_build_object('ok', true, 'photo_id', v_id, 'count', v_count + 1);
END;
$$;
REVOKE ALL ON FUNCTION public.app_home_care_visit_photo_add(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_home_care_visit_photo_add(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;


-- ── 2. Caregiver chart links: one per person, and the feeding chart ─────────

-- The same person: the same phone (last 10 digits), or, with no phone on
-- either, the same name.
CREATE OR REPLACE FUNCTION public.app_home_care_same_person(a_phone TEXT, a_name TEXT, b_phone TEXT, b_name TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN length(regexp_replace(coalesce(a_phone, ''), '[^0-9]', '', 'g')) >= 7 AND length(regexp_replace(coalesce(b_phone, ''), '[^0-9]', '', 'g')) >= 7
      THEN right(regexp_replace(a_phone, '[^0-9]', '', 'g'), 10) = right(regexp_replace(b_phone, '[^0-9]', '', 'g'), 10)
    WHEN length(regexp_replace(coalesce(a_phone, ''), '[^0-9]', '', 'g')) < 7 AND length(regexp_replace(coalesce(b_phone, ''), '[^0-9]', '', 'g')) < 7
      THEN lower(btrim(coalesce(a_name, ''))) = lower(btrim(coalesce(b_name, '')))
    ELSE false
  END
$$;
-- Pure; called by the link guards, which run as the signed-in member.
REVOKE ALL ON FUNCTION public.app_home_care_same_person(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_home_care_same_person(TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

-- As 20261229100000, except: a new link replaces only the same person's
-- open link, and an enrolment has at most 10 open caregiver links.
CREATE OR REPLACE FUNCTION public.app_home_care_family_links_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me TEXT;
  v_open INTEGER;
BEGIN
  IF to_regprocedure('public.app_user_id()') IS NOT NULL THEN
    EXECUTE 'SELECT public.app_user_id()' INTO v_me;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
    NEW.updated_at := now();
    NEW.created_by := coalesce(v_me, NEW.created_by);
    IF NEW.expires_at IS NULL OR NEW.expires_at < now() + interval '1 day' THEN
      NEW.expires_at := now() + interval '30 days';
    ELSIF NEW.expires_at > now() + interval '120 days' THEN
      NEW.expires_at := now() + interval '120 days';
    END IF;
    NEW.revoked_at := NULL; NEW.revoked_by := NULL; NEW.revoked_reason := NULL;
    NEW.access_count := 0; NEW.last_accessed_at := NULL;
    NEW.failed_pin_attempts := 0; NEW.pin_failures_total := 0; NEW.locked_until := NULL;
    NEW.tick_count := 0; NEW.last_tick_at := NULL;
    IF NEW.snapshot_at IS NULL OR NEW.snapshot_at > now() + interval '10 minutes' THEN
      NEW.snapshot_at := now();
    END IF;
    UPDATE public.home_care_family_links
       SET revoked_at = now(), revoked_reason = 'replaced'
     WHERE enrolment_id = NEW.enrolment_id AND revoked_at IS NULL AND id <> NEW.id
       AND public.app_home_care_same_person(family_phone, family_name, NEW.family_phone, NEW.family_name);
    SELECT count(*) INTO v_open FROM public.home_care_family_links
     WHERE enrolment_id = NEW.enrolment_id AND revoked_at IS NULL AND expires_at > now() AND id <> NEW.id;
    IF v_open >= 10 THEN
      RAISE EXCEPTION 'family_link_limit: this patient already has 10 open caregiver links; withdraw one first' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  NEW.updated_at := now();
  IF OLD.revoked_at IS NOT NULL THEN
    NEW.revoked_at := OLD.revoked_at; NEW.revoked_by := OLD.revoked_by; NEW.revoked_reason := OLD.revoked_reason;
  ELSIF NEW.revoked_at IS NOT NULL THEN
    NEW.revoked_at := now();
    NEW.revoked_by := coalesce(v_me, NEW.revoked_by);
    NEW.revoked_reason := coalesce(NEW.revoked_reason, 'revoked');
  END IF;
  NEW.token_hash := OLD.token_hash; NEW.pin_hash := OLD.pin_hash; NEW.pin_salt := OLD.pin_salt;
  NEW.enrolment_id := OLD.enrolment_id; NEW.patient_id := OLD.patient_id;
  NEW.created_at := OLD.created_at; NEW.created_by := OLD.created_by; NEW.expires_at := OLD.expires_at;
  NEW.snapshot := OLD.snapshot; NEW.snapshot_at := OLD.snapshot_at; NEW.content_hash := OLD.content_hash;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.app_home_care_family_links_guard() FROM PUBLIC;

-- A tick payload's problem, or NULL (the same rules as
-- src/domains/home-care/family/familyLogic.ts familyTickProblem).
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
      RETURN 'details';
    END LOOP;
  END IF;
  -- A feeding entry says what it was: a meal needs how much was eaten, a tube feed or drink its ml.
  IF task ->> 'kind' = 'feeding' THEN
    IF d IS NULL OR d = 'null'::jsonb OR v_feed IS NULL THEN RETURN 'details'; END IF;
    IF v_feed = 'meal' AND NOT d ? 'eaten' THEN RETURN 'details'; END IF;
    IF v_feed IN ('tube', 'drink') AND NOT d ? 'ml' THEN RETURN 'details'; END IF;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.app_home_care_family_problem(public.home_care_family_links, JSONB) FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.home_care_family_links IS 'A caregiver''s home-care task link (one per person, at most 10 open per enrolment): PIN required, many ticks, up to 120 days. Opened by anon only through app_home_care_family_open() / app_home_care_family_tick(); see supabase/migrations/20261229100000_home_care_family_link.sql and 20261230100000_home_care_role_links.sql.';
COMMENT ON TABLE public.home_care_family_ticks IS 'Care tasks the caregivers ticked off (turning, diaper care, feeding, mouth care...): when, who, details; the turning and feeding charts.';


-- ── 3. Lab links ────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.home_care_lab_links (
  id                   TEXT PRIMARY KEY,
  token_hash           TEXT NOT NULL,
  pin_hash             TEXT NOT NULL,
  pin_salt             TEXT NOT NULL,
  enrolment_id         TEXT NOT NULL,
  patient_id           TEXT NOT NULL,
  hospital_id          TEXT,
  member_key           TEXT,                          -- the team member's id when the lab person is on the team
  lab_name             TEXT NOT NULL,
  lab_phone            TEXT,
  patient_name         TEXT,
  created_by           TEXT NOT NULL,
  created_by_name      TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at           TIMESTAMPTZ NOT NULL,
  revoked_at           TIMESTAMPTZ,
  revoked_by           TEXT,
  revoked_reason       TEXT,                          -- 'revoked' | 'replaced' | 'pin_failures'
  snapshot             JSONB NOT NULL,
  snapshot_at          TIMESTAMPTZ,
  content_hash         TEXT NOT NULL,
  access_count         INTEGER NOT NULL DEFAULT 0,
  last_accessed_at     TIMESTAMPTZ,
  failed_pin_attempts  INTEGER NOT NULL DEFAULT 0,
  pin_failures_total   INTEGER NOT NULL DEFAULT 0,
  locked_until         TIMESTAMPTZ,
  entry_count          INTEGER NOT NULL DEFAULT 0,
  last_entry_at        TIMESTAMPTZ,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT home_care_lab_links_token_hash_key UNIQUE (token_hash),
  CONSTRAINT home_care_lab_links_token_hash_chk CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT home_care_lab_links_pin_chk CHECK (pin_hash ~ '^[0-9a-f]{64}$' AND pin_salt ~ '^[0-9a-f]{16,64}$'),
  CONSTRAINT home_care_lab_links_hash_chk CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT home_care_lab_links_name_chk CHECK (length(btrim(lab_name)) BETWEEN 1 AND 120),
  CONSTRAINT home_care_lab_links_expiry_chk CHECK (expires_at > created_at),
  CONSTRAINT home_care_lab_links_snapshot_chk CHECK (jsonb_typeof(snapshot) = 'object' AND octet_length(snapshot::text) <= 50000),
  CONSTRAINT home_care_lab_links_counts_chk CHECK (access_count >= 0 AND failed_pin_attempts >= 0 AND pin_failures_total >= 0 AND entry_count >= 0)
);
CREATE INDEX IF NOT EXISTS idx_home_care_lab_links_enrolment ON public.home_care_lab_links (enrolment_id, created_at);
CREATE INDEX IF NOT EXISTS idx_home_care_lab_links_patient ON public.home_care_lab_links (patient_id);

CREATE TABLE IF NOT EXISTS public.home_care_lab_link_log (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  link_id     TEXT NOT NULL REFERENCES public.home_care_lab_links (id) ON DELETE CASCADE,
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  ok          BOOLEAN NOT NULL,
  reason      TEXT NOT NULL,                          -- opened | collected | results | resent | wrong_pin | pin_required | locked | expired | revoked | limit | bad_payload
  ip          TEXT,
  user_agent  TEXT
);
CREATE INDEX IF NOT EXISTS idx_home_care_lab_link_log_link ON public.home_care_lab_link_log (link_id, at);

-- Every entry made on a lab link, as sent: never changed (the record of who
-- entered what, even after staff edit the request).
CREATE TABLE IF NOT EXISTS public.home_care_lab_entries (
  id                  TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  client_entry_id     TEXT NOT NULL,
  link_id             TEXT NOT NULL REFERENCES public.home_care_lab_links (id) ON DELETE RESTRICT,
  enrolment_id        TEXT NOT NULL,
  patient_id          TEXT NOT NULL,
  hospital_id         TEXT,
  request_id          TEXT NOT NULL,
  action              TEXT NOT NULL,                  -- 'collected' | 'results'
  done_at             TIMESTAMPTZ NOT NULL,           -- the phone's time, corrected by the server clock
  device_done_at      TIMESTAMPTZ,
  clock_skew_seconds  INTEGER,
  done_by_name        TEXT NOT NULL,
  location            JSONB,
  results             JSONB,
  note                TEXT,
  flags               TEXT[] NOT NULL DEFAULT '{}',
  ip                  TEXT,
  user_agent          TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT home_care_lab_entries_client_key UNIQUE (link_id, client_entry_id),
  CONSTRAINT home_care_lab_entries_action_chk CHECK (action IN ('collected', 'results')),
  CONSTRAINT home_care_lab_entries_size_chk CHECK (octet_length(coalesce(results, '[]'::jsonb)::text) + octet_length(coalesce(note, '')) <= 12000)
);
CREATE INDEX IF NOT EXISTS idx_home_care_lab_entries_enrolment ON public.home_care_lab_entries (enrolment_id, done_at);
CREATE INDEX IF NOT EXISTS idx_home_care_lab_entries_patient ON public.home_care_lab_entries (patient_id);
CREATE INDEX IF NOT EXISTS idx_home_care_lab_entries_request ON public.home_care_lab_entries (request_id);
CREATE INDEX IF NOT EXISTS idx_home_care_lab_entries_updated ON public.home_care_lab_entries (updated_at);

-- Lab links: credited to the signed-in member, start clean, expiry clamped
-- (1 day .. 120 days); a new link replaces the same lab person's open link
-- (the same team member, else the same phone or name), at most 6 open per
-- enrolment; once revoked it stays revoked; the snapshot never changes.
CREATE OR REPLACE FUNCTION public.app_home_care_lab_links_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me TEXT;
  v_open INTEGER;
BEGIN
  IF to_regprocedure('public.app_user_id()') IS NOT NULL THEN
    EXECUTE 'SELECT public.app_user_id()' INTO v_me;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
    NEW.updated_at := now();
    NEW.created_by := coalesce(v_me, NEW.created_by);
    IF NEW.expires_at IS NULL OR NEW.expires_at < now() + interval '1 day' THEN
      NEW.expires_at := now() + interval '30 days';
    ELSIF NEW.expires_at > now() + interval '120 days' THEN
      NEW.expires_at := now() + interval '120 days';
    END IF;
    NEW.revoked_at := NULL; NEW.revoked_by := NULL; NEW.revoked_reason := NULL;
    NEW.access_count := 0; NEW.last_accessed_at := NULL;
    NEW.failed_pin_attempts := 0; NEW.pin_failures_total := 0; NEW.locked_until := NULL;
    NEW.entry_count := 0; NEW.last_entry_at := NULL;
    IF NEW.snapshot_at IS NULL OR NEW.snapshot_at > now() + interval '10 minutes' THEN
      NEW.snapshot_at := now();
    END IF;
    UPDATE public.home_care_lab_links
       SET revoked_at = now(), revoked_reason = 'replaced'
     WHERE enrolment_id = NEW.enrolment_id AND revoked_at IS NULL AND id <> NEW.id
       AND CASE WHEN member_key IS NOT NULL AND NEW.member_key IS NOT NULL THEN member_key = NEW.member_key
                ELSE public.app_home_care_same_person(lab_phone, lab_name, NEW.lab_phone, NEW.lab_name) END;
    SELECT count(*) INTO v_open FROM public.home_care_lab_links
     WHERE enrolment_id = NEW.enrolment_id AND revoked_at IS NULL AND expires_at > now() AND id <> NEW.id;
    IF v_open >= 6 THEN
      RAISE EXCEPTION 'lab_link_limit: this patient already has 6 open lab links; withdraw one first' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  NEW.updated_at := now();
  IF OLD.revoked_at IS NOT NULL THEN
    NEW.revoked_at := OLD.revoked_at; NEW.revoked_by := OLD.revoked_by; NEW.revoked_reason := OLD.revoked_reason;
  ELSIF NEW.revoked_at IS NOT NULL THEN
    NEW.revoked_at := now();
    NEW.revoked_by := coalesce(v_me, NEW.revoked_by);
    NEW.revoked_reason := coalesce(NEW.revoked_reason, 'revoked');
  END IF;
  NEW.token_hash := OLD.token_hash; NEW.pin_hash := OLD.pin_hash; NEW.pin_salt := OLD.pin_salt;
  NEW.enrolment_id := OLD.enrolment_id; NEW.patient_id := OLD.patient_id; NEW.member_key := OLD.member_key;
  NEW.lab_name := OLD.lab_name; NEW.lab_phone := OLD.lab_phone;
  NEW.created_at := OLD.created_at; NEW.created_by := OLD.created_by; NEW.expires_at := OLD.expires_at;
  NEW.snapshot := OLD.snapshot; NEW.snapshot_at := OLD.snapshot_at; NEW.content_hash := OLD.content_hash;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS app_home_care_lab_links_guard ON public.home_care_lab_links;
CREATE TRIGGER app_home_care_lab_links_guard
  BEFORE INSERT OR UPDATE ON public.home_care_lab_links
  FOR EACH ROW EXECUTE FUNCTION public.app_home_care_lab_links_guard();

REVOKE ALL ON public.home_care_lab_links FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.home_care_lab_link_log FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.home_care_lab_entries FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.home_care_lab_links, public.home_care_lab_link_log, public.home_care_lab_entries TO service_role;

-- Never readable from the API: token_hash, pin_hash, pin_salt, the snapshot.
GRANT SELECT (id, enrolment_id, patient_id, hospital_id, member_key, lab_name, lab_phone, patient_name, created_by, created_by_name,
              created_at, expires_at, revoked_at, revoked_by, revoked_reason, snapshot_at, content_hash, access_count,
              last_accessed_at, pin_failures_total, locked_until, entry_count, last_entry_at, updated_at)
  ON public.home_care_lab_links TO authenticated;
GRANT INSERT (id, token_hash, pin_hash, pin_salt, enrolment_id, patient_id, hospital_id, member_key, lab_name, lab_phone,
              patient_name, created_by, created_by_name, expires_at, snapshot, snapshot_at, content_hash)
  ON public.home_care_lab_links TO authenticated;
GRANT UPDATE (revoked_at, revoked_by, revoked_reason) ON public.home_care_lab_links TO authenticated;
GRANT SELECT ON public.home_care_lab_link_log TO authenticated;
GRANT SELECT (id, client_entry_id, link_id, enrolment_id, patient_id, hospital_id, request_id, action, done_at, device_done_at,
              clock_skew_seconds, done_by_name, location, results, note, flags, created_at, updated_at)
  ON public.home_care_lab_entries TO authenticated;

DO $$
DECLARE
  scoped BOOLEAN := false;
  expr TEXT := 'public.app_can_access_patient(patient_id::text, hospital_id::text)';
  log_child TEXT := 'public.is_app_member() AND EXISTS (SELECT 1 FROM public.home_care_lab_links l WHERE l.id = link_id)';
  t TEXT;
BEGIN
  IF to_regclass('app_private.access_policy_state') IS NOT NULL
     AND to_regprocedure('public.app_can_access_patient(text,text)') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM app_private.access_policy_state WHERE hospital_scoped IS TRUE)'
      INTO scoped;
  END IF;

  FOREACH t IN ARRAY ARRAY['home_care_lab_links', 'home_care_lab_entries'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS app_members_all ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS app_scoped_all ON public.%I', t);
    IF scoped THEN
      EXECUTE format('CREATE POLICY app_scoped_all ON public.%I FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', t, expr, expr);
    ELSE
      EXECUTE format('CREATE POLICY app_members_all ON public.%I FOR ALL TO authenticated '
                     'USING (public.is_app_member()) WITH CHECK (public.is_app_member())', t);
    END IF;
  END LOOP;

  EXECUTE 'ALTER TABLE public.home_care_lab_link_log ENABLE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS app_members_all ON public.home_care_lab_link_log';
  EXECUTE 'DROP POLICY IF EXISTS app_scoped_all ON public.home_care_lab_link_log';
  IF scoped THEN
    EXECUTE format('CREATE POLICY app_scoped_all ON public.home_care_lab_link_log FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', log_child, log_child);
  ELSE
    EXECUTE 'CREATE POLICY app_members_all ON public.home_care_lab_link_log FOR ALL TO authenticated '
            'USING (public.is_app_member()) WITH CHECK (public.is_app_member())';
  END IF;

  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('home_care_lab_links',    'patient', 'patient_id', 'hospital_id', NULL,      NULL),
        ('home_care_lab_link_log', 'parent',  NULL,         NULL,          'link_id', 'home_care_lab_links'),
        ('home_care_lab_entries',  'patient', 'patient_id', 'hospital_id', NULL,      NULL)
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- Part of the clinical record: nothing here is deleted by a client; only the
-- SECURITY DEFINER functions write entries and the log.
DROP POLICY IF EXISTS app_home_care_lab_links_no_delete ON public.home_care_lab_links;
CREATE POLICY app_home_care_lab_links_no_delete ON public.home_care_lab_links AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_home_care_lab_entries_no_insert ON public.home_care_lab_entries;
CREATE POLICY app_home_care_lab_entries_no_insert ON public.home_care_lab_entries AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (false);
DROP POLICY IF EXISTS app_home_care_lab_entries_no_update ON public.home_care_lab_entries;
CREATE POLICY app_home_care_lab_entries_no_update ON public.home_care_lab_entries AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_home_care_lab_entries_no_delete ON public.home_care_lab_entries;
CREATE POLICY app_home_care_lab_entries_no_delete ON public.home_care_lab_entries AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_home_care_lab_log_no_insert ON public.home_care_lab_link_log;
CREATE POLICY app_home_care_lab_log_no_insert ON public.home_care_lab_link_log AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (false);
DROP POLICY IF EXISTS app_home_care_lab_log_no_update ON public.home_care_lab_link_log;
CREATE POLICY app_home_care_lab_log_no_update ON public.home_care_lab_link_log AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_home_care_lab_log_no_delete ON public.home_care_lab_link_log;
CREATE POLICY app_home_care_lab_log_no_delete ON public.home_care_lab_link_log AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

-- ── Internal helpers (not callable by anon or members) ──────────────────────

CREATE OR REPLACE FUNCTION public.app_home_care_lab_log(p_link TEXT, p_ok BOOLEAN, p_reason TEXT, p_ip TEXT, p_ua TEXT)
RETURNS VOID
LANGUAGE sql
VOLATILE
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.home_care_lab_link_log (link_id, ok, reason, ip, user_agent) VALUES (p_link, p_ok, p_reason, p_ip, p_ua);
$$;

-- Check the link and the PIN of an already locked (FOR UPDATE) link row.
-- NULL = the PIN is right.
CREATE OR REPLACE FUNCTION public.app_home_care_lab_gate(l public.home_care_lab_links, p_pin TEXT, p_ip TEXT, p_ua TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_fail INTEGER;
  v_total INTEGER;
  c_max_consecutive CONSTANT INTEGER := 5;
  c_lock CONSTANT INTERVAL := interval '15 minutes';
  c_max_total CONSTANT INTEGER := 15;
BEGIN
  IF l.revoked_at IS NOT NULL OR l.expires_at <= now() THEN
    PERFORM public.app_home_care_lab_log(l.id, false, CASE WHEN l.revoked_at IS NOT NULL THEN 'revoked' ELSE 'expired' END, p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  IF l.locked_until IS NOT NULL AND l.locked_until > now() THEN
    PERFORM public.app_home_care_lab_log(l.id, false, 'locked', p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'locked', 'locked_until', l.locked_until);
  END IF;
  IF p_pin IS NULL OR btrim(p_pin) = '' THEN
    PERFORM public.app_home_care_lab_log(l.id, false, 'pin_required', p_ip, p_ua);
    RETURN jsonb_build_object('ok', false, 'error', 'pin_required');
  END IF;
  IF btrim(p_pin) ~ '^[0-9]{4}$'
     AND encode(sha256(convert_to(l.pin_salt || ':' || btrim(p_pin), 'UTF8')), 'hex') = l.pin_hash THEN
    RETURN NULL;
  END IF;
  v_fail := l.failed_pin_attempts + 1;
  v_total := l.pin_failures_total + 1;
  PERFORM public.app_home_care_lab_log(l.id, false, 'wrong_pin', p_ip, p_ua);
  IF v_total >= c_max_total THEN
    UPDATE public.home_care_lab_links
       SET failed_pin_attempts = 0, pin_failures_total = v_total, locked_until = NULL, revoked_at = now(), revoked_reason = 'pin_failures'
     WHERE id = l.id;
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  ELSIF v_fail >= c_max_consecutive THEN
    UPDATE public.home_care_lab_links
       SET failed_pin_attempts = 0, pin_failures_total = v_total, locked_until = now() + c_lock
     WHERE id = l.id;
    RETURN jsonb_build_object('ok', false, 'error', 'locked', 'locked_until', now() + c_lock);
  END IF;
  UPDATE public.home_care_lab_links SET failed_pin_attempts = v_fail, pin_failures_total = v_total WHERE id = l.id;
  RETURN jsonb_build_object('ok', false, 'error', 'wrong_pin', 'attempts_left', c_max_consecutive - v_fail);
END;
$$;

-- Is this lab request one of the link's patient's home-care requests?
CREATE OR REPLACE FUNCTION public.app_home_care_lab_request_ok(l public.home_care_lab_links, p_request_id TEXT, p_patient_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT p_request_id IS NOT NULL AND p_patient_id = l.patient_id
     AND left(p_request_id, length('hclab-' || l.enrolment_id || '-')) = 'hclab-' || l.enrolment_id || '-'
$$;

-- The patient's home-care lab requests of the last 60 days, as the lab link
-- shows them (no clinical notes: the tests, the specimen, the status).
CREATE OR REPLACE FUNCTION public.app_home_care_lab_requests(l public.home_care_lab_links)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(x ORDER BY x ->> 'id' DESC), '[]'::jsonb) FROM (
    SELECT jsonb_build_object(
             'id', r.id, 'status', r.status, 'requested_at', r.requested_at, 'collected_at', r.collected_at,
             'completed_at', r.completed_at, 'updated_at', r.updated_at,
             'tests', coalesce((
               SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                        'id', t ->> 'id', 'name', t ->> 'name', 'specimen', t ->> 'specimen', 'unit', t ->> 'unit',
                        'referenceRange', t ->> 'referenceRange', 'result', t ->> 'result', 'notes', t ->> 'notes',
                        'isAbnormal', CASE WHEN jsonb_typeof(t -> 'isAbnormal') = 'boolean' THEN t -> 'isAbnormal' END,
                        'enteredOnLabLink', CASE WHEN jsonb_typeof(t -> 'enteredOnLabLink') = 'boolean' THEN t -> 'enteredOnLabLink' END,
                        'uploadedByName', t ->> 'uploadedByName')) ORDER BY n)
                 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.tests) = 'array' THEN r.tests ELSE '[]'::jsonb END) WITH ORDINALITY AS a(t, n)), '[]'::jsonb)
           ) AS x
      FROM public.lab_requests r
     WHERE public.app_home_care_lab_request_ok(l, r.id, r.patient_id)
       AND coalesce(r.status, 'pending') <> 'cancelled'
       AND coalesce(r.requested_at, r.created_at, now()) > now() - interval '60 days'
     ORDER BY r.id DESC
     LIMIT 60) q
$$;

-- The entries of the last 14 days on this enrolment (any lab link), newest first.
CREATE OR REPLACE FUNCTION public.app_home_care_lab_recent(l public.home_care_lab_links)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(x ORDER BY x ->> 'done_at' DESC), '[]'::jsonb) FROM (
    SELECT jsonb_build_object('id', e.id, 'client_entry_id', e.client_entry_id, 'request_id', e.request_id, 'action', e.action,
                              'done_at', e.done_at, 'done_by_name', e.done_by_name, 'note', e.note) AS x
      FROM public.home_care_lab_entries e
     WHERE e.enrolment_id = l.enrolment_id AND e.done_at > now() - interval '14 days'
     ORDER BY e.done_at DESC
     LIMIT 200) q
$$;

-- An entry payload's problem, or NULL (the same rules as
-- src/domains/home-care/labs/labLinkLogic.ts labEntryProblem). Checks the
-- request's own tests for results.
CREATE OR REPLACE FUNCTION public.app_home_care_lab_problem(p JSONB, p_tests JSONB)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  k TEXT;
  r JSONB;
  v_ids TEXT[] := '{}';
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN RETURN 'payload'; END IF;
  IF octet_length(p::text) > 12000 THEN RETURN 'too large'; END IF;
  FOR k IN SELECT jsonb_object_keys(p) LOOP
    IF k NOT IN ('v', 'kind', 'clientEntryId', 'requestId', 'action', 'doneAt', 'deviceSubmittedAt', 'doneBy', 'location', 'results', 'note') THEN
      RETURN 'unknown field';
    END IF;
  END LOOP;
  IF p -> 'v' IS DISTINCT FROM '1'::jsonb OR p ->> 'kind' IS DISTINCT FROM 'lab_entry' THEN RETURN 'version'; END IF;
  IF coalesce(p ->> 'clientEntryId', '') !~ '^[A-Za-z0-9_-]{8,80}$' THEN RETURN 'clientEntryId'; END IF;
  IF coalesce(p ->> 'action', '') NOT IN ('collected', 'results') THEN RETURN 'action'; END IF;
  BEGIN
    IF (p ->> 'doneAt')::timestamptz IS NULL OR (p ->> 'deviceSubmittedAt')::timestamptz IS NULL THEN RETURN 'time'; END IF;
  EXCEPTION WHEN OTHERS THEN
    RETURN 'time';
  END;
  IF (p ->> 'doneAt')::timestamptz > (p ->> 'deviceSubmittedAt')::timestamptz + interval '5 minutes' THEN RETURN 'time'; END IF;
  IF jsonb_typeof(p -> 'doneBy') IS DISTINCT FROM 'string' OR length(btrim(p ->> 'doneBy')) NOT BETWEEN 1 AND 120 THEN RETURN 'doneBy'; END IF;
  IF p ? 'note' AND p -> 'note' <> 'null'::jsonb AND (jsonb_typeof(p -> 'note') <> 'string' OR length(p ->> 'note') > 500) THEN RETURN 'note'; END IF;
  IF p ? 'location' AND NOT public.app_home_care_visit_loc_ok(p -> 'location') THEN RETURN 'location'; END IF;
  IF p ->> 'action' = 'collected' THEN
    IF p ? 'results' THEN RETURN 'results'; END IF;
    RETURN NULL;
  END IF;
  -- Results: 1 to 30, each a test of this request, once.
  IF jsonb_typeof(p -> 'results') IS DISTINCT FROM 'array' OR jsonb_array_length(p -> 'results') NOT BETWEEN 1 AND 30 THEN RETURN 'results'; END IF;
  FOR r IN SELECT jsonb_array_elements(p -> 'results') LOOP
    IF jsonb_typeof(r) <> 'object' THEN RETURN 'results'; END IF;
    FOR k IN SELECT jsonb_object_keys(r) LOOP
      IF k NOT IN ('testId', 'result', 'isAbnormal', 'notes') THEN RETURN 'results'; END IF;
    END LOOP;
    IF jsonb_typeof(r -> 'testId') IS DISTINCT FROM 'string' OR (r ->> 'testId') = ANY (v_ids) THEN RETURN 'results'; END IF;
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_tests) = 'array' THEN p_tests ELSE '[]'::jsonb END) t
                    WHERE t ->> 'id' = r ->> 'testId') THEN
      RETURN 'test';
    END IF;
    v_ids := array_append(v_ids, r ->> 'testId');
    IF jsonb_typeof(r -> 'result') IS DISTINCT FROM 'string' OR length(btrim(r ->> 'result')) NOT BETWEEN 1 AND 60 THEN RETURN 'result'; END IF;
    IF r ? 'isAbnormal' AND jsonb_typeof(r -> 'isAbnormal') <> 'boolean' THEN RETURN 'results'; END IF;
    IF r ? 'notes' AND (jsonb_typeof(r -> 'notes') <> 'string' OR length(r ->> 'notes') > 200) THEN RETURN 'results'; END IF;
  END LOOP;
  RETURN NULL;
END;
$$;

-- ── The three functions an anonymous lab person may call ────────────────────
-- Unknown, expired and revoked links all answer the same way.

CREATE OR REPLACE FUNCTION public.app_home_care_lab_link_status(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l public.home_care_lab_links%ROWTYPE;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', true);
  END IF;
  SELECT * INTO l FROM public.home_care_lab_links WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  IF NOT FOUND OR l.revoked_at IS NOT NULL OR l.expires_at <= now() THEN
    RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', true);
  END IF;
  RETURN jsonb_build_object('needs_pin', true, 'expired_or_invalid', false);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_home_care_lab_open(p_token TEXT, p_pin TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l public.home_care_lab_links%ROWTYPE;
  c RECORD;
  v_err JSONB;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_home_care_client();
  SELECT * INTO l FROM public.home_care_lab_links WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  v_err := public.app_home_care_lab_gate(l, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;

  UPDATE public.home_care_lab_links
     SET access_count = access_count + 1, last_accessed_at = now(), failed_pin_attempts = 0, locked_until = NULL
   WHERE id = l.id;
  PERFORM public.app_home_care_lab_log(l.id, true, 'opened', c.ip, c.user_agent);
  RETURN jsonb_build_object(
    'ok', true,
    'link', jsonb_build_object('lab_name', l.lab_name, 'shared_by', l.created_by_name, 'created_at', l.created_at,
                               'expires_at', l.expires_at, 'content_hash', l.content_hash, 'server_now', now(), 'daily_limit', 60),
    'snapshot', l.snapshot,
    'requests', public.app_home_care_lab_requests(l),
    'entries', public.app_home_care_lab_recent(l));
END;
$$;

-- "Sample collected" or the results of one request. The results are written
-- into the request's tests (a result staff entered is never overwritten here;
-- one entered on a lab link may be corrected on a lab link).
CREATE OR REPLACE FUNCTION public.app_home_care_lab_entry(p_token TEXT, p_pin TEXT, p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l public.home_care_lab_links%ROWTYPE;
  q public.lab_requests%ROWTYPE;
  ex public.home_care_lab_entries%ROWTYPE;
  c RECORD;
  v_err JSONB;
  v_problem TEXT;
  v_now TIMESTAMPTZ := now();
  v_today INTEGER;
  c_max_per_day CONSTANT INTEGER := 60;
  v_skew INTEGER;
  v_done TIMESTAMPTZ;
  v_flags TEXT[] := '{}';
  v_id TEXT;
  v_tests JSONB;
  v_by TEXT;
  v_all BOOLEAN;
  v_status TEXT;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_home_care_client();
  SELECT * INTO l FROM public.home_care_lab_links WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  v_err := public.app_home_care_lab_gate(l, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;
  UPDATE public.home_care_lab_links SET failed_pin_attempts = 0, locked_until = NULL WHERE id = l.id;

  -- Re-sent after it already reached us: answer as before, change nothing.
  IF p_payload IS NOT NULL AND jsonb_typeof(p_payload) = 'object' THEN
    SELECT * INTO ex FROM public.home_care_lab_entries WHERE link_id = l.id AND client_entry_id = p_payload ->> 'clientEntryId';
    IF FOUND THEN
      PERFORM public.app_home_care_lab_log(l.id, true, 'resent', c.ip, c.user_agent);
      RETURN jsonb_build_object('ok', true, 'entry_id', ex.id, 'already', true, 'done_at', ex.done_at, 'flags', to_jsonb(ex.flags));
    END IF;
  END IF;

  SELECT * INTO q FROM public.lab_requests WHERE id = p_payload ->> 'requestId' FOR UPDATE;
  IF NOT FOUND OR NOT public.app_home_care_lab_request_ok(l, q.id, q.patient_id) THEN
    PERFORM public.app_home_care_lab_log(l.id, false, 'bad_payload', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'request');
  END IF;
  v_problem := public.app_home_care_lab_problem(p_payload, q.tests);
  IF v_problem IS NOT NULL THEN
    PERFORM public.app_home_care_lab_log(l.id, false, 'bad_payload', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
  END IF;
  IF coalesce(q.status, 'pending') = 'cancelled' THEN
    PERFORM public.app_home_care_lab_log(l.id, false, 'bad_payload', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'cancelled');
  END IF;

  SELECT count(*) INTO v_today FROM public.home_care_lab_entries
   WHERE link_id = l.id AND (created_at AT TIME ZONE 'Africa/Lagos')::date = (v_now AT TIME ZONE 'Africa/Lagos')::date;
  IF v_today >= c_max_per_day THEN
    PERFORM public.app_home_care_lab_log(l.id, false, 'limit', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'limit');
  END IF;

  -- The phone's time, corrected by how far its clock is from the server's.
  v_skew := round(extract(epoch FROM (v_now - (p_payload ->> 'deviceSubmittedAt')::timestamptz)))::integer;
  v_done := (p_payload ->> 'doneAt')::timestamptz + make_interval(secs => v_skew);
  IF v_done > v_now THEN v_done := v_now; END IF;
  IF v_done < v_now - interval '72 hours' THEN
    PERFORM public.app_home_care_lab_log(l.id, false, 'bad_payload', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'too old');
  END IF;
  IF abs(v_skew) > 600 THEN v_flags := array_append(v_flags, 'clock'); END IF;
  IF v_now - v_done > interval '6 hours' THEN v_flags := array_append(v_flags, 'late_entry'); END IF;
  v_by := btrim(p_payload ->> 'doneBy');

  IF p_payload ->> 'action' = 'collected' THEN
    UPDATE public.lab_requests
       SET status = CASE WHEN coalesce(status, 'pending') = 'pending' THEN 'collected' ELSE status END,
           collected_at = CASE WHEN coalesce(status, 'pending') IN ('pending', 'collected') THEN v_done ELSE coalesce(collected_at, v_done) END,
           updated_at = v_now
     WHERE id = q.id;
  ELSE
    -- A result staff entered (not on a lab link) is never overwritten here.
    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_payload -> 'results') r
        JOIN jsonb_array_elements(q.tests) t ON t ->> 'id' = r ->> 'testId'
       WHERE coalesce(btrim(t ->> 'result'), '') <> '' AND coalesce((t ->> 'enteredOnLabLink')::boolean, false) IS NOT TRUE) THEN
      PERFORM public.app_home_care_lab_log(l.id, false, 'bad_payload', c.ip, c.user_agent);
      RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'resulted');
    END IF;
    SELECT jsonb_agg(
             CASE WHEN r IS NULL THEN t
                  ELSE (t - 'isAbnormal' - 'notes') || jsonb_strip_nulls(jsonb_build_object(
                         'result', btrim(r ->> 'result'),
                         'isAbnormal', coalesce(r -> 'isAbnormal', 'false'::jsonb),
                         'notes', coalesce(nullif(btrim(coalesce(r ->> 'notes', '')), ''), t ->> 'notes'),
                         'uploadedBy', 'lab-link:' || l.id,
                         'uploadedByName', v_by || ' (lab link)',
                         'uploadedAt', to_jsonb(v_now),
                         'enteredOnLabLink', true)) END
             ORDER BY n)
      INTO v_tests
      FROM jsonb_array_elements(q.tests) WITH ORDINALITY AS a(t, n)
      LEFT JOIN LATERAL (SELECT x AS r FROM jsonb_array_elements(p_payload -> 'results') x WHERE x ->> 'testId' = t ->> 'id' LIMIT 1) m ON true;
    SELECT bool_and(coalesce(btrim(t ->> 'result'), '') <> '') INTO v_all FROM jsonb_array_elements(v_tests) t;
    v_status := CASE WHEN v_all THEN 'completed' ELSE 'processing' END;
    UPDATE public.lab_requests
       SET tests = v_tests,
           status = v_status,
           collected_at = coalesce(collected_at, v_done),
           completed_at = CASE WHEN v_all THEN v_now ELSE completed_at END,
           updated_at = v_now
     WHERE id = q.id;
  END IF;

  INSERT INTO public.home_care_lab_entries (client_entry_id, link_id, enrolment_id, patient_id, hospital_id, request_id, action,
                                            done_at, device_done_at, clock_skew_seconds, done_by_name, location, results, note, flags, ip, user_agent)
  VALUES (p_payload ->> 'clientEntryId', l.id, l.enrolment_id, l.patient_id, l.hospital_id, q.id, p_payload ->> 'action',
          v_done, (p_payload ->> 'doneAt')::timestamptz, v_skew, v_by,
          CASE WHEN p_payload -> 'location' = 'null'::jsonb THEN NULL ELSE p_payload -> 'location' END,
          CASE WHEN p_payload -> 'results' = 'null'::jsonb THEN NULL ELSE p_payload -> 'results' END,
          nullif(btrim(coalesce(p_payload ->> 'note', '')), ''), v_flags, c.ip, c.user_agent)
  RETURNING id INTO v_id;

  UPDATE public.home_care_lab_links
     SET entry_count = entry_count + 1, last_entry_at = v_now
   WHERE id = l.id;
  PERFORM public.app_home_care_lab_log(l.id, true, p_payload ->> 'action', c.ip, c.user_agent);
  RETURN jsonb_build_object('ok', true, 'entry_id', v_id, 'done_at', v_done, 'flags', to_jsonb(v_flags),
                            'status', (SELECT status FROM public.lab_requests WHERE id = q.id));
END;
$$;

REVOKE ALL ON FUNCTION public.app_home_care_lab_links_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_lab_log(TEXT, BOOLEAN, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_lab_gate(public.home_care_lab_links, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_lab_request_ok(public.home_care_lab_links, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_lab_requests(public.home_care_lab_links) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_lab_recent(public.home_care_lab_links) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_lab_problem(JSONB, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_lab_link_status(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_lab_open(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_lab_entry(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_home_care_lab_link_status(TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_home_care_lab_open(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_home_care_lab_entry(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;

COMMENT ON TABLE public.home_care_lab_links IS 'A lab team member''s link for one home-care patient: PIN required, sample collected and results, up to 120 days. Opened by anon only through app_home_care_lab_open() / app_home_care_lab_entry(); see supabase/migrations/20261230100000_home_care_role_links.sql.';
COMMENT ON TABLE public.home_care_lab_entries IS 'Every entry made on a home-care lab link (sample collected, results), as sent; the results are also written into lab_requests.tests.';

NOTIFY pgrst, 'reload schema';
