-- ============================================================
-- Lectura semanal de la prueba piloto
-- (PRD adopción app vs. chat, hito 5: "Decisión con datos: publicar a todos,
-- ajustar o volver al chat")
--
-- Devuelve una fila por semana (lunes a lunes, por fecha de creación de la
-- reserva) con los números de la app que pide docs/lectura-prueba.md:
--   booked_by_client       reservas vigentes hechas por el propio piloto
--   registered_by_trainer  reservas vigentes que registró un entrenador
--   cancelled              reservas creadas esa semana y hoy canceladas
--   first_self_booked      piloto cuya primera reserva (de siempre) cae en esa
--                          semana y la hicieron solos
-- El origen sale de bookings.created_by (20270102000000): vacío = el cliente.
-- Solo cuenta a los clientes cuyo correo está en p_emails (sin distinguir
-- mayúsculas). Es solo lectura; se corre desde el SQL Editor de Supabase, que
-- usa el dueño, así que nadie más la puede ejecutar salvo service_role.
-- ============================================================

CREATE OR REPLACE FUNCTION public.pilot_weekly_report(
  p_emails TEXT[],
  p_from   DATE,
  p_weeks  INTEGER DEFAULT 4
)
RETURNS TABLE (
  week                  INTEGER,
  week_start            DATE,
  booked_by_client      INTEGER,
  registered_by_trainer INTEGER,
  cancelled             INTEGER,
  first_self_booked     INTEGER
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_emails IS NULL OR cardinality(p_emails) = 0 THEN
    RAISE EXCEPTION 'Escribe al menos un correo de cliente piloto'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF p_from IS NULL OR extract(isodow FROM p_from) <> 1 THEN
    RAISE EXCEPTION 'La fecha de inicio debe ser un lunes (se recibió %)', p_from
      USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF p_weeks IS NULL OR p_weeks < 1 OR p_weeks > 12 THEN
    RAISE EXCEPTION 'El número de semanas debe estar entre 1 y 12 (se recibió %)', p_weeks
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  RETURN QUERY
  WITH pilots AS (
    SELECT p.id
    FROM public.user_profiles p
    WHERE lower(btrim(p.email)) IN (SELECT lower(btrim(e)) FROM unnest(p_emails) AS e)
  ),
  weeks AS (
    SELECT w AS week, p_from + (w - 1) * 7 AS week_start
    FROM generate_series(1, p_weeks) AS w
  ),
  pilot_bookings AS (
    SELECT b.client_id, b.status, b.created_by, b.created_at,
           CASE WHEN (b.created_at AT TIME ZONE 'America/Lima')::date >= p_from
                THEN ((b.created_at AT TIME ZONE 'America/Lima')::date - p_from) / 7 + 1
           END AS week
    FROM public.bookings b
    JOIN pilots ON pilots.id = b.client_id
  ),
  first_booking AS (
    SELECT DISTINCT ON (pb.client_id) pb.client_id, pb.created_by, pb.week
    FROM pilot_bookings pb
    ORDER BY pb.client_id, pb.created_at
  )
  SELECT w.week::integer,
         w.week_start::date,
         count(*) FILTER (WHERE pb.status <> 'cancelled' AND pb.created_by IS NULL)::integer,
         count(*) FILTER (WHERE pb.status <> 'cancelled' AND pb.created_by IS NOT NULL)::integer,
         count(*) FILTER (WHERE pb.status = 'cancelled')::integer,
         (SELECT count(*) FROM first_booking fb
          WHERE fb.week = w.week AND fb.created_by IS NULL)::integer
  FROM weeks w
  LEFT JOIN pilot_bookings pb ON pb.week = w.week
  GROUP BY w.week, w.week_start
  ORDER BY w.week;
END $$;

REVOKE ALL ON FUNCTION public.pilot_weekly_report(TEXT[], DATE, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pilot_weekly_report(TEXT[], DATE, INTEGER) TO service_role;
