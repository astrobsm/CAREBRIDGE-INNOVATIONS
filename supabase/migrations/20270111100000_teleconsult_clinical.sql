-- Teleconsultation Phase 4: the clinical side.
--
--   * Pre-call checks: the clinician confirms the patient's identity on the call.
--   * Recording for the notes, ONLY with the patient's yes (asked on the join
--     screen; they can stop it at any time). The clinician's browser sends the
--     sound a minute at a time to /api/teleconsult-transcribe, which turns it
--     into text and keeps ONLY the text here. No sound is stored anywhere.
--   * The consultation note: a draft (typed, or filled from the conversation)
--     that the clinician edits and signs. Signing saves a 'telemedicine'
--     encounter into the record (written by the app, synced as usual) and
--     completes the booking.
--   * A plain-language summary the clinician releases to the patient's page.
--   * Outcomes: patient did not attend, clinician did not attend, technical failure.
--
-- Run AFTER the booking, payment, reschedule and video files. Additive and
-- safe to run again. It replaces no function of the earlier files.

DO $$
BEGIN
  IF to_regclass('public.teleconsult_bookings') IS NULL THEN
    RAISE EXCEPTION 'Run 20270107100000_teleconsult_booking.sql first.';
  END IF;
  IF to_regclass('public.teleconsult_payment_proofs') IS NULL THEN
    RAISE EXCEPTION 'Run 20270108100000_teleconsult_payment.sql first.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'teleconsult_bookings' AND column_name = 'moved_from') THEN
    RAISE EXCEPTION 'Run 20270109100000_teleconsult_reschedule.sql first.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'teleconsult_bookings' AND column_name = 'clinician_identity') THEN
    RAISE EXCEPTION 'Run 20270110100000_teleconsult_video.sql first.';
  END IF;
END $$;

-- ── Columns ─────────────────────────────────────────────────────────────────
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS recording_consent BOOLEAN;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS recording_consent_at TIMESTAMPTZ;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS recording_consent_version TEXT;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS identity_checked_at TIMESTAMPTZ;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS identity_checked_by_name TEXT;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS note_draft JSONB;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS note_draft_at TIMESTAMPTZ;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS signed_at TIMESTAMPTZ;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS signed_by_name TEXT;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS summary_text TEXT;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS summary_released_at TIMESTAMPTZ;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS summary_released_by_name TEXT;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS outcome_note TEXT;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS outcome_at TIMESTAMPTZ;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS outcome_by_name TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'teleconsult_bookings_clinical_text') THEN
    ALTER TABLE public.teleconsult_bookings ADD CONSTRAINT teleconsult_bookings_clinical_text CHECK (
      (summary_text IS NULL OR char_length(summary_text) BETWEEN 20 AND 6000)
      AND (outcome_note IS NULL OR char_length(outcome_note) <= 300)
      AND (note_draft IS NULL OR (jsonb_typeof(note_draft) = 'object' AND octet_length(note_draft::text) <= 60000))
      AND (recording_consent_version IS NULL OR char_length(recording_consent_version) BETWEEN 1 AND 40)
      AND (encounter_id IS NULL OR encounter_id ~ '^[A-Za-z0-9_-]{8,64}$'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'teleconsult_bookings_signed') THEN
    ALTER TABLE public.teleconsult_bookings ADD CONSTRAINT teleconsult_bookings_signed CHECK (
      (signed_at IS NULL) = (encounter_id IS NULL)
      AND (summary_released_at IS NULL OR (signed_at IS NOT NULL AND summary_text IS NOT NULL)));
  END IF;
END $$;

-- ── The transcript (text only; never sound) ─────────────────────────────────
CREATE TABLE IF NOT EXISTS public.teleconsult_transcript_parts (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  booking_id TEXT NOT NULL REFERENCES public.teleconsult_bookings (id),
  seq INTEGER NOT NULL,
  seconds NUMERIC(7,2) NOT NULL,
  -- [{ "who": "clinician" | "patient", "start": seconds into this part, "text": "..." }]
  utterances JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT teleconsult_transcript_parts_seq UNIQUE (booking_id, seq),
  CONSTRAINT teleconsult_transcript_parts_shape CHECK (
    seq BETWEEN 0 AND 600 AND seconds BETWEEN 0 AND 900
    AND jsonb_typeof(utterances) = 'array' AND jsonb_array_length(utterances) <= 500
    AND octet_length(utterances::text) <= 200000)
);
CREATE INDEX IF NOT EXISTS teleconsult_transcript_parts_booking_idx ON public.teleconsult_transcript_parts (booking_id, seq);

-- ── Guard: what is set once stays set ───────────────────────────────────────
CREATE OR REPLACE FUNCTION public.app_teleconsult_clinical_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.encounter_id IS NOT NULL AND NEW.encounter_id IS DISTINCT FROM OLD.encounter_id THEN
    RAISE EXCEPTION 'The note of a teleconsultation cannot be changed once signed.';
  END IF;
  IF OLD.signed_at IS NOT NULL AND (NEW.signed_at IS DISTINCT FROM OLD.signed_at
       OR NEW.note_draft IS DISTINCT FROM OLD.note_draft) THEN
    RAISE EXCEPTION 'The note of a teleconsultation cannot be changed once signed.';
  END IF;
  IF OLD.identity_checked_at IS NOT NULL AND NEW.identity_checked_at IS DISTINCT FROM OLD.identity_checked_at THEN
    RAISE EXCEPTION 'The identity check of a teleconsultation is recorded once.';
  END IF;
  IF OLD.call_status = 'ended' AND NEW.recording_consent IS DISTINCT FROM OLD.recording_consent THEN
    RAISE EXCEPTION 'The recording choice cannot change after the call has ended.';
  END IF;
  -- A teleconsultation is completed only by signing its note.
  IF NEW.booking_status = 'completed' AND OLD.booking_status <> 'completed' AND NEW.signed_at IS NULL THEN
    RAISE EXCEPTION 'A teleconsultation is completed by signing its note.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS teleconsult_bookings_clinical_guard ON public.teleconsult_bookings;
CREATE TRIGGER teleconsult_bookings_clinical_guard
  BEFORE UPDATE ON public.teleconsult_bookings
  FOR EACH ROW EXECUTE FUNCTION public.app_teleconsult_clinical_guard();

CREATE OR REPLACE FUNCTION public.app_teleconsult_transcript_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'A teleconsultation transcript is never changed or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS teleconsult_transcript_parts_guard ON public.teleconsult_transcript_parts;
CREATE TRIGGER teleconsult_transcript_parts_guard
  BEFORE UPDATE OR DELETE ON public.teleconsult_transcript_parts
  FOR EACH ROW EXECUTE FUNCTION public.app_teleconsult_transcript_guard();

-- ── Helpers ─────────────────────────────────────────────────────────────────

-- May sound from this call be turned into text now? NULL = yes; otherwise why not.
CREATE OR REPLACE FUNCTION public.app_teleconsult_recording_refusal(b public.teleconsult_bookings)
RETURNS TEXT
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN b.recording_consent IS NOT TRUE THEN 'no_consent'
    WHEN b.signed_at IS NOT NULL THEN 'signed'
    WHEN coalesce(b.call_mode, 'video') = 'phone' THEN 'phone'
    WHEN b.call_status = 'in_progress' THEN NULL
    -- The last minute is sent just after the call ends.
    WHEN b.call_status = 'ended' AND b.ended_at > now() - interval '10 minutes' THEN NULL
    ELSE 'not_in_call'
  END
$$;

-- The booking, for reading, after checking the caller is its clinician.
CREATE OR REPLACE FUNCTION public.app_teleconsult_my_booking(p_booking TEXT)
RETURNS public.teleconsult_bookings
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  b public.teleconsult_bookings%ROWTYPE;
  me RECORD;
BEGIN
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = p_booking;
  IF NOT FOUND THEN RAISE EXCEPTION 'That booking was not found.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('view', b.hospital_id);
  IF me.id IS DISTINCT FROM b.clinician_id THEN
    RAISE EXCEPTION 'Only % can hold this video consultation.', b.clinician_name USING ERRCODE = '42501';
  END IF;
  RETURN b;
END;
$$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_clinical_view(b public.teleconsult_bookings)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'ok', true,
    'booking_status', b.booking_status,
    'recording_consent', b.recording_consent, 'recording_consent_at', b.recording_consent_at,
    'recording_refusal', public.app_teleconsult_recording_refusal(b),
    'identity_checked_at', b.identity_checked_at, 'identity_checked_by_name', b.identity_checked_by_name,
    'note_draft', b.note_draft, 'note_draft_at', b.note_draft_at,
    'encounter_id', b.encounter_id, 'signed_at', b.signed_at, 'signed_by_name', b.signed_by_name,
    'summary_text', b.summary_text, 'summary_released_at', b.summary_released_at,
    'transcript_parts', (SELECT count(*) FROM public.teleconsult_transcript_parts t WHERE t.booking_id = b.id),
    'transcript_seconds', (SELECT coalesce(sum(t.seconds), 0) FROM public.teleconsult_transcript_parts t WHERE t.booking_id = b.id),
    -- The number for the next minute (a reloaded page carries on after the last one).
    'transcript_next_seq', (SELECT coalesce(max(t.seq) + 1, 0) FROM public.teleconsult_transcript_parts t WHERE t.booking_id = b.id),
    'call', public.app_teleconsult_call_view(b))
$$;

-- ── The patient (anonymous, link + PIN) ─────────────────────────────────────

-- The patient's recording choice: p_allow true / false records it, NULL only reads it.
CREATE OR REPLACE FUNCTION public.app_teleconsult_patient_recording(p_token TEXT, p_pin TEXT, p_allow BOOLEAN, p_version TEXT DEFAULT NULL)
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
  IF p_allow IS NOT NULL AND p_allow IS DISTINCT FROM b.recording_consent THEN
    IF b.call_status = 'ended' OR b.booking_status <> 'confirmed' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'ended', 'recording', b.recording_consent);
    END IF;
    IF p_allow AND char_length(coalesce(btrim(p_version), '')) NOT BETWEEN 1 AND 40 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'version');
    END IF;
    UPDATE public.teleconsult_bookings
       SET recording_consent = p_allow, recording_consent_at = now(),
           recording_consent_version = CASE WHEN p_allow THEN btrim(p_version) ELSE recording_consent_version END
     WHERE id = b.id
    RETURNING * INTO b;
    PERFORM public.app_teleconsult_log(b.id, 'patient', NULL, NULL,
      CASE WHEN p_allow THEN 'recording_allowed' ELSE 'recording_declined' END,
      CASE WHEN p_allow THEN jsonb_build_object('version', b.recording_consent_version) END, c.ip);
  END IF;
  RETURN jsonb_build_object('ok', true, 'recording', b.recording_consent);
END;
$$;

-- The summary the clinician released, if any.
CREATE OR REPLACE FUNCTION public.app_teleconsult_patient_summary(p_token TEXT, p_pin TEXT)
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
    UPDATE public.teleconsult_bookings SET failed_pin_attempts = 0, locked_until = NULL WHERE id = b.id;
  END IF;
  IF b.summary_released_at IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'summary', NULL);
  END IF;
  RETURN jsonb_build_object('ok', true, 'summary', b.summary_text, 'released_at', b.summary_released_at,
    'clinician_name', b.clinician_name, 'reference', b.reference, 'starts_at', b.starts_at);
END;
$$;

-- ── The clinician (the booking's own clinician only) ────────────────────────

CREATE OR REPLACE FUNCTION public.app_teleconsult_clinical_state(p_booking TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RETURN public.app_teleconsult_clinical_view(public.app_teleconsult_my_booking(p_booking));
END;
$$;

-- Asked by the transcription endpoint BEFORE any sound leaves the server.
CREATE OR REPLACE FUNCTION public.app_teleconsult_recording_ok(p_booking TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_refused TEXT;
BEGIN
  v_refused := public.app_teleconsult_recording_refusal(public.app_teleconsult_my_booking(p_booking));
  IF v_refused IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', v_refused);
  END IF;
  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_transcript_add(p_booking TEXT, p_seq INTEGER, p_seconds NUMERIC, p_utterances JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  b public.teleconsult_bookings%ROWTYPE;
  me RECORD;
  v_refused TEXT;
  u JSONB;
  v_clean JSONB := '[]'::jsonb;
  v_text TEXT;
  v_n INTEGER;
BEGIN
  b := public.app_teleconsult_my_call(p_booking);
  SELECT * INTO me FROM public.app_teleconsult_me();
  v_refused := public.app_teleconsult_recording_refusal(b);
  IF v_refused IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', v_refused);
  END IF;
  IF p_seq IS NULL OR p_seq NOT BETWEEN 0 AND 600 OR p_seconds IS NULL OR p_seconds NOT BETWEEN 0 AND 900
     OR jsonb_typeof(p_utterances) IS DISTINCT FROM 'array' OR jsonb_array_length(p_utterances) > 500 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'shape');
  END IF;
  -- Keep only the three known fields, each checked.
  FOR u IN SELECT value FROM jsonb_array_elements(p_utterances) LOOP
    IF jsonb_typeof(u) <> 'object' OR coalesce(u ->> 'who', '') NOT IN ('clinician', 'patient')
       OR jsonb_typeof(u -> 'start') IS DISTINCT FROM 'number' OR jsonb_typeof(u -> 'text') IS DISTINCT FROM 'string' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'shape');
    END IF;
    v_text := left(btrim(u ->> 'text'), 2000);
    IF v_text <> '' THEN
      v_clean := v_clean || jsonb_build_array(jsonb_build_object(
        'who', u ->> 'who', 'start', greatest(0, least(900, (u ->> 'start')::numeric)), 'text', v_text));
    END IF;
  END LOOP;
  INSERT INTO public.teleconsult_transcript_parts (booking_id, seq, seconds, utterances)
  VALUES (b.id, p_seq, round(p_seconds, 2), v_clean)
  ON CONFLICT (booking_id, seq) DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 1 AND NOT EXISTS (SELECT 1 FROM public.teleconsult_events
                              WHERE booking_id = b.id AND event = 'transcript_started') THEN
    PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name, 'transcript_started');
  END IF;
  RETURN jsonb_build_object('ok', true, 'added', v_n = 1);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_transcript(p_booking TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  b public.teleconsult_bookings%ROWTYPE;
BEGIN
  b := public.app_teleconsult_my_booking(p_booking);
  RETURN jsonb_build_object('ok', true, 'parts', coalesce((
    SELECT jsonb_agg(jsonb_build_object('seq', t.seq, 'seconds', t.seconds, 'utterances', t.utterances) ORDER BY t.seq)
      FROM public.teleconsult_transcript_parts t WHERE t.booking_id = b.id), '[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_identity_checked(p_booking TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  b public.teleconsult_bookings%ROWTYPE;
  me RECORD;
BEGIN
  b := public.app_teleconsult_my_call(p_booking);
  SELECT * INTO me FROM public.app_teleconsult_me();
  IF b.admitted_at IS NULL AND coalesce(b.call_mode, 'video') <> 'phone' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_in_call');
  END IF;
  IF b.identity_checked_at IS NULL THEN
    UPDATE public.teleconsult_bookings SET identity_checked_at = now(), identity_checked_by_name = me.name
     WHERE id = b.id RETURNING * INTO b;
    PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name, 'identity_checked');
  END IF;
  RETURN public.app_teleconsult_clinical_view(b);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_save_note_draft(p_booking TEXT, p_draft JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  b public.teleconsult_bookings%ROWTYPE;
BEGIN
  b := public.app_teleconsult_my_call(p_booking);
  IF b.signed_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'signed');
  END IF;
  IF jsonb_typeof(p_draft) IS DISTINCT FROM 'object' OR octet_length(p_draft::text) > 60000 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'shape');
  END IF;
  -- Drafts are saved every few seconds: no trail entry for each.
  UPDATE public.teleconsult_bookings SET note_draft = p_draft, note_draft_at = now() WHERE id = b.id;
  RETURN jsonb_build_object('ok', true, 'saved_at', now());
END;
$$;

-- The app has written the encounter (id p_encounter) into the record; mark the
-- booking signed and completed. Safe to repeat with the same encounter.
CREATE OR REPLACE FUNCTION public.app_teleconsult_sign(p_booking TEXT, p_encounter TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  b public.teleconsult_bookings%ROWTYPE;
  me RECORD;
BEGIN
  b := public.app_teleconsult_my_call(p_booking);
  SELECT * INTO me FROM public.app_teleconsult_me();
  IF coalesce(p_encounter, '') !~ '^[A-Za-z0-9_-]{8,64}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'shape');
  END IF;
  IF b.signed_at IS NOT NULL THEN
    IF b.encounter_id = p_encounter THEN RETURN public.app_teleconsult_clinical_view(b); END IF;
    RETURN jsonb_build_object('ok', false, 'error', 'already_signed');
  END IF;
  IF b.call_status <> 'ended' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'call_open');
  END IF;
  IF b.identity_checked_at IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'identity_not_checked');
  END IF;
  IF b.patient_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_matched');
  END IF;
  IF b.booking_status NOT IN ('confirmed', 'technical_failure') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'status', 'booking_status', b.booking_status);
  END IF;
  UPDATE public.teleconsult_bookings
     SET encounter_id = p_encounter, signed_at = now(), signed_by_name = me.name,
         booking_status = CASE WHEN booking_status = 'confirmed' THEN 'completed' ELSE booking_status END
   WHERE id = b.id
  RETURNING * INTO b;
  PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name, 'note_signed', jsonb_build_object('encounter', p_encounter));
  RETURN public.app_teleconsult_clinical_view(b);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_release_summary(p_booking TEXT, p_text TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  b public.teleconsult_bookings%ROWTYPE;
  me RECORD;
  v_text TEXT := btrim(coalesce(p_text, ''));
  v_again BOOLEAN;
BEGIN
  b := public.app_teleconsult_my_call(p_booking);
  SELECT * INTO me FROM public.app_teleconsult_me();
  IF b.signed_at IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_signed');
  END IF;
  IF char_length(v_text) NOT BETWEEN 20 AND 6000 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'length');
  END IF;
  v_again := b.summary_released_at IS NOT NULL;
  UPDATE public.teleconsult_bookings
     SET summary_text = v_text, summary_released_at = now(), summary_released_by_name = me.name
   WHERE id = b.id
  RETURNING * INTO b;
  PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name, 'summary_released', jsonb_build_object('again', v_again));
  RETURN public.app_teleconsult_clinical_view(b);
END;
$$;

-- Outcomes other than 'completed' (which only signing sets).
CREATE OR REPLACE FUNCTION public.app_teleconsult_set_outcome(p_booking TEXT, p_outcome TEXT, p_note TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  b public.teleconsult_bookings%ROWTYPE;
  me RECORD;
  v_note TEXT := nullif(btrim(coalesce(p_note, '')), '');
  v_manager BOOLEAN;
BEGIN
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = p_booking FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'That booking was not found.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('view', b.hospital_id);
  v_manager := public.app_teleconsult_role_can(me.role, 'manage');
  IF me.id IS DISTINCT FROM b.clinician_id AND NOT v_manager THEN
    RAISE EXCEPTION 'Only % or a hospital administrator can record the outcome.', b.clinician_name USING ERRCODE = '42501';
  END IF;
  IF p_outcome NOT IN ('no_show_patient', 'no_show_clinician', 'technical_failure') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'outcome');
  END IF;
  IF b.booking_status <> 'confirmed' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'status', 'booking_status', b.booking_status);
  END IF;
  IF v_note IS NOT NULL AND char_length(v_note) > 300 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'note');
  END IF;
  IF p_outcome = 'no_show_patient' THEN
    IF now() < b.starts_at + interval '15 minutes' THEN RETURN jsonb_build_object('ok', false, 'error', 'too_early'); END IF;
    IF b.call_status <> 'not_started' OR b.patient_joined_at IS NOT NULL THEN
      RETURN jsonb_build_object('ok', false, 'error', 'patient_came');
    END IF;
  ELSIF p_outcome = 'no_show_clinician' THEN
    IF NOT v_manager THEN
      RAISE EXCEPTION 'Only a hospital administrator can record that the clinician did not attend.' USING ERRCODE = '42501';
    END IF;
    IF now() < b.starts_at + interval '15 minutes' THEN RETURN jsonb_build_object('ok', false, 'error', 'too_early'); END IF;
    IF b.clinician_joined_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'clinician_came'); END IF;
  ELSE
    IF now() < b.starts_at - interval '15 minutes' THEN RETURN jsonb_build_object('ok', false, 'error', 'too_early'); END IF;
    IF v_note IS NULL OR char_length(v_note) < 3 THEN RETURN jsonb_build_object('ok', false, 'error', 'note'); END IF;
  END IF;
  UPDATE public.teleconsult_bookings
     SET booking_status = p_outcome, outcome_note = v_note, outcome_at = now(), outcome_by_name = me.name
   WHERE id = b.id
  RETURNING * INTO b;
  PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name, 'outcome',
    jsonb_build_object('outcome', p_outcome, 'note', v_note));
  RETURN jsonb_build_object('ok', true, 'booking_status', b.booking_status);
END;
$$;

-- ── Privileges ──────────────────────────────────────────────────────────────
-- Staff lists may read when and by whom; the draft, the summary text and the
-- transcript only through the clinician's functions.
GRANT SELECT (recording_consent, identity_checked_at, signed_at, signed_by_name, summary_released_at,
              outcome_note, outcome_at, outcome_by_name)
  ON public.teleconsult_bookings TO authenticated;

REVOKE ALL ON public.teleconsult_transcript_parts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.teleconsult_transcript_parts TO service_role;

DO $$
BEGIN
  ALTER TABLE public.teleconsult_transcript_parts ENABLE ROW LEVEL SECURITY;
  -- No policy for members: the transcript is read only through app_teleconsult_transcript.
  DROP POLICY IF EXISTS app_teleconsult_transcript_none ON public.teleconsult_transcript_parts;
  CREATE POLICY app_teleconsult_transcript_none ON public.teleconsult_transcript_parts AS RESTRICTIVE
    FOR ALL TO authenticated USING (false) WITH CHECK (false);
  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('teleconsult_transcript_parts', 'parent', NULL, NULL, 'booking_id', 'teleconsult_bookings')
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.app_teleconsult_clinical_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_transcript_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_recording_refusal(public.teleconsult_bookings) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_my_booking(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_clinical_view(public.teleconsult_bookings) FROM PUBLIC, anon, authenticated;

-- The patient's functions.
REVOKE ALL ON FUNCTION public.app_teleconsult_patient_recording(TEXT, TEXT, BOOLEAN, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_teleconsult_patient_summary(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_patient_recording(TEXT, TEXT, BOOLEAN, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_patient_summary(TEXT, TEXT) TO anon, authenticated;

-- The clinician's functions: members only (the clinician is checked inside).
REVOKE ALL ON FUNCTION public.app_teleconsult_clinical_state(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_recording_ok(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_transcript_add(TEXT, INTEGER, NUMERIC, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_transcript(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_identity_checked(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_save_note_draft(TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_sign(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_release_summary(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_set_outcome(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_clinical_state(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_recording_ok(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_transcript_add(TEXT, INTEGER, NUMERIC, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_transcript(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_identity_checked(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_save_note_draft(TEXT, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_sign(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_release_summary(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_set_outcome(TEXT, TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
