-- ============================================================
-- Cambio de plan al terminar (PRD planes-entrenamiento, hito 3)
--
-- Prueba 20261214000000_programs_plan_change.sql.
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
CREATE OR REPLACE FUNCTION th.end_early(p_id UUID) RETURNS VOID
LANGUAGE sql AS $$
  UPDATE public.programs
  SET status = 'expired', ended_early_on = th.today(),
      end_date = greatest(th.today(), coalesce(start_date, th.today()))
  WHERE id = p_id
$$;

-- ------------------------------------------------------------
-- Con el bloqueo apagado, el cliente pasa al plan siguiente
-- cuando el actual no sirve para la fecha
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c       UUID := th.new_client();
  current UUID := th.legacy_program(c, th.today(), th.today() + 29, 1, 0);
  next    UUID;
  b       public.bookings;
BEGIN
  b := th.book_free(c, th.today() + 2);
  PERFORM th.eq(b.program_id, current, 'la primera usa el plan actual');
  next := th.pending_plan(c);
  b := th.book_free(c, th.today() + 3);
  PERFORM th.eq(b.program_id, next, 'sin sesiones en el actual, usa el siguiente');
  PERFORM th.eq((th.program(next)).status, 'active', 'el siguiente se activa');
  PERFORM th.eq((th.program(current)).used_sessions, 1, 'el actual no descuenta de más');
  RAISE NOTICE 'ok: sin sesiones pasa al plan siguiente';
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
  b := th.book_free(c, th.today() + 5);
  PERFORM th.eq(b.program_id, current, 'dentro del periodo usa el actual');
  b := th.book_free(c, th.today() + 15);
  PERFORM th.eq(b.program_id, next, 'después del fin del actual usa el siguiente');
  PERFORM th.eq((th.program(next)).start_date, th.today() + 15, 'el siguiente empieza en esa cita');
  RAISE NOTICE 'ok: fuera del periodo pasa al plan siguiente';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c       UUID := th.new_client();
  current UUID := th.legacy_program(c, th.today(), th.today() + 9);
  b       public.bookings;
BEGIN
  b := th.book_free(c, th.today() + 15);
  PERFORM th.eq(b.program_id, current, 'sin plan siguiente, como en el hito 1');
  PERFORM th.eq((th.program(current)).used_sessions, 1, 'descuenta del actual');
  RAISE NOTICE 'ok: sin plan siguiente el bloqueo apagado no cambia';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c       UUID := th.new_client();
  current UUID := th.legacy_program(c, th.today(), th.today() + 29, 1, 0);
  next    UUID;
  b       public.bookings;
BEGIN
  b := th.book_req(c, th.today() + 2);
  next := th.pending_plan(c);
  b := th.book_req(c, th.today() + 3);
  PERFORM th.eq(b.program_id, next, 'con el bloqueo, también usa el siguiente');
  RAISE NOTICE 'ok: con el bloqueo pasa al plan siguiente';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Terminar un plan antes de tiempo
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c    UUID := th.new_client();
  plan UUID := th.legacy_program(c, th.today(), th.today() + 29, 2, 0);
  b1   public.bookings;
  b2   public.bookings;
BEGIN
  b1 := th.book_free(c, th.today() + 2);
  b2 := th.book_free(c, th.today() + 3);
  PERFORM th.end_early(plan);

  PERFORM public.cancel_booking_with_program(b2.id, c);
  PERFORM th.eq((th.program(plan)).used_sessions, 1, 'cancelar devuelve la sesión');
  PERFORM th.eq((th.program(plan)).status, 'expired', 'el plan terminado sigue vencido');
  PERFORM th.eq((th.program(plan)).end_date, th.today(), 'y conserva su fin');
  PERFORM th.eq((th.booking_row(b1.id)).status, 'confirmed', 'las otras citas siguen confirmadas');
  RAISE NOTICE 'ok: un plan terminado antes de tiempo no revive al cancelar';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c    UUID := th.new_client();
  plan UUID := th.legacy_program(c, th.today(), th.today() + 29, 2, 0);
  next UUID;
  b    public.bookings;
BEGIN
  b := th.book_free(c, th.today() + 2);
  PERFORM th.end_early(plan);
  next := th.pending_plan(c);
  b := th.book_free(c, th.today() + 4);
  PERFORM th.eq(b.program_id, next, 'tras terminar el actual, usa el siguiente');
  PERFORM th.eq((th.program(plan)).used_sessions, 1, 'el terminado no descuenta');
  RAISE NOTICE 'ok: tras terminar el plan la reserva usa el siguiente';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c    UUID := th.new_client();
  plan UUID := th.legacy_program(c, th.today(), th.today() + 29, 2, 0);
BEGIN
  PERFORM th.eq((th.program(plan)).ended_early_on, NULL::date, 'un plan nuevo no está terminado');
  RAISE NOTICE 'ok: ended_early_on es nulo por defecto';
END $$;
ROLLBACK;
