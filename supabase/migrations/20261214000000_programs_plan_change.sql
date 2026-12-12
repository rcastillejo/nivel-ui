-- ============================================================
-- Cambio de plan al terminar (PRD planes-entrenamiento, hito 3)
--
-- 1. programs.ended_early_on: el día en que el entrenador terminó el plan
--    antes de tiempo. Ese plan queda vencido con fin en ese día y no vuelve a
--    vigente al cancelar una de sus citas (las citas futuras se mantienen).
--    recompute_program_dates y refresh_program_status no tocan planes
--    vencidos, así que sus fechas no se recalculan.
--
-- 2. pick_program_for_booking: con el bloqueo apagado también elige el primer
--    plan usable (con sesiones y con la fecha dentro de su periodo), de modo
--    que el cliente pasa al plan siguiente (pendiente) cuando el actual no le
--    sirve. Si ninguno es usable se mantiene lo del hito 1: el primero con
--    sesiones, y si no hay, la reserva queda sin plan. Con el bloqueo
--    encendido no cambia.
--
-- Mismas firmas que en 20261213000000_programs_require_plan.sql, así que se
-- conservan los permisos (solo service_role).
-- ============================================================

ALTER TABLE public.programs ADD COLUMN IF NOT EXISTS ended_early_on DATE;

COMMENT ON COLUMN public.programs.ended_early_on IS
  'Día (Lima) en que el entrenador terminó el plan antes de tiempo; NULL si no se terminó así.';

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
  v_hint     TEXT;
  v_fallback UUID;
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
    IF v_plan.used_sessions >= v_plan.total_sessions THEN
      v_reason := coalesce(v_reason, 'no_sessions');
      CONTINUE;
    END IF;

    -- Sin bloqueo, el primero con sesiones queda de respaldo (como en el hito 1)
    v_fallback := coalesce(v_fallback, v_plan.id);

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
    RETURN v_fallback;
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
       AND v_plan.ended_early_on IS NULL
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
