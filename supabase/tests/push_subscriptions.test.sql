-- ============================================================
-- Suscripciones de avisos push (PRD avisos-reservas, hito 1)
--
-- Prueba 20261226000000_push_subscriptions.sql: una fila por celular,
-- guardada y borrada solo con las funciones y solo por su dueño; el mismo
-- celular pasa a quien inició sesión en él. Cada caso se deshace (ROLLBACK).
-- ============================================================

CREATE SCHEMA IF NOT EXISTS tp;

CREATE OR REPLACE FUNCTION tp.eq(p_actual ANYELEMENT, p_expected ANYELEMENT, p_what TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FALLA %: se esperaba %, se obtuvo %', p_what, p_expected, p_actual;
  END IF;
END $$;

-- Ejecuta p_sql y exige el error P0001 con ese mensaje
CREATE OR REPLACE FUNCTION tp.raises(p_sql TEXT, p_message TEXT, p_what TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
  v_message TEXT;
  v_state TEXT;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT, v_state = RETURNED_SQLSTATE;
    PERFORM tp.eq(v_message, p_message, p_what || ' (mensaje)');
    PERFORM tp.eq(v_state, 'P0001', p_what || ' (código)');
    RETURN;
  END;
  RAISE EXCEPTION 'FALLA %: se esperaba el error %, no falló', p_what, p_message;
END $$;

CREATE OR REPLACE FUNCTION tp.make_user(p_email TEXT) RETURNS UUID
LANGUAGE sql AS $$ INSERT INTO auth.users (email) VALUES (p_email) RETURNING id $$;

CREATE OR REPLACE FUNCTION tp.act_as(p_user UUID) RETURNS VOID
LANGUAGE sql AS $$ SELECT set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), true) $$;

-- La tabla no es legible para authenticated: la prueba la lee como dueño
CREATE OR REPLACE FUNCTION tp.owner_of(p_endpoint TEXT) RETURNS UUID
LANGUAGE sql SECURITY DEFINER AS $$ SELECT user_id FROM public.push_subscriptions WHERE endpoint = p_endpoint $$;

CREATE OR REPLACE FUNCTION tp.count_for(p_user UUID) RETURNS INT
LANGUAGE sql SECURITY DEFINER AS $$ SELECT count(*)::int FROM public.push_subscriptions WHERE user_id = p_user $$;

CREATE OR REPLACE FUNCTION tp.keys_of(p_endpoint TEXT) RETURNS TEXT
LANGUAGE sql SECURITY DEFINER AS $$
  SELECT p256dh || '/' || auth || '/' || coalesce(user_agent, '') || '/' || (disabled_at IS NULL)::text
  FROM public.push_subscriptions WHERE endpoint = p_endpoint
$$;

GRANT USAGE ON SCHEMA tp TO authenticated, anon;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tp TO authenticated, anon;

-- ------------------------------------------------------------
-- Permisos: nadie lee ni escribe la tabla directo
-- ------------------------------------------------------------

DO $$
DECLARE
  r TEXT;
  p TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    FOREACH p IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
      PERFORM tp.eq(has_table_privilege(r, 'public.push_subscriptions', p), false, r || ' sin ' || p);
    END LOOP;
  END LOOP;
  PERFORM tp.eq(
    (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.push_subscriptions'::regclass), true,
    'RLS en push_subscriptions');
  PERFORM tp.eq(
    has_function_privilege('anon', 'public.save_push_subscription(text, text, text, text)', 'EXECUTE'), false,
    'anon no guarda suscripciones');
  PERFORM tp.eq(
    has_function_privilege('authenticated', 'public.save_push_subscription(text, text, text, text)', 'EXECUTE'), true,
    'authenticated guarda su suscripción');
  PERFORM tp.eq(
    has_function_privilege('anon', 'public.delete_push_subscription(text)', 'EXECUTE'), false,
    'anon no borra suscripciones');
  PERFORM tp.eq(
    has_function_privilege('authenticated', 'public.delete_push_subscription(text)', 'EXECUTE'), true,
    'authenticated borra su suscripción');
  RAISE NOTICE 'ok: permisos';
END $$;

-- ------------------------------------------------------------
-- Guardar: alta, actualización del mismo celular y celular que cambia de cuenta
-- ------------------------------------------------------------

BEGIN;
SELECT set_config('tp.ana', tp.make_user('ana@test.local')::text, true);
SELECT set_config('tp.beto', tp.make_user('beto@test.local')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_ana UUID := current_setting('tp.ana')::uuid;
  v_beto UUID := current_setting('tp.beto')::uuid;
BEGIN
  PERFORM tp.act_as(v_ana);
  PERFORM public.save_push_subscription('https://push.example/ana-1', 'clave-1', 'auth-1', 'iPhone');
  PERFORM tp.eq(tp.owner_of('https://push.example/ana-1'), v_ana, 'el celular queda a nombre de Ana');
  PERFORM tp.eq(tp.keys_of('https://push.example/ana-1'), 'clave-1/auth-1/iPhone/true', 'claves guardadas y activa');

  PERFORM public.save_push_subscription('https://push.example/ana-2', 'clave-2', 'auth-2', NULL);
  PERFORM tp.eq(tp.count_for(v_ana), 2, 'Ana tiene dos celulares');

  -- El mismo celular renueva sus claves: no se duplica
  PERFORM public.save_push_subscription('https://push.example/ana-1', 'clave-1b', 'auth-1b', 'iPhone');
  PERFORM tp.eq(tp.count_for(v_ana), 2, 'renovar no duplica');
  PERFORM tp.eq(tp.keys_of('https://push.example/ana-1'), 'clave-1b/auth-1b/iPhone/true', 'claves renovadas');

  -- Beto inicia sesión en el celular de Ana: el celular pasa a Beto
  PERFORM tp.act_as(v_beto);
  PERFORM public.save_push_subscription('https://push.example/ana-1', 'clave-1c', 'auth-1c', 'iPhone');
  PERFORM tp.eq(tp.owner_of('https://push.example/ana-1'), v_beto, 'el celular pasa a Beto');
  PERFORM tp.eq(tp.count_for(v_ana), 1, 'Ana deja de tener ese celular');
  RAISE NOTICE 'ok: guardar';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Datos inválidos y sesión requerida
-- ------------------------------------------------------------

BEGIN;
SELECT set_config('tp.ana', tp.make_user('ana@test.local')::text, true);
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  PERFORM tp.act_as(NULL);
  PERFORM tp.raises(
    $q$SELECT public.save_push_subscription('https://push.example/x', 'k', 'a', NULL)$q$,
    'push:not_authenticated', 'guardar sin sesión');

  PERFORM tp.act_as(current_setting('tp.ana')::uuid);
  PERFORM tp.raises(
    $q$SELECT public.save_push_subscription('http://push.example/x', 'k', 'a', NULL)$q$,
    'push:invalid', 'el endpoint debe ser https');
  PERFORM tp.raises(
    $q$SELECT public.save_push_subscription('https://push.example/x', '', 'a', NULL)$q$,
    'push:invalid', 'clave vacía');
  PERFORM tp.raises(
    $q$SELECT public.save_push_subscription('https://push.example/x', 'k', NULL, NULL)$q$,
    'push:invalid', 'auth vacío');
  PERFORM tp.raises(
    format('SELECT public.save_push_subscription(%L, %L, %L, NULL)', 'https://push.example/' || repeat('x', 2100), 'k', 'a'),
    'push:invalid', 'endpoint demasiado largo');
  RAISE NOTICE 'ok: datos inválidos';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Borrar: solo el propio celular
-- ------------------------------------------------------------

BEGIN;
SELECT set_config('tp.ana', tp.make_user('ana@test.local')::text, true);
SELECT set_config('tp.beto', tp.make_user('beto@test.local')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_ana UUID := current_setting('tp.ana')::uuid;
  v_beto UUID := current_setting('tp.beto')::uuid;
BEGIN
  PERFORM tp.act_as(v_ana);
  PERFORM public.save_push_subscription('https://push.example/ana-1', 'k', 'a', NULL);

  PERFORM tp.act_as(v_beto);
  PERFORM tp.eq(public.delete_push_subscription('https://push.example/ana-1'), false, 'Beto no borra el celular de Ana');
  PERFORM tp.eq(tp.count_for(v_ana), 1, 'el celular de Ana sigue');

  PERFORM tp.act_as(v_ana);
  PERFORM tp.eq(public.delete_push_subscription('https://push.example/ana-1'), true, 'Ana borra su celular');
  PERFORM tp.eq(tp.count_for(v_ana), 0, 'Ana sin celulares');
  PERFORM tp.eq(public.delete_push_subscription('https://push.example/ana-1'), false, 'borrar dos veces no falla');
  RAISE NOTICE 'ok: borrar';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Borrar el usuario borra sus celulares
-- ------------------------------------------------------------

BEGIN;
DO $$
DECLARE
  v_ana UUID := tp.make_user('ana@test.local');
BEGIN
  PERFORM tp.act_as(v_ana);
  PERFORM public.save_push_subscription('https://push.example/ana-1', 'k', 'a', NULL);
  DELETE FROM auth.users WHERE id = v_ana;
  PERFORM tp.eq(tp.count_for(v_ana), 0, 'sin celulares huérfanos');
  RAISE NOTICE 'ok: borrado en cascada';
END $$;
ROLLBACK;
