-- ============================================================
-- Horario de atención del gimnasio (PRD horario-atencion-gym, hito 1)
--
-- Prueba 20261220000000_gym_business_hours.sql.
-- Los casos que escriben corren en su transacción y se deshacen (ROLLBACK).
-- ============================================================

CREATE SCHEMA IF NOT EXISTS th;

CREATE OR REPLACE FUNCTION th.eq(p_actual ANYELEMENT, p_expected ANYELEMENT, p_what TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FALLA %: se esperaba %, se obtuvo %', p_what, p_expected, p_actual;
  END IF;
END $$;

-- Ejecuta p_sql y exige que falle por una restricción CHECK (23514)
CREATE OR REPLACE FUNCTION th.check_violation(p_sql TEXT, p_what TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN check_violation THEN
    RETURN;
  END;
  RAISE EXCEPTION 'FALLA %: se esperaba una violación de CHECK, no falló', p_what;
END $$;

-- ------------------------------------------------------------
-- Horario cargado
-- ------------------------------------------------------------

DO $$
BEGIN
  PERFORM th.eq((SELECT count(*)::int FROM public.gym_business_hours), 7, 'un registro por día');
  PERFORM th.eq((SELECT is_open FROM public.gym_business_hours WHERE weekday = 0), false, 'domingo cerrado');
  PERFORM th.eq(
    (SELECT count(*)::int FROM public.gym_business_hours
      WHERE weekday BETWEEN 1 AND 5 AND is_open AND opens_at = '06:00' AND last_start_at = '20:00'),
    5, 'lunes a viernes 06:00–20:00');
  PERFORM th.eq(
    (SELECT opens_at::text || '-' || last_start_at::text FROM public.gym_business_hours WHERE weekday = 6),
    '06:00:00-13:00:00', 'sábado 06:00–13:00');
  RAISE NOTICE 'ok: horario actual cargado';
END $$;

-- ------------------------------------------------------------
-- Restricciones
-- ------------------------------------------------------------

BEGIN;
DO $$
BEGIN
  PERFORM th.check_violation(
    $q$ INSERT INTO public.gym_business_hours (weekday, is_open) VALUES (7, false) $q$,
    'el día va de 0 a 6');
  PERFORM th.check_violation(
    $q$ UPDATE public.gym_business_hours SET opens_at = NULL WHERE weekday = 1 $q$,
    'un día abierto necesita hora de apertura');
  PERFORM th.check_violation(
    $q$ UPDATE public.gym_business_hours SET opens_at = '21:00' WHERE weekday = 1 $q$,
    'la apertura no puede ser después del último inicio');
  PERFORM th.check_violation(
    $q$ UPDATE public.gym_business_hours SET opens_at = '06:15' WHERE weekday = 1 $q$,
    'las horas van cada 30 minutos');
  PERFORM th.check_violation(
    $q$ UPDATE public.gym_business_hours SET opens_at = '06:00', last_start_at = '12:00' WHERE weekday = 0 $q$,
    'un día cerrado no lleva horas');

  -- El domingo se puede abrir
  UPDATE public.gym_business_hours SET is_open = true, opens_at = '08:00', last_start_at = '12:00' WHERE weekday = 0;
  PERFORM th.eq((SELECT is_open FROM public.gym_business_hours WHERE weekday = 0), true, 'el domingo se puede abrir');

  -- Un solo registro por día
  BEGIN
    INSERT INTO public.gym_business_hours (weekday, is_open) VALUES (1, false);
    RAISE EXCEPTION 'FALLA: se esperaba un día repetido rechazado';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;
  RAISE NOTICE 'ok: restricciones del horario';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Permisos: los usuarios leen, nadie de la app escribe (la edición llega en el hito 3)
-- ------------------------------------------------------------

DO $$
DECLARE
  r TEXT;
BEGIN
  PERFORM th.eq(
    (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.gym_business_hours'::regclass),
    true, 'RLS activado');
  PERFORM th.eq(has_table_privilege('authenticated', 'public.gym_business_hours', 'SELECT'), true,
    'authenticated lee el horario');
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    PERFORM th.eq(has_table_privilege(r, 'public.gym_business_hours', 'INSERT'), false, r || ' no inserta');
    PERFORM th.eq(has_table_privilege(r, 'public.gym_business_hours', 'UPDATE'), false, r || ' no actualiza');
    PERFORM th.eq(has_table_privilege(r, 'public.gym_business_hours', 'DELETE'), false, r || ' no borra');
  END LOOP;
  PERFORM th.eq(has_table_privilege('anon', 'public.gym_business_hours', 'SELECT'), false, 'anon no lee');
  RAISE NOTICE 'ok: permisos del horario';
END $$;

-- Un usuario autenticado ve los 7 días a través de RLS
BEGIN;
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.gym_business_hours) <> 7 THEN
    RAISE EXCEPTION 'FALLA: authenticated debería ver los 7 días';
  END IF;
  RAISE NOTICE 'ok: authenticated ve el horario';
END $$;
ROLLBACK;
