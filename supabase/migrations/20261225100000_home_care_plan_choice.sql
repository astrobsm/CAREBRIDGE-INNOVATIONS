-- ============================================================================
-- Home care: the family chooses a 2-weekly or a monthly plan on the link.
--
-- The owner's flow (14 Dec 2026): after the home assessment the plan and its
-- fees are shared with the family, who choose between two plans -- 2-weekly
-- and monthly (4 weeks), at the same weekly rate -- each paid in full up front
-- and renewed before it ends (renewals are recorded in the app).
--
-- The app now sends such a link with ONE COMPLETE DOCUMENT PER PLAN in its
-- snapshot ("options": [{ id, label, weeks, total, contentHash, document }]).
-- The link's own document and content_hash are the first plan, so nothing
-- about the link row changes. The family signs one plan and the payload says
-- which ("planChoice": '2_weekly' | 'monthly'); its contentHash is that plan's
-- document hash.
--
-- Redefines, with CREATE OR REPLACE, exactly one function, last defined in
-- 20261209100000_home_care_agreement_v3.sql, changing only this:
--   app_home_care_payload_problem(share, payload)
--     "planChoice" is accepted only on a link whose snapshot has options and
--     only for one of them; the signature is then checked against THAT plan's
--     document (its clauses, version, signing rules) and its hash. A payload
--     without planChoice is checked exactly as before (the link's own
--     document and content_hash). Member links are unchanged.
--
-- Signature, return type, volatility and search_path are unchanged; the
-- grants are re-stated as they were. No table, column, policy or grant
-- changes; anon still reaches only the link functions. Idempotent: safe to
-- run and to re-run. Run by hand in the Supabase SQL editor after
-- 20261209100000_home_care_agreement_v3.sql.
-- ============================================================================

-- What is wrong with a submission, or NULL. Mirrors
-- src/domains/home-care/validate.ts, checked against the link's own snapshot
-- (or, with plan options, the plan the family chose).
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
  -- Plan options: the hash the signature must answer (the chosen plan's own document).
  v_hash TEXT := s.content_hash;
  v_opt JSONB;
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
  -- Plan options (2-weekly / monthly): the family signs ONE of the link's
  -- option documents; everything below is checked against that document and
  -- its own hash. Without planChoice the link's own document is signed, as
  -- before; planChoice on a link without options is refused.
  IF p ? 'planChoice' THEN
    IF public.app_home_care_jt(s.snapshot -> 'options') <> 'array' OR public.app_home_care_jt(p -> 'planChoice') <> 'string' THEN
      RETURN 'plan choice';
    END IF;
    SELECT o INTO v_opt FROM jsonb_array_elements(s.snapshot -> 'options') o WHERE o ->> 'id' = p ->> 'planChoice' LIMIT 1;
    IF v_opt IS NULL OR public.app_home_care_jt(v_opt -> 'document') <> 'object'
       OR coalesce(v_opt ->> 'contentHash', '') !~ '^[0-9a-f]{64}$' THEN
      RETURN 'plan choice';
    END IF;
    doc := v_opt -> 'document';
    v_hash := v_opt ->> 'contentHash';
    v_teen := coalesce((doc -> 'signingRules' -> 'youngPersonSigns') = 'true'::jsonb, false);
    v_kin := coalesce((doc -> 'signingRules' -> 'nextOfKinOrder') = 'true'::jsonb, false);
  END IF;
  FOR k IN SELECT jsonb_object_keys(p) LOOP
    IF k NOT IN ('v', 'kind', 'signer', 'clauses', 'signature', 'agreementVersion', 'contentHash', 'device', 'planChoice')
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
  IF coalesce(p ->> 'contentHash', '') <> v_hash THEN RETURN 'content changed'; END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.app_home_care_payload_problem(public.home_care_shares, JSONB) FROM PUBLIC, anon, authenticated;
