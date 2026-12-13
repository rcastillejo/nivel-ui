-- ============================================================
-- Hito 9: los planes duran 30, 60 o 90 días (no meses calendario)
--
-- El gimnasio define la duración en días: Mensual 30, Bimensual 60,
-- Trimestral 90 (los dúo según su plan base) y Especial 30, contando el
-- día de inicio (la primera reserva). Solo cambia la regla del fin: esta
-- migración no toca filas. Un plan con fechas automáticas que ya empezó
-- toma el nuevo fin la próxima vez que recompute_program_dates lo calcula
-- (al reservar o cancelar); los de fechas fijas no cambian.
-- ============================================================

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
    ELSE p_start + p_months * 30 - 1
  END;
$$;
