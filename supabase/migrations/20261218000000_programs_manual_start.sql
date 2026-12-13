-- ============================================================
-- Fecha de inicio manual (PRD planes-entrenamiento, hito 10)
--
-- El entrenador puede indicar la fecha de inicio al registrar o renovar un
-- plan. La app guarda el plan pendiente con start_date y end_date fijos y
-- auto_dates = false (sin fecha, todo sigue igual: empieza con la primera
-- reserva). recompute_program_dates ya no toca esos planes y
-- program_window_check ya usa sus fechas fijas.
--
-- 1. program_manual_start_due: el plan pendiente de inicio manual cuyo inicio
--    llegó y sin otro plan del cliente en curso (vigente o congelado con fin
--    desde hoy). Nunca hay dos planes en curso a la vez.
-- 2. refresh_program_status lo pasa a vigente antes de alternar congelado y
--    vencer, así que también vence si su fin ya pasó.
-- 3. freeze_program hace lo mismo antes de validar: se puede congelar en
--    cuanto empieza aunque aún no tenga reservas.
--
-- No modifica filas existentes.
-- ============================================================

CREATE OR REPLACE FUNCTION public.program_manual_start_due(p_plan public.programs, p_today DATE)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT p_plan.status = 'pending'
     AND NOT p_plan.auto_dates
     AND p_plan.start_date IS NOT NULL
     AND p_plan.start_date <= p_today
     AND NOT EXISTS (
       SELECT 1 FROM public.programs o
       WHERE o.id <> p_plan.id
         AND o.status IN ('active', 'frozen')
         AND (o.end_date IS NULL OR o.end_date >= p_today)
         AND o.client_ids ?| ARRAY(SELECT jsonb_array_elements_text(p_plan.client_ids)))
$$;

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

  -- Fecha de inicio manual: empieza ese día, sin esperar a la primera reserva
  IF public.program_manual_start_due(v_plan, p_today) THEN
    UPDATE public.programs SET status = 'active' WHERE id = v_plan.id RETURNING * INTO v_plan;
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

  -- Un plan de inicio manual que ya empezó puede seguir pendiente en la tabla hasta la siguiente
  -- reserva; se congela como el plan vigente que ya es
  IF public.program_manual_start_due(v_plan, v_today) THEN
    UPDATE public.programs SET status = 'active' WHERE id = v_plan.id RETURNING * INTO v_plan;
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

REVOKE ALL ON FUNCTION public.program_manual_start_due(public.programs, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.program_manual_start_due(public.programs, DATE) TO authenticated, service_role;
