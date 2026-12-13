-- ============================================================
-- Rol del perfil: una persona con sesión no puede darse el rol de entrenador
--
-- Antes, la política "own update" de user_profiles dejaba que cualquier
-- cuenta cambiara su propia columna role, y el alta tomaba el rol de los datos
-- que manda quien se registra. Ahora el rol solo sale de la lista de
-- entrenadores (trainers) o lo cambia el backend. Cada caso se deshace (ROLLBACK).
-- ============================================================

CREATE SCHEMA IF NOT EXISTS tur;

CREATE OR REPLACE FUNCTION tur.eq(p_actual ANYELEMENT, p_expected ANYELEMENT, p_what TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FALLA %: se esperaba %, se obtuvo %', p_what, p_expected, p_actual;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION tur.raises(p_sql TEXT, p_message TEXT, p_what TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
  v_message TEXT;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    PERFORM tur.eq(v_message, p_message, p_what || ' (mensaje)');
    RETURN;
  END;
  RAISE EXCEPTION 'FALLA %: se esperaba un error', p_what;
END $$;

-- Sesión de la cuenta p_user con su correo, como la que arma Supabase
CREATE OR REPLACE FUNCTION tur.act_as(p_user UUID, p_email TEXT) RETURNS VOID
LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), true),
         set_config('request.jwt.claims',
                    json_build_object('sub', p_user, 'email', p_email, 'role', 'authenticated')::text, true)
$$;

-- Alta como la hace Supabase: fila en auth.users con los datos que manda la persona
CREATE OR REPLACE FUNCTION tur.sign_up(p_email TEXT, p_meta JSONB DEFAULT '{}') RETURNS UUID
LANGUAGE sql AS $$
  INSERT INTO auth.users (email, raw_user_meta_data) VALUES (p_email, p_meta) RETURNING id
$$;

CREATE OR REPLACE FUNCTION tur.role_of(p_user UUID) RETURNS TEXT
LANGUAGE sql SECURITY DEFINER AS $$ SELECT role FROM public.user_profiles WHERE id = p_user $$;

CREATE OR REPLACE FUNCTION tur.add_trainer(p_email TEXT, p_active BOOLEAN DEFAULT true) RETURNS VOID
LANGUAGE sql AS $$
  INSERT INTO auth.users (email) VALUES ('cuenta-' || p_email);
  INSERT INTO public.trainers (user_id, name, email, is_active)
  VALUES ((SELECT id FROM auth.users WHERE email = 'cuenta-' || p_email), 'Entrenador', p_email, p_active)
$$;

-- Permisos que Supabase da por defecto a las cuentas con sesión
CREATE OR REPLACE FUNCTION tur.grant_defaults() RETURNS VOID
LANGUAGE sql AS $$
  GRANT USAGE ON SCHEMA auth, tur TO authenticated;
  GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tur TO authenticated;
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_profiles TO authenticated;
  GRANT SELECT ON public.trainers TO authenticated;
$$;

-- ------------------------------------------------------------
-- 1. Alta: los datos del registro no dan el rol de entrenador
-- ------------------------------------------------------------
BEGIN;
DO $$
DECLARE
  v_intruso UUID;
  v_diego UUID;
  v_antiguo UUID;
BEGIN
  PERFORM tur.add_trainer('diego@nivel.gym');
  PERFORM tur.add_trainer('antiguo@nivel.gym', false);

  v_intruso := tur.sign_up('intruso@test.local', '{"role":"trainer","full_name":"Intruso"}');
  PERFORM tur.eq(tur.role_of(v_intruso), 'client', 'registrarse pidiendo rol de entrenador da cliente');

  v_diego := tur.sign_up('diego@nivel.gym', '{"full_name":"Diego"}');
  PERFORM tur.eq(tur.role_of(v_diego), 'trainer', 'el correo de un entrenador activo da entrenador');

  v_antiguo := tur.sign_up('antiguo@nivel.gym', '{"role":"trainer"}');
  PERFORM tur.eq(tur.role_of(v_antiguo), 'client', 'un entrenador inactivo no da el rol');
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- 2. Con sesión: nadie cambia su propio rol; el resto de su perfil sí
-- ------------------------------------------------------------
BEGIN;
SELECT tur.grant_defaults();
SELECT set_config('tur.ana', tur.sign_up('ana@test.local')::text, true);
SELECT set_config('tur.diego', tur.sign_up('diego2@test.local')::text, true);
UPDATE public.user_profiles SET role = 'trainer' WHERE id = current_setting('tur.diego')::uuid;
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_ana UUID := current_setting('tur.ana')::uuid;
  v_diego UUID := current_setting('tur.diego')::uuid;
BEGIN
  PERFORM tur.act_as(v_ana, 'ana@test.local');
  PERFORM tur.raises(
    format($q$UPDATE public.user_profiles SET role = 'trainer' WHERE id = %L$q$, v_ana),
    'perfil: no puedes cambiar tu rol', 'el cliente se cambia a entrenador');
  PERFORM tur.eq(tur.role_of(v_ana), 'client', 'el cliente sigue siendo cliente');

  UPDATE public.user_profiles SET full_name = 'Ana Pérez', phone = '999' WHERE id = v_ana;
  PERFORM tur.eq((SELECT full_name FROM public.user_profiles WHERE id = v_ana), 'Ana Pérez',
                 'el cliente cambia su nombre');

  -- Como hace la app al guardar el perfil: manda el mismo rol
  UPDATE public.user_profiles SET role = 'client', email = 'ana@test.local' WHERE id = v_ana;
  PERFORM tur.eq(tur.role_of(v_ana), 'client', 'guardar con el mismo rol funciona');

  PERFORM tur.act_as(v_diego, 'diego2@test.local');
  PERFORM tur.raises(
    format($q$UPDATE public.user_profiles SET role = 'client' WHERE id = %L$q$, v_diego),
    'perfil: no puedes cambiar tu rol', 'el entrenador se cambia a cliente');
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- 3. Con sesión y sin perfil (primer ingreso con Google): el rol lo decide
--    la lista de entrenadores, no lo que manda la app
-- ------------------------------------------------------------
BEGIN;
SELECT tur.grant_defaults();
SELECT tur.add_trainer('jp@nivel.gym');
SELECT set_config('tur.beto', tur.sign_up('beto@test.local')::text, true);
SELECT set_config('tur.jp', tur.sign_up('jp@nivel.gym')::text, true);
DELETE FROM public.user_profiles
WHERE id IN (current_setting('tur.beto')::uuid, current_setting('tur.jp')::uuid);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_beto UUID := current_setting('tur.beto')::uuid;
  v_jp UUID := current_setting('tur.jp')::uuid;
BEGIN
  PERFORM tur.act_as(v_beto, 'beto@test.local');
  INSERT INTO public.user_profiles (id, role, email) VALUES (v_beto, 'trainer', 'beto@test.local');
  PERFORM tur.eq(tur.role_of(v_beto), 'client', 'crear el perfil pidiendo entrenador da cliente');

  PERFORM tur.act_as(v_jp, 'jp@nivel.gym');
  INSERT INTO public.user_profiles (id, role, email) VALUES (v_jp, 'client', 'jp@nivel.gym');
  PERFORM tur.eq(tur.role_of(v_jp), 'trainer', 'el entrenador activo queda como entrenador');
END $$;
ROLLBACK;

-- ------------------------------------------------------------
-- 4. El backend (dueño de la base o service_role) sí puede cambiar el rol
-- ------------------------------------------------------------
BEGIN;
DO $$
DECLARE
  v_eva UUID := tur.sign_up('eva@test.local');
BEGIN
  UPDATE public.user_profiles SET role = 'trainer' WHERE id = v_eva;
  PERFORM tur.eq(tur.role_of(v_eva), 'trainer', 'el backend cambia el rol');
END $$;
ROLLBACK;
