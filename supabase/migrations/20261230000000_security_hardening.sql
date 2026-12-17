-- ============================================================
-- Seguridad de funciones (QA #297, hito 3)
--
-- El linter de Supabase marcó funciones con search_path mutable y funciones
-- SECURITY DEFINER ejecutables por cuentas que no las necesitan. Esta migración
-- solo cambia configuración y permisos: no toca datos ni el cuerpo de ninguna
-- función. Es idempotente.
-- ============================================================

-- 1. search_path fijo (mismo valor que el resto de funciones del repo)
ALTER FUNCTION public.consume_program_session(UUID) SET search_path = pg_catalog, public;
ALTER FUNCTION public.restore_program_session(UUID) SET search_path = pg_catalog, public;
ALTER FUNCTION public.get_my_role() SET search_path = pg_catalog, public;
ALTER FUNCTION public.guard_client_program_update() SET search_path = pg_catalog, public;

-- 2. get_my_role: la usan las políticas RLS de las cuentas con sesión (TO authenticated).
--    Hoy la ejecutan todos por el permiso por defecto de PUBLIC; se deja a quienes la usan.
REVOKE ALL ON FUNCTION public.get_my_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_role() TO authenticated, service_role;

-- 3. Funciones de trigger: el permiso de ejecución se comprueba al crear el trigger,
--    no al dispararlo, así que nadie necesita ejecutarlas como RPC.
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_client_program_update() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_user_profile_role() FROM PUBLIC, anon, authenticated;
