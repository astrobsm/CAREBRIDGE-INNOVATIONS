-- Home care: the family's own receipts (acknowledgement of payment).
--
-- Run AFTER 20261221100000_home_care_assessment_fee.sql. No new table and no
-- new grant to anon: the two anonymous functions that file made answer with a
-- little more, so the family can download the same receipt PDF staff share.
--
--   app_home_care_apply_fee     (fee page)  + 'receipt': once the fee is
--                               confirmed, the facts printed on it (the newest
--                               confirmed receipt, or the fee and the note);
--   app_home_care_link_payment  (plan link) + 'payments': the payments
--                               recorded on the enrolment (not voided), with
--                               the payer of an uploaded receipt.
--
-- Payments are read from the enrolment as last synced from the practice's
-- devices: a payment recorded offline appears once that device syncs.
-- The two functions are otherwise unchanged. Idempotent.

-- The facts on the assessment-fee receipt, or NULL until the fee is confirmed.
-- Mirrors ackFromApplication (src/domains/home-care/receipt.ts).
CREATE OR REPLACE FUNCTION public.app_home_care_fee_receipt(a public.home_care_applications)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE WHEN a.fee_status IS DISTINCT FROM 'confirmed' THEN NULL ELSE jsonb_build_object(
    'applicant_name', CASE WHEN coalesce(a.payload #>> '{applicant,role}', '') <> 'patient'
                           THEN nullif(btrim(coalesce(a.payload #>> '{applicant,name}', '')), '') END,
    'fee', coalesce(a.assessment_fee, (public.app_home_care_fee_settings() ->> 'assessment_fee')::numeric),
    'confirmed_at', a.fee_confirmed_at,
    'confirmed_by_name', a.fee_confirmed_by_name,
    'note', a.fee_note,
    'proof', (SELECT jsonb_build_object('payer_name', pp.payer_name, 'amount', pp.amount, 'paid_on', pp.paid_on,
                                        'reference', pp.reference, 'decided_by_name', pp.decided_by_name)
                FROM public.home_care_payment_proofs pp
               WHERE pp.application_id = a.id AND pp.purpose = 'assessment_fee' AND pp.status = 'confirmed'
               ORDER BY coalesce(pp.decided_at, pp.created_at) DESC
               LIMIT 1)) END
$$;

-- The enrolment's recorded payments (not voided), oldest first, with the payer
-- of the uploaded receipt each came from. Keys as the app keeps them.
CREATE OR REPLACE FUNCTION public.app_home_care_link_payment_list(p_enrolment TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', p ->> 'id', 'amount', (p ->> 'amount')::numeric, 'date', p ->> 'date', 'method', p ->> 'method',
           'reference', p ->> 'reference', 'receivedByName', p ->> 'receivedByName', 'recordedAt', p ->> 'recordedAt',
           'note', p ->> 'note',
           'payerName', (SELECT pp.payer_name FROM public.home_care_payment_proofs pp
                          WHERE pp.enrolment_id = e.id AND pp.payment_id = p ->> 'id' AND pp.status = 'confirmed'
                          ORDER BY pp.decided_at DESC NULLS LAST LIMIT 1))
           ORDER BY p ->> 'recordedAt', p ->> 'id'), '[]'::jsonb)
    FROM public.home_care_enrolments e
   CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.payments) = 'array' THEN e.payments ELSE '[]'::jsonb END) p
   WHERE p_enrolment IS NOT NULL AND e.id = p_enrolment
     AND jsonb_typeof(p) = 'object' AND jsonb_typeof(p -> 'amount') = 'number'
     AND coalesce(p ->> 'id', '') <> '' AND (p ->> 'voidedAt') IS NULL
$$;

-- ── Anonymous: the application's fee page (+ 'receipt') ─────────────────────
CREATE OR REPLACE FUNCTION public.app_home_care_apply_fee(p_reference TEXT, p_token TEXT, p_proof JSONB DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c RECORD;
  a public.home_care_applications%ROWTYPE;
  v_ip TEXT;
  v_bad INTEGER;
  v_problem TEXT;
  v_count INTEGER;
  v_ref TEXT := upper(btrim(coalesce(p_reference, '')));
  c_max_proofs CONSTANT INTEGER := 5;
  c_max_refused CONSTANT INTEGER := 20;
BEGIN
  SELECT * INTO c FROM public.app_home_care_client();
  v_ip := coalesce(c.ip, 'unknown');
  SELECT count(*) INTO v_bad FROM public.home_care_intake_log
   WHERE form = 'apply_fee' AND NOT ok AND ip = v_ip AND at > now() - interval '1 hour';
  IF v_bad >= c_max_refused THEN
    RETURN jsonb_build_object('ok', false, 'error', 'rate_limited');
  END IF;

  IF v_ref !~ '^HC-[A-HJ-NP-Z2-9]{6}$' OR coalesce(p_token, '') !~ '^[0-9a-f]{64}$' THEN
    INSERT INTO public.home_care_intake_log (form, ok, reason, ip, user_agent) VALUES ('apply_fee', false, 'invalid', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO a FROM public.home_care_applications
   WHERE reference = v_ref AND fee_token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
   FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.home_care_intake_log (form, ok, reason, ip, user_agent) VALUES ('apply_fee', false, 'invalid', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;

  IF p_proof IS NOT NULL THEN
    IF a.status IN ('declined', 'spam') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'closed');
    END IF;
    IF a.fee_status <> 'awaiting' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'already_confirmed');
    END IF;
    v_problem := public.app_home_care_payment_proof_problem(p_proof);
    IF v_problem IS NOT NULL THEN
      INSERT INTO public.home_care_intake_log (form, ok, reason, ip, user_agent, reference) VALUES ('apply_fee', false, 'bad_payload', v_ip, c.user_agent, a.reference);
      RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
    END IF;
    SELECT count(*) INTO v_count FROM public.home_care_payment_proofs WHERE application_id = a.id AND purpose = 'assessment_fee';
    IF v_count >= c_max_proofs THEN
      RETURN jsonb_build_object('ok', false, 'error', 'too_many', 'max', c_max_proofs);
    END IF;
    INSERT INTO public.home_care_payment_proofs (purpose, application_id, patient_id, hospital_id, payer_name, amount, paid_on, reference, note,
                                                 mime, data, bytes, width, height, ip, user_agent)
    VALUES ('assessment_fee', a.id, a.patient_id, a.hospital_id, btrim(p_proof ->> 'payerName'), (p_proof ->> 'amount')::numeric,
            (p_proof ->> 'paidOn')::date, nullif(btrim(coalesce(p_proof ->> 'reference', '')), ''), nullif(btrim(coalesce(p_proof ->> 'note', '')), ''),
            p_proof ->> 'mime', p_proof ->> 'data', octet_length(decode(p_proof ->> 'data', 'base64')),
            (p_proof ->> 'width')::numeric::integer, (p_proof ->> 'height')::numeric::integer, c.ip, c.user_agent);
    INSERT INTO public.home_care_intake_log (form, ok, reason, ip, user_agent, reference) VALUES ('apply_fee', true, 'proof', v_ip, c.user_agent, a.reference);
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'reference', a.reference,
    'patient_name', a.patient_name,
    'submitted_at', a.submitted_at,
    'status', CASE WHEN a.status = 'spam' THEN 'pending' ELSE a.status END,
    'fee_status', a.fee_status,
    'assessment_fee', a.assessment_fee,
    'fee', public.app_home_care_fee_settings(),
    'proofs', public.app_home_care_proof_list(a.id, NULL),
    'receipt', public.app_home_care_fee_receipt(a));
END;
$$;

-- ── Anonymous: payment proofs on the patient's plan link (+ 'payments') ─────
CREATE OR REPLACE FUNCTION public.app_home_care_link_payment(p_token TEXT, p_pin TEXT, p_proof JSONB DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s public.home_care_shares%ROWTYPE;
  c RECORD;
  v_err JSONB;
  v_problem TEXT;
  v_count INTEGER;
  c_max_proofs CONSTANT INTEGER := 10;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_home_care_client();
  SELECT * INTO s FROM public.home_care_shares WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  v_err := public.app_home_care_link_gate(s, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;
  UPDATE public.home_care_shares SET failed_pin_attempts = 0, locked_until = NULL WHERE id = s.id;
  IF s.kind <> 'patient' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_available');
  END IF;

  IF p_proof IS NOT NULL THEN
    v_problem := public.app_home_care_payment_proof_problem(p_proof);
    IF v_problem IS NOT NULL THEN
      INSERT INTO public.home_care_share_access_log (share_id, ok, reason, ip, user_agent) VALUES (s.id, false, 'proof_bad_payload', c.ip, c.user_agent);
      RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
    END IF;
    SELECT count(*) INTO v_count FROM public.home_care_payment_proofs WHERE share_id = s.id;
    IF v_count >= c_max_proofs THEN
      RETURN jsonb_build_object('ok', false, 'error', 'too_many', 'max', c_max_proofs);
    END IF;
    INSERT INTO public.home_care_payment_proofs (purpose, enrolment_id, share_id, patient_id, hospital_id, payer_name, amount, paid_on, reference, note,
                                                 mime, data, bytes, width, height, ip, user_agent)
    VALUES ('plan_fees', s.enrolment_id, s.id, s.patient_id, s.hospital_id, btrim(p_proof ->> 'payerName'), (p_proof ->> 'amount')::numeric,
            (p_proof ->> 'paidOn')::date, nullif(btrim(coalesce(p_proof ->> 'reference', '')), ''), nullif(btrim(coalesce(p_proof ->> 'note', '')), ''),
            p_proof ->> 'mime', p_proof ->> 'data', octet_length(decode(p_proof ->> 'data', 'base64')),
            (p_proof ->> 'width')::numeric::integer, (p_proof ->> 'height')::numeric::integer, c.ip, c.user_agent);
    INSERT INTO public.home_care_share_access_log (share_id, ok, reason, ip, user_agent) VALUES (s.id, true, 'payment_proof', c.ip, c.user_agent);
  END IF;

  RETURN jsonb_build_object('ok', true, 'proofs', public.app_home_care_proof_list(NULL, s.enrolment_id),
                            'payments', public.app_home_care_link_payment_list(s.enrolment_id));
END;
$$;

REVOKE ALL ON FUNCTION public.app_home_care_fee_receipt(public.home_care_applications) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_link_payment_list(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_apply_fee(TEXT, TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_link_payment(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_home_care_apply_fee(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_home_care_link_payment(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;
