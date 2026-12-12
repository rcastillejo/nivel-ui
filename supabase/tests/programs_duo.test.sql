-- ============================================================
-- Plan dúo (PRD planes-entrenamiento, hito 5)
--
-- Prueba 20261216000000_programs_duo.sql.
-- Cada caso corre en su transacción y se deshace al final (ROLLBACK).
-- Fechas en hora de Lima, relativas a hoy.
-- ============================================================

SET request.jwt.claims TO '{"role": "service_role"}';

SET request.jwt.claims TO '{"role": "service_role"}';

CREATE SCHEMA IF NOT EXISTS th;

CREATE OR REPLACE FUNCTION th.today() RETURNS DATE
LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'America/Lima')::date $$;

CREATE OR REPLACE FUNCTION th.new_client() RETURNS UUID
LANGUAGE sql AS $$ INSERT INTO auth.users DEFAULT VALUES RETURNING id $$;

CREATE OR REPLACE FUNCTION th.trainer() RETURNS UUID
LANGUAGE plpgsql AS $$
DECLARE
  v_user UUID;
  v_id   UUID;
BEGIN
  SELECT id INTO v_id FROM public.trainers WHERE email = 'th-trainer@test.local';
  IF v_id IS NULL THEN
    INSERT INTO auth.users DEFAULT VALUES RETURNING id INTO v_user;
    INSERT INTO public.trainers (user_id, name, email)
    VALUES (v_user, 'Test', 'th-trainer@test.local')
    RETURNING id INTO v_id;
  END IF;
  RETURN v_id;
END $$;

-- Plan por catálogo pendiente; "custom" dura 20 días
CREATE OR REPLACE FUNCTION th.pending_plan(p_client UUID, p_type TEXT DEFAULT 'monthly', p_total INT DEFAULT 12)
RETURNS UUID LANGUAGE sql AS $$
  INSERT INTO public.programs (name, trainer_id, client_ids, total_sessions, status,
                               plan_type, duration_months, duration_days, freeze_days_allowed, auto_dates)
  VALUES ('Plan', th.trainer(), jsonb_build_array(p_client::text), p_total, 'pending',
          p_type,
          CASE p_type WHEN 'monthly' THEN 1 WHEN 'bimonthly' THEN 2 WHEN 'quarterly' THEN 3 END,
          CASE p_type WHEN 'custom' THEN 20 END,
          CASE p_type WHEN 'monthly' THEN 7 WHEN 'bimonthly' THEN 10 WHEN 'quarterly' THEN 14 ELSE 0 END,
          true)
  RETURNING id
$$;

-- Programa con fechas fijas, como los creados antes del catálogo
CREATE OR REPLACE FUNCTION th.legacy_program(p_client UUID, p_start DATE, p_end DATE,
                                             p_total INT DEFAULT 12, p_used INT DEFAULT 0,
                                             p_status TEXT DEFAULT 'active')
RETURNS UUID LANGUAGE sql AS $$
  INSERT INTO public.programs (name, trainer_id, client_ids, start_date, end_date,
                               total_sessions, used_sessions, status)
  VALUES ('Legacy', th.trainer(), jsonb_build_array(p_client::text), p_start, p_end,
          p_total, p_used, p_status)
  RETURNING id
$$;

CREATE OR REPLACE FUNCTION th.booking(p_client UUID, p_date DATE, p_slot TEXT DEFAULT '10:00')
RETURNS JSONB LANGUAGE sql VOLATILE AS $$
  SELECT jsonb_build_object(
    'client_id',        p_client,
    'trainer_id',       th.trainer(),
    'trainer_name',     'Entrenador Test',
    'date',             p_date,
    'time_slot',        p_slot,
    'duration_minutes', 60,
    'zone',             'gym',
    'status',           'confirmed',
    'starts_at',        ((p_date + p_slot::time) AT TIME ZONE 'America/Lima'),
    'client_timezone',  'America/Lima')
$$;

-- Destino de una reprogramación, como lo arma el servidor
CREATE OR REPLACE FUNCTION th.target(p_date DATE, p_slot TEXT DEFAULT '10:00')
RETURNS JSONB LANGUAGE sql VOLATILE AS $$
  SELECT jsonb_build_object(
    'trainer_id',      th.trainer(),
    'trainer_name',    'Entrenador Test',
    'date',            p_date,
    'time_slot',       p_slot,
    'zone',            'gym',
    'starts_at',       ((p_date + p_slot::time) AT TIME ZONE 'America/Lima'),
    'client_timezone', 'America/Lima')
$$;

-- Reserva con el bloqueo activo
CREATE OR REPLACE FUNCTION th.book_req(p_client UUID, p_date DATE, p_slot TEXT DEFAULT '10:00')
RETURNS public.bookings LANGUAGE sql AS $$
  SELECT * FROM public.book_with_program(th.booking(p_client, p_date, p_slot), true)
$$;

-- Reserva con el bloqueo apagado (comportamiento por defecto)
CREATE OR REPLACE FUNCTION th.book_free(p_client UUID, p_date DATE, p_slot TEXT DEFAULT '10:00')
RETURNS public.bookings LANGUAGE sql AS $$
  SELECT * FROM public.book_with_program(th.booking(p_client, p_date, p_slot))
$$;

CREATE OR REPLACE FUNCTION th.program(p_id UUID) RETURNS public.programs
LANGUAGE sql VOLATILE AS $$ SELECT * FROM public.programs WHERE id = p_id $$;

CREATE OR REPLACE FUNCTION th.booking_row(p_id UUID) RETURNS public.bookings
LANGUAGE sql VOLATILE AS $$ SELECT * FROM public.bookings WHERE id = p_id $$;

CREATE OR REPLACE FUNCTION th.eq(p_actual ANYELEMENT, p_expected ANYELEMENT, p_what TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FALLA %: se esperaba %, se obtuvo %', p_what, p_expected, p_actual;
  END IF;
END $$;

-- Ejecuta p_sql y exige que falle con P0001, el mensaje y (si se indica) el HINT dados
CREATE OR REPLACE FUNCTION th.blocked(p_sql TEXT, p_message TEXT, p_hint TEXT, p_what TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
  v_hint TEXT;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_hint = PG_EXCEPTION_HINT;
    IF SQLSTATE <> 'P0001' OR SQLERRM <> p_message THEN
      RAISE EXCEPTION 'FALLA %: se esperaba P0001 "%", se obtuvo % "%"', p_what, p_message, SQLSTATE, SQLERRM;
    END IF;
    IF p_hint IS NOT NULL AND v_hint IS DISTINCT FROM p_hint THEN
      RAISE EXCEPTION 'FALLA %: se esperaba HINT %, se obtuvo %', p_what, p_hint, v_hint;
    END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'FALLA %: se esperaba el bloqueo "%", no falló', p_what, p_message;
END $$;

-- Termina un plan antes de tiempo, como lo hace el entrenador desde la app

-- Plan por catálogo que empezó hoy con una cita a las 23:00 (hoy, para no quedar en el pasado)
CREATE OR REPLACE FUNCTION th.started_plan(p_client UUID, p_type TEXT DEFAULT 'monthly', p_total INT DEFAULT 12)
RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE
  v_id UUID := th.pending_plan(p_client, p_type, p_total);
BEGIN
  PERFORM th.book_free(p_client, th.today(), '23:00');
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION th.freeze(p_id UUID, p_start DATE, p_days INT) RETURNS JSONB
LANGUAGE sql AS $$ SELECT public.freeze_program(p_id, p_start, p_days) $$;

CREATE OR REPLACE FUNCTION th.hint(p_start DATE, p_end DATE) RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$ SELECT p_start::text || ',' || p_end::text $$;


-- Plan dúo pendiente de un representante, con el nombre opcional del acompañante
CREATE OR REPLACE FUNCTION th.duo_plan(p_client UUID, p_type TEXT DEFAULT 'monthly',
                                       p_companion TEXT DEFAULT 'Ana', p_total INT DEFAULT 12)
RETURNS UUID LANGUAGE sql AS $$
  INSERT INTO public.programs (name, trainer_id, client_ids, total_sessions, status,
                               plan_type, duration_months, freeze_days_allowed, auto_dates,
                               is_duo, companion_name)
  VALUES ('Dúo', th.trainer(), jsonb_build_array(p_client::text), p_total, 'pending',
          p_type,
          CASE p_type WHEN 'monthly' THEN 1 WHEN 'bimonthly' THEN 2 WHEN 'quarterly' THEN 3 END,
          CASE p_type WHEN 'monthly' THEN 7 WHEN 'bimonthly' THEN 10 WHEN 'quarterly' THEN 14 ELSE 0 END,
          true, true, p_companion)
  RETURNING id
$$;

-- Reserva o destino en otra zona
CREATE OR REPLACE FUNCTION th.in_zone(p_row JSONB, p_zone TEXT) RETURNS JSONB
LANGUAGE sql IMMUTABLE AS $$ SELECT p_row || jsonb_build_object('zone', p_zone) $$;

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
-- Restricciones del plan dúo
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  p UUID;
BEGIN
  p := th.duo_plan(c, 'monthly', 'Ana');
  PERFORM th.eq((th.program(p)).is_duo, true, 'dúo mensual');
  PERFORM th.eq((th.program(p)).companion_name, 'Ana', 'guarda el acompañante');

  p := th.duo_plan(th.new_client(), 'quarterly', NULL);
  PERFORM th.eq((th.program(p)).companion_name, NULL::text, 'el acompañante es opcional');
  PERFORM th.eq((th.program(th.pending_plan(th.new_client()))).is_duo, false, 'un plan nuevo no es dúo');
  RAISE NOTICE 'ok: dúo mensual o trimestral con acompañante opcional';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
BEGIN
  PERFORM th.check_violation(format('SELECT th.duo_plan(%L, ''bimonthly'')', c), 'dúo bimestral');
  PERFORM th.check_violation(format('SELECT th.duo_plan(%L, ''custom'')', c), 'dúo "Otro"');
  PERFORM th.check_violation(format(
    'UPDATE public.programs SET client_ids = client_ids || jsonb_build_array(%L) WHERE id = %L',
    th.new_client()::text, th.duo_plan(c)), 'dúo con dos clientes');
  PERFORM th.check_violation(format(
    'UPDATE public.programs SET companion_name = ''Ana'' WHERE id = %L', th.pending_plan(th.new_client())),
    'acompañante en un plan que no es dúo');
  PERFORM th.check_violation(format(
    'UPDATE public.programs SET companion_name = repeat(''a'', 81) WHERE id = %L', th.duo_plan(th.new_client())),
    'acompañante de más de 80 caracteres');
  RAISE NOTICE 'ok: el dúo es solo mensual o trimestral, de un cliente, y el acompañante solo va en dúo';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Reservar con un plan dúo
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  p UUID := th.duo_plan(c);
  b public.bookings;
BEGIN
  b := th.book_req(c, th.today() + 1);
  PERFORM th.eq(b.program_id, p, 'la reserva sale del plan dúo');
  PERFORM th.eq(b.is_duo, true, 'la reserva queda marcada como dúo');
  PERFORM th.eq((th.program(p)).used_sessions, 1, 'descuenta una sola sesión al representante');
  PERFORM th.eq((th.program(p)).status, 'active', 'la primera reserva activa el plan');

  PERFORM public.cancel_booking_with_program(b.id, c);
  PERFORM th.eq((th.program(p)).used_sessions, 0, 'cancelar devuelve la sesión');
  RAISE NOTICE 'ok: una reserva dúo descuenta una sesión al representante';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  b public.bookings;
BEGIN
  PERFORM th.pending_plan(c);
  b := th.book_req(c, th.today() + 1);
  PERFORM th.eq(b.is_duo, false, 'una reserva de un plan personal no es dúo');
  RAISE NOTICE 'ok: un plan personal no marca la reserva como dúo';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  p UUID := th.duo_plan(c);
BEGIN
  PERFORM th.blocked(format(
    'SELECT public.book_with_program(th.in_zone(th.booking(%L, th.today() + 1), ''gabinete''), true)', c),
    'plan_required:gym_only', NULL, 'dúo en el gabinete con bloqueo');
  PERFORM th.eq((th.program(p)).used_sessions, 0, 'no descuenta sesiones');
  RAISE NOTICE 'ok: con bloqueo, el plan dúo no sirve para el gabinete';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  p UUID := th.duo_plan(c);
  b public.bookings;
BEGIN
  SELECT * INTO b FROM public.book_with_program(th.in_zone(th.booking(c, th.today() + 1), 'gabinete'));
  PERFORM th.eq(b.program_id, NULL::uuid, 'sin bloqueo, la reserva del gabinete queda sin plan');
  PERFORM th.eq(b.is_duo, false, 'y no es dúo');
  PERFORM th.eq((th.program(p)).used_sessions, 0, 'el plan dúo no se toca');
  RAISE NOTICE 'ok: sin bloqueo, el gabinete no usa el plan dúo';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Reprogramar una cita dúo
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  p UUID := th.duo_plan(c);
  b public.bookings;
  m public.bookings;
BEGIN
  b := th.book_req(c, th.today() + 1);
  SELECT * INTO m FROM public.reschedule_booking_with_program(b.id, c, th.target(th.today() + 2, '11:00'), true);
  PERFORM th.eq(m.is_duo, true, 'sigue siendo dúo');
  PERFORM th.eq(m.time_slot, '11:00', 'se mueve');
  PERFORM th.eq((th.program(p)).used_sessions, 1, 'no cambia las sesiones');

  PERFORM th.blocked(format(
    'SELECT public.reschedule_booking_with_program(%L, %L, th.in_zone(th.target(th.today() + 3), ''gabinete''), false)',
    b.id, c),
    'plan_required:gym_only', NULL, 'mover una cita dúo al gabinete sin bloqueo');
  PERFORM th.blocked(format(
    'SELECT public.reschedule_booking_with_program(%L, %L, th.in_zone(th.target(th.today() + 3), ''gabinete''), true)',
    b.id, c),
    'plan_required:gym_only', NULL, 'mover una cita dúo al gabinete con bloqueo');
  PERFORM th.eq((th.booking_row(b.id)).zone, 'gym', 'la cita sigue en el gym');
  RAISE NOTICE 'ok: una cita dúo se reprograma solo dentro del gym';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Permisos
-- ------------------------------------------------------------

DO $$
DECLARE
  f TEXT;
  r TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.pick_program_for_booking(uuid, date, boolean, text)',
    'public.book_with_program(jsonb, boolean)',
    'public.reschedule_booking_with_program(uuid, uuid, jsonb, boolean)'
  ] LOOP
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      PERFORM th.eq(has_function_privilege(r, f, 'EXECUTE'), false, r || ' no ejecuta ' || f);
    END LOOP;
    PERFORM th.eq(has_function_privilege('service_role', f, 'EXECUTE'), true, 'service_role ejecuta ' || f);
  END LOOP;
  PERFORM th.eq(to_regprocedure('public.pick_program_for_booking(uuid, date, boolean)'), NULL::regprocedure,
    'la firma anterior ya no existe');
  RAISE NOTICE 'ok: permisos del dúo';
END $$;
