-- ============================================================================
-- Teleconsultation, Phase 2: payment (owner's master prompt, 22 Dec 2026)
--
-- Builds on 20270107100000_teleconsult_booking.sql (run that first).
--
-- The patient pays by bank transfer and sends a picture of the receipt from
-- the private page (link + PIN). Staff with the payments role check the bank
-- and decide each receipt:
--   accept       the money is in the account (the amount staff saw, which may
--                differ from what the patient wrote). Enough money confirms the
--                booking; less makes it 'underpaid' and the patient sends the
--                rest. A paid booking gets an invoice id once (the staff
--                browser writes the paid invoice with that id, so pressing
--                twice, or two staff at once, still makes one invoice).
--   reject       with a reason the patient sees; the hold gets a fresh window.
--   refund       money received but the booking cannot go ahead (paid after the
--                hold ended and the time was taken, or after cancelling).
-- Staff may also waive the fee (with a reason) and mark a refund as paid.
-- The patient may cancel a paid booking up to free_change_hours before the
-- start: the payment becomes 'refund due'.
--
-- Rules (docs/TELECONSULT_PLAN.md §4):
--   - Never 'confirmed' without the money (or a recorded waiver): the CHECK
--     from Phase 1 still holds, and the server decides every change.
--   - A receipt waiting for staff keeps the slot; a rejected or part-paid hold
--     gets a new pay window and then lapses like an unpaid one.
--   - Money that arrives after the hold ended is kept and shown to staff; it
--     confirms the booking only if the time is still free (checked under the
--     clinician's lock), otherwise it is refunded.
--   - Every decision is idempotent: a receipt already decided answers
--     'already_decided' and changes nothing.
--
-- New table:  teleconsult_payment_proofs  class 'parent' (booking_id)
-- New columns on teleconsult_bookings: amount_received, payment_confirmed_at,
--   payment_confirmed_by(_name), refund_note, refunded_at, refunded_by_name.
--
-- Additive and idempotent: safe to run and re-run in the Supabase SQL editor.
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.teleconsult_bookings') IS NULL THEN
    RAISE EXCEPTION 'Run 20270107100000_teleconsult_booking.sql first.';
  END IF;
END $$;

-- ── Bookings: what was received, and the refund ─────────────────────────────

ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS amount_received NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS payment_confirmed_at TIMESTAMPTZ;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS payment_confirmed_by TEXT;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS payment_confirmed_by_name TEXT;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS refund_note TEXT;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ;
ALTER TABLE public.teleconsult_bookings ADD COLUMN IF NOT EXISTS refunded_by_name TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'teleconsult_bookings_received') THEN
    ALTER TABLE public.teleconsult_bookings ADD CONSTRAINT teleconsult_bookings_received
      CHECK (amount_received BETWEEN 0 AND 100000000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'teleconsult_bookings_refund_note') THEN
    ALTER TABLE public.teleconsult_bookings ADD CONSTRAINT teleconsult_bookings_refund_note
      CHECK (refund_note IS NULL OR char_length(refund_note) BETWEEN 3 AND 300);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'teleconsult_bookings_refunded') THEN
    ALTER TABLE public.teleconsult_bookings ADD CONSTRAINT teleconsult_bookings_refunded
      CHECK (payment_status <> 'refunded' OR (refunded_at IS NOT NULL AND refund_note IS NOT NULL));
  END IF;
END $$;

-- ── Receipts ────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.teleconsult_payment_proofs (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  booking_id TEXT NOT NULL REFERENCES public.teleconsult_bookings (id),
  hospital_id TEXT NOT NULL,
  payer_name TEXT NOT NULL,
  amount_claimed NUMERIC(12,2) NOT NULL,
  paid_on DATE NOT NULL,
  reference TEXT,
  note TEXT,
  mime TEXT NOT NULL,
  data TEXT NOT NULL,                  -- base64, no data: prefix
  bytes INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  image_sha256 TEXT NOT NULL,
  -- The reference of another booking that sent the same picture (a warning, not a refusal).
  same_image_as TEXT,
  late BOOLEAN NOT NULL DEFAULT false, -- sent after the hold had ended
  status TEXT NOT NULL DEFAULT 'pending',
  decided_amount NUMERIC(12,2),
  for_refund BOOLEAN NOT NULL DEFAULT false,
  decided_at TIMESTAMPTZ,
  decided_by TEXT,
  decided_by_name TEXT,
  decision_note TEXT,
  ip TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT teleconsult_payment_proofs_status CHECK (status IN ('pending', 'accepted', 'rejected')),
  CONSTRAINT teleconsult_payment_proofs_mime CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT teleconsult_payment_proofs_size CHECK (bytes BETWEEN 1 AND 300000 AND length(data) <= 400000),
  CONSTRAINT teleconsult_payment_proofs_hash CHECK (image_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT teleconsult_payment_proofs_amount CHECK (amount_claimed > 0 AND amount_claimed <= 100000000),
  CONSTRAINT teleconsult_payment_proofs_decided_amount CHECK (
    (status = 'accepted') = (decided_amount IS NOT NULL) AND (decided_amount IS NULL OR decided_amount BETWEEN 1 AND 100000000)),
  CONSTRAINT teleconsult_payment_proofs_text CHECK (
    char_length(payer_name) BETWEEN 2 AND 120 AND char_length(coalesce(reference, '')) <= 80
    AND char_length(coalesce(note, '')) <= 300 AND char_length(coalesce(decision_note, '')) <= 300),
  CONSTRAINT teleconsult_payment_proofs_rejected CHECK (status <> 'rejected' OR char_length(btrim(coalesce(decision_note, ''))) >= 3),
  CONSTRAINT teleconsult_payment_proofs_decided CHECK ((status = 'pending') = (decided_at IS NULL))
);
CREATE INDEX IF NOT EXISTS teleconsult_payment_proofs_booking_idx ON public.teleconsult_payment_proofs (booking_id, created_at);
CREATE INDEX IF NOT EXISTS teleconsult_payment_proofs_pending_idx ON public.teleconsult_payment_proofs (hospital_id, created_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS teleconsult_payment_proofs_hash_idx ON public.teleconsult_payment_proofs (image_sha256);

-- A receipt is sent once and decided once; the picture and what the patient wrote never change.
CREATE OR REPLACE FUNCTION public.app_teleconsult_proofs_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'A teleconsultation receipt cannot be deleted.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' OR NEW.decided_at IS NOT NULL THEN
      RAISE EXCEPTION 'A new receipt starts waiting to be checked.';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'This receipt has already been decided.';
  END IF;
  IF NEW.booking_id IS DISTINCT FROM OLD.booking_id OR NEW.hospital_id IS DISTINCT FROM OLD.hospital_id
     OR NEW.payer_name IS DISTINCT FROM OLD.payer_name OR NEW.amount_claimed IS DISTINCT FROM OLD.amount_claimed
     OR NEW.paid_on IS DISTINCT FROM OLD.paid_on OR NEW.reference IS DISTINCT FROM OLD.reference
     OR NEW.note IS DISTINCT FROM OLD.note OR NEW.mime IS DISTINCT FROM OLD.mime OR NEW.data IS DISTINCT FROM OLD.data
     OR NEW.image_sha256 IS DISTINCT FROM OLD.image_sha256 OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'What the patient sent cannot be changed.';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS app_teleconsult_proofs_guard ON public.teleconsult_payment_proofs;
CREATE TRIGGER app_teleconsult_proofs_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.teleconsult_payment_proofs
  FOR EACH ROW EXECUTE FUNCTION public.app_teleconsult_proofs_guard();

-- ── The booking guard, now with the payment paths of Phase 2 ────────────────
-- Same as Phase 1, except the payment transitions:
--   unpaid                       -> proof_submitted | waived
--   proof_submitted              -> confirmed | rejected | underpaid | refund_due (money kept for a refund)
--   rejected | underpaid         -> proof_submitted | waived (the balance)
--   confirmed | underpaid        -> refund_due
--   refund_due                   -> refunded
CREATE OR REPLACE FUNCTION public.app_teleconsult_bookings_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.booking_status <> 'held' OR NEW.payment_status <> 'unpaid' OR NEW.call_status <> 'not_started' THEN
      RAISE EXCEPTION 'A new teleconsultation starts held, unpaid and not started.';
    END IF;
    -- A child books with a parent or guardian.
    IF age((NEW.starts_at AT TIME ZONE 'Africa/Lagos')::date, NEW.date_of_birth) < interval '18 years'
       AND (NEW.guardian_name IS NULL OR NEW.guardian_relationship IS NULL OR NEW.guardian_phone IS NULL) THEN
      RAISE EXCEPTION 'A patient under 18 needs a parent or guardian''s name, relationship and phone.';
    END IF;
    NEW.failed_pin_attempts := 0;
    NEW.pin_failures_total := 0;
    NEW.locked_until := NULL;
    NEW.access_count := 0;
    NEW.amount_received := 0;
    RETURN NEW;
  END IF;

  IF NEW.reference IS DISTINCT FROM OLD.reference OR NEW.hospital_id IS DISTINCT FROM OLD.hospital_id
     OR NEW.clinician_id IS DISTINCT FROM OLD.clinician_id OR NEW.starts_at IS DISTINCT FROM OLD.starts_at
     OR NEW.ends_at IS DISTINCT FROM OLD.ends_at OR NEW.fee_quoted IS DISTINCT FROM OLD.fee_quoted
     OR NEW.patient_name IS DISTINCT FROM OLD.patient_name OR NEW.date_of_birth IS DISTINCT FROM OLD.date_of_birth
     OR NEW.phone IS DISTINCT FROM OLD.phone OR NEW.consent_hash IS DISTINCT FROM OLD.consent_hash
     OR NEW.consent_version IS DISTINCT FROM OLD.consent_version OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'The booked time, fee, patient details and consent of a teleconsultation cannot be changed. Reschedule makes a new booking.';
  END IF;
  -- The invoice id is given once.
  IF OLD.invoice_id IS NOT NULL AND NEW.invoice_id IS DISTINCT FROM OLD.invoice_id THEN
    RAISE EXCEPTION 'The invoice of a teleconsultation cannot be changed.';
  END IF;
  -- Money received only goes up (a refund is recorded, not subtracted).
  IF NEW.amount_received < OLD.amount_received THEN
    RAISE EXCEPTION 'The money received on a teleconsultation cannot go down.';
  END IF;

  IF NEW.booking_status IS DISTINCT FROM OLD.booking_status AND NOT (
       (OLD.booking_status = 'held' AND NEW.booking_status IN ('confirmed', 'expired', 'cancelled', 'rescheduled'))
    OR (OLD.booking_status = 'expired' AND NEW.booking_status = 'confirmed')
    OR (OLD.booking_status = 'confirmed' AND NEW.booking_status IN (
          'completed', 'cancelled', 'rescheduled', 'no_show_patient', 'no_show_clinician', 'technical_failure'))) THEN
    RAISE EXCEPTION 'A teleconsultation cannot go from % to %.', OLD.booking_status, NEW.booking_status;
  END IF;

  IF NEW.payment_status IS DISTINCT FROM OLD.payment_status AND NOT (
       (OLD.payment_status = 'unpaid' AND NEW.payment_status IN ('proof_submitted', 'waived'))
    OR (OLD.payment_status = 'proof_submitted' AND NEW.payment_status IN ('confirmed', 'rejected', 'underpaid', 'refund_due'))
    OR (OLD.payment_status IN ('rejected', 'underpaid') AND NEW.payment_status IN ('proof_submitted', 'waived'))
    OR (OLD.payment_status IN ('confirmed', 'underpaid') AND NEW.payment_status = 'refund_due')
    OR (OLD.payment_status = 'refund_due' AND NEW.payment_status = 'refunded')) THEN
    RAISE EXCEPTION 'A teleconsultation payment cannot go from % to %.', OLD.payment_status, NEW.payment_status;
  END IF;

  IF NEW.call_status IS DISTINCT FROM OLD.call_status AND NOT (
       (OLD.call_status = 'not_started' AND NEW.call_status = 'patient_waiting')
    OR (OLD.call_status = 'patient_waiting' AND NEW.call_status = 'in_progress')
    OR (OLD.call_status = 'in_progress' AND NEW.call_status = 'ended')) THEN
    RAISE EXCEPTION 'A teleconsultation call cannot go from % to %.', OLD.call_status, NEW.call_status;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ── Holds: a receipt being checked keeps the slot; anything else lapses ─────

-- Is this booking still holding its slot? (Replaces the Phase 1 rule, which
-- kept a rejected or part-paid hold forever.)
CREATE OR REPLACE FUNCTION public.app_teleconsult_is_active(p_status TEXT, p_payment TEXT, p_hold TIMESTAMPTZ)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT p_status = 'confirmed'
      OR (p_status = 'held' AND (p_payment = 'proof_submitted' OR p_hold > now()))
$$;

-- Has this hold run out (held, nothing waiting to be checked, past its time)?
CREATE OR REPLACE FUNCTION public.app_teleconsult_hold_lapsed(p_status TEXT, p_payment TEXT, p_hold TIMESTAMPTZ)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT p_status = 'held' AND p_payment IN ('unpaid', 'rejected', 'underpaid') AND p_hold <= now()
$$;

-- Write 'expired' on out-of-date holds (one clinician, or everyone).
CREATE OR REPLACE FUNCTION public.app_teleconsult_expire(p_clinician TEXT DEFAULT NULL)
RETURNS INTEGER
LANGUAGE plpgsql
VOLATILE
SET search_path = public, pg_temp
AS $$
DECLARE
  r RECORD;
  n INTEGER := 0;
BEGIN
  FOR r IN
    UPDATE public.teleconsult_bookings b
       SET booking_status = 'expired'
     WHERE public.app_teleconsult_hold_lapsed(b.booking_status, b.payment_status, b.hold_expires_at)
       AND (p_clinician IS NULL OR b.clinician_id = p_clinician)
    RETURNING b.id
  LOOP
    INSERT INTO public.teleconsult_events (booking_id, actor_kind, event) VALUES (r.id, 'system', 'hold_expired');
    n := n + 1;
  END LOOP;
  RETURN n;
END;
$$;

-- A fresh window to pay after a rejection or a part payment (never past the start).
CREATE OR REPLACE FUNCTION public.app_teleconsult_new_window(b public.teleconsult_bookings)
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT least(b.starts_at, greatest(b.hold_expires_at,
           now() + make_interval(mins => coalesce((SELECT s.pay_window_minutes FROM public.teleconsult_settings s
                                                    WHERE s.hospital_id = b.hospital_id), 60))))
$$;

-- ── Internal helpers ────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.app_teleconsult_image_ok(b BYTEA, p_mime TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(CASE p_mime
    WHEN 'image/jpeg' THEN substring(b FROM 1 FOR 3) = '\xffd8ff'::bytea
    WHEN 'image/png' THEN substring(b FROM 1 FOR 8) = '\x89504e470d0a1a0a'::bytea
    WHEN 'image/webp' THEN substring(b FROM 1 FOR 4) = '\x52494646'::bytea AND substring(b FROM 9 FOR 4) = '\x57454250'::bytea
    ELSE false
  END, false)
$$;

-- What is wrong with a receipt, or NULL. The same codes and limits as the
-- home-care receipts (src/domains/home-care/paymentProof.ts proofPayloadProblem),
-- which the patient's page uses before sending.
CREATE OR REPLACE FUNCTION public.app_teleconsult_proof_problem(p JSONB)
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
  v_today DATE := (now() AT TIME ZONE 'Africa/Lagos')::date;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN RETURN 'not an object'; END IF;
  IF octet_length(p::text) > 420000 THEN RETURN 'too large'; END IF;
  FOR k IN SELECT jsonb_object_keys(p) LOOP
    IF k NOT IN ('v', 'payerName', 'amount', 'paidOn', 'reference', 'note', 'mime', 'data', 'width', 'height') THEN
      RETURN 'unknown field ' || left(k, 40);
    END IF;
  END LOOP;
  IF jsonb_typeof(p -> 'payerName') IS DISTINCT FROM 'string' OR char_length(btrim(p ->> 'payerName')) NOT BETWEEN 2 AND 120 THEN
    RETURN 'payer';
  END IF;
  IF jsonb_typeof(p -> 'amount') IS DISTINCT FROM 'number' THEN RETURN 'amount'; END IF;
  v_amount := (p ->> 'amount')::numeric;
  IF v_amount <= 0 OR v_amount > 100000000 THEN RETURN 'amount'; END IF;
  BEGIN
    v_day := CASE WHEN coalesce(p ->> 'paidOn', '') ~ '^\d{4}-\d{2}-\d{2}$' THEN (p ->> 'paidOn')::date END;
  EXCEPTION WHEN OTHERS THEN
    v_day := NULL;
  END;
  IF v_day IS NULL OR v_day > v_today + 1 OR v_day < v_today - 90 THEN RETURN 'date'; END IF;
  IF p ? 'reference' AND (jsonb_typeof(p -> 'reference') <> 'string' OR char_length(p ->> 'reference') > 80) THEN RETURN 'reference'; END IF;
  IF p ? 'note' AND (jsonb_typeof(p -> 'note') <> 'string' OR char_length(p ->> 'note') > 300) THEN RETURN 'note'; END IF;
  IF coalesce(p ->> 'mime', '') NOT IN ('image/jpeg', 'image/png', 'image/webp') THEN RETURN 'mime'; END IF;
  FOREACH k IN ARRAY ARRAY['width', 'height'] LOOP
    IF p ? k AND (jsonb_typeof(p -> k) <> 'number' OR (p ->> k)::numeric NOT BETWEEN 1 AND 8000) THEN RETURN 'dimensions'; END IF;
  END LOOP;
  IF jsonb_typeof(p -> 'data') IS DISTINCT FROM 'string' THEN RETURN 'data'; END IF;
  v_data := p ->> 'data';
  IF length(v_data) > 400000 THEN RETURN 'too large'; END IF;
  IF length(v_data) < 200 OR length(v_data) % 4 <> 0 OR v_data !~ '^[A-Za-z0-9+/]+={0,2}$' THEN RETURN 'data'; END IF;
  BEGIN
    v_bin := decode(v_data, 'base64');
  EXCEPTION WHEN OTHERS THEN
    RETURN 'data';
  END;
  IF octet_length(v_bin) > 300000 THEN RETURN 'too large'; END IF;
  IF NOT public.app_teleconsult_image_ok(v_bin, p ->> 'mime') THEN RETURN 'not an image'; END IF;
  RETURN NULL;
END;
$$;

-- Can this held or lapsed booking be confirmed now that its money (or a
-- waiver) is in place? Takes the clinician's lock and writes out-of-date
-- holds first: a lapsed booking goes ahead only if its time is still free and
-- has not ended. NULL = yes; otherwise the reason. The caller then changes
-- the booking and its payment in ONE update (the 'confirmed needs paid' CHECK
-- is checked per statement).
CREATE OR REPLACE FUNCTION public.app_teleconsult_can_go_ahead(p_booking TEXT)
RETURNS TEXT
LANGUAGE plpgsql
VOLATILE
SET search_path = public, pg_temp
AS $$
DECLARE
  b public.teleconsult_bookings%ROWTYPE;
BEGIN
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = p_booking;
  IF b.booking_status = 'confirmed' THEN RETURN NULL; END IF;
  IF b.booking_status NOT IN ('held', 'expired') THEN RETURN 'booking_closed'; END IF;
  IF b.ends_at <= now() THEN RETURN 'time_passed'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('app_teleconsult_clinician:' || b.clinician_id));
  PERFORM public.app_teleconsult_expire(b.clinician_id);
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = p_booking;
  IF b.booking_status = 'expired' AND EXISTS (
       SELECT 1 FROM public.teleconsult_bookings o
        WHERE o.clinician_id = b.clinician_id AND o.id <> b.id
          AND public.app_teleconsult_is_active(o.booking_status, o.payment_status, o.hold_expires_at)
          AND tstzrange(o.starts_at, o.ends_at, '[)') && tstzrange(b.starts_at, b.ends_at, '[)')) THEN
    RETURN 'slot_gone';
  END IF;
  RETURN NULL;
END;
$$;

-- The receipts as the patient's page lists them (never the picture).
CREATE OR REPLACE FUNCTION public.app_teleconsult_proof_list(p_booking TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', pp.id, 'status', pp.status, 'amount', pp.amount_claimed, 'paid_on', pp.paid_on, 'reference', pp.reference,
           'sent_at', pp.created_at, 'decided_amount', pp.decided_amount,
           'decision_note', CASE WHEN pp.status = 'rejected' THEN pp.decision_note END)
           ORDER BY pp.created_at DESC), '[]'::jsonb)
    FROM public.teleconsult_payment_proofs pp
   WHERE pp.booking_id = p_booking
$$;

-- What the patient's private page shows. Never the PIN, the token or another patient.
CREATE OR REPLACE FUNCTION public.app_teleconsult_patient_view(b public.teleconsult_bookings)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  cfg public.teleconsult_settings%ROWTYPE;
  v_status TEXT := b.booking_status;
  v_cl public.teleconsult_clinicians%ROWTYPE;
  v_hospital TEXT;
  v_proof public.teleconsult_payment_proofs%ROWTYPE;
  v_free_change BOOLEAN;
  v_can_cancel BOOLEAN;
BEGIN
  SELECT * INTO cfg FROM public.teleconsult_settings WHERE hospital_id = b.hospital_id;
  SELECT * INTO v_cl FROM public.teleconsult_clinicians WHERE hospital_id = b.hospital_id AND user_id = b.clinician_id;
  IF to_regclass('public.hospitals') IS NOT NULL THEN
    EXECUTE 'SELECT name::text FROM public.hospitals WHERE id::text = $1' INTO v_hospital USING b.hospital_id;
  END IF;
  IF public.app_teleconsult_hold_lapsed(b.booking_status, b.payment_status, b.hold_expires_at) THEN
    v_status := 'expired';
  END IF;
  -- The newest accepted receipt (for the receipt the patient can download).
  SELECT * INTO v_proof FROM public.teleconsult_payment_proofs
   WHERE booking_id = b.id AND status = 'accepted' ORDER BY decided_at DESC LIMIT 1;
  v_free_change := b.starts_at - now() >= make_interval(hours => coalesce(cfg.free_change_hours, 12));
  v_can_cancel := (v_status = 'held' AND b.payment_status IN ('unpaid', 'rejected', 'underpaid'))
               OR (v_status = 'confirmed' AND b.payment_status IN ('confirmed', 'waived') AND v_free_change);
  RETURN jsonb_build_object(
    'ok', true,
    'reference', b.reference,
    'patient_name', b.patient_name,
    'hospital_name', v_hospital,
    'clinician', jsonb_build_object('name', b.clinician_name, 'title', v_cl.title, 'mdcn_number', v_cl.mdcn_number),
    'visit_kind', b.visit_kind,
    'starts_at', b.starts_at,
    'ends_at', b.ends_at,
    'booking_status', v_status,
    'payment_status', b.payment_status,
    'call_status', b.call_status,
    'amount', b.fee_quoted,
    'amount_received', b.amount_received,
    'balance', greatest(b.fee_quoted - b.amount_received, 0),
    'hold_expires_at', b.hold_expires_at,
    -- The bank details only while money is still expected.
    'bank', CASE WHEN v_status IN ('held', 'expired') AND b.payment_status IN ('unpaid', 'rejected', 'underpaid', 'proof_submitted')
                 THEN jsonb_build_object('bank_name', cfg.bank_name, 'account_name', cfg.account_name, 'account_number', cfg.account_number)
            END,
    'can_upload', v_status IN ('held', 'expired') AND b.payment_status IN ('unpaid', 'rejected', 'underpaid', 'proof_submitted'),
    'proofs', public.app_teleconsult_proof_list(b.id),
    'review_target_minutes', coalesce(cfg.review_target_minutes, 120),
    'receipt', CASE WHEN b.payment_status IN ('confirmed', 'refund_due', 'refunded') AND b.amount_received > 0 THEN jsonb_build_object(
                 'amount', b.amount_received,
                 'payer_name', v_proof.payer_name,
                 'paid_on', v_proof.paid_on,
                 'reference', v_proof.reference,
                 'confirmed_at', coalesce(b.payment_confirmed_at, v_proof.decided_at),
                 'confirmed_by', coalesce(b.payment_confirmed_by_name, v_proof.decided_by_name)) END,
    'refunded_at', b.refunded_at,
    'can_cancel', v_can_cancel,
    'cancel_refunds', v_can_cancel AND b.payment_status = 'confirmed',
    'free_change_hours', coalesce(cfg.free_change_hours, 12),
    'emergency_number', coalesce(cfg.emergency_number, '112'),
    'server_now', now());
END;
$$;

-- ── The patient's functions (anonymous, link + PIN) ─────────────────────────

-- The private page: link + PIN. Unknown, revoked and wrong links all answer 'invalid'.
CREATE OR REPLACE FUNCTION public.app_teleconsult_visit(p_token TEXT, p_pin TEXT)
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

  IF public.app_teleconsult_hold_lapsed(b.booking_status, b.payment_status, b.hold_expires_at) THEN
    PERFORM public.app_teleconsult_expire(b.clinician_id);
  END IF;
  UPDATE public.teleconsult_bookings
     SET failed_pin_attempts = 0, locked_until = NULL, access_count = access_count + 1, last_accessed_at = now()
   WHERE id = b.id
  RETURNING * INTO b;
  IF b.access_count = 1 OR b.last_accessed_at IS NULL OR b.access_count % 20 = 0 THEN
    PERFORM public.app_teleconsult_log(b.id, 'patient', NULL, NULL, 'opened', NULL, c.ip);
  END IF;
  RETURN public.app_teleconsult_patient_view(b);
END;
$$;

-- The patient sends a picture of the bank receipt (at most 5 per booking).
CREATE OR REPLACE FUNCTION public.app_teleconsult_submit_proof(p_token TEXT, p_pin TEXT, p_proof JSONB)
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
  v_limit TEXT;
  v_problem TEXT;
  v_count INTEGER;
  v_bin BYTEA;
  v_hash TEXT;
  v_same TEXT;
  v_late BOOLEAN;
  c_max_proofs CONSTANT INTEGER := 5;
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
  UPDATE public.teleconsult_bookings SET failed_pin_attempts = 0, locked_until = NULL WHERE id = b.id;

  v_limit := public.app_teleconsult_intake_gate('proof', coalesce(c.ip, 'unknown'));
  IF v_limit IS NOT NULL THEN
    INSERT INTO public.teleconsult_intake_log (form, ok, reason, ip, user_agent, reference) VALUES ('proof', false, v_limit, coalesce(c.ip, 'unknown'), c.user_agent, b.reference);
    RETURN jsonb_build_object('ok', false, 'error', v_limit);
  END IF;

  -- A lapsed hold is written as expired first: the receipt is then a late one.
  IF public.app_teleconsult_hold_lapsed(b.booking_status, b.payment_status, b.hold_expires_at) THEN
    PERFORM public.app_teleconsult_expire(b.clinician_id);
    SELECT * INTO b FROM public.teleconsult_bookings WHERE id = b.id;
  END IF;
  IF b.payment_status IN ('confirmed', 'waived') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'already_confirmed');
  END IF;
  IF b.booking_status NOT IN ('held', 'expired') OR b.payment_status NOT IN ('unpaid', 'proof_submitted', 'rejected', 'underpaid') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'closed');
  END IF;

  v_problem := public.app_teleconsult_proof_problem(p_proof);
  IF v_problem IS NOT NULL THEN
    INSERT INTO public.teleconsult_intake_log (form, ok, reason, ip, user_agent, reference) VALUES ('proof', false, 'bad_payload', coalesce(c.ip, 'unknown'), c.user_agent, b.reference);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
  END IF;
  SELECT count(*) INTO v_count FROM public.teleconsult_payment_proofs WHERE booking_id = b.id;
  IF v_count >= c_max_proofs THEN
    RETURN jsonb_build_object('ok', false, 'error', 'too_many', 'max', c_max_proofs);
  END IF;

  v_bin := decode(p_proof ->> 'data', 'base64');
  v_hash := encode(sha256(v_bin), 'hex');
  SELECT ob.reference INTO v_same
    FROM public.teleconsult_payment_proofs op JOIN public.teleconsult_bookings ob ON ob.id = op.booking_id
   WHERE op.image_sha256 = v_hash AND op.booking_id <> b.id
   LIMIT 1;
  v_late := b.booking_status = 'expired';

  INSERT INTO public.teleconsult_payment_proofs (booking_id, hospital_id, payer_name, amount_claimed, paid_on, reference, note,
                                                 mime, data, bytes, width, height, image_sha256, same_image_as, late, ip, user_agent)
  VALUES (b.id, b.hospital_id, btrim(p_proof ->> 'payerName'), (p_proof ->> 'amount')::numeric, (p_proof ->> 'paidOn')::date,
          nullif(btrim(coalesce(p_proof ->> 'reference', '')), ''), nullif(btrim(coalesce(p_proof ->> 'note', '')), ''),
          p_proof ->> 'mime', p_proof ->> 'data', octet_length(v_bin),
          (p_proof ->> 'width')::numeric::integer, (p_proof ->> 'height')::numeric::integer, v_hash, v_same, v_late,
          c.ip, c.user_agent);
  IF b.payment_status <> 'proof_submitted' THEN
    UPDATE public.teleconsult_bookings SET payment_status = 'proof_submitted' WHERE id = b.id;
  END IF;
  PERFORM public.app_teleconsult_log(b.id, 'patient', NULL, NULL, 'proof_submitted',
    jsonb_build_object('amount', (p_proof ->> 'amount')::numeric, 'late', v_late, 'same_image_as', v_same), c.ip);
  INSERT INTO public.teleconsult_intake_log (form, ok, reason, ip, user_agent, reference) VALUES ('proof', true, 'sent', coalesce(c.ip, 'unknown'), c.user_agent, b.reference);

  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = b.id;
  RETURN public.app_teleconsult_patient_view(b);
END;
$$;

-- The patient cancels: a hold with nothing paid, or a paid booking up to
-- free_change_hours before the start (the payment becomes 'refund due').
CREATE OR REPLACE FUNCTION public.app_teleconsult_patient_cancel(p_token TEXT, p_pin TEXT)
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
  v_view JSONB;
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
  v_view := public.app_teleconsult_patient_view(b);
  IF NOT (v_view ->> 'can_cancel')::boolean THEN
    RETURN jsonb_build_object('ok', false, 'error', 'cannot_cancel');
  END IF;
  UPDATE public.teleconsult_bookings
     SET booking_status = 'cancelled',
         payment_status = CASE WHEN payment_status IN ('confirmed', 'underpaid') THEN 'refund_due' ELSE payment_status END,
         cancel_reason = CASE WHEN payment_status IN ('confirmed', 'underpaid') THEN 'Cancelled by the patient (refund due)'
                              ELSE 'Cancelled by the patient' END
   WHERE id = b.id
  RETURNING * INTO b;
  PERFORM public.app_teleconsult_log(b.id, 'patient', NULL, NULL, 'cancelled_by_patient',
    jsonb_build_object('payment', b.payment_status), c.ip);
  RETURN public.app_teleconsult_patient_view(b);
END;
$$;

-- ── Staff functions: the payments role ──────────────────────────────────────

-- Accept a receipt: the money is in the account. p_amount is what staff saw
-- (NULL = what the patient wrote). Enough money confirms the booking.
CREATE OR REPLACE FUNCTION public.app_teleconsult_confirm_payment(p_proof TEXT, p_amount NUMERIC DEFAULT NULL, p_note TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
  pp public.teleconsult_payment_proofs%ROWTYPE;
  b public.teleconsult_bookings%ROWTYPE;
  v_amount NUMERIC;
  v_total NUMERIC;
  v_refused TEXT;
  v_note TEXT := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
  SELECT * INTO pp FROM public.teleconsult_payment_proofs WHERE id = p_proof;
  IF NOT FOUND THEN RAISE EXCEPTION 'That receipt was not found.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('payments', pp.hospital_id);
  -- The booking first, then the receipt: the same order everywhere, so two staff cannot deadlock.
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = pp.booking_id FOR UPDATE;
  SELECT * INTO pp FROM public.teleconsult_payment_proofs WHERE id = p_proof FOR UPDATE;
  IF pp.status <> 'pending' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'already_decided', 'status', pp.status, 'by', pp.decided_by_name);
  END IF;
  IF b.payment_status IN ('confirmed', 'waived') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'already_paid');
  END IF;
  IF b.payment_status <> 'proof_submitted' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_waiting', 'payment_status', b.payment_status);
  END IF;
  v_amount := coalesce(p_amount, pp.amount_claimed);
  IF v_amount IS NULL OR v_amount < 1 OR v_amount > 100000000 THEN
    RAISE EXCEPTION 'Enter the amount that reached the account, in naira.';
  END IF;
  IF v_note IS NOT NULL AND char_length(v_note) > 300 THEN RAISE EXCEPTION 'The note is too long (300 characters at most).'; END IF;
  v_total := b.amount_received + v_amount;

  IF v_total >= b.fee_quoted THEN
    -- Full payment: the booking must be able to go ahead.
    v_refused := public.app_teleconsult_can_go_ahead(b.id);
    IF v_refused IS NOT NULL THEN
      -- Nothing is changed: staff refund this receipt instead (app_teleconsult_refund_proof).
      RETURN jsonb_build_object('ok', false, 'error', v_refused);
    END IF;
  END IF;

  UPDATE public.teleconsult_payment_proofs
     SET status = 'accepted', decided_amount = v_amount, decided_at = now(), decided_by = me.id, decided_by_name = me.name,
         decision_note = v_note
   WHERE id = pp.id;

  IF v_total >= b.fee_quoted THEN
    UPDATE public.teleconsult_bookings
       SET amount_received = v_total, payment_status = 'confirmed', booking_status = 'confirmed',
           payment_confirmed_at = now(), payment_confirmed_by = me.id, payment_confirmed_by_name = me.name,
           invoice_id = coalesce(invoice_id, gen_random_uuid()::text)
     WHERE id = b.id
    RETURNING * INTO b;
    PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name, 'payment_confirmed',
      jsonb_build_object('amount', v_amount, 'received', v_total, 'claimed', pp.amount_claimed, 'late', pp.late));
  ELSE
    -- Part paid: the patient sends the rest within a fresh window.
    UPDATE public.teleconsult_bookings
       SET amount_received = v_total, payment_status = 'underpaid',
           hold_expires_at = CASE WHEN booking_status = 'held' THEN public.app_teleconsult_new_window(b) ELSE hold_expires_at END
     WHERE id = b.id
    RETURNING * INTO b;
    -- Any other receipt still waiting keeps the payment 'being checked'.
    IF EXISTS (SELECT 1 FROM public.teleconsult_payment_proofs WHERE booking_id = b.id AND status = 'pending') THEN
      UPDATE public.teleconsult_bookings SET payment_status = 'proof_submitted' WHERE id = b.id RETURNING * INTO b;
    END IF;
    PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name, 'payment_part',
      jsonb_build_object('amount', v_amount, 'received', v_total, 'balance', b.fee_quoted - v_total, 'claimed', pp.amount_claimed));
  END IF;

  RETURN jsonb_build_object('ok', true, 'payment_status', b.payment_status, 'booking_status', b.booking_status,
                            'received', b.amount_received, 'balance', greatest(b.fee_quoted - b.amount_received, 0),
                            'invoice_id', b.invoice_id);
END;
$$;

-- Not accepted: the reason is shown to the patient, who may send another.
CREATE OR REPLACE FUNCTION public.app_teleconsult_reject_payment(p_proof TEXT, p_reason TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
  pp public.teleconsult_payment_proofs%ROWTYPE;
  b public.teleconsult_bookings%ROWTYPE;
  v_reason TEXT := btrim(coalesce(p_reason, ''));
BEGIN
  SELECT * INTO pp FROM public.teleconsult_payment_proofs WHERE id = p_proof;
  IF NOT FOUND THEN RAISE EXCEPTION 'That receipt was not found.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('payments', pp.hospital_id);
  IF char_length(v_reason) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'Give the reason (the patient sees it).'; END IF;
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = pp.booking_id FOR UPDATE;
  SELECT * INTO pp FROM public.teleconsult_payment_proofs WHERE id = p_proof FOR UPDATE;
  IF pp.status <> 'pending' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'already_decided', 'status', pp.status, 'by', pp.decided_by_name);
  END IF;
  UPDATE public.teleconsult_payment_proofs
     SET status = 'rejected', decided_at = now(), decided_by = me.id, decided_by_name = me.name, decision_note = v_reason
   WHERE id = pp.id;
  -- Nothing else waiting: back to 'not accepted' (or 'part paid' if some money came), with a fresh window.
  IF b.payment_status = 'proof_submitted'
     AND NOT EXISTS (SELECT 1 FROM public.teleconsult_payment_proofs WHERE booking_id = b.id AND status = 'pending') THEN
    UPDATE public.teleconsult_bookings
       SET payment_status = CASE WHEN amount_received > 0 THEN 'underpaid' ELSE 'rejected' END,
           hold_expires_at = CASE WHEN booking_status = 'held' THEN public.app_teleconsult_new_window(b) ELSE hold_expires_at END
     WHERE id = b.id
    RETURNING * INTO b;
  END IF;
  PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name, 'payment_rejected',
    jsonb_build_object('reason', left(v_reason, 300), 'claimed', pp.amount_claimed));
  RETURN jsonb_build_object('ok', true, 'payment_status', b.payment_status, 'booking_status', b.booking_status);
END;
$$;

-- Money received, but the booking cannot go ahead (paid after the hold ended
-- and the time was taken, after it was cancelled, or after it started): keep
-- the record of the money and make it a refund to pay back.
CREATE OR REPLACE FUNCTION public.app_teleconsult_refund_proof(p_proof TEXT, p_amount NUMERIC DEFAULT NULL, p_note TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
  pp public.teleconsult_payment_proofs%ROWTYPE;
  b public.teleconsult_bookings%ROWTYPE;
  v_amount NUMERIC;
  v_note TEXT := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
  SELECT * INTO pp FROM public.teleconsult_payment_proofs WHERE id = p_proof;
  IF NOT FOUND THEN RAISE EXCEPTION 'That receipt was not found.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('payments', pp.hospital_id);
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = pp.booking_id FOR UPDATE;
  SELECT * INTO pp FROM public.teleconsult_payment_proofs WHERE id = p_proof FOR UPDATE;
  IF pp.status <> 'pending' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'already_decided', 'status', pp.status, 'by', pp.decided_by_name);
  END IF;
  -- Only when the booking really cannot use the money.
  IF b.booking_status IN ('held', 'confirmed') AND b.ends_at > now() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'booking_active');
  END IF;
  IF b.payment_status NOT IN ('proof_submitted') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_waiting', 'payment_status', b.payment_status);
  END IF;
  v_amount := coalesce(p_amount, pp.amount_claimed);
  IF v_amount IS NULL OR v_amount < 1 OR v_amount > 100000000 THEN
    RAISE EXCEPTION 'Enter the amount that reached the account, in naira.';
  END IF;
  IF v_note IS NOT NULL AND char_length(v_note) > 300 THEN RAISE EXCEPTION 'The note is too long (300 characters at most).'; END IF;
  UPDATE public.teleconsult_payment_proofs
     SET status = 'accepted', decided_amount = v_amount, for_refund = true, decided_at = now(),
         decided_by = me.id, decided_by_name = me.name, decision_note = coalesce(v_note, 'Received; to be refunded')
   WHERE id = pp.id;
  UPDATE public.teleconsult_bookings
     SET amount_received = amount_received + v_amount, payment_status = 'refund_due'
   WHERE id = b.id
  RETURNING * INTO b;
  PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name, 'payment_for_refund',
    jsonb_build_object('amount', v_amount, 'booking_status', b.booking_status));
  RETURN jsonb_build_object('ok', true, 'payment_status', b.payment_status, 'received', b.amount_received);
END;
$$;

-- No fee (or no balance), with the reason. The booking goes ahead if its time is still free.
CREATE OR REPLACE FUNCTION public.app_teleconsult_waive(p_booking TEXT, p_reason TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
  b public.teleconsult_bookings%ROWTYPE;
  v_reason TEXT := btrim(coalesce(p_reason, ''));
  v_refused TEXT;
BEGIN
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = p_booking FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'That teleconsultation was not found.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('payments', b.hospital_id);
  IF char_length(v_reason) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'Give the reason for waiving the fee.'; END IF;
  IF b.payment_status = 'proof_submitted' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'receipt_waiting');
  END IF;
  IF b.payment_status NOT IN ('unpaid', 'rejected', 'underpaid') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_waiting', 'payment_status', b.payment_status);
  END IF;
  v_refused := public.app_teleconsult_can_go_ahead(b.id);
  IF v_refused IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', v_refused);
  END IF;
  UPDATE public.teleconsult_bookings
     SET payment_status = 'waived', booking_status = 'confirmed', waive_reason = v_reason,
         payment_confirmed_at = now(), payment_confirmed_by = me.id, payment_confirmed_by_name = me.name
   WHERE id = b.id
  RETURNING * INTO b;
  PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name, 'fee_waived',
    jsonb_build_object('reason', left(v_reason, 300), 'received', b.amount_received));
  RETURN jsonb_build_object('ok', true, 'payment_status', b.payment_status, 'booking_status', b.booking_status);
END;
$$;

-- The refund has been paid back (with how: date, transfer reference).
CREATE OR REPLACE FUNCTION public.app_teleconsult_mark_refunded(p_booking TEXT, p_note TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
  b public.teleconsult_bookings%ROWTYPE;
  v_note TEXT := btrim(coalesce(p_note, ''));
BEGIN
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = p_booking FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'That teleconsultation was not found.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('payments', b.hospital_id);
  IF char_length(v_note) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'Say how the refund was paid (date, transfer reference).'; END IF;
  IF b.payment_status = 'refunded' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'already_refunded', 'by', b.refunded_by_name);
  END IF;
  IF b.payment_status <> 'refund_due' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_refund_due', 'payment_status', b.payment_status);
  END IF;
  UPDATE public.teleconsult_bookings
     SET payment_status = 'refunded', refund_note = v_note, refunded_at = now(), refunded_by_name = me.name
   WHERE id = b.id;
  PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name, 'refunded', jsonb_build_object('note', left(v_note, 300)));
  RETURN jsonb_build_object('ok', true);
END;
$$;

-- ── Privileges ──────────────────────────────────────────────────────────────
REVOKE ALL ON public.teleconsult_payment_proofs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.teleconsult_payment_proofs TO service_role;
-- Members read (the picture too: staff check it against the bank); every write goes through the functions.
GRANT SELECT ON public.teleconsult_payment_proofs TO authenticated;
GRANT SELECT (amount_received, payment_confirmed_at, payment_confirmed_by, payment_confirmed_by_name,
              refund_note, refunded_at, refunded_by_name)
  ON public.teleconsult_bookings TO authenticated;

-- ── Row level security (as the bookings' trail: through the booking) ────────
DO $$
DECLARE
  scoped BOOLEAN := false;
  proof_expr TEXT := 'public.is_app_member() AND EXISTS (SELECT 1 FROM public.teleconsult_bookings b WHERE b.id = booking_id)';
BEGIN
  IF to_regclass('app_private.access_policy_state') IS NOT NULL
     AND to_regprocedure('public.app_can_access_patient(text,text)') IS NOT NULL
     AND to_regprocedure('public.app_can_access_hospital(text)') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM app_private.access_policy_state WHERE hospital_scoped IS TRUE)' INTO scoped;
  END IF;
  ALTER TABLE public.teleconsult_payment_proofs ENABLE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS app_members_all ON public.teleconsult_payment_proofs;
  DROP POLICY IF EXISTS app_scoped_all ON public.teleconsult_payment_proofs;
  IF scoped THEN
    EXECUTE format('CREATE POLICY app_scoped_all ON public.teleconsult_payment_proofs FOR ALL TO authenticated USING (%s) WITH CHECK (%s)',
                   proof_expr, proof_expr);
  ELSE
    CREATE POLICY app_members_all ON public.teleconsult_payment_proofs FOR ALL TO authenticated
      USING (public.is_app_member()) WITH CHECK (public.is_app_member());
  END IF;

  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('teleconsult_payment_proofs', 'parent', NULL, NULL, 'booking_id', 'teleconsult_bookings')
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

DROP POLICY IF EXISTS app_teleconsult_proofs_no_delete ON public.teleconsult_payment_proofs;
CREATE POLICY app_teleconsult_proofs_no_delete ON public.teleconsult_payment_proofs AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

-- ── Function privileges ─────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.app_teleconsult_proofs_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_bookings_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_is_active(TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_hold_lapsed(TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_expire(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_new_window(public.teleconsult_bookings) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_image_ok(BYTEA, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_proof_problem(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_can_go_ahead(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_proof_list(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_patient_view(public.teleconsult_bookings) FROM PUBLIC, anon, authenticated;

-- The patient's functions.
REVOKE ALL ON FUNCTION public.app_teleconsult_visit(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_teleconsult_submit_proof(TEXT, TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_teleconsult_patient_cancel(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_visit(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_submit_proof(TEXT, TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_patient_cancel(TEXT, TEXT) TO anon, authenticated;

-- The staff functions: members only (the role is checked inside).
REVOKE ALL ON FUNCTION public.app_teleconsult_confirm_payment(TEXT, NUMERIC, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_reject_payment(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_refund_proof(TEXT, NUMERIC, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_waive(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_mark_refunded(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_confirm_payment(TEXT, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_reject_payment(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_refund_proof(TEXT, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_waive(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_mark_refunded(TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
