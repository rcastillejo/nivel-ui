-- ============================================================
-- Aviso al entrenador por reservas que registra otra persona
-- (PRD adopción app vs. chat, hito 4)
--
-- Prueba 20270103000000_trainer_notices_registered_by.sql: si JP registra la
-- cita de un cliente en el horario de Diego, Diego recibe el aviso con el nombre
-- de JP (actor_name). Quien registra en su propio horario no se avisa a sí
-- mismo, y lo que hace el cliente sigue igual (sin actor_name). Cada caso se
-- deshace (ROLLBACK).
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

-- ------------------------------------------------------------
-- JP registra en el horario de Diego: Diego recibe el aviso
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  v_ana UUID := tc.make_person('ana-tn1@test.local', 'Ana María', 'client');
  v_diego UUID := tc.make_person('diego-tn1@test.local', 'Diego Lamas', 'trainer');
  v_jp UUID := tc.make_person('jp-tn1@test.local', 'Jean Pierre Casas', 'trainer');
  v_trainer UUID := tc.make_trainer(v_diego, 'Diego');
  v_booking public.bookings;
  v_count INTEGER;
  v_recipient UUID;
  v_actor TEXT;
  v_client TEXT;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true);
  SELECT * INTO v_booking FROM public.book_with_program(tc.booking(v_ana, v_trainer, '07:30', v_jp));

  SELECT count(*)::int, max(recipient_id::text)::uuid, max(actor_name), max(client_name)
    INTO v_count, v_recipient, v_actor, v_client
  FROM public.pending_trainer_notices(500) WHERE booking_id = v_booking.id;

  PERFORM tc.eq(v_count, 1, 'un aviso');
  PERFORM tc.eq(v_recipient, v_diego, 'el aviso es para Diego');
  PERFORM tc.eq(v_actor, 'Jean', 'nombre de quien registró');
  PERFORM tc.eq(v_client, 'Ana', 'nombre del cliente');
  RAISE NOTICE 'ok: otro entrenador registra en tu horario';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Diego registra en su propio horario: no se avisa a sí mismo
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  v_ana UUID := tc.make_person('ana-tn2@test.local', 'Ana', 'client');
  v_diego UUID := tc.make_person('diego-tn2@test.local', 'Diego', 'trainer');
  v_trainer UUID := tc.make_trainer(v_diego, 'Diego');
  v_booking public.bookings;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true);
  SELECT * INTO v_booking FROM public.book_with_program(tc.booking(v_ana, v_trainer, '08:00', v_diego));
  PERFORM tc.eq(
    (SELECT count(*)::int FROM public.pending_trainer_notices(500) WHERE booking_id = v_booking.id),
    0, 'sin aviso a uno mismo');
  RAISE NOTICE 'ok: registro en el propio horario';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- El cliente reserva: aviso como antes, sin actor_name
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  v_ana UUID := tc.make_person('ana-tn3@test.local', 'Ana', 'client');
  v_diego UUID := tc.make_person('diego-tn3@test.local', 'Diego', 'trainer');
  v_trainer UUID := tc.make_trainer(v_diego, 'Diego');
  v_booking public.bookings;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true);
  SELECT * INTO v_booking FROM public.book_with_program(tc.booking(v_ana, v_trainer, '09:00', NULL));
  PERFORM tc.eq(
    (SELECT count(*)::int FROM public.pending_trainer_notices(500) WHERE booking_id = v_booking.id),
    1, 'un aviso por la reserva del cliente');
  PERFORM tc.eq(
    (SELECT actor_name FROM public.pending_trainer_notices(500) WHERE booking_id = v_booking.id),
    NULL::text, 'sin actor_name cuando actúa el cliente');
  RAISE NOTICE 'ok: reserva del cliente';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Un entrenador cancela la cita de un cliente: no es una reserva nueva,
-- sigue sin aviso al entrenador (el cliente recibe el suyo)
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  v_ana UUID := tc.make_person('ana-tn4@test.local', 'Ana', 'client');
  v_diego UUID := tc.make_person('diego-tn4@test.local', 'Diego', 'trainer');
  v_jp UUID := tc.make_person('jp-tn4@test.local', 'JP', 'trainer');
  v_trainer UUID := tc.make_trainer(v_diego, 'Diego');
  v_booking public.bookings;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true);
  SELECT * INTO v_booking FROM public.book_with_program(tc.booking(v_ana, v_trainer, '10:00', NULL));
  -- Se da por enviado el aviso de la reserva para mirar solo la cancelación
  PERFORM public.claim_notice(e.id, v_diego, 'push')
  FROM public.booking_events e WHERE e.booking_id = v_booking.id;

  PERFORM set_config('request.jwt.claim.sub', v_jp::text, true);
  UPDATE public.bookings SET status = 'cancelled' WHERE id = v_booking.id;
  PERFORM tc.eq(
    (SELECT count(*)::int FROM public.pending_trainer_notices(500) WHERE booking_id = v_booking.id),
    0, 'la cancelación de un entrenador no avisa al entrenador');
  RAISE NOTICE 'ok: cancelación por un entrenador';
END $$;
ROLLBACK;
