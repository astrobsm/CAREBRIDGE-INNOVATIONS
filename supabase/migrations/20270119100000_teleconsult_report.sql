-- Teleconsultation: the Report tab (read-only).
--
-- app_teleconsult_report(hospital, from, to, clinician) returns, for the Lagos
-- dates from..to (both included) and optionally one clinician:
--   * bookings:    appointments in the period by final state; bookings made in it
--   * payments:    the payment state of those appointments
--   * money:       received (accepted receipts, by the day they were accepted),
--                  refunds paid back (by the day they were marked refunded),
--                  per clinician, per week and per month; refunds still owed
--   * receipts:    how long receipts waited to be checked
--   * calls:       started, length, video/audio/phone, emergency panel, in-person
--   * invitations: sent, used, revoked, ran out (pilot)
--
-- Practice bookings (is_rehearsal) are ALWAYS left out. No patient names, phones
-- or reasons: counts, money, clinician names and booking references only.
--
-- Who may ask: the teleconsult 'payments' roles (hospital admin, accountant,
-- surgeon, plastic surgeon, consultant; super admin), because the report is
-- mostly money. It changes nothing.
--
-- Run AFTER 20270117100000_teleconsult_rehearsal.sql. Safe to run again.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'teleconsult_bookings' AND column_name = 'is_rehearsal'
  ) THEN
    RAISE EXCEPTION 'Run 20270117100000_teleconsult_rehearsal.sql first (then this file).';
  END IF;
END $$;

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
    'invitations', v_invites
  );
END;
$$;

REVOKE ALL ON FUNCTION public.app_teleconsult_report(TEXT, DATE, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_report(TEXT, DATE, DATE, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
