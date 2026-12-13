-- ============================================================
-- Avisos al cliente por citas canceladas por el gym (PRD avisos-reservas, hito 3)
--
-- Prueba pending_client_notices: cuando el entrenador cancela una cita o
-- congela un plan, el cliente de cada cita queda con un aviso pendiente; lo que
-- hace el propio cliente, las reservas y los cambios no le avisan. Cada caso se
-- deshace (ROLLBACK).
-- ============================================================

CREATE SCHEMA IF NOT EXISTS tcn;

CREATE OR REPLACE FUNCTION tcn.eq(p_actual ANYELEMENT, p_expected ANYELEMENT, p_what TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FALLA %: se esperaba %, se obtuvo %', p_what, p_expected, p_actual;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION tcn.act_as(p_user UUID) RETURNS VOID
LANGUAGE sql AS $$ SELECT set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), true) $$;

CREATE OR REPLACE FUNCTION tcn.person(p_email TEXT, p_name TEXT, p_role TEXT) RETURNS UUID
LANGUAGE plpgsql AS $$
DECLARE
  v_id UUID;
BEGIN
  INSERT INTO auth.users (email) VALUES (p_email) RETURNING id INTO v_id;
  INSERT INTO public.user_profiles (id, role, full_name, email) VALUES (v_id, p_role, p_name, p_email)
  ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, full_name = EXCLUDED.full_name;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION tcn.trainer(p_user UUID, p_name TEXT) RETURNS UUID
LANGUAGE sql AS $$
  INSERT INTO public.trainers (user_id, name, email) VALUES (p_user, p_name, p_user::text || '@test.local') RETURNING id
$$;

-- Plan vigente desde ayer por 30 días, con 7 días para congelar
CREATE OR REPLACE FUNCTION tcn.plan(p_client UUID, p_trainer UUID) RETURNS UUID
LANGUAGE sql AS $$
  INSERT INTO public.programs (name, trainer_id, client_ids, start_date, end_date,
                               total_sessions, used_sessions, status, freeze_days_allowed)
  VALUES ('Plan', p_trainer, jsonb_build_array(p_client::text),
          (now() AT TIME ZONE 'America/Lima')::date - 1, (now() AT TIME ZONE 'America/Lima')::date + 30,
          12, 0, 'active', 7)
  RETURNING id
$$;

-- Cita confirmada el día p_day (desde hoy en Lima) a las p_time
CREATE OR REPLACE FUNCTION tcn.book(p_client UUID, p_trainer UUID, p_day INT, p_time TEXT,
                                    p_zone TEXT DEFAULT 'gym', p_program UUID DEFAULT NULL)
RETURNS UUID LANGUAGE sql SECURITY DEFINER AS $$
  INSERT INTO public.bookings (client_id, trainer_id, trainer_name, date, time_slot, zone, status, starts_at, program_id)
  VALUES (p_client, p_trainer, 'Otro nombre', (now() AT TIME ZONE 'America/Lima')::date + p_day, p_time, p_zone,
          'confirmed', (((now() AT TIME ZONE 'America/Lima')::date + p_day) + p_time::time) AT TIME ZONE 'America/Lima',
          p_program)
  RETURNING id
$$;

-- El entrenador cancela desde su sesión (como cancelIfConfirmed en el navegador)
CREATE OR REPLACE FUNCTION tcn.cancel_as(p_user UUID, p_booking UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  PERFORM tcn.act_as(p_user);
  UPDATE public.bookings SET status = 'cancelled' WHERE id = p_booking AND status = 'confirmed';
  PERFORM tcn.act_as(NULL);
END $$;

-- Avisos pendientes del cliente, como texto comparable
CREATE OR REPLACE FUNCTION tcn.pending(p_names JSONB) RETURNS TEXT
LANGUAGE sql AS $$
  SELECT coalesce(string_agg(
           coalesce(p_names->>n.booking_id::text, 'otra') || ':' || n.kind || ':'
           || coalesce(p_names->>n.recipient_id::text, 'otro'),
           ',' ORDER BY n.event_at, n.booking_id), '')
  FROM public.pending_client_notices(50) n
$$;

CREATE OR REPLACE FUNCTION tcn.age_events(p_interval INTERVAL) RETURNS VOID
LANGUAGE sql SECURITY DEFINER AS $$
  UPDATE public.booking_events SET created_at = created_at - p_interval
$$;

GRANT USAGE ON SCHEMA tcn TO authenticated, anon, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tcn TO authenticated, anon, service_role;

-- ------------------------------------------------------------
-- Permisos: solo el servidor ve los avisos pendientes
-- ------------------------------------------------------------

DO $$
DECLARE
  f TEXT := 'public.pending_client_notices(integer)';
BEGIN
  PERFORM tcn.eq(has_function_privilege('anon', f, 'EXECUTE'), false, 'anon no ejecuta ' || f);
  PERFORM tcn.eq(has_function_privilege('authenticated', f, 'EXECUTE'), false, 'authenticated no ejecuta ' || f);
  PERFORM tcn.eq(has_function_privilege('service_role', f, 'EXECUTE'), true, 'service_role ejecuta ' || f);
  RAISE NOTICE 'ok: permisos';
END $$;

-- ------------------------------------------------------------
-- Cancelación del entrenador y congelamiento avisan al cliente; nada más lo hace
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  v_ana   UUID := tcn.person('ana-cn@test.local', 'Ana', 'client');
  v_luis  UUID := tcn.person('luis-cn@test.local', 'Luis', 'client');
  v_diego UUID := tcn.person('diego-cn@test.local', 'Diego', 'trainer');
  v_t1    UUID := tcn.trainer(v_diego, '  Diego   Lamas ');
  v_plan  UUID := tcn.plan(v_luis, v_t1);
  v_b1 UUID; v_b2 UUID; v_b3 UUID; v_b4 UUID; v_f1 UUID; v_f2 UUID; v_f3 UUID;
  v_names JSONB;
  v_result JSONB;
BEGIN
  PERFORM tcn.act_as(NULL);
  v_b1 := tcn.book(v_ana, v_t1, 2, '07:00');                 -- Diego la cancela: aviso a Ana
  v_b2 := tcn.book(v_ana, v_t1, 3, '07:00');                 -- Ana la cancela ella misma: sin aviso a Ana
  v_b3 := tcn.book(v_ana, v_t1, 4, '07:00');                 -- Ana la mueve: sin aviso a Ana
  v_b4 := tcn.book(v_ana, v_t1, 5, '07:00');                 -- sigue confirmada: sin aviso
  v_f1 := tcn.book(v_luis, v_t1, 1, '08:00', 'gym', v_plan); -- congelamiento: aviso a Luis
  v_f2 := tcn.book(v_luis, v_t1, 2, '08:00', 'gym', v_plan); -- congelamiento: aviso a Luis
  v_f3 := tcn.book(v_luis, v_t1, 20, '08:00', 'gym', v_plan);-- fuera del periodo: sin aviso

  PERFORM tcn.cancel_as(v_diego, v_b1);
  PERFORM tcn.cancel_as(v_ana, v_b2);
  UPDATE public.bookings SET time_slot = '09:00',
    starts_at = starts_at + interval '2 hours' WHERE id = v_b3;

  PERFORM tcn.act_as(v_diego);
  v_result := public.freeze_program(v_plan, (now() AT TIME ZONE 'America/Lima')::date + 1, 3);
  PERFORM tcn.act_as(NULL);
  PERFORM tcn.eq((v_result->>'cancelled')::int, 2, 'el congelamiento cancela 2 citas');

  v_names := jsonb_build_object(v_b1::text, 'b1', v_b2::text, 'b2', v_b3::text, 'b3', v_b4::text, 'b4',
                                v_f1::text, 'f1', v_f2::text, 'f2', v_f3::text, 'f3',
                                v_ana::text, 'ana', v_luis::text, 'luis', v_diego::text, 'diego');
  PERFORM set_config('tcn.names', v_names::text, true);
  PERFORM set_config('tcn.b1', v_b1::text, true);
  PERFORM set_config('tcn.ana', v_ana::text, true);
END $$;
SET LOCAL ROLE service_role;
DO $$
DECLARE
  v_names JSONB := current_setting('tcn.names')::jsonb;
  v_row RECORD;
BEGIN
  PERFORM tcn.eq(tcn.pending(v_names), 'b1:cancelled:ana,f1:cancelled:luis,f2:cancelled:luis',
    'solo las cancelaciones hechas por el entrenador, cada una a su cliente');

  SELECT * INTO v_row FROM public.pending_client_notices(50) n WHERE n.booking_id = current_setting('tcn.b1')::uuid;
  PERFORM tcn.eq(v_row.trainer_name, 'Diego', 'nombre corto del entrenador desde trainers, no desde la cita');
  PERFORM tcn.eq(v_row.zone, 'gym', 'zona de la cita');
  PERFORM tcn.eq(v_row.recipient_id, current_setting('tcn.ana')::uuid, 'destinatario: el cliente de la cita');
  PERFORM tcn.eq(v_row.starts_at IS NOT NULL AND v_row.event_at IS NOT NULL, true, 'fecha de la cita y del cambio');

  PERFORM tcn.eq((SELECT count(*) FROM public.pending_client_notices(1))::int, 1, 'respeta el límite');
  RAISE NOTICE 'ok: pendientes del cliente';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Un aviso reservado o viejo ya no está pendiente; el de un canal no tapa al otro
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  v_ana   UUID := tcn.person('ana2-cn@test.local', 'Ana', 'client');
  v_bea   UUID := tcn.person('bea2-cn@test.local', 'Bea', 'client');
  v_jp    UUID := tcn.person('jp2-cn@test.local', 'JP', 'trainer');
  v_t2    UUID := tcn.trainer(v_jp, 'JP');
  v_b1 UUID; v_b2 UUID;
BEGIN
  v_b1 := tcn.book(v_ana, v_t2, 2, '10:00', 'gabinete');
  v_b2 := tcn.book(v_bea, v_t2, 2, '11:00');
  PERFORM tcn.cancel_as(v_jp, v_b1);
  PERFORM set_config('tcn.ana2', v_ana::text, true);
  PERFORM set_config('tcn.b21', v_b1::text, true);
  PERFORM set_config('tcn.b22', v_b2::text, true);
  PERFORM set_config('tcn.jp2', v_jp::text, true);
END $$;
SET LOCAL ROLE service_role;
DO $$
DECLARE
  v_event UUID;
  v_b2 UUID := current_setting('tcn.b22')::uuid;
BEGIN
  SELECT event_id INTO v_event FROM public.pending_client_notices(50) WHERE booking_id = current_setting('tcn.b21')::uuid;
  PERFORM tcn.eq(public.claim_notice(v_event, current_setting('tcn.ana2')::uuid, 'email'), true, 'reserva el correo');
  PERFORM tcn.eq((SELECT count(*) FROM public.pending_client_notices(50))::int, 1, 'el correo no tapa el push');
  PERFORM tcn.eq(public.claim_notice(v_event, current_setting('tcn.ana2')::uuid, 'push'), true, 'reserva el push');
  PERFORM tcn.eq((SELECT count(*) FROM public.pending_client_notices(50))::int, 0, 'push reservado: ya no está pendiente');

  -- Otra cancelación del entrenador, hace más de 2 horas: ya no se envía
  PERFORM tcn.cancel_as(current_setting('tcn.jp2')::uuid, v_b2);
  PERFORM tcn.eq((SELECT count(*) FROM public.pending_client_notices(50))::int, 1, 'cancelación reciente pendiente');
  PERFORM tcn.age_events(interval '3 hours');
  PERFORM tcn.eq((SELECT count(*) FROM public.pending_client_notices(50))::int, 0, 'cancelación de hace 3 horas descartada');
  RAISE NOTICE 'ok: reservados y viejos';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Entrenador sin nombre: el aviso sale sin nombre (la app usa "El gym")
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  v_ana UUID := tcn.person('ana3-cn@test.local', 'Ana', 'client');
  v_u   UUID := tcn.person('t3-cn@test.local', NULL, 'trainer');
  v_t   UUID := tcn.trainer(v_u, '   ');
  v_b   UUID;
BEGIN
  v_b := tcn.book(v_ana, v_t, 2, '10:00');
  PERFORM tcn.cancel_as(v_u, v_b);
END $$;
SET LOCAL ROLE service_role;
DO $$
BEGIN
  PERFORM tcn.eq((SELECT trainer_name FROM public.pending_client_notices(50) LIMIT 1), NULL::text,
    'nombre vacío del entrenador queda NULL');
  RAISE NOTICE 'ok: sin nombre';
END $$;
ROLLBACK;
