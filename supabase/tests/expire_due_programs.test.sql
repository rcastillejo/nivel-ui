-- ============================================================
-- Planes vencidos y avisos omitidos (QA #297, hito 4)
--
-- Prueba 20261231000000_expire_due_programs_and_skipped_notices.sql:
--  1. el backfill venció el plan vigente con fin pasado y dejó el que sigue en fecha
--     (filas sembradas en supabase/tests/before/);
--  2. expire_due_programs() vence solo planes 'active' con fin anterior a hoy;
--  3. la función solo la ejecuta el servidor;
--  4. un aviso sin celulares se cierra como 'skipped'.
-- Cada caso se deshace (ROLLBACK), salvo el chequeo del backfill que solo lee.
-- ============================================================

SET request.jwt.claims TO '{"role": "service_role"}';

CREATE SCHEMA IF NOT EXISTS tq4;

CREATE OR REPLACE FUNCTION tq4.eq(p_actual ANYELEMENT, p_expected ANYELEMENT, p_what TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FALLA %: se esperaba %, se obtuvo %', p_what, p_expected, p_actual;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION tq4.today() RETURNS DATE
LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'America/Lima')::date $$;

CREATE OR REPLACE FUNCTION tq4.plan(p_start DATE, p_end DATE, p_status TEXT) RETURNS UUID
LANGUAGE plpgsql AS $$
DECLARE
  v_user UUID;
  v_client UUID;
  v_trainer UUID;
  v_id UUID;
BEGIN
  INSERT INTO auth.users DEFAULT VALUES RETURNING id INTO v_user;
  INSERT INTO auth.users DEFAULT VALUES RETURNING id INTO v_client;
  INSERT INTO public.trainers (user_id, name, email)
  VALUES (v_user, 'Test', 'tq4-' || v_user || '@test.local')
  RETURNING id INTO v_trainer;
  INSERT INTO public.programs (name, trainer_id, client_ids, start_date, end_date,
                               total_sessions, used_sessions, status)
  VALUES ('tq4', v_trainer, jsonb_build_array(v_client::text), p_start, p_end, 12, 0, p_status)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION tq4.status_of(p_id UUID) RETURNS TEXT
LANGUAGE sql AS $$ SELECT status FROM public.programs WHERE id = p_id $$;

-- 1. Backfill de la migración sobre las filas previas
DO $$
BEGIN
  PERFORM tq4.eq(
    (SELECT status FROM public.programs WHERE name = 'qa4-vencido'), 'expired',
    'el plan vencido quedó vencido tras la migración');
  PERFORM tq4.eq(
    (SELECT status FROM public.programs WHERE name = 'qa4-vigente'), 'active',
    'el plan en fecha sigue vigente');
  PERFORM tq4.eq(
    (SELECT count(*)::int FROM public.programs
      WHERE status = 'active' AND end_date < tq4.today()), 0,
    'no quedan planes vigentes con fin pasado');
  RAISE NOTICE 'ok: backfill de planes vencidos';
END $$;

-- 2. La función vence solo lo vencido
BEGIN;
DO $$
DECLARE
  v_past    UUID := tq4.plan(tq4.today() - 40, tq4.today() - 1, 'active');
  v_today   UUID := tq4.plan(tq4.today() - 10, tq4.today(), 'active');
  v_future  UUID := tq4.plan(tq4.today() - 10, tq4.today() + 20, 'active');
  v_frozen  UUID := tq4.plan(tq4.today() - 40, tq4.today() - 1, 'frozen');
  v_pending UUID := tq4.plan(NULL, NULL, 'pending');
  v_count   INTEGER;
BEGIN
  v_count := public.expire_due_programs();
  PERFORM tq4.eq(tq4.status_of(v_past), 'expired', 'fin de ayer: vence');
  PERFORM tq4.eq(tq4.status_of(v_today), 'active', 'fin hoy: sigue vigente');
  PERFORM tq4.eq(tq4.status_of(v_future), 'active', 'fin futuro: sigue vigente');
  PERFORM tq4.eq(tq4.status_of(v_frozen), 'frozen', 'congelado: no se toca');
  PERFORM tq4.eq(tq4.status_of(v_pending), 'pending', 'pendiente: no se toca');
  PERFORM tq4.eq(v_count >= 1, true, 'devuelve cuántos venció');

  PERFORM tq4.eq(public.expire_due_programs(), 0, 'una segunda corrida no cambia nada');
  PERFORM tq4.eq(public.expire_due_programs(tq4.today() + 1), 1, 'con otra fecha vence el que acaba hoy');
  PERFORM tq4.eq(tq4.status_of(v_today), 'expired', 'el que acababa hoy vence al día siguiente');
  RAISE NOTICE 'ok: expire_due_programs';
END $$;
ROLLBACK;

-- 3. Permisos
DO $$
BEGIN
  PERFORM tq4.eq(has_function_privilege('anon', 'public.expire_due_programs(date)', 'EXECUTE'), false, 'anon no ejecuta');
  PERFORM tq4.eq(has_function_privilege('authenticated', 'public.expire_due_programs(date)', 'EXECUTE'), false, 'authenticated no ejecuta');
  PERFORM tq4.eq(has_function_privilege('service_role', 'public.expire_due_programs(date)', 'EXECUTE'), true, 'service_role ejecuta');
  PERFORM tq4.eq(
    coalesce((SELECT bool_or(c LIKE 'search_path=%') FROM unnest(proconfig) AS c), false), true,
    'search_path fijo')
  FROM pg_proc WHERE oid = 'public.expire_due_programs(date)'::regprocedure;
  RAISE NOTICE 'ok: permisos de expire_due_programs';
END $$;

-- 4. Un aviso sin celulares se cierra como 'skipped'
BEGIN;
SET LOCAL session_replication_role = replica;
DO $$
DECLARE
  v_event UUID := gen_random_uuid();
  v_user  UUID := gen_random_uuid();
BEGIN
  INSERT INTO public.notification_log (event_id, recipient_id, channel) VALUES (v_event, v_user, 'push');
  PERFORM public.finish_notice(v_event, v_user, 'push', 'skipped', 0, 'sin_celulares');
  PERFORM tq4.eq(
    (SELECT status || '/' || devices || '/' || detail FROM public.notification_log
      WHERE event_id = v_event AND recipient_id = v_user),
    'skipped/0/sin_celulares', 'queda omitido');

  -- Lo cerrado no se reescribe, y un estado inválido sigue rechazado
  PERFORM public.finish_notice(v_event, v_user, 'push', 'failed', 0, 'tarde');
  PERFORM tq4.eq(
    (SELECT status FROM public.notification_log WHERE event_id = v_event AND recipient_id = v_user),
    'skipped', 'no se reescribe');
  BEGIN
    PERFORM public.finish_notice(v_event, v_user, 'push', 'sending', 0, NULL);
    RAISE EXCEPTION 'FALLA: sending debía rechazarse';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'notice:invalid' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'ok: avisos omitidos';
END $$;
ROLLBACK;

-- 5. El trigger de protección sigue frenando a un cliente con sesión, pero deja pasar
--    las actualizaciones sin sesión (migraciones, pg_cron, servidor)
BEGIN;
DO $$
DECLARE
  v_client UUID;
  v_plan   UUID;
BEGIN
  v_plan := tq4.plan(tq4.today() - 10, tq4.today() + 20, 'active');
  SELECT (client_ids ->> 0)::uuid INTO v_client FROM public.programs WHERE id = v_plan;

  -- auth.uid() de las pruebas lee request.jwt.claim.sub
  PERFORM set_config('request.jwt.claim.sub', v_client::text, true);
  BEGIN
    UPDATE public.programs SET status = 'expired' WHERE id = v_plan;
    RAISE EXCEPTION 'FALLA: un cliente no debía poder cambiar el estado';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'clients can only consume%' THEN RAISE; END IF;
  END;

  PERFORM set_config('request.jwt.claim.sub', '', true);
  UPDATE public.programs SET status = 'expired' WHERE id = v_plan;
  PERFORM tq4.eq(tq4.status_of(v_plan), 'expired', 'sin sesión la actualización pasa');
  RAISE NOTICE 'ok: guard de planes con y sin sesión';
END $$;
ROLLBACK;
