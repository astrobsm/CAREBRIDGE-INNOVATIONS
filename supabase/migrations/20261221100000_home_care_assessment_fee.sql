-- ============================================================================
-- Home care: the assessment fee and proof of payment.
--
-- The owner's flow (14 Dec 2026):
--   1. A family sends the open application (/home-care-apply). The page then
--      welcomes them and shows the HOME ASSESSMENT FEE (Settings, default
--      N30,000) and the practice's bank account.
--   2. They pay and upload a picture of the receipt (on that page at once, or
--      later from the private link the page gives them).
--   3. Staff check the bank and CONFIRM the fee. An application cannot be
--      accepted (no enrolment, no assessment visit) until the fee is
--      confirmed. Staff can also confirm a fee paid another way (cash, POS)
--      by saying how it was paid.
--   4. The assessment is done at the patient's home; the plan and its fees go
--      out on the patient's plan link straight after.
--   5. The family pays the plan fees and uploads the receipt on the plan
--      link. Staff confirm it (it is recorded as a payment) and care starts at
--      once when everything else is in place. The N30,000 is separate: it is
--      NOT deducted from the plan fees (owner, 14 Dec 2026).
--
-- New table (classified in supabase/manual/20261020100000_hospital_scoping.sql
-- through app_private.hospital_scoping_classes, class 'patient'):
--   home_care_payment_proofs   a picture of a receipt and what the payer says
--                              (amount, date, reference, name); purpose
--                              'assessment_fee' (an application) or
--                              'plan_fees' (an enrolment's patient link);
--                              pending -> confirmed | rejected (a reason).
--
-- home_care_applications gains: assessment_fee (the fee quoted when it was
-- sent), fee_token_hash (the private link to come back and upload), and
-- fee_status awaiting | confirmed | not_required, with who confirmed it, when,
-- and how (fee_note). Applications sent before this file have no private link
-- and are 'awaiting': staff confirm their fee with a note.
--
-- anon gains two functions (and app_home_care_apply_submit now also returns
-- the fee, the account and the private link's token):
--   app_home_care_apply_fee(p_reference, p_token, p_proof)  the application's fee page
--   app_home_care_link_payment(p_token, p_pin, p_proof)     the plan link's payment proofs
--
-- Needs, first: 20261205120000_home_care.sql, 20261206100000_home_care_applications.sql,
-- 20261206140000_home_care_visits.sql, 20261208100000_home_care_settings_photos_reports.sql.
--
-- Additive and idempotent: safe to run and to re-run. Run by hand in the
-- Supabase SQL editor.
-- ============================================================================

-- ── Applications: the fee ───────────────────────────────────────────────────
ALTER TABLE public.home_care_applications ADD COLUMN IF NOT EXISTS assessment_fee NUMERIC;
ALTER TABLE public.home_care_applications ADD COLUMN IF NOT EXISTS fee_token_hash TEXT;
ALTER TABLE public.home_care_applications ADD COLUMN IF NOT EXISTS fee_status TEXT NOT NULL DEFAULT 'awaiting';
ALTER TABLE public.home_care_applications ADD COLUMN IF NOT EXISTS fee_confirmed_at TIMESTAMPTZ;
ALTER TABLE public.home_care_applications ADD COLUMN IF NOT EXISTS fee_confirmed_by TEXT;
ALTER TABLE public.home_care_applications ADD COLUMN IF NOT EXISTS fee_confirmed_by_name TEXT;
ALTER TABLE public.home_care_applications ADD COLUMN IF NOT EXISTS fee_note TEXT;
ALTER TABLE public.home_care_applications DROP CONSTRAINT IF EXISTS home_care_applications_fee_status_chk;
ALTER TABLE public.home_care_applications ADD CONSTRAINT home_care_applications_fee_status_chk
  CHECK (fee_status IN ('awaiting', 'confirmed', 'not_required'));
ALTER TABLE public.home_care_applications DROP CONSTRAINT IF EXISTS home_care_applications_fee_token_chk;
ALTER TABLE public.home_care_applications ADD CONSTRAINT home_care_applications_fee_token_chk
  CHECK (fee_token_hash IS NULL OR fee_token_hash ~ '^[0-9a-f]{64}$');
ALTER TABLE public.home_care_applications DROP CONSTRAINT IF EXISTS home_care_applications_fee_note_chk;
ALTER TABLE public.home_care_applications ADD CONSTRAINT home_care_applications_fee_note_chk
  CHECK (length(coalesce(fee_note, '')) <= 300);

-- The fee page's attempts are counted in the intake log (form 'apply_fee').
ALTER TABLE public.home_care_intake_log DROP CONSTRAINT IF EXISTS home_care_intake_log_form_chk;
ALTER TABLE public.home_care_intake_log ADD CONSTRAINT home_care_intake_log_form_chk CHECK (form IN ('apply', 'join', 'apply_fee'));

-- ── Proof of payment ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.home_care_payment_proofs (
  id               TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  purpose          TEXT NOT NULL,                     -- assessment_fee | plan_fees
  application_id   TEXT,                              -- assessment_fee
  enrolment_id     TEXT,                              -- plan_fees
  share_id         TEXT,                              -- plan_fees: the patient link it came through
  patient_id       TEXT,
  hospital_id      TEXT,
  payer_name       TEXT NOT NULL,
  amount           NUMERIC NOT NULL,
  paid_on          DATE NOT NULL,
  reference        TEXT,
  note             TEXT,
  mime             TEXT NOT NULL,
  data             TEXT NOT NULL,                     -- base64, no data: prefix
  bytes            INTEGER NOT NULL,
  width            INTEGER,
  height           INTEGER,
  status           TEXT NOT NULL DEFAULT 'pending',
  decided_at       TIMESTAMPTZ,
  decided_by       TEXT,
  decided_by_name  TEXT,
  decision_note    TEXT,
  payment_id       TEXT,                              -- plan_fees: the payment recorded on the enrolment
  ip               TEXT,
  user_agent       TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT home_care_payment_proofs_purpose_chk CHECK (
    (purpose = 'assessment_fee' AND application_id IS NOT NULL)
    OR (purpose = 'plan_fees' AND enrolment_id IS NOT NULL AND share_id IS NOT NULL)),
  CONSTRAINT home_care_payment_proofs_status_chk CHECK (status IN ('pending', 'confirmed', 'rejected')),
  CONSTRAINT home_care_payment_proofs_mime_chk CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT home_care_payment_proofs_size_chk CHECK (bytes BETWEEN 1 AND 300000 AND length(data) <= 400000),
  CONSTRAINT home_care_payment_proofs_amount_chk CHECK (amount > 0 AND amount <= 100000000),
  CONSTRAINT home_care_payment_proofs_text_chk CHECK (
    length(payer_name) BETWEEN 2 AND 120 AND length(coalesce(reference, '')) <= 80
    AND length(coalesce(note, '')) <= 300 AND length(coalesce(decision_note, '')) <= 300),
  CONSTRAINT home_care_payment_proofs_rejected_chk CHECK (status <> 'rejected' OR length(btrim(coalesce(decision_note, ''))) > 0)
);
CREATE INDEX IF NOT EXISTS idx_home_care_payment_proofs_application ON public.home_care_payment_proofs (application_id, created_at);
CREATE INDEX IF NOT EXISTS idx_home_care_payment_proofs_enrolment ON public.home_care_payment_proofs (enrolment_id, created_at);
CREATE INDEX IF NOT EXISTS idx_home_care_payment_proofs_status ON public.home_care_payment_proofs (status, created_at);

-- ── Server-side rules ───────────────────────────────────────────────────────

-- An application: as before (20261206100000_home_care_applications.sql), and
-- the fee: confirmed once, never by the page; accepting needs it confirmed
-- (or not required). What the applicant sent and the fee quoted never change.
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
  IF OLD.status IN ('accepted', 'declined') THEN
    RAISE EXCEPTION 'This application has already been decided.' USING ERRCODE = '22023';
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

  -- The assessment fee.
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
  IF NEW.status = 'accepted' AND NEW.fee_status NOT IN ('confirmed', 'not_required') THEN
    RAISE EXCEPTION 'Confirm the assessment fee before accepting the application.' USING ERRCODE = '22023';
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

-- A proof: only the decision changes, once (pending -> confirmed | rejected
-- with a reason). What the payer sent never changes.
CREATE OR REPLACE FUNCTION public.app_home_care_payment_proofs_guard()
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
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status <> 'pending' OR NEW.status NOT IN ('confirmed', 'rejected') THEN
      RAISE EXCEPTION 'This receipt has already been checked.' USING ERRCODE = '22023';
    END IF;
    IF NEW.status = 'rejected' AND coalesce(btrim(NEW.decision_note), '') = '' THEN
      RAISE EXCEPTION 'Say why the receipt is not accepted (the family sees it).' USING ERRCODE = '22023';
    END IF;
    NEW.decided_at := now();
    NEW.decided_by := coalesce(v_me, NEW.decided_by);
  ELSIF OLD.status <> 'pending' THEN
    -- After the decision only the payment it became may still be linked.
    NEW.decided_at := OLD.decided_at;
    NEW.decided_by := OLD.decided_by;
    NEW.decided_by_name := OLD.decided_by_name;
    NEW.decision_note := OLD.decision_note;
    NEW.payment_id := coalesce(OLD.payment_id, NEW.payment_id);
  ELSE
    NEW.decided_at := OLD.decided_at;
    NEW.decided_by := OLD.decided_by;
  END IF;
  NEW.id := OLD.id;
  NEW.purpose := OLD.purpose;
  NEW.application_id := OLD.application_id;
  NEW.enrolment_id := OLD.enrolment_id;
  NEW.share_id := OLD.share_id;
  NEW.patient_id := OLD.patient_id;
  NEW.hospital_id := OLD.hospital_id;
  NEW.payer_name := OLD.payer_name;
  NEW.amount := OLD.amount;
  NEW.paid_on := OLD.paid_on;
  NEW.reference := OLD.reference;
  NEW.note := OLD.note;
  NEW.mime := OLD.mime;
  NEW.data := OLD.data;
  NEW.bytes := OLD.bytes;
  NEW.width := OLD.width;
  NEW.height := OLD.height;
  NEW.ip := OLD.ip;
  NEW.user_agent := OLD.user_agent;
  NEW.created_at := OLD.created_at;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS app_home_care_payment_proofs_guard ON public.home_care_payment_proofs;
CREATE TRIGGER app_home_care_payment_proofs_guard
  BEFORE UPDATE ON public.home_care_payment_proofs
  FOR EACH ROW EXECUTE FUNCTION public.app_home_care_payment_proofs_guard();

-- ── Privileges ──────────────────────────────────────────────────────────────
REVOKE ALL ON public.home_care_payment_proofs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.home_care_payment_proofs TO service_role;
GRANT SELECT ON public.home_care_payment_proofs TO authenticated;
GRANT UPDATE (status, decision_note, decided_by, decided_by_name, payment_id) ON public.home_care_payment_proofs TO authenticated;
GRANT UPDATE (fee_status, fee_note, fee_confirmed_by_name) ON public.home_care_applications TO authenticated;

-- ── Row level security (as home_care_applications) ──────────────────────────
DO $$
DECLARE
  scoped BOOLEAN := false;
BEGIN
  IF to_regclass('app_private.access_policy_state') IS NOT NULL
     AND to_regprocedure('public.app_can_access_patient(text,text)') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM app_private.access_policy_state WHERE hospital_scoped IS TRUE)'
      INTO scoped;
  END IF;

  ALTER TABLE public.home_care_payment_proofs ENABLE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS app_members_all ON public.home_care_payment_proofs;
  DROP POLICY IF EXISTS app_scoped_all ON public.home_care_payment_proofs;
  IF scoped THEN
    CREATE POLICY app_scoped_all ON public.home_care_payment_proofs FOR ALL TO authenticated
      USING (public.app_can_access_patient(patient_id::text, hospital_id::text))
      WITH CHECK (public.app_can_access_patient(patient_id::text, hospital_id::text));
  ELSE
    CREATE POLICY app_members_all ON public.home_care_payment_proofs FOR ALL TO authenticated
      USING (public.is_app_member()) WITH CHECK (public.is_app_member());
  END IF;

  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('home_care_payment_proofs', 'patient', 'patient_id', 'hospital_id', NULL, NULL)
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- Only the SECURITY DEFINER functions insert; no client deletes anything.
DROP POLICY IF EXISTS app_home_care_payment_proofs_no_insert ON public.home_care_payment_proofs;
CREATE POLICY app_home_care_payment_proofs_no_insert ON public.home_care_payment_proofs AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (false);
DROP POLICY IF EXISTS app_home_care_payment_proofs_no_delete ON public.home_care_payment_proofs;
CREATE POLICY app_home_care_payment_proofs_no_delete ON public.home_care_payment_proofs AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

-- ── Internal helpers (not callable by anon or members) ──────────────────────

-- The practice's home-care settings for the open forms' hospital: the
-- assessment fee and the bank account. Blank bank fields mean "the built-in
-- account" (DEFAULT_SETTINGS in src/domains/home-care/settings.ts).
CREATE OR REPLACE FUNCTION public.app_home_care_fee_settings()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_hospital TEXT;
  s JSONB := '{}'::jsonb;
  v_fee NUMERIC := 30000;
  v_raw TEXT;
BEGIN
  SELECT hospital_id INTO v_hospital FROM public.home_care_public_config WHERE id;
  IF to_regclass('public.home_care_settings') IS NOT NULL THEN
    EXECUTE 'SELECT settings FROM public.home_care_settings WHERE id = $1' INTO s
      USING coalesce(nullif(btrim(coalesce(v_hospital, '')), ''), 'practice');
  END IF;
  s := coalesce(s, '{}'::jsonb);
  v_raw := s ->> 'assessmentFee';
  IF v_raw IS NOT NULL AND v_raw ~ '^\d{1,9}(\.\d{1,2})?$' THEN
    v_fee := v_raw::numeric;
  END IF;
  RETURN jsonb_build_object(
    'assessment_fee', v_fee,
    'bank_name', nullif(btrim(coalesce(s ->> 'bankName', '')), ''),
    'account_name', nullif(btrim(coalesce(s ->> 'accountName', '')), ''),
    'account_number', nullif(btrim(coalesce(s ->> 'accountNumber', '')), ''));
END;
$$;

-- What is wrong with a proof of payment, or NULL. Mirrors
-- src/domains/home-care/paymentProof.ts (proofPayloadProblem).
CREATE OR REPLACE FUNCTION public.app_home_care_payment_proof_problem(p JSONB)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  k TEXT;
  v_data TEXT;
  v_bin BYTEA;
  v_day DATE;
  v_amount NUMERIC;
BEGIN
  IF public.app_home_care_jt(p) <> 'object' THEN RETURN 'not an object'; END IF;
  IF octet_length(p::text) > 420000 THEN RETURN 'too large'; END IF;
  FOR k IN SELECT jsonb_object_keys(p) LOOP
    IF k NOT IN ('v', 'payerName', 'amount', 'paidOn', 'reference', 'note', 'mime', 'data', 'width', 'height') THEN
      RETURN 'unknown field ' || left(k, 40);
    END IF;
  END LOOP;
  IF NOT public.app_home_care_str_ok(p -> 'payerName', 2, 120) THEN RETURN 'payer'; END IF;
  v_amount := public.app_home_care_num(p -> 'amount');
  IF v_amount IS NULL OR v_amount <= 0 OR v_amount > 100000000 THEN RETURN 'amount'; END IF;
  v_day := public.app_home_care_day(p -> 'paidOn');
  IF v_day IS NULL OR v_day > (now() AT TIME ZONE 'Africa/Lagos')::date + 1 OR v_day < (now() AT TIME ZONE 'Africa/Lagos')::date - 90 THEN
    RETURN 'date';
  END IF;
  IF NOT public.app_home_care_opt_str(p -> 'reference', 80) THEN RETURN 'reference'; END IF;
  IF NOT public.app_home_care_opt_str(p -> 'note', 300) THEN RETURN 'note'; END IF;
  IF coalesce(p ->> 'mime', '') NOT IN ('image/jpeg', 'image/png', 'image/webp') THEN RETURN 'mime'; END IF;
  IF NOT (public.app_home_care_visit_num_ok(p -> 'width', 1, 8000) AND public.app_home_care_visit_num_ok(p -> 'height', 1, 8000)) THEN
    RETURN 'dimensions';
  END IF;
  IF public.app_home_care_jt(p -> 'data') <> 'string' THEN RETURN 'data'; END IF;
  v_data := p ->> 'data';
  IF length(v_data) > 400000 THEN RETURN 'too large'; END IF;
  IF length(v_data) < 200 OR length(v_data) % 4 <> 0 OR v_data !~ '^[A-Za-z0-9+/]+={0,2}$' THEN RETURN 'data'; END IF;
  BEGIN
    v_bin := decode(v_data, 'base64');
  EXCEPTION WHEN OTHERS THEN
    RETURN 'data';
  END;
  IF octet_length(v_bin) > 300000 THEN RETURN 'too large'; END IF;
  IF NOT public.app_home_care_image_magic_ok(v_bin, p ->> 'mime') THEN RETURN 'not an image'; END IF;
  RETURN NULL;
END;
$$;

-- The proofs as the payer's page lists them (never the picture).
CREATE OR REPLACE FUNCTION public.app_home_care_proof_list(p_application TEXT, p_enrolment TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', pp.id, 'status', pp.status, 'amount', pp.amount, 'paid_on', pp.paid_on, 'reference', pp.reference,
           'sent_at', pp.created_at, 'decision_note', CASE WHEN pp.status = 'rejected' THEN pp.decision_note END)
           ORDER BY pp.created_at DESC), '[]'::jsonb)
    FROM public.home_care_payment_proofs pp
   WHERE (p_application IS NOT NULL AND pp.purpose = 'assessment_fee' AND pp.application_id = p_application)
      OR (p_enrolment IS NOT NULL AND pp.purpose = 'plan_fees' AND pp.enrolment_id = p_enrolment)
$$;

-- ── The application, as before, now quoting the fee ─────────────────────────
-- Unchanged from 20261206100000_home_care_applications.sql except: the fee in
-- force is stored with the application (or 'not_required' when it is 0), a
-- private link token is made (only its SHA-256 is kept), and the answer
-- carries the fee, the account and the token. A bot is "thanked" with a
-- token that opens nothing.
CREATE OR REPLACE FUNCTION public.app_home_care_apply_submit(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c RECORD;
  cfg public.home_care_public_config%ROWTYPE;
  v_ip TEXT;
  v_gate TEXT;
  v_problem TEXT;
  v_ref TEXT;
  v_now TIMESTAMPTZ := now();
  v_tries INTEGER := 0;
  v_fee JSONB;
  v_token TEXT := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  c_min_fill_seconds CONSTANT INTEGER := 5;
BEGIN
  SELECT * INTO c FROM public.app_home_care_client();
  v_ip := coalesce(c.ip, 'unknown');
  SELECT * INTO cfg FROM public.home_care_public_config WHERE id;
  DELETE FROM public.home_care_intake_log WHERE at < now() - interval '30 days';
  v_fee := public.app_home_care_fee_settings();

  IF cfg.applications_open IS FALSE THEN
    INSERT INTO public.home_care_intake_log (form, ok, reason, ip, user_agent) VALUES ('apply', false, 'closed', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'closed');
  END IF;

  v_gate := public.app_home_care_intake_gate('apply', v_ip);
  IF v_gate IS NOT NULL THEN
    INSERT INTO public.home_care_intake_log (form, ok, reason, ip, user_agent) VALUES ('apply', false, v_gate, v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', v_gate);
  END IF;

  -- Honeypot or too fast for a person: thank the bot, store nothing.
  IF btrim(coalesce(p_payload ->> 'website', '')) <> ''
     OR coalesce(public.app_home_care_num(p_payload -> 'fillSeconds'), c_min_fill_seconds) < c_min_fill_seconds THEN
    INSERT INTO public.home_care_intake_log (form, ok, reason, ip, user_agent)
    VALUES ('apply', false, CASE WHEN btrim(coalesce(p_payload ->> 'website', '')) <> '' THEN 'honeypot' ELSE 'too_fast' END, v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', true, 'reference', public.app_home_care_intake_reference('HC'), 'submitted_at', v_now,
                              'fee_token', v_token, 'fee', v_fee);
  END IF;

  v_problem := public.app_home_care_apply_problem(p_payload);
  IF v_problem IS NOT NULL THEN
    INSERT INTO public.home_care_intake_log (form, ok, reason, ip, user_agent) VALUES ('apply', false, 'bad_payload', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
  END IF;

  LOOP
    v_tries := v_tries + 1;
    v_ref := public.app_home_care_intake_reference('HC');
    BEGIN
      INSERT INTO public.home_care_applications (
        reference, hospital_id, patient_name, contact_phone, applicant_role, applicant_name, applicant_phone, care_needs,
        lga, state, payload, content_hash, consent_version, signer_name, submitted_at, status, ip, user_agent,
        assessment_fee, fee_token_hash, fee_status)
      VALUES (
        v_ref, cfg.hospital_id,
        btrim(p_payload -> 'patient' ->> 'fullName'),
        coalesce(nullif(btrim(coalesce(p_payload -> 'patient' ->> 'phone', '')), ''), nullif(btrim(coalesce(p_payload -> 'applicant' ->> 'phone', '')), '')),
        p_payload -> 'applicant' ->> 'role',
        nullif(btrim(coalesce(p_payload -> 'applicant' ->> 'name', '')), ''),
        nullif(btrim(coalesce(p_payload -> 'applicant' ->> 'phone', '')), ''),
        ARRAY(SELECT jsonb_array_elements_text(p_payload -> 'care' -> 'needs')),
        btrim(p_payload -> 'address' ->> 'lga'),
        btrim(p_payload -> 'address' ->> 'state'),
        p_payload, p_payload ->> 'contentHash', p_payload ->> 'consentVersion',
        btrim(p_payload -> 'signature' ->> 'signerName'),
        v_now, 'pending', c.ip, c.user_agent,
        (v_fee ->> 'assessment_fee')::numeric,
        encode(sha256(convert_to(v_token, 'UTF8')), 'hex'),
        CASE WHEN (v_fee ->> 'assessment_fee')::numeric > 0 THEN 'awaiting' ELSE 'not_required' END);
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      IF v_tries >= 5 THEN RAISE; END IF;
    END;
  END LOOP;

  INSERT INTO public.home_care_intake_log (form, ok, reason, ip, user_agent, reference) VALUES ('apply', true, 'stored', v_ip, c.user_agent, v_ref);
  RETURN jsonb_build_object('ok', true, 'reference', v_ref, 'submitted_at', v_now, 'fee_token', v_token, 'fee', v_fee);
END;
$$;

-- ── Anonymous: the application's fee page ───────────────────────────────────
-- With the reference and the private token from the "application received"
-- page: the fee, the account, the receipts sent and their state; with
-- p_proof, a new receipt (at most 5 per application; not once the fee is
-- confirmed or the application declined). 20 refused attempts an hour per IP.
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
    'proofs', public.app_home_care_proof_list(a.id, NULL));
END;
$$;

-- ── Anonymous: payment proofs on the patient's plan link ────────────────────
-- The patient link (with its PIN): the receipts sent for the plan fees and
-- their state; with p_proof, a new receipt (at most 10 per link). A team
-- member's link is refused.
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

  RETURN jsonb_build_object('ok', true, 'proofs', public.app_home_care_proof_list(NULL, s.enrolment_id));
END;
$$;

-- ── Function privileges ─────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.app_home_care_applications_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_payment_proofs_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_fee_settings() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_payment_proof_problem(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_proof_list(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_apply_submit(JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_apply_fee(TEXT, TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_home_care_link_payment(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_home_care_apply_submit(JSONB) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_home_care_apply_fee(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_home_care_link_payment(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;

COMMENT ON TABLE public.home_care_payment_proofs IS 'Receipts uploaded by families: the home assessment fee (from the application page) and the plan fees (from the patient plan link). Checked by staff: pending -> confirmed | rejected. See supabase/migrations/20261221100000_home_care_assessment_fee.sql.';
