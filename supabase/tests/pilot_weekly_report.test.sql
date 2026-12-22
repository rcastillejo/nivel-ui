-- ============================================================
-- Lectura semanal de la prueba piloto
-- (PRD adopción app vs. chat, hito 5)
--
-- Prueba 20270104000000_pilot_weekly_report.sql: por semana (lunes a lunes)
-- cuenta las reservas de los piloto hechas por el propio cliente, las que
-- registró un entrenador (bookings.created_by), las canceladas, y los piloto
-- cuya primera reserva la hicieron solos. Los clientes fuera de la lista no
-- cuentan. Cada caso se deshace (ROLLBACK).
-- ============================================================

CREATE SCHEMA IF NOT EXISTS pw;

CREATE OR REPLACE FUNCTION pw.eq(p_actual ANYELEMENT, p_expected ANYELEMENT, p_what TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FALLA %: se esperaba %, se obtuvo %', p_what, p_expected, p_actual;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION pw.make_person(p_email TEXT, p_name TEXT, p_role TEXT) RETURNS UUID
LANGUAGE plpgsql AS $$
DECLARE
  v_id UUID;
BEGIN
  INSERT INTO auth.users (email) VALUES (p_email) RETURNING id INTO v_id;
  INSERT INTO public.user_profiles (id, role, full_name, email) VALUES (v_id, p_role, p_name, p_email)
  ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, full_name = EXCLUDED.full_name, email = EXCLUDED.email;
  RETURN v_id;
END $$;

-- Una reserva creada en p_created_at; p_day separa las fechas para no chocar
-- con la regla de una cita por cliente y hora.
CREATE OR REPLACE FUNCTION pw.booking(p_client UUID, p_trainer UUID, p_day INTEGER, p_status TEXT,
                                      p_created_by UUID, p_created_at TIMESTAMPTZ)
RETURNS UUID LANGUAGE sql AS $$
  INSERT INTO public.bookings (client_id, trainer_id, trainer_name, date, time_slot, zone, status,
                               starts_at, created_by, created_at)
  VALUES (p_client, p_trainer, 'Entrenador', current_date + p_day, '07:30', 'gym', p_status,
          ((current_date + p_day) + time '07:30') AT TIME ZONE 'America/Lima', p_created_by, p_created_at)
  RETURNING id
$$;

-- ------------------------------------------------------------
-- Cuatro semanas desde el lunes 4 de enero de 2027
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  v_monday DATE := DATE '2027-01-04';
  v_ana UUID := pw.make_person('ana-pw@test.local', 'Ana', 'client');
  v_beto UUID := pw.make_person('beto-pw@test.local', 'Beto', 'client');
  v_carla UUID := pw.make_person('carla-pw@test.local', 'Carla', 'client');
  v_dani UUID := pw.make_person('dani-pw@test.local', 'Dani', 'client');
  v_diego UUID := pw.make_person('diego-pw@test.local', 'Diego', 'trainer');
  v_trainer UUID;
  r RECORD;
  v_rows INTEGER;
BEGIN
  INSERT INTO public.trainers (user_id, name, email) VALUES (v_diego, 'Diego', 'diego-pw-t@test.local')
  RETURNING id INTO v_trainer;

  -- Semana 1: Ana reserva sola (su primera reserva), Diego le registra otra
  PERFORM pw.booking(v_ana, v_trainer, 1, 'confirmed', NULL, v_monday + time '09:00');
  PERFORM pw.booking(v_ana, v_trainer, 2, 'confirmed', v_diego, v_monday + 2 + time '09:00');
  -- Semana 2: Ana reserva sola y cancela
  PERFORM pw.booking(v_ana, v_trainer, 3, 'cancelled', NULL, v_monday + 8 + time '09:00');
  -- Semana 2: la primera reserva de Beto la registra Diego; luego Beto reserva solo
  PERFORM pw.booking(v_beto, v_trainer, 4, 'confirmed', v_diego, v_monday + 9 + time '09:00');
  PERFORM pw.booking(v_beto, v_trainer, 5, 'confirmed', NULL, v_monday + 10 + time '09:00');
  -- Semana 1: Carla no es piloto
  PERFORM pw.booking(v_carla, v_trainer, 6, 'confirmed', NULL, v_monday + 1 + time '09:00');
  -- Antes de la prueba: no cuenta en ninguna semana
  PERFORM pw.booking(v_carla, v_trainer, 7, 'confirmed', NULL, v_monday - 3 + time '09:00');
  -- Dani es piloto pero ya reservaba antes de la prueba: su primera reserva no cae en ninguna semana
  PERFORM pw.booking(v_dani, v_trainer, 8, 'confirmed', NULL, v_monday - 3 + time '09:00');

  SELECT count(*)::int INTO v_rows
  FROM public.pilot_weekly_report(ARRAY['ana-pw@test.local', 'BETO-PW@test.local', 'dani-pw@test.local'], v_monday);
  PERFORM pw.eq(v_rows, 4, 'cuatro semanas por defecto');

  FOR r IN
    SELECT * FROM public.pilot_weekly_report(ARRAY['ana-pw@test.local', 'BETO-PW@test.local', 'dani-pw@test.local'], v_monday)
  LOOP
    PERFORM pw.eq(r.week_start, v_monday + (r.week - 1) * 7, 'inicio de la semana ' || r.week);
    IF r.week = 1 THEN
      PERFORM pw.eq(r.booked_by_client, 1, 'semana 1, hechas por el cliente');
      PERFORM pw.eq(r.registered_by_trainer, 1, 'semana 1, registradas por el entrenador');
      PERFORM pw.eq(r.cancelled, 0, 'semana 1, canceladas');
      PERFORM pw.eq(r.first_self_booked, 1, 'semana 1, primera reserva sola (Ana)');
    ELSIF r.week = 2 THEN
      PERFORM pw.eq(r.booked_by_client, 1, 'semana 2, hechas por el cliente');
      PERFORM pw.eq(r.registered_by_trainer, 1, 'semana 2, registradas por el entrenador');
      PERFORM pw.eq(r.cancelled, 1, 'semana 2, canceladas');
      PERFORM pw.eq(r.first_self_booked, 0, 'semana 2, Beto no hizo solo su primera reserva');
    ELSE
      PERFORM pw.eq(r.booked_by_client + r.registered_by_trainer + r.cancelled + r.first_self_booked,
                    0, 'semana ' || r.week || ' sin datos');
    END IF;
  END LOOP;

  SELECT count(*)::int INTO v_rows
  FROM public.pilot_weekly_report(ARRAY['ana-pw@test.local'], v_monday, 2);
  PERFORM pw.eq(v_rows, 2, 'número de semanas pedido');

  RAISE NOTICE 'ok: lectura semanal de los piloto';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Entradas inválidas: mensaje claro en español
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  v_msg TEXT;
BEGIN
  BEGIN
    PERFORM public.pilot_weekly_report(ARRAY[]::text[], DATE '2027-01-04');
    RAISE EXCEPTION 'FALLA: aceptó una lista vacía';
  EXCEPTION WHEN invalid_parameter_value THEN v_msg := SQLERRM;
  END;
  PERFORM pw.eq(v_msg LIKE '%correo%', true, 'mensaje de lista vacía');

  BEGIN
    PERFORM public.pilot_weekly_report(ARRAY['a@test.local'], DATE '2027-01-05');
    RAISE EXCEPTION 'FALLA: aceptó una fecha que no es lunes';
  EXCEPTION WHEN invalid_parameter_value THEN v_msg := SQLERRM;
  END;
  PERFORM pw.eq(v_msg LIKE '%lunes%', true, 'mensaje de fecha que no es lunes');

  BEGIN
    PERFORM public.pilot_weekly_report(ARRAY['a@test.local'], DATE '2027-01-04', 0);
    RAISE EXCEPTION 'FALLA: aceptó 0 semanas';
  EXCEPTION WHEN invalid_parameter_value THEN v_msg := SQLERRM;
  END;
  PERFORM pw.eq(v_msg LIKE '%semanas%', true, 'mensaje de semanas fuera de rango');

  RAISE NOTICE 'ok: entradas inválidas';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Solo el dueño y service_role la pueden ejecutar
-- ------------------------------------------------------------

DO $$
BEGIN
  PERFORM pw.eq(has_function_privilege('authenticated',
    'public.pilot_weekly_report(text[], date, integer)', 'EXECUTE'), false, 'authenticated sin permiso');
  PERFORM pw.eq(has_function_privilege('anon',
    'public.pilot_weekly_report(text[], date, integer)', 'EXECUTE'), false, 'anon sin permiso');
  PERFORM pw.eq(has_function_privilege('service_role',
    'public.pilot_weekly_report(text[], date, integer)', 'EXECUTE'), true, 'service_role con permiso');
  RAISE NOTICE 'ok: permisos';
END $$;

DROP SCHEMA pw CASCADE;
