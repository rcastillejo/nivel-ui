-- ============================================================
-- Freezing (PRD planes-entrenamiento, hito 4)
--
-- 1. programs.freezes: periodos congelados del plan, como arreglo JSON de
--    {"start": "YYYY-MM-DD", "end": "YYYY-MM-DD"} (ambos días incluidos).
--
-- 2. freeze_program(plan, inicio, días): el entrenador congela un plan en curso
--    ('active' o 'frozen') que ya empezó. Cada plan incluye freeze_days_allowed
--    días (mensual 7, bimestral 10, trimestral 14, "Otro" 0) y se pueden partir
--    en varios periodos que no se solapen. Congelar:
--      - extiende end_date en los días congelados;
--      - cancela las citas confirmadas del plan dentro del periodo y devuelve
--        sus sesiones;
--      - deja el plan 'frozen' si el periodo empieza hoy.
--    Falla con P0001 'freeze:<motivo>': not_found, not_started, not_ongoing,
--    no_freeze_days, too_many_days, start_in_past, start_after_end, overlap.
--    Devuelve {"program": <fila>, "cancelled": <n>}.
--    SECURITY INVOKER: la llama el entrenador desde la app y RLS limita qué
--    planes y citas puede tocar. No llama funciones que solo tiene service_role.
--
-- 3. refresh_program_status: un plan pasa a 'frozen' mientras hoy está dentro
--    de un periodo congelado y vuelve a 'active' al terminar. No vence mientras
--    está congelado.
--
-- 4. Reservar o reprogramar en un día congelado del plan falla con
--    'plan_required:frozen' (HINT: "inicio,fin"), con o sin bloqueo. Fuera de
--    esos días el plan congelado se usa como uno vigente.
-- ============================================================

ALTER TABLE public.programs
  ADD COLUMN IF NOT EXISTS freezes JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(freezes) = 'array');

COMMENT ON COLUMN public.programs.freezes IS
  'Periodos congelados del plan: [{"start": fecha, "end": fecha}], días incluidos (Lima).';

-- Periodo congelado que contiene p_date, o NULL.
CREATE OR REPLACE FUNCTION public.program_freeze_at(p_freezes JSONB, p_date DATE)
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT f
  FROM jsonb_array_elements(coalesce(p_freezes, '[]'::jsonb)) AS f
  WHERE p_date BETWEEN (f->>'start')::date AND (f->>'end')::date
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.freeze_program(p_program_id UUID, p_start DATE, p_days INTEGER)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_plan      public.programs;
  v_today     DATE := (now() AT TIME ZONE 'America/Lima')::date;
  v_end       DATE;
  v_used_days INTEGER;
  v_cancelled INTEGER;
BEGIN
  SELECT * INTO v_plan FROM public.programs WHERE id = p_program_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'freeze:not_found';
  END IF;

  IF v_plan.status = 'pending'
     OR (v_plan.status IN ('active', 'frozen')
         AND (v_plan.start_date IS NULL OR v_plan.start_date > v_today)) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'freeze:not_started';
  END IF;
  IF v_plan.status NOT IN ('active', 'frozen') OR v_plan.end_date IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'freeze:not_ongoing';
  END IF;
  IF v_plan.freeze_days_allowed <= 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'freeze:no_freeze_days';
  END IF;

  SELECT coalesce(sum(((f->>'end')::date - (f->>'start')::date) + 1), 0)
  INTO v_used_days
  FROM jsonb_array_elements(v_plan.freezes) AS f;

  IF p_days IS NULL OR p_days < 1 OR v_used_days + p_days > v_plan.freeze_days_allowed THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'freeze:too_many_days';
  END IF;
  IF p_start IS NULL OR p_start < v_today THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'freeze:start_in_past';
  END IF;
  IF p_start > v_plan.end_date THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'freeze:start_after_end';
  END IF;

  v_end := p_start + p_days - 1;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_plan.freezes) AS f
    WHERE p_start <= (f->>'end')::date AND v_end >= (f->>'start')::date)
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'freeze:overlap';
  END IF;

  WITH cancelled AS (
    UPDATE public.bookings b
    SET status = 'cancelled'
    WHERE b.program_id = v_plan.id
      AND b.status = 'confirmed'
      AND coalesce((b.starts_at AT TIME ZONE 'America/Lima')::date, b.date) BETWEEN p_start AND v_end
    RETURNING 1)
  SELECT count(*) INTO v_cancelled FROM cancelled;

  UPDATE public.programs
  SET end_date      = end_date + p_days,
      used_sessions = greatest(0, used_sessions - v_cancelled),
      freezes       = freezes || jsonb_build_array(jsonb_build_object('start', p_start, 'end', v_end)),
      status        = CASE WHEN p_start <= v_today THEN 'frozen' ELSE status END
  WHERE id = v_plan.id
  RETURNING * INTO v_plan;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'freeze:not_found';
  END IF;

  RETURN jsonb_build_object('program', to_jsonb(v_plan), 'cancelled', v_cancelled);
END;
$$;

-- Recalcula fechas, alterna vigente/congelado según el día y marca el plan
-- como vencido si corresponde (un plan congelado no vence).
CREATE OR REPLACE FUNCTION public.refresh_program_status(
  p_program_id UUID,
  p_today      DATE DEFAULT (now() AT TIME ZONE 'America/Lima')::date
)
RETURNS public.programs
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_plan   public.programs;
  v_frozen BOOLEAN;
BEGIN
  PERFORM public.recompute_program_dates(p_program_id);

  SELECT * INTO v_plan FROM public.programs WHERE id = p_program_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_plan.status IN ('active', 'frozen') THEN
    v_frozen := public.program_freeze_at(v_plan.freezes, p_today) IS NOT NULL;
    IF v_frozen AND v_plan.status = 'active' THEN
      UPDATE public.programs SET status = 'frozen' WHERE id = v_plan.id RETURNING * INTO v_plan;
    ELSIF NOT v_frozen AND v_plan.status = 'frozen' THEN
      UPDATE public.programs SET status = 'active' WHERE id = v_plan.id RETURNING * INTO v_plan;
    END IF;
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

-- Permisos: las funciones del backend siguen solo para service_role (mismas
-- firmas, se conservan). freeze_program la llama el entrenador desde la app.
REVOKE ALL ON FUNCTION public.program_freeze_at(JSONB, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.program_freeze_at(JSONB, DATE) TO service_role;

REVOKE ALL ON FUNCTION public.freeze_program(UUID, DATE, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.freeze_program(UUID, DATE, INTEGER) TO authenticated, service_role;
