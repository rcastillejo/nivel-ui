-- ============================================================
-- client_timezone solo guarda zonas válidas (QA #297, hito 6)
--
-- Prueba 20261231100000_bookings_client_timezone_valid.sql: la columna acepta nulo y
-- las zonas que Postgres conoce, y rechaza cualquier otro texto. Cada caso se deshace.
-- ============================================================

SET request.jwt.claims TO '{"role": "service_role"}';

CREATE SCHEMA IF NOT EXISTS tz6;

CREATE OR REPLACE FUNCTION tz6.eq(p_actual ANYELEMENT, p_expected ANYELEMENT, p_what TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FALLA %: se esperaba %, se obtuvo %', p_what, p_expected, p_actual;
  END IF;
END $$;

-- Inserta una reserva con la zona dada y devuelve el error (o 'ok')
CREATE OR REPLACE FUNCTION tz6.try_insert(p_tz TEXT) RETURNS TEXT
LANGUAGE plpgsql AS $$
DECLARE
  v_user    UUID;
  v_client  UUID;
  v_trainer UUID;
BEGIN
  INSERT INTO auth.users DEFAULT VALUES RETURNING id INTO v_user;
  INSERT INTO auth.users DEFAULT VALUES RETURNING id INTO v_client;
  INSERT INTO public.trainers (user_id, name, email)
  VALUES (v_user, 'Test', 'tz6-' || v_user || '@test.local')
  RETURNING id INTO v_trainer;
  BEGIN
    INSERT INTO public.bookings (client_id, trainer_id, trainer_name, date, time_slot, zone, status, starts_at, client_timezone)
    VALUES (v_client, v_trainer, 'Entrenador', current_date + 3, '09:00', 'gym', 'confirmed', now() + interval '3 days', p_tz);
    RETURN 'ok';
  EXCEPTION WHEN check_violation THEN
    RETURN 'check_violation';
  END;
END $$;

DO $$
BEGIN
  PERFORM tz6.eq(public.is_valid_timezone('America/Lima'), true, 'America/Lima es válida');
  PERFORM tz6.eq(public.is_valid_timezone('UTC'), true, 'UTC es válida');
  PERFORM tz6.eq(public.is_valid_timezone('Europe/Madrid'), true, 'Europe/Madrid es válida');
  PERFORM tz6.eq(public.is_valid_timezone('Mars/Olympus'), false, 'una zona inventada no es válida');
  PERFORM tz6.eq(public.is_valid_timezone(''), false, 'vacío no es válida');
  PERFORM tz6.eq(public.is_valid_timezone(NULL), false, 'nulo no es una zona (la columna admite nulo aparte)');
  PERFORM tz6.eq(public.is_valid_timezone('<script>alert(1)</script>'), false, 'texto cualquiera no es válida');
  RAISE NOTICE 'ok: is_valid_timezone';
END $$;

BEGIN;
DO $$
BEGIN
  PERFORM tz6.eq(tz6.try_insert('America/Lima'), 'ok', 'guarda America/Lima');
  PERFORM tz6.eq(tz6.try_insert('UTC'), 'ok', 'guarda UTC');
  PERFORM tz6.eq(tz6.try_insert(NULL), 'ok', 'guarda nulo (reservas viejas)');
  PERFORM tz6.eq(tz6.try_insert('Mars/Olympus'), 'check_violation', 'rechaza una zona inventada');
  PERFORM tz6.eq(tz6.try_insert(''), 'check_violation', 'rechaza vacío');
  PERFORM tz6.eq(tz6.try_insert('no es una zona'), 'check_violation', 'rechaza texto cualquiera');
  RAISE NOTICE 'ok: bookings.client_timezone';
END $$;
ROLLBACK;

-- La función solo consulta zonas: la ejecutan quienes escriben reservas, no el público
DO $$
BEGIN
  PERFORM tz6.eq(has_function_privilege('anon', 'public.is_valid_timezone(text)', 'EXECUTE'), false, 'anon no ejecuta');
  PERFORM tz6.eq(has_function_privilege('service_role', 'public.is_valid_timezone(text)', 'EXECUTE'), true, 'service_role ejecuta');
  PERFORM tz6.eq(has_function_privilege('authenticated', 'public.is_valid_timezone(text)', 'EXECUTE'), true, 'authenticated ejecuta');
  PERFORM tz6.eq(
    coalesce((SELECT bool_or(c LIKE 'search_path=%') FROM unnest(proconfig) AS c), false), true,
    'search_path fijo')
  FROM pg_proc WHERE oid = 'public.is_valid_timezone(text)'::regprocedure;
  RAISE NOTICE 'ok: permisos de is_valid_timezone';
END $$;
