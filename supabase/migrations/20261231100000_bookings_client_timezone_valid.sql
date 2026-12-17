-- ============================================================
-- QA #297, hito 6: client_timezone solo guarda zonas válidas
--
-- La columna guarda la zona IANA del navegador del cliente al reservar. El servidor ya la
-- valida (isValidTimeZone), pero la base aceptaba cualquier texto. is_valid_timezone() la
-- compara con las zonas que Postgres conoce; el CHECK la exige (nulo sigue permitido: las
-- reservas anteriores a la columna no la tienen).
--
-- Antes de aplicar en una base con datos, esta consulta debe devolver 0 filas:
--   SELECT DISTINCT client_timezone FROM public.bookings
--   WHERE client_timezone IS NOT NULL AND NOT public.is_valid_timezone(client_timezone);
-- En producción (17 dic 2026) los únicos valores son 'UTC' y 'America/Lima'.
-- ============================================================

CREATE OR REPLACE FUNCTION public.is_valid_timezone(p_name TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT p_name IS NOT NULL
     AND EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = p_name)
$$;

COMMENT ON FUNCTION public.is_valid_timezone(TEXT) IS
  'Si el texto es una zona horaria que Postgres conoce (p. ej. America/Lima). Lo usa el CHECK de bookings.client_timezone.';

REVOKE ALL ON FUNCTION public.is_valid_timezone(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_valid_timezone(TEXT) TO authenticated, service_role;

ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_client_timezone_valid
  CHECK (client_timezone IS NULL OR public.is_valid_timezone(client_timezone));
