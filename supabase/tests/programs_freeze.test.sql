-- ============================================================
-- Freezing (PRD planes-entrenamiento, hito 4)
--
-- Prueba 20261215000000_programs_freeze.sql.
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

-- ------------------------------------------------------------
-- Congelar: extiende el fin, cancela las citas del periodo y devuelve sus sesiones
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c      UUID := th.new_client();
  p      UUID := th.started_plan(c);
  inside public.bookings;
  after  public.bookings;
  r      JSONB;
  v_end  DATE;
BEGIN
  inside := th.book_free(c, th.today() + 3);
  after  := th.book_free(c, th.today() + 10);
  v_end  := (th.program(p)).end_date;
  PERFORM th.eq((th.program(p)).used_sessions, 3, 'tres citas antes de congelar');

  r := th.freeze(p, th.today() + 2, 5);

  PERFORM th.eq((r->>'cancelled')::int, 1, 'cancela una cita');
  PERFORM th.eq((r->'program'->>'id')::uuid, p, 'devuelve el plan');
  PERFORM th.eq((th.booking_row(inside.id)).status, 'cancelled', 'la cita del periodo se cancela');
  PERFORM th.eq((th.booking_row(after.id)).status, 'confirmed', 'la cita fuera del periodo sigue');
  PERFORM th.eq((th.program(p)).used_sessions, 2, 'la sesión vuelve al plan');
  PERFORM th.eq((th.program(p)).end_date, v_end + 5, 'el fin se extiende 5 días');
  PERFORM th.eq((th.program(p)).freezes,
    jsonb_build_array(jsonb_build_object('start', th.today() + 2, 'end', th.today() + 6)),
    'guarda el periodo');
  PERFORM th.eq((th.program(p)).status, 'active', 'sigue vigente hasta que empiece el congelamiento');
  RAISE NOTICE 'ok: congelar extiende el fin y cancela las citas del periodo';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  p UUID := th.started_plan(c);
BEGIN
  PERFORM th.freeze(p, th.today(), 3);
  PERFORM th.eq((th.program(p)).status, 'frozen', 'congelado desde hoy');
  PERFORM th.eq((th.program(p)).used_sessions, 0, 'la cita de hoy se cancela y vuelve su sesión');
  RAISE NOTICE 'ok: un congelamiento que empieza hoy deja el plan congelado';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Reservar y reprogramar durante el congelamiento
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c    UUID := th.new_client();
  p    UUID := th.started_plan(c);
  next UUID;
  b    public.bookings;
BEGIN
  PERFORM th.freeze(p, th.today(), 3);
  next := th.pending_plan(c);

  PERFORM th.blocked(format('SELECT th.book_req(%L, %L)', c, th.today() + 1),
    'plan_required:frozen', th.hint(th.today(), th.today() + 2), 'con bloqueo, día congelado');
  PERFORM th.blocked(format('SELECT th.book_free(%L, %L)', c, th.today() + 2),
    'plan_required:frozen', th.hint(th.today(), th.today() + 2), 'sin bloqueo, día congelado');
  PERFORM th.eq((th.program(next)).status, 'pending', 'no usa el plan siguiente durante el congelamiento');

  b := th.book_req(c, th.today() + 5);
  PERFORM th.eq(b.program_id, p, 'después del congelamiento usa el plan congelado');
  PERFORM th.eq((th.program(p)).used_sessions, 1, 'descuenta la sesión');
  RAISE NOTICE 'ok: no se reserva en días congelados';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  p UUID := th.started_plan(c);
  b public.bookings;
BEGIN
  b := th.book_req(c, th.today() + 10);
  PERFORM th.freeze(p, th.today() + 3, 4);

  PERFORM th.blocked(format('SELECT * FROM public.reschedule_booking_with_program(%L, %L, th.target(%L), true)',
                            b.id, c, th.today() + 4),
    'plan_required:frozen', th.hint(th.today() + 3, th.today() + 6), 'reprogramar a un día congelado, con bloqueo');
  PERFORM th.blocked(format('SELECT * FROM public.reschedule_booking_with_program(%L, %L, th.target(%L))',
                            b.id, c, th.today() + 6),
    'plan_required:frozen', th.hint(th.today() + 3, th.today() + 6), 'reprogramar a un día congelado, sin bloqueo');

  PERFORM public.reschedule_booking_with_program(b.id, c, th.target(th.today() + 12), true);
  PERFORM th.eq((th.booking_row(b.id)).date, th.today() + 12, 'fuera del congelamiento se reprograma');
  RAISE NOTICE 'ok: no se reprograma a días congelados';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  p UUID := th.started_plan(c);
  b public.bookings;
BEGIN
  PERFORM th.freeze(p, th.today(), 2);
  b := th.book_req(c, th.today() + 4);
  PERFORM public.reschedule_booking_with_program(b.id, c, th.target(th.today() + 6), true);
  PERFORM th.eq((th.booking_row(b.id)).date, th.today() + 6, 'una cita de un plan congelado se reprograma fuera del periodo');
  PERFORM public.cancel_booking_with_program(b.id, c);
  PERFORM th.eq((th.program(p)).used_sessions, 0, 'cancelar devuelve la sesión al plan congelado');
  RAISE NOTICE 'ok: un plan congelado se usa fuera del periodo';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Validaciones
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c1 UUID := th.new_client();
  c2 UUID := th.new_client();
  c3 UUID := th.new_client();
  pending  UUID := th.pending_plan(c1);
  expired  UUID := th.legacy_program(c2, th.today() - 40, th.today() - 10, 12, 4, 'expired');
  custom   UUID := th.started_plan(c3, 'custom');
BEGIN
  PERFORM th.blocked(format('SELECT th.freeze(%L, %L, 3)', pending, th.today()),
    'freeze:not_started', NULL, 'un plan pendiente no se congela');
  PERFORM th.blocked(format('SELECT th.freeze(%L, %L, 3)', expired, th.today()),
    'freeze:not_ongoing', NULL, 'un plan vencido no se congela');
  PERFORM th.blocked(format('SELECT th.freeze(%L, %L, 3)', custom, th.today()),
    'freeze:no_freeze_days', NULL, 'un plan "Otro" no incluye congelamiento');
  RAISE NOTICE 'ok: solo se congela un plan en curso que incluye congelamiento';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  p UUID := th.started_plan(c);
BEGIN
  PERFORM th.blocked(format('SELECT th.freeze(%L, %L, 0)', p, th.today() + 1),
    'freeze:too_many_days', NULL, 'al menos un día');
  PERFORM th.blocked(format('SELECT th.freeze(%L, %L, 8)', p, th.today() + 1),
    'freeze:too_many_days', NULL, 'mensual incluye 7 días');
  PERFORM th.blocked(format('SELECT th.freeze(%L, %L, 2)', p, th.today() - 1),
    'freeze:start_in_past', NULL, 'no empieza en el pasado');
  PERFORM th.blocked(format('SELECT th.freeze(%L, %L, 2)', p, (th.program(p)).end_date + 1),
    'freeze:start_after_end', NULL, 'empieza dentro del plan');

  PERFORM th.freeze(p, th.today() + 1, 4);
  PERFORM th.blocked(format('SELECT th.freeze(%L, %L, 2)', p, th.today() + 4),
    'freeze:overlap', NULL, 'no se solapa con otro periodo');
  PERFORM th.freeze(p, th.today() + 10, 3);
  PERFORM th.eq(jsonb_array_length((th.program(p)).freezes), 2, 'se parte en dos periodos');
  PERFORM th.blocked(format('SELECT th.freeze(%L, %L, 1)', p, th.today() + 20),
    'freeze:too_many_days', NULL, 'la suma no pasa los 7 días');
  RAISE NOTICE 'ok: días, inicio y solapes se validan';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Estado según el día
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  p UUID := th.legacy_program(c, th.today() - 20, th.today() + 10, 12, 12, 'active');
BEGIN
  UPDATE public.programs
  SET freezes = jsonb_build_array(jsonb_build_object('start', th.today() - 1, 'end', th.today() + 1))
  WHERE id = p;
  PERFORM public.refresh_program_status(p);
  PERFORM th.eq((th.program(p)).status, 'frozen', 'hoy dentro del periodo: congelado');
  PERFORM th.eq((th.program(p)).status, 'frozen', 'no vence mientras está congelado aunque agotó sesiones');

  UPDATE public.programs
  SET freezes = jsonb_build_array(jsonb_build_object('start', th.today() - 5, 'end', th.today() - 1)),
      used_sessions = 3
  WHERE id = p;
  PERFORM public.refresh_program_status(p);
  PERFORM th.eq((th.program(p)).status, 'active', 'al terminar el periodo vuelve a vigente');
  RAISE NOTICE 'ok: el estado sigue al periodo congelado';
END $$;
ROLLBACK;

BEGIN;
DO $$
BEGIN
  PERFORM th.eq(has_function_privilege('anon', 'public.freeze_program(uuid, date, integer, boolean, text)', 'EXECUTE'),
                false, 'anon no congela');
  PERFORM th.eq(has_function_privilege('authenticated', 'public.freeze_program(uuid, date, integer, boolean, text)', 'EXECUTE'),
                true, 'el entrenador congela desde la app');
  RAISE NOTICE 'ok: permisos de freeze_program';
END $$;
ROLLBACK;
