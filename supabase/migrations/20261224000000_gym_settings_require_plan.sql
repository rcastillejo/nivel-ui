-- ============================================================
-- Exigir plan para reservar, desde la app (PRD planes-entrenamiento, hito 12)
--
-- 1. gym_settings: una sola fila con los ajustes del gimnasio. require_plan
--    nace apagado, igual que el secreto BOOKINGS_REQUIRE_PLAN que reemplaza.
-- 2. gym_require_plan(): lectura para usuarios autenticados y para la función
--    `bookings` (service_role), que la consulta en cada reserva.
-- 3. set_gym_require_plan(p_enabled): solo un administrador del gimnasio
--    (is_gym_admin(), PRD horario-atencion-gym hito 3). Guarda quién y cuándo,
--    y deja cada cambio en gym_settings_changes.
--
-- Errores: P0001 con MESSAGE 'gym_settings:not_admin' | 'gym_settings:invalid'.
--
-- No cambia reservas ni planes existentes.
-- ============================================================

CREATE TABLE public.gym_settings (
  id           BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  require_plan BOOLEAN NOT NULL DEFAULT false,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by   UUID REFERENCES auth.users (id) ON DELETE SET NULL
);

COMMENT ON TABLE public.gym_settings IS
  'Ajustes del gimnasio (una sola fila). require_plan: reservar y reprogramar exigen un plan vigente.';

INSERT INTO public.gym_settings (id, require_plan) VALUES (true, false);

ALTER TABLE public.gym_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.gym_settings FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.gym_settings TO service_role;

CREATE TABLE public.gym_settings_changes (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  require_plan BOOLEAN NOT NULL,
  changed_by   UUID REFERENCES auth.users (id) ON DELETE SET NULL,
  changed_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.gym_settings_changes IS
  'Historial de cambios de los ajustes del gimnasio: quién, cuándo y el valor guardado.';

ALTER TABLE public.gym_settings_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.gym_settings_changes FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.gym_settings_changes TO service_role;

-- Si falta la fila (no debería), se toma como apagado: el comportamiento de siempre
CREATE OR REPLACE FUNCTION public.gym_require_plan()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((SELECT require_plan FROM public.gym_settings WHERE id), false)
$$;

REVOKE ALL ON FUNCTION public.gym_require_plan() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gym_require_plan() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_gym_require_plan(p_enabled BOOLEAN)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_gym_admin() THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'gym_settings:not_admin';
  END IF;
  IF p_enabled IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'gym_settings:invalid';
  END IF;

  INSERT INTO public.gym_settings (id, require_plan, updated_at, updated_by)
  VALUES (true, p_enabled, now(), auth.uid())
  ON CONFLICT (id) DO UPDATE
    SET require_plan = EXCLUDED.require_plan,
        updated_at = EXCLUDED.updated_at,
        updated_by = EXCLUDED.updated_by;

  INSERT INTO public.gym_settings_changes (require_plan, changed_by) VALUES (p_enabled, auth.uid());

  RETURN p_enabled;
END;
$$;

REVOKE ALL ON FUNCTION public.set_gym_require_plan(BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_gym_require_plan(BOOLEAN) TO authenticated, service_role;
