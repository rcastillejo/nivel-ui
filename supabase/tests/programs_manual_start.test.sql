-- ============================================================
-- Fecha de inicio manual (PRD planes-entrenamiento, hito 10)
--
-- Prueba 20261218000000_programs_manual_start.sql.
-- Cada caso corre en su transacción y se deshace al final (ROLLBACK).
-- Fechas en hora de Lima, relativas a hoy.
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

CREATE OR REPLACE FUNCTION th.freeze(p_id UUID, p_start DATE, p_days INT) RETURNS JSONB
LANGUAGE sql AS $$ SELECT public.freeze_program(p_id, p_start, p_days) $$;

-- Plan mensual registrado con fecha de inicio: pendiente, con inicio y fin fijos (30 días)
CREATE OR REPLACE FUNCTION th.manual_plan(p_client UUID, p_start DATE, p_total INT DEFAULT 12)
RETURNS UUID LANGUAGE sql AS $$
  INSERT INTO public.programs (name, trainer_id, client_ids, start_date, end_date, total_sessions, status,
                               plan_type, duration_months, freeze_days_allowed, auto_dates)
  VALUES ('Manual', th.trainer(), jsonb_build_array(p_client::text), p_start, p_start + 29, p_total,
          'pending', 'monthly', 1, 7, false)
  RETURNING id
$$;

-- ------------------------------------------------------------
-- Empieza en su fecha, no con la primera reserva
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  p UUID := th.manual_plan(c, th.today());
  f UUID := th.manual_plan(th.new_client(), th.today() + 5);
BEGIN
  PERFORM public.refresh_program_status(p);
  PERFORM th.eq((th.program(p)).status, 'active', 'su inicio es hoy: vigente');
  PERFORM th.eq((th.program(p)).start_date, th.today(), 'conserva el inicio');
  PERFORM th.eq((th.program(p)).end_date, th.today() + 29, 'conserva el fin');

  PERFORM public.refresh_program_status(f);
  PERFORM th.eq((th.program(f)).status, 'pending', 'inicio por llegar: sigue pendiente');
  PERFORM th.eq((th.program(f)).start_date, th.today() + 5, 'sin reservas no pierde su inicio');
  RAISE NOTICE 'ok: el plan de inicio manual empieza en su fecha';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  p UUID := th.manual_plan(c, th.today() - 40);
BEGIN
  PERFORM public.refresh_program_status(p);
  PERFORM th.eq((th.program(p)).status, 'expired', 'su fin ya pasó: vencido');
  RAISE NOTICE 'ok: un plan de inicio manual cuyo fin pasó vence';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Nunca dos planes en curso a la vez
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c   UUID := th.new_client();
  cur UUID := th.legacy_program(c, th.today() - 20, th.today() + 10);
  p   UUID := th.manual_plan(c, th.today() - 1);
BEGIN
  PERFORM public.refresh_program_status(p);
  PERFORM th.eq((th.program(p)).status, 'pending', 'otro plan del cliente sigue en curso: espera');

  UPDATE public.programs SET end_date = th.today() - 1 WHERE id = cur;
  PERFORM public.refresh_program_status(p);
  PERFORM th.eq((th.program(p)).status, 'active', 'el otro plan ya terminó: empieza');
  RAISE NOTICE 'ok: no empieza mientras otro plan del cliente siga en curso';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Reservas dentro de sus fechas
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  p UUID := th.manual_plan(c, th.today() + 3);
  b public.bookings;
BEGIN
  PERFORM th.blocked(format('SELECT th.book_req(%L, %L)', c, th.today() + 1),
    'plan_required:out_of_range', (th.today() + 3)::text || ',' || (th.today() + 32)::text,
    'antes de su inicio no cubre citas');

  b := th.book_req(c, th.today() + 4);
  PERFORM th.eq(b.program_id, p, 'una cita dentro de sus fechas usa el plan');
  PERFORM th.eq((th.program(p)).used_sessions, 1, 'descuenta la sesión');
  PERFORM th.eq((th.program(p)).status, 'pending', 'sigue pendiente hasta su inicio');
  PERFORM th.eq((th.program(p)).start_date, th.today() + 3, 'la reserva no mueve el inicio');
  RAISE NOTICE 'ok: las reservas respetan las fechas fijas';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Freezing en cuanto empieza
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  p UUID := th.manual_plan(c, th.today() - 2);
  r JSONB;
BEGIN
  r := th.freeze(p, th.today() + 1, 3);
  PERFORM th.eq((r->'program'->>'status'), 'active', 'empezó: se congela y queda vigente hasta el periodo');
  PERFORM th.eq((th.program(p)).end_date, th.today() + 27 + 3, 'el fin se extiende 3 días');

  PERFORM th.blocked(format('SELECT th.freeze(%L, %L, 2)', th.manual_plan(th.new_client(), th.today() + 4), th.today() + 5),
    'freeze:not_started', NULL, 'con el inicio por llegar no se congela');
  RAISE NOTICE 'ok: un plan de inicio manual se congela en cuanto empieza';
END $$;
ROLLBACK;
