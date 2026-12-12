-- ============================================================
-- Reservar solo con plan vigente y vencimiento del plan (PRD planes-entrenamiento, hito 2)
--
-- Un plan es usable para una cita si está 'active' o 'pending', le quedan
-- sesiones libres y la fecha de la cita (en Lima) cae dentro de su periodo:
--   - fechas fijas (auto_dates = false, o inicio que ya llegó): [inicio, fin];
--   - inicio aún por ocurrir: el periodo empieza en la cita más temprana del
--     plan (contando la nueva) y todas sus citas deben caber en él.
--
-- Con p_require_plan = true, reservar o reprogramar sin plan usable falla con
-- P0001 y el motivo en el mensaje:
--   plan_required:no_plan       sin plan vigente ni pendiente
--   plan_required:no_sessions   el plan no tiene sesiones libres
--   plan_required:out_of_range  la fecha queda fuera del periodo (HINT: "inicio,fin")
-- Con false (por defecto) se reserva como en el hito 1, pero un plan vencido
-- ya no descuenta sesiones.
--
-- Vencimiento ('expired'): un plan activo vence al pasar su fecha de fin, o
-- cuando usó todas sus sesiones y no le quedan citas por venir. Cancelar una
-- cita de un plan vencido por sesiones lo vuelve a vigente si sigue dentro de
-- fechas y el cliente no tiene otro plan activo.
--
-- Solo las llama el backend (service role).
-- ============================================================

-- Fecha en Lima de una reserva (starts_at manda; date como respaldo)
CREATE OR REPLACE FUNCTION public.booking_lima_date(p_starts_at TIMESTAMPTZ, p_date DATE)
RETURNS DATE
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce((p_starts_at AT TIME ZONE 'America/Lima')::date, p_date);
$$;

-- Recalcula fechas y marca el plan como vencido si corresponde.
CREATE OR REPLACE FUNCTION public.refresh_program_status(
  p_program_id UUID,
  p_today      DATE DEFAULT (now() AT TIME ZONE 'America/Lima')::date
)
RETURNS public.programs
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_plan public.programs;
BEGIN
  PERFORM public.recompute_program_dates(p_program_id);

  SELECT * INTO v_plan FROM public.programs WHERE id = p_program_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_plan.status = 'active'
     AND v_plan.end_date IS NOT NULL
     AND (
       v_plan.end_date < p_today
       OR (v_plan.used_sessions >= v_plan.total_sessions
           AND NOT EXISTS (
             SELECT 1 FROM public.bookings b
             WHERE b.program_id = v_plan.id
               AND b.status = 'confirmed'
               AND public.booking_lima_date(b.starts_at, b.date) >= p_today))
     )
  THEN
    UPDATE public.programs SET status = 'expired' WHERE id = v_plan.id
    RETURNING * INTO v_plan;
  END IF;

  RETURN v_plan;
END;
$$;

-- ¿Cabe una cita en p_date dentro del periodo del plan?
-- p_exclude_booking: la cita que se reprograma, que no cuenta para el periodo.
CREATE OR REPLACE FUNCTION public.program_window_check(
  p_plan            public.programs,
  p_date            DATE,
  p_exclude_booking UUID DEFAULT NULL
)
RETURNS TABLE (ok BOOLEAN, window_start DATE, window_end DATE)
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v_today DATE := (now() AT TIME ZONE 'America/Lima')::date;
  v_first DATE;
  v_last  DATE;
BEGIN
  IF NOT p_plan.auto_dates OR (p_plan.start_date IS NOT NULL AND p_plan.start_date <= v_today) THEN
    window_start := p_plan.start_date;
    window_end   := p_plan.end_date;
    ok := (window_start IS NULL OR p_date >= window_start)
          AND (window_end IS NULL OR p_date <= window_end);
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT min(public.booking_lima_date(b.starts_at, b.date)),
         max(public.booking_lima_date(b.starts_at, b.date))
  INTO v_first, v_last
  FROM public.bookings b
  WHERE b.program_id = p_plan.id
    AND b.status = 'confirmed'
    AND b.id IS DISTINCT FROM p_exclude_booking;

  window_start := least(v_first, p_date);
  window_end   := public.program_end_date(window_start, p_plan.plan_type,
                                          p_plan.duration_months, p_plan.duration_days);
  ok := greatest(v_last, p_date) <= window_end;
  RETURN NEXT;
END;
$$;

-- Plan del cliente para una cita nueva. Con p_require_plan falla si no hay uno usable.
CREATE OR REPLACE FUNCTION public.pick_program_for_booking(
  p_client_id    UUID,
  p_date         DATE,
  p_require_plan BOOLEAN
)
RETURNS UUID
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_id     UUID;
  v_plan   public.programs;
  v_check  RECORD;
  v_reason TEXT;
  v_hint   TEXT;
BEGIN
  -- Los planes que ya pasaron su fin o agotaron sesiones dejan de ser vigentes
  FOR v_id IN
    SELECT id FROM public.programs
    WHERE client_ids @> jsonb_build_array(p_client_id::text) AND status = 'active'
  LOOP
    PERFORM public.refresh_program_status(v_id);
  END LOOP;

  FOR v_plan IN
    SELECT * FROM public.programs
    WHERE client_ids @> jsonb_build_array(p_client_id::text)
      AND status IN ('active', 'pending')
    ORDER BY (status = 'active') DESC, created_at ASC
    FOR UPDATE
  LOOP
    IF NOT p_require_plan THEN
      -- Como en el hito 1: el primero, si le quedan sesiones
      IF v_plan.used_sessions < v_plan.total_sessions THEN
        RETURN v_plan.id;
      END IF;
      RETURN NULL;
    END IF;

    IF v_plan.used_sessions >= v_plan.total_sessions THEN
      v_reason := coalesce(v_reason, 'no_sessions');
      CONTINUE;
    END IF;

    SELECT * INTO v_check FROM public.program_window_check(v_plan, p_date);
    IF v_check.ok THEN
      RETURN v_plan.id;
    END IF;
    IF v_reason IS NULL THEN
      v_reason := 'out_of_range';
      v_hint   := v_check.window_start::text || ',' || v_check.window_end::text;
    END IF;
  END LOOP;

  IF NOT p_require_plan THEN
    RETURN NULL;
  END IF;

  -- Sin plan en curso, pero con uno que venció por agotar sesiones: es lo más útil de decir
  IF v_reason IS NULL AND EXISTS (
    SELECT 1 FROM public.programs
    WHERE client_ids @> jsonb_build_array(p_client_id::text)
      AND status = 'expired'
      AND used_sessions >= total_sessions
      AND end_date >= (now() AT TIME ZONE 'America/Lima')::date)
  THEN
    v_reason := 'no_sessions';
  END IF;

  IF v_reason = 'out_of_range' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'plan_required:out_of_range', HINT = v_hint;
  END IF;
  RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'plan_required:' || coalesce(v_reason, 'no_plan');
END;
$$;

-- La versión del hito 1 sin p_require_plan se reemplaza: con el parámetro por
-- defecto las llamadas existentes (solo p_booking) siguen funcionando.
DROP FUNCTION IF EXISTS public.book_with_program(JSONB);

-- p_booking: la fila como la arma BookingMapper.toInsert (program_id se ignora).
CREATE OR REPLACE FUNCTION public.book_with_program(p_booking JSONB, p_require_plan BOOLEAN DEFAULT false)
RETURNS SETOF public.bookings
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_row     public.bookings := jsonb_populate_record(NULL::public.bookings, p_booking);
  v_plan_id UUID;
  v_booking public.bookings;
BEGIN
  IF coalesce(v_row.status, 'confirmed') = 'confirmed' THEN
    v_plan_id := public.pick_program_for_booking(
      v_row.client_id, public.booking_lima_date(v_row.starts_at, v_row.date), p_require_plan);
  END IF;

  INSERT INTO public.bookings (client_id, trainer_id, trainer_name, date, time_slot,
                               duration_minutes, zone, status, starts_at, client_timezone,
                               program_id)
  VALUES (v_row.client_id, v_row.trainer_id, v_row.trainer_name, v_row.date, v_row.time_slot,
          coalesce(v_row.duration_minutes, 60), v_row.zone, coalesce(v_row.status, 'confirmed'),
          v_row.starts_at, v_row.client_timezone, v_plan_id)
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

-- Mueve la reserva confirmada del cliente a otro día u horario sin tocar sus sesiones.
-- p_target: trainer_id, trainer_name, date, time_slot, zone, starts_at, client_timezone.
-- No devuelve filas si la reserva no existe, no es del cliente o ya no está confirmada.
-- 23505 si el cliente ya tiene otra reserva confirmada en ese horario.
CREATE OR REPLACE FUNCTION public.reschedule_booking_with_program(
  p_booking_id   UUID,
  p_client_id    UUID,
  p_target       JSONB,
  p_require_plan BOOLEAN DEFAULT false
)
RETURNS SETOF public.bookings
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_target  public.bookings := jsonb_populate_record(NULL::public.bookings, p_target);
  v_booking public.bookings;
  v_plan    public.programs;
  v_check   RECORD;
BEGIN
  SELECT * INTO v_booking FROM public.bookings
  WHERE id = p_booking_id AND client_id = p_client_id AND status = 'confirmed'
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF p_require_plan THEN
    IF v_booking.program_id IS NOT NULL THEN
      SELECT * INTO v_plan FROM public.programs WHERE id = v_booking.program_id FOR UPDATE;
    END IF;
    IF v_plan.id IS NULL OR v_plan.status NOT IN ('active', 'pending') THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'plan_required:no_plan';
    END IF;

    SELECT * INTO v_check FROM public.program_window_check(
      v_plan, public.booking_lima_date(v_target.starts_at, v_target.date), v_booking.id);
    IF NOT v_check.ok THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'plan_required:out_of_range',
        HINT = v_check.window_start::text || ',' || v_check.window_end::text;
    END IF;
  END IF;

  UPDATE public.bookings
  SET trainer_id      = v_target.trainer_id,
      trainer_name    = v_target.trainer_name,
      date            = v_target.date,
      time_slot       = v_target.time_slot,
      zone            = v_target.zone,
      starts_at       = v_target.starts_at,
      client_timezone = v_target.client_timezone
  WHERE id = v_booking.id
  RETURNING * INTO v_booking;

  IF v_booking.program_id IS NOT NULL THEN
    PERFORM public.refresh_program_status(v_booking.program_id);
  END IF;

  RETURN NEXT v_booking;
END;
$$;

-- Cancela la reserva confirmada del cliente, devuelve su sesión y revive el
-- plan si había vencido por agotar sesiones y sigue dentro de fechas.
CREATE OR REPLACE FUNCTION public.cancel_booking_with_program(p_booking_id UUID, p_client_id UUID)
RETURNS SETOF public.bookings
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_booking public.bookings;
  v_plan    public.programs;
  v_today   DATE := (now() AT TIME ZONE 'America/Lima')::date;
BEGIN
  UPDATE public.bookings
  SET status = 'cancelled'
  WHERE id = p_booking_id
    AND client_id = p_client_id
    AND status = 'confirmed'
  RETURNING * INTO v_booking;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF v_booking.program_id IS NOT NULL THEN
    SELECT * INTO v_plan FROM public.programs WHERE id = v_booking.program_id FOR UPDATE;

    UPDATE public.programs
    SET used_sessions = used_sessions - 1
    WHERE id = v_plan.id
      AND used_sessions > 0;

    IF v_plan.status = 'expired'
       AND v_plan.used_sessions >= v_plan.total_sessions
       AND v_plan.end_date IS NOT NULL
       AND v_plan.end_date >= v_today
       AND NOT EXISTS (
         SELECT 1 FROM public.programs o
         WHERE o.id <> v_plan.id
           AND o.status = 'active'
           AND o.client_ids @> jsonb_build_array(p_client_id::text))
    THEN
      UPDATE public.programs SET status = 'active' WHERE id = v_plan.id;
    END IF;

    PERFORM public.refresh_program_status(v_plan.id);
  END IF;

  RETURN NEXT v_booking;
END;
$$;

-- SECURITY INVOKER (por defecto), como las funciones del hito 1.
REVOKE ALL ON FUNCTION public.booking_lima_date(TIMESTAMPTZ, DATE) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.refresh_program_status(UUID, DATE) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.program_window_check(public.programs, DATE, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pick_program_for_booking(UUID, DATE, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.book_with_program(JSONB, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reschedule_booking_with_program(UUID, UUID, JSONB, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cancel_booking_with_program(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.booking_lima_date(TIMESTAMPTZ, DATE) TO service_role;
GRANT EXECUTE ON FUNCTION public.refresh_program_status(UUID, DATE) TO service_role;
GRANT EXECUTE ON FUNCTION public.program_window_check(public.programs, DATE, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.pick_program_for_booking(UUID, DATE, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.book_with_program(JSONB, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.reschedule_booking_with_program(UUID, UUID, JSONB, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.cancel_booking_with_program(UUID, UUID) TO service_role;
