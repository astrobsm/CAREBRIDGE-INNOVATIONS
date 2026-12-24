-- Teleconsultation: "the doctor is running late".
--
-- Before the call starts, the booking's doctor, or a member of staff who may
-- book (the front desk passing on the doctor's message), marks a confirmed
-- booking as running about 10, 20 or 30 minutes late, or "ready now", and can
-- clear it. The patient's private page and waiting room read it with the
-- link + PIN (a NEW function; the patient's page itself is unchanged). Nothing
-- is sent by message. It stops showing once the call starts or ends.
-- Practice bookings work the same, so staff can rehearse it.
--
-- One current notice per booking (teleconsult_running_late). Every change is
-- written to the booking's history (teleconsult_events). The notice goes when
-- the booking goes (ON DELETE CASCADE), so the deletion run needs no change.
--
-- Run AFTER 20270122100000_teleconsult_feedback.sql. Adds one table and four
-- functions; replaces none. Safe to run again.

DO $$
BEGIN
  IF to_regclass('public.teleconsult_feedback') IS NULL THEN
    RAISE EXCEPTION 'Run 20270122100000_teleconsult_feedback.sql first (then this file).';
  END IF;
END $$;

-- ── 1. The notice (one per booking) ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.teleconsult_running_late (
  booking_id TEXT PRIMARY KEY REFERENCES public.teleconsult_bookings (id) ON DELETE CASCADE,
  hospital_id TEXT NOT NULL,
  minutes SMALLINT NOT NULL,
  set_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  set_by TEXT,
  set_by_name TEXT,
  -- 0 is "ready now".
  CONSTRAINT teleconsult_running_late_minutes CHECK (minutes IN (0, 10, 20, 30))
);
CREATE INDEX IF NOT EXISTS teleconsult_running_late_hospital ON public.teleconsult_running_late (hospital_id);

-- No client access: the staff and patient functions only.
REVOKE ALL ON public.teleconsult_running_late FROM PUBLIC, anon, authenticated;
ALTER TABLE public.teleconsult_running_late ENABLE ROW LEVEL SECURITY;

-- Does the notice still apply? Only to a confirmed booking whose call has not
-- started (or ended).
CREATE OR REPLACE FUNCTION public.app_teleconsult_late_applies(b public.teleconsult_bookings)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT b.booking_status = 'confirmed' AND b.call_status IN ('not_started', 'patient_waiting') AND b.revoked_at IS NULL
$$;

-- ── 2. Staff: set or clear ──────────────────────────────────────────────────
-- p_minutes: 10, 20, 30 (late), 0 (ready now) or NULL (clear).
CREATE OR REPLACE FUNCTION public.app_teleconsult_set_late(p_booking TEXT, p_minutes INTEGER)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  b public.teleconsult_bookings%ROWTYPE;
  me RECORD;
  n public.teleconsult_running_late%ROWTYPE;
BEGIN
  SELECT * INTO b FROM public.teleconsult_bookings WHERE id = p_booking FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'That booking was not found.'; END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('view', b.hospital_id);
  IF me.id IS DISTINCT FROM b.clinician_id AND NOT public.app_teleconsult_role_can(me.role, 'book') THEN
    RAISE EXCEPTION 'Only % or a member of staff who may book can say the doctor is running late.', b.clinician_name USING ERRCODE = '42501';
  END IF;
  IF p_minutes IS NOT NULL AND p_minutes NOT IN (0, 10, 20, 30) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'minutes');
  END IF;
  IF p_minutes IS NOT NULL AND NOT public.app_teleconsult_late_applies(b) THEN
    RETURN jsonb_build_object('ok', false, 'error', CASE WHEN b.booking_status <> 'confirmed' THEN 'not_confirmed' ELSE 'started' END);
  END IF;

  IF p_minutes IS NULL THEN
    DELETE FROM public.teleconsult_running_late WHERE booking_id = b.id;
    IF FOUND THEN
      PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name, 'late_cleared', NULL);
    END IF;
    RETURN jsonb_build_object('ok', true, 'late', NULL);
  END IF;

  INSERT INTO public.teleconsult_running_late (booking_id, hospital_id, minutes, set_at, set_by, set_by_name)
  VALUES (b.id, b.hospital_id, p_minutes, now(), me.id, me.name)
  ON CONFLICT (booking_id) DO UPDATE
    SET minutes = EXCLUDED.minutes, set_at = EXCLUDED.set_at, set_by = EXCLUDED.set_by, set_by_name = EXCLUDED.set_by_name
  RETURNING * INTO n;
  PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name,
    CASE WHEN p_minutes = 0 THEN 'ready_now' ELSE 'running_late' END,
    jsonb_build_object('minutes', p_minutes));
  RETURN jsonb_build_object('ok', true, 'late',
    jsonb_build_object('booking_id', n.booking_id, 'minutes', n.minutes, 'set_at', n.set_at, 'set_by_name', n.set_by_name));
END;
$$;

-- Staff: the notices for some bookings of one hospital (the clinic board, a
-- booking card). Notices that no longer apply are left out.
CREATE OR REPLACE FUNCTION public.app_teleconsult_late_list(p_hospital TEXT, p_bookings TEXT[])
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
BEGIN
  SELECT * INTO me FROM public.app_teleconsult_require('view', p_hospital);
  IF p_bookings IS NULL OR cardinality(p_bookings) = 0 THEN
    RETURN '[]'::jsonb;
  END IF;
  IF cardinality(p_bookings) > 500 THEN
    RAISE EXCEPTION 'Ask for at most 500 bookings at a time.';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('booking_id', n.booking_id, 'minutes', n.minutes, 'set_at', n.set_at,
                                        'set_by_name', n.set_by_name) ORDER BY n.booking_id)
      FROM public.teleconsult_running_late n
      JOIN public.teleconsult_bookings b ON b.id = n.booking_id
     WHERE n.booking_id = ANY (p_bookings)
       AND b.hospital_id = p_hospital
       AND public.app_teleconsult_late_applies(b)), '[]'::jsonb);
END;
$$;

-- ── 3. The patient (anonymous, link + PIN) ──────────────────────────────────
-- {"ok": true, "late": null} or {"ok": true, "late": {"minutes", "set_at", "clinician_name"}}.
CREATE OR REPLACE FUNCTION public.app_teleconsult_public_late(p_token TEXT, p_pin TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c RECORD;
  b public.teleconsult_bookings%ROWTYPE;
  n public.teleconsult_running_late%ROWTYPE;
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
  IF b.failed_pin_attempts <> 0 OR b.locked_until IS NOT NULL THEN
    UPDATE public.teleconsult_bookings SET failed_pin_attempts = 0, locked_until = NULL
     WHERE id = b.id RETURNING * INTO b;
  END IF;
  IF NOT public.app_teleconsult_late_applies(b) THEN
    RETURN jsonb_build_object('ok', true, 'late', NULL);
  END IF;
  SELECT * INTO n FROM public.teleconsult_running_late WHERE booking_id = b.id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', true, 'late', NULL);
  END IF;
  RETURN jsonb_build_object('ok', true, 'late',
    jsonb_build_object('minutes', n.minutes, 'set_at', n.set_at, 'clinician_name', b.clinician_name));
END;
$$;

-- ── 4. Who may call what ────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.app_teleconsult_late_applies(public.teleconsult_bookings) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_set_late(TEXT, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_teleconsult_late_list(TEXT, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_set_late(TEXT, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_late_list(TEXT, TEXT[]) TO authenticated;
REVOKE ALL ON FUNCTION public.app_teleconsult_public_late(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_public_late(TEXT, TEXT) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
