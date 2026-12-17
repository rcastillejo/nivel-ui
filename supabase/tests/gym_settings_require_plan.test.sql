-- ============================================================
-- Exigir plan para reservar, desde la app (PRD planes-entrenamiento, hito 12)
--
-- Prueba 20261224000000_gym_settings_require_plan.sql: el ajuste nace apagado,
-- cualquier usuario autenticado lo lee, solo un administrador del gimnasio lo
-- cambia y cada cambio queda en el historial. Cada caso se deshace (ROLLBACK).
-- ============================================================

CREATE SCHEMA IF NOT EXISTS ts;

CREATE OR REPLACE FUNCTION ts.eq(p_actual ANYELEMENT, p_expected ANYELEMENT, p_what TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FALLA %: se esperaba %, se obtuvo %', p_what, p_expected, p_actual;
  END IF;
END $$;

-- Ejecuta p_sql y exige el error P0001 con ese mensaje
CREATE OR REPLACE FUNCTION ts.raises(p_sql TEXT, p_message TEXT, p_what TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
  v_message TEXT;
  v_state TEXT;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT, v_state = RETURNED_SQLSTATE;
    PERFORM ts.eq(v_message, p_message, p_what || ' (mensaje)');
    PERFORM ts.eq(v_state, 'P0001', p_what || ' (código)');
    RETURN;
  END;
  RAISE EXCEPTION 'FALLA %: se esperaba el error %, no falló', p_what, p_message;
END $$;

-- Usuario con perfil; p_admin le da el permiso de administrador del gimnasio
CREATE OR REPLACE FUNCTION ts.make_user(p_email TEXT, p_admin BOOLEAN) RETURNS UUID
LANGUAGE plpgsql AS $$
DECLARE
  v_user UUID;
BEGIN
  INSERT INTO auth.users (email) VALUES (p_email) RETURNING id INTO v_user;
  IF p_admin THEN
    INSERT INTO public.gym_admins (user_id) VALUES (v_user);
  END IF;
  RETURN v_user;
END $$;

CREATE OR REPLACE FUNCTION ts.act_as(p_user UUID) RETURNS VOID
LANGUAGE sql AS $$ SELECT set_config('request.jwt.claim.sub', p_user::text, true) $$;

-- Lecturas como dueño (authenticated no lee estas tablas)
CREATE OR REPLACE FUNCTION ts.changes() RETURNS TABLE (enabled BOOLEAN, changed_by UUID)
LANGUAGE sql SECURITY DEFINER AS $$
  SELECT require_plan, changed_by FROM public.gym_settings_changes ORDER BY changed_at, id
$$;
CREATE OR REPLACE FUNCTION ts.updated_by() RETURNS UUID
LANGUAGE sql SECURITY DEFINER AS $$ SELECT updated_by FROM public.gym_settings $$;

GRANT USAGE ON SCHEMA ts TO authenticated, anon;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA ts TO authenticated, anon;

-- ------------------------------------------------------------
-- Nace apagado, con una sola fila y sin historial
-- ------------------------------------------------------------

DO $$
BEGIN
  PERFORM ts.eq((SELECT count(*)::int FROM public.gym_settings), 1, 'una sola fila de ajustes');
  PERFORM ts.eq((SELECT require_plan FROM public.gym_settings), false, 'exigir plan nace apagado');
  PERFORM ts.eq(public.gym_require_plan(), false, 'la lectura dice apagado');
  PERFORM ts.eq((SELECT count(*)::int FROM public.gym_settings_changes), 0, 'sin cambios registrados');
  RAISE NOTICE 'ok: nace apagado';
END $$;

-- ------------------------------------------------------------
-- Permisos: nadie escribe las tablas directo; anon no lee ni cambia
-- ------------------------------------------------------------

DO $$
DECLARE
  r TEXT;
  t TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    FOREACH t IN ARRAY ARRAY['public.gym_settings', 'public.gym_settings_changes'] LOOP
      PERFORM ts.eq(has_table_privilege(r, t, 'SELECT'), false, r || ' no lee ' || t);
      PERFORM ts.eq(has_table_privilege(r, t, 'INSERT'), false, r || ' no inserta en ' || t);
      PERFORM ts.eq(has_table_privilege(r, t, 'UPDATE'), false, r || ' no actualiza ' || t);
      PERFORM ts.eq(has_table_privilege(r, t, 'DELETE'), false, r || ' no borra ' || t);
    END LOOP;
  END LOOP;
  PERFORM ts.eq(has_function_privilege('anon', 'public.gym_require_plan()', 'EXECUTE'), false,
    'anon no lee el ajuste');
  PERFORM ts.eq(has_function_privilege('authenticated', 'public.gym_require_plan()', 'EXECUTE'), true,
    'authenticated lee el ajuste');
  PERFORM ts.eq(has_function_privilege('service_role', 'public.gym_require_plan()', 'EXECUTE'), true,
    'la función de reservas lee el ajuste');
  PERFORM ts.eq(has_function_privilege('anon', 'public.set_gym_require_plan(boolean)', 'EXECUTE'), false,
    'anon no cambia el ajuste');
  PERFORM ts.eq(has_function_privilege('authenticated', 'public.set_gym_require_plan(boolean)', 'EXECUTE'), true,
    'authenticated llama a cambiar (la función revisa el permiso)');
  PERFORM ts.eq((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.gym_settings'::regclass), true,
    'RLS en gym_settings');
  PERFORM ts.eq((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.gym_settings_changes'::regclass), true,
    'RLS en el historial');
  RAISE NOTICE 'ok: permisos';
END $$;

-- La fila es única: no se puede agregar otra
DO $$
BEGIN
  BEGIN
    INSERT INTO public.gym_settings (id, require_plan) VALUES (false, true);
    RAISE EXCEPTION 'FALLA: se pudo agregar una segunda fila de ajustes';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
  RAISE NOTICE 'ok: una sola fila';
END $$;

-- ------------------------------------------------------------
-- Quien no es administrador lee, pero no cambia
-- ------------------------------------------------------------

BEGIN;
SELECT set_config('ts.user', ts.make_user('coach@test.local', false)::text, true);
SELECT ts.act_as(current_setting('ts.user')::uuid);
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  PERFORM ts.eq(public.gym_require_plan(), false, 'el entrenador lee el ajuste');
  PERFORM ts.raises('SELECT public.set_gym_require_plan(true)', 'gym_settings:not_admin', 'no administrador');
  PERFORM ts.eq(public.gym_require_plan(), false, 'sigue apagado');
  PERFORM ts.eq((SELECT count(*)::int FROM ts.changes()), 0, 'nada en el historial');
  RAISE NOTICE 'ok: no administrador';
END $$;
ROLLBACK;

-- Sin sesión tampoco
BEGIN;
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  PERFORM ts.raises('SELECT public.set_gym_require_plan(true)', 'gym_settings:not_admin', 'sin sesión');
  RAISE NOTICE 'ok: sin sesión';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- El administrador enciende y apaga; cada cambio queda registrado
-- ------------------------------------------------------------

BEGIN;
SELECT set_config('ts.admin', ts.make_user('admin@test.local', true)::text, true);
SELECT ts.act_as(current_setting('ts.admin')::uuid);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_admin UUID := current_setting('ts.admin')::uuid;
BEGIN
  PERFORM ts.eq(public.set_gym_require_plan(true), true, 'encender devuelve el valor guardado');
  PERFORM ts.eq(public.gym_require_plan(), true, 'queda encendido');
  PERFORM ts.eq(ts.updated_by(), v_admin, 'guarda quién lo cambió');

  PERFORM ts.eq(public.set_gym_require_plan(false), false, 'apagar devuelve el valor guardado');
  PERFORM ts.eq(public.gym_require_plan(), false, 'queda apagado');

  PERFORM ts.eq((SELECT count(*)::int FROM ts.changes()), 2, 'dos cambios en el historial');
  PERFORM ts.eq((SELECT bool_and(changed_by = v_admin) FROM ts.changes()), true, 'historial: quién');
  PERFORM ts.raises('SELECT public.set_gym_require_plan(NULL)', 'gym_settings:invalid', 'valor vacío');
  RAISE NOTICE 'ok: el administrador cambia el ajuste';
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- Guía de primeros pasos (20270101000000_gym_settings_onboarding_guide.sql):
-- nace apagada, todos la leen y solo un administrador la cambia
-- ------------------------------------------------------------

DO $$
BEGIN
  PERFORM ts.eq((SELECT onboarding_guide_enabled FROM public.gym_settings), false, 'la guía nace apagada');
  PERFORM ts.eq(public.gym_onboarding_guide_enabled(), false, 'la lectura de la guía dice apagada');
  PERFORM ts.eq(has_function_privilege('anon', 'public.gym_onboarding_guide_enabled()', 'EXECUTE'), false,
    'anon no lee la guía');
  PERFORM ts.eq(has_function_privilege('authenticated', 'public.gym_onboarding_guide_enabled()', 'EXECUTE'), true,
    'authenticated lee la guía');
  PERFORM ts.eq(has_function_privilege('anon', 'public.set_gym_onboarding_guide_enabled(boolean)', 'EXECUTE'), false,
    'anon no cambia la guía');
  RAISE NOTICE 'ok: la guía nace apagada';
END $$;

BEGIN;
SELECT set_config('ts.user', ts.make_user('coach-guia@test.local', false)::text, true);
SELECT ts.act_as(current_setting('ts.user')::uuid);
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  PERFORM ts.eq(public.gym_onboarding_guide_enabled(), false, 'el entrenador lee la guía');
  PERFORM ts.raises('SELECT public.set_gym_onboarding_guide_enabled(true)', 'gym_settings:not_admin',
    'no administrador no enciende la guía');
  PERFORM ts.eq(public.gym_onboarding_guide_enabled(), false, 'la guía sigue apagada');
  RAISE NOTICE 'ok: no administrador y la guía';
END $$;
ROLLBACK;

BEGIN;
SELECT set_config('ts.admin', ts.make_user('admin-guia@test.local', true)::text, true);
SELECT ts.act_as(current_setting('ts.admin')::uuid);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_admin UUID := current_setting('ts.admin')::uuid;
BEGIN
  PERFORM ts.eq(public.set_gym_onboarding_guide_enabled(true), true, 'encender la guía devuelve el valor');
  PERFORM ts.eq(public.gym_onboarding_guide_enabled(), true, 'la guía queda encendida');
  PERFORM ts.eq(ts.updated_by(), v_admin, 'guarda quién cambió la guía');
  -- No toca el otro ajuste
  PERFORM ts.eq(public.gym_require_plan(), false, 'exigir plan no cambia');
  PERFORM ts.eq(public.set_gym_onboarding_guide_enabled(false), false, 'apagar la guía devuelve el valor');
  PERFORM ts.raises('SELECT public.set_gym_onboarding_guide_enabled(NULL)', 'gym_settings:invalid',
    'valor vacío en la guía');
  RAISE NOTICE 'ok: el administrador cambia la guía';
END $$;
ROLLBACK;
