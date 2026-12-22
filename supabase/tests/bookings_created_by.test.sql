-- ============================================================
-- Origen de la reserva (PRD adopción app vs. chat, hito 2b)
--
-- Prueba 20270102000000_bookings_created_by.sql: book_with_program guarda quién
-- registró la cita (created_by); si la registró el entrenador, el registro de
-- cambios lo toma como actor y no se avisa a sí mismo. Sin created_by todo sigue
-- como antes (el actor es el cliente). Cancelar o mover no cambian de actor por
-- created_by. Cada caso se deshace (ROLLBACK).
-- ============================================================

CREATE SCHEMA IF NOT EXISTS tc;

CREATE OR REPLACE FUNCTION tc.eq(p_actual ANYELEMENT, p_expected ANYELEMENT, p_what TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FALLA %: se esperaba %, se obtuvo %', p_what, p_expected, p_actual;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION tc.make_person(p_email TEXT, p_name TEXT, p_role TEXT) RETURNS UUID
LANGUAGE plpgsql AS $$
DECLARE
  v_id UUID;
BEGIN
  INSERT INTO auth.users (email) VALUES (p_email) RETURNING id INTO v_id;
  INSERT INTO public.user_profiles (id, role, full_name, email) VALUES (v_id, p_role, p_name, p_email)
  ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, full_name = EXCLUDED.full_name;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION tc.make_trainer(p_user UUID, p_name TEXT) RETURNS UUID
LANGUAGE sql AS $$
  INSERT INTO public.trainers (user_id, name, email) VALUES (p_user, p_name, p_name || '@test.local') RETURNING id
$$;

-- Reserva como la arma el servidor, mañana a las p_time (hora de Lima)
CREATE OR REPLACE FUNCTION tc.booking(p_client UUID, p_trainer UUID, p_time TEXT, p_created_by UUID)
RETURNS JSONB LANGUAGE sql VOLATILE AS $$
  SELECT jsonb_strip_nulls(jsonb_build_object(
    'client_id',        p_client,
    'trainer_id',       p_trainer,
    'trainer_name',     'Entrenador Test',
    'date',             current_date + 1,
    'time_slot',        p_time,
    'duration_minutes', 60,
    'zone',             'gym',
    'status',           'confirmed',
    'starts_at',        ((current_date + 1) + p_time::time) AT TIME ZONE 'America/Lima',
    'client_timezone',  'America/Lima',
    'created_by',       p_created_by))
$$;

CREATE OR REPLACE FUNCTION tc.last_event(p_booking UUID) RETURNS public.booking_events
LANGUAGE sql AS $$
  SELECT * FROM public.booking_events WHERE booking_id = p_booking ORDER BY created_at DESC, id DESC LIMIT 1
$$;

CREATE OR REPLACE FUNCTION tc.notices_for(p_booking UUID) RETURNS INTEGER
LANGUAGE sql AS $$
  SELECT count(*)::int FROM public.pending_trainer_notices(500) WHERE booking_id = p_booking
$$;

-- ------------------------------------------------------------
-- El entrenador registra la cita del cliente
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  v_ana UUID := tc.make_person('ana-cb@test.local', 'Ana', 'client');
  v_diego UUID := tc.make_person('diego-cb@test.local', 'Diego', 'trainer');
  v_trainer UUID := tc.make_trainer(v_diego, 'Diego');
  v_booking public.bookings;
  v_event public.booking_events;
BEGIN
  -- La función de reservas escribe sin sesión de usuario (clave de servicio)
  PERFORM set_config('request.jwt.claim.sub', '', true);
  SELECT * INTO v_booking FROM public.book_with_program(tc.booking(v_ana, v_trainer, '07:30', v_diego));
  PERFORM tc.eq(v_booking.created_by, v_diego, 'created_by = entrenador');

  v_event := tc.last_event(v_booking.id);
  PERFORM tc.eq(v_event.kind, 'created', 'evento de creación');
  PERFORM tc.eq(v_event.actor_id, v_diego, 'actor = entrenador que registró');
  PERFORM tc.eq(tc.notices_for(v_booking.id), 0, 'el entrenador no se avisa a sí mismo');

  -- Si después el cliente la cancela desde la función (sin sesión), el actor es el cliente
  UPDATE public.bookings SET status = 'cancelled' WHERE id = v_booking.id;
  v_event := tc.last_event(v_booking.id);
  PERFORM tc.eq(v_event.kind, 'cancelled', 'evento de cancelación');
  PERFORM tc.eq(v_event.actor_id, v_ana, 'al cancelar, el actor no sale de created_by');
  RAISE NOTICE 'ok: registro del entrenador';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- El cliente reserva él mismo: nada cambia
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  v_ana UUID := tc.make_person('ana-cb2@test.local', 'Ana', 'client');
  v_diego UUID := tc.make_person('diego-cb2@test.local', 'Diego', 'trainer');
  v_trainer UUID := tc.make_trainer(v_diego, 'Diego');
  v_booking public.bookings;
  v_event public.booking_events;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true);
  SELECT * INTO v_booking FROM public.book_with_program(tc.booking(v_ana, v_trainer, '08:00', NULL));
  PERFORM tc.eq(v_booking.created_by, NULL::uuid, 'sin created_by');
  v_event := tc.last_event(v_booking.id);
  PERFORM tc.eq(v_event.actor_id, v_ana, 'actor = cliente');
  PERFORM tc.eq(tc.notices_for(v_booking.id), 1, 'el entrenador recibe el aviso');
  RAISE NOTICE 'ok: reserva del cliente';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Si se borra la cuenta de quien registró, la cita queda
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  v_ana UUID := tc.make_person('ana-cb3@test.local', 'Ana', 'client');
  v_diego UUID := tc.make_person('diego-cb3@test.local', 'Diego', 'trainer');
  v_jp UUID := tc.make_person('jp-cb3@test.local', 'JP', 'trainer');
  v_trainer UUID := tc.make_trainer(v_diego, 'Diego');
  v_booking public.bookings;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true);
  SELECT * INTO v_booking FROM public.book_with_program(tc.booking(v_ana, v_trainer, '09:00', v_jp));
  DELETE FROM auth.users WHERE id = v_jp;
  PERFORM tc.eq((SELECT created_by FROM public.bookings WHERE id = v_booking.id), NULL::uuid, 'created_by queda vacío');
  PERFORM tc.eq((SELECT status FROM public.bookings WHERE id = v_booking.id), 'confirmed', 'la cita sigue');
  RAISE NOTICE 'ok: borrado de quien registró';
END $$;
ROLLBACK;
