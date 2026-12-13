-- ============================================================
-- Extensión de freezing por el entrenador (PRD planes-entrenamiento, hito 11)
--
-- freeze_program(plan, inicio, días, extensión, nota):
--   - El congelamiento gasta primero los días incluidos que le quedan al plan
--     (freeze_days_allowed menos los ya usados; los días de extensión no cuentan).
--   - Si los días pasan lo que queda, sin p_extension falla como antes
--     ('freeze:too_many_days', o 'freeze:no_freeze_days' si el plan no incluye días).
--   - Con p_extension el entrenador aprueba el resto como extensión, por cualquier
--     motivo; exige una nota de 1 a 200 caracteres ('freeze:note_required'). El periodo
--     se guarda entero con "extension_days" (días que pasan lo incluido) y "note".
--   - Las demás reglas no cambian: inicio hoy o después y antes del fin, sin cruce,
--     cancela las citas del periodo y corre el fin del plan todos los días congelados.
--   - Un periodo dentro de lo incluido se guarda como antes: {"start", "end"}.
--
-- La firma anterior (3 argumentos) se reemplaza; los dos nuevos tienen valor por
-- defecto, así que las llamadas existentes siguen funcionando igual.
-- ============================================================

DROP FUNCTION IF EXISTS public.freeze_program(UUID, DATE, INTEGER);

CREATE FUNCTION public.freeze_program(
  p_program_id UUID,
  p_start      DATE,
  p_days       INTEGER,
  p_extension  BOOLEAN DEFAULT false,
  p_note       TEXT    DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_plan      public.programs;
  v_today     DATE := (now() AT TIME ZONE 'America/Lima')::date;
  v_end       DATE;
  v_used_days INTEGER;
  v_left      INTEGER;
  v_extra     INTEGER := 0;
  v_note      TEXT := btrim(p_note);
  v_period    JSONB;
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
  -- Sin extensión, un plan sin días incluidos no se congela (como en el hito 4)
  IF NOT coalesce(p_extension, false) AND v_plan.freeze_days_allowed <= 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'freeze:no_freeze_days';
  END IF;

  -- Días incluidos ya usados: los de extensión no cuentan
  SELECT coalesce(sum(((f->>'end')::date - (f->>'start')::date) + 1
                      - coalesce((f->>'extension_days')::int, 0)), 0)
  INTO v_used_days
  FROM jsonb_array_elements(v_plan.freezes) AS f;
  v_left := greatest(0, v_plan.freeze_days_allowed - v_used_days);

  IF p_days IS NULL OR p_days < 1 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'freeze:too_many_days';
  END IF;
  IF p_days > v_left THEN
    IF NOT coalesce(p_extension, false) THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'freeze:too_many_days';
    END IF;
    IF v_note IS NULL OR v_note = '' OR char_length(v_note) > 200 THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'freeze:note_required';
    END IF;
    v_extra := p_days - v_left;
  END IF;
  IF p_start IS NULL OR p_start < v_today THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'freeze:start_in_past';
  END IF;
  IF p_start > v_plan.end_date THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'freeze:start_after_end';
  END IF;

  v_end := p_start + p_days - 1;
  v_period := jsonb_build_object('start', p_start, 'end', v_end);
  IF v_extra > 0 THEN
    v_period := v_period || jsonb_build_object('extension_days', v_extra, 'note', v_note);
  END IF;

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
      freezes       = freezes || jsonb_build_array(v_period),
      status        = CASE WHEN p_start <= v_today THEN 'frozen' ELSE status END
  WHERE id = v_plan.id
  RETURNING * INTO v_plan;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'freeze:not_found';
  END IF;

  RETURN jsonb_build_object('program', to_jsonb(v_plan), 'cancelled', v_cancelled);
END;
$$;

REVOKE ALL ON FUNCTION public.freeze_program(UUID, DATE, INTEGER, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.freeze_program(UUID, DATE, INTEGER, BOOLEAN, TEXT) TO authenticated, service_role;
