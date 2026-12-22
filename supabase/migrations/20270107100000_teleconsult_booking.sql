-- ============================================================================
-- Teleconsultation, Phase 1: booking (owner's master prompt, 22 Dec 2026)
--
-- A patient with no login books a video consultation at /teleconsult/book,
-- the server holds the slot, and returns a private link (/teleconsult/visit/
-- <token>) + a short reference (TC-XXXXXX) + the bank details. Payment
-- (receipts, confirmation) is Phase 2; video is Phase 3.
--
-- Design (docs/TELECONSULT_PLAN.md):
--   - anon has NO table access. Patients act only through the
--     app_teleconsult_public_* / _reserve / _visit / _patient_cancel functions.
--   - The server decides the fee, the free slots and every state change.
--   - No double booking: the reserve takes an advisory lock per clinician,
--     expires stale holds, re-checks the slot, then inserts; a partial unique
--     index on (clinician_id, starts_at) for active rows is the backstop.
--   - A hold expires on time without any scheduled job: every read treats an
--     out-of-date unpaid hold as expired, and every reserve writes that change.
--   - Token: 64 hex characters, only its sha256 is kept. PIN: 4 digits chosen
--     by the patient, kept as sha256(salt || ':' || pin). 5 wrong PINs lock the
--     link for 15 minutes; 15 in all revoke it. An unknown link and a revoked
--     link get the same answer.
--   - Booking, payment and call are three separate states (never one field);
--     a trigger allows only the transitions in the plan, and a booking can be
--     'confirmed' only when its payment is 'confirmed' or 'waived'.
--   - Booking stays CLOSED until the hospital's settings are enabled, a bank
--     account is set, and at least one active clinician has a fee and
--     availability. No fee is invented.
--   - Online only: none of these tables is in the device database or sync.
--
-- New tables (classified in app_private.hospital_scoping_classes when present):
--   teleconsult_settings          class 'hospital'
--   teleconsult_clinicians        class 'hospital'
--   teleconsult_availability      class 'hospital'
--   teleconsult_fixed_sessions    class 'service_only' (mirror of WEEKLY_SESSIONS)
--   teleconsult_bookings          class 'patient' (patient_id NULL until matched:
--                                 the row's hospital decides, see app_can_access_patient)
--   teleconsult_events            class 'parent' (booking_id), append-only
--   teleconsult_intake_log        class 'service_only' (rate limits, 30 days)
--
-- Additive and idempotent: safe to run and re-run in the Supabase SQL editor.
-- ============================================================================

-- ── Tables ──────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.teleconsult_settings (
  hospital_id TEXT PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT false,
  bank_name TEXT,
  account_name TEXT,
  account_number TEXT,
  slot_minutes INTEGER NOT NULL DEFAULT 20,
  gap_minutes INTEGER NOT NULL DEFAULT 10,
  min_lead_hours INTEGER NOT NULL DEFAULT 12,
  max_days_ahead INTEGER NOT NULL DEFAULT 30,
  pay_window_minutes INTEGER NOT NULL DEFAULT 60,
  review_target_minutes INTEGER NOT NULL DEFAULT 120,
  join_before_minutes INTEGER NOT NULL DEFAULT 15,
  join_after_minutes INTEGER NOT NULL DEFAULT 30,
  no_show_minutes INTEGER NOT NULL DEFAULT 15,
  free_change_hours INTEGER NOT NULL DEFAULT 12,
  max_reschedules INTEGER NOT NULL DEFAULT 1,
  emergency_number TEXT NOT NULL DEFAULT '112',
  updated_by TEXT,
  updated_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT teleconsult_settings_bank_len CHECK (
    (bank_name IS NULL OR char_length(bank_name) BETWEEN 2 AND 80)
    AND (account_name IS NULL OR char_length(account_name) BETWEEN 2 AND 120)
    AND (account_number IS NULL OR account_number ~ '^[0-9]{10}$')),
  CONSTRAINT teleconsult_settings_ranges CHECK (
    slot_minutes BETWEEN 10 AND 120 AND gap_minutes BETWEEN 0 AND 60
    AND min_lead_hours BETWEEN 0 AND 168 AND max_days_ahead BETWEEN 1 AND 120
    AND pay_window_minutes BETWEEN 15 AND 480 AND review_target_minutes BETWEEN 15 AND 1440
    AND join_before_minutes BETWEEN 0 AND 60 AND join_after_minutes BETWEEN 0 AND 120
    AND no_show_minutes BETWEEN 5 AND 60 AND free_change_hours BETWEEN 0 AND 168
    AND max_reschedules BETWEEN 0 AND 3),
  CONSTRAINT teleconsult_settings_emergency CHECK (emergency_number ~ '^[0-9+ ]{3,20}$'),
  -- Enabled only with a complete bank account (the clinicians and availability are checked by the readiness function).
  CONSTRAINT teleconsult_settings_enabled_bank CHECK (
    NOT enabled OR (bank_name IS NOT NULL AND account_name IS NOT NULL AND account_number IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS public.teleconsult_clinicians (
  hospital_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  public_id UUID NOT NULL DEFAULT gen_random_uuid(),
  display_name TEXT NOT NULL,
  title TEXT,
  mdcn_number TEXT,
  fee_new NUMERIC(12,2),
  fee_follow_up NUMERIC(12,2),
  follows_weekly_sessions BOOLEAN NOT NULL DEFAULT true,
  active BOOLEAN NOT NULL DEFAULT true,
  updated_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (hospital_id, user_id),
  CONSTRAINT teleconsult_clinicians_public_id UNIQUE (public_id),
  CONSTRAINT teleconsult_clinicians_text CHECK (
    char_length(display_name) BETWEEN 2 AND 120
    AND (title IS NULL OR char_length(title) <= 80)
    AND (mdcn_number IS NULL OR char_length(mdcn_number) BETWEEN 3 AND 40)),
  -- NULL = not offered. Never zero: a free visit is a staff waiver.
  CONSTRAINT teleconsult_clinicians_fees CHECK (
    (fee_new IS NULL OR fee_new BETWEEN 1 AND 10000000)
    AND (fee_follow_up IS NULL OR fee_follow_up BETWEEN 1 AND 10000000))
);

CREATE TABLE IF NOT EXISTS public.teleconsult_availability (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  hospital_id TEXT NOT NULL,
  clinician_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  weekday SMALLINT,
  on_date DATE,
  until_date DATE,
  start_time TIME,
  end_time TIME,
  note TEXT,
  active BOOLEAN NOT NULL DEFAULT true,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT teleconsult_availability_kind CHECK (kind IN ('weekly', 'opening', 'block')),
  -- weekly: a weekday and times; opening: one date and times;
  -- block: a date range, whole days (no times) or one part of each day.
  CONSTRAINT teleconsult_availability_shape CHECK (
    (kind = 'weekly' AND weekday BETWEEN 0 AND 6 AND on_date IS NULL AND until_date IS NULL
       AND start_time IS NOT NULL AND end_time IS NOT NULL)
    OR (kind = 'opening' AND weekday IS NULL AND on_date IS NOT NULL AND until_date IS NULL
       AND start_time IS NOT NULL AND end_time IS NOT NULL)
    OR (kind = 'block' AND weekday IS NULL AND on_date IS NOT NULL
       AND (until_date IS NULL OR until_date >= on_date)
       AND ((start_time IS NULL AND end_time IS NULL) OR (start_time IS NOT NULL AND end_time IS NOT NULL)))),
  CONSTRAINT teleconsult_availability_times CHECK (start_time IS NULL OR end_time > start_time),
  CONSTRAINT teleconsult_availability_note CHECK (note IS NULL OR char_length(note) <= 200)
);
CREATE INDEX IF NOT EXISTS teleconsult_availability_clinician_idx
  ON public.teleconsult_availability (clinician_id, hospital_id) WHERE active;

-- The fixed weekly timetable (clinics, ward rounds, theatre) from
-- src/data/clinicLocations.ts WEEKLY_SESSIONS. A test keeps the two in step.
CREATE TABLE IF NOT EXISTS public.teleconsult_fixed_sessions (
  source_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  hospital_code TEXT NOT NULL,
  weekday SMALLINT NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  CONSTRAINT teleconsult_fixed_sessions_shape CHECK (
    kind IN ('clinic', 'ward_round', 'theatre') AND weekday BETWEEN 0 AND 6 AND end_time > start_time)
);

CREATE TABLE IF NOT EXISTS public.teleconsult_bookings (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  reference TEXT NOT NULL,
  hospital_id TEXT NOT NULL,
  clinician_id TEXT NOT NULL,
  clinician_name TEXT NOT NULL,
  patient_id TEXT,
  appointment_id TEXT,
  visit_kind TEXT NOT NULL,
  patient_name TEXT NOT NULL,
  date_of_birth DATE NOT NULL,
  sex TEXT NOT NULL,
  phone TEXT NOT NULL,
  phone_key TEXT NOT NULL,
  email TEXT,
  hospital_number TEXT,
  guardian_name TEXT,
  guardian_relationship TEXT,
  guardian_phone TEXT,
  reason TEXT NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  fee_quoted NUMERIC(12,2) NOT NULL,
  token_hash TEXT NOT NULL,
  pin_salt TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  failed_pin_attempts INTEGER NOT NULL DEFAULT 0,
  pin_failures_total INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  revoked_reason TEXT,
  hold_expires_at TIMESTAMPTZ NOT NULL,
  consent_version TEXT NOT NULL,
  consent_hash TEXT NOT NULL,
  consent_at TIMESTAMPTZ NOT NULL,
  safety_confirmed_at TIMESTAMPTZ NOT NULL,
  booking_status TEXT NOT NULL DEFAULT 'held',
  payment_status TEXT NOT NULL DEFAULT 'unpaid',
  call_status TEXT NOT NULL DEFAULT 'not_started',
  room_name TEXT,
  admitted_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  call_mode TEXT,
  reschedule_count INTEGER NOT NULL DEFAULT 0,
  rescheduled_from TEXT,
  cancel_reason TEXT,
  waive_reason TEXT,
  encounter_id TEXT,
  invoice_id TEXT,
  access_count INTEGER NOT NULL DEFAULT 0,
  last_accessed_at TIMESTAMPTZ,
  created_ip TEXT,
  created_user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT teleconsult_bookings_reference UNIQUE (reference),
  CONSTRAINT teleconsult_bookings_token UNIQUE (token_hash),
  CONSTRAINT teleconsult_bookings_reference_shape CHECK (reference ~ '^TC-[A-HJ-NP-Z2-9]{6}$'),
  CONSTRAINT teleconsult_bookings_secrets CHECK (
    token_hash ~ '^[0-9a-f]{64}$' AND pin_hash ~ '^[0-9a-f]{64}$' AND pin_salt ~ '^[0-9a-f]{16,64}$'
    AND consent_hash ~ '^[0-9a-f]{64}$' AND char_length(consent_version) BETWEEN 1 AND 40),
  CONSTRAINT teleconsult_bookings_kind CHECK (visit_kind IN ('new', 'follow_up')),
  CONSTRAINT teleconsult_bookings_sex CHECK (sex IN ('male', 'female')),
  CONSTRAINT teleconsult_bookings_text CHECK (
    char_length(patient_name) BETWEEN 2 AND 120 AND char_length(phone) BETWEEN 7 AND 20
    AND phone_key ~ '^[0-9]{10}$'
    AND (email IS NULL OR char_length(email) <= 120) AND (hospital_number IS NULL OR char_length(hospital_number) <= 40)
    AND (guardian_name IS NULL OR char_length(guardian_name) BETWEEN 2 AND 120)
    AND (guardian_relationship IS NULL OR char_length(guardian_relationship) BETWEEN 2 AND 40)
    AND (guardian_phone IS NULL OR char_length(guardian_phone) BETWEEN 7 AND 20)
    AND char_length(reason) BETWEEN 3 AND 500
    AND (cancel_reason IS NULL OR char_length(cancel_reason) <= 300)
    AND (waive_reason IS NULL OR char_length(waive_reason) BETWEEN 3 AND 300)
    AND char_length(clinician_name) BETWEEN 2 AND 120),
  CONSTRAINT teleconsult_bookings_times CHECK (ends_at > starts_at AND ends_at - starts_at <= interval '3 hours'),
  CONSTRAINT teleconsult_bookings_fee CHECK (fee_quoted BETWEEN 1 AND 10000000),
  CONSTRAINT teleconsult_bookings_booking_status CHECK (booking_status IN (
    'held', 'expired', 'confirmed', 'completed', 'cancelled', 'rescheduled',
    'no_show_patient', 'no_show_clinician', 'technical_failure')),
  CONSTRAINT teleconsult_bookings_payment_status CHECK (payment_status IN (
    'unpaid', 'proof_submitted', 'confirmed', 'rejected', 'underpaid', 'waived', 'refund_due', 'refunded')),
  CONSTRAINT teleconsult_bookings_call_status CHECK (call_status IN ('not_started', 'patient_waiting', 'in_progress', 'ended')),
  CONSTRAINT teleconsult_bookings_call_mode CHECK (call_mode IS NULL OR call_mode IN ('video', 'audio', 'phone')),
  -- The rule that matters most: no confirmed booking without money (or a recorded waiver).
  CONSTRAINT teleconsult_bookings_confirmed_paid CHECK (
    booking_status <> 'confirmed' OR payment_status IN ('confirmed', 'waived')),
  CONSTRAINT teleconsult_bookings_waive_reason CHECK (payment_status <> 'waived' OR waive_reason IS NOT NULL),
  CONSTRAINT teleconsult_bookings_revoked CHECK (
    revoked_reason IS NULL OR revoked_reason IN ('revoked', 'replaced', 'pin_failures')),
  CONSTRAINT teleconsult_bookings_counters CHECK (
    failed_pin_attempts BETWEEN 0 AND 100 AND pin_failures_total BETWEEN 0 AND 1000
    AND reschedule_count BETWEEN 0 AND 3 AND access_count >= 0)
);

-- The backstop against double booking: one active booking per clinician per start.
CREATE UNIQUE INDEX IF NOT EXISTS teleconsult_bookings_one_active_slot
  ON public.teleconsult_bookings (clinician_id, starts_at)
  WHERE booking_status IN ('held', 'confirmed');
CREATE INDEX IF NOT EXISTS teleconsult_bookings_clinician_time_idx
  ON public.teleconsult_bookings (clinician_id, starts_at);
CREATE INDEX IF NOT EXISTS teleconsult_bookings_hospital_time_idx
  ON public.teleconsult_bookings (hospital_id, starts_at);
CREATE INDEX IF NOT EXISTS teleconsult_bookings_phone_idx
  ON public.teleconsult_bookings (phone_key) WHERE booking_status = 'held';
CREATE INDEX IF NOT EXISTS teleconsult_bookings_patient_idx
  ON public.teleconsult_bookings (patient_id) WHERE patient_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.teleconsult_events (
  id BIGSERIAL PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES public.teleconsult_bookings (id),
  at TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_kind TEXT NOT NULL,
  actor_id TEXT,
  actor_name TEXT,
  event TEXT NOT NULL,
  detail JSONB,
  ip TEXT,
  CONSTRAINT teleconsult_events_actor CHECK (actor_kind IN ('patient', 'staff', 'system', 'provider')),
  CONSTRAINT teleconsult_events_event CHECK (event ~ '^[a-z_]{2,40}$'),
  CONSTRAINT teleconsult_events_detail CHECK (detail IS NULL OR octet_length(detail::text) <= 2000)
);
CREATE INDEX IF NOT EXISTS teleconsult_events_booking_idx ON public.teleconsult_events (booking_id, at);

CREATE TABLE IF NOT EXISTS public.teleconsult_intake_log (
  id BIGSERIAL PRIMARY KEY,
  form TEXT NOT NULL,
  ok BOOLEAN NOT NULL,
  reason TEXT,
  ip TEXT,
  user_agent TEXT,
  reference TEXT,
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS teleconsult_intake_log_ip_idx ON public.teleconsult_intake_log (form, ip, at);

-- ── The weekly timetable mirror (src/data/clinicLocations.ts WEEKLY_SESSIONS) ─
-- Only active sessions. Kept in step by src/domains/teleconsult/__tests__/fixedSessions.test.ts.
INSERT INTO public.teleconsult_fixed_sessions (source_id, kind, hospital_code, weekday, start_time, end_time) VALUES
  ('niger-foundation-ward-round-mon', 'ward_round', 'NFH', 1, '08:00', '09:00'),
  ('st-patricks-independence',        'clinic',     'SPH', 1, '16:00', '17:00'),
  ('st-gabriels-damija',              'clinic',     'SGH', 1, '17:30', '19:00'),
  ('raymond-anikwe',                  'clinic',     'RAH', 2, '10:00', '12:00'),
  ('st-marys',                        'clinic',     'SMH', 2, '15:00', '16:00'),
  ('roza-mystica',                    'clinic',     'RMH', 2, '16:30', '17:30'),
  ('mercy',                           'clinic',     'MCH', 2, '17:30', '18:30'),
  ('niger-foundation-ward-round-wed', 'ward_round', 'NFH', 3, '08:00', '09:00'),
  ('niger-foundation-ward-round-fri', 'ward_round', 'NFH', 5, '08:00', '09:00'),
  ('niger-foundation-clinic',         'clinic',     'NFH', 5, '09:30', '16:00'),
  ('niger-foundation-theatre',        'theatre',    'NFH', 6, '10:00', '17:00')
ON CONFLICT (source_id) DO UPDATE SET
  kind = EXCLUDED.kind, hospital_code = EXCLUDED.hospital_code, weekday = EXCLUDED.weekday,
  start_time = EXCLUDED.start_time, end_time = EXCLUDED.end_time;
DELETE FROM public.teleconsult_fixed_sessions WHERE source_id NOT IN (
  'niger-foundation-ward-round-mon', 'st-patricks-independence', 'st-gabriels-damija', 'raymond-anikwe', 'st-marys',
  'roza-mystica', 'mercy', 'niger-foundation-ward-round-wed', 'niger-foundation-ward-round-fri',
  'niger-foundation-clinic', 'niger-foundation-theatre');

-- ── Guards ──────────────────────────────────────────────────────────────────

-- The three state machines, the frozen facts of a booking, and updated_at.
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

  IF NEW.booking_status IS DISTINCT FROM OLD.booking_status AND NOT (
       (OLD.booking_status = 'held' AND NEW.booking_status IN ('confirmed', 'expired', 'cancelled', 'rescheduled'))
    OR (OLD.booking_status = 'expired' AND NEW.booking_status = 'confirmed')
    OR (OLD.booking_status = 'confirmed' AND NEW.booking_status IN (
          'completed', 'cancelled', 'rescheduled', 'no_show_patient', 'no_show_clinician', 'technical_failure'))) THEN
    RAISE EXCEPTION 'A teleconsultation cannot go from % to %.', OLD.booking_status, NEW.booking_status;
  END IF;

  IF NEW.payment_status IS DISTINCT FROM OLD.payment_status AND NOT (
       (OLD.payment_status = 'unpaid' AND NEW.payment_status IN ('proof_submitted', 'waived'))
    OR (OLD.payment_status = 'proof_submitted' AND NEW.payment_status IN ('confirmed', 'rejected', 'underpaid'))
    OR (OLD.payment_status IN ('rejected', 'underpaid') AND NEW.payment_status = 'proof_submitted')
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

DROP TRIGGER IF EXISTS app_teleconsult_bookings_guard ON public.teleconsult_bookings;
CREATE TRIGGER app_teleconsult_bookings_guard
  BEFORE INSERT OR UPDATE ON public.teleconsult_bookings
  FOR EACH ROW EXECUTE FUNCTION public.app_teleconsult_bookings_guard();

-- The audit trail is append-only, for everyone (functions included).
CREATE OR REPLACE FUNCTION public.app_teleconsult_events_append_only()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The teleconsultation audit trail cannot be changed or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS app_teleconsult_events_append_only ON public.teleconsult_events;
CREATE TRIGGER app_teleconsult_events_append_only
  BEFORE UPDATE OR DELETE ON public.teleconsult_events
  FOR EACH ROW EXECUTE FUNCTION public.app_teleconsult_events_append_only();

-- ── Internal helpers (revoked from anon and members) ────────────────────────

CREATE OR REPLACE FUNCTION public.app_teleconsult_client()
RETURNS TABLE (ip TEXT, user_agent TEXT)
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_headers JSON;
BEGIN
  BEGIN
    v_headers := nullif(current_setting('request.headers', true), '')::json;
  EXCEPTION WHEN OTHERS THEN
    v_headers := NULL;
  END;
  ip := nullif(left(btrim(split_part(coalesce(v_headers ->> 'x-forwarded-for', v_headers ->> 'cf-connecting-ip', v_headers ->> 'x-real-ip', ''), ',', 1)), 64), '');
  user_agent := left(v_headers ->> 'user-agent', 300);
  RETURN NEXT;
END;
$$;

-- TC- and six characters without I, O, 0 or 1 (easy to read out on the phone).
CREATE OR REPLACE FUNCTION public.app_teleconsult_reference()
RETURNS TEXT
LANGUAGE plpgsql
VOLATILE
SET search_path = public, pg_temp
AS $$
DECLARE
  c CONSTANT TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  b BYTEA := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
  r TEXT := '';
BEGIN
  FOR i IN 0..5 LOOP
    r := r || substr(c, 1 + (get_byte(b, i) % 32), 1);
  END LOOP;
  RETURN 'TC-' || r;
END;
$$;

-- The last 10 digits of a Nigerian number (0803..., 234803..., +234803...).
CREATE OR REPLACE FUNCTION public.app_teleconsult_phone_key(p TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE WHEN regexp_replace(coalesce(p, ''), '[\s().-]', '', 'g') ~ '^(\+234|234|0)?[789][01][0-9]{8}$'
              THEN right(regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g'), 10) END
$$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_lagos_today()
RETURNS DATE
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$ SELECT (now() AT TIME ZONE 'Africa/Lagos')::date $$;

-- Is this booking still holding its slot? A held, unpaid booking past its
-- hold time is not, whether or not anything has written 'expired' yet.
-- A held booking with a receipt waiting for staff keeps its slot.
CREATE OR REPLACE FUNCTION public.app_teleconsult_is_active(p_status TEXT, p_payment TEXT, p_hold TIMESTAMPTZ)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT p_status = 'confirmed'
      OR (p_status = 'held' AND (p_payment <> 'unpaid' OR p_hold > now()))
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
     WHERE b.booking_status = 'held' AND b.payment_status = 'unpaid' AND b.hold_expires_at <= now()
       AND (p_clinician IS NULL OR b.clinician_id = p_clinician)
    RETURNING b.id
  LOOP
    INSERT INTO public.teleconsult_events (booking_id, actor_kind, event) VALUES (r.id, 'system', 'hold_expired');
    n := n + 1;
  END LOOP;
  RETURN n;
END;
$$;

-- Does a staff diary appointment of this clinician overlap [s, e)?
-- Appointments are offline-first: only what has synced can be seen here.
CREATE OR REPLACE FUNCTION public.app_teleconsult_appointment_clash(p_clinician TEXT, p_starts TIMESTAMPTZ, p_ends TIMESTAMPTZ)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_has_end BOOLEAN;
  v_clash BOOLEAN := false;
BEGIN
  IF to_regclass('public.appointments') IS NULL THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'appointments' AND column_name = 'clinician_id') THEN
    RETURN false;
  END IF;
  -- Only a real date/time column can be compared; anything else is skipped, not fatal.
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'appointments' AND column_name = 'appointment_date'
                    AND data_type IN ('timestamp with time zone', 'timestamp without time zone', 'date'))
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'appointments' AND column_name = 'appointment_time'
                    AND data_type IN ('text', 'character varying')) THEN
    RETURN false;
  END IF;
  v_has_end := EXISTS (SELECT 1 FROM information_schema.columns
                        WHERE table_schema = 'public' AND table_name = 'appointments' AND column_name = 'end_time'
                          AND data_type IN ('text', 'character varying'));
  EXECUTE format($q$
    SELECT EXISTS (
      SELECT 1 FROM (
        SELECT ((a.appointment_date AT TIME ZONE 'Africa/Lagos')::date + a.appointment_time::time) AT TIME ZONE 'Africa/Lagos' AS s,
               %s AS end_text
          FROM public.appointments a
         WHERE a.clinician_id = $1
           AND coalesce(a.status, 'scheduled') NOT IN ('cancelled', 'no_show', 'completed', 'rescheduled')
           AND a.appointment_date IS NOT NULL
           AND a.appointment_time ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]'
           AND a.appointment_date BETWEEN $2 - interval '2 days' AND $3 + interval '2 days'
      ) x
      WHERE tstzrange(x.s, CASE WHEN x.end_text ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]' AND x.end_text::time > (x.s AT TIME ZONE 'Africa/Lagos')::time
                                THEN ((x.s AT TIME ZONE 'Africa/Lagos')::date + x.end_text::time) AT TIME ZONE 'Africa/Lagos'
                                ELSE x.s + interval '30 minutes' END, '[)')
            && tstzrange($2, $3, '[)'))
  $q$, CASE WHEN v_has_end THEN 'a.end_time' ELSE 'NULL::text' END)
  INTO v_clash USING p_clinician, p_starts, p_ends;
  RETURN coalesce(v_clash, false);
END;
$$;

-- Is booking open at this hospital? (Enabled, bank account, an active
-- clinician with a fee and with availability.)
CREATE OR REPLACE FUNCTION public.app_teleconsult_ready(p_hospital TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.teleconsult_settings s
     WHERE s.hospital_id = p_hospital AND s.enabled
       AND s.bank_name IS NOT NULL AND s.account_name IS NOT NULL AND s.account_number IS NOT NULL
       AND EXISTS (
         SELECT 1 FROM public.teleconsult_clinicians c
          WHERE c.hospital_id = s.hospital_id AND c.active AND (c.fee_new IS NOT NULL OR c.fee_follow_up IS NOT NULL)
            AND EXISTS (SELECT 1 FROM public.teleconsult_availability a
                         WHERE a.clinician_id = c.user_id AND a.hospital_id = c.hospital_id AND a.active
                           AND (a.kind = 'weekly' OR (a.kind = 'opening' AND a.on_date >= public.app_teleconsult_lagos_today())))))
$$;

-- Every free slot of one clinician between two Lagos dates (inclusive):
-- inside a weekly rule or a one-off opening, not blocked, not in the fixed
-- weekly timetable (when the clinician follows it), not overlapping another
-- active teleconsultation (plus the gap) or a synced diary appointment, and
-- inside the earliest/latest booking window.
CREATE OR REPLACE FUNCTION public.app_teleconsult_free_slots(p_clinician TEXT, p_hospital TEXT, p_from DATE, p_to DATE)
RETURNS SETOF TIMESTAMPTZ
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  cfg public.teleconsult_settings%ROWTYPE;
  cl public.teleconsult_clinicians%ROWTYPE;
  d DATE;
  w RECORD;
  t TIME;
  s TIMESTAMPTZ;
  e TIMESTAMPTZ;
  v_slot INTERVAL;
  v_step INTERVAL;
  v_gap INTERVAL;
  v_earliest TIMESTAMPTZ;
  v_latest TIMESTAMPTZ;
BEGIN
  SELECT * INTO cfg FROM public.teleconsult_settings WHERE hospital_id = p_hospital;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT * INTO cl FROM public.teleconsult_clinicians WHERE hospital_id = p_hospital AND user_id = p_clinician AND active;
  IF NOT FOUND THEN RETURN; END IF;
  v_slot := make_interval(mins => cfg.slot_minutes);
  v_gap := make_interval(mins => cfg.gap_minutes);
  v_step := v_slot + v_gap;
  v_earliest := now() + make_interval(hours => cfg.min_lead_hours);
  v_latest := now() + make_interval(days => cfg.max_days_ahead);
  IF p_to - p_from > 62 THEN p_to := p_from + 62; END IF;

  d := p_from;
  WHILE d <= p_to LOOP
    FOR w IN
      SELECT a.start_time, a.end_time FROM public.teleconsult_availability a
       WHERE a.clinician_id = p_clinician AND a.hospital_id = p_hospital AND a.active
         AND ((a.kind = 'weekly' AND a.weekday = extract(dow FROM d)) OR (a.kind = 'opening' AND a.on_date = d))
       ORDER BY a.start_time
    LOOP
      t := w.start_time;
      WHILE t + v_slot <= w.end_time AND t + v_slot > t LOOP
        s := (d + t) AT TIME ZONE 'Africa/Lagos';
        e := s + v_slot;
        IF s >= v_earliest AND s <= v_latest
           -- not blocked (whole day, or overlapping a blocked part of the day)
           AND NOT EXISTS (
             SELECT 1 FROM public.teleconsult_availability b
              WHERE b.clinician_id = p_clinician AND b.hospital_id = p_hospital AND b.active AND b.kind = 'block'
                AND d BETWEEN b.on_date AND coalesce(b.until_date, b.on_date)
                AND (b.start_time IS NULL OR (t < b.end_time AND t + v_slot > b.start_time)))
           -- not during a clinic, ward round or theatre
           AND NOT (cl.follows_weekly_sessions AND EXISTS (
             SELECT 1 FROM public.teleconsult_fixed_sessions f
              WHERE f.weekday = extract(dow FROM d) AND t < f.end_time AND t + v_slot > f.start_time))
           -- not overlapping another teleconsultation of this clinician (with the gap)
           AND NOT EXISTS (
             SELECT 1 FROM public.teleconsult_bookings o
              WHERE o.clinician_id = p_clinician
                AND public.app_teleconsult_is_active(o.booking_status, o.payment_status, o.hold_expires_at)
                AND tstzrange(o.starts_at - v_gap, o.ends_at + v_gap, '[)') && tstzrange(s, e, '[)'))
           -- not overlapping a (synced) diary appointment
           AND NOT public.app_teleconsult_appointment_clash(p_clinician, s, e) THEN
          RETURN NEXT s;
        END IF;
        t := t + v_step;
      END LOOP;
    END LOOP;
    d := d + 1;
  END LOOP;
END;
$$;

-- Who is calling, for the staff functions: the signed-in active member.
CREATE OR REPLACE FUNCTION public.app_teleconsult_me()
RETURNS TABLE (id TEXT, role TEXT, hospital_id TEXT, name TEXT)
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT u.id::text, u.role::text, u.hospital_id::text,
         nullif(btrim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')), '')
    FROM public.users u
   WHERE u.auth_user_id = auth.uid() AND u.is_active IS TRUE
   LIMIT 1
$$;

-- The roles, as src/domains/teleconsult/permissions.ts (a test keeps them in step).
CREATE OR REPLACE FUNCTION public.app_teleconsult_role_can(p_role TEXT, p_action TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT p_role = 'super_admin' OR CASE p_action
    WHEN 'view' THEN p_role = ANY (ARRAY[
      'hospital_admin', 'accountant', 'nurse', 'surgeon', 'doctor', 'plastic_surgeon', 'anaesthetist', 'consultant',
      'resident', 'registrar', 'senior_registrar', 'medical_officer', 'house_officer', 'endocrinologist', 'cardiologist',
      'nephrologist', 'neurologist', 'gastroenterologist', 'obstetrician', 'radio_oncologist'])
    WHEN 'book' THEN p_role = ANY (ARRAY[
      'hospital_admin', 'nurse', 'surgeon', 'doctor', 'plastic_surgeon', 'anaesthetist', 'consultant',
      'resident', 'registrar', 'senior_registrar', 'medical_officer', 'house_officer', 'endocrinologist', 'cardiologist',
      'nephrologist', 'neurologist', 'gastroenterologist', 'obstetrician', 'radio_oncologist'])
    WHEN 'payments' THEN p_role = ANY (ARRAY['hospital_admin', 'accountant', 'surgeon', 'plastic_surgeon', 'consultant'])
    WHEN 'manage' THEN p_role = 'hospital_admin'
    ELSE false
  END
$$;

-- May the caller act on this hospital? Hospital scoping when it exists,
-- otherwise every member (the lockdown-only state).
CREATE OR REPLACE FUNCTION public.app_teleconsult_hospital_ok(p_hospital TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ok BOOLEAN;
BEGIN
  IF to_regprocedure('public.app_can_access_hospital(text)') IS NOT NULL THEN
    EXECUTE 'SELECT public.app_can_access_hospital($1)' INTO v_ok USING p_hospital;
    RETURN coalesce(v_ok, false);
  END IF;
  RETURN public.is_app_member();
END;
$$;

-- Raise unless the caller may do p_action at p_hospital. Returns the caller.
CREATE OR REPLACE FUNCTION public.app_teleconsult_require(p_action TEXT, p_hospital TEXT)
RETURNS TABLE (id TEXT, role TEXT, hospital_id TEXT, name TEXT)
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
BEGIN
  SELECT * INTO me FROM public.app_teleconsult_me();
  IF me.id IS NULL THEN
    RAISE EXCEPTION 'Sign in again to use teleconsultations.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.app_teleconsult_role_can(me.role, p_action) THEN
    RAISE EXCEPTION 'Your role cannot do this in teleconsultations.' USING ERRCODE = '42501';
  END IF;
  IF p_hospital IS NOT NULL AND NOT public.app_teleconsult_hospital_ok(p_hospital) THEN
    RAISE EXCEPTION 'This teleconsultation belongs to another hospital.' USING ERRCODE = '42501';
  END IF;
  id := me.id; role := me.role; hospital_id := me.hospital_id; name := me.name;
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_log(p_booking TEXT, p_kind TEXT, p_actor TEXT, p_actor_name TEXT, p_event TEXT, p_detail JSONB DEFAULT NULL, p_ip TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE sql
VOLATILE
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.teleconsult_events (booking_id, actor_kind, actor_id, actor_name, event, detail, ip)
  VALUES (p_booking, p_kind, p_actor, left(p_actor_name, 120), p_event, p_detail, p_ip)
$$;

-- The rate limits for anonymous forms. NULL = allowed; otherwise the reason.
CREATE OR REPLACE FUNCTION public.app_teleconsult_intake_gate(p_form TEXT, p_ip TEXT)
RETURNS TEXT
LANGUAGE plpgsql
VOLATILE
SET search_path = public, pg_temp
AS $$
DECLARE
  c_ip_per_hour CONSTANT INTEGER := 5;
  c_ip_per_day CONSTANT INTEGER := 15;
  c_ip_failed_per_hour CONSTANT INTEGER := 30;
  c_global_per_day CONSTANT INTEGER := 300;
  v_hour INTEGER;
  v_day INTEGER;
  v_failed INTEGER;
  v_global INTEGER;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('app_teleconsult_intake:' || p_form));
  SELECT count(*) FILTER (WHERE ok AND at > now() - interval '1 hour'),
         count(*) FILTER (WHERE ok),
         count(*) FILTER (WHERE NOT ok AND at > now() - interval '1 hour')
    INTO v_hour, v_day, v_failed
    FROM public.teleconsult_intake_log
   WHERE form = p_form AND ip = p_ip AND at > now() - interval '1 day';
  IF v_hour >= c_ip_per_hour OR v_day >= c_ip_per_day OR v_failed >= c_ip_failed_per_hour THEN
    RETURN 'rate_limited';
  END IF;
  SELECT count(*) INTO v_global FROM public.teleconsult_intake_log WHERE form = p_form AND ok AND at > now() - interval '1 day';
  IF v_global >= c_global_per_day THEN
    RETURN 'rate_limited';
  END IF;
  RETURN NULL;
END;
$$;

-- What is wrong with a booking request (NULL = nothing). Checked again by the
-- table's own CHECKs; this one gives the page a reason it can show.
CREATE OR REPLACE FUNCTION public.app_teleconsult_reserve_problem(p JSONB)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  k TEXT;
  v_dob DATE;
  v_start TIMESTAMPTZ;
  v_pin TEXT := coalesce(p ->> 'pin', '');
  v_email TEXT := btrim(coalesce(p -> 'patient' ->> 'email', ''));
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN RETURN 'payload'; END IF;
  IF octet_length(p::text) > 8000 THEN RETURN 'too_large'; END IF;
  FOR k IN SELECT jsonb_object_keys(p) LOOP
    IF k NOT IN ('v', 'hospitalId', 'clinicianId', 'visitKind', 'startsAt', 'patient', 'guardian', 'reason',
                 'safetyConfirmed', 'consent', 'pin', 'website', 'fillSeconds') THEN
      RETURN 'unknown_field';
    END IF;
  END LOOP;
  IF coalesce(p ->> 'visitKind', '') NOT IN ('new', 'follow_up') THEN RETURN 'visit_kind'; END IF;
  IF coalesce(p ->> 'clinicianId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN 'clinician'; END IF;
  IF char_length(coalesce(p ->> 'hospitalId', '')) NOT BETWEEN 1 AND 80 THEN RETURN 'hospital'; END IF;
  BEGIN
    v_start := (p ->> 'startsAt')::timestamptz;
    v_dob := (p -> 'patient' ->> 'dateOfBirth')::date;
  EXCEPTION WHEN OTHERS THEN
    RETURN 'date';
  END;
  IF v_start IS NULL THEN RETURN 'slot'; END IF;
  IF v_dob IS NULL OR v_dob > public.app_teleconsult_lagos_today() OR v_dob < DATE '1900-01-01' THEN RETURN 'date_of_birth'; END IF;
  IF char_length(btrim(coalesce(p -> 'patient' ->> 'fullName', ''))) NOT BETWEEN 2 AND 120 THEN RETURN 'name'; END IF;
  IF coalesce(p -> 'patient' ->> 'sex', '') NOT IN ('male', 'female') THEN RETURN 'sex'; END IF;
  IF public.app_teleconsult_phone_key(p -> 'patient' ->> 'phone') IS NULL THEN RETURN 'phone'; END IF;
  IF v_email <> '' AND (char_length(v_email) > 120 OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') THEN RETURN 'email'; END IF;
  IF char_length(btrim(coalesce(p -> 'patient' ->> 'hospitalNumber', ''))) > 40 THEN RETURN 'hospital_number'; END IF;
  IF char_length(btrim(coalesce(p ->> 'reason', ''))) NOT BETWEEN 3 AND 500 THEN RETURN 'reason'; END IF;
  IF age((v_start AT TIME ZONE 'Africa/Lagos')::date, v_dob) < interval '18 years' THEN
    IF char_length(btrim(coalesce(p -> 'guardian' ->> 'name', ''))) NOT BETWEEN 2 AND 120
       OR char_length(btrim(coalesce(p -> 'guardian' ->> 'relationship', ''))) NOT BETWEEN 2 AND 40
       OR public.app_teleconsult_phone_key(p -> 'guardian' ->> 'phone') IS NULL THEN
      RETURN 'guardian';
    END IF;
  END IF;
  IF coalesce(p ->> 'safetyConfirmed', '') <> 'true' THEN RETURN 'safety'; END IF;
  IF coalesce(p -> 'consent' ->> 'accepted', '') <> 'true'
     OR coalesce(p -> 'consent' ->> 'hash', '') !~ '^[0-9a-f]{64}$'
     OR char_length(coalesce(p -> 'consent' ->> 'version', '')) NOT BETWEEN 1 AND 40 THEN
    RETURN 'consent';
  END IF;
  IF v_pin !~ '^[0-9]{4}$' THEN RETURN 'pin'; END IF;
  IF v_pin ~ '^(.)\1{3}$' OR v_pin IN ('1234', '4321', '0123', '9876') THEN RETURN 'pin_weak'; END IF;
  RETURN NULL;
END;
$$;

-- Check the link's PIN on an already locked booking row; move the counters
-- and log a refusal. NULL = the PIN is right.
CREATE OR REPLACE FUNCTION public.app_teleconsult_gate(b public.teleconsult_bookings, p_pin TEXT, p_ip TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_fail INTEGER;
  v_total INTEGER;
BEGIN
  IF b.locked_until IS NOT NULL AND b.locked_until > now() THEN
    PERFORM public.app_teleconsult_log(b.id, 'patient', NULL, NULL, 'link_locked', NULL, p_ip);
    RETURN jsonb_build_object('ok', false, 'error', 'locked', 'locked_until', b.locked_until);
  END IF;
  IF coalesce(btrim(p_pin), '') !~ '^[0-9]{4}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'pin_required');
  END IF;
  IF encode(sha256(convert_to(b.pin_salt || ':' || btrim(p_pin), 'UTF8')), 'hex') <> b.pin_hash THEN
    v_fail := b.failed_pin_attempts + 1;
    v_total := b.pin_failures_total + 1;
    IF v_total >= 15 THEN
      UPDATE public.teleconsult_bookings
         SET failed_pin_attempts = v_fail, pin_failures_total = v_total, revoked_at = now(), revoked_reason = 'pin_failures'
       WHERE id = b.id;
      PERFORM public.app_teleconsult_log(b.id, 'patient', NULL, NULL, 'link_revoked_pin', NULL, p_ip);
      RETURN jsonb_build_object('ok', false, 'error', 'invalid');
    END IF;
    IF v_fail >= 5 THEN
      UPDATE public.teleconsult_bookings
         SET failed_pin_attempts = 0, pin_failures_total = v_total, locked_until = now() + interval '15 minutes'
       WHERE id = b.id;
      PERFORM public.app_teleconsult_log(b.id, 'patient', NULL, NULL, 'link_locked', NULL, p_ip);
      RETURN jsonb_build_object('ok', false, 'error', 'locked', 'locked_until', now() + interval '15 minutes');
    END IF;
    UPDATE public.teleconsult_bookings SET failed_pin_attempts = v_fail, pin_failures_total = v_total WHERE id = b.id;
    PERFORM public.app_teleconsult_log(b.id, 'patient', NULL, NULL, 'wrong_pin', NULL, p_ip);
    RETURN jsonb_build_object('ok', false, 'error', 'wrong_pin', 'attempts_left', 5 - v_fail);
  END IF;
  RETURN NULL;
END;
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
BEGIN
  SELECT * INTO cfg FROM public.teleconsult_settings WHERE hospital_id = b.hospital_id;
  SELECT * INTO v_cl FROM public.teleconsult_clinicians WHERE hospital_id = b.hospital_id AND user_id = b.clinician_id;
  IF to_regclass('public.hospitals') IS NOT NULL THEN
    EXECUTE 'SELECT name::text FROM public.hospitals WHERE id::text = $1' INTO v_hospital USING b.hospital_id;
  END IF;
  IF v_status = 'held' AND b.payment_status = 'unpaid' AND b.hold_expires_at <= now() THEN
    v_status := 'expired';
  END IF;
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
    'hold_expires_at', b.hold_expires_at,
    -- The bank details only while money is still expected.
    'bank', CASE WHEN v_status IN ('held', 'expired') AND b.payment_status IN ('unpaid', 'rejected', 'underpaid')
                 THEN jsonb_build_object('bank_name', cfg.bank_name, 'account_name', cfg.account_name, 'account_number', cfg.account_number)
            END,
    'can_cancel', v_status = 'held' AND b.payment_status = 'unpaid',
    'emergency_number', coalesce(cfg.emergency_number, '112'),
    'server_now', now());
END;
$$;

-- ── The functions anyone may call ───────────────────────────────────────────

-- Which hospitals take teleconsultation bookings, and (for one) the clinicians.
CREATE OR REPLACE FUNCTION public.app_teleconsult_public_options(p_hospital TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_open JSONB;
  v_pick TEXT := nullif(btrim(coalesce(p_hospital, '')), '');
  cfg public.teleconsult_settings%ROWTYPE;
  v_clinicians JSONB;
BEGIN
  IF to_regclass('public.hospitals') IS NOT NULL THEN
    EXECUTE $q$
      SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.hospital_id, 'name', coalesce(h.name::text, 'Our practice')) ORDER BY h.name), '[]'::jsonb)
        FROM public.teleconsult_settings s LEFT JOIN public.hospitals h ON h.id::text = s.hospital_id
       WHERE public.app_teleconsult_ready(s.hospital_id)
    $q$ INTO v_open;
  ELSE
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.hospital_id, 'name', 'Our practice')), '[]'::jsonb) INTO v_open
      FROM public.teleconsult_settings s WHERE public.app_teleconsult_ready(s.hospital_id);
  END IF;

  IF v_pick IS NULL AND jsonb_array_length(v_open) = 1 THEN
    v_pick := v_open -> 0 ->> 'id';
  END IF;
  IF v_pick IS NULL OR NOT public.app_teleconsult_ready(v_pick) THEN
    RETURN jsonb_build_object('ok', true, 'open', jsonb_array_length(v_open) > 0, 'hospitals', v_open, 'hospital_id', NULL);
  END IF;

  SELECT * INTO cfg FROM public.teleconsult_settings WHERE hospital_id = v_pick;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', c.public_id, 'name', c.display_name, 'title', c.title, 'mdcn_number', c.mdcn_number,
           'fee_new', c.fee_new, 'fee_follow_up', c.fee_follow_up) ORDER BY c.display_name), '[]'::jsonb)
    INTO v_clinicians
    FROM public.teleconsult_clinicians c
   WHERE c.hospital_id = v_pick AND c.active AND (c.fee_new IS NOT NULL OR c.fee_follow_up IS NOT NULL)
     AND EXISTS (SELECT 1 FROM public.teleconsult_availability a
                  WHERE a.clinician_id = c.user_id AND a.hospital_id = c.hospital_id AND a.active AND a.kind IN ('weekly', 'opening'));

  RETURN jsonb_build_object(
    'ok', true, 'open', true, 'hospitals', v_open, 'hospital_id', v_pick,
    'clinicians', v_clinicians,
    'slot_minutes', cfg.slot_minutes,
    'pay_window_minutes', cfg.pay_window_minutes,
    'min_lead_hours', cfg.min_lead_hours,
    'max_days_ahead', cfg.max_days_ahead,
    'free_change_hours', cfg.free_change_hours,
    'emergency_number', cfg.emergency_number,
    'today', public.app_teleconsult_lagos_today(),
    'server_now', now());
END;
$$;

-- The free slots of one clinician for up to 7 days from p_from.
CREATE OR REPLACE FUNCTION public.app_teleconsult_public_slots(p_hospital TEXT, p_clinician TEXT, p_from DATE)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user TEXT;
  v_from DATE := greatest(coalesce(p_from, public.app_teleconsult_lagos_today()), public.app_teleconsult_lagos_today());
  v_slots JSONB;
BEGIN
  IF NOT public.app_teleconsult_ready(p_hospital) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'closed');
  END IF;
  IF coalesce(p_clinician, '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'clinician');
  END IF;
  SELECT c.user_id INTO v_user FROM public.teleconsult_clinicians c
   WHERE c.public_id = p_clinician::uuid AND c.hospital_id = p_hospital AND c.active;
  IF v_user IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'clinician');
  END IF;
  SELECT coalesce(jsonb_agg(s ORDER BY s), '[]'::jsonb) INTO v_slots
    FROM public.app_teleconsult_free_slots(v_user, p_hospital, v_from, v_from + 6) s;
  RETURN jsonb_build_object('ok', true, 'from', v_from, 'to', v_from + 6, 'slots', v_slots, 'server_now', now());
END;
$$;

-- Hold a slot. Returns the private link's token (once), the reference and the bank details.
CREATE OR REPLACE FUNCTION public.app_teleconsult_reserve(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c RECORD;
  cfg public.teleconsult_settings%ROWTYPE;
  cl public.teleconsult_clinicians%ROWTYPE;
  v_ip TEXT;
  v_gate TEXT;
  v_problem TEXT;
  v_start TIMESTAMPTZ;
  v_end TIMESTAMPTZ;
  v_fee NUMERIC;
  v_ref TEXT;
  v_id TEXT := gen_random_uuid()::text;
  v_token TEXT := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_salt TEXT := replace(gen_random_uuid()::text, '-', '');
  v_phone_key TEXT;
  v_holds INTEGER;
  v_tries INTEGER := 0;
  v_hold TIMESTAMPTZ;
  v_minor BOOLEAN;
  c_min_fill_seconds CONSTANT INTEGER := 8;
  c_holds_per_phone CONSTANT INTEGER := 2;
BEGIN
  SELECT * INTO c FROM public.app_teleconsult_client();
  v_ip := coalesce(c.ip, 'unknown');
  DELETE FROM public.teleconsult_intake_log WHERE at < now() - interval '30 days';

  v_gate := public.app_teleconsult_intake_gate('reserve', v_ip);
  IF v_gate IS NOT NULL THEN
    INSERT INTO public.teleconsult_intake_log (form, ok, reason, ip, user_agent) VALUES ('reserve', false, v_gate, v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', v_gate);
  END IF;

  -- Honeypot or too fast for a person: answer as if it worked, store nothing.
  IF btrim(coalesce(p_payload ->> 'website', '')) <> ''
     OR coalesce(CASE WHEN (p_payload ->> 'fillSeconds') ~ '^[0-9]{1,6}(\.[0-9]+)?$' THEN (p_payload ->> 'fillSeconds')::numeric END,
                 c_min_fill_seconds) < c_min_fill_seconds THEN
    INSERT INTO public.teleconsult_intake_log (form, ok, reason, ip, user_agent)
    VALUES ('reserve', false, CASE WHEN btrim(coalesce(p_payload ->> 'website', '')) <> '' THEN 'honeypot' ELSE 'too_fast' END, v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', true, 'reference', public.app_teleconsult_reference(), 'token', v_token,
                              'hold_expires_at', now() + interval '60 minutes');
  END IF;

  v_problem := public.app_teleconsult_reserve_problem(p_payload);
  IF v_problem IS NOT NULL THEN
    INSERT INTO public.teleconsult_intake_log (form, ok, reason, ip, user_agent) VALUES ('reserve', false, 'bad_payload', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', v_problem);
  END IF;

  IF NOT public.app_teleconsult_ready(p_payload ->> 'hospitalId') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'closed');
  END IF;
  SELECT * INTO cfg FROM public.teleconsult_settings WHERE hospital_id = p_payload ->> 'hospitalId';
  SELECT * INTO cl FROM public.teleconsult_clinicians
   WHERE public_id = (p_payload ->> 'clinicianId')::uuid AND hospital_id = cfg.hospital_id AND active;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bad_payload', 'detail', 'clinician');
  END IF;
  -- The fee is the server's, never the page's.
  v_fee := CASE p_payload ->> 'visitKind' WHEN 'new' THEN cl.fee_new ELSE cl.fee_follow_up END;
  IF v_fee IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_offered');
  END IF;

  v_start := (p_payload ->> 'startsAt')::timestamptz;
  v_end := v_start + make_interval(mins => cfg.slot_minutes);
  v_phone_key := public.app_teleconsult_phone_key(p_payload -> 'patient' ->> 'phone');

  -- One reserve at a time per clinician, so two people cannot take one slot.
  PERFORM pg_advisory_xact_lock(hashtext('app_teleconsult_clinician:' || cl.user_id));
  PERFORM public.app_teleconsult_expire(cl.user_id);

  -- At most two unpaid holds per phone number, so nobody can block the diary.
  SELECT count(*) INTO v_holds FROM public.teleconsult_bookings b
   WHERE b.phone_key = v_phone_key AND b.booking_status = 'held' AND b.payment_status = 'unpaid' AND b.hold_expires_at > now();
  IF v_holds >= c_holds_per_phone THEN
    INSERT INTO public.teleconsult_intake_log (form, ok, reason, ip, user_agent) VALUES ('reserve', false, 'too_many_holds', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'too_many_holds');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.app_teleconsult_free_slots(cl.user_id, cfg.hospital_id,
                   (v_start AT TIME ZONE 'Africa/Lagos')::date, (v_start AT TIME ZONE 'Africa/Lagos')::date) s
                  WHERE s = v_start) THEN
    INSERT INTO public.teleconsult_intake_log (form, ok, reason, ip, user_agent) VALUES ('reserve', false, 'slot_taken', v_ip, c.user_agent);
    RETURN jsonb_build_object('ok', false, 'error', 'slot_taken');
  END IF;

  v_hold := now() + make_interval(mins => cfg.pay_window_minutes);
  v_minor := age((v_start AT TIME ZONE 'Africa/Lagos')::date, (p_payload -> 'patient' ->> 'dateOfBirth')::date) < interval '18 years';
  LOOP
    v_tries := v_tries + 1;
    v_ref := public.app_teleconsult_reference();
    BEGIN
      INSERT INTO public.teleconsult_bookings (
        id, reference, hospital_id, clinician_id, clinician_name, visit_kind,
        patient_name, date_of_birth, sex, phone, phone_key, email, hospital_number,
        guardian_name, guardian_relationship, guardian_phone, reason,
        starts_at, ends_at, fee_quoted, token_hash, pin_salt, pin_hash, hold_expires_at,
        consent_version, consent_hash, consent_at, safety_confirmed_at, created_ip, created_user_agent)
      VALUES (
        v_id, v_ref, cfg.hospital_id, cl.user_id, cl.display_name, p_payload ->> 'visitKind',
        btrim(p_payload -> 'patient' ->> 'fullName'), (p_payload -> 'patient' ->> 'dateOfBirth')::date,
        p_payload -> 'patient' ->> 'sex', btrim(p_payload -> 'patient' ->> 'phone'), v_phone_key,
        nullif(btrim(coalesce(p_payload -> 'patient' ->> 'email', '')), ''),
        nullif(btrim(coalesce(p_payload -> 'patient' ->> 'hospitalNumber', '')), ''),
        CASE WHEN v_minor THEN btrim(p_payload -> 'guardian' ->> 'name') END,
        CASE WHEN v_minor THEN btrim(p_payload -> 'guardian' ->> 'relationship') END,
        CASE WHEN v_minor THEN btrim(p_payload -> 'guardian' ->> 'phone') END,
        btrim(p_payload ->> 'reason'),
        v_start, v_end, v_fee,
        encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), v_salt,
        encode(sha256(convert_to(v_salt || ':' || (p_payload ->> 'pin'), 'UTF8')), 'hex'),
        v_hold, p_payload -> 'consent' ->> 'version', p_payload -> 'consent' ->> 'hash', now(), now(),
        c.ip, c.user_agent);
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      -- The slot index means someone else holds this start (cannot happen under
      -- the lock, kept as the backstop); a reference clash just tries again.
      IF EXISTS (SELECT 1 FROM public.teleconsult_bookings b
                  WHERE b.clinician_id = cl.user_id AND b.starts_at = v_start AND b.booking_status IN ('held', 'confirmed')) THEN
        RETURN jsonb_build_object('ok', false, 'error', 'slot_taken');
      END IF;
      IF v_tries >= 5 THEN RAISE; END IF;
    END;
  END LOOP;

  PERFORM public.app_teleconsult_log(v_id, 'patient', NULL, NULL, 'reserved',
    jsonb_build_object('reference', v_ref, 'visit_kind', p_payload ->> 'visitKind'), c.ip);
  INSERT INTO public.teleconsult_intake_log (form, ok, reason, ip, user_agent, reference) VALUES ('reserve', true, 'held', v_ip, c.user_agent, v_ref);

  RETURN jsonb_build_object(
    'ok', true, 'reference', v_ref, 'token', v_token,
    'starts_at', v_start, 'ends_at', v_end, 'amount', v_fee, 'hold_expires_at', v_hold,
    'clinician_name', cl.display_name,
    'bank', jsonb_build_object('bank_name', cfg.bank_name, 'account_name', cfg.account_name, 'account_number', cfg.account_number));
END;
$$;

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

  IF b.booking_status = 'held' AND b.payment_status = 'unpaid' AND b.hold_expires_at <= now() THEN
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

-- The patient cancels a hold that has not been paid. (Paid bookings: Phase 2.)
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
  IF NOT (b.booking_status = 'held' AND b.payment_status = 'unpaid') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'cannot_cancel');
  END IF;
  UPDATE public.teleconsult_bookings
     SET booking_status = 'cancelled', cancel_reason = 'Cancelled by the patient before paying'
   WHERE id = b.id
  RETURNING * INTO b;
  PERFORM public.app_teleconsult_log(b.id, 'patient', NULL, NULL, 'cancelled_by_patient', NULL, c.ip);
  RETURN public.app_teleconsult_patient_view(b);
END;
$$;

-- ── Staff functions (signed-in members; the role is checked inside) ─────────

CREATE OR REPLACE FUNCTION public.app_teleconsult_save_settings(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
  v_hospital TEXT := nullif(btrim(coalesce(p ->> 'hospitalId', '')), '');
  r public.teleconsult_settings%ROWTYPE;
  v_int TEXT;
BEGIN
  IF v_hospital IS NULL THEN RAISE EXCEPTION 'Choose the hospital.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('manage', v_hospital);
  FOREACH v_int IN ARRAY ARRAY['slotMinutes', 'gapMinutes', 'minLeadHours', 'maxDaysAhead', 'payWindowMinutes', 'reviewTargetMinutes',
                                'joinBeforeMinutes', 'joinAfterMinutes', 'noShowMinutes', 'freeChangeHours', 'maxReschedules'] LOOP
    IF p ? v_int AND coalesce(p ->> v_int, '') !~ '^[0-9]{1,4}$' THEN
      RAISE EXCEPTION 'Enter a whole number for %.', v_int;
    END IF;
  END LOOP;

  INSERT INTO public.teleconsult_settings (hospital_id) VALUES (v_hospital) ON CONFLICT (hospital_id) DO NOTHING;
  UPDATE public.teleconsult_settings s SET
    enabled = coalesce((p ->> 'enabled')::boolean, s.enabled),
    bank_name = CASE WHEN p ? 'bankName' THEN nullif(btrim(coalesce(p ->> 'bankName', '')), '') ELSE s.bank_name END,
    account_name = CASE WHEN p ? 'accountName' THEN nullif(btrim(coalesce(p ->> 'accountName', '')), '') ELSE s.account_name END,
    account_number = CASE WHEN p ? 'accountNumber' THEN nullif(regexp_replace(coalesce(p ->> 'accountNumber', ''), '\s', '', 'g'), '') ELSE s.account_number END,
    slot_minutes = coalesce((p ->> 'slotMinutes')::int, s.slot_minutes),
    gap_minutes = coalesce((p ->> 'gapMinutes')::int, s.gap_minutes),
    min_lead_hours = coalesce((p ->> 'minLeadHours')::int, s.min_lead_hours),
    max_days_ahead = coalesce((p ->> 'maxDaysAhead')::int, s.max_days_ahead),
    pay_window_minutes = coalesce((p ->> 'payWindowMinutes')::int, s.pay_window_minutes),
    review_target_minutes = coalesce((p ->> 'reviewTargetMinutes')::int, s.review_target_minutes),
    join_before_minutes = coalesce((p ->> 'joinBeforeMinutes')::int, s.join_before_minutes),
    join_after_minutes = coalesce((p ->> 'joinAfterMinutes')::int, s.join_after_minutes),
    no_show_minutes = coalesce((p ->> 'noShowMinutes')::int, s.no_show_minutes),
    free_change_hours = coalesce((p ->> 'freeChangeHours')::int, s.free_change_hours),
    max_reschedules = coalesce((p ->> 'maxReschedules')::int, s.max_reschedules),
    emergency_number = coalesce(nullif(btrim(coalesce(p ->> 'emergencyNumber', '')), ''), s.emergency_number),
    updated_by = me.id, updated_by_name = me.name, updated_at = now()
  WHERE s.hospital_id = v_hospital
  RETURNING * INTO r;
  RETURN jsonb_build_object('ok', true, 'ready', public.app_teleconsult_ready(v_hospital), 'enabled', r.enabled);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_save_clinician(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
  v_hospital TEXT := nullif(btrim(coalesce(p ->> 'hospitalId', '')), '');
  v_user TEXT := nullif(btrim(coalesce(p ->> 'userId', '')), '');
  v_fee_new NUMERIC;
  v_fee_fu NUMERIC;
  r public.teleconsult_clinicians%ROWTYPE;
BEGIN
  IF v_hospital IS NULL OR v_user IS NULL THEN RAISE EXCEPTION 'Choose the hospital and the clinician.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('manage', v_hospital);
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id::text = v_user AND u.is_active IS TRUE) THEN
    RAISE EXCEPTION 'That staff account is not active.';
  END IF;
  IF coalesce(p ->> 'feeNew', '') <> '' THEN
    IF (p ->> 'feeNew') !~ '^[0-9]{1,8}(\.[0-9]{1,2})?$' THEN RAISE EXCEPTION 'Enter the new-patient fee in naira.'; END IF;
    v_fee_new := (p ->> 'feeNew')::numeric;
  END IF;
  IF coalesce(p ->> 'feeFollowUp', '') <> '' THEN
    IF (p ->> 'feeFollowUp') !~ '^[0-9]{1,8}(\.[0-9]{1,2})?$' THEN RAISE EXCEPTION 'Enter the follow-up fee in naira.'; END IF;
    v_fee_fu := (p ->> 'feeFollowUp')::numeric;
  END IF;
  INSERT INTO public.teleconsult_clinicians (hospital_id, user_id, display_name, title, mdcn_number, fee_new, fee_follow_up,
                                             follows_weekly_sessions, active, updated_by)
  VALUES (v_hospital, v_user, btrim(coalesce(p ->> 'displayName', '')), nullif(btrim(coalesce(p ->> 'title', '')), ''),
          nullif(btrim(coalesce(p ->> 'mdcnNumber', '')), ''), v_fee_new, v_fee_fu,
          coalesce((p ->> 'followsWeeklySessions')::boolean, true), coalesce((p ->> 'active')::boolean, true), me.id)
  ON CONFLICT (hospital_id, user_id) DO UPDATE SET
    display_name = EXCLUDED.display_name, title = EXCLUDED.title, mdcn_number = EXCLUDED.mdcn_number,
    fee_new = EXCLUDED.fee_new, fee_follow_up = EXCLUDED.fee_follow_up,
    follows_weekly_sessions = EXCLUDED.follows_weekly_sessions, active = EXCLUDED.active,
    updated_by = me.id, updated_at = now()
  RETURNING * INTO r;
  RETURN jsonb_build_object('ok', true, 'ready', public.app_teleconsult_ready(v_hospital));
END;
$$;

-- Weekly rules, one-off openings and blocked dates. A hospital admin edits
-- anyone's; a clinician edits their own.
CREATE OR REPLACE FUNCTION public.app_teleconsult_save_availability(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
  v_hospital TEXT := nullif(btrim(coalesce(p ->> 'hospitalId', '')), '');
  v_clinician TEXT := nullif(btrim(coalesce(p ->> 'clinicianId', '')), '');
  v_id TEXT := nullif(btrim(coalesce(p ->> 'id', '')), '');
  old public.teleconsult_availability%ROWTYPE;
BEGIN
  IF v_hospital IS NULL OR v_clinician IS NULL THEN RAISE EXCEPTION 'Choose the hospital and the clinician.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_me();
  IF me.id IS NULL THEN RAISE EXCEPTION 'Sign in again to use teleconsultations.' USING ERRCODE = '42501'; END IF;
  IF NOT (public.app_teleconsult_role_can(me.role, 'manage') OR me.id = v_clinician) THEN
    RAISE EXCEPTION 'Only a hospital admin or the clinician can change this availability.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.app_teleconsult_hospital_ok(v_hospital) THEN
    RAISE EXCEPTION 'This teleconsultation belongs to another hospital.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.teleconsult_clinicians WHERE hospital_id = v_hospital AND user_id = v_clinician) THEN
    RAISE EXCEPTION 'Add this clinician to teleconsultations first.';
  END IF;

  IF v_id IS NOT NULL THEN
    SELECT * INTO old FROM public.teleconsult_availability WHERE id = v_id FOR UPDATE;
    IF NOT FOUND OR old.hospital_id <> v_hospital OR old.clinician_id <> v_clinician THEN
      RAISE EXCEPTION 'That availability was not found.';
    END IF;
    IF coalesce((p ->> 'remove')::boolean, false) THEN
      UPDATE public.teleconsult_availability SET active = false, updated_at = now() WHERE id = v_id;
      RETURN jsonb_build_object('ok', true, 'id', v_id, 'removed', true);
    END IF;
    UPDATE public.teleconsult_availability SET
      kind = p ->> 'kind', weekday = (p ->> 'weekday')::smallint, on_date = (p ->> 'onDate')::date,
      until_date = (p ->> 'untilDate')::date, start_time = (p ->> 'startTime')::time, end_time = (p ->> 'endTime')::time,
      note = nullif(btrim(coalesce(p ->> 'note', '')), ''), active = true, updated_at = now()
    WHERE id = v_id;
  ELSE
    v_id := gen_random_uuid()::text;
    INSERT INTO public.teleconsult_availability (id, hospital_id, clinician_id, kind, weekday, on_date, until_date, start_time, end_time, note, created_by)
    VALUES (v_id, v_hospital, v_clinician, p ->> 'kind', (p ->> 'weekday')::smallint, (p ->> 'onDate')::date,
            (p ->> 'untilDate')::date, (p ->> 'startTime')::time, (p ->> 'endTime')::time,
            nullif(btrim(coalesce(p ->> 'note', '')), ''), me.id);
  END IF;
  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$$;

-- Link a booking to an existing patient record (staff choose; never automatic).
CREATE OR REPLACE FUNCTION public.app_teleconsult_link_patient(p_booking TEXT, p_patient TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
  b public.teleconsult_bookings%ROWTYPE;
BEGIN
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = p_booking FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'That teleconsultation was not found.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('book', b.hospital_id);
  IF coalesce(btrim(p_patient), '') = '' THEN RAISE EXCEPTION 'Choose the patient.'; END IF;
  IF to_regclass('public.patients') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.patients pt WHERE pt.id::text = p_patient) THEN
      RAISE EXCEPTION 'That patient record has not reached the server yet. Sync this device, then try again.';
    END IF;
  END IF;
  IF to_regprocedure('public.app_can_access_patient(text,text)') IS NOT NULL THEN
    IF NOT public.app_can_access_patient(p_patient, b.hospital_id) THEN
      RAISE EXCEPTION 'That patient belongs to another hospital.' USING ERRCODE = '42501';
    END IF;
  END IF;
  UPDATE public.teleconsult_bookings SET patient_id = p_patient WHERE id = b.id;
  PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name,
    CASE WHEN b.patient_id IS NULL THEN 'patient_linked' ELSE 'patient_relinked' END,
    jsonb_build_object('previous', b.patient_id));
  RETURN jsonb_build_object('ok', true);
END;
$$;

-- Staff cancel. Money already received becomes a refund to settle.
CREATE OR REPLACE FUNCTION public.app_teleconsult_staff_cancel(p_booking TEXT, p_reason TEXT)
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
BEGIN
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = p_booking FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'That teleconsultation was not found.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('view', b.hospital_id);
  IF NOT (public.app_teleconsult_role_can(me.role, 'book') OR public.app_teleconsult_role_can(me.role, 'payments')) THEN
    RAISE EXCEPTION 'Your role cannot cancel teleconsultations.' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_reason) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'Give the reason for cancelling.'; END IF;
  IF b.booking_status NOT IN ('held', 'confirmed') THEN
    RAISE EXCEPTION 'This teleconsultation is already %.', replace(b.booking_status, '_', ' ');
  END IF;
  UPDATE public.teleconsult_bookings SET
    booking_status = 'cancelled', cancel_reason = v_reason,
    payment_status = CASE WHEN payment_status IN ('confirmed', 'underpaid') THEN 'refund_due' ELSE payment_status END
  WHERE id = b.id;
  PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name, 'cancelled_by_staff',
    jsonb_build_object('reason', left(v_reason, 300), 'payment_before', b.payment_status));
  RETURN jsonb_build_object('ok', true);
END;
$$;

-- ── Privileges ──────────────────────────────────────────────────────────────
REVOKE ALL ON public.teleconsult_settings, public.teleconsult_clinicians, public.teleconsult_availability,
              public.teleconsult_fixed_sessions, public.teleconsult_bookings, public.teleconsult_events,
              public.teleconsult_intake_log FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.teleconsult_settings, public.teleconsult_clinicians, public.teleconsult_availability,
             public.teleconsult_fixed_sessions, public.teleconsult_bookings, public.teleconsult_events,
             public.teleconsult_intake_log TO service_role;
REVOKE ALL ON SEQUENCE public.teleconsult_events_id_seq, public.teleconsult_intake_log_id_seq FROM PUBLIC, anon, authenticated;

-- Members read; every write goes through the functions above.
GRANT SELECT ON public.teleconsult_settings, public.teleconsult_clinicians, public.teleconsult_availability,
                public.teleconsult_events TO authenticated;
-- Never the token hash or the PIN.
GRANT SELECT (id, reference, hospital_id, clinician_id, clinician_name, patient_id, appointment_id, visit_kind,
              patient_name, date_of_birth, sex, phone, email, hospital_number, guardian_name, guardian_relationship,
              guardian_phone, reason, starts_at, ends_at, fee_quoted, failed_pin_attempts, pin_failures_total,
              locked_until, revoked_at, revoked_reason, hold_expires_at, consent_version, consent_hash, consent_at,
              safety_confirmed_at, booking_status, payment_status, call_status, admitted_at, ended_at, call_mode,
              reschedule_count, rescheduled_from, cancel_reason, waive_reason, encounter_id, invoice_id,
              access_count, last_accessed_at, created_at, updated_at)
  ON public.teleconsult_bookings TO authenticated;

-- ── Row level security (members; hospital-scoped when scoping is on) ────────
DO $$
DECLARE
  scoped BOOLEAN := false;
  t TEXT;
  hosp_expr TEXT := 'public.app_can_access_hospital(hospital_id::text)';
  booking_expr TEXT := 'public.app_can_access_patient(patient_id::text, hospital_id::text)';
  event_expr TEXT := 'public.is_app_member() AND EXISTS (SELECT 1 FROM public.teleconsult_bookings b WHERE b.id = booking_id)';
BEGIN
  IF to_regclass('app_private.access_policy_state') IS NOT NULL
     AND to_regprocedure('public.app_can_access_patient(text,text)') IS NOT NULL
     AND to_regprocedure('public.app_can_access_hospital(text)') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM app_private.access_policy_state WHERE hospital_scoped IS TRUE)' INTO scoped;
  END IF;

  FOREACH t IN ARRAY ARRAY['teleconsult_settings', 'teleconsult_clinicians', 'teleconsult_availability',
                           'teleconsult_bookings', 'teleconsult_events'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS app_members_all ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS app_scoped_all ON public.%I', t);
    IF scoped THEN
      EXECUTE format('CREATE POLICY app_scoped_all ON public.%I FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', t,
        CASE t WHEN 'teleconsult_bookings' THEN booking_expr WHEN 'teleconsult_events' THEN event_expr ELSE hosp_expr END,
        CASE t WHEN 'teleconsult_bookings' THEN booking_expr WHEN 'teleconsult_events' THEN event_expr ELSE hosp_expr END);
    ELSE
      EXECUTE format('CREATE POLICY app_members_all ON public.%I FOR ALL TO authenticated '
                     'USING (public.is_app_member()) WITH CHECK (public.is_app_member())', t);
    END IF;
  END LOOP;
  -- No client access at all.
  ALTER TABLE public.teleconsult_fixed_sessions ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.teleconsult_intake_log ENABLE ROW LEVEL SECURITY;

  IF to_regclass('app_private.hospital_scoping_classes') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO app_private.hospital_scoping_classes (tablename, class, patient_col, hospital_col, parent_col, parent_table) VALUES
        ('teleconsult_settings',       'hospital',     NULL,         'hospital_id', NULL,         NULL),
        ('teleconsult_clinicians',     'hospital',     NULL,         'hospital_id', NULL,         NULL),
        ('teleconsult_availability',   'hospital',     NULL,         'hospital_id', NULL,         NULL),
        ('teleconsult_fixed_sessions', 'service_only', NULL,         NULL,          NULL,         NULL),
        ('teleconsult_bookings',       'patient',      'patient_id', 'hospital_id', NULL,         NULL),
        ('teleconsult_events',         'parent',       NULL,         NULL,          'booking_id', 'teleconsult_bookings'),
        ('teleconsult_intake_log',     'service_only', NULL,         NULL,          NULL,         NULL)
      ON CONFLICT (tablename) DO NOTHING
    $q$;
  END IF;
END $$;

-- Nobody deletes a booking or its trail; members never write directly.
DROP POLICY IF EXISTS app_teleconsult_bookings_no_delete ON public.teleconsult_bookings;
CREATE POLICY app_teleconsult_bookings_no_delete ON public.teleconsult_bookings AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);
DROP POLICY IF EXISTS app_teleconsult_events_no_delete ON public.teleconsult_events;
CREATE POLICY app_teleconsult_events_no_delete ON public.teleconsult_events AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

-- ── Function privileges ─────────────────────────────────────────────────────
-- Helpers: nobody but the owner (the SECURITY DEFINER functions call them).
REVOKE ALL ON FUNCTION public.app_teleconsult_client() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_reference() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_phone_key(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_lagos_today() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_is_active(TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_expire(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_appointment_clash(TEXT, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_ready(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_free_slots(TEXT, TEXT, DATE, DATE) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_me() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_role_can(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_hospital_ok(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_require(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_log(TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_intake_gate(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_reserve_problem(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_gate(public.teleconsult_bookings, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_patient_view(public.teleconsult_bookings) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_bookings_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_events_append_only() FROM PUBLIC, anon, authenticated;

-- The patient's functions.
REVOKE ALL ON FUNCTION public.app_teleconsult_public_options(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_teleconsult_public_slots(TEXT, TEXT, DATE) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_teleconsult_reserve(JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_teleconsult_visit(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_teleconsult_patient_cancel(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_public_options(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_public_slots(TEXT, TEXT, DATE) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_reserve(JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_visit(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_patient_cancel(TEXT, TEXT) TO anon, authenticated;

-- The staff functions: members only (the role is checked inside).
REVOKE ALL ON FUNCTION public.app_teleconsult_save_settings(JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_save_clinician(JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_save_availability(JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_link_patient(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_staff_cancel(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_save_settings(JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_save_clinician(JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_save_availability(JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_link_patient(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_staff_cancel(TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
