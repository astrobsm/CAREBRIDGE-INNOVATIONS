-- Teleconsultation: feedback after the call.
--
-- After the doctor signs the note (booking_status 'completed'), the patient's
-- private page (link + PIN) asks three short questions once:
--   * video and sound quality, 1 to 5;
--   * was your problem dealt with: yes / partly / no;
--   * would you use a video consultation again: yes / maybe / no;
-- plus an optional comment (at most 500 characters). The patient can skip it;
-- a skip is stored too, so the question is asked only once per booking.
-- It is offered for 30 days after the note is signed, never for a practice
-- booking (is_rehearsal), and never to staff.
--
-- The answers are seen only in the Report tab (payments roles), as counts and
-- comments with the date and the doctor: no patient name, phone or reference.
-- Feedback is deleted 1 year after it was given (DRAFT period for the owner),
-- by the batched deletion run (new step 5c).
--
-- Run AFTER 20270120100000_teleconsult_tidy.sql and
-- 20270121100000_teleconsult_visit_summary.sql. Adds one table, one log
-- column, one trigger and five functions; replaces four functions, each copied
-- from its latest version with the feedback lines added:
--   app_teleconsult_purge_batch, app_teleconsult_purge, app_teleconsult_purge_due
--     (from 20270117100000: every earlier step is kept, including the practice
--      bookings step), and app_teleconsult_report (from 20270119100000).
-- Safe to run again.

DO $$
BEGIN
  IF to_regprocedure('public.app_teleconsult_report(text, date, date, text)') IS NULL
     OR to_regprocedure('public.app_teleconsult_reserve(jsonb)') IS NULL
     OR position('v_inv.visit_kind IS NOT NULL' IN pg_get_functiondef('public.app_teleconsult_reserve(jsonb)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Run 20270120100000_teleconsult_tidy.sql first (then this file).';
  END IF;
  IF to_regclass('public.teleconsult_summary_releases') IS NULL THEN
    RAISE EXCEPTION 'Run 20270121100000_teleconsult_visit_summary.sql first (then this file).';
  END IF;
END $$;

-- ── 1. The feedback (one row per booking) ───────────────────────────────────
CREATE TABLE IF NOT EXISTS public.teleconsult_feedback (
  booking_id TEXT PRIMARY KEY REFERENCES public.teleconsult_bookings (id) ON DELETE CASCADE,
  hospital_id TEXT NOT NULL,
  clinician_id TEXT NOT NULL,
  clinician_name TEXT NOT NULL,
  skipped BOOLEAN NOT NULL DEFAULT false,
  quality SMALLINT,
  dealt_with TEXT,
  use_again TEXT,
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT teleconsult_feedback_answers CHECK (
    (skipped AND quality IS NULL AND dealt_with IS NULL AND use_again IS NULL AND comment IS NULL)
    OR (NOT skipped AND quality BETWEEN 1 AND 5
        AND dealt_with IN ('yes', 'partly', 'no')
        AND use_again IN ('yes', 'maybe', 'no')
        AND (comment IS NULL OR char_length(comment) BETWEEN 1 AND 500)))
);
CREATE INDEX IF NOT EXISTS teleconsult_feedback_hospital_at ON public.teleconsult_feedback (hospital_id, created_at);
CREATE INDEX IF NOT EXISTS teleconsult_feedback_at ON public.teleconsult_feedback (created_at);

-- No client access: the patient's and the report's functions only.
REVOKE ALL ON public.teleconsult_feedback FROM PUBLIC, anon, authenticated;
ALTER TABLE public.teleconsult_feedback ENABLE ROW LEVEL SECURITY;

-- Feedback is never changed; only the deletion run removes it.
CREATE OR REPLACE FUNCTION public.app_teleconsult_feedback_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND public.app_teleconsult_purging() THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Patient feedback is never changed or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS teleconsult_feedback_guard ON public.teleconsult_feedback;
CREATE TRIGGER teleconsult_feedback_guard
  BEFORE UPDATE OR DELETE ON public.teleconsult_feedback
  FOR EACH ROW EXECUTE FUNCTION public.app_teleconsult_feedback_guard();

ALTER TABLE public.teleconsult_purge_log ADD COLUMN IF NOT EXISTS feedback INTEGER NOT NULL DEFAULT 0;

-- ── 2. Periods (one place each; DRAFT for the owner) ────────────────────────
-- app_teleconsult_keep() is not changed here: it belongs to 20270117100000.
CREATE OR REPLACE FUNCTION public.app_teleconsult_feedback_keep()
RETURNS INTERVAL
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT interval '1 year'   -- feedback kept, after it was given
$$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_feedback_window()
RETURNS INTERVAL
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT interval '30 days'  -- the question is offered, after the note is signed
$$;

-- Is feedback still to be asked for this booking? 'due', 'given', 'skipped'
-- or 'not_offered' (not completed, practice, or offered too long ago).
CREATE OR REPLACE FUNCTION public.app_teleconsult_feedback_state(b public.teleconsult_bookings)
RETURNS TEXT
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN f.skipped THEN 'skipped'
    WHEN f.booking_id IS NOT NULL THEN 'given'
    WHEN b.booking_status = 'completed' AND b.is_rehearsal IS NOT TRUE
         AND b.signed_at IS NOT NULL AND b.signed_at > now() - public.app_teleconsult_feedback_window() THEN 'due'
    ELSE 'not_offered'
  END
  FROM (SELECT 1) one
  LEFT JOIN public.teleconsult_feedback f ON f.booking_id = b.id
$$;

-- ── 3. The patient (anonymous, link + PIN) ──────────────────────────────────
-- Whether to show the questions.
CREATE OR REPLACE FUNCTION public.app_teleconsult_public_feedback_status(p_token TEXT, p_pin TEXT)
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
  RETURN jsonb_build_object('ok', true, 'state', public.app_teleconsult_feedback_state(b));
END;
$$;

-- Save the answers, or the skip. Once per booking.
-- p_payload: {"skip": true} or {"quality": 1..5, "dealtWith": "yes"|"partly"|"no",
--             "useAgain": "yes"|"maybe"|"no", "comment": "..." (optional)}
CREATE OR REPLACE FUNCTION public.app_teleconsult_public_feedback(p_token TEXT, p_pin TEXT, p_payload JSONB)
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
  v_state TEXT;
  v_skip BOOLEAN;
  v_quality INTEGER;
  v_dealt TEXT;
  v_again TEXT;
  v_comment TEXT;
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

  v_state := public.app_teleconsult_feedback_state(b);
  IF v_state IN ('given', 'skipped') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'already', 'state', v_state);
  END IF;
  IF v_state <> 'due' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_offered');
  END IF;

  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' OR octet_length(p_payload::text) > 4000 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'payload');
  END IF;
  v_skip := coalesce(p_payload ->> 'skip', '') = 'true';
  IF NOT v_skip THEN
    IF coalesce(p_payload ->> 'quality', '') !~ '^[1-5]$' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'quality');
    END IF;
    v_quality := (p_payload ->> 'quality')::int;
    v_dealt := p_payload ->> 'dealtWith';
    IF v_dealt IS NULL OR v_dealt NOT IN ('yes', 'partly', 'no') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'dealt_with');
    END IF;
    v_again := p_payload ->> 'useAgain';
    IF v_again IS NULL OR v_again NOT IN ('yes', 'maybe', 'no') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'use_again');
    END IF;
    -- Control characters out (line breaks kept), spaces trimmed, empty = none.
    v_comment := nullif(btrim(regexp_replace(coalesce(p_payload ->> 'comment', ''), '[\x01-\x09\x0B\x0C\x0E-\x1F\x7F]', '', 'g')), '');
    IF v_comment IS NOT NULL AND char_length(v_comment) > 500 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'comment');
    END IF;
  END IF;

  INSERT INTO public.teleconsult_feedback (booking_id, hospital_id, clinician_id, clinician_name, skipped, quality, dealt_with, use_again, comment)
  VALUES (b.id, b.hospital_id, b.clinician_id, b.clinician_name, v_skip,
          CASE WHEN v_skip THEN NULL ELSE v_quality END,
          CASE WHEN v_skip THEN NULL ELSE v_dealt END,
          CASE WHEN v_skip THEN NULL ELSE v_again END,
          CASE WHEN v_skip THEN NULL ELSE v_comment END)
  ON CONFLICT (booking_id) DO NOTHING;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'already');
  END IF;
  -- The trail says that it happened, never what was answered.
  PERFORM public.app_teleconsult_log(b.id, 'patient', NULL, NULL,
    CASE WHEN v_skip THEN 'feedback_skipped' ELSE 'feedback_given' END, NULL, c.ip);
  RETURN jsonb_build_object('ok', true, 'state', CASE WHEN v_skip THEN 'skipped' ELSE 'given' END);
END;
$$;

-- ── 4. Automatic deletion: feedback 1 year after it was given ─────────────
-- Copied from 20270117100000. Every earlier step is unchanged (receipt
-- pictures, transcripts, unfinished bookings, push claims, pilot
-- invitations, practice bookings); step 5c is new, and the log and the
-- catch-up count it.
CREATE OR REPLACE FUNCTION public.app_teleconsult_purge_batch(p_what TEXT)
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE p_what
    WHEN 'receipt_picture' THEN 300   -- pictures blanked
    WHEN 'transcript'      THEN 100   -- bookings whose transcript is deleted
    WHEN 'unfinished'      THEN 300   -- bookings deleted, with their history
    WHEN 'alert'           THEN 2000  -- push claims
    WHEN 'invitation'      THEN 2000  -- pilot invitations (20270115100000)
    WHEN 'practice'        THEN 300   -- practice bookings, with their history (20270117100000)
    WHEN 'feedback'        THEN 2000  -- patient feedback (20270122100000)
  END
$$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_purge()
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pictures INTEGER := 0;
  v_transcripts INTEGER := 0;
  v_bookings INTEGER := 0;
  v_alerts INTEGER := 0;
  v_invites INTEGER := 0;
  v_practice INTEGER := 0;
  v_feedback INTEGER := 0;
  v_ids TEXT[];
  v_gone TEXT[];
  v_more BOOLEAN;
  r RECORD;
BEGIN
  -- One run at a time.
  IF NOT pg_try_advisory_xact_lock(hashtext('app_teleconsult_purge')) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'busy');
  END IF;
  PERFORM set_config('app.teleconsult_purge', 'on', true);

  -- 1. Receipt pictures, 90 days after the decision (oldest first; a receipt
  --    staff have open right now is left for the next run).
  FOR r IN
    UPDATE public.teleconsult_payment_proofs p
       SET data = '', image_deleted_at = now()
     WHERE p.id IN (
       SELECT q.id FROM public.teleconsult_payment_proofs q
        WHERE q.status <> 'pending' AND q.image_deleted_at IS NULL
          AND q.decided_at < now() - public.app_teleconsult_keep('receipt_picture')
        ORDER BY q.decided_at
        LIMIT public.app_teleconsult_purge_batch('receipt_picture')
        FOR UPDATE SKIP LOCKED)
    RETURNING p.booking_id
  LOOP
    v_pictures := v_pictures + 1;
    PERFORM public.app_teleconsult_log(r.booking_id, 'system', NULL, NULL, 'receipt_picture_deleted', NULL);
  END LOOP;

  -- 2. Transcripts, 30 days after the note was signed.
  SELECT coalesce(array_agg(x.booking_id), '{}') INTO v_ids FROM (
    SELECT t.booking_id
      FROM public.teleconsult_transcript_parts t
      JOIN public.teleconsult_bookings b ON b.id = t.booking_id
     WHERE b.signed_at IS NOT NULL
       AND b.signed_at < now() - public.app_teleconsult_keep('transcript')
     GROUP BY t.booking_id, b.signed_at
     ORDER BY b.signed_at
     LIMIT public.app_teleconsult_purge_batch('transcript')) x;
  IF cardinality(v_ids) > 0 THEN
    FOR r IN
      WITH gone AS (
        DELETE FROM public.teleconsult_transcript_parts t WHERE t.booking_id = ANY (v_ids)
        RETURNING t.booking_id)
      SELECT booking_id, count(*) AS parts FROM gone GROUP BY booking_id
    LOOP
      v_transcripts := v_transcripts + 1;
      PERFORM public.app_teleconsult_log(r.booking_id, 'system', NULL, NULL, 'transcript_deleted',
        jsonb_build_object('parts', r.parts));
    END LOOP;
  END IF;

  -- 3. Bookings that never became a visit, 1 year after the booking time.
  SELECT coalesce(array_agg(x.id), '{}') INTO v_gone FROM (
    SELECT b.id
      FROM public.teleconsult_bookings b
     WHERE b.booking_status IN ('expired', 'cancelled', 'rescheduled', 'no_show_patient', 'no_show_clinician', 'technical_failure')
       AND b.signed_at IS NULL AND b.encounter_id IS NULL
       AND b.payment_status <> 'refund_due'
       AND greatest(b.ends_at, b.updated_at) < now() - public.app_teleconsult_keep('unfinished')
     ORDER BY greatest(b.ends_at, b.updated_at)
     LIMIT public.app_teleconsult_purge_batch('unfinished')) x;
  IF cardinality(v_gone) > 0 THEN
    DELETE FROM public.teleconsult_events WHERE booking_id = ANY (v_gone);
    DELETE FROM public.teleconsult_payment_proofs WHERE booking_id = ANY (v_gone);
    DELETE FROM public.teleconsult_transcript_parts WHERE booking_id = ANY (v_gone);
    DELETE FROM public.teleconsult_bookings WHERE id = ANY (v_gone);
    GET DIAGNOSTICS v_bookings = ROW_COUNT;
  END IF;

  -- 4. Old push claims.
  DELETE FROM public.teleconsult_alert_pushes
   WHERE event_id IN (
     SELECT a.event_id FROM public.teleconsult_alert_pushes a
      WHERE a.at < now() - public.app_teleconsult_keep('alert')
      ORDER BY a.at
      LIMIT public.app_teleconsult_purge_batch('alert'));
  GET DIAGNOSTICS v_alerts = ROW_COUNT;

  -- 5. Pilot invitations (20270115100000), 1 year after they were used,
  --    revoked or ran out. The booking keeps its own 'invitation_used' line.
  --    Same rule as that file's step 5; oldest first, a batch at a time.
  DELETE FROM public.teleconsult_invitations
   WHERE id IN (
     SELECT i.id FROM public.teleconsult_invitations i
      WHERE coalesce(i.used_at, i.revoked_at, i.expires_at) < now() - public.app_teleconsult_keep('unfinished')
      ORDER BY coalesce(i.used_at, i.revoked_at, i.expires_at)
      LIMIT public.app_teleconsult_purge_batch('invitation'));
  GET DIAGNOSTICS v_invites = ROW_COUNT;

  -- 5b. Practice bookings (20270117100000), 7 days after their start time,
  --     whatever happened to them, with their history, receipts and
  --     transcript. Oldest first, a batch at a time.
  SELECT coalesce(array_agg(x.id), '{}') INTO v_gone FROM (
    SELECT b.id
      FROM public.teleconsult_bookings b
     WHERE b.is_rehearsal
       AND b.starts_at < now() - public.app_teleconsult_keep('practice')
     ORDER BY b.starts_at
     LIMIT public.app_teleconsult_purge_batch('practice')) x;
  IF cardinality(v_gone) > 0 THEN
    DELETE FROM public.teleconsult_events WHERE booking_id = ANY (v_gone);
    DELETE FROM public.teleconsult_payment_proofs WHERE booking_id = ANY (v_gone);
    DELETE FROM public.teleconsult_transcript_parts WHERE booking_id = ANY (v_gone);
    DELETE FROM public.teleconsult_bookings WHERE id = ANY (v_gone);
    GET DIAGNOSTICS v_practice = ROW_COUNT;
  END IF;

  -- 5c. Patient feedback (20270122100000), 1 year after it was given (the
  --     period is app_teleconsult_feedback_keep(); DRAFT for the owner).
  --     Oldest first, a batch at a time. The booking keeps its own
  --     'feedback_given' / 'feedback_skipped' line, without the answers.
  DELETE FROM public.teleconsult_feedback
   WHERE booking_id IN (
     SELECT f.booking_id FROM public.teleconsult_feedback f
      WHERE f.created_at < now() - public.app_teleconsult_feedback_keep()
      ORDER BY f.created_at
      LIMIT public.app_teleconsult_purge_batch('feedback'));
  GET DIAGNOSTICS v_feedback = ROW_COUNT;

  -- 6. Close lapsed holds, so their keeping period can start. Last, so the
  --    holds it closes are locked only for a moment (a booking for the same
  --    clinician closes them too, and would otherwise wait for this run).
  PERFORM public.app_teleconsult_expire(NULL);

  INSERT INTO public.teleconsult_purge_log (receipt_pictures, transcripts, bookings, alerts, invitations, practice, feedback)
  VALUES (v_pictures, v_transcripts, v_bookings, v_alerts, v_invites, v_practice, v_feedback);
  DELETE FROM public.teleconsult_purge_log WHERE at < now() - interval '2 years';

  v_more := v_pictures >= public.app_teleconsult_purge_batch('receipt_picture')
         OR v_transcripts >= public.app_teleconsult_purge_batch('transcript')
         OR v_bookings >= public.app_teleconsult_purge_batch('unfinished')
         OR v_alerts >= public.app_teleconsult_purge_batch('alert')
         OR v_invites >= public.app_teleconsult_purge_batch('invitation')
         OR v_practice >= public.app_teleconsult_purge_batch('practice')
         OR v_feedback >= public.app_teleconsult_purge_batch('feedback');
  PERFORM set_config('app.teleconsult_purge', 'off', true);
  RETURN jsonb_build_object('ok', true, 'receipt_pictures', v_pictures, 'transcripts', v_transcripts,
    'bookings', v_bookings, 'alerts', v_alerts, 'invitations', v_invites, 'practice', v_practice,
    'feedback', v_feedback, 'more', v_more);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_purge_due()
RETURNS VOID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l public.teleconsult_purge_log%ROWTYPE;
BEGIN
  SELECT * INTO l FROM public.teleconsult_purge_log ORDER BY at DESC LIMIT 1;
  IF NOT FOUND
     OR l.at < now() - interval '6 hours'
     OR (l.at < now() - interval '1 minute'
         AND (l.receipt_pictures >= public.app_teleconsult_purge_batch('receipt_picture')
              OR l.transcripts >= public.app_teleconsult_purge_batch('transcript')
              OR l.bookings >= public.app_teleconsult_purge_batch('unfinished')
              OR l.alerts >= public.app_teleconsult_purge_batch('alert')
              OR l.invitations >= public.app_teleconsult_purge_batch('invitation')
              OR l.practice >= public.app_teleconsult_purge_batch('practice')
              OR l.feedback >= public.app_teleconsult_purge_batch('feedback'))) THEN
    PERFORM public.app_teleconsult_purge();
  END IF;
END;
$$;

-- ── 5. The Report tab: a feedback section ───────────────────────────────
-- Copied from 20270119100000; every earlier section is unchanged.
CREATE OR REPLACE FUNCTION public.app_teleconsult_report(p_hospital TEXT, p_from DATE, p_to DATE, p_clinician TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
  v_start TIMESTAMPTZ;
  v_end TIMESTAMPTZ;
  v_clin TEXT := nullif(btrim(coalesce(p_clinician, '')), '');
  v_bookings JSONB;
  v_payments JSONB;
  v_money JSONB;
  v_receipts JSONB;
  v_calls JSONB;
  v_invites JSONB := NULL;
  v_followup_col TEXT;
  v_followup INT;
  v_feedback JSONB;
BEGIN
  IF p_hospital IS NULL OR btrim(p_hospital) = '' THEN
    RAISE EXCEPTION 'Choose a hospital.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('payments', p_hospital);
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN
    RAISE EXCEPTION 'Choose a start date on or before the end date.' USING ERRCODE = '22023';
  END IF;
  IF p_to - p_from > 400 THEN
    RAISE EXCEPTION 'Choose a period of at most 400 days.' USING ERRCODE = '22023';
  END IF;
  v_start := p_from::timestamp AT TIME ZONE 'Africa/Lagos';
  v_end := (p_to + 1)::timestamp AT TIME ZONE 'Africa/Lagos';

  -- ── Appointments in the period, by final state ──
  WITH b AS (
    SELECT bk.* FROM public.teleconsult_bookings bk
     WHERE bk.hospital_id = p_hospital AND bk.is_rehearsal IS NOT TRUE
       AND bk.starts_at >= v_start AND bk.starts_at < v_end
       AND (v_clin IS NULL OR bk.clinician_id = v_clin)
  ), c AS (
    SELECT b.id,
           EXISTS (SELECT 1 FROM public.teleconsult_events e WHERE e.booking_id = b.id AND e.event = 'cancelled_by_patient') AS by_patient
      FROM b WHERE b.booking_status = 'cancelled'
  )
  SELECT jsonb_build_object(
    'made', (SELECT count(*) FROM public.teleconsult_bookings bk
              WHERE bk.hospital_id = p_hospital AND bk.is_rehearsal IS NOT TRUE
                AND bk.created_at >= v_start AND bk.created_at < v_end
                AND (v_clin IS NULL OR bk.clinician_id = v_clin)),
    'appointments', (SELECT count(*) FROM b),
    'completed', (SELECT count(*) FROM b WHERE booking_status = 'completed'),
    'upcoming', (SELECT count(*) FROM b WHERE booking_status IN ('held', 'confirmed')),
    'cancelled_patient', (SELECT count(*) FROM c WHERE by_patient),
    'cancelled_staff', (SELECT count(*) FROM c WHERE NOT by_patient),
    'no_show_patient', (SELECT count(*) FROM b WHERE booking_status = 'no_show_patient'),
    'no_show_clinician', (SELECT count(*) FROM b WHERE booking_status = 'no_show_clinician'),
    'expired', (SELECT count(*) FROM b WHERE booking_status = 'expired'),
    'technical_failure', (SELECT count(*) FROM b WHERE booking_status = 'technical_failure'),
    'rescheduled', (SELECT count(*) FROM b WHERE booking_status = 'rescheduled')
  ) INTO v_bookings;

  -- ── Payment state of those appointments ──
  WITH b AS (
    SELECT bk.payment_status FROM public.teleconsult_bookings bk
     WHERE bk.hospital_id = p_hospital AND bk.is_rehearsal IS NOT TRUE
       AND bk.starts_at >= v_start AND bk.starts_at < v_end
       AND (v_clin IS NULL OR bk.clinician_id = v_clin)
  )
  SELECT jsonb_build_object(
    'paid', count(*) FILTER (WHERE payment_status = 'confirmed'),
    'waived', count(*) FILTER (WHERE payment_status = 'waived'),
    'unpaid', count(*) FILTER (WHERE payment_status IN ('unpaid', 'rejected')),
    'part_paid', count(*) FILTER (WHERE payment_status = 'underpaid'),
    'receipt_waiting', count(*) FILTER (WHERE payment_status = 'proof_submitted'),
    'refund_due', count(*) FILTER (WHERE payment_status = 'refund_due'),
    'refunded', count(*) FILTER (WHERE payment_status = 'refunded')
  ) INTO v_payments FROM b;

  -- ── Money: received by the day accepted, refunds by the day paid back ──
  WITH rec AS (
    SELECT bk.clinician_id, bk.clinician_name, pp.decided_amount AS amount, pp.for_refund,
           (pp.decided_at AT TIME ZONE 'Africa/Lagos')::date AS day
      FROM public.teleconsult_payment_proofs pp
      JOIN public.teleconsult_bookings bk ON bk.id = pp.booking_id
     WHERE pp.hospital_id = p_hospital AND bk.hospital_id = p_hospital AND bk.is_rehearsal IS NOT TRUE
       AND pp.status = 'accepted' AND pp.decided_at >= v_start AND pp.decided_at < v_end
       AND (v_clin IS NULL OR bk.clinician_id = v_clin)
  ), ref AS (
    SELECT bk.clinician_id, bk.clinician_name, bk.amount_received AS amount,
           (bk.refunded_at AT TIME ZONE 'Africa/Lagos')::date AS day
      FROM public.teleconsult_bookings bk
     WHERE bk.hospital_id = p_hospital AND bk.is_rehearsal IS NOT TRUE
       AND bk.payment_status = 'refunded' AND bk.refunded_at >= v_start AND bk.refunded_at < v_end
       AND (v_clin IS NULL OR bk.clinician_id = v_clin)
  ), clin AS (
    SELECT clinician_id, max(clinician_name) AS clinician_name FROM (
      SELECT clinician_id, clinician_name FROM rec UNION ALL SELECT clinician_id, clinician_name FROM ref) x
     GROUP BY clinician_id
  ), wk AS (
    SELECT (day - (extract(isodow FROM day)::int - 1)) AS week_start, amount, 'r' AS k FROM rec
    UNION ALL SELECT (day - (extract(isodow FROM day)::int - 1)), amount, 'f' FROM ref
  ), mo AS (
    SELECT date_trunc('month', day)::date AS month, amount, 'r' AS k FROM rec
    UNION ALL SELECT date_trunc('month', day)::date, amount, 'f' FROM ref
  )
  SELECT jsonb_build_object(
    'received', coalesce((SELECT sum(amount) FROM rec), 0),
    'received_for_refund', coalesce((SELECT sum(amount) FROM rec WHERE for_refund), 0),
    'refunds_paid', coalesce((SELECT sum(amount) FROM ref), 0),
    'net', coalesce((SELECT sum(amount) FROM rec), 0) - coalesce((SELECT sum(amount) FROM ref), 0),
    'by_clinician', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'clinician_id', cl.clinician_id, 'clinician_name', cl.clinician_name,
        'received', coalesce((SELECT sum(amount) FROM rec WHERE rec.clinician_id = cl.clinician_id), 0),
        'refunds_paid', coalesce((SELECT sum(amount) FROM ref WHERE ref.clinician_id = cl.clinician_id), 0),
        'net', coalesce((SELECT sum(amount) FROM rec WHERE rec.clinician_id = cl.clinician_id), 0)
             - coalesce((SELECT sum(amount) FROM ref WHERE ref.clinician_id = cl.clinician_id), 0))
        ORDER BY cl.clinician_name) FROM clin cl), '[]'::jsonb),
    'by_week', coalesce((SELECT jsonb_agg(jsonb_build_object('week_start', w.week_start, 'received', w.received, 'refunds_paid', w.refunded) ORDER BY w.week_start)
        FROM (SELECT week_start, coalesce(sum(amount) FILTER (WHERE k = 'r'), 0) AS received,
                     coalesce(sum(amount) FILTER (WHERE k = 'f'), 0) AS refunded FROM wk GROUP BY week_start) w), '[]'::jsonb),
    'by_month', coalesce((SELECT jsonb_agg(jsonb_build_object('month', m.month, 'received', m.received, 'refunds_paid', m.refunded) ORDER BY m.month)
        FROM (SELECT month, coalesce(sum(amount) FILTER (WHERE k = 'r'), 0) AS received,
                     coalesce(sum(amount) FILTER (WHERE k = 'f'), 0) AS refunded FROM mo GROUP BY month) m), '[]'::jsonb),
    -- Still owed today, whatever the period: by reference only.
    'refunds_owed', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'reference', o.reference, 'clinician_name', o.clinician_name, 'amount', o.amount_received, 'starts_at', o.starts_at)
        ORDER BY o.starts_at) FROM (
          SELECT bk.reference, bk.clinician_name, bk.amount_received, bk.starts_at FROM public.teleconsult_bookings bk
           WHERE bk.hospital_id = p_hospital AND bk.is_rehearsal IS NOT TRUE AND bk.payment_status = 'refund_due'
             AND (v_clin IS NULL OR bk.clinician_id = v_clin)
           ORDER BY bk.starts_at LIMIT 200) o), '[]'::jsonb),
    'refunds_owed_total', coalesce((SELECT sum(bk.amount_received) FROM public.teleconsult_bookings bk
           WHERE bk.hospital_id = p_hospital AND bk.is_rehearsal IS NOT TRUE AND bk.payment_status = 'refund_due'
             AND (v_clin IS NULL OR bk.clinician_id = v_clin)), 0)
  ) INTO v_money;

  -- ── Receipts: how long they waited (sent in the period) ──
  WITH p AS (
    SELECT pp.status, pp.created_at, pp.decided_at,
           extract(epoch FROM (pp.decided_at - pp.created_at)) / 60.0 AS mins
      FROM public.teleconsult_payment_proofs pp
      JOIN public.teleconsult_bookings bk ON bk.id = pp.booking_id
     WHERE pp.hospital_id = p_hospital AND bk.hospital_id = p_hospital AND bk.is_rehearsal IS NOT TRUE
       AND pp.created_at >= v_start AND pp.created_at < v_end
       AND (v_clin IS NULL OR bk.clinician_id = v_clin)
  )
  SELECT jsonb_build_object(
    'sent', count(*),
    'decided', count(*) FILTER (WHERE decided_at IS NOT NULL),
    'accepted', count(*) FILTER (WHERE status = 'accepted'),
    'rejected', count(*) FILTER (WHERE status = 'rejected'),
    'waiting', count(*) FILTER (WHERE decided_at IS NULL),
    'average_minutes', round(avg(mins) FILTER (WHERE decided_at IS NOT NULL))::int,
    'slowest_minutes', round(max(mins) FILTER (WHERE decided_at IS NOT NULL))::int,
    'over_2h', count(*) FILTER (WHERE mins > 120),
    'over_24h', count(*) FILTER (WHERE mins > 1440),
    'oldest_waiting_minutes', round(max(extract(epoch FROM (now() - created_at)) / 60.0) FILTER (WHERE decided_at IS NULL))::int
  ) INTO v_receipts FROM p;

  -- ── Calls for the appointments in the period ──
  WITH b AS (
    SELECT bk.id, bk.admitted_at, bk.ended_at, bk.call_mode FROM public.teleconsult_bookings bk
     WHERE bk.hospital_id = p_hospital AND bk.is_rehearsal IS NOT TRUE
       AND bk.starts_at >= v_start AND bk.starts_at < v_end
       AND (v_clin IS NULL OR bk.clinician_id = v_clin)
  )
  SELECT jsonb_build_object(
    'started', count(*) FILTER (WHERE admitted_at IS NOT NULL),
    'timed', count(*) FILTER (WHERE admitted_at IS NOT NULL AND ended_at > admitted_at),
    'average_minutes', round(avg(extract(epoch FROM (ended_at - admitted_at)) / 60.0)
                         FILTER (WHERE admitted_at IS NOT NULL AND ended_at > admitted_at))::int,
    'video', count(*) FILTER (WHERE admitted_at IS NOT NULL AND call_mode = 'video'),
    'audio', count(*) FILTER (WHERE admitted_at IS NOT NULL AND call_mode = 'audio'),
    'phone', count(*) FILTER (WHERE call_mode = 'phone'),
    'emergency_panel', (SELECT count(DISTINCT e.booking_id) FROM public.teleconsult_events e
                         WHERE e.event = 'emergency_opened' AND e.booking_id IN (SELECT id FROM b)),
    'in_person_review', (SELECT count(DISTINCT e.booking_id) FROM public.teleconsult_events e
                          WHERE e.event = 'in_person_needed' AND e.booking_id IN (SELECT id FROM b))
  ) INTO v_calls FROM b;

  -- ── Invitations made in the period (pilot) ──
  IF to_regclass('public.teleconsult_invitations') IS NOT NULL THEN
    EXECUTE $q$
      SELECT jsonb_build_object(
        'sent', count(*),
        'used', count(*) FILTER (WHERE i.used_at IS NOT NULL),
        'revoked', count(*) FILTER (WHERE i.revoked_at IS NOT NULL),
        'ran_out', count(*) FILTER (WHERE i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at <= now()),
        'open', count(*) FILTER (WHERE i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()),
        'follow_up_bookings', count(*) FILTER (WHERE i.used_at IS NOT NULL AND EXISTS (
            SELECT 1 FROM public.teleconsult_bookings bk WHERE bk.id = i.booking_id AND bk.visit_kind = 'follow_up')))
        FROM public.teleconsult_invitations i
       WHERE i.hospital_id = $1 AND i.created_at >= $2 AND i.created_at < $3
         AND ($4::text IS NULL OR i.clinician_id = $4)
    $q$ INTO v_invites USING p_hospital, v_start, v_end, v_clin;

    -- Invitations sent from a call for a follow-up (the follow-up file), when it has been run.
    SELECT c.column_name INTO v_followup_col FROM information_schema.columns c
     WHERE c.table_schema = 'public' AND c.table_name = 'teleconsult_invitations'
       AND c.column_name IN ('from_booking_id', 'followup_of', 'follow_up_of', 'source_booking_id', 'followup_booking_id')
     ORDER BY c.column_name LIMIT 1;
    IF v_followup_col IS NOT NULL THEN
      EXECUTE format($q$
        SELECT count(*) FROM public.teleconsult_invitations i
         WHERE i.hospital_id = $1 AND i.created_at >= $2 AND i.created_at < $3
           AND ($4::text IS NULL OR i.clinician_id = $4) AND i.%I IS NOT NULL
      $q$, v_followup_col) INTO v_followup USING p_hospital, v_start, v_end, v_clin;
      v_invites := v_invites || jsonb_build_object('from_calls', v_followup);
    END IF;
  END IF;

  -- ── Patient feedback given in the period (20270122100000) ──
  -- No patient name, phone or booking reference: the date and the doctor only.
  WITH f AS (
    SELECT fb.*, (fb.created_at AT TIME ZONE 'Africa/Lagos')::date AS day
      FROM public.teleconsult_feedback fb
      JOIN public.teleconsult_bookings bk ON bk.id = fb.booking_id
     WHERE fb.hospital_id = p_hospital AND bk.hospital_id = p_hospital AND bk.is_rehearsal IS NOT TRUE
       AND fb.created_at >= v_start AND fb.created_at < v_end
       AND (v_clin IS NULL OR fb.clinician_id = v_clin)
  )
  SELECT jsonb_build_object(
    'answered', count(*) FILTER (WHERE NOT skipped),
    'skipped', count(*) FILTER (WHERE skipped),
    'quality_average', round(avg(quality) FILTER (WHERE NOT skipped), 1),
    'quality_low', count(*) FILTER (WHERE quality <= 2),
    'dealt_yes', count(*) FILTER (WHERE dealt_with = 'yes'),
    'dealt_partly', count(*) FILTER (WHERE dealt_with = 'partly'),
    'dealt_no', count(*) FILTER (WHERE dealt_with = 'no'),
    'again_yes', count(*) FILTER (WHERE use_again = 'yes'),
    'again_maybe', count(*) FILTER (WHERE use_again = 'maybe'),
    'again_no', count(*) FILTER (WHERE use_again = 'no'),
    'comments', coalesce((SELECT jsonb_agg(jsonb_build_object('day', x.day, 'clinician_name', x.clinician_name, 'comment', x.comment)
        ORDER BY x.created_at DESC) FROM (
          SELECT day, clinician_name, comment, created_at FROM f WHERE comment IS NOT NULL
           ORDER BY created_at DESC LIMIT 200) x), '[]'::jsonb)
  ) INTO v_feedback FROM f;

  RETURN jsonb_build_object(
    'ok', true,
    'hospital_id', p_hospital,
    'from', p_from, 'to', p_to, 'clinician_id', v_clin,
    'generated_at', now(),
    'bookings', v_bookings,
    'payments', v_payments,
    'money', v_money,
    'receipts', v_receipts,
    'calls', v_calls,
    'invitations', v_invites,
    'feedback', v_feedback
  );
END;
$$;

-- ── Privileges (CREATE OR REPLACE keeps grants; restated for a fresh install) ─
REVOKE ALL ON FUNCTION public.app_teleconsult_feedback_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_feedback_keep() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_feedback_window() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_feedback_state(public.teleconsult_bookings) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_purge_batch(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_purge() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_purge_due() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_public_feedback_status(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_teleconsult_public_feedback(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_public_feedback_status(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_public_feedback(TEXT, TEXT, JSONB) TO anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_report(TEXT, DATE, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_report(TEXT, DATE, DATE, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
