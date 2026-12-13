-- ============================================================
-- Disponibilidad del entrenador dentro del horario de atención
-- (PRD horario-atencion-gym, hito 2)
--
-- Una hora del entrenador marcada como disponible tiene que caer dentro
-- del horario de atención del gimnasio (public.gym_business_hours) para
-- su día de la semana: el día abierto y la hora entre opens_at y
-- last_start_at, ambas incluidas. Así la regla se cumple aunque alguien
-- escriba en trainer_schedules sin pasar por la app.
--
-- Solo revisa filas que se escriben como disponibles: marcar una hora como
-- no disponible siempre se permite. No toca filas existentes; las horas
-- antiguas fuera del horario quedan guardadas, pero la app ya no las ofrece.
--
-- Rechazo: RAISE 'outside_business_hours' (P0001) con HINT 'AAAA-MM-DD HH:MM'.
-- ============================================================

CREATE OR REPLACE FUNCTION public.trainer_schedules_within_business_hours()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_hours public.gym_business_hours%ROWTYPE;
  v_time  TIME;
BEGIN
  IF NOT NEW.is_available THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_hours
  FROM public.gym_business_hours
  WHERE weekday = EXTRACT(DOW FROM NEW.date)::SMALLINT;

  BEGIN
    v_time := NEW.time_slot::TIME;
  EXCEPTION WHEN others THEN
    v_time := NULL;
  END;

  IF v_hours.weekday IS NULL
     OR NOT v_hours.is_open
     OR v_time IS NULL
     OR v_time < v_hours.opens_at
     OR v_time > v_hours.last_start_at THEN
    RAISE EXCEPTION 'outside_business_hours'
      USING ERRCODE = 'P0001',
            HINT = NEW.date::TEXT || ' ' || NEW.time_slot;
  END IF;

  RETURN NEW;
END $$;

COMMENT ON FUNCTION public.trainer_schedules_within_business_hours() IS
  'Rechaza una hora disponible del entrenador fuera del horario de atención del gimnasio.';

REVOKE ALL ON FUNCTION public.trainer_schedules_within_business_hours() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trainer_schedules_within_business_hours
  BEFORE INSERT OR UPDATE ON public.trainer_schedules
  FOR EACH ROW
  EXECUTE FUNCTION public.trainer_schedules_within_business_hours();
