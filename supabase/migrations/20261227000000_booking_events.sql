-- ============================================================
-- Registro de cambios de citas y avisos al entrenador (PRD avisos-reservas, hito 2)
--
-- booking_events: un disparador en bookings registra cada reserva confirmada
-- (created), cada cancelación (cancelled) y cada cambio de fecha, hora, zona o
-- entrenador de una cita confirmada (rescheduled), por cualquier camino:
-- función de reservas, entrenador desde el navegador o congelamiento. El
-- registro nunca hace fallar el cambio de la cita: un error se deja en el log.
--
-- Actor: auth.uid(); sin sesión de usuario el cambio viene de la función de
-- reservas (clave de servicio), que solo atiende clientes, así que el actor es
-- el cliente de la cita.
--
-- notification_log: una fila por cambio, persona y canal (UNIQUE), reservada
-- antes de enviar para que un reintento no duplique el aviso.
--
-- Solo el servidor (service_role) lee los registros y llama a
-- pending_trainer_notices, claim_notice y finish_notice.
--
-- Errores: P0001 con MESSAGE 'notice:invalid'.
-- ============================================================

CREATE TABLE public.booking_events (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id          UUID        NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  kind                TEXT        NOT NULL CHECK (kind IN ('created', 'cancelled', 'rescheduled')),
  actor_id            UUID,
  client_id           UUID        NOT NULL,
  trainer_id          UUID        NOT NULL,
  previous_trainer_id UUID,
  starts_at           TIMESTAMPTZ NOT NULL,
  previous_starts_at  TIMESTAMPTZ,
  zone                TEXT        NOT NULL,
  previous_zone       TEXT,
  -- clock_timestamp: varios cambios en una misma transacción quedan en orden
  created_at          TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

COMMENT ON TABLE public.booking_events IS
  'Cambios de citas para avisos. Lo escribe solo el disparador record_booking_event; lo lee el servidor.';

CREATE INDEX booking_events_created_at_idx ON public.booking_events (created_at);
CREATE INDEX booking_events_booking_id_idx ON public.booking_events (booking_id);

ALTER TABLE public.booking_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.booking_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.booking_events TO service_role;

CREATE TABLE public.notification_log (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id     UUID        NOT NULL REFERENCES public.booking_events(id) ON DELETE CASCADE,
  recipient_id UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  channel      TEXT        NOT NULL CHECK (channel IN ('push', 'email')),
  status       TEXT        NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'sent', 'failed')),
  devices      INTEGER     NOT NULL DEFAULT 0 CHECK (devices >= 0),
  detail       TEXT        CHECK (detail IS NULL OR length(detail) <= 200),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at  TIMESTAMPTZ,
  UNIQUE (event_id, recipient_id, channel)
);

COMMENT ON TABLE public.notification_log IS
  'Un aviso por cambio de cita, persona y canal: sending al reservarlo, sent o failed al terminar.';

CREATE INDEX notification_log_recipient_idx ON public.notification_log (recipient_id);

ALTER TABLE public.notification_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_log FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.notification_log TO service_role;

-- ------------------------------------------------------------
-- Disparador: registrar el cambio sin poder hacer fallar la cita
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.record_booking_event()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_kind TEXT;
  v_starts_at TIMESTAMPTZ;
  v_previous_starts_at TIMESTAMPTZ;
BEGIN
  BEGIN
    v_starts_at := coalesce(NEW.starts_at, (NEW.date + NEW.time_slot::time) AT TIME ZONE 'America/Lima');

    IF TG_OP = 'INSERT' THEN
      IF NEW.status = 'confirmed' THEN
        v_kind := 'created';
      END IF;
    ELSIF OLD.status IS DISTINCT FROM 'cancelled' AND NEW.status = 'cancelled' THEN
      v_kind := 'cancelled';
    ELSIF OLD.status = 'confirmed' AND NEW.status = 'confirmed' AND (
            NEW.starts_at IS DISTINCT FROM OLD.starts_at
            OR NEW.date IS DISTINCT FROM OLD.date
            OR NEW.time_slot IS DISTINCT FROM OLD.time_slot
            OR NEW.zone IS DISTINCT FROM OLD.zone
            OR NEW.trainer_id IS DISTINCT FROM OLD.trainer_id) THEN
      v_kind := 'rescheduled';
      v_previous_starts_at := coalesce(OLD.starts_at, (OLD.date + OLD.time_slot::time) AT TIME ZONE 'America/Lima');
    END IF;

    IF v_kind IS NULL THEN
      RETURN NULL;
    END IF;

    INSERT INTO public.booking_events (
      booking_id, kind, actor_id, client_id, trainer_id, previous_trainer_id,
      starts_at, previous_starts_at, zone, previous_zone
    ) VALUES (
      NEW.id, v_kind, coalesce(auth.uid(), NEW.client_id), NEW.client_id, NEW.trainer_id,
      CASE WHEN v_kind = 'rescheduled' AND OLD.trainer_id IS DISTINCT FROM NEW.trainer_id THEN OLD.trainer_id END,
      v_starts_at, v_previous_starts_at, NEW.zone,
      CASE WHEN v_kind = 'rescheduled' THEN OLD.zone END
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'record_booking_event: no se registró el cambio de la cita %: %', NEW.id, SQLERRM;
  END;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.record_booking_event() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER bookings_record_event
  AFTER INSERT OR UPDATE ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.record_booking_event();

-- ------------------------------------------------------------
-- Avisos pendientes al entrenador (cambios hechos por el cliente)
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.pending_trainer_notices(p_limit INTEGER DEFAULT 50)
RETURNS TABLE (
  event_id           UUID,
  booking_id         UUID,
  kind               TEXT,
  recipient_id       UUID,
  recipient_role     TEXT,
  client_name        TEXT,
  starts_at          TIMESTAMPTZ,
  previous_starts_at TIMESTAMPTZ,
  zone               TEXT,
  previous_zone      TEXT,
  event_at           TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  WITH recipients AS (
    SELECT e.*, e.trainer_id AS target_trainer, 'trainer'::text AS role
    FROM public.booking_events e
    UNION ALL
    SELECT e.*, e.previous_trainer_id, 'previous_trainer'
    FROM public.booking_events e
    WHERE e.previous_trainer_id IS NOT NULL AND e.previous_trainer_id <> e.trainer_id
  ),
  pending AS (
    SELECT DISTINCT ON (r.id, t.user_id)
           r.id AS event_id, r.booking_id, r.kind, t.user_id AS recipient_id, r.role AS recipient_role,
           nullif(split_part(btrim(p.full_name), ' ', 1), '') AS client_name,
           r.starts_at, r.previous_starts_at, r.zone, r.previous_zone, r.created_at AS event_at
    FROM recipients r
    JOIN public.trainers t ON t.id = r.target_trainer
    LEFT JOIN public.user_profiles p ON p.id = r.client_id
    WHERE r.created_at > now() - interval '2 hours'
      AND r.actor_id = r.client_id
      AND t.user_id IS DISTINCT FROM r.actor_id
      AND NOT EXISTS (
        SELECT 1 FROM public.notification_log l
        WHERE l.event_id = r.id AND l.recipient_id = t.user_id AND l.channel = 'push'
      )
    -- Si la misma persona es entrenador nuevo y anterior, recibe el aviso como entrenador nuevo
    ORDER BY r.id, t.user_id, r.role DESC
  )
  SELECT * FROM pending
  ORDER BY event_at, recipient_role
  LIMIT greatest(coalesce(p_limit, 50), 0);
$$;

-- ------------------------------------------------------------
-- Reservar y cerrar un aviso (una vez por cambio, persona y canal)
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.claim_notice(p_event_id UUID, p_recipient_id UUID, p_channel TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  IF p_event_id IS NULL OR p_recipient_id IS NULL OR p_channel IS NULL OR p_channel NOT IN ('push', 'email') THEN
    RAISE EXCEPTION 'notice:invalid';
  END IF;

  INSERT INTO public.notification_log (event_id, recipient_id, channel)
  VALUES (p_event_id, p_recipient_id, p_channel)
  ON CONFLICT (event_id, recipient_id, channel) DO NOTHING;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count = 1;
END;
$$;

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
  IF p_status IS NULL OR p_status NOT IN ('sent', 'failed') THEN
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

REVOKE ALL ON FUNCTION public.pending_trainer_notices(INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_notice(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finish_notice(UUID, UUID, TEXT, TEXT, INTEGER, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pending_trainer_notices(INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_notice(UUID, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.finish_notice(UUID, UUID, TEXT, TEXT, INTEGER, TEXT) TO service_role;
