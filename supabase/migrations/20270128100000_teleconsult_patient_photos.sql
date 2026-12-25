-- Teleconsultation: photos the patient sends before the video visit.
--
-- On the private visit page (link + PIN) the patient, or family, can send up
-- to 10 photos of the wound or the problem, while the booking is confirmed
-- and paid (or free) and the call has not ended (until 2 hours after the
-- booked end at the latest). The page shrinks each photo first to the
-- photo-series size (long edge 1280 px, about 200 KB); the server refuses
-- anything over 250,000 bytes or 1280 px. One tick agrees for each send; the
-- consent version is saved with every photo.
--
-- Where they go:
--   * They are kept with the booking (teleconsult_patient_photos).
--   * As soon as the booking is linked to a patient record (or straight away,
--     if it already is) each photo is copied into that record as a
--     patient_photos row: kind 'wound' or 'clinical', marked 'to_analyse',
--     one series_id per send, caption "Sent by patient before video visit
--     <date>" (never the patient's name). Devices pull it on their next sync,
--     so it appears in the "To analyse" list and the wound monitor's picker.
--     The picture is then cleared from the booking's copy (no double storage).
--   * If staff link the booking to a different patient later (a correction),
--     the copied photos move with it.
--
-- Keeping: these are clinical record photos. The record's copies are never
-- deleted by the deletion run. The booking's own copy goes with the booking
-- (ON DELETE CASCADE) when the deletion run removes a booking; a booking is
-- only removed if it never became a visit, or was a practice booking. So
-- photos of a booking that was never linked to a record go with it, 1 year
-- after (the 'unfinished' period). No deletion function is changed.
--
-- Rate limits: the anonymous form limits (app_teleconsult_intake_gate, form
-- 'patient_photo') count one per send, not per photo; wrong payloads count as
-- failures. The PIN gate is the same as every other patient function.
--
-- Run AFTER 20270126100000_teleconsult_followup_lock.sql and
-- 20270127100000_patient_photo_analysis.sql. Adds one table, one trigger and
-- ten functions (one is the trigger's); replaces nothing. Safe to run again.

DO $$
BEGIN
  IF to_regclass('public.teleconsult_paper_releases') IS NULL THEN
    RAISE EXCEPTION 'Run 20270125100000_teleconsult_patient_papers.sql and 20270126100000_teleconsult_followup_lock.sql first (then this file).';
  END IF;
  IF to_regclass('public.patient_photos') IS NULL
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_schema = 'public' AND table_name = 'patient_photos' AND column_name = 'analysis_status')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_schema = 'public' AND table_name = 'patient_photos' AND column_name = 'series_id') THEN
    RAISE EXCEPTION 'Run 20270127100000_patient_photo_analysis.sql first (then this file).';
  END IF;
END $$;

-- ── 1. The photos, kept with the booking ────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.teleconsult_patient_photos (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES public.teleconsult_bookings (id) ON DELETE CASCADE,
  hospital_id TEXT NOT NULL,
  series_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  body_site TEXT,
  consent_version TEXT NOT NULL,
  -- Cleared once the photo is in the patient's record (patient_photos has it).
  data_url TEXT,
  thumb_data_url TEXT,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  bytes INTEGER NOT NULL,
  image_sha256 TEXT NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- The record it was copied into, and when.
  patient_id TEXT,
  attached_at TIMESTAMPTZ,
  ip TEXT,
  user_agent TEXT,
  CONSTRAINT teleconsult_patient_photos_id CHECK (id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  CONSTRAINT teleconsult_patient_photos_series CHECK (series_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  CONSTRAINT teleconsult_patient_photos_kind CHECK (kind IN ('wound', 'clinical')),
  CONSTRAINT teleconsult_patient_photos_site CHECK (body_site IS NULL OR char_length(body_site) BETWEEN 1 AND 120),
  CONSTRAINT teleconsult_patient_photos_consent CHECK (char_length(consent_version) BETWEEN 1 AND 40),
  CONSTRAINT teleconsult_patient_photos_size CHECK (bytes BETWEEN 1 AND 250000 AND width BETWEEN 1 AND 1280 AND height BETWEEN 1 AND 1280),
  CONSTRAINT teleconsult_patient_photos_hash CHECK (image_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT teleconsult_patient_photos_attached CHECK ((patient_id IS NULL) = (attached_at IS NULL)),
  CONSTRAINT teleconsult_patient_photos_image CHECK (
    attached_at IS NOT NULL
    OR (data_url LIKE 'data:image/jpeg;base64,%' AND thumb_data_url LIKE 'data:image/jpeg;base64,%'))
);
CREATE INDEX IF NOT EXISTS teleconsult_patient_photos_booking ON public.teleconsult_patient_photos (booking_id, sent_at);

-- No client access: the patient's and the staff functions only.
REVOKE ALL ON public.teleconsult_patient_photos FROM PUBLIC, anon, authenticated;
ALTER TABLE public.teleconsult_patient_photos ENABLE ROW LEVEL SECURITY;

-- ── 2. The rules (one place each) ───────────────────────────────────────────
-- Can the patient send photos for this booking now?
CREATE OR REPLACE FUNCTION public.app_teleconsult_photos_open(b public.teleconsult_bookings)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT b.revoked_at IS NULL
     AND b.booking_status = 'confirmed'
     AND b.payment_status IN ('confirmed', 'waived')
     AND b.call_status <> 'ended'
     AND now() < b.ends_at + interval '2 hours'
$$;

-- What is wrong with one photo, or NULL. The page checks the same first
-- (src/domains/teleconsult/content/patientPhotos.ts).
CREATE OR REPLACE FUNCTION public.app_teleconsult_photo_problem(p JSONB)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  c_uuid CONSTANT TEXT := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_bin BYTEA;
  v_thumb BYTEA;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN RETURN 'payload'; END IF;
  IF octet_length(p::text) > 450000 THEN RETURN 'too_big'; END IF;
  IF coalesce(p ->> 'id', '') !~ c_uuid THEN RETURN 'id'; END IF;
  IF coalesce(p ->> 'seriesId', '') !~ c_uuid THEN RETURN 'series'; END IF;
  IF coalesce(p ->> 'kind', '') NOT IN ('wound', 'clinical') THEN RETURN 'kind'; END IF;
  IF char_length(coalesce(p ->> 'bodySite', '')) > 120 THEN RETURN 'body_site'; END IF;
  IF coalesce(p ->> 'consent', '') <> 'true' THEN RETURN 'consent'; END IF;
  IF char_length(coalesce(p ->> 'consentVersion', '')) NOT BETWEEN 1 AND 40 THEN RETURN 'consent_version'; END IF;
  IF coalesce(p ->> 'width', '') !~ '^[0-9]{1,4}$' OR coalesce(p ->> 'height', '') !~ '^[0-9]{1,4}$'
     OR (p ->> 'width')::int NOT BETWEEN 1 AND 1280 OR (p ->> 'height')::int NOT BETWEEN 1 AND 1280 THEN
    RETURN 'size';
  END IF;
  IF coalesce(p ->> 'dataUrl', '') !~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+=*$'
     OR coalesce(p ->> 'thumbDataUrl', '') !~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+=*$' THEN
    RETURN 'image';
  END IF;
  BEGIN
    v_bin := decode(substr(p ->> 'dataUrl', 24), 'base64');
    v_thumb := decode(substr(p ->> 'thumbDataUrl', 24), 'base64');
  EXCEPTION WHEN OTHERS THEN
    RETURN 'image';
  END;
  IF octet_length(v_bin) > 250000 OR octet_length(v_thumb) > 60000 THEN RETURN 'too_big'; END IF;
  IF NOT public.app_teleconsult_image_ok(v_bin, 'image/jpeg') OR NOT public.app_teleconsult_image_ok(v_thumb, 'image/jpeg') THEN
    RETURN 'image';
  END IF;
  RETURN NULL;
END;
$$;

-- ── 3. Into the patient's record ────────────────────────────────────────────
-- Copy the booking's photos into its linked patient record (patient_photos),
-- or move the copies when the booking was linked to another patient. Safe to
-- call again: a photo already in the right record is left alone.
CREATE OR REPLACE FUNCTION public.app_teleconsult_photos_attach(p_booking TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  b public.teleconsult_bookings%ROWTYPE;
  v_caption TEXT;
  v_new INTEGER := 0;
  v_moved INTEGER := 0;
BEGIN
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = p_booking;
  IF NOT FOUND OR b.patient_id IS NULL OR b.is_rehearsal THEN
    RETURN 0;
  END IF;
  v_caption := 'Sent by patient before video visit ' || to_char(b.starts_at AT TIME ZONE 'Africa/Lagos', 'FMDD Mon YYYY');

  -- Moved: the copies follow the booking to the corrected patient.
  WITH moved AS (
    UPDATE public.patient_photos pp
       SET patient_id = b.patient_id, hospital_id = b.hospital_id, updated_at = now()
      FROM public.teleconsult_patient_photos s
     WHERE s.booking_id = b.id AND s.patient_id IS NOT NULL AND s.patient_id IS DISTINCT FROM b.patient_id
       AND pp.id = s.id
    RETURNING pp.id)
  SELECT count(*) INTO v_moved FROM moved;
  UPDATE public.teleconsult_patient_photos
     SET patient_id = b.patient_id
   WHERE booking_id = b.id AND patient_id IS NOT NULL AND patient_id IS DISTINCT FROM b.patient_id;

  -- New: copied in, marked "to analyse", then cleared from the booking's copy.
  WITH added AS (
    INSERT INTO public.patient_photos (id, patient_id, hospital_id, taken_at, kind, body_site, caption,
                                       consent_for_photography, data_url, thumb_data_url, width, height, bytes,
                                       author_id, author_name, author_role, series_id, analysis_status,
                                       created_at, updated_at)
    SELECT s.id, b.patient_id, b.hospital_id, s.sent_at, s.kind, s.body_site, v_caption,
           true, s.data_url, s.thumb_data_url, s.width, s.height, s.bytes,
           'teleconsult-patient', 'Patient (video visit page)', 'patient', s.series_id, 'to_analyse',
           now(), now()
      FROM public.teleconsult_patient_photos s
     WHERE s.booking_id = b.id AND s.patient_id IS NULL
    ON CONFLICT (id) DO NOTHING
    RETURNING id)
  SELECT count(*) INTO v_new FROM added;
  UPDATE public.teleconsult_patient_photos
     SET patient_id = b.patient_id, attached_at = now(), data_url = NULL, thumb_data_url = NULL
   WHERE booking_id = b.id AND patient_id IS NULL
     AND EXISTS (SELECT 1 FROM public.patient_photos pp WHERE pp.id = teleconsult_patient_photos.id);

  IF v_new > 0 THEN
    PERFORM public.app_teleconsult_log(b.id, 'system', NULL, NULL, 'patient_photos_filed', jsonb_build_object('photos', v_new));
  END IF;
  IF v_moved > 0 THEN
    PERFORM public.app_teleconsult_log(b.id, 'system', NULL, NULL, 'patient_photos_moved', jsonb_build_object('photos', v_moved));
  END IF;
  RETURN v_new + v_moved;
END;
$$;

-- Whenever staff link (or correct) the booking's patient, file its photos.
CREATE OR REPLACE FUNCTION public.app_teleconsult_photos_on_link()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.app_teleconsult_photos_attach(NEW.id);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS teleconsult_photos_on_link ON public.teleconsult_bookings;
CREATE TRIGGER teleconsult_photos_on_link
  AFTER UPDATE OF patient_id ON public.teleconsult_bookings
  FOR EACH ROW
  WHEN (NEW.patient_id IS NOT NULL AND NEW.patient_id IS DISTINCT FROM OLD.patient_id)
  EXECUTE FUNCTION public.app_teleconsult_photos_on_link();

-- ── 4. The patient (anonymous, link + PIN) ──────────────────────────────────
-- What the page shows: open or not, how many, and the thumbnails sent.
CREATE OR REPLACE FUNCTION public.app_teleconsult_photos_state(b public.teleconsult_bookings)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'ok', true,
    'open', public.app_teleconsult_photos_open(b),
    'max', 10,
    'count', (SELECT count(*) FROM public.teleconsult_patient_photos s WHERE s.booking_id = b.id),
    'photos', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'body_site', s.body_site, 'sent_at', s.sent_at,
                                          'thumb', coalesce(s.thumb_data_url, pp.thumb_data_url))
                       ORDER BY s.sent_at, s.id)
        FROM public.teleconsult_patient_photos s
        LEFT JOIN public.patient_photos pp ON pp.id = s.id
       WHERE s.booking_id = b.id), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_public_photos(p_token TEXT, p_pin TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c RECORD;
  b public.teleconsult_bookings%ROWTYPE;
  v_gate JSONB;
BEGIN
  IF coalesce(p_token, '') !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_teleconsult_client();
  SELECT * INTO b FROM public.teleconsult_bookings
   WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND OR b.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  v_gate := public.app_teleconsult_gate(b, p_pin, c.ip);
  IF v_gate IS NOT NULL THEN RETURN v_gate; END IF;
  IF b.failed_pin_attempts <> 0 OR b.locked_until IS NOT NULL THEN
    UPDATE public.teleconsult_bookings SET failed_pin_attempts = 0, locked_until = NULL
     WHERE id = b.id RETURNING * INTO b;
  END IF;
  IF NOT public.app_teleconsult_photos_open(b) THEN
    -- Closed: nothing about the photos is shown.
    RETURN jsonb_build_object('ok', true, 'open', false, 'max', 10, 'count', 0, 'photos', '[]'::jsonb);
  END IF;
  RETURN public.app_teleconsult_photos_state(b);
END;
$$;

-- Send one photo. p_photo: {"id": uuid, "seriesId": uuid (one per send),
--   "kind": "wound"|"clinical", "bodySite": "..." (optional), "consent": true,
--   "consentVersion": "...", "dataUrl": "data:image/jpeg;base64,...",
--   "thumbDataUrl": "data:image/jpeg;base64,...", "width": n, "height": n}.
-- Sending the same id again is answered as sent (a retry after a lost answer).
CREATE OR REPLACE FUNCTION public.app_teleconsult_public_send_photo(p_token TEXT, p_pin TEXT, p_photo JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c RECORD;
  b public.teleconsult_bookings%ROWTYPE;
  v_gate JSONB;
  v_limit TEXT;
  v_problem TEXT;
  v_count INTEGER;
  v_bin BYTEA;
  v_site TEXT;
  c_max CONSTANT INTEGER := 10;
BEGIN
  IF coalesce(p_token, '') !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_teleconsult_client();
  SELECT * INTO b FROM public.teleconsult_bookings
   WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND OR b.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  v_gate := public.app_teleconsult_gate(b, p_pin, c.ip);
  IF v_gate IS NOT NULL THEN RETURN v_gate; END IF;
  IF b.failed_pin_attempts <> 0 OR b.locked_until IS NOT NULL THEN
    UPDATE public.teleconsult_bookings SET failed_pin_attempts = 0, locked_until = NULL
     WHERE id = b.id RETURNING * INTO b;
  END IF;

  IF NOT public.app_teleconsult_photos_open(b) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'closed');
  END IF;

  -- A retry of a photo already received.
  IF jsonb_typeof(p_photo) = 'object' AND EXISTS (
       SELECT 1 FROM public.teleconsult_patient_photos s WHERE s.id = p_photo ->> 'id' AND s.booking_id = b.id) THEN
    RETURN public.app_teleconsult_photos_state(b);
  END IF;

  v_problem := public.app_teleconsult_photo_problem(p_photo);
  IF v_problem IS NOT NULL THEN
    INSERT INTO public.teleconsult_intake_log (form, ok, reason, ip, user_agent, reference)
    VALUES ('patient_photo', false, 'bad_payload', coalesce(c.ip, 'unknown'), c.user_agent, b.reference);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
  END IF;
  IF EXISTS (SELECT 1 FROM public.teleconsult_patient_photos s WHERE s.id = p_photo ->> 'id') THEN
    -- The same id on another booking: never accepted.
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'id');
  END IF;

  SELECT count(*) INTO v_count FROM public.teleconsult_patient_photos WHERE booking_id = b.id;
  IF v_count >= c_max THEN
    RETURN jsonb_build_object('ok', false, 'error', 'too_many', 'max', c_max);
  END IF;

  -- The form limits count one per send (the first photo of a series).
  IF NOT EXISTS (SELECT 1 FROM public.teleconsult_patient_photos s
                  WHERE s.booking_id = b.id AND s.series_id = p_photo ->> 'seriesId') THEN
    v_limit := public.app_teleconsult_intake_gate('patient_photo', coalesce(c.ip, 'unknown'));
    IF v_limit IS NOT NULL THEN
      INSERT INTO public.teleconsult_intake_log (form, ok, reason, ip, user_agent, reference)
      VALUES ('patient_photo', false, v_limit, coalesce(c.ip, 'unknown'), c.user_agent, b.reference);
      RETURN jsonb_build_object('ok', false, 'error', v_limit);
    END IF;
    INSERT INTO public.teleconsult_intake_log (form, ok, reason, ip, user_agent, reference)
    VALUES ('patient_photo', true, 'sent', coalesce(c.ip, 'unknown'), c.user_agent, b.reference);
  END IF;

  -- Control characters out, spaces trimmed, empty = none.
  v_site := nullif(btrim(regexp_replace(coalesce(p_photo ->> 'bodySite', ''), '[\x01-\x1F\x7F]', ' ', 'g')), '');
  v_bin := decode(substr(p_photo ->> 'dataUrl', 24), 'base64');
  INSERT INTO public.teleconsult_patient_photos (id, booking_id, hospital_id, series_id, kind, body_site, consent_version,
                                                 data_url, thumb_data_url, width, height, bytes, image_sha256, ip, user_agent)
  VALUES (p_photo ->> 'id', b.id, b.hospital_id, p_photo ->> 'seriesId', p_photo ->> 'kind', v_site,
          p_photo ->> 'consentVersion', p_photo ->> 'dataUrl', p_photo ->> 'thumbDataUrl',
          (p_photo ->> 'width')::int, (p_photo ->> 'height')::int, octet_length(v_bin),
          encode(sha256(v_bin), 'hex'), c.ip, c.user_agent);
  -- The trail says that a photo came, never what it shows.
  PERFORM public.app_teleconsult_log(b.id, 'patient', NULL, NULL, 'patient_photo_sent',
    jsonb_build_object('series', p_photo ->> 'seriesId', 'kind', p_photo ->> 'kind'), c.ip);

  PERFORM public.app_teleconsult_photos_attach(b.id);
  RETURN public.app_teleconsult_photos_state(b);
END;
$$;

-- ── 5. Staff ────────────────────────────────────────────────────────────────
-- How many photos each booking has (the badge on the bookings list).
CREATE OR REPLACE FUNCTION public.app_teleconsult_photo_counts(p_hospital TEXT, p_bookings TEXT[])
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
BEGIN
  SELECT * INTO me FROM public.app_teleconsult_require('view', p_hospital);
  IF p_bookings IS NULL OR cardinality(p_bookings) = 0 THEN
    RETURN '[]'::jsonb;
  END IF;
  IF cardinality(p_bookings) > 500 THEN
    RAISE EXCEPTION 'Ask for at most 500 bookings at a time.';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('booking_id', x.booking_id, 'count', x.n, 'not_filed', x.not_filed) ORDER BY x.booking_id)
      FROM (SELECT s.booking_id, count(*) AS n, count(*) FILTER (WHERE s.attached_at IS NULL) AS not_filed
              FROM public.teleconsult_patient_photos s
              JOIN public.teleconsult_bookings b ON b.id = s.booking_id
             WHERE s.booking_id = ANY (p_bookings) AND b.hospital_id = p_hospital
             GROUP BY s.booking_id) x), '[]'::jsonb);
END;
$$;

-- The photos of one booking, with thumbnails (the full picture: app_teleconsult_patient_photo).
CREATE OR REPLACE FUNCTION public.app_teleconsult_patient_photos_staff(p_booking TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
  b public.teleconsult_bookings%ROWTYPE;
BEGIN
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = p_booking;
  IF NOT FOUND THEN RAISE EXCEPTION 'That booking was not found.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('view', b.hospital_id);
  RETURN jsonb_build_object('ok', true, 'patient_linked', b.patient_id IS NOT NULL, 'photos', coalesce((
    SELECT jsonb_agg(jsonb_build_object(
             'id', s.id, 'series_id', s.series_id, 'kind', s.kind, 'body_site', s.body_site, 'sent_at', s.sent_at,
             'consent_version', s.consent_version, 'width', s.width, 'height', s.height, 'bytes', s.bytes,
             'filed', s.attached_at IS NOT NULL, 'filed_at', s.attached_at,
             'analysis_status', pp.analysis_status,
             'thumb', coalesce(s.thumb_data_url, pp.thumb_data_url))
           ORDER BY s.sent_at, s.id)
      FROM public.teleconsult_patient_photos s
      LEFT JOIN public.patient_photos pp ON pp.id = s.id
     WHERE s.booking_id = b.id), '[]'::jsonb));
END;
$$;

-- One photo at full size.
CREATE OR REPLACE FUNCTION public.app_teleconsult_patient_photo(p_photo TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
  s public.teleconsult_patient_photos%ROWTYPE;
  v_data TEXT;
BEGIN
  SELECT * INTO s FROM public.teleconsult_patient_photos WHERE id = p_photo;
  IF NOT FOUND THEN RAISE EXCEPTION 'That photo was not found.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('view', s.hospital_id);
  v_data := coalesce(s.data_url, (SELECT pp.data_url FROM public.patient_photos pp WHERE pp.id = s.id));
  RETURN jsonb_build_object('ok', v_data IS NOT NULL, 'data_url', v_data);
END;
$$;

-- ── 6. Access ───────────────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.app_teleconsult_photos_open(public.teleconsult_bookings) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_photo_problem(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_photos_attach(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_photos_on_link() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_photos_state(public.teleconsult_bookings) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_public_photos(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_teleconsult_public_send_photo(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_public_photos(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_public_send_photo(TEXT, TEXT, JSONB) TO anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_photo_counts(TEXT, TEXT[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_patient_photos_staff(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_patient_photo(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_photo_counts(TEXT, TEXT[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_patient_photos_staff(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_patient_photo(TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
