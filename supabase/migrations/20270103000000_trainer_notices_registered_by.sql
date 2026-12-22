-- ============================================================
-- Aviso al entrenador cuando otra persona registra una cita en su horario
-- (PRD adopción app vs. chat, hito 4: "Diego recibe avisos de cada reserva")
--
-- Hasta ahora pending_trainer_notices solo avisaba lo que hacía el cliente. Con
-- el registro rápido del entrenador (20270102000000), JP puede registrar la cita
-- de un cliente en el horario de Diego y Diego no se enteraba. Ahora también se
-- avisa la creación de una cita hecha por otra persona, con su primer nombre en
-- actor_name. Nadie se avisa a sí mismo, y las cancelaciones o cambios que hace
-- un entrenador siguen sin aviso al entrenador (el cliente recibe el suyo).
--
-- Cambiar las columnas que devuelve exige borrar y crear la función; los
-- permisos son los mismos de 20261227000000_booking_events.sql.
-- ============================================================

DROP FUNCTION IF EXISTS public.pending_trainer_notices(INTEGER);

CREATE FUNCTION public.pending_trainer_notices(p_limit INTEGER DEFAULT 50)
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
  event_at           TIMESTAMPTZ,
  actor_name         TEXT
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
           r.starts_at, r.previous_starts_at, r.zone, r.previous_zone, r.created_at AS event_at,
           CASE WHEN r.actor_id IS DISTINCT FROM r.client_id
                THEN nullif(split_part(btrim(a.full_name), ' ', 1), '')
           END AS actor_name
    FROM recipients r
    JOIN public.trainers t ON t.id = r.target_trainer
    LEFT JOIN public.user_profiles p ON p.id = r.client_id
    LEFT JOIN public.user_profiles a ON a.id = r.actor_id
    WHERE r.created_at > now() - interval '2 hours'
      AND (
        r.actor_id = r.client_id
        -- Cita creada por otra persona (otro entrenador que la registró)
        OR (r.kind = 'created' AND r.actor_id IS NOT NULL)
      )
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

REVOKE ALL ON FUNCTION public.pending_trainer_notices(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pending_trainer_notices(INTEGER) TO service_role;
