-- ============================================================
-- Extensión de freezing por el entrenador (PRD planes-entrenamiento, hito 11)
--
-- Prueba 20261219000000_programs_freeze_extension.sql.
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


CREATE OR REPLACE FUNCTION th.extend(p_id UUID, p_start DATE, p_days INT, p_note TEXT) RETURNS JSONB
LANGUAGE sql AS $$ SELECT public.freeze_program(p_id, p_start, p_days, true, p_note) $$;

-- ------------------------------------------------------------
-- Sin aprobar extensión, pasar los días incluidos sigue fallando
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  p UUID := th.started_plan(c);
BEGIN
  PERFORM th.blocked(format('SELECT public.freeze_program(%L, %L, 8)', p, th.today() + 1),
    'freeze:too_many_days', NULL, 'mensual: 8 días sin extensión');
  PERFORM th.blocked(format('SELECT public.freeze_program(%L, %L, 8, false, %L)', p, th.today() + 1, 'nota'),
    'freeze:too_many_days', NULL, 'mensual: 8 días con la extensión en false');
  RAISE NOTICE 'ok: sin extensión no se pasan los días incluidos';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Con extensión aprobada: usa lo incluido, el resto es extensión, corre el fin todo el periodo
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c      UUID := th.new_client();
  p      UUID := th.started_plan(c);
  inside public.bookings;
  r      JSONB;
  v_end  DATE;
BEGIN
  inside := th.book_free(c, th.today() + 15);
  v_end  := (th.program(p)).end_date;

  r := th.extend(p, th.today() + 1, 20, '  Lesión, avisó por correo  ');

  PERFORM th.eq((r->>'cancelled')::int, 1, 'cancela la cita del periodo');
  PERFORM th.eq((th.booking_row(inside.id)).status, 'cancelled', 'la cita del periodo se cancela');
  PERFORM th.eq((th.program(p)).end_date, v_end + 20, 'el fin se corre los 20 días');
  PERFORM th.eq((th.program(p)).freezes,
    jsonb_build_array(jsonb_build_object(
      'start', th.today() + 1, 'end', th.today() + 20,
      'extension_days', 13, 'note', 'Lesión, avisó por correo')),
    'guarda el periodo con 13 días de extensión y la nota sin espacios sobrantes');
  RAISE NOTICE 'ok: la extensión aprobada congela todo el periodo';
END $$;
ROLLBACK;

-- Los días de extensión no gastan días incluidos; después se puede seguir extendiendo
BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  p UUID := th.started_plan(c);
BEGIN
  PERFORM th.freeze(p, th.today() + 1, 4);
  PERFORM th.extend(p, th.today() + 10, 10, 'viaje largo');
  PERFORM th.eq((th.program(p)).freezes->1->>'extension_days', '7', 'quedaban 3 incluidos: 7 de extensión');
  PERFORM th.blocked(format('SELECT public.freeze_program(%L, %L, 1)', p, th.today() + 30),
    'freeze:too_many_days', NULL, 'sin días incluidos, un día más pide extensión');
  PERFORM th.extend(p, th.today() + 30, 5, 'sigue la lesión');
  PERFORM th.eq((th.program(p)).freezes->2->>'extension_days', '5', 'sin incluidos: todo es extensión');
  RAISE NOTICE 'ok: los días de extensión no gastan los incluidos';
END $$;
ROLLBACK;

-- Si los días caben en lo incluido, la casilla no crea extensión ni guarda la nota
BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  p UUID := th.started_plan(c);
BEGIN
  PERFORM th.extend(p, th.today() + 1, 5, 'nota');
  PERFORM th.eq((th.program(p)).freezes,
    jsonb_build_array(jsonb_build_object('start', th.today() + 1, 'end', th.today() + 5)),
    'congelamiento normal');
  RAISE NOTICE 'ok: dentro de lo incluido no hay extensión';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- La extensión exige una nota de 1 a 200 caracteres
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  p UUID := th.started_plan(c);
BEGIN
  PERFORM th.blocked(format('SELECT public.freeze_program(%L, %L, 10, true, NULL)', p, th.today() + 1),
    'freeze:note_required', NULL, 'sin nota');
  PERFORM th.blocked(format('SELECT public.freeze_program(%L, %L, 10, true, %L)', p, th.today() + 1, '   '),
    'freeze:note_required', NULL, 'nota en blanco');
  PERFORM th.blocked(format('SELECT public.freeze_program(%L, %L, 10, true, %L)', p, th.today() + 1, repeat('a', 201)),
    'freeze:note_required', NULL, 'nota de 201 caracteres');
  RAISE NOTICE 'ok: la extensión pide una nota breve';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Un plan sin días incluidos: sin extensión falla igual; con extensión se congela
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  p UUID := th.started_plan(c, 'custom');
BEGIN
  PERFORM th.blocked(format('SELECT public.freeze_program(%L, %L, 3)', p, th.today() + 1),
    'freeze:no_freeze_days', NULL, 'plan sin días incluidos');
  PERFORM th.extend(p, th.today() + 1, 3, 'acuerdo con el entrenador');
  PERFORM th.eq((th.program(p)).freezes->0->>'extension_days', '3', 'todo el periodo es extensión');
  RAISE NOTICE 'ok: un plan sin días incluidos se congela con extensión';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Las demás reglas siguen: inicio en el pasado, después del fin, cruce con otro periodo
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  p UUID := th.started_plan(c);
BEGIN
  PERFORM th.blocked(format('SELECT public.freeze_program(%L, %L, 10, true, %L)', p, th.today() - 1, 'n'),
    'freeze:start_in_past', NULL, 'extensión en el pasado');
  PERFORM th.blocked(format('SELECT public.freeze_program(%L, %L, 10, true, %L)', p, th.today() + 40, 'n'),
    'freeze:start_after_end', NULL, 'extensión después del fin');
  PERFORM th.freeze(p, th.today() + 5, 2);
  PERFORM th.blocked(format('SELECT public.freeze_program(%L, %L, 10, true, %L)', p, th.today() + 1, 'n'),
    'freeze:overlap', NULL, 'extensión que se cruza');
  RAISE NOTICE 'ok: la extensión respeta las demás reglas';
END $$;
ROLLBACK;

-- Una reserva en un día de extensión se bloquea como cualquier día congelado
BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  p UUID := th.started_plan(c);
BEGIN
  PERFORM th.extend(p, th.today() + 1, 20, 'nota');
  PERFORM th.blocked(format('SELECT th.book_free(%L, %L)', c, th.today() + 18),
    'plan_required:frozen', th.hint(th.today() + 1, th.today() + 20), 'reserva en día de extensión');
  RAISE NOTICE 'ok: no se reserva en días de extensión';
END $$;
ROLLBACK;
