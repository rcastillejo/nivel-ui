-- ============================================================
-- Reservar y cancelar con plan en una sola operación (PRD planes-entrenamiento, hito 1)
--
-- Antes la Edge Function insertaba la reserva, luego descontaba la sesión y luego
-- guardaba program_id: tres llamadas que podían quedar a medias. Aquí cada caso
-- es una sola función: bloquea la fila del plan (FOR UPDATE), así dos reservas
-- simultáneas del mismo cliente se serializan, y si algo falla (p. ej. reserva
-- duplicada, 23505) no se descuenta nada.
--
-- Fechas automáticas (auto_dates = true):
--   - inicio = fecha en Lima de la reserva confirmada más temprana del plan;
--   - fin    = program_end_date(inicio, ...), inclusivo;
--   - una vez que el inicio llegó (<= hoy en Lima) ya no se mueve;
--   - sin reservas confirmadas el plan vuelve a 'pending' sin fechas.
-- Los programas con fechas fijas (auto_dates = false) no cambian de fechas.
--
-- Solo las llama el backend (service role); la sesión se devuelve aunque el
-- plan no esté 'active'.
-- ============================================================

-- Fin inclusivo: mes calendario para el catálogo, N días para "Otro"
CREATE OR REPLACE FUNCTION public.program_end_date(
  p_start     DATE,
  p_plan_type TEXT,
  p_months    INTEGER,
  p_days      INTEGER
)
RETURNS DATE
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_start IS NULL THEN NULL
    WHEN p_plan_type = 'custom' THEN p_start + p_days - 1
    ELSE (p_start + make_interval(months => p_months))::date - 1
  END;
$$;

CREATE OR REPLACE FUNCTION public.recompute_program_dates(p_program_id UUID)
RETURNS SETOF public.programs
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_plan  public.programs;
  v_today DATE := (now() AT TIME ZONE 'America/Lima')::date;
  v_first DATE;
BEGIN
  SELECT * INTO v_plan FROM public.programs WHERE id = p_program_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF NOT v_plan.auto_dates
     OR v_plan.status NOT IN ('pending', 'active')
     OR (v_plan.start_date IS NOT NULL AND v_plan.start_date <= v_today)
  THEN
    RETURN NEXT v_plan;
    RETURN;
  END IF;

  SELECT min((b.starts_at AT TIME ZONE 'America/Lima')::date)
  INTO v_first
  FROM public.bookings b
  WHERE b.program_id = v_plan.id
    AND b.status = 'confirmed';

  IF v_first IS NULL THEN
    UPDATE public.programs
    SET status = 'pending', start_date = NULL, end_date = NULL
    WHERE id = v_plan.id
    RETURNING * INTO v_plan;
  ELSE
    UPDATE public.programs
    SET status     = 'active',
        start_date = v_first,
        end_date   = public.program_end_date(v_first, v_plan.plan_type,
                                             v_plan.duration_months, v_plan.duration_days)
    WHERE id = v_plan.id
    RETURNING * INTO v_plan;
  END IF;

  RETURN NEXT v_plan;
END;
$$;

-- p_booking: la fila como la arma BookingMapper.toInsert (program_id se ignora).
-- Descuenta del plan vigente del cliente o, si no hay, del pendiente más antiguo.
-- Sin plan o sin sesiones la reserva se crea sin plan, como hasta hoy.
CREATE OR REPLACE FUNCTION public.book_with_program(p_booking JSONB)
RETURNS SETOF public.bookings
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_row     public.bookings := jsonb_populate_record(NULL::public.bookings, p_booking);
  v_plan    public.programs;
  v_plan_id UUID;
  v_booking public.bookings;
BEGIN
  IF coalesce(v_row.status, 'confirmed') = 'confirmed' THEN
    SELECT * INTO v_plan
    FROM public.programs
    WHERE client_ids @> jsonb_build_array(v_row.client_id::text)
      AND status IN ('active', 'pending')
    ORDER BY (status = 'active') DESC, created_at ASC
    LIMIT 1
    FOR UPDATE;

    IF FOUND AND v_plan.used_sessions < v_plan.total_sessions THEN
      v_plan_id := v_plan.id;
    END IF;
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

    PERFORM public.recompute_program_dates(v_plan_id);
  END IF;

  RETURN NEXT v_booking;
END;
$$;

-- Cancela la reserva confirmada del cliente y devuelve su sesión.
-- No devuelve filas si la reserva no existe, no es del cliente o ya no está confirmada.
-- Las reglas de anticipación las valida la Edge Function antes de llamar.
CREATE OR REPLACE FUNCTION public.cancel_booking_with_program(p_booking_id UUID, p_client_id UUID)
RETURNS SETOF public.bookings
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_booking public.bookings;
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
    UPDATE public.programs
    SET used_sessions = used_sessions - 1
    WHERE id = v_booking.program_id
      AND used_sessions > 0;

    PERFORM public.recompute_program_dates(v_booking.program_id);
  END IF;

  RETURN NEXT v_booking;
END;
$$;

-- SECURITY INVOKER (por defecto), como consume/restore_program_session.
REVOKE ALL ON FUNCTION public.recompute_program_dates(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.book_with_program(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cancel_booking_with_program(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recompute_program_dates(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.book_with_program(JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.cancel_booking_with_program(UUID, UUID) TO service_role;
