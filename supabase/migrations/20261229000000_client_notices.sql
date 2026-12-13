-- ============================================================
-- Avisos al cliente por citas canceladas por el gym (PRD avisos-reservas, hito 3)
--
-- pending_client_notices: cancelaciones de menos de 2 horas que no hizo el
-- propio cliente (el entrenador desde su sesión o el congelamiento de un plan),
-- con el cliente de la cita como destinatario y sin aviso push ya reservado
-- para él. El nombre del entrenador sale de trainers (primer nombre), no del
-- texto guardado en la cita ni del perfil. Solo para el servidor (service_role).
-- ============================================================

CREATE OR REPLACE FUNCTION public.pending_client_notices(p_limit INTEGER DEFAULT 50)
RETURNS TABLE (
  event_id     UUID,
  booking_id   UUID,
  kind         TEXT,
  recipient_id UUID,
  trainer_name TEXT,
  starts_at    TIMESTAMPTZ,
  zone         TEXT,
  event_at     TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT e.id, e.booking_id, e.kind, e.client_id,
         nullif(split_part(btrim(t.name), ' ', 1), ''),
         e.starts_at, e.zone, e.created_at
  FROM public.booking_events e
  LEFT JOIN public.trainers t ON t.id = e.trainer_id
  WHERE e.kind = 'cancelled'
    AND e.created_at > now() - interval '2 hours'
    AND e.actor_id IS DISTINCT FROM e.client_id
    AND NOT EXISTS (
      SELECT 1 FROM public.notification_log l
      WHERE l.event_id = e.id AND l.recipient_id = e.client_id AND l.channel = 'push'
    )
  ORDER BY e.created_at, e.booking_id
  LIMIT greatest(coalesce(p_limit, 50), 0);
$$;

REVOKE ALL ON FUNCTION public.pending_client_notices(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pending_client_notices(INTEGER) TO service_role;
