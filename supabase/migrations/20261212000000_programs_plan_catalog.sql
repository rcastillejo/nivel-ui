-- ============================================================
-- programs: planes por catálogo (PRD planes-entrenamiento, hito 1)
--
-- - plan_type           : monthly | bimonthly | quarterly | custom ("Otro").
-- - duration_months     : duración de los planes de catálogo (mes calendario).
-- - duration_days       : duración del plan "Otro".
-- - freeze_days_allowed : días de freezing que incluye el plan (se usan en el hito 4).
-- - purchased_at        : fecha de compra.
-- - auto_dates          : true = el inicio es la primera reserva y el fin se calcula
--                         (recompute_program_dates). false = fechas fijas, como hasta hoy.
-- - status              : añade 'pending' (comprado, sin reservas) y 'frozen' (hito 4).
-- - start_date/end_date : opcionales solo mientras el plan está pendiente; el fin es inclusivo.
--
-- Migración ADITIVA y retrocompatible: la app actual sigue creando programas
-- activos con fechas fijas (plan_type 'custom', auto_dates false).
-- Atómica: si alguna sentencia falla no queda nada a medias.
-- ============================================================

ALTER TABLE public.programs
  ADD COLUMN plan_type           TEXT    NOT NULL DEFAULT 'custom'
                                         CHECK (plan_type IN ('monthly', 'bimonthly', 'quarterly', 'custom')),
  ADD COLUMN duration_months     INTEGER CHECK (duration_months > 0),
  ADD COLUMN duration_days       INTEGER CHECK (duration_days > 0),
  ADD COLUMN freeze_days_allowed INTEGER NOT NULL DEFAULT 0 CHECK (freeze_days_allowed >= 0),
  ADD COLUMN purchased_at        DATE    NOT NULL DEFAULT current_date,
  ADD COLUMN auto_dates          BOOLEAN NOT NULL DEFAULT false;

-- Backfill de los programas existentes (todos con fechas fijas).
-- `supabase db push` no lleva JWT, así que guard_client_program_update trataría esta
-- actualización como la de un cliente y la rechazaría: se desactiva solo para el
-- backfill, dentro de la transacción de la migración.
ALTER TABLE public.programs DISABLE TRIGGER trg_guard_client_program_update;

UPDATE public.programs
SET purchased_at  = created_at::date,
    duration_days = end_date - start_date + 1;

ALTER TABLE public.programs ENABLE TRIGGER trg_guard_client_program_update;

-- Se quitan por su definición (no por nombre) el CHECK de estado y el de
-- end_date > start_date de la migración inicial.
DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.programs'::regclass
      AND contype = 'c'
      AND (pg_get_constraintdef(oid) ILIKE '%end_date > start_date%'
           OR pg_get_constraintdef(oid) ILIKE '%status = ANY%')
  LOOP
    EXECUTE format('ALTER TABLE public.programs DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.programs
  ALTER COLUMN start_date DROP NOT NULL,
  ALTER COLUMN end_date   DROP NOT NULL,
  ADD CONSTRAINT programs_status_check
    CHECK (status IN ('pending', 'active', 'frozen', 'inactive', 'expired')),
  -- Solo un plan pendiente puede no tener fechas
  ADD CONSTRAINT programs_dates_required_check
    CHECK (status = 'pending' OR (start_date IS NOT NULL AND end_date IS NOT NULL)),
  -- El fin es inclusivo: un plan de un día empieza y termina el mismo día
  ADD CONSTRAINT programs_dates_order_check
    CHECK (end_date >= start_date),
  -- Cada tipo de plan lleva su duración; un "Otro" con fechas fijas puede no tenerla
  ADD CONSTRAINT programs_plan_duration_check
    CHECK (
      (plan_type = 'custom' AND (duration_days IS NOT NULL OR NOT auto_dates))
      OR (plan_type <> 'custom' AND duration_months IS NOT NULL)
    );
