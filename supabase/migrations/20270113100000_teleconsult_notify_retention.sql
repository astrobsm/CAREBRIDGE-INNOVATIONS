-- Teleconsultation: staff alerts and automatic deletion after the keeping period.
--
-- STAFF ALERTS (master prompt section 11, owner's choice 23 Dec: no new keys)
--   * app_teleconsult_alerts(after): what patients did lately (booked, sent a
--     receipt, cancelled, moved the time, is waiting in the call), for the
--     staff who may act on it. Polled by every open staff device; shown in the
--     bell. No patient name or detail: the booking reference and the time only.
--   * app_teleconsult_claim_alert(event): the first open staff device to see a
--     new alert claims it and gets the people to push it to. Every other device
--     is refused, so each alert is pushed once. Old alerts are never pushed.
--   * Nothing is ever sent to a patient automatically.
--
-- AUTOMATIC DELETION (owner's choice 23 Dec; the lawyer has not confirmed it)
--   * Receipt pictures: 90 days after staff accepted or rejected the receipt.
--     The payer, amount, date and bank reference are kept.
--   * Transcripts: 30 days after the note was signed. The signed note is kept.
--   * Bookings that never became a visit (expired, cancelled, moved, no-show,
--     technical failure; never signed): 1 year after the booking time, with
--     their receipts, transcript and history. Not while a refund is owed.
--   * Completed visits are part of the medical record and are not deleted.
--   * app_teleconsult_purge() does it. It runs from the staff alert poll at most
--     every 6 hours, and every night at 01:30 UTC if pg_cron is installed.
--     Each run is counted in teleconsult_purge_log (numbers only).
--   * The append-only rules (history, transcripts, receipts) still hold for
--     everybody else: only the purge function may delete, and only these rows.
--
-- Run AFTER the booking, payment, reschedule, video, clinical and hardening
-- files. Additive and safe to run again.

DO $$
BEGIN
  IF to_regclass('public.teleconsult_bookings') IS NULL THEN
    RAISE EXCEPTION 'Run 20270107100000_teleconsult_booking.sql first.';
  END IF;
  IF to_regprocedure('public.app_teleconsult_proof_image(text)') IS NULL THEN
    RAISE EXCEPTION 'Run 20270112100000_teleconsult_hardening.sql first.';
  END IF;
END $$;

-- ── The keeping periods (one place) ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.app_teleconsult_keep(p_what TEXT)
RETURNS INTERVAL
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE p_what
    WHEN 'receipt_picture' THEN interval '90 days'   -- after the receipt was decided
    WHEN 'transcript'      THEN interval '30 days'   -- after the note was signed
    WHEN 'unfinished'      THEN interval '1 year'    -- after the booking time
    WHEN 'alert'           THEN interval '30 days'   -- the push claims
  END
$$;

-- ── New columns and tables ──────────────────────────────────────────────────
ALTER TABLE public.teleconsult_payment_proofs ADD COLUMN IF NOT EXISTS image_deleted_at TIMESTAMPTZ;

-- One row per alert pushed: the claim that stops a second device pushing it.
CREATE TABLE IF NOT EXISTS public.teleconsult_alert_pushes (
  event_id BIGINT PRIMARY KEY REFERENCES public.teleconsult_events (id) ON DELETE CASCADE,
  claimed_by TEXT NOT NULL,
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.teleconsult_alert_pushes ENABLE ROW LEVEL SECURITY;

-- What each deletion run did: numbers only, no patient data.
CREATE TABLE IF NOT EXISTS public.teleconsult_purge_log (
  id BIGSERIAL PRIMARY KEY,
  at TIMESTAMPTZ NOT NULL DEFAULT now(),
  receipt_pictures INTEGER NOT NULL DEFAULT 0,
  transcripts INTEGER NOT NULL DEFAULT 0,
  bookings INTEGER NOT NULL DEFAULT 0,
  alerts INTEGER NOT NULL DEFAULT 0
);
ALTER TABLE public.teleconsult_purge_log ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS teleconsult_purge_log_at_idx ON public.teleconsult_purge_log (at);

-- The alert poll reads recent patient events.
CREATE INDEX IF NOT EXISTS teleconsult_events_patient_recent_idx
  ON public.teleconsult_events (at) WHERE actor_kind = 'patient';

REVOKE ALL ON public.teleconsult_alert_pushes FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.teleconsult_purge_log FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.teleconsult_purge_log_id_seq FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('teleconsult_alert_pushes', 'service_only', NULL, NULL, NULL, NULL),
        ('teleconsult_purge_log',    'service_only', NULL, NULL, NULL, NULL)
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- Staff may read when a picture was deleted (not the picture: see hardening).
GRANT SELECT (id, booking_id, hospital_id, payer_name, amount_claimed, paid_on, reference, note, mime, bytes,
              width, height, image_sha256, same_image_as, late, status, decided_amount, for_refund,
              decided_at, decided_by, decided_by_name, decision_note, created_at, updated_at, image_deleted_at)
  ON public.teleconsult_payment_proofs TO authenticated;

-- ── Only the purge may delete ───────────────────────────────────────────────
-- app_teleconsult_purge() sets app.teleconsult_purge for its own transaction.
-- A signed-in member cannot set it: the API runs only the functions in public.
CREATE OR REPLACE FUNCTION public.app_teleconsult_purging()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(current_setting('app.teleconsult_purge', true), '') = 'on'
$$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_events_append_only()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND public.app_teleconsult_purging() THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'The teleconsultation audit trail cannot be changed or deleted.';
END;
$$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_transcript_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND public.app_teleconsult_purging() THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'A teleconsultation transcript is never changed or deleted.';
END;
$$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_proofs_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF public.app_teleconsult_purging() THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'A teleconsultation receipt cannot be deleted.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' OR NEW.decided_at IS NOT NULL THEN
      RAISE EXCEPTION 'A new receipt starts waiting to be checked.';
    END IF;
    IF NEW.image_deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'A new receipt has its picture.';
    END IF;
    RETURN NEW;
  END IF;
  -- The purge removes the picture of a decided receipt, and nothing else.
  IF public.app_teleconsult_purging() AND OLD.status <> 'pending' AND OLD.image_deleted_at IS NULL
     AND NEW.image_deleted_at IS NOT NULL AND NEW.data = ''
     AND (to_jsonb(NEW) - 'data' - 'image_deleted_at' - 'updated_at') = (to_jsonb(OLD) - 'data' - 'image_deleted_at' - 'updated_at') THEN
    NEW.updated_at := now();
    RETURN NEW;
  END IF;
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'This receipt has already been decided.';
  END IF;
  IF NEW.booking_id IS DISTINCT FROM OLD.booking_id OR NEW.hospital_id IS DISTINCT FROM OLD.hospital_id
     OR NEW.payer_name IS DISTINCT FROM OLD.payer_name OR NEW.amount_claimed IS DISTINCT FROM OLD.amount_claimed
     OR NEW.paid_on IS DISTINCT FROM OLD.paid_on OR NEW.reference IS DISTINCT FROM OLD.reference
     OR NEW.note IS DISTINCT FROM OLD.note OR NEW.mime IS DISTINCT FROM OLD.mime OR NEW.data IS DISTINCT FROM OLD.data
     OR NEW.image_sha256 IS DISTINCT FROM OLD.image_sha256 OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.image_deleted_at IS DISTINCT FROM OLD.image_deleted_at THEN
    RAISE EXCEPTION 'What the patient sent cannot be changed.';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ── The picture, unless it has been deleted ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.app_teleconsult_proof_image(p_proof TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  p public.teleconsult_payment_proofs%ROWTYPE;
  me RECORD;
BEGIN
  SELECT * INTO p FROM public.teleconsult_payment_proofs WHERE id = p_proof;
  IF NOT FOUND THEN RAISE EXCEPTION 'That receipt was not found.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('payments', p.hospital_id);
  IF p.image_deleted_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'deleted', 'deleted_at', p.image_deleted_at);
  END IF;
  PERFORM public.app_teleconsult_log(p.booking_id, 'staff', me.id, me.name, 'receipt_viewed', NULL);
  RETURN jsonb_build_object('ok', true, 'mime', p.mime, 'data', p.data);
END;
$$;

-- ── The deletion run ────────────────────────────────────────────────────────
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
  v_gone TEXT[];
  r RECORD;
BEGIN
  -- One run at a time.
  IF NOT pg_try_advisory_xact_lock(hashtext('app_teleconsult_purge')) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'busy');
  END IF;
  PERFORM set_config('app.teleconsult_purge', 'on', true);

  -- Close lapsed holds first, so their keeping period can start.
  PERFORM public.app_teleconsult_expire(NULL);

  -- 1. Receipt pictures, 90 days after the decision.
  FOR r IN
    UPDATE public.teleconsult_payment_proofs
       SET data = '', image_deleted_at = now()
     WHERE status <> 'pending' AND image_deleted_at IS NULL
       AND decided_at < now() - public.app_teleconsult_keep('receipt_picture')
    RETURNING booking_id
  LOOP
    v_pictures := v_pictures + 1;
    PERFORM public.app_teleconsult_log(r.booking_id, 'system', NULL, NULL, 'receipt_picture_deleted', NULL);
  END LOOP;

  -- 2. Transcripts, 30 days after the note was signed.
  FOR r IN
    WITH gone AS (
      DELETE FROM public.teleconsult_transcript_parts t
       USING public.teleconsult_bookings b
       WHERE b.id = t.booking_id AND b.signed_at IS NOT NULL
         AND b.signed_at < now() - public.app_teleconsult_keep('transcript')
      RETURNING t.booking_id)
    SELECT booking_id, count(*) AS parts FROM gone GROUP BY booking_id
  LOOP
    v_transcripts := v_transcripts + 1;
    PERFORM public.app_teleconsult_log(r.booking_id, 'system', NULL, NULL, 'transcript_deleted',
      jsonb_build_object('parts', r.parts));
  END LOOP;

  -- 3. Bookings that never became a visit, 1 year after the booking time.
  SELECT coalesce(array_agg(b.id), '{}') INTO v_gone
    FROM public.teleconsult_bookings b
   WHERE b.booking_status IN ('expired', 'cancelled', 'rescheduled', 'no_show_patient', 'no_show_clinician', 'technical_failure')
     AND b.signed_at IS NULL AND b.encounter_id IS NULL
     AND b.payment_status <> 'refund_due'
     AND greatest(b.ends_at, b.updated_at) < now() - public.app_teleconsult_keep('unfinished');
  IF cardinality(v_gone) > 0 THEN
    DELETE FROM public.teleconsult_events WHERE booking_id = ANY (v_gone);
    DELETE FROM public.teleconsult_payment_proofs WHERE booking_id = ANY (v_gone);
    DELETE FROM public.teleconsult_transcript_parts WHERE booking_id = ANY (v_gone);
    DELETE FROM public.teleconsult_bookings WHERE id = ANY (v_gone);
    GET DIAGNOSTICS v_bookings = ROW_COUNT;
  END IF;

  -- 4. Old push claims.
  DELETE FROM public.teleconsult_alert_pushes WHERE at < now() - public.app_teleconsult_keep('alert');
  GET DIAGNOSTICS v_alerts = ROW_COUNT;

  INSERT INTO public.teleconsult_purge_log (receipt_pictures, transcripts, bookings, alerts)
  VALUES (v_pictures, v_transcripts, v_bookings, v_alerts);
  DELETE FROM public.teleconsult_purge_log WHERE at < now() - interval '2 years';

  PERFORM set_config('app.teleconsult_purge', 'off', true);
  RETURN jsonb_build_object('ok', true, 'receipt_pictures', v_pictures, 'transcripts', v_transcripts,
    'bookings', v_bookings, 'alerts', v_alerts);
END;
$$;

-- Runs the purge if the last run was more than 6 hours ago.
CREATE OR REPLACE FUNCTION public.app_teleconsult_purge_due()
RETURNS VOID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.teleconsult_purge_log WHERE at > now() - interval '6 hours') THEN
    PERFORM public.app_teleconsult_purge();
  END IF;
END;
$$;

-- ── Staff alerts ────────────────────────────────────────────────────────────
-- Which alerts a role sees, and who gets the push.
CREATE OR REPLACE FUNCTION public.app_teleconsult_alert_for(p_event TEXT, p_role TEXT, p_user TEXT, p_clinician TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE p_event
    WHEN 'proof_submitted'        THEN public.app_teleconsult_role_can(p_role, 'payments')
    WHEN 'patient_waiting'        THEN p_user = p_clinician
    WHEN 'reserved'               THEN p_user = p_clinician OR p_role IN ('hospital_admin', 'super_admin')
    WHEN 'cancelled_by_patient'   THEN p_user = p_clinician OR p_role IN ('hospital_admin', 'super_admin')
    WHEN 'rescheduled_by_patient' THEN p_user = p_clinician OR p_role IN ('hospital_admin', 'super_admin')
    ELSE false
  END
$$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_alerts(p_after BIGINT DEFAULT 0)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
  v_items JSONB;
BEGIN
  SELECT * INTO me FROM public.app_teleconsult_require('view', NULL);
  -- Housekeeping rides on the poll (at most every 6 hours). A failed run
  -- never stops the alerts; the next poll tries again.
  BEGIN
    PERFORM public.app_teleconsult_purge_due();
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'teleconsult purge failed: %', SQLERRM;
  END;

  SELECT coalesce(jsonb_agg(x.item ORDER BY x.id DESC), '[]'::jsonb) INTO v_items FROM (
    SELECT e.id, jsonb_build_object(
             'id', e.id, 'at', e.at, 'event', e.event, 'booking_id', b.id, 'reference', b.reference,
             'starts_at', b.starts_at, 'clinician_id', b.clinician_id, 'clinician_name', b.clinician_name,
             'for_me', b.clinician_id = me.id) AS item
      FROM public.teleconsult_events e
      JOIN public.teleconsult_bookings b ON b.id = e.booking_id
     WHERE e.actor_kind = 'patient'
       AND e.at > now() - interval '7 days'
       AND e.id > coalesce(p_after, 0)
       AND e.event IN ('reserved', 'proof_submitted', 'cancelled_by_patient', 'rescheduled_by_patient', 'patient_waiting')
       AND public.app_teleconsult_alert_for(e.event, me.role, me.id, b.clinician_id)
       AND public.app_teleconsult_hospital_ok(b.hospital_id)
     ORDER BY e.id DESC
     LIMIT 50) x;
  RETURN jsonb_build_object('ok', true, 'items', v_items);
END;
$$;

-- The first device to claim an alert pushes it. Old alerts are never pushed.
CREATE OR REPLACE FUNCTION public.app_teleconsult_claim_alert(p_event BIGINT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
  e public.teleconsult_events%ROWTYPE;
  b public.teleconsult_bookings%ROWTYPE;
  v_recipients JSONB;
BEGIN
  SELECT * INTO me FROM public.app_teleconsult_require('view', NULL);
  SELECT * INTO e FROM public.teleconsult_events WHERE id = p_event;
  IF NOT FOUND OR e.actor_kind <> 'patient'
     OR e.event NOT IN ('reserved', 'proof_submitted', 'cancelled_by_patient', 'rescheduled_by_patient', 'patient_waiting') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_an_alert');
  END IF;
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = e.booking_id;
  IF NOT public.app_teleconsult_hospital_ok(b.hospital_id)
     OR NOT public.app_teleconsult_alert_for(e.event, me.role, me.id, b.clinician_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_an_alert');
  END IF;
  IF e.at < now() - (CASE WHEN e.event = 'patient_waiting' THEN interval '20 minutes' ELSE interval '6 hours' END) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'too_old');
  END IF;
  INSERT INTO public.teleconsult_alert_pushes (event_id, claimed_by) VALUES (e.id, me.id)
  ON CONFLICT (event_id) DO NOTHING;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'taken');
  END IF;
  SELECT coalesce(jsonb_agg(DISTINCT u.id::text), '[]'::jsonb) INTO v_recipients
    FROM public.users u
   WHERE u.is_active IS TRUE
     AND (u.hospital_id::text = b.hospital_id OR u.role::text = 'super_admin' AND u.id::text = b.clinician_id)
     AND public.app_teleconsult_role_can(u.role::text, 'view')
     AND public.app_teleconsult_alert_for(e.event, u.role::text, u.id::text, b.clinician_id);
  RETURN jsonb_build_object('ok', true, 'recipients', v_recipients);
END;
$$;

-- What is kept and when deletion last ran (Settings tab, managers).
CREATE OR REPLACE FUNCTION public.app_teleconsult_retention_status(p_hospital TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
  l public.teleconsult_purge_log%ROWTYPE;
BEGIN
  SELECT * INTO me FROM public.app_teleconsult_require('manage', p_hospital);
  SELECT * INTO l FROM public.teleconsult_purge_log ORDER BY at DESC LIMIT 1;
  RETURN jsonb_build_object('ok', true,
    'receipt_picture_days', extract(day FROM public.app_teleconsult_keep('receipt_picture'))::int,
    'transcript_days', extract(day FROM public.app_teleconsult_keep('transcript'))::int,
    'unfinished_days', (extract(epoch FROM public.app_teleconsult_keep('unfinished')) / 86400)::int,
    'last_run_at', l.at,
    'last_run', CASE WHEN l.id IS NULL THEN NULL ELSE jsonb_build_object(
      'receipt_pictures', l.receipt_pictures, 'transcripts', l.transcripts, 'bookings', l.bookings) END,
    'nightly', EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron'));
END;
$$;

-- ── Privileges ──────────────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.app_teleconsult_keep(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_purging() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_purge() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_purge_due() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_alert_for(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_events_append_only() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_transcript_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_proofs_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_proof_image(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_alerts(BIGINT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_claim_alert(BIGINT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_retention_status(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_proof_image(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_alerts(BIGINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_claim_alert(BIGINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_retention_status(TEXT) TO authenticated;

-- ── Nightly run, only where pg_cron is already installed ────────────────────
-- This file does not install pg_cron. Without it the staff alert poll runs the
-- purge (at most every 6 hours) whenever a staff device is open.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    BEGIN
      EXECUTE $c$SELECT cron.schedule('teleconsult-retention', '30 1 * * *', 'SELECT public.app_teleconsult_purge()')$c$;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'pg_cron is installed but the nightly job could not be scheduled: %', SQLERRM;
    END;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
