-- ============================================================
-- Origen de la reserva (PRD adopción app vs. chat, hito 2b)
--
-- bookings.created_by: quién registró la cita cuando no fue el propio cliente
-- (el entrenador que anota una asistencia avisada por el chat). Vacío = la
-- reservó el cliente, como todas las anteriores. Sirve para la métrica del
-- piloto: reservas del cliente frente a reservas registradas por el entrenador.
--
-- book_with_program guarda created_by si viene en la fila. El disparador
-- record_booking_event lo usa como actor solo al crear (sin sesión de usuario
-- la función de reservas escribe con clave de servicio): así el entrenador que
-- registró no se avisa a sí mismo. Cancelar o mover siguen con el actor de antes.
-- ============================================================

ALTER TABLE public.bookings
  ADD COLUMN created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.bookings.created_by IS
  'Quién registró la cita si no fue el cliente (p. ej. el entrenador). NULL = la reservó el cliente.';

-- ------------------------------------------------------------
-- Reservar tomando la sesión del plan, ahora con created_by
-- (igual que 20261216000000_programs_duo.sql salvo esa columna)
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.book_with_program(p_booking JSONB, p_require_plan BOOLEAN DEFAULT false)
RETURNS SETOF public.bookings
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_row     public.bookings := jsonb_populate_record(NULL::public.bookings, p_booking);
  v_plan_id UUID;
  v_duo     BOOLEAN := false;
  v_booking public.bookings;
BEGIN
  IF coalesce(v_row.status, 'confirmed') = 'confirmed' THEN
    v_plan_id := public.pick_program_for_booking(
      v_row.client_id, public.booking_lima_date(v_row.starts_at, v_row.date), p_require_plan, v_row.zone);
  END IF;

  IF v_plan_id IS NOT NULL THEN
    SELECT is_duo INTO v_duo FROM public.programs WHERE id = v_plan_id;
  END IF;

  INSERT INTO public.bookings (client_id, trainer_id, trainer_name, date, time_slot,
                               duration_minutes, zone, status, starts_at, client_timezone,
                               program_id, is_duo, created_by)
  VALUES (v_row.client_id, v_row.trainer_id, v_row.trainer_name, v_row.date, v_row.time_slot,
          coalesce(v_row.duration_minutes, 60), v_row.zone, coalesce(v_row.status, 'confirmed'),
          v_row.starts_at, v_row.client_timezone, v_plan_id, coalesce(v_duo, false), v_row.created_by)
  RETURNING * INTO v_booking;

  IF v_plan_id IS NOT NULL THEN
    UPDATE public.programs
    SET used_sessions = used_sessions + 1
    WHERE id = v_plan_id;

    PERFORM public.refresh_program_status(v_plan_id);
  END IF;

  RETURN NEXT v_booking;
END;
$$;

-- ------------------------------------------------------------
-- Disparador: al crear, el actor es quien registró la cita
-- (igual que 20261227000000_booking_events.sql salvo el actor del INSERT)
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
  v_actor UUID;
BEGIN
  BEGIN
    v_starts_at := coalesce(NEW.starts_at, (NEW.date + NEW.time_slot::time) AT TIME ZONE 'America/Lima');

    IF TG_OP = 'INSERT' THEN
      IF NEW.status = 'confirmed' THEN
        v_kind := 'created';
      END IF;
      v_actor := coalesce(auth.uid(), NEW.created_by, NEW.client_id);
    ELSE
      v_actor := coalesce(auth.uid(), NEW.client_id);
      IF OLD.status IS DISTINCT FROM 'cancelled' AND NEW.status = 'cancelled' THEN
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
    END IF;

    IF v_kind IS NULL THEN
      RETURN NULL;
    END IF;

    INSERT INTO public.booking_events (
      booking_id, kind, actor_id, client_id, trainer_id, previous_trainer_id,
      starts_at, previous_starts_at, zone, previous_zone
    ) VALUES (
      NEW.id, v_kind, v_actor, NEW.client_id, NEW.trainer_id,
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
