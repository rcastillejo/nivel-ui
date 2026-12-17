-- ============================================================
-- QA #297, hito 4: coherencia de datos y avisos
--
-- 1. Un plan 'active' cuyo fin ya pasó seguía así hasta la siguiente reserva del cliente
--    (refresh_program_status). La app ya lo muestra vencido; esta migración corrige la
--    tabla y deja una función para repetirlo cada día.
--    expire_due_programs(hoy) vence los 'active' con fin anterior a hoy y devuelve cuántos.
--    Es la misma regla de fecha que refresh_program_status. El plan que agotó sus sesiones
--    dentro de fechas lo decide refresh_program_status (depende de las citas), no esta función.
-- 2. Un aviso al que no se le encontró ningún celular no es un fallo: se cierra como
--    'skipped'. notification_log.status y finish_notice lo aceptan.
-- ============================================================

CREATE OR REPLACE FUNCTION public.expire_due_programs(
  p_today DATE DEFAULT (now() AT TIME ZONE 'America/Lima')::date
)
RETURNS INTEGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  WITH due AS (
    UPDATE public.programs
    SET status = 'expired'
    WHERE status = 'active'
      AND end_date IS NOT NULL
      AND end_date < p_today
    RETURNING 1
  )
  SELECT count(*) INTO v_count FROM due;
  RETURN v_count;
END;
$$;

COMMENT ON FUNCTION public.expire_due_programs(DATE) IS
  'Vence los planes active con fin anterior a hoy (Lima). Lo corre el servidor o pg_cron; devuelve cuántos venció.';

REVOKE ALL ON FUNCTION public.expire_due_programs(DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_due_programs(DATE) TO service_role;

-- guard_client_program_update trata toda actualización sin rol de entrenador como la de un
-- cliente: rechaza la de `supabase db push` y la de pg_cron, que no llevan sesión. Solo debe
-- proteger a quien tiene sesión (un cliente siempre trae `sub`; anon no tiene política de
-- UPDATE). Sin sesión (migración, cron, clave de servicio) la actualización pasa.
CREATE OR REPLACE FUNCTION public.guard_client_program_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  -- Sin persona con sesión: migraciones, tareas programadas y el servidor
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  -- Los entrenadores pueden modificar cualquier campo de sus programas.
  IF public.get_my_role() = 'trainer' THEN
    RETURN NEW;
  END IF;

  -- Un cliente solo puede "consumir una sesión": used_sessions += 1,
  -- ningún otro campo puede cambiar en la misma operación.
  IF NEW.name               IS DISTINCT FROM OLD.name
     OR NEW.description         IS DISTINCT FROM OLD.description
     OR NEW.trainer_id          IS DISTINCT FROM OLD.trainer_id
     OR NEW.client_ids          IS DISTINCT FROM OLD.client_ids
     OR NEW.start_date          IS DISTINCT FROM OLD.start_date
     OR NEW.end_date            IS DISTINCT FROM OLD.end_date
     OR NEW.total_sessions      IS DISTINCT FROM OLD.total_sessions
     OR NEW.status              IS DISTINCT FROM OLD.status
     OR NEW.previous_program_id IS DISTINCT FROM OLD.previous_program_id
     OR NEW.used_sessions       IS DISTINCT FROM OLD.used_sessions + 1
  THEN
    RAISE EXCEPTION 'clients can only consume one session at a time (used_sessions += 1)';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_client_program_update() FROM PUBLIC, anon, authenticated;

-- Planes que ya estaban vencidos en la tabla sin marcarse
SELECT public.expire_due_programs();

-- Una corrida diaria a las 00:05 de Lima (05:05 UTC), si la base ofrece pg_cron.
-- Sin pg_cron (o sin permiso para crearlo) la migración sigue: la función se puede llamar a mano
-- y la reserva del cliente ya refresca su propio plan.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
    PERFORM cron.schedule('expire-due-programs', '5 5 * * *', 'SELECT public.expire_due_programs()');
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron no disponible (%): expire_due_programs() queda sin programar', SQLERRM;
END $$;

-- ------------------------------------------------------------
-- notification_log: estado 'skipped'
-- ------------------------------------------------------------

ALTER TABLE public.notification_log DROP CONSTRAINT notification_log_status_check;
ALTER TABLE public.notification_log
  ADD CONSTRAINT notification_log_status_check
  CHECK (status IN ('sending', 'sent', 'failed', 'skipped'));

-- Los intentos anteriores que fallaron solo por no haber celulares
UPDATE public.notification_log
SET status = 'skipped'
WHERE status = 'failed' AND devices = 0 AND detail = 'sin_celulares';

CREATE OR REPLACE FUNCTION public.finish_notice(
  p_event_id UUID,
  p_recipient_id UUID,
  p_channel TEXT,
  p_status TEXT,
  p_devices INTEGER,
  p_detail TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('sent', 'failed', 'skipped') THEN
    RAISE EXCEPTION 'notice:invalid';
  END IF;

  UPDATE public.notification_log
  SET status = p_status,
      devices = greatest(coalesce(p_devices, 0), 0),
      detail = left(p_detail, 200),
      finished_at = now()
  WHERE event_id = p_event_id
    AND recipient_id = p_recipient_id
    AND channel = p_channel
    AND status = 'sending';
END;
$$;

REVOKE ALL ON FUNCTION public.finish_notice(UUID, UUID, TEXT, TEXT, INTEGER, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_notice(UUID, UUID, TEXT, TEXT, INTEGER, TEXT) TO service_role;
