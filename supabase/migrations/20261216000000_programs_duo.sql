-- ============================================================
-- Plan dúo (PRD planes-entrenamiento, hito 5)
--
-- El gimnasio vende planes dúo mensuales y trimestrales: el plan es de un
-- cliente registrado (el representante) y del acompañante solo se guarda su
-- nombre, opcional, porque no tiene cuenta. Cada reserva del plan cubre a las
-- dos personas, descuenta una sesión al representante y ocupa 2 cupos del gym
-- (el aforo se valida en la app, BookingModel). El dúo es solo para
-- entrenamientos: no sirve en el gabinete.
--
-- 1. programs.is_duo y programs.companion_name, con CHECK: dúo solo mensual o
--    trimestral y con un cliente; el acompañante solo en dúo y hasta 80
--    caracteres. Los programas existentes quedan con is_duo = false.
-- 2. bookings.is_duo: la reserva salió de un plan dúo (cuenta 2 cupos).
-- 3. pick_program_for_booking recibe la zona (p_zone, por defecto 'gym'): un
--    plan dúo no es candidato fuera del gym. Con bloqueo, si era lo único que
--    servía, falla con P0001 'plan_required:gym_only'; sin bloqueo la reserva
--    sigue sin plan, como cualquier reserva sin plan usable.
-- 4. book_with_program pasa la zona y marca is_duo según el plan elegido.
-- 5. reschedule_booking_with_program: una cita dúo no se mueve fuera del gym,
--    con o sin bloqueo ('plan_required:gym_only'). is_duo no cambia.
--
-- book_with_program y reschedule_booking_with_program conservan su firma (y sus
-- permisos). pick_program_for_booking cambia de firma: se borra la anterior.
-- ============================================================

ALTER TABLE public.programs
  ADD COLUMN IF NOT EXISTS is_duo BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS companion_name TEXT;

ALTER TABLE public.programs
  ADD CONSTRAINT programs_duo_plan_type CHECK (NOT is_duo OR plan_type IN ('monthly', 'quarterly')),
  ADD CONSTRAINT programs_duo_one_client CHECK (NOT is_duo OR jsonb_array_length(client_ids) = 1),
  ADD CONSTRAINT programs_companion_only_duo CHECK (companion_name IS NULL OR is_duo),
  ADD CONSTRAINT programs_companion_length CHECK (companion_name IS NULL OR char_length(companion_name) BETWEEN 1 AND 80);

COMMENT ON COLUMN public.programs.is_duo IS
  'Plan dúo: un representante (client_ids) y un acompañante sin cuenta; solo gym, 2 cupos por reserva.';
COMMENT ON COLUMN public.programs.companion_name IS
  'Nombre opcional del acompañante del dúo (no es cliente registrado).';

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS is_duo BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.bookings.is_duo IS
  'La reserva salió de un plan dúo: cubre a dos personas y ocupa 2 cupos del gym.';

DROP FUNCTION IF EXISTS public.pick_program_for_booking(UUID, DATE, BOOLEAN);

CREATE OR REPLACE FUNCTION public.pick_program_for_booking(
  p_client_id    UUID,
  p_date         DATE,
  p_require_plan BOOLEAN,
  p_zone         TEXT DEFAULT 'gym'
)
RETURNS UUID
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_id       UUID;
  v_plan     public.programs;
  v_check    RECORD;
  v_reason   TEXT;
  v_hint     TEXT;
  v_fallback UUID;
  v_freeze   JSONB;
BEGIN
  -- Los planes que ya pasaron su fin o agotaron sesiones dejan de ser vigentes,
  -- y los congelados cambian de estado según el día
  FOR v_id IN
    SELECT id FROM public.programs
    WHERE client_ids @> jsonb_build_array(p_client_id::text) AND status IN ('active', 'frozen')
  LOOP
    PERFORM public.refresh_program_status(v_id);
  END LOOP;

  FOR v_plan IN
    SELECT * FROM public.programs
    WHERE client_ids @> jsonb_build_array(p_client_id::text)
      AND status IN ('active', 'frozen', 'pending')
    ORDER BY (status IN ('active', 'frozen')) DESC, created_at ASC
    FOR UPDATE
  LOOP
    -- El plan dúo es solo para entrenamientos en el gym
    IF v_plan.is_duo AND p_zone IS DISTINCT FROM 'gym' THEN
      v_reason := coalesce(v_reason, 'gym_only');
      CONTINUE;
    END IF;

    -- Un día congelado del plan en curso no admite reservas, con o sin bloqueo
    v_freeze := public.program_freeze_at(v_plan.freezes, p_date);
    IF v_freeze IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'plan_required:frozen',
        HINT = (v_freeze->>'start') || ',' || (v_freeze->>'end');
    END IF;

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

-- p_booking: la fila como la arma BookingMapper.toInsert (program_id e is_duo se ignoran).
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
                               program_id, is_duo)
  VALUES (v_row.client_id, v_row.trainer_id, v_row.trainer_name, v_row.date, v_row.time_slot,
          coalesce(v_row.duration_minutes, 60), v_row.zone, coalesce(v_row.status, 'confirmed'),
          v_row.starts_at, v_row.client_timezone, v_plan_id, coalesce(v_duo, false))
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
  v_date    DATE := public.booking_lima_date(v_target.starts_at, v_target.date);
  v_booking public.bookings;
  v_plan    public.programs;
  v_check   RECORD;
  v_freeze  JSONB;
BEGIN
  SELECT * INTO v_booking FROM public.bookings
  WHERE id = p_booking_id AND client_id = p_client_id AND status = 'confirmed'
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF v_booking.program_id IS NOT NULL THEN
    SELECT * INTO v_plan FROM public.programs WHERE id = v_booking.program_id FOR UPDATE;
  END IF;

  -- Con o sin bloqueo, una cita dúo no sale del gym
  IF (v_booking.is_duo OR coalesce(v_plan.is_duo, false)) AND v_target.zone IS DISTINCT FROM 'gym' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'plan_required:gym_only';
  END IF;

  -- Con o sin bloqueo, no se mueve una cita a un día congelado de su plan
  v_freeze := public.program_freeze_at(v_plan.freezes, v_date);
  IF v_freeze IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'plan_required:frozen',
      HINT = (v_freeze->>'start') || ',' || (v_freeze->>'end');
  END IF;

  IF p_require_plan THEN
    IF v_plan.id IS NULL OR v_plan.status NOT IN ('active', 'frozen', 'pending') THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'plan_required:no_plan';
    END IF;

    SELECT * INTO v_check FROM public.program_window_check(v_plan, v_date, v_booking.id);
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

-- Permisos: solo el backend (service_role), como las demás funciones de reservas
REVOKE ALL ON FUNCTION public.pick_program_for_booking(UUID, DATE, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pick_program_for_booking(UUID, DATE, BOOLEAN, TEXT) TO service_role;
