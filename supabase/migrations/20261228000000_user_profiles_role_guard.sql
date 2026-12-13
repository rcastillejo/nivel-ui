-- ============================================================
-- Rol del perfil: solo lo decide la lista de entrenadores o el backend
--
-- Antes:
--   * La política "user_profiles: own update" dejaba que cualquier cuenta con
--     sesión cambiara su propia columna role (de cliente a entrenador).
--   * handle_new_user tomaba el rol de raw_user_meta_data, que manda quien se
--     registra: registrarse con {"role":"trainer"} daba rol de entrenador.
--
-- Ahora:
--   * Alta: entrenador solo si el correo es de un entrenador activo; si no, cliente.
--   * Con sesión (authenticated/anon): no se puede cambiar el rol propio, y al
--     crear el perfil por la app el rol sale de la misma regla.
--   * El backend (service_role) y las funciones del dueño siguen pudiendo
--     cambiar el rol.
-- ============================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  derived_role TEXT := 'client';
BEGIN
  IF EXISTS (SELECT 1 FROM public.trainers t WHERE t.email = NEW.email AND t.is_active) THEN
    derived_role := 'trainer';
  END IF;

  INSERT INTO public.user_profiles (id, role, email, full_name)
  VALUES (NEW.id, derived_role, NEW.email, NEW.raw_user_meta_data->>'full_name')
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

-- Corre con los permisos de quien escribe (SECURITY INVOKER) para saber si es
-- una cuenta con sesión: dentro de una función SECURITY DEFINER current_user es
-- el dueño y la regla no aplica.
CREATE OR REPLACE FUNCTION public.guard_user_profile_role()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.role := CASE
      WHEN EXISTS (SELECT 1 FROM public.trainers t
                   WHERE t.email = auth.jwt()->>'email' AND t.is_active)
      THEN 'trainer' ELSE 'client' END;
  ELSIF NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION 'perfil: no puedes cambiar tu rol' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_user_profile_role ON public.user_profiles;
CREATE TRIGGER guard_user_profile_role
  BEFORE INSERT OR UPDATE OF role ON public.user_profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_user_profile_role();
