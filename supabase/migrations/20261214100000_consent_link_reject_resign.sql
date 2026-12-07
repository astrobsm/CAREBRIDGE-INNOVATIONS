-- ============================================================================
-- Consent links: show the surgeon's decision, and sign again after a
-- rejection (owner decision, 7 Dec 2026: "Show reason, sign again").
--
-- Run AFTER 20261212100000_consent_shares.sql. Safe to run and re-run in the
-- Supabase SQL editor.
--
-- Before: a link took ONE signed submission. After the surgeon rejected it,
-- the patient's link still said "the surgeon will countersign" and refused a
-- second signature.
--
-- Now, after the PIN, the link answers with the latest submission's state:
--   pending   "the surgeon will countersign" (as before);
--   accepted  "Countersigned", with the date and the surgeon's name;
--   rejected  "Not accepted", with the surgeon's reason, and the patient may
--             read and sign again on the SAME link while it is still valid
--             (not expired, revoked or locked).
-- A new signature is a NEW row: the rejected one stays for the audit trail.
--
-- What the public page gets (app_consent_share_open, after the PIN only):
--   share.decision = { status, submitted_at, decided_at,
--                      decision_note    (rejected only),
--                      decided_by_name  (accepted only) }   or null
--   share.can_sign = whether the link takes a signature now
--   share.submitted / submitted_at are kept as they were (older pages).
-- app_consent_share_status (before the PIN) is unchanged: the reason is never
-- shown without the PIN.
--
-- Limits:
--   - at most one live (pending or accepted) submission per link: a partial
--     unique index replaces the one-row-per-link constraint;
--   - at most 5 signed submissions per link (the first and 4 re-signs). A
--     re-sign is only possible after the surgeon rejects, so the patient
--     alone cannot repeat it; the cap ends a reject / re-sign loop. After
--     that the page asks for a new link.
--
-- Changed: app_consent_share_open, app_consent_share_submit (same signatures,
-- SECURITY DEFINER, search_path and grants). New internal helper
-- app_consent_share_latest (not callable by anon or members).
-- ============================================================================

-- ── One live submission per link (rejected ones are kept) ───────────────────
ALTER TABLE public.consent_share_submissions DROP CONSTRAINT IF EXISTS consent_share_submissions_one_per_link;
CREATE UNIQUE INDEX IF NOT EXISTS uq_consent_share_submissions_one_live
  ON public.consent_share_submissions (share_id) WHERE status <> 'rejected';
CREATE INDEX IF NOT EXISTS idx_consent_share_submissions_share
  ON public.consent_share_submissions (share_id, submitted_at);

-- ── Up to 5 signed submissions per link ─────────────────────────────────────
ALTER TABLE public.consent_shares DROP CONSTRAINT IF EXISTS consent_shares_counts_chk;
ALTER TABLE public.consent_shares ADD CONSTRAINT consent_shares_counts_chk
  CHECK (access_count >= 0 AND failed_pin_attempts >= 0 AND pin_failures_total >= 0 AND submission_count BETWEEN 0 AND 5);

-- ── The latest submission, as the public page may see it ────────────────────
-- The live (pending / accepted) one when there is one, else the latest
-- rejected one; NULL when the link has never been signed. Only these fields.
CREATE OR REPLACE FUNCTION public.app_consent_share_latest(p_share_id TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object('status', x.status, 'submitted_at', x.submitted_at, 'decided_at', x.decided_at)
         || CASE WHEN x.status = 'rejected' THEN jsonb_build_object('decision_note', x.decision_note)
                 WHEN x.status = 'accepted' THEN jsonb_build_object('decided_by_name', x.decided_by_name)
                 ELSE '{}'::jsonb END
    FROM public.consent_share_submissions x
   WHERE x.share_id = p_share_id
   ORDER BY (x.status <> 'rejected') DESC, x.submitted_at DESC, x.id DESC
   LIMIT 1
$$;

-- ── The two public functions that change ────────────────────────────────────
CREATE OR REPLACE FUNCTION public.app_consent_share_open(p_token TEXT, p_pin TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s public.consent_shares%ROWTYPE;
  c RECORD;
  v_err JSONB;
  v_latest JSONB;
  c_max_submissions CONSTANT INTEGER := 5;  -- also consent_shares_counts_chk and app_consent_share_submit
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_consent_share_client();
  SELECT * INTO s FROM public.consent_shares WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  v_err := public.app_consent_share_gate(s, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;

  UPDATE public.consent_shares
     SET access_count = access_count + 1, last_accessed_at = now(), failed_pin_attempts = 0, locked_until = NULL
   WHERE id = s.id;
  INSERT INTO public.consent_share_access_log (share_id, ok, reason, ip, user_agent) VALUES (s.id, true, 'opened', c.ip, c.user_agent);

  v_latest := public.app_consent_share_latest(s.id);
  -- Never the signature or the answers: only whether it was signed and what
  -- the surgeon decided (the reason when rejected, the name when countersigned).
  RETURN jsonb_build_object(
    'ok', true,
    'share', jsonb_build_object(
      'shared_by', s.created_by_name,
      'created_at', s.created_at,
      'expires_at', s.expires_at,
      'snapshot_at', s.snapshot_at,
      'submitted', s.submission_count > 0,
      'submitted_at', s.last_submitted_at,
      'decision', v_latest,
      'can_sign', v_latest IS NULL OR (v_latest ->> 'status' = 'rejected' AND s.submission_count < c_max_submissions)),
    'snapshot', s.snapshot);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_consent_share_submit(p_token TEXT, p_pin TEXT, p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s public.consent_shares%ROWTYPE;
  c RECORD;
  v_err JSONB;
  v_problem TEXT;
  v_latest JSONB;
  v_id TEXT := gen_random_uuid()::text;
  v_now TIMESTAMPTZ := now();
  c_max_submissions CONSTANT INTEGER := 5;  -- also consent_shares_counts_chk and app_consent_share_open
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  SELECT * INTO c FROM public.app_consent_share_client();
  SELECT * INTO s FROM public.consent_shares WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  v_err := public.app_consent_share_gate(s, p_pin, c.ip, c.user_agent);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;

  -- A pending or countersigned submission: nothing more to sign on this link.
  v_latest := public.app_consent_share_latest(s.id);
  IF v_latest IS NOT NULL AND v_latest ->> 'status' <> 'rejected' THEN
    INSERT INTO public.consent_share_access_log (share_id, ok, reason, ip, user_agent) VALUES (s.id, false, 'already_signed', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'already_signed', 'submitted_at', s.last_submitted_at, 'decision', v_latest);
  END IF;
  -- Rejected, but the link has taken its last signature.
  IF s.submission_count >= c_max_submissions THEN
    INSERT INTO public.consent_share_access_log (share_id, ok, reason, ip, user_agent) VALUES (s.id, false, 'resign_limit', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'too_many_submissions', 'decision', v_latest);
  END IF;

  v_problem := public.app_consent_share_payload_problem(p_payload, s.snapshot);
  IF v_problem IS NOT NULL THEN
    UPDATE public.consent_shares SET failed_pin_attempts = 0 WHERE id = s.id;
    INSERT INTO public.consent_share_access_log (share_id, ok, reason, ip, user_agent) VALUES (s.id, false, 'bad_payload', c.ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
  END IF;

  INSERT INTO public.consent_share_submissions (
    id, share_id, surgery_id, patient_id, hospital_id, draft_hash, signed_by,
    signer_name, signer_phone, signer_device, ip, user_agent, submitted_at, payload, signature_png, status)
  VALUES (
    v_id, s.id, s.surgery_id, s.patient_id, s.hospital_id, s.draft_hash, p_payload ->> 'signedBy',
    btrim(p_payload -> 'signer' ->> 'name'), btrim(p_payload -> 'signer' ->> 'phone'), left(p_payload -> 'signer' ->> 'device', 300),
    c.ip, c.user_agent, v_now, p_payload - 'signature', p_payload -> 'signature' ->> 'data', 'pending');

  UPDATE public.consent_shares
     SET submission_count = submission_count + 1, last_submitted_at = v_now, failed_pin_attempts = 0, locked_until = NULL
   WHERE id = s.id;
  INSERT INTO public.consent_share_access_log (share_id, ok, reason, ip, user_agent)
  VALUES (s.id, true, CASE WHEN s.submission_count > 0 THEN 'resubmitted' ELSE 'submitted' END, c.ip, c.user_agent);
  RETURN jsonb_build_object('ok', true, 'submission_id', v_id, 'submitted_at', v_now);
END;
$$;

-- ── Privileges: anon still reaches only status / open / submit ──────────────
REVOKE ALL ON FUNCTION public.app_consent_share_latest(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_consent_share_open(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_consent_share_submit(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_consent_share_open(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_consent_share_submit(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;

COMMENT ON TABLE public.consent_share_submissions IS 'The consents a patient signed through a link: at most one pending or countersigned per link, up to 5 in all (a rejected one may be signed again); pending until the surgeon countersigns (filed on their device) or rejects it with a reason the patient sees.';

NOTIFY pgrst, 'reload schema';
