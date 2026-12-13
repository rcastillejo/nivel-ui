-- ============================================================
-- Planes por catálogo (PRD planes-entrenamiento, hito 1)
--
-- Prueba 20261212000000_programs_plan_catalog.sql y
-- 20261212100000_programs_booking_functions.sql.
-- Cada caso corre en su transacción y se deshace al final (ROLLBACK),
-- salvo el de concurrencia, que necesita datos confirmados.
-- Fechas en hora de Lima, relativas a hoy.
-- ============================================================

-- Las funciones las llama el backend (service role), como la Edge Function
SET request.jwt.claims TO '{"role": "service_role"}';

CREATE EXTENSION IF NOT EXISTS dblink;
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

-- Plan nuevo por catálogo: pendiente, sin fechas, fechas automáticas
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

-- Programa como lo crea hoy la app: activo, con fechas, sin datos de catálogo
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

-- Fila de reserva como la arma BookingMapper.toInsert, a las 10:00 de Lima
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

CREATE OR REPLACE FUNCTION th.book(p_client UUID, p_date DATE, p_slot TEXT DEFAULT '10:00')
RETURNS public.bookings LANGUAGE sql AS $$
  SELECT * FROM public.book_with_program(th.booking(p_client, p_date, p_slot))
$$;

CREATE OR REPLACE FUNCTION th.program(p_id UUID) RETURNS public.programs
LANGUAGE sql VOLATILE AS $$ SELECT * FROM public.programs WHERE id = p_id $$;

CREATE OR REPLACE FUNCTION th.eq(p_actual ANYELEMENT, p_expected ANYELEMENT, p_what TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FALLA %: se esperaba %, se obtuvo %', p_what, p_expected, p_actual;
  END IF;
END $$;

-- Ejecuta p_sql y exige que falle con el SQLSTATE indicado
CREATE OR REPLACE FUNCTION th.fails_with(p_sql TEXT, p_state TEXT, p_what TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = p_state THEN
      RETURN;
    END IF;
    RAISE EXCEPTION 'FALLA %: se esperaba SQLSTATE %, se obtuvo % (%)', p_what, p_state, SQLSTATE, SQLERRM;
  END;
  RAISE EXCEPTION 'FALLA %: se esperaba error %, no falló', p_what, p_state;
END $$;

-- ------------------------------------------------------------
-- Esquema del catálogo
-- ------------------------------------------------------------

DO $$
DECLARE
  a public.programs := th.program('0b0b0b0b-0000-0000-0000-0000000000b1');
  b public.programs := th.program('0b0b0b0b-0000-0000-0000-0000000000b2');
BEGIN
  -- Backfill de los programas existentes (supabase/tests/before/)
  PERFORM th.eq(a.plan_type, 'custom', 'backfill: tipo');
  PERFORM th.eq(a.auto_dates, false, 'backfill: fechas fijas');
  PERFORM th.eq(a.duration_days, 30, 'backfill: días del vigente (fin inclusivo)');
  PERFORM th.eq(a.purchased_at, '2026-10-28'::date, 'backfill: compra = creación');
  PERFORM th.eq(a.used_sessions, 5, 'backfill: sesiones intactas');
  PERFORM th.eq(a.start_date, '2026-11-01'::date, 'backfill: inicio intacto');
  PERFORM th.eq(b.duration_days, 31, 'backfill: días del vencido');
  PERFORM th.eq(b.status, 'expired', 'backfill: estado intacto');
  RAISE NOTICE 'ok: backfill de programas existentes';
END $$;

-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  p public.programs;
BEGIN
  -- La app actual sigue creando programas sin datos de catálogo
  p := th.program(th.legacy_program(c, th.today(), th.today() + 29));
  PERFORM th.eq(p.plan_type, 'custom', 'legacy: plan_type por defecto');
  PERFORM th.eq(p.auto_dates, false, 'legacy: sin fechas automáticas');
  PERFORM th.eq(p.freeze_days_allowed, 0, 'legacy: sin freezing');
  PERFORM th.eq(p.purchased_at, current_date, 'legacy: fecha de compra hoy');
  RAISE NOTICE 'ok: la creación actual de programas sigue funcionando';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  p public.programs;
BEGIN
  p := th.program(th.pending_plan(c));
  PERFORM th.eq(p.status, 'pending', 'pendiente');
  PERFORM th.eq(p.start_date, NULL::date, 'pendiente sin inicio');
  PERFORM th.eq(p.end_date, NULL::date, 'pendiente sin fin');

  PERFORM th.fails_with(format(
    $q$INSERT INTO public.programs (name, trainer_id, client_ids, total_sessions, status)
       VALUES ('x', %L, '[]', 12, 'active')$q$, th.trainer()),
    '23514', 'activo sin fechas');

  PERFORM th.fails_with(format(
    $q$INSERT INTO public.programs (name, trainer_id, client_ids, start_date, end_date, total_sessions)
       VALUES ('x', %L, '[]', current_date, current_date - 1, 12)$q$, th.trainer()),
    '23514', 'fin antes del inicio');

  -- Un plan de un solo día es válido (el fin es inclusivo)
  PERFORM th.legacy_program(c, th.today(), th.today());

  PERFORM th.fails_with(format(
    $q$INSERT INTO public.programs (name, trainer_id, client_ids, total_sessions, status, plan_type)
       VALUES ('x', %L, '[]', 12, 'pending', 'monthly')$q$, th.trainer()),
    '23514', 'mensual sin duración en meses');

  PERFORM th.fails_with(format(
    $q$INSERT INTO public.programs (name, trainer_id, client_ids, total_sessions, status, plan_type, duration_days, auto_dates)
       VALUES ('x', %L, '[]', 12, 'pending', 'weekly', 7, true)$q$, th.trainer()),
    '23514', 'tipo de plan fuera del catálogo');

  PERFORM th.fails_with(format(
    $q$INSERT INTO public.programs (name, trainer_id, client_ids, total_sessions, status, plan_type, auto_dates)
       VALUES ('x', %L, '[]', 12, 'pending', 'custom', true)$q$, th.trainer()),
    '23514', 'otro con fechas automáticas sin días');

  PERFORM th.fails_with(format(
    $q$INSERT INTO public.programs (name, trainer_id, client_ids, start_date, end_date, total_sessions, status)
       VALUES ('x', %L, '[]', current_date, current_date + 5, 12, 'paused')$q$, th.trainer()),
    '23514', 'estado desconocido');

  -- 'frozen' es un estado válido (se usa en el hito 4)
  UPDATE public.programs SET status = 'frozen' WHERE id = th.legacy_program(c, th.today(), th.today() + 5);
  RAISE NOTICE 'ok: restricciones del catálogo';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Fin del plan
-- ------------------------------------------------------------

DO $$
BEGIN
  -- Bloques de 30, 60 y 90 días contando el día de inicio (hito 9)
  PERFORM th.eq(public.program_end_date('2027-01-15', 'monthly', 1, NULL), '2027-02-13'::date, 'mensual: 30 días');
  PERFORM th.eq(public.program_end_date('2027-01-15', 'bimonthly', 2, NULL), '2027-03-15'::date, 'bimensual: 60 días');
  PERFORM th.eq(public.program_end_date('2027-01-15', 'quarterly', 3, NULL), '2027-04-14'::date, 'trimestral: 90 días');
  PERFORM th.eq(public.program_end_date('2027-01-31', 'monthly', 1, NULL), '2027-03-01'::date, 'mensual desde fin de mes: 30 días');
  PERFORM th.eq(public.program_end_date('2027-01-15', 'custom', NULL, 20), '2027-02-03'::date, 'otro: 20 días');
  PERFORM th.eq(public.program_end_date('2027-01-15', 'custom', NULL, 1), '2027-01-15'::date, 'otro: 1 día');
  RAISE NOTICE 'ok: cálculo del fin del plan';
END $$;

-- ------------------------------------------------------------
-- Reservar con plan
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c    UUID := th.new_client();
  plan UUID := th.pending_plan(c);
  b    public.bookings;
  p    public.programs;
BEGIN
  b := th.book(c, th.today() + 5);
  p := th.program(plan);
  PERFORM th.eq(b.program_id, plan, 'la reserva guarda el plan');
  PERFORM th.eq(b.status, 'confirmed', 'reserva confirmada');
  PERFORM th.eq(p.used_sessions, 1, 'descuenta una sesión');
  PERFORM th.eq(p.status, 'active', 'la primera reserva activa el plan');
  PERFORM th.eq(p.start_date, th.today() + 5, 'inicio = primera reserva');
  PERFORM th.eq(p.end_date, public.program_end_date(th.today() + 5, 'monthly', 1, NULL), 'fin calculado');

  -- Reservar antes adelanta inicio y fin
  PERFORM th.book(c, th.today() + 2);
  p := th.program(plan);
  PERFORM th.eq(p.start_date, th.today() + 2, 'reserva anterior adelanta el inicio');
  PERFORM th.eq(p.end_date, public.program_end_date(th.today() + 2, 'monthly', 1, NULL), 'fin recalculado');

  -- Reservar después no mueve el inicio
  PERFORM th.book(c, th.today() + 9);
  p := th.program(plan);
  PERFORM th.eq(p.start_date, th.today() + 2, 'reserva posterior no mueve el inicio');
  PERFORM th.eq(p.used_sessions, 3, 'tres sesiones usadas');
  RAISE NOTICE 'ok: la reserva activa el plan y ajusta sus fechas';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c UUID := th.new_client();
  b public.bookings;
BEGIN
  -- Sin plan la reserva se crea igual, como hoy (el bloqueo llega en el hito 2)
  b := th.book(c, th.today() + 3);
  PERFORM th.eq(b.program_id, NULL::uuid, 'sin plan no hay program_id');
  PERFORM th.eq(b.status, 'confirmed', 'sin plan la reserva se confirma');
  RAISE NOTICE 'ok: reservar sin plan sigue funcionando';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c    UUID := th.new_client();
  full_plan UUID := th.legacy_program(c, th.today(), th.today() + 29, 4, 4);
  b    public.bookings;
BEGIN
  -- Plan vigente sin sesiones: la reserva se crea sin descontar (comportamiento actual)
  b := th.book(c, th.today() + 3);
  PERFORM th.eq(b.program_id, NULL::uuid, 'sin sesiones no se asigna plan');
  PERFORM th.eq((th.program(full_plan)).used_sessions, 4, 'no pasa del total');
  RAISE NOTICE 'ok: plan sin sesiones no descuenta';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c      UUID := th.new_client();
  legacy UUID := th.legacy_program(c, th.today() + 10, th.today() + 40);
  b      public.bookings;
  p      public.programs;
BEGIN
  -- Programa con fechas fijas: descuenta pero no recalcula fechas
  b := th.book(c, th.today() + 3);
  p := th.program(legacy);
  PERFORM th.eq(b.program_id, legacy, 'usa el programa vigente');
  PERFORM th.eq(p.used_sessions, 1, 'descuenta del programa vigente');
  PERFORM th.eq(p.start_date, th.today() + 10, 'fechas fijas no cambian');
  PERFORM th.eq(p.end_date, th.today() + 40, 'fin fijo no cambia');
  RAISE NOTICE 'ok: programas con fechas fijas conservan sus fechas';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c       UUID := th.new_client();
  active  UUID := th.legacy_program(c, th.today(), th.today() + 29);
  pending UUID := th.pending_plan(c);
  b       public.bookings;
BEGIN
  -- Con plan vigente y otro pendiente se descuenta del vigente
  b := th.book(c, th.today() + 3);
  PERFORM th.eq(b.program_id, active, 'prefiere el plan vigente');
  PERFORM th.eq((th.program(pending)).status, 'pending', 'el pendiente sigue pendiente');
  RAISE NOTICE 'ok: el plan vigente tiene prioridad sobre el pendiente';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c    UUID := th.new_client();
  plan UUID := th.pending_plan(c);
BEGIN
  PERFORM th.book(c, th.today() + 4);
  -- Mismo cliente, día y hora: el índice único lo rechaza y no se descuenta nada
  PERFORM th.fails_with(format('SELECT th.book(%L, %L)', c, th.today() + 4), '23505', 'reserva duplicada');
  PERFORM th.eq((th.program(plan)).used_sessions, 1, 'el duplicado no descuenta');
  RAISE NOTICE 'ok: duplicado devuelve 23505 sin descontar';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Cancelar con plan
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c    UUID := th.new_client();
  plan UUID := th.pending_plan(c);
  b1   public.bookings;
  b2   public.bookings;
  r    public.bookings;
  p    public.programs;
BEGIN
  b1 := th.book(c, th.today() + 2);
  b2 := th.book(c, th.today() + 6);

  -- Cancelar la primera mueve el inicio a la siguiente reserva
  SELECT * INTO r FROM public.cancel_booking_with_program(b1.id, c);
  p := th.program(plan);
  PERFORM th.eq(r.status, 'cancelled', 'reserva cancelada');
  PERFORM th.eq(p.used_sessions, 1, 'devuelve la sesión');
  PERFORM th.eq(p.start_date, th.today() + 6, 'inicio pasa a la siguiente reserva');

  -- Cancelar la única que queda devuelve el plan a pendiente
  PERFORM public.cancel_booking_with_program(b2.id, c);
  p := th.program(plan);
  PERFORM th.eq(p.used_sessions, 0, 'devuelve la última sesión');
  PERFORM th.eq(p.status, 'pending', 'sin reservas vuelve a pendiente');
  PERFORM th.eq(p.start_date, NULL::date, 'pendiente sin inicio');
  PERFORM th.eq(p.end_date, NULL::date, 'pendiente sin fin');
  RAISE NOTICE 'ok: cancelar recalcula fechas y devuelve la sesión';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c    UUID := th.new_client();
  plan UUID;
  b    public.bookings;
  p    public.programs;
BEGIN
  -- Plan que ya empezó hoy: cancelar no mueve el inicio
  INSERT INTO public.programs (name, trainer_id, client_ids, start_date, end_date, total_sessions,
                               used_sessions, status, plan_type, duration_months, auto_dates)
  VALUES ('Plan', th.trainer(), jsonb_build_array(c::text), th.today(),
          public.program_end_date(th.today(), 'monthly', 1, NULL), 12, 1, 'active', 'monthly', 1, true)
  RETURNING id INTO plan;

  b := th.book(c, th.today() + 3);
  PERFORM public.cancel_booking_with_program(b.id, c);
  p := th.program(plan);
  PERFORM th.eq(p.start_date, th.today(), 'el inicio ya ocurrió y no cambia');
  PERFORM th.eq(p.status, 'active', 'sigue vigente');
  PERFORM th.eq(p.used_sessions, 1, 'devuelve solo la sesión cancelada');
  RAISE NOTICE 'ok: un plan ya iniciado conserva su inicio';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c     UUID := th.new_client();
  other UUID := th.new_client();
  plan  UUID := th.pending_plan(c);
  b     public.bookings;
  n     INT;
BEGIN
  b := th.book(c, th.today() + 3);

  -- Otro cliente no puede cancelar la reserva
  SELECT count(*) INTO n FROM public.cancel_booking_with_program(b.id, other);
  PERFORM th.eq(n, 0, 'otro cliente no cancela');
  PERFORM th.eq((th.program(plan)).used_sessions, 1, 'no devuelve sesión a otro cliente');

  -- Cancelar dos veces devuelve la sesión una sola vez
  PERFORM public.cancel_booking_with_program(b.id, c);
  SELECT count(*) INTO n FROM public.cancel_booking_with_program(b.id, c);
  PERFORM th.eq(n, 0, 'segunda cancelación no hace nada');
  PERFORM th.eq((th.program(plan)).used_sessions, 0, 'la sesión se devuelve una vez');
  RAISE NOTICE 'ok: cancelar solo la reserva propia y confirmada';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
  c       UUID := th.new_client();
  expired UUID := th.legacy_program(c, th.today() - 40, th.today() - 10, 12, 3, 'expired');
  b       UUID;
BEGIN
  -- Reserva que consumió de un programa ya vencido: se devuelve igual
  INSERT INTO public.bookings (client_id, trainer_id, trainer_name, date, time_slot, zone,
                               starts_at, program_id)
  VALUES (c, th.trainer(), 'T', th.today() + 1, '10:00', 'gym',
          ((th.today() + 1) + time '10:00') AT TIME ZONE 'America/Lima', expired)
  RETURNING id INTO b;

  PERFORM public.cancel_booking_with_program(b, c);
  PERFORM th.eq((th.program(expired)).used_sessions, 2, 'devuelve sin exigir estado activo');
  PERFORM th.eq((th.program(expired)).status, 'expired', 'no cambia el estado del programa fijo');
  RAISE NOTICE 'ok: devolver la sesión no exige plan activo';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Recalcular fechas (lo usa reprogramar)
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  c    UUID := th.new_client();
  plan UUID := th.pending_plan(c);
  b    public.bookings;
  p    public.programs;
BEGIN
  b := th.book(c, th.today() + 5);
  -- La app reprograma la reserva a otra fecha y luego recalcula
  UPDATE public.bookings
  SET date = th.today() + 8,
      starts_at = ((th.today() + 8) + time '10:00') AT TIME ZONE 'America/Lima'
  WHERE id = b.id;
  SELECT * INTO p FROM public.recompute_program_dates(plan);
  PERFORM th.eq(p.start_date, th.today() + 8, 'reprogramar mueve el inicio');
  PERFORM th.eq(p.end_date, public.program_end_date(th.today() + 8, 'monthly', 1, NULL), 'y el fin');
  RAISE NOTICE 'ok: recalcular tras reprogramar';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Permisos: solo el backend (service role)
-- ------------------------------------------------------------

DO $$
DECLARE
  f TEXT;
  r TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.book_with_program(jsonb, boolean)',
    'public.cancel_booking_with_program(uuid, uuid)',
    'public.recompute_program_dates(uuid)'
  ] LOOP
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      PERFORM th.eq(has_function_privilege(r, f, 'EXECUTE'), false, r || ' no ejecuta ' || f);
    END LOOP;
    PERFORM th.eq(has_function_privilege('service_role', f, 'EXECUTE'), true, 'service_role ejecuta ' || f);
  END LOOP;
  RAISE NOTICE 'ok: permisos';
END $$;

-- ------------------------------------------------------------
-- Concurrencia: dos reservas del mismo cliente a la vez.
-- A reserva y mantiene abierta su transacción; B intenta mientras tanto.
-- Necesita datos confirmados, así que no va en una transacción.
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION th.race(p_client UUID) RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE
  -- Conexión local al mismo servidor (socket y puerto del propio Postgres)
  conn  TEXT := format('dbname=%s user=%s port=%s host=%s',
                       current_database(), current_user, current_setting('port'),
                       split_part(current_setting('unix_socket_directories'), ',', 1));
  as_backend TEXT := $s$SET request.jwt.claims TO '{"role": "service_role"}'$s$;
  n     INT;
BEGIN
  PERFORM dblink_connect('a', conn);
  PERFORM dblink_connect('b', conn);
  PERFORM dblink_exec('a', as_backend);
  PERFORM dblink_exec('b', as_backend);

  PERFORM dblink_exec('a', 'BEGIN');
  PERFORM * FROM dblink('a', format('SELECT (th.book(%L, %L, %L)).id', p_client, th.today() + 3, '09:00')) AS t(id UUID);
  PERFORM dblink_send_query('b', format('SELECT (th.book(%L, %L, %L)).id', p_client, th.today() + 3, '11:00'));
  PERFORM pg_sleep(0.5);
  PERFORM dblink_exec('a', 'COMMIT');
  -- Si B falla, dblink_get_result lanza el error aquí
  SELECT count(*) INTO n FROM dblink_get_result('b') AS t(id UUID);

  PERFORM dblink_disconnect('a');
  PERFORM dblink_disconnect('b');
  PERFORM th.eq(n, 1, 'la reserva concurrente se crea');
END $$;

-- Datos confirmados para que los vean las otras conexiones
CREATE TABLE th.race_fixture (name TEXT PRIMARY KEY, client_id UUID, plan_id UUID);
INSERT INTO th.race_fixture
SELECT 'twelve', c, th.pending_plan(c) FROM (SELECT th.new_client() AS c) s;
INSERT INTO th.race_fixture
SELECT 'one', c, th.pending_plan(c, 'monthly', 1) FROM (SELECT th.new_client() AS c) s;

DO $$
DECLARE
  c    UUID;
  plan UUID;
  n    INT;
BEGIN
  SELECT client_id, plan_id INTO c, plan FROM th.race_fixture WHERE name = 'twelve';
  PERFORM th.race(c);
  PERFORM th.eq((th.program(plan)).used_sessions, 2, 'dos reservas simultáneas descuentan dos');
  SELECT count(*) INTO n FROM public.bookings WHERE program_id = plan;
  PERFORM th.eq(n, 2, 'ambas reservas guardan el plan');
  RAISE NOTICE 'ok: concurrencia, dos sesiones';
END $$;

DO $$
DECLARE
  c    UUID;
  plan UUID;
  n    INT;
BEGIN
  -- Con una sola sesión, solo una de las dos reservas la consume
  SELECT client_id, plan_id INTO c, plan FROM th.race_fixture WHERE name = 'one';
  PERFORM th.race(c);
  PERFORM th.eq((th.program(plan)).used_sessions, 1, 'la última sesión se consume una sola vez');
  SELECT count(*) INTO n FROM public.bookings WHERE program_id = plan;
  PERFORM th.eq(n, 1, 'solo una reserva guarda el plan');
  SELECT count(*) INTO n FROM public.bookings WHERE client_id = c AND program_id IS NULL;
  PERFORM th.eq(n, 1, 'la otra queda sin plan, como hoy');
  RAISE NOTICE 'ok: concurrencia, última sesión';
END $$;
