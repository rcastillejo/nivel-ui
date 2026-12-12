-- ============================================================
-- Reservar solo con plan vigente (PRD planes-entrenamiento, hito 2)
--
-- Prueba 20261213000000_programs_require_plan.sql.
-- Cada caso corre en su transacción y se deshace al final (ROLLBACK).
-- Fechas en hora de Lima, relativas a hoy. Con p_require_plan = true una
-- reserva sin plan usable falla con P0001 y el motivo en el mensaje:
-- plan_required:no_plan | plan_required:no_sessions | plan_required:out_of_range
-- (este último con "inicio,fin" del periodo en HINT).
-- ============================================================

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

-- ------------------------------------------------------------
-- Reservar con el bloqueo activo
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
BEGIN
  PERFORM th.blocked(format('SELECT th.book_req(%L, %L)', c, th.today() + 3),
                     'plan_required:no_plan', NULL, 'sin plan');
  PERFORM th.eq((SELECT count(*) FROM public.bookings WHERE client_id = c), 0::bigint, 'no crea la reserva');
  RAISE NOTICE 'ok: sin plan no se reserva';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c    UUID := th.new_client();
  plan UUID := th.pending_plan(c);
  b    public.bookings;
BEGIN
  b := th.book_req(c, th.today() + 5);
  PERFORM th.eq(b.program_id, plan, 'un plan pendiente permite reservar');
  PERFORM th.eq((th.program(plan)).status, 'active', 'y se activa');
  RAISE NOTICE 'ok: un plan pendiente permite reservar';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c    UUID := th.new_client();
  plan UUID := th.legacy_program(c, th.today(), th.today() + 29, 4, 4);
BEGIN
  PERFORM th.blocked(format('SELECT th.book_req(%L, %L)', c, th.today() + 3),
                     'plan_required:no_sessions', NULL, 'sin sesiones');
  PERFORM th.eq((th.program(plan)).used_sessions, 4, 'no descuenta');
  RAISE NOTICE 'ok: sin sesiones no se reserva';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c    UUID := th.new_client();
  plan UUID := th.legacy_program(c, th.today(), th.today() + 29);
  b    public.bookings;
BEGIN
  b := th.book_req(c, th.today() + 29);
  PERFORM th.eq(b.program_id, plan, 'el último día del plan está incluido');

  PERFORM th.blocked(format('SELECT th.book_req(%L, %L)', c, th.today() + 30),
                     'plan_required:out_of_range',
                     th.today()::text || ',' || (th.today() + 29)::text, 'después del fin');
  PERFORM th.eq((th.program(plan)).used_sessions, 1, 'la fallida no descuenta');
  RAISE NOTICE 'ok: fuera de fechas no se reserva';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c    UUID := th.new_client();
  plan UUID := th.pending_plan(c, 'custom');
  p    public.programs;
BEGIN
  -- Inicio aún por ocurrir: 20 días desde la cita más temprana
  PERFORM th.book_req(c, th.today() + 5);
  PERFORM th.book_req(c, th.today() + 20);

  -- Adelantar el inicio vale si todas las citas siguen dentro del periodo
  PERFORM th.book_req(c, th.today() + 1);
  p := th.program(plan);
  PERFORM th.eq(p.start_date, th.today() + 1, 'el inicio se adelanta');
  PERFORM th.eq(p.end_date, th.today() + 20, 'el fin incluye la última cita');

  -- Adelantarlo más dejaría fuera la cita del día 20
  PERFORM th.blocked(format('SELECT th.book_req(%L, %L)', c, th.today()),
                     'plan_required:out_of_range',
                     th.today()::text || ',' || (th.today() + 19)::text, 'deja fuera una cita');
  PERFORM th.eq((th.program(plan)).used_sessions, 3, 'la fallida no descuenta');
  RAISE NOTICE 'ok: con inicio por ocurrir todas las citas caben en el periodo';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  p UUID;
BEGIN
  -- Desde el hito 4 un plan congelado bloquea solo sus días congelados
  p := th.legacy_program(c, th.today(), th.today() + 29, 12, 0, 'frozen');
  UPDATE public.programs
  SET freezes = jsonb_build_array(jsonb_build_object('start', th.today(), 'end', th.today() + 4))
  WHERE id = p;
  PERFORM th.blocked(format('SELECT th.book_req(%L, %L)', c, th.today() + 3),
                     'plan_required:frozen', th.today()::text || ',' || (th.today() + 4)::text,
                     'plan congelado');
  PERFORM th.eq((th.book_req(c, th.today() + 6)).program_id, p, 'fuera del periodo sí reserva');
  RAISE NOTICE 'ok: un plan congelado no permite reservar en sus días congelados';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c       UUID := th.new_client();
  current UUID := th.legacy_program(c, th.today(), th.today() + 9);
  next    UUID := th.pending_plan(c);
  b       public.bookings;
BEGIN
  -- Después del fin del plan vigente se usa el siguiente, que está pendiente
  b := th.book_req(c, th.today() + 15);
  PERFORM th.eq(b.program_id, next, 'usa el plan pendiente');
  PERFORM th.eq((th.program(current)).used_sessions, 0, 'no toca el vigente');
  RAISE NOTICE 'ok: después del plan vigente se usa el siguiente';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Vencimiento
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c    UUID := th.new_client();
  old  UUID := th.legacy_program(c, th.today() - 30, th.today() - 1);
  b    public.bookings;
BEGIN
  -- Con el bloqueo apagado se reserva igual, pero el plan vencido no se usa
  b := th.book_free(c, th.today() + 2);
  PERFORM th.eq(b.program_id, NULL::uuid, 'no descuenta de un plan vencido');
  PERFORM th.eq((th.program(old)).status, 'expired', 'el plan vence al pasar su fin');

  PERFORM th.blocked(format('SELECT th.book_req(%L, %L)', c, th.today() + 3),
                     'plan_required:no_plan', NULL, 'plan vencido con bloqueo');
  RAISE NOTICE 'ok: el plan vence al llegar su fecha de fin';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c    UUID := th.new_client();
  plan UUID := th.legacy_program(c, th.today() - 10, th.today() + 20, 2, 1);
  b    public.bookings;
  p    public.programs;
BEGIN
  -- Usa la última sesión: sigue vigente mientras tenga citas por venir
  b := th.book_req(c, th.today() + 3);
  p := th.program(plan);
  PERFORM th.eq(p.used_sessions, 2, 'sin sesiones libres');
  PERFORM th.eq(p.status, 'active', 'sigue vigente con citas por venir');

  -- Pasada la última cita, vence por sesiones
  p := public.refresh_program_status(plan, th.today() + 4);
  PERFORM th.eq(p.status, 'expired', 'vence al agotar sesiones');

  -- Cancelar una cita devuelve la sesión y lo vuelve a vigente si sigue dentro de fechas
  PERFORM public.cancel_booking_with_program(b.id, c);
  p := th.program(plan);
  PERFORM th.eq(p.used_sessions, 1, 'devuelve la sesión');
  PERFORM th.eq(p.status, 'active', 'vuelve a vigente');
  RAISE NOTICE 'ok: vence al agotar sesiones y cancelar lo reactiva';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c       UUID := th.new_client();
  renewed UUID := th.legacy_program(c, th.today() - 5, th.today() + 20, 12, 3, 'expired');
  b       public.bookings;
BEGIN
  -- Un plan vencido por renovación no revive al cancelar una cita suya
  INSERT INTO public.bookings (client_id, trainer_id, trainer_name, date, time_slot, duration_minutes,
                               zone, status, starts_at, client_timezone, program_id)
  SELECT client_id::uuid, trainer_id::uuid, trainer_name, date::date, time_slot, 60, zone, 'confirmed',
         starts_at::timestamptz, client_timezone, renewed
  FROM jsonb_to_record(th.booking(c, th.today() + 2))
       AS x(client_id text, trainer_id text, trainer_name text, date text, time_slot text,
            zone text, starts_at text, client_timezone text)
  RETURNING * INTO b;

  PERFORM public.cancel_booking_with_program(b.id, c);
  PERFORM th.eq((th.program(renewed)).status, 'expired', 'sigue vencido');
  RAISE NOTICE 'ok: un plan con sesiones libres no revive al cancelar';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Reprogramar
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c    UUID := th.new_client();
  plan UUID := th.legacy_program(c, th.today(), th.today() + 10);
  b    public.bookings;
  r    public.bookings;
BEGIN
  b := th.book_req(c, th.today() + 2);

  PERFORM th.blocked(
    format('SELECT public.reschedule_booking_with_program(%L, %L, %L, true)', b.id, c, th.target(th.today() + 15)),
    'plan_required:out_of_range', th.today()::text || ',' || (th.today() + 10)::text, 'reprogramar fuera de fechas');
  PERFORM th.eq((th.booking_row(b.id)).date, th.today() + 2, 'la cita no se mueve');

  SELECT * INTO r FROM public.reschedule_booking_with_program(b.id, c, th.target(th.today() + 5, '11:00'), true);
  PERFORM th.eq(r.date, th.today() + 5, 'se mueve dentro de fechas');
  PERFORM th.eq(r.time_slot, '11:00', 'nuevo horario');
  PERFORM th.eq((th.program(plan)).used_sessions, 1, 'no consume otra sesión');
  RAISE NOTICE 'ok: reprogramar respeta las fechas del plan';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c    UUID := th.new_client();
  plan UUID := th.pending_plan(c);
  b    public.bookings;
  p    public.programs;
BEGIN
  b := th.book_req(c, th.today() + 2);
  PERFORM public.reschedule_booking_with_program(b.id, c, th.target(th.today() + 6), true);
  p := th.program(plan);
  PERFORM th.eq(p.start_date, th.today() + 6, 'mover la primera cita mueve el inicio');
  PERFORM th.eq(p.end_date, public.program_end_date(th.today() + 6, 'monthly', 1, NULL), 'y el fin');
  RAISE NOTICE 'ok: reprogramar recalcula las fechas';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  b public.bookings;
  n INT;
BEGIN
  -- Cita sin plan (reservada con el bloqueo apagado)
  b := th.book_free(c, th.today() + 2);
  PERFORM th.blocked(
    format('SELECT public.reschedule_booking_with_program(%L, %L, %L, true)', b.id, c, th.target(th.today() + 4)),
    'plan_required:no_plan', NULL, 'reprogramar sin plan');

  -- Con el bloqueo apagado se mueve
  PERFORM public.reschedule_booking_with_program(b.id, c, th.target(th.today() + 4));
  PERFORM th.eq((th.booking_row(b.id)).date, th.today() + 4, 'sin bloqueo se mueve');

  -- Cita ajena o cancelada: no devuelve filas
  SELECT count(*) INTO n FROM public.reschedule_booking_with_program(b.id, th.new_client(), th.target(th.today() + 6));
  PERFORM th.eq(n, 0, 'cita ajena');
  RAISE NOTICE 'ok: reprogramar sin plan y citas ajenas';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c  UUID := th.new_client();
  b1 public.bookings;
  b2 public.bookings;
BEGIN
  PERFORM th.pending_plan(c);
  b1 := th.book_req(c, th.today() + 2);
  b2 := th.book_req(c, th.today() + 3);
  BEGIN
    PERFORM public.reschedule_booking_with_program(b2.id, c, th.target(th.today() + 2), true);
    RAISE EXCEPTION 'FALLA reprogramar a un horario ocupado: no falló';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;
  RAISE NOTICE 'ok: reprogramar a un horario propio ocupado devuelve 23505';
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
    'public.book_with_program(jsonb, boolean)',
    'public.reschedule_booking_with_program(uuid, uuid, jsonb, boolean)',
    'public.refresh_program_status(uuid, date)'
  ] LOOP
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      PERFORM th.eq(has_function_privilege(r, f, 'EXECUTE'), false, r || ' no ejecuta ' || f);
    END LOOP;
    PERFORM th.eq(has_function_privilege('service_role', f, 'EXECUTE'), true, 'service_role ejecuta ' || f);
  END LOOP;
  RAISE NOTICE 'ok: permisos';
END $$;
