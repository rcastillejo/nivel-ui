-- ============================================================
-- Registro de cambios de citas y avisos al entrenador (PRD avisos-reservas, hito 2)
--
-- Prueba 20261227000000_booking_events.sql: cada reserva, cancelación o cambio
-- de una cita queda registrado (con quién lo hizo) sin poder hacer fallar la
-- cita; los avisos pendientes van al entrenador (a los dos si cambia de
-- entrenador), nunca a quien hizo el cambio, y se reservan una sola vez por
-- persona y canal. Cada caso se deshace (ROLLBACK).
-- ============================================================

CREATE SCHEMA IF NOT EXISTS te;

CREATE OR REPLACE FUNCTION te.eq(p_actual ANYELEMENT, p_expected ANYELEMENT, p_what TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FALLA %: se esperaba %, se obtuvo %', p_what, p_expected, p_actual;
  END IF;
END $$;

-- Ejecuta p_sql y exige el error P0001 con ese mensaje
CREATE OR REPLACE FUNCTION te.raises(p_sql TEXT, p_message TEXT, p_what TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
  v_message TEXT;
  v_state TEXT;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT, v_state = RETURNED_SQLSTATE;
    PERFORM te.eq(v_message, p_message, p_what || ' (mensaje)');
    PERFORM te.eq(v_state, 'P0001', p_what || ' (código)');
    RETURN;
  END;
  RAISE EXCEPTION 'FALLA %: se esperaba el error %, no falló', p_what, p_message;
END $$;

CREATE OR REPLACE FUNCTION te.act_as(p_user UUID) RETURNS VOID
LANGUAGE sql AS $$ SELECT set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), true) $$;

-- Persona con perfil; devuelve su id
CREATE OR REPLACE FUNCTION te.make_person(p_email TEXT, p_name TEXT, p_role TEXT) RETURNS UUID
LANGUAGE plpgsql AS $$
DECLARE
  v_id UUID;
BEGIN
  INSERT INTO auth.users (email) VALUES (p_email) RETURNING id INTO v_id;
  INSERT INTO public.user_profiles (id, role, full_name, email) VALUES (v_id, p_role, p_name, p_email)
  ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, full_name = EXCLUDED.full_name;
  RETURN v_id;
END $$;

-- Entrenador (fila en trainers) para un usuario; devuelve el id del entrenador
CREATE OR REPLACE FUNCTION te.make_trainer(p_user UUID, p_name TEXT) RETURNS UUID
LANGUAGE sql AS $$
  INSERT INTO public.trainers (user_id, name, email) VALUES (p_user, p_name, p_name || '@test.local') RETURNING id
$$;

-- Cita confirmada el día p_day (desde hoy) a las p_time, hora de Lima
CREATE OR REPLACE FUNCTION te.book(p_client UUID, p_trainer UUID, p_day INT, p_time TEXT, p_zone TEXT DEFAULT 'gym')
RETURNS UUID LANGUAGE sql SECURITY DEFINER AS $$
  INSERT INTO public.bookings (client_id, trainer_id, trainer_name, date, time_slot, zone, status, starts_at)
  VALUES (p_client, p_trainer, 'Entrenador', current_date + p_day, p_time, p_zone, 'confirmed',
          ((current_date + p_day) + p_time::time) AT TIME ZONE 'America/Lima')
  RETURNING id
$$;

-- Las tablas no son legibles para authenticated: la prueba las lee como dueño
CREATE OR REPLACE FUNCTION te.events_of(p_booking UUID) RETURNS TEXT
LANGUAGE sql SECURITY DEFINER AS $$
  SELECT coalesce(string_agg(kind, ',' ORDER BY created_at, id), '')
  FROM public.booking_events WHERE booking_id = p_booking
$$;

CREATE OR REPLACE FUNCTION te.last_event(p_booking UUID) RETURNS public.booking_events
LANGUAGE sql SECURITY DEFINER AS $$
  SELECT * FROM public.booking_events WHERE booking_id = p_booking ORDER BY created_at DESC, id DESC LIMIT 1
$$;

CREATE OR REPLACE FUNCTION te.log_of(p_event UUID, p_recipient UUID) RETURNS TEXT
LANGUAGE sql SECURITY DEFINER AS $$
  SELECT status || '/' || devices || '/' || coalesce(detail, '')
  FROM public.notification_log WHERE event_id = p_event AND recipient_id = p_recipient AND channel = 'push'
$$;

GRANT USAGE ON SCHEMA te TO authenticated, anon, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA te TO authenticated, anon, service_role;

-- ------------------------------------------------------------
-- Permisos: nadie fuera del servidor lee los registros ni llama a las funciones
-- ------------------------------------------------------------

DO $$
DECLARE
  r TEXT;
  p TEXT;
  t TEXT;
  f TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['public.booking_events', 'public.notification_log'] LOOP
    PERFORM te.eq((SELECT relrowsecurity FROM pg_class WHERE oid = t::regclass), true, 'RLS en ' || t);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      FOREACH p IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
        PERFORM te.eq(has_table_privilege(r, t, p), false, r || ' sin ' || p || ' en ' || t);
      END LOOP;
    END LOOP;
  END LOOP;
  FOREACH f IN ARRAY ARRAY[
    'public.pending_trainer_notices(integer)',
    'public.claim_notice(uuid, uuid, text)',
    'public.finish_notice(uuid, uuid, text, text, integer, text)'
  ] LOOP
    PERFORM te.eq(has_function_privilege('anon', f, 'EXECUTE'), false, 'anon no ejecuta ' || f);
    PERFORM te.eq(has_function_privilege('authenticated', f, 'EXECUTE'), false, 'authenticated no ejecuta ' || f);
    PERFORM te.eq(has_function_privilege('service_role', f, 'EXECUTE'), true, 'service_role ejecuta ' || f);
  END LOOP;
  RAISE NOTICE 'ok: permisos';
END $$;

-- ------------------------------------------------------------
-- Registro: reserva, cambio de hora, de zona, de entrenador y cancelación
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  v_ana UUID := te.make_person('ana-ev@test.local', 'Ana María Pérez', 'client');
  v_diego UUID := te.make_person('diego-ev@test.local', 'Diego', 'trainer');
  v_jp UUID := te.make_person('jp-ev@test.local', 'JP', 'trainer');
  v_t1 UUID := te.make_trainer(v_diego, 'Diego');
  v_t2 UUID := te.make_trainer(v_jp, 'JP');
  v_booking UUID;
  v_event public.booking_events;
  v_old TIMESTAMPTZ;
BEGIN
  -- La función de reservas escribe sin sesión de usuario (clave de servicio): el actor es el cliente
  PERFORM te.act_as(NULL);
  v_booking := te.book(v_ana, v_t1, 3, '07:00');
  v_event := te.last_event(v_booking);
  PERFORM te.eq(v_event.kind, 'created', 'reservar registra created');
  PERFORM te.eq(v_event.actor_id, v_ana, 'sin sesión el actor es el cliente');
  PERFORM te.eq(v_event.client_id, v_ana, 'cliente de la cita');
  PERFORM te.eq(v_event.trainer_id, v_t1, 'entrenador de la cita');
  PERFORM te.eq(v_event.previous_trainer_id, NULL::uuid, 'una reserva no tiene entrenador anterior');
  PERFORM te.eq(v_event.zone, 'gym', 'zona de la cita');
  v_old := v_event.starts_at;

  -- Cambio de hora con el mismo entrenador
  UPDATE public.bookings SET time_slot = '08:00', starts_at = starts_at + interval '1 hour' WHERE id = v_booking;
  v_event := te.last_event(v_booking);
  PERFORM te.eq(v_event.kind, 'rescheduled', 'mover la hora registra rescheduled');
  PERFORM te.eq(v_event.previous_starts_at, v_old, 'guarda la hora anterior');
  PERFORM te.eq(v_event.starts_at, v_old + interval '1 hour', 'guarda la hora nueva');
  PERFORM te.eq(v_event.previous_trainer_id, NULL::uuid, 'sin cambio de entrenador no hay anterior');

  -- Cambio de zona
  UPDATE public.bookings SET zone = 'gabinete' WHERE id = v_booking;
  v_event := te.last_event(v_booking);
  PERFORM te.eq(v_event.kind || '/' || v_event.previous_zone || '/' || v_event.zone, 'rescheduled/gym/gabinete',
    'mover la zona registra rescheduled');

  -- Cambio de entrenador
  UPDATE public.bookings SET trainer_id = v_t2, trainer_name = 'JP' WHERE id = v_booking;
  v_event := te.last_event(v_booking);
  PERFORM te.eq(v_event.kind, 'rescheduled', 'cambiar de entrenador registra rescheduled');
  PERFORM te.eq(v_event.previous_trainer_id, v_t1, 'guarda el entrenador anterior');
  PERFORM te.eq(v_event.trainer_id, v_t2, 'guarda el entrenador nuevo');

  -- Un cambio que no toca fecha, hora, zona ni entrenador no registra nada
  UPDATE public.bookings SET trainer_name = 'JP C.' WHERE id = v_booking;
  PERFORM te.eq(te.events_of(v_booking), 'created,rescheduled,rescheduled,rescheduled', 'cambiar el nombre no registra');

  -- El entrenador cancela desde el navegador: el actor es el entrenador
  PERFORM te.act_as(v_jp);
  UPDATE public.bookings SET status = 'cancelled' WHERE id = v_booking;
  v_event := te.last_event(v_booking);
  PERFORM te.eq(v_event.kind, 'cancelled', 'cancelar registra cancelled');
  PERFORM te.eq(v_event.actor_id, v_jp, 'con sesión el actor es quien la tiene');

  -- Volver a guardar una cita ya cancelada no registra otra cancelación
  UPDATE public.bookings SET status = 'cancelled' WHERE id = v_booking;
  PERFORM te.eq(te.events_of(v_booking), 'created,rescheduled,rescheduled,rescheduled,cancelled',
    'una sola cancelación');

  -- Una cita que nace cancelada no se registra
  INSERT INTO public.bookings (client_id, trainer_id, trainer_name, date, time_slot, zone, status, starts_at)
  VALUES (v_ana, v_t1, 'Diego', current_date + 9, '10:00', 'gym', 'cancelled', now() + interval '9 days')
  RETURNING id INTO v_booking;
  PERFORM te.eq(te.events_of(v_booking), '', 'una cita cancelada al crearla no se registra');
  RAISE NOTICE 'ok: registro de cambios';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Un error al registrar no hace fallar la cita
-- ------------------------------------------------------------

BEGIN;
ALTER TABLE public.booking_events ADD CONSTRAINT te_siempre_falla CHECK (false) NOT VALID;
DO $$
DECLARE
  v_ana UUID := te.make_person('ana-err@test.local', 'Ana', 'client');
  v_diego UUID := te.make_person('diego-err@test.local', 'Diego', 'trainer');
  v_booking UUID;
BEGIN
  PERFORM te.act_as(NULL);
  v_booking := te.book(v_ana, te.make_trainer(v_diego, 'Diego'), 2, '07:00');
  PERFORM te.eq((SELECT status FROM public.bookings WHERE id = v_booking), 'confirmed', 'la cita se guarda igual');
  UPDATE public.bookings SET status = 'cancelled' WHERE id = v_booking;
  PERFORM te.eq((SELECT status FROM public.bookings WHERE id = v_booking), 'cancelled', 'la cancelación se guarda igual');
  PERFORM te.eq(te.events_of(v_booking), '', 'sin registro');
  RAISE NOTICE 'ok: el registro nunca bloquea la cita';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Avisos pendientes: al entrenador, a los dos si cambia, nunca a quien cambió
-- ------------------------------------------------------------

BEGIN;
SELECT set_config('te.ana', te.make_person('ana-av@test.local', '  Ana María Pérez ', 'client')::text, true);
SELECT set_config('te.sin', te.make_person('sin-av@test.local', NULL, 'client')::text, true);
SELECT set_config('te.diego', te.make_person('diego-av@test.local', 'Diego', 'trainer')::text, true);
SELECT set_config('te.jp', te.make_person('jp-av@test.local', 'JP', 'trainer')::text, true);
SELECT set_config('te.t1', te.make_trainer(current_setting('te.diego')::uuid, 'Diego')::text, true);
SELECT set_config('te.t2', te.make_trainer(current_setting('te.jp')::uuid, 'JP')::text, true);
DO $$
DECLARE
  v_ana UUID := current_setting('te.ana')::uuid;
  v_t1 UUID := current_setting('te.t1')::uuid;
  v_t2 UUID := current_setting('te.t2')::uuid;
  v_b1 UUID;
  v_b2 UUID;
  v_b3 UUID;
BEGIN
  PERFORM te.act_as(NULL);
  -- b1: Ana reserva con Diego
  v_b1 := te.book(v_ana, v_t1, 3, '07:00');
  -- b2: Ana reserva con Diego y luego la mueve a JP
  v_b2 := te.book(v_ana, v_t1, 4, '07:00');
  UPDATE public.bookings SET trainer_id = v_t2, trainer_name = 'JP' WHERE id = v_b2;
  -- b3: cliente sin nombre reserva con JP; luego JP la cancela desde el navegador
  v_b3 := te.book(current_setting('te.sin')::uuid, v_t2, 5, '09:00', 'gabinete');
  PERFORM te.act_as(current_setting('te.jp')::uuid);
  UPDATE public.bookings SET status = 'cancelled' WHERE id = v_b3;
  PERFORM te.act_as(NULL);
  PERFORM set_config('te.b1', v_b1::text, true);
  PERFORM set_config('te.b2', v_b2::text, true);
  PERFORM set_config('te.b3', v_b3::text, true);
END $$;
SET LOCAL ROLE service_role;
DO $$
DECLARE
  v_rows TEXT;
  v_diego UUID := current_setting('te.diego')::uuid;
  v_jp UUID := current_setting('te.jp')::uuid;
  v_name TEXT;
BEGIN
  SELECT string_agg(
           (CASE n.booking_id
              WHEN current_setting('te.b1')::uuid THEN 'b1'
              WHEN current_setting('te.b2')::uuid THEN 'b2'
              ELSE 'b3' END)
           || ':' || n.kind || ':' || n.recipient_role || ':'
           || CASE n.recipient_id WHEN v_diego THEN 'diego' WHEN v_jp THEN 'jp' ELSE 'otro' END,
           ',' ORDER BY n.event_at, n.recipient_role)
  INTO v_rows
  FROM public.pending_trainer_notices(50) n;
  PERFORM te.eq(v_rows,
    'b1:created:trainer:diego,b2:created:trainer:diego,b2:rescheduled:previous_trainer:diego,b2:rescheduled:trainer:jp,b3:created:trainer:jp',
    'avisos pendientes: entrenador de la cita, los dos al cambiar y nada por la cancelación del entrenador');

  SELECT DISTINCT n.client_name INTO v_name FROM public.pending_trainer_notices(50) n
  WHERE n.booking_id = current_setting('te.b1')::uuid;
  PERFORM te.eq(v_name, 'Ana', 'nombre corto: primer nombre sin espacios');
  SELECT DISTINCT n.client_name INTO v_name FROM public.pending_trainer_notices(50) n
  WHERE n.booking_id = current_setting('te.b3')::uuid;
  PERFORM te.eq(v_name, NULL::text, 'sin nombre en el perfil no hay nombre');

  PERFORM te.eq((SELECT count(*)::int FROM public.pending_trainer_notices(2)), 2, 'respeta el límite');
  RAISE NOTICE 'ok: avisos pendientes';
END $$;

-- Eventos viejos no se avisan
RESET ROLE;
UPDATE public.booking_events SET created_at = now() - interval '3 hours'
WHERE booking_id = current_setting('te.b1')::uuid;
SET LOCAL ROLE service_role;
DO $$
BEGIN
  PERFORM te.eq(
    (SELECT count(*)::int FROM public.pending_trainer_notices(50) WHERE booking_id = current_setting('te.b1')::uuid),
    0, 'un cambio de hace más de 2 horas ya no se avisa');
  RAISE NOTICE 'ok: avisos viejos';
END $$;

-- Reservar el aviso una sola vez y cerrarlo
DO $$
DECLARE
  v_event UUID;
  v_jp UUID := current_setting('te.jp')::uuid;
BEGIN
  SELECT event_id INTO v_event FROM public.pending_trainer_notices(50)
  WHERE booking_id = current_setting('te.b3')::uuid;
  PERFORM te.eq(public.claim_notice(v_event, v_jp, 'push'), true, 'la primera vez se reserva');
  PERFORM te.eq(public.claim_notice(v_event, v_jp, 'push'), false, 'la segunda vez no');
  PERFORM te.eq(te.log_of(v_event, v_jp), 'sending/0/', 'queda enviando');
  PERFORM te.eq(
    (SELECT count(*)::int FROM public.pending_trainer_notices(50) WHERE event_id = v_event), 0,
    'un aviso reservado ya no está pendiente');

  PERFORM public.finish_notice(v_event, v_jp, 'push', 'sent', 2, NULL);
  PERFORM te.eq(te.log_of(v_event, v_jp), 'sent/2/', 'queda enviado a dos celulares');
  -- Un aviso cerrado no se vuelve a cerrar
  PERFORM public.finish_notice(v_event, v_jp, 'push', 'failed', 0, 'tarde');
  PERFORM te.eq(te.log_of(v_event, v_jp), 'sent/2/', 'no se reescribe');

  PERFORM te.raises(
    format($q$SELECT public.finish_notice(%L, %L, 'push', 'sending', 0, NULL)$q$, v_event, v_jp),
    'notice:invalid', 'estado inválido');
  PERFORM te.raises(
    format($q$SELECT public.claim_notice(%L, %L, 'sms')$q$, v_event, v_jp),
    'notice:invalid', 'canal inválido');
  RAISE NOTICE 'ok: reservar y cerrar avisos';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Borrar la cuenta borra las citas y sus registros
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  v_ana UUID := te.make_person('ana-del@test.local', 'Ana', 'client');
  v_diego UUID := te.make_person('diego-del@test.local', 'Diego', 'trainer');
  v_booking UUID;
  v_event UUID;
BEGIN
  PERFORM te.act_as(NULL);
  v_booking := te.book(v_ana, te.make_trainer(v_diego, 'Diego'), 2, '07:00');
  v_event := (te.last_event(v_booking)).id;
  PERFORM public.claim_notice(v_event, v_diego, 'push');
  DELETE FROM auth.users WHERE id = v_ana;
  PERFORM te.eq(te.events_of(v_booking), '', 'sin registros de la cita borrada');
  PERFORM te.eq(te.log_of(v_event, v_diego), NULL::text, 'sin avisos de la cita borrada');
  RAISE NOTICE 'ok: borrado en cascada';
END $$;
ROLLBACK;
