-- ============================================================
-- Seguridad de funciones (QA #297, hito 3)
--
-- Prueba 20261230000000_security_hardening.sql: las funciones tienen su
-- search_path fijo, nadie ejecuta lo que solo debe disparar un trigger, la
-- app conserva las RPC que llama y las del servidor siguen cerradas a las
-- personas. Cada caso se deshace (ROLLBACK).
-- ============================================================

CREATE SCHEMA IF NOT EXISTS tsh;

CREATE OR REPLACE FUNCTION tsh.eq(p_actual ANYELEMENT, p_expected ANYELEMENT, p_what TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FALLA %: se esperaba %, se obtuvo %', p_what, p_expected, p_actual;
  END IF;
END $$;

-- Si la función tiene search_path fijo en su configuración
CREATE OR REPLACE FUNCTION tsh.has_search_path(p_function REGPROCEDURE) RETURNS BOOLEAN
LANGUAGE sql AS $$
  SELECT coalesce(
    (SELECT bool_or(c LIKE 'search_path=%') FROM unnest(proconfig) AS c),
    false)
  FROM pg_proc WHERE oid = p_function
$$;

CREATE OR REPLACE FUNCTION tsh.can_execute(p_role TEXT, p_function REGPROCEDURE) RETURNS BOOLEAN
LANGUAGE sql AS $$ SELECT has_function_privilege(p_role, p_function, 'EXECUTE') $$;

-- ------------------------------------------------------------
-- 1. search_path fijo en las funciones que lo tenían mutable
-- ------------------------------------------------------------
DO $$
DECLARE
  f REGPROCEDURE;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.consume_program_session(uuid)',
    'public.restore_program_session(uuid)',
    'public.get_my_role()',
    'public.guard_client_program_update()'
  ]::REGPROCEDURE[] LOOP
    PERFORM tsh.eq(tsh.has_search_path(f), true, 'search_path fijo en ' || f::text);
  END LOOP;
  RAISE NOTICE 'ok: search_path de las cuatro funciones';
END $$;

-- Regla general: ninguna función SECURITY DEFINER de public sin search_path
-- (un CREATE OR REPLACE futuro que lo olvide hará fallar esta prueba)
DO $$
DECLARE
  v_sin TEXT;
BEGIN
  SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.proname)
    INTO v_sin
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.prosecdef
     -- las funciones que trae una extensión no son nuestras
     AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
     AND NOT tsh.has_search_path(p.oid::regprocedure);
  PERFORM tsh.eq(coalesce(v_sin, ''), '', 'SECURITY DEFINER sin search_path');
  RAISE NOTICE 'ok: ninguna SECURITY DEFINER sin search_path';
END $$;

-- ------------------------------------------------------------
-- 2. Funciones de trigger: nadie las ejecuta como RPC
-- ------------------------------------------------------------
DO $$
DECLARE
  f REGPROCEDURE;
  r TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.handle_new_user()',
    'public.guard_client_program_update()',
    'public.guard_user_profile_role()'
  ]::REGPROCEDURE[] LOOP
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      PERFORM tsh.eq(tsh.can_execute(r, f), false, r || ' no ejecuta ' || f::text);
    END LOOP;
  END LOOP;
  RAISE NOTICE 'ok: funciones de trigger cerradas';
END $$;

-- get_my_role: la usan las políticas RLS de authenticated; anon no la necesita
DO $$
BEGIN
  PERFORM tsh.eq(tsh.can_execute('anon', 'public.get_my_role()'), false, 'anon no ejecuta get_my_role');
  PERFORM tsh.eq(tsh.can_execute('authenticated', 'public.get_my_role()'), true, 'authenticated ejecuta get_my_role');
  PERFORM tsh.eq(tsh.can_execute('service_role', 'public.get_my_role()'), true, 'service_role ejecuta get_my_role');
  RAISE NOTICE 'ok: permisos de get_my_role';
END $$;

-- ------------------------------------------------------------
-- 3. Inventario de RPC: la app conserva las suyas
-- ------------------------------------------------------------
-- Directas como authenticated (SupabaseDataService, SupabasePushSubscriptionRepository)
DO $$
DECLARE
  f REGPROCEDURE;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.freeze_program(uuid, date, integer, boolean, text)',
    'public.count_bookings_outside_business_hours(date, jsonb)',
    'public.gym_require_plan()',
    'public.gym_onboarding_guide_enabled()',
    'public.is_gym_admin()',
    'public.list_gym_business_hours_changes()',
    'public.save_gym_business_hours(date, jsonb)',
    'public.set_gym_require_plan(boolean)',
    'public.set_gym_onboarding_guide_enabled(boolean)',
    'public.save_push_subscription(text, text, text, text)',
    'public.delete_push_subscription(text)'
  ]::REGPROCEDURE[] LOOP
    PERFORM tsh.eq(tsh.can_execute('authenticated', f), true, 'authenticated ejecuta ' || f::text);
    PERFORM tsh.eq(tsh.can_execute('anon', f), false, 'anon no ejecuta ' || f::text);
  END LOOP;
  RAISE NOTICE 'ok: RPC directas de la app';
END $$;

-- Solo service_role (Edge Functions y backend); las personas no las llaman
DO $$
DECLARE
  f REGPROCEDURE;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.book_with_program(jsonb, boolean)',
    'public.cancel_booking_with_program(uuid, uuid)',
    'public.reschedule_booking_with_program(uuid, uuid, jsonb, boolean)',
    'public.claim_notice(uuid, uuid, text)',
    'public.finish_notice(uuid, uuid, text, text, integer, text)',
    'public.pending_client_notices(integer)',
    'public.pending_trainer_notices(integer)',
    'public.consume_program_session(uuid)',
    'public.restore_program_session(uuid)'
  ]::REGPROCEDURE[] LOOP
    PERFORM tsh.eq(tsh.can_execute('service_role', f), true, 'service_role ejecuta ' || f::text);
    PERFORM tsh.eq(tsh.can_execute('authenticated', f), false, 'authenticated no ejecuta ' || f::text);
    PERFORM tsh.eq(tsh.can_execute('anon', f), false, 'anon no ejecuta ' || f::text);
  END LOOP;
  RAISE NOTICE 'ok: RPC solo del servidor';
END $$;

-- ------------------------------------------------------------
-- 4. Los triggers siguen funcionando aunque nadie pueda ejecutar su función
--    El alta la hace en Supabase un rol sin privilegios especiales (no un
--    superusuario, que se saltaría los permisos), así que se prueba con uno.
-- ------------------------------------------------------------
BEGIN;
CREATE ROLE tsh_auth_admin NOLOGIN;
GRANT USAGE ON SCHEMA auth TO tsh_auth_admin;
GRANT INSERT, SELECT ON auth.users TO tsh_auth_admin;
SET LOCAL ROLE tsh_auth_admin;
DO $$
DECLARE
  v_user UUID;
BEGIN
  INSERT INTO auth.users (email) VALUES ('alta-trigger@test.local') RETURNING id INTO v_user;
  RESET ROLE;
  PERFORM tsh.eq(
    (SELECT role FROM public.user_profiles WHERE id = v_user), 'client',
    'el alta sigue creando el perfil (handle_new_user) con un rol sin privilegios');
  RAISE NOTICE 'ok: el trigger de alta sigue vivo';
END $$;
ROLLBACK;
