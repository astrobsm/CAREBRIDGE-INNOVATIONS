-- ============================================================================
-- Home care: agreement v3 (HC-AGR-2026.12-v3, src/domains/home-care/agreement.ts).
--
-- Redefines, with CREATE OR REPLACE, exactly two functions from
-- 20261205120000_home_care.sql (no later migration redefined either), changing
-- only what v3 needs. Signatures, return types, volatility, SECURITY and
-- search_path are unchanged; the grants are re-stated as they were.
--
--   app_home_care_payload_problem(share, payload)
--     A v3 patient document carries "signingRules" (v1 / v2 documents do not,
--     and are checked exactly as before):
--       youngPersonSigns  the patient is 16 or 17: the payload must carry
--                         "youngPerson" = { name, signature (PNG) } or
--                         { unable: true, unableReason (3-300 chars) };
--                         without the rule the key is refused as unknown.
--       nextOfKinOrder    a relative signing for an adult who cannot decide
--                         (capacity 'relative', patientLacksCapacity true) must
--                         give signer.kinRank ('spouse' | 'adult_child' |
--                         'parent' | 'adult_sibling') and signer.noHigherKin =
--                         true; without the rule those keys are refused.
--     Mirrors src/domains/home-care/validate.ts.
--
--   app_home_care_link_open(token, pin)
--     Once a PATIENT link has been signed, the submission it returns also
--     carries id, share_id, ip and user_agent, so the signer's copy can print
--     its signing certificate with what the server recorded. Member links and
--     everything else are unchanged.
--
-- No table, column, policy or grant changes. anon still reaches only the
-- link functions. Idempotent: safe to run and to re-run. Run by hand in the
-- Supabase SQL editor after 20261208100000_home_care_settings_photos_reports.sql.
-- ============================================================================

-- What is wrong with a submission, or NULL. Mirrors
-- src/domains/home-care/validate.ts, checked against the link's own snapshot.
CREATE OR REPLACE FUNCTION public.app_home_care_payload_problem(s public.home_care_shares, p JSONB)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  k TEXT;
  x JSONB;
  r JSONB;
  doc JSONB := s.snapshot -> 'document';
  n NUMERIC;
  y JSONB;
  -- Agreement v3 on: the document's own signing rules (absent on v1 / v2 documents).
  v_teen BOOLEAN := coalesce((doc -> 'signingRules' -> 'youngPersonSigns') = 'true'::jsonb, false);
  v_kin BOOLEAN := coalesce((doc -> 'signingRules' -> 'nextOfKinOrder') = 'true'::jsonb, false);
BEGIN
  IF public.app_home_care_jt(p) <> 'object' THEN RETURN 'not an object'; END IF;
  IF octet_length(p::text) > 440000 THEN RETURN 'too large'; END IF;
  IF coalesce(p ->> 'kind', '') <> s.kind THEN RETURN 'kind'; END IF;
  IF p ? 'device' AND NOT public.app_home_care_opt_str(p -> 'device', 300) THEN RETURN 'device'; END IF;
  IF public.app_home_care_jt(p -> 'v') NOT IN ('number', 'missing') THEN RETURN 'version'; END IF;

  IF s.kind = 'member' THEN
    FOR k IN SELECT jsonb_object_keys(p) LOOP
      IF k NOT IN ('v', 'kind', 'decision', 'name', 'phone', 'registrationBody', 'registrationNumber', 'feePerVisit',
                   'availability', 'notes', 'declineReason', 'confirmations', 'device') THEN
        RETURN 'unknown field ' || left(k, 40);
      END IF;
    END LOOP;
    IF coalesce(p ->> 'decision', '') NOT IN ('accept', 'decline') THEN RETURN 'decision'; END IF;
    IF NOT public.app_home_care_str_ok(p -> 'name', 2, 120) THEN RETURN 'name'; END IF;
    IF NOT public.app_home_care_phone_ok(p -> 'phone') THEN RETURN 'phone'; END IF;
    IF NOT public.app_home_care_opt_str(p -> 'registrationBody', 60) THEN RETURN 'registration body'; END IF;
    IF NOT public.app_home_care_opt_str(p -> 'registrationNumber', 60) THEN RETURN 'registration number'; END IF;
    IF NOT public.app_home_care_opt_str(p -> 'availability', 500) THEN RETURN 'availability'; END IF;
    IF NOT public.app_home_care_opt_str(p -> 'notes', 1000) THEN RETURN 'notes'; END IF;
    IF NOT public.app_home_care_opt_str(p -> 'declineReason', 300) THEN RETURN 'decline reason'; END IF;
    IF public.app_home_care_jt(p -> 'confirmations') <> 'array' THEN RETURN 'confirmations'; END IF;
    IF jsonb_array_length(p -> 'confirmations') > 20 THEN RETURN 'confirmations'; END IF;
    FOR x IN SELECT jsonb_array_elements(p -> 'confirmations') LOOP
      IF NOT public.app_home_care_str_ok(x, 1, 40) THEN RETURN 'confirmations'; END IF;
    END LOOP;
    IF p ->> 'decision' = 'accept' THEN
      IF public.app_home_care_jt(p -> 'feePerVisit') <> 'number' THEN RETURN 'fee'; END IF;
      n := (p ->> 'feePerVisit')::numeric;
      IF n < 0 OR n > 10000000 THEN RETURN 'fee'; END IF;
      IF (doc -> 'member' -> 'registrationRequired') = 'true'::jsonb
         AND NOT public.app_home_care_str_ok(p -> 'registrationNumber', 1, 60) THEN
        RETURN 'registration number';
      END IF;
      IF public.app_home_care_jt(doc -> 'confirmations') = 'array' THEN
        FOR r IN SELECT jsonb_array_elements(doc -> 'confirmations') LOOP
          IF NOT ((p -> 'confirmations') ? (r ->> 'id')) THEN RETURN 'confirmations'; END IF;
        END LOOP;
      END IF;
    ELSIF p ? 'feePerVisit' THEN
      RETURN 'fee';
    END IF;
    RETURN NULL;
  END IF;

  -- patient
  FOR k IN SELECT jsonb_object_keys(p) LOOP
    IF k NOT IN ('v', 'kind', 'signer', 'clauses', 'signature', 'agreementVersion', 'contentHash', 'device')
       AND NOT (v_teen AND k = 'youngPerson') THEN
      RETURN 'unknown field ' || left(k, 40);
    END IF;
  END LOOP;
  r := p -> 'signer';
  IF public.app_home_care_jt(r) <> 'object' THEN RETURN 'signer'; END IF;
  FOR k IN SELECT jsonb_object_keys(r) LOOP
    IF k NOT IN ('name', 'capacity', 'relationship', 'reasonPatientNotSigning', 'phone',
                 'parentalResponsibility', 'childAssent', 'patientLacksCapacity', 'capacityConcern')
       AND NOT (v_kin AND k IN ('kinRank', 'noHigherKin')) THEN
      RETURN 'unknown signer field ' || left(k, 40);
    END IF;
  END LOOP;
  IF NOT public.app_home_care_str_ok(r -> 'name', 2, 120) OR btrim(r ->> 'name') !~ '\s' THEN RETURN 'signer name'; END IF;
  IF coalesce(r ->> 'capacity', '') NOT IN ('patient', 'parent_guardian', 'relative', 'legal_representative') THEN RETURN 'signer capacity'; END IF;
  -- A child (under 18, from the link's own document) is signed for by a
  -- parent or legal guardian with parental responsibility, never by the
  -- child; the child's assent is recorded from 7 years.
  IF coalesce(doc -> 'patient' ->> 'ageGroup', '') = 'child' THEN
    IF r ->> 'capacity' <> 'parent_guardian' THEN RETURN 'child signer'; END IF;
    IF (r -> 'parentalResponsibility') IS DISTINCT FROM 'true'::jsonb THEN RETURN 'parental responsibility'; END IF;
    IF (doc -> 'patient' -> 'assentExpected') = 'true'::jsonb
       AND coalesce(r ->> 'childAssent', '') NOT IN ('given', 'declined', 'unable') THEN
      RETURN 'assent';
    END IF;
  ELSIF r ->> 'capacity' = 'parent_guardian' THEN
    RETURN 'signer capacity';
  END IF;
  IF r ? 'childAssent' AND coalesce(r ->> 'childAssent', '') NOT IN ('given', 'declined', 'unable') THEN RETURN 'assent'; END IF;
  IF r ? 'parentalResponsibility' AND public.app_home_care_jt(r -> 'parentalResponsibility') <> 'boolean' THEN RETURN 'parental responsibility'; END IF;
  IF r ? 'patientLacksCapacity' AND public.app_home_care_jt(r -> 'patientLacksCapacity') <> 'boolean' THEN RETURN 'capacity question'; END IF;
  IF NOT public.app_home_care_opt_str(r -> 'capacityConcern', 300) THEN RETURN 'capacity concern'; END IF;
  IF r ->> 'capacity' <> 'patient' THEN
    IF NOT public.app_home_care_str_ok(r -> 'relationship', 2, 60) THEN RETURN 'relationship'; END IF;
    IF NOT public.app_home_care_str_ok(r -> 'reasonPatientNotSigning', 3, 300) THEN RETURN 'reason'; END IF;
    -- An adult signed for by someone else: was the patient unable to decide?
    IF coalesce(doc -> 'patient' ->> 'ageGroup', '') <> 'child' THEN
      IF public.app_home_care_jt(r -> 'patientLacksCapacity') <> 'boolean' THEN RETURN 'capacity question'; END IF;
      IF (r -> 'patientLacksCapacity') = 'true'::jsonb AND NOT public.app_home_care_str_ok(r -> 'capacityConcern', 3, 300) THEN
        RETURN 'capacity concern';
      END IF;
    END IF;
  END IF;
  -- v3: a relative signing for an adult who cannot decide gives their place in
  -- the next-of-kin order (spouse, adult child, parent, adult sibling) and
  -- confirms no one higher is available and willing.
  IF r ? 'kinRank' AND coalesce(r ->> 'kinRank', '') NOT IN ('spouse', 'adult_child', 'parent', 'adult_sibling') THEN RETURN 'kin order'; END IF;
  IF r ? 'noHigherKin' AND public.app_home_care_jt(r -> 'noHigherKin') <> 'boolean' THEN RETURN 'higher kin'; END IF;
  IF v_kin AND coalesce(doc -> 'patient' ->> 'ageGroup', '') <> 'child' AND r ->> 'capacity' = 'relative'
     AND coalesce((r -> 'patientLacksCapacity') = 'true'::jsonb, false) THEN
    IF NOT (r ? 'kinRank') THEN RETURN 'kin order'; END IF;
    IF (r -> 'noHigherKin') IS DISTINCT FROM 'true'::jsonb THEN RETURN 'higher kin'; END IF;
  END IF;
  IF r ? 'phone' AND coalesce(r ->> 'phone', '') <> '' AND NOT public.app_home_care_phone_ok(r -> 'phone') THEN RETURN 'signer phone'; END IF;
  -- v3: a patient of 16 or 17 signs as well as the parent / guardian, or the
  -- parent / guardian says why they cannot.
  IF v_teen THEN
    y := p -> 'youngPerson';
    IF public.app_home_care_jt(y) <> 'object' THEN RETURN 'young person'; END IF;
    FOR k IN SELECT jsonb_object_keys(y) LOOP
      IF k NOT IN ('name', 'signature', 'unable', 'unableReason') THEN
        RETURN 'unknown young person field ' || left(k, 40);
      END IF;
    END LOOP;
    IF y ? 'unable' AND public.app_home_care_jt(y -> 'unable') <> 'boolean' THEN RETURN 'young person'; END IF;
    IF coalesce((y -> 'unable') = 'true'::jsonb, false) THEN
      IF y ? 'signature' THEN RETURN 'young person'; END IF;
      IF NOT public.app_home_care_str_ok(y -> 'unableReason', 3, 300) THEN RETURN 'young person reason'; END IF;
      IF NOT public.app_home_care_opt_str(y -> 'name', 120) THEN RETURN 'young person name'; END IF;
    ELSE
      IF y ? 'unableReason' THEN RETURN 'young person'; END IF;
      IF NOT public.app_home_care_str_ok(y -> 'name', 2, 120) THEN RETURN 'young person name'; END IF;
      x := y -> 'signature';
      IF public.app_home_care_jt(x) <> 'object' OR coalesce(x ->> 'mime', '') <> 'image/png'
         OR public.app_home_care_jt(x -> 'data') <> 'string' THEN
        RETURN 'young person signature';
      END IF;
      IF length(x ->> 'data') < 200 OR length(x ->> 'data') > 400000 OR (x ->> 'data') !~ '^[A-Za-z0-9+/]+={0,2}$' THEN
        RETURN 'young person signature';
      END IF;
    END IF;
  END IF;
  IF public.app_home_care_jt(p -> 'clauses') <> 'array' THEN RETURN 'clauses'; END IF;
  IF jsonb_array_length(p -> 'clauses') > 30 THEN RETURN 'clauses'; END IF;
  FOR x IN SELECT jsonb_array_elements(p -> 'clauses') LOOP
    IF NOT public.app_home_care_str_ok(x, 1, 40) THEN RETURN 'clauses'; END IF;
  END LOOP;
  IF public.app_home_care_jt(doc -> 'agreement' -> 'clauses') <> 'array' THEN RETURN 'clauses'; END IF;
  FOR x IN SELECT jsonb_array_elements(doc -> 'agreement' -> 'clauses') LOOP
    IF NOT ((p -> 'clauses') ? (x ->> 'id')) THEN RETURN 'clauses'; END IF;
  END LOOP;
  x := p -> 'signature';
  IF public.app_home_care_jt(x) <> 'object' OR coalesce(x ->> 'mime', '') <> 'image/png'
     OR public.app_home_care_jt(x -> 'data') <> 'string' THEN
    RETURN 'signature';
  END IF;
  IF length(x ->> 'data') < 200 OR length(x ->> 'data') > 400000 OR (x ->> 'data') !~ '^[A-Za-z0-9+/]+={0,2}$' THEN
    RETURN 'signature';
  END IF;
  IF coalesce(p ->> 'agreementVersion', '') IS DISTINCT FROM coalesce(doc -> 'agreement' ->> 'version', '-') THEN RETURN 'version'; END IF;
  IF coalesce(p ->> 'contentHash', '') <> s.content_hash THEN RETURN 'content changed'; END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.app_home_care_link_open(p_token TEXT, p_pin TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s public.home_care_shares%ROWTYPE;
  sub public.home_care_submissions%ROWTYPE;
  c RECORD;
  v_err JSONB;
  v_sub JSONB := NULL;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_home_care_client();
  SELECT * INTO s FROM public.home_care_shares
   WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  v_err := public.app_home_care_link_gate(s, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;

  UPDATE public.home_care_shares
     SET access_count = access_count + 1, last_accessed_at = now(), failed_pin_attempts = 0, locked_until = NULL
   WHERE id = s.id;

  IF s.submitted_at IS NOT NULL THEN
    SELECT * INTO sub FROM public.home_care_submissions WHERE share_id = s.id;
    IF FOUND THEN
      v_sub := jsonb_build_object('submitted_at', sub.submitted_at, 'status', sub.status, 'payload', sub.payload);
      -- v3: the signing certificate prints what the server recorded with a
      -- signature (only on the patient's own link, only after it is sent).
      IF s.kind = 'patient' THEN
        v_sub := v_sub || jsonb_build_object('id', sub.id, 'share_id', s.id, 'ip', sub.ip, 'user_agent', sub.user_agent);
      END IF;
    END IF;
  END IF;
  INSERT INTO public.home_care_share_access_log (share_id, ok, reason, ip, user_agent)
  VALUES (s.id, true, CASE WHEN v_sub IS NULL THEN 'opened' ELSE 'viewed_submitted' END, c.ip, c.user_agent);

  RETURN jsonb_build_object(
    'ok', true,
    'share', jsonb_build_object(
      'kind', s.kind,
      'recipient_name', s.recipient_name,
      'shared_by', s.created_by_name,
      'created_at', s.created_at,
      'expires_at', s.expires_at,
      'snapshot_at', s.snapshot_at,
      'content_hash', s.content_hash),
    'snapshot', s.snapshot,
    'submission', v_sub);
END;
$$;

REVOKE ALL ON FUNCTION public.app_home_care_payload_problem(public.home_care_shares, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_home_care_link_open(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_home_care_link_open(TEXT, TEXT) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
