-- ============================================================
-- Horario editable por el administrador (PRD horario-atencion-gym, hito 3)
--
-- Prueba 20261222000000_gym_business_hours_admin.sql: horario con fecha de
-- vigencia, permiso de administrador aparte de los roles, historial de cambios,
-- conteo de reservas que quedan fuera y disponibilidad juzgada por fecha.
-- Cada caso corre en su transacción y se deshace (ROLLBACK).
-- ============================================================

CREATE SCHEMA IF NOT EXISTS th;

CREATE OR REPLACE FUNCTION th.eq(p_actual ANYELEMENT, p_expected ANYELEMENT, p_what TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FALLA %: se esperaba %, se obtuvo %', p_what, p_expected, p_actual;
  END IF;
END $$;

-- Ejecuta p_sql y exige el error P0001 con ese mensaje
CREATE OR REPLACE FUNCTION th.raises(p_sql TEXT, p_message TEXT, p_what TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
  v_message TEXT;
  v_state TEXT;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT, v_state = RETURNED_SQLSTATE;
    PERFORM th.eq(v_message, p_message, p_what || ' (mensaje)');
    PERFORM th.eq(v_state, 'P0001', p_what || ' (código)');
    RETURN;
  END;
  RAISE EXCEPTION 'FALLA %: se esperaba el error %, no falló', p_what, p_message;
END $$;

-- Hoy en Lima
CREATE OR REPLACE FUNCTION th.lima_today() RETURNS DATE
LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'America/Lima')::date $$;

-- Primer día de la semana p_dow (0 = domingo) en o después de p_from
CREATE OR REPLACE FUNCTION th.on_or_after(p_from DATE, p_dow INT) RETURNS DATE
LANGUAGE sql IMMUTABLE AS $$
  SELECT p_from + ((p_dow - EXTRACT(DOW FROM p_from)::int + 7) % 7)
$$;

-- Semana en JSON: lunes a viernes 06:00–20:00; sábado y domingo según parámetros
CREATE OR REPLACE FUNCTION th.week(p_saturday_open BOOLEAN, p_sunday_open BOOLEAN) RETURNS JSONB
LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_build_array(
    CASE WHEN p_sunday_open
      THEN jsonb_build_object('weekday', 0, 'is_open', true, 'opens_at', '08:00', 'last_start_at', '12:00')
      ELSE jsonb_build_object('weekday', 0, 'is_open', false, 'opens_at', null, 'last_start_at', null) END,
    jsonb_build_object('weekday', 1, 'is_open', true, 'opens_at', '06:00', 'last_start_at', '20:00'),
    jsonb_build_object('weekday', 2, 'is_open', true, 'opens_at', '06:00', 'last_start_at', '20:00'),
    jsonb_build_object('weekday', 3, 'is_open', true, 'opens_at', '06:00', 'last_start_at', '20:00'),
    jsonb_build_object('weekday', 4, 'is_open', true, 'opens_at', '06:00', 'last_start_at', '20:00'),
    jsonb_build_object('weekday', 5, 'is_open', true, 'opens_at', '06:00', 'last_start_at', '20:00'),
    CASE WHEN p_saturday_open
      THEN jsonb_build_object('weekday', 6, 'is_open', true, 'opens_at', '06:00', 'last_start_at', '13:00')
      ELSE jsonb_build_object('weekday', 6, 'is_open', false, 'opens_at', null, 'last_start_at', null) END
  )
$$;

-- Usuario con perfil; p_admin le da el permiso de administrador del gimnasio
CREATE OR REPLACE FUNCTION th.make_user(p_email TEXT, p_name TEXT, p_admin BOOLEAN) RETURNS UUID
LANGUAGE plpgsql AS $$
DECLARE
  v_user UUID;
BEGIN
  INSERT INTO auth.users (email) VALUES (p_email) RETURNING id INTO v_user;
  -- El trigger de auth.users ya crea el perfil: se completa con el nombre
  INSERT INTO public.user_profiles (id, role, full_name, email) VALUES (v_user, 'trainer', p_name, p_email)
  ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, full_name = EXCLUDED.full_name, email = EXCLUDED.email;
  IF p_admin THEN
    INSERT INTO public.gym_admins (user_id) VALUES (v_user);
  END IF;
  RETURN v_user;
END $$;

-- Actúa como ese usuario autenticado dentro de la transacción
CREATE OR REPLACE FUNCTION th.act_as(p_user UUID) RETURNS VOID
LANGUAGE sql AS $$ SELECT set_config('request.jwt.claim.sub', p_user::text, true) $$;

-- La tabla de historial no es legible para authenticated: la prueba cuenta como dueño
CREATE OR REPLACE FUNCTION th.changes_count() RETURNS INT
LANGUAGE sql SECURITY DEFINER AS $$ SELECT count(*)::int FROM public.gym_business_hours_changes $$;

GRANT USAGE ON SCHEMA th TO authenticated, anon;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA th TO authenticated, anon;

-- ------------------------------------------------------------
-- La migración no cambia el horario: una sola versión, vigente desde siempre
-- ------------------------------------------------------------

DO $$
BEGIN
  PERFORM th.eq((SELECT count(*)::int FROM public.gym_business_hours), 7, 'una sola versión de 7 días');
  PERFORM th.eq((SELECT DISTINCT effective_from FROM public.gym_business_hours), DATE '2000-01-01',
    'el horario inicial rige desde siempre');
  PERFORM th.eq((SELECT count(*)::int FROM public.gym_business_hours_on(th.lima_today())), 7,
    'el horario de hoy tiene 7 días');
  PERFORM th.eq((SELECT is_open FROM public.gym_business_hours_on(th.lima_today()) WHERE weekday = 0), false,
    'hoy el domingo sigue cerrado');
  PERFORM th.eq((SELECT count(*)::int FROM public.gym_business_hours_changes), 0, 'sin cambios registrados');
  PERFORM th.eq((SELECT count(*)::int FROM public.gym_admins), 0, 'nadie es administrador al salir');
  RAISE NOTICE 'ok: horario inicial sin cambios';
END $$;

-- ------------------------------------------------------------
-- Permisos: el permiso no se da desde la app y las tablas no se escriben directo
-- ------------------------------------------------------------

DO $$
DECLARE
  r TEXT;
  t TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    FOREACH t IN ARRAY ARRAY['public.gym_admins', 'public.gym_business_hours_changes'] LOOP
      PERFORM th.eq(has_table_privilege(r, t, 'INSERT'), false, r || ' no inserta en ' || t);
      PERFORM th.eq(has_table_privilege(r, t, 'UPDATE'), false, r || ' no actualiza ' || t);
      PERFORM th.eq(has_table_privilege(r, t, 'DELETE'), false, r || ' no borra ' || t);
      PERFORM th.eq(has_table_privilege(r, t, 'SELECT'), false, r || ' no lee ' || t);
    END LOOP;
    PERFORM th.eq(has_table_privilege(r, 'public.gym_business_hours', 'INSERT'), false, r || ' no inserta horario');
    PERFORM th.eq(has_table_privilege(r, 'public.gym_business_hours', 'UPDATE'), false, r || ' no cambia horario');
  END LOOP;
  PERFORM th.eq(
    has_function_privilege('anon', 'public.save_gym_business_hours(date, jsonb)', 'EXECUTE'), false,
    'anon no guarda el horario');
  PERFORM th.eq(
    has_function_privilege('authenticated', 'public.save_gym_business_hours(date, jsonb)', 'EXECUTE'), true,
    'authenticated llama a guardar (la función revisa el permiso)');
  PERFORM th.eq(
    (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.gym_admins'::regclass), true, 'RLS en gym_admins');
  PERFORM th.eq(
    (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.gym_business_hours_changes'::regclass), true,
    'RLS en el historial');
  RAISE NOTICE 'ok: permisos';
END $$;

-- ------------------------------------------------------------
-- Quien no es administrador no guarda, no cuenta ni ve el historial
-- ------------------------------------------------------------

BEGIN;
SELECT set_config('th.user', th.make_user('coach@test.local', 'Coach', false)::text, true);
SELECT th.act_as(current_setting('th.user')::uuid);
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  PERFORM th.eq(public.is_gym_admin(), false, 'un entrenador no es administrador');
  PERFORM th.raises(
    format('SELECT public.save_gym_business_hours(%L, %L)', th.lima_today() + 7, th.week(true, true)),
    'business_hours:not_admin', 'guardar sin permiso');
  PERFORM th.raises(
    format('SELECT public.count_bookings_outside_business_hours(%L, %L)', th.lima_today() + 7, th.week(true, true)),
    'business_hours:not_admin', 'contar sin permiso');
  PERFORM th.raises('SELECT * FROM public.list_gym_business_hours_changes()',
    'business_hours:not_admin', 'historial sin permiso');
  RAISE NOTICE 'ok: sin permiso de administrador';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- El administrador guarda un horario desde una fecha; cada fecha usa el suyo
-- ------------------------------------------------------------

BEGIN;
SELECT set_config('th.admin', th.make_user('diego@test.local', 'Diego', true)::text, true);
SELECT th.act_as(current_setting('th.admin')::uuid);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_from DATE := th.lima_today() + 10;
  v_id UUID;
  v_change RECORD;
BEGIN
  PERFORM th.eq(public.is_gym_admin(), true, 'Diego es administrador');

  v_id := public.save_gym_business_hours(v_from, th.week(false, true));
  PERFORM th.eq(v_id IS NOT NULL, true, 'devuelve el cambio');

  -- Antes de la fecha rige el horario anterior; desde la fecha, el nuevo
  PERFORM th.eq((SELECT is_open FROM public.gym_business_hours_on(v_from - 1) WHERE weekday = 0), false,
    'el día anterior el domingo sigue cerrado');
  PERFORM th.eq((SELECT is_open FROM public.gym_business_hours_on(v_from) WHERE weekday = 0), true,
    'desde la fecha el domingo abre');
  PERFORM th.eq(
    (SELECT opens_at::text FROM public.gym_business_hours_on(v_from + 30) WHERE weekday = 0), '08:00:00',
    'el nuevo horario sigue después');
  PERFORM th.eq((SELECT is_open FROM public.gym_business_hours_on(v_from) WHERE weekday = 6), false,
    'desde la fecha el sábado cierra');
  PERFORM th.eq((SELECT count(*)::int FROM public.gym_business_hours_on(v_from)), 7, 'la versión nueva tiene 7 días');

  -- Historial: quién, cuándo y desde cuándo rige
  SELECT * INTO v_change FROM public.list_gym_business_hours_changes() LIMIT 1;
  PERFORM th.eq(v_change.id, v_id, 'el cambio aparece en el historial');
  PERFORM th.eq(v_change.effective_from, v_from, 'historial: desde cuándo rige');
  PERFORM th.eq(v_change.changed_by_name, 'Diego', 'historial: quién lo cambió');
  PERFORM th.eq(v_change.changed_at IS NOT NULL, true, 'historial: cuándo');
  PERFORM th.eq(jsonb_array_length(v_change.days), 7, 'historial: el horario guardado');

  -- Guardar otra vez la misma fecha reemplaza ese horario y deja dos registros en el historial
  PERFORM public.save_gym_business_hours(v_from, th.week(true, false));
  PERFORM th.eq((SELECT count(*)::int FROM public.gym_business_hours WHERE effective_from = v_from), 7,
    'la misma fecha se reemplaza');
  PERFORM th.eq((SELECT is_open FROM public.gym_business_hours_on(v_from) WHERE weekday = 6), true,
    'el reemplazo vuelve a abrir el sábado');
  PERFORM th.eq((SELECT count(*)::int FROM public.list_gym_business_hours_changes()), 2, 'dos cambios registrados');

  -- Hoy también se puede
  PERFORM public.save_gym_business_hours(th.lima_today(), th.week(true, false));
  RAISE NOTICE 'ok: el administrador guarda con fecha de vigencia';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Fechas pasadas y horarios inválidos se rechazan
-- ------------------------------------------------------------

BEGIN;
SELECT set_config('th.admin', th.make_user('jp@test.local', 'JP', true)::text, true);
SELECT th.act_as(current_setting('th.admin')::uuid);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_from DATE := th.lima_today() + 3;
  v_week JSONB := th.week(true, false);
BEGIN
  PERFORM th.raises(format('SELECT public.save_gym_business_hours(%L, %L)', th.lima_today() - 1, v_week),
    'business_hours:past_date', 'fecha pasada');
  PERFORM th.raises(format('SELECT public.save_gym_business_hours(NULL, %L)', v_week),
    'business_hours:past_date', 'sin fecha');
  PERFORM th.raises(format('SELECT public.save_gym_business_hours(%L, %L)', v_from, v_week - 6),
    'business_hours:invalid', 'faltan días');
  PERFORM th.raises(format('SELECT public.save_gym_business_hours(%L, %L)', v_from,
      (v_week - 6) || jsonb_build_array(v_week -> 1)),
    'business_hours:invalid', 'día repetido');
  PERFORM th.raises(format('SELECT public.save_gym_business_hours(%L, %L)', v_from,
      jsonb_set(v_week, '{1,opens_at}', '"21:00"')),
    'business_hours:invalid', 'apertura después del último inicio');
  PERFORM th.raises(format('SELECT public.save_gym_business_hours(%L, %L)', v_from,
      jsonb_set(v_week, '{1,opens_at}', '"06:15"')),
    'business_hours:invalid', 'horas que no van cada 30 minutos');
  PERFORM th.raises(format('SELECT public.save_gym_business_hours(%L, %L)', v_from,
      jsonb_set(v_week, '{1,opens_at}', '"seis"')),
    'business_hours:invalid', 'hora que no es hora');
  PERFORM th.raises(format('SELECT public.save_gym_business_hours(%L, %L)', v_from, '{}'),
    'business_hours:invalid', 'no es una lista');
  PERFORM th.eq(th.changes_count(), 0, 'nada quedó guardado');
  RAISE NOTICE 'ok: fechas pasadas y horarios inválidos';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Antes de guardar: cuántas reservas confirmadas quedan fuera del horario propuesto
-- ------------------------------------------------------------

BEGIN;
SELECT set_config('th.admin', th.make_user('diego2@test.local', 'Diego', true)::text, true);
DO $$
DECLARE
  v_from DATE := th.lima_today() + 7;
  v_sat DATE := th.on_or_after(th.lima_today() + 7, 6);
  v_mon DATE := th.on_or_after(th.lima_today() + 7, 1);
  v_client UUID;
  v_trainer UUID;
BEGIN
  INSERT INTO auth.users (email) VALUES ('cliente-horario@test.local') RETURNING id INTO v_client;
  INSERT INTO public.trainers (user_id, name, email)
  VALUES (current_setting('th.admin')::uuid, 'Diego', 'diego2@test.local') RETURNING id INTO v_trainer;
  -- Sábado 10:00 confirmada (queda fuera si el sábado cierra), sábado 11:00 cancelada,
  -- lunes 10:00 confirmada (sigue dentro) y un sábado anterior a la fecha (no cuenta)
  INSERT INTO public.bookings (client_id, trainer_id, trainer_name, date, time_slot, zone, status, starts_at)
  SELECT v_client, v_trainer, 'Diego', d, t, 'gym', s, (d + t::time) AT TIME ZONE 'America/Lima'
  FROM (VALUES
    (v_sat, '10:00', 'confirmed'),
    (v_sat, '11:00', 'cancelled'),
    (v_mon, '10:00', 'confirmed'),
    (th.on_or_after(th.lima_today() - 6, 6), '10:00', 'confirmed')
  ) AS r(d, t, s);
END $$;
SELECT th.act_as(current_setting('th.admin')::uuid);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_from DATE := th.lima_today() + 7;
BEGIN
  PERFORM th.eq(public.count_bookings_outside_business_hours(v_from, th.week(false, false)), 1,
    'una reserva del sábado queda fuera');
  PERFORM th.eq(public.count_bookings_outside_business_hours(v_from, th.week(true, false)), 0,
    'con el sábado abierto no queda ninguna');
  PERFORM th.eq(public.count_bookings_outside_business_hours(v_from,
      jsonb_set(th.week(true, false), '{1,opens_at}', '"11:00"')), 1,
    'el lunes 10:00 queda fuera si el lunes abre a las 11:00');
  -- Contar no guarda nada ni cancela reservas
  PERFORM th.eq(th.changes_count(), 0, 'contar no guarda');
  RAISE NOTICE 'ok: reservas que quedan fuera';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- La disponibilidad del entrenador se juzga con el horario de su fecha
-- ------------------------------------------------------------

BEGIN;
SELECT set_config('th.admin', th.make_user('admin-sched@test.local', 'Admin', true)::text, true);
SELECT th.act_as(current_setting('th.admin')::uuid);
SELECT public.save_gym_business_hours(th.lima_today() + 14, th.week(true, true));
DO $$
DECLARE
  v_trainer UUID;
  v_sunday_after DATE := th.on_or_after(th.lima_today() + 14, 0);
  v_sunday_before DATE := th.on_or_after(th.lima_today() + 7, 0);
BEGIN
  INSERT INTO public.trainers (user_id, name, email)
  VALUES (current_setting('th.admin')::uuid, 'Admin', 'admin-sched@test.local') RETURNING id INTO v_trainer;
  -- Desde la fecha nueva el domingo abre de 08:00 a 12:00
  INSERT INTO public.trainer_schedules (trainer_id, date, time_slot, is_available)
  VALUES (v_trainer, v_sunday_after, '09:00', true);
  -- Antes de esa fecha el domingo sigue cerrado
  PERFORM th.raises(
    format($q$ INSERT INTO public.trainer_schedules (trainer_id, date, time_slot, is_available)
               VALUES (%L, %L, '09:00', true) $q$, v_trainer, v_sunday_before),
    'outside_business_hours', 'domingo antes de la fecha');
  RAISE NOTICE 'ok: disponibilidad por fecha';
END $$;
ROLLBACK;
