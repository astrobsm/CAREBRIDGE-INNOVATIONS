-- ============================================================================
-- Home care: accept the application FIRST, then the assessment-visit fee.
--
-- The owner reversed the order of 20261221100000_home_care_assessment_fee.sql
-- on 14 Dec 2026:
--   1. Staff accept the application (the draft enrolment is made).
--   2. On the enrolment page they set the DAY and TIME of the home
--      assessment visit and send it, with the fee and the bank details, on
--      WhatsApp.
--   3. When the fee is received (a receipt on the application's fee page,
--      or paid another way) staff confirm it, and only then is the visit
--      confirmed.
--
-- So the applications guard changes in two ways, and nothing else:
--   - accepting no longer needs the fee confirmed;
--   - an ACCEPTED application may still have its fee confirmed (once,
--     awaiting -> confirmed, as before). Nothing else about an accepted
--     application can change: not its status, patient or enrolment.
-- A declined application stays closed. Everything else in the guard is as
-- in 20261221100000_home_care_assessment_fee.sql.
--
-- Needs, first: 20261221100000_home_care_assessment_fee.sql.
-- Idempotent (CREATE OR REPLACE): safe to run and to re-run. Run by hand in
-- the Supabase SQL editor.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.app_home_care_applications_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me TEXT;
BEGIN
  IF to_regprocedure('public.app_user_id()') IS NOT NULL THEN
    EXECUTE 'SELECT public.app_user_id()' INTO v_me;
  END IF;
  NEW.updated_at := now();
  IF OLD.status = 'declined' THEN
    RAISE EXCEPTION 'This application has already been decided.' USING ERRCODE = '22023';
  END IF;
  IF OLD.status = 'accepted' THEN
    -- Only the fee may still change (confirmed once); the decision stands.
    IF NEW.status IS DISTINCT FROM 'accepted' OR NEW.fee_status IS NOT DISTINCT FROM OLD.fee_status THEN
      RAISE EXCEPTION 'This application has already been decided.' USING ERRCODE = '22023';
    END IF;
    NEW.patient_id := OLD.patient_id;
    NEW.enrolment_id := OLD.enrolment_id;
    NEW.decision_note := OLD.decision_note;
    NEW.reviewed_by_name := OLD.reviewed_by_name;
  END IF;
  IF OLD.status = 'spam' AND NEW.status NOT IN ('spam', 'pending') THEN
    RAISE EXCEPTION 'Put the application back to pending before deciding it.' USING ERRCODE = '22023';
  END IF;
  IF NEW.status = 'declined' AND coalesce(btrim(NEW.decision_note), '') = '' THEN
    RAISE EXCEPTION 'Give a reason for declining the application.' USING ERRCODE = '22023';
  END IF;
  IF NEW.status = 'accepted' AND (NEW.patient_id IS NULL OR NEW.enrolment_id IS NULL) THEN
    RAISE EXCEPTION 'An accepted application must be linked to the patient and the enrolment.' USING ERRCODE = '22023';
  END IF;

  -- The assessment fee: confirmed once, never by the page. (Accepting no
  -- longer waits for it.)
  NEW.assessment_fee := OLD.assessment_fee;
  NEW.fee_token_hash := OLD.fee_token_hash;
  IF NEW.fee_status IS DISTINCT FROM OLD.fee_status THEN
    IF OLD.fee_status <> 'awaiting' OR NEW.fee_status <> 'confirmed' THEN
      RAISE EXCEPTION 'The assessment fee can only be confirmed, once.' USING ERRCODE = '22023';
    END IF;
    IF coalesce(btrim(NEW.fee_note), '') = ''
       AND NOT EXISTS (SELECT 1 FROM public.home_care_payment_proofs pp
                        WHERE pp.application_id = OLD.id AND pp.purpose = 'assessment_fee' AND pp.status = 'confirmed') THEN
      RAISE EXCEPTION 'Confirm a receipt the family uploaded, or say how the assessment fee was paid.' USING ERRCODE = '22023';
    END IF;
    NEW.fee_confirmed_at := now();
    NEW.fee_confirmed_by := coalesce(v_me, NEW.fee_confirmed_by);
    NEW.fee_note := nullif(btrim(coalesce(NEW.fee_note, '')), '');
  ELSE
    NEW.fee_confirmed_at := OLD.fee_confirmed_at;
    NEW.fee_confirmed_by := OLD.fee_confirmed_by;
    NEW.fee_confirmed_by_name := OLD.fee_confirmed_by_name;
    NEW.fee_note := OLD.fee_note;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.reviewed_at := now();
    NEW.reviewed_by := coalesce(v_me, NEW.reviewed_by);
  ELSE
    NEW.reviewed_at := OLD.reviewed_at;
    NEW.reviewed_by := OLD.reviewed_by;
  END IF;
  IF NEW.status <> 'accepted' THEN
    NEW.patient_id := NULL;
    NEW.enrolment_id := NULL;
  END IF;
  NEW.id := OLD.id;
  NEW.reference := OLD.reference;
  NEW.hospital_id := OLD.hospital_id;
  NEW.patient_name := OLD.patient_name;
  NEW.contact_phone := OLD.contact_phone;
  NEW.applicant_role := OLD.applicant_role;
  NEW.applicant_name := OLD.applicant_name;
  NEW.applicant_phone := OLD.applicant_phone;
  NEW.care_needs := OLD.care_needs;
  NEW.lga := OLD.lga;
  NEW.state := OLD.state;
  NEW.payload := OLD.payload;
  NEW.content_hash := OLD.content_hash;
  NEW.consent_version := OLD.consent_version;
  NEW.signer_name := OLD.signer_name;
  NEW.submitted_at := OLD.submitted_at;
  NEW.ip := OLD.ip;
  NEW.user_agent := OLD.user_agent;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.app_home_care_applications_guard() FROM PUBLIC;

COMMENT ON FUNCTION public.app_home_care_applications_guard() IS
  'Home-care applications: decisions once; the assessment fee confirmed once, before or after acceptance (owner, 14 Dec 2026: accept first, then the fee).';
