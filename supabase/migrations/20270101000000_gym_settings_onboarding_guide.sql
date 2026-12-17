-- ============================================================
-- Guía de primeros pasos: la enciende el administrador (PRD guia-primeros-pasos)
--
-- 1. gym_settings.onboarding_guide_enabled nace apagado: la guía no se muestra
--    a nadie hasta que un administrador del gimnasio la active desde la app.
-- 2. gym_onboarding_guide_enabled(): lectura para usuarios autenticados
--    (clientes y entrenadores deciden con ella si muestran la guía).
-- 3. set_gym_onboarding_guide_enabled(p_enabled): solo un administrador del
--    gimnasio (is_gym_admin()). Guarda quién y cuándo.
--
-- Errores: P0001 con MESSAGE 'gym_settings:not_admin' | 'gym_settings:invalid'.
--
-- No cambia reservas, planes ni el ajuste require_plan.
-- ============================================================

ALTER TABLE public.gym_settings
  ADD COLUMN onboarding_guide_enabled BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.gym_settings.onboarding_guide_enabled IS
  'Si la guía de primeros pasos se muestra a clientes y entrenadores. Apagada por defecto.';

-- Si falta la fila (no debería), se toma como apagada
CREATE OR REPLACE FUNCTION public.gym_onboarding_guide_enabled()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((SELECT onboarding_guide_enabled FROM public.gym_settings WHERE id), false)
$$;

REVOKE ALL ON FUNCTION public.gym_onboarding_guide_enabled() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gym_onboarding_guide_enabled() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_gym_onboarding_guide_enabled(p_enabled BOOLEAN)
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

  INSERT INTO public.gym_settings (id, onboarding_guide_enabled, updated_at, updated_by)
  VALUES (true, p_enabled, now(), auth.uid())
  ON CONFLICT (id) DO UPDATE
    SET onboarding_guide_enabled = EXCLUDED.onboarding_guide_enabled,
        updated_at = EXCLUDED.updated_at,
        updated_by = EXCLUDED.updated_by;

  RETURN p_enabled;
END;
$$;

REVOKE ALL ON FUNCTION public.set_gym_onboarding_guide_enabled(BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_gym_onboarding_guide_enabled(BOOLEAN) TO authenticated, service_role;
