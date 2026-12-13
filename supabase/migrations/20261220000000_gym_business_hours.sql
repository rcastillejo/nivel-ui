-- ============================================================
-- Horario de atención del gimnasio (PRD horario-atencion-gym, hito 1)
--
-- Una sola fuente del horario semanal: una fila por día de la semana
-- (0 = domingo … 6 = sábado), en hora del gimnasio (America/Lima).
-- last_start_at es la última hora a la que puede empezar una sesión.
-- Las horas van cada 30 minutos y cualquier día, también el domingo,
-- puede abrirse. Un día cerrado no lleva horas.
--
-- Se carga el horario actual: lunes a viernes 06:00–20:00, sábado
-- 06:00–13:00 y domingo cerrado. La función de reservas (que usa la clave
-- de servicio) rechaza crear o mover una cita fuera de este horario.
--
-- Los usuarios autenticados lo leen (el calendario lo usará en el hito 2).
-- Nadie de la app lo escribe todavía: la edición por el administrador,
-- con historial, llega en el hito 3.
--
-- No modifica filas existentes.
-- ============================================================

CREATE TABLE public.gym_business_hours (
  weekday       SMALLINT PRIMARY KEY CHECK (weekday BETWEEN 0 AND 6),
  is_open       BOOLEAN NOT NULL,
  opens_at      TIME,
  last_start_at TIME,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT gym_business_hours_open_has_hours CHECK (
    (is_open AND opens_at IS NOT NULL AND last_start_at IS NOT NULL AND opens_at <= last_start_at)
    OR (NOT is_open AND opens_at IS NULL AND last_start_at IS NULL)
  ),
  CONSTRAINT gym_business_hours_half_hours CHECK (
    (opens_at IS NULL OR (date_part('minute', opens_at) IN (0, 30) AND date_part('second', opens_at) = 0))
    AND (last_start_at IS NULL OR (date_part('minute', last_start_at) IN (0, 30) AND date_part('second', last_start_at) = 0))
  )
);

COMMENT ON TABLE public.gym_business_hours IS
  'Horario semanal de atención del gimnasio, en hora de Lima. last_start_at = última hora de inicio de una sesión.';

INSERT INTO public.gym_business_hours (weekday, is_open, opens_at, last_start_at) VALUES
  (0, false, NULL,    NULL),
  (1, true,  '06:00', '20:00'),
  (2, true,  '06:00', '20:00'),
  (3, true,  '06:00', '20:00'),
  (4, true,  '06:00', '20:00'),
  (5, true,  '06:00', '20:00'),
  (6, true,  '06:00', '13:00');

ALTER TABLE public.gym_business_hours ENABLE ROW LEVEL SECURITY;

CREATE POLICY "gym_business_hours: authenticated read"
  ON public.gym_business_hours FOR SELECT
  TO authenticated
  USING (true);

REVOKE ALL ON TABLE public.gym_business_hours FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.gym_business_hours TO authenticated;
GRANT ALL ON TABLE public.gym_business_hours TO service_role;
