-- ============================================================
-- Disponibilidad del entrenador dentro del horario de atención
-- (PRD horario-atencion-gym, hito 2)
--
-- Prueba 20261221000000_trainer_schedules_business_hours.sql: la base rechaza
-- una hora disponible fuera del horario, aunque se escriba sin pasar por la app.
-- Cada caso corre en su transacción y se deshace (ROLLBACK).
-- 2026-11-16 es lunes; 2026-11-21 sábado; 2026-11-22 domingo.
-- ============================================================

CREATE SCHEMA IF NOT EXISTS th;

CREATE OR REPLACE FUNCTION th.eq(p_actual ANYELEMENT, p_expected ANYELEMENT, p_what TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FALLA %: se esperaba %, se obtuvo %', p_what, p_expected, p_actual;
  END IF;
END $$;

-- Ejecuta p_sql y exige el rechazo 'outside_business_hours' (P0001) con la fecha y hora en HINT
CREATE OR REPLACE FUNCTION th.outside_hours(p_sql TEXT, p_hint TEXT, p_what TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
  v_message TEXT;
  v_hint TEXT;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT, v_hint = PG_EXCEPTION_HINT;
    PERFORM th.eq(v_message, 'outside_business_hours', p_what || ' (mensaje)');
    PERFORM th.eq(v_hint, p_hint, p_what || ' (fecha y hora)');
    RETURN;
  END;
  RAISE EXCEPTION 'FALLA %: se esperaba el rechazo fuera de horario, no falló', p_what;
END $$;

CREATE OR REPLACE FUNCTION th.schedule_trainer() RETURNS UUID
LANGUAGE plpgsql AS $$
DECLARE
  v_user UUID;
  v_id UUID;
BEGIN
  SELECT id INTO v_id FROM public.trainers WHERE email = 'th-schedule@test.local';
  IF v_id IS NULL THEN
    INSERT INTO auth.users DEFAULT VALUES RETURNING id INTO v_user;
    INSERT INTO public.trainers (user_id, name, email)
    VALUES (v_user, 'Horario', 'th-schedule@test.local')
    RETURNING id INTO v_id;
  END IF;
  RETURN v_id;
END $$;

-- ------------------------------------------------------------
-- Dentro del horario se guarda; fuera se rechaza
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  t UUID := th.schedule_trainer();
BEGIN
  INSERT INTO public.trainer_schedules (trainer_id, date, time_slot, is_available) VALUES
    (t, '2026-11-16', '06:00', true),
    (t, '2026-11-16', '20:00', true),
    (t, '2026-11-21', '13:00', true);
  PERFORM th.eq((SELECT count(*)::int FROM public.trainer_schedules WHERE trainer_id = t), 3,
    'apertura y último inicio se guardan');

  PERFORM th.outside_hours(
    format($q$ INSERT INTO public.trainer_schedules (trainer_id, date, time_slot, is_available)
               VALUES (%L, '2026-11-16', '20:30', true) $q$, t),
    '2026-11-16 20:30', 'después del último inicio');
  PERFORM th.outside_hours(
    format($q$ INSERT INTO public.trainer_schedules (trainer_id, date, time_slot, is_available)
               VALUES (%L, '2026-11-16', '05:30', true) $q$, t),
    '2026-11-16 05:30', 'antes de abrir');
  PERFORM th.outside_hours(
    format($q$ INSERT INTO public.trainer_schedules (trainer_id, date, time_slot, is_available)
               VALUES (%L, '2026-11-21', '13:30', true) $q$, t),
    '2026-11-21 13:30', 'sábado después de las 13:00');
  PERFORM th.outside_hours(
    format($q$ INSERT INTO public.trainer_schedules (trainer_id, date, time_slot, is_available)
               VALUES (%L, '2026-11-22', '09:00', true) $q$, t),
    '2026-11-22 09:00', 'domingo cerrado');
  RAISE NOTICE 'ok: disponibilidad dentro y fuera del horario';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Lo no disponible no se valida; marcarlo disponible sí
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  t UUID := th.schedule_trainer();
BEGIN
  INSERT INTO public.trainer_schedules (trainer_id, date, time_slot, is_available)
  VALUES (t, '2026-11-22', '09:00', false);
  PERFORM th.eq((SELECT count(*)::int FROM public.trainer_schedules WHERE trainer_id = t), 1,
    'una hora no disponible fuera del horario se guarda');

  PERFORM th.outside_hours(
    format($q$ UPDATE public.trainer_schedules SET is_available = true
               WHERE trainer_id = %L AND date = '2026-11-22' $q$, t),
    '2026-11-22 09:00', 'marcar disponible un día cerrado');

  -- El upsert de la app: una hora ya guardada que vuelve a escribirse
  INSERT INTO public.trainer_schedules (trainer_id, date, time_slot, is_available)
  VALUES (t, '2026-11-16', '10:00', true);
  PERFORM th.outside_hours(
    format($q$ INSERT INTO public.trainer_schedules (trainer_id, date, time_slot, is_available)
               VALUES (%L, '2026-11-16', '21:00', true)
               ON CONFLICT (trainer_id, date, time_slot) DO UPDATE SET is_available = EXCLUDED.is_available $q$, t),
    '2026-11-16 21:00', 'el upsert también se rechaza fuera de horario');
  RAISE NOTICE 'ok: solo se valida lo disponible';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Si el gimnasio abre el domingo, se acepta dentro de su horario
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  t UUID := th.schedule_trainer();
BEGIN
  UPDATE public.gym_business_hours SET is_open = true, opens_at = '08:00', last_start_at = '12:00' WHERE weekday = 0;
  INSERT INTO public.trainer_schedules (trainer_id, date, time_slot, is_available)
  VALUES (t, '2026-11-22', '08:00', true), (t, '2026-11-22', '12:00', true);
  PERFORM th.eq((SELECT count(*)::int FROM public.trainer_schedules WHERE trainer_id = t), 2, 'domingo abierto');
  PERFORM th.outside_hours(
    format($q$ INSERT INTO public.trainer_schedules (trainer_id, date, time_slot, is_available)
               VALUES (%L, '2026-11-22', '12:30', true) $q$, t),
    '2026-11-22 12:30', 'domingo después de su último inicio');
  RAISE NOTICE 'ok: domingo abierto';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- El entrenador que guarda desde la app (rol authenticated) pasa por la misma regla
-- ------------------------------------------------------------

BEGIN;
GRANT USAGE ON SCHEMA th TO authenticated;
-- En Supabase el rol authenticated ya tiene estos permisos por omisión; aquí se dan
-- dentro de la transacción para que la prueba dependa solo de RLS y del trigger.
GRANT SELECT, INSERT ON public.trainer_schedules TO authenticated;
GRANT SELECT ON public.trainers TO authenticated;
SELECT set_config('th.trainer_id', th.schedule_trainer()::text, true);
SELECT set_config('request.jwt.claim.sub',
  (SELECT user_id::text FROM public.trainers WHERE id = current_setting('th.trainer_id')::uuid), true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  t UUID := current_setting('th.trainer_id')::uuid;
BEGIN
  INSERT INTO public.trainer_schedules (trainer_id, date, time_slot, is_available)
  VALUES (t, '2026-11-16', '09:00', true);
  PERFORM th.outside_hours(
    format($q$ INSERT INTO public.trainer_schedules (trainer_id, date, time_slot, is_available)
               VALUES (%L, '2026-11-22', '09:00', true) $q$, t),
    '2026-11-22 09:00', 'authenticated: domingo cerrado');
  RAISE NOTICE 'ok: el entrenador desde la app';
END $$;
ROLLBACK;
