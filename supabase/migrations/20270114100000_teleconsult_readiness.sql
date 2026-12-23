-- Teleconsultation: "Ready to open?" check for the hospital admin.
--
-- app_teleconsult_readiness(hospital) answers two questions the app cannot
-- answer by itself:
--   * lockdown:          is the RLS lockdown in force? (app_private.rls_lockdown_state;
--                        null when that table does not exist)
--   * payment_checkers:  how many active staff of this hospital may check
--                        receipts (the teleconsult 'payments' roles)?
-- Only the teleconsult 'manage' roles may ask. It changes nothing and returns
-- no names or patient details.
--
-- Run AFTER the booking file. Additive and safe to run again.

DO $$
BEGIN
  IF to_regprocedure('public.app_teleconsult_require(text, text)') IS NULL THEN
    RAISE EXCEPTION 'Run 20270107100000_teleconsult_booking.sql first.';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.app_teleconsult_readiness(p_hospital TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me RECORD;
  v_lockdown BOOLEAN;
  v_checkers INT;
BEGIN
  IF p_hospital IS NULL OR btrim(p_hospital) = '' THEN
    RAISE EXCEPTION 'Choose a hospital.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO me FROM public.app_teleconsult_require('manage', p_hospital);

  IF to_regclass('app_private.rls_lockdown_state') IS NOT NULL THEN
    EXECUTE 'SELECT bool_and(in_force) FROM app_private.rls_lockdown_state' INTO v_lockdown;
  END IF;

  SELECT count(*)::int INTO v_checkers
    FROM public.users u
   WHERE u.hospital_id = p_hospital
     AND u.is_active IS TRUE
     AND u.role IS DISTINCT FROM 'super_admin'
     AND public.app_teleconsult_role_can(u.role, 'payments');

  RETURN jsonb_build_object('ok', true, 'lockdown', v_lockdown, 'payment_checkers', v_checkers);
END;
$$;

REVOKE ALL ON FUNCTION public.app_teleconsult_readiness(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_teleconsult_readiness(TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
