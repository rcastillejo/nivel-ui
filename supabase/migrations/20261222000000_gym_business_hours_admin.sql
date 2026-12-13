-- ============================================================
-- Horario de atención editable por el administrador
-- (PRD horario-atencion-gym, hito 3)
--
-- 1. El horario tiene fecha de vigencia: cada versión son 7 filas con el
--    mismo effective_from y rige desde esa fecha hasta la versión siguiente.
--    El horario actual queda como la versión vigente desde 2000-01-01, sin
--    cambiar sus horas.
-- 2. gym_admins: permiso de administrador del gimnasio, aparte del rol. Nadie
--    lo recibe aquí; se da a mano con SQL (docs/horario-atencion.md).
-- 3. Solo un administrador guarda un horario, desde hoy (hora de Lima) o una
--    fecha futura; guardar otra vez la misma fecha la reemplaza. Cada cambio
--    queda en gym_business_hours_changes (quién, cuándo, desde cuándo, días).
-- 4. Antes de guardar, el administrador ve cuántas reservas confirmadas
--    quedarían fuera del horario propuesto. No se cancela ninguna.
-- 5. La disponibilidad del entrenador se juzga con el horario de su fecha.
--
-- Errores: P0001 con MESSAGE 'business_hours:not_admin' | 'business_hours:past_date'
-- | 'business_hours:invalid'.
--
-- No borra filas existentes.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Fecha de vigencia
-- ------------------------------------------------------------

ALTER TABLE public.gym_business_hours
  ADD COLUMN effective_from DATE NOT NULL DEFAULT DATE '2000-01-01';

ALTER TABLE public.gym_business_hours DROP CONSTRAINT gym_business_hours_pkey;
ALTER TABLE public.gym_business_hours ADD CONSTRAINT gym_business_hours_pkey PRIMARY KEY (effective_from, weekday);

COMMENT ON COLUMN public.gym_business_hours.effective_from IS
  'Desde qué fecha (hora de Lima) rige esta versión del horario, hasta la versión siguiente.';

-- Los 7 días del horario que rige en p_date; antes de la primera versión, la más antigua
CREATE OR REPLACE FUNCTION public.gym_business_hours_on(p_date DATE)
RETURNS SETOF public.gym_business_hours
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
  SELECT h.*
  FROM public.gym_business_hours h
  WHERE h.effective_from = COALESCE(
    (SELECT max(effective_from) FROM public.gym_business_hours WHERE effective_from <= p_date),
    (SELECT min(effective_from) FROM public.gym_business_hours)
  )
  ORDER BY h.weekday
$$;

REVOKE ALL ON FUNCTION public.gym_business_hours_on(DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gym_business_hours_on(DATE) TO authenticated, service_role;

-- ------------------------------------------------------------
-- 2. Administradores del gimnasio e historial
-- ------------------------------------------------------------

CREATE TABLE public.gym_admins (
  user_id    UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.gym_admins IS
  'Usuarios que administran el gimnasio (editan el horario de atención). Se da a mano con SQL.';

ALTER TABLE public.gym_admins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.gym_admins FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.gym_admins TO service_role;

CREATE TABLE public.gym_business_hours_changes (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  effective_from DATE        NOT NULL,
  days           JSONB       NOT NULL,
  changed_by     UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  changed_at     TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

COMMENT ON TABLE public.gym_business_hours_changes IS
  'Historial de cambios del horario de atención: quién, cuándo, desde qué fecha y el horario guardado.';

ALTER TABLE public.gym_business_hours_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.gym_business_hours_changes FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.gym_business_hours_changes TO service_role;

CREATE OR REPLACE FUNCTION public.is_gym_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.gym_admins WHERE user_id = auth.uid())
$$;

REVOKE ALL ON FUNCTION public.is_gym_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_gym_admin() TO authenticated, service_role;

-- ------------------------------------------------------------
-- 3. Validación de un horario propuesto (jsonb de 7 días)
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.gym_business_hours_parse(p_days JSONB)
RETURNS TABLE (weekday SMALLINT, is_open BOOLEAN, opens_at TIME, last_start_at TIME)
LANGUAGE plpgsql
IMMUTABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_day      JSONB;
  v_weekday  SMALLINT;
  v_open     BOOLEAN;
  v_opens    TIME;
  v_last     TIME;
  v_seen     SMALLINT[] := ARRAY[]::SMALLINT[];
  v_half     CONSTANT TEXT := '^([01][0-9]|2[0-3]):(00|30)(:00)?$';
BEGIN
  IF p_days IS NULL OR jsonb_typeof(p_days) <> 'array' OR jsonb_array_length(p_days) <> 7 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'business_hours:invalid';
  END IF;

  FOR v_day IN SELECT value FROM jsonb_array_elements(p_days) LOOP
    IF jsonb_typeof(v_day) <> 'object'
       OR jsonb_typeof(v_day -> 'weekday') IS DISTINCT FROM 'number'
       OR jsonb_typeof(v_day -> 'is_open') IS DISTINCT FROM 'boolean'
       OR (v_day ->> 'weekday') !~ '^[0-6]$' THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'business_hours:invalid';
    END IF;
    v_weekday := (v_day ->> 'weekday')::SMALLINT;
    v_open := (v_day ->> 'is_open')::BOOLEAN;
    IF v_weekday = ANY (v_seen) THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'business_hours:invalid';
    END IF;
    v_seen := v_seen || v_weekday;

    IF v_open THEN
      IF coalesce(v_day ->> 'opens_at', '') !~ v_half OR coalesce(v_day ->> 'last_start_at', '') !~ v_half THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'business_hours:invalid';
      END IF;
      v_opens := (v_day ->> 'opens_at')::TIME;
      v_last := (v_day ->> 'last_start_at')::TIME;
      IF v_opens > v_last THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'business_hours:invalid';
      END IF;
    ELSE
      -- Un día cerrado no lleva horas
      v_opens := NULL;
      v_last := NULL;
    END IF;

    weekday := v_weekday;
    is_open := v_open;
    opens_at := v_opens;
    last_start_at := v_last;
    RETURN NEXT;
  END LOOP;
END $$;

REVOKE ALL ON FUNCTION public.gym_business_hours_parse(JSONB) FROM PUBLIC, anon, authenticated;

-- Revisa el permiso y la fecha de vigencia (hoy en Lima o después)
CREATE OR REPLACE FUNCTION public.gym_business_hours_check_admin(p_effective_from DATE)
RETURNS VOID
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NOT public.is_gym_admin() THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'business_hours:not_admin';
  END IF;
  IF p_effective_from IS NULL OR p_effective_from < (now() AT TIME ZONE 'America/Lima')::DATE THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'business_hours:past_date';
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.gym_business_hours_check_admin(DATE) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- 4. Guardar, contar reservas que quedan fuera e historial
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.save_gym_business_hours(p_effective_from DATE, p_days JSONB)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id   UUID;
  v_days JSONB;
BEGIN
  PERFORM public.gym_business_hours_check_admin(p_effective_from);

  -- Valida antes de tocar nada
  SELECT jsonb_agg(jsonb_build_object(
           'weekday', n.weekday,
           'is_open', n.is_open,
           'opens_at', to_char(n.opens_at, 'HH24:MI'),
           'last_start_at', to_char(n.last_start_at, 'HH24:MI')
         ) ORDER BY n.weekday)
  INTO v_days
  FROM public.gym_business_hours_parse(p_days) n;

  -- La misma fecha se reemplaza
  DELETE FROM public.gym_business_hours h WHERE h.effective_from = p_effective_from;
  INSERT INTO public.gym_business_hours (effective_from, weekday, is_open, opens_at, last_start_at, updated_at)
  SELECT p_effective_from, n.weekday, n.is_open, n.opens_at, n.last_start_at, now()
  FROM public.gym_business_hours_parse(p_days) n;

  INSERT INTO public.gym_business_hours_changes (effective_from, days, changed_by)
  VALUES (p_effective_from, v_days, auth.uid())
  RETURNING id INTO v_id;

  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION public.save_gym_business_hours(DATE, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_gym_business_hours(DATE, JSONB) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.count_bookings_outside_business_hours(p_effective_from DATE, p_days JSONB)
RETURNS INTEGER
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_next  DATE;
  v_count INTEGER;
BEGIN
  PERFORM public.gym_business_hours_check_admin(p_effective_from);

  -- El horario propuesto rige hasta la versión siguiente ya programada
  SELECT min(h.effective_from) INTO v_next
  FROM public.gym_business_hours h
  WHERE h.effective_from > p_effective_from;

  WITH proposed AS (
    SELECT * FROM public.gym_business_hours_parse(p_days)
  ),
  confirmed AS (
    SELECT b.date,
           CASE WHEN b.time_slot ~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'
                THEN b.time_slot::TIME END AS slot
    FROM public.bookings b
    WHERE b.status = 'confirmed'
      AND b.date >= p_effective_from
      AND (v_next IS NULL OR b.date < v_next)
  )
  SELECT count(*)::INTEGER INTO v_count
  FROM confirmed c
  LEFT JOIN proposed d ON d.weekday = EXTRACT(DOW FROM c.date)::SMALLINT
  WHERE d.weekday IS NULL
     OR NOT d.is_open
     OR c.slot IS NULL
     OR c.slot < d.opens_at
     OR c.slot > d.last_start_at;

  RETURN v_count;
END $$;

REVOKE ALL ON FUNCTION public.count_bookings_outside_business_hours(DATE, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.count_bookings_outside_business_hours(DATE, JSONB) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.list_gym_business_hours_changes()
RETURNS TABLE (id UUID, changed_at TIMESTAMPTZ, effective_from DATE, changed_by_name TEXT, days JSONB)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_gym_admin() THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'business_hours:not_admin';
  END IF;

  RETURN QUERY
  SELECT c.id,
         c.changed_at,
         c.effective_from,
         COALESCE(
           p.full_name,
           (SELECT t.name FROM public.trainers t WHERE t.user_id = c.changed_by ORDER BY t.name LIMIT 1),
           p.email
         )::TEXT,
         c.days
  FROM public.gym_business_hours_changes c
  LEFT JOIN public.user_profiles p ON p.id = c.changed_by
  ORDER BY c.changed_at DESC, c.id;
END $$;

REVOKE ALL ON FUNCTION public.list_gym_business_hours_changes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_gym_business_hours_changes() TO authenticated, service_role;

-- ------------------------------------------------------------
-- 5. Disponibilidad del entrenador con el horario de su fecha
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.trainer_schedules_within_business_hours()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_hours public.gym_business_hours%ROWTYPE;
  v_time  TIME;
BEGIN
  IF NOT NEW.is_available THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_hours
  FROM public.gym_business_hours_on(NEW.date) h
  WHERE h.weekday = EXTRACT(DOW FROM NEW.date)::SMALLINT;

  BEGIN
    v_time := NEW.time_slot::TIME;
  EXCEPTION WHEN others THEN
    v_time := NULL;
  END;

  IF v_hours.weekday IS NULL
     OR NOT v_hours.is_open
     OR v_time IS NULL
     OR v_time < v_hours.opens_at
     OR v_time > v_hours.last_start_at THEN
    RAISE EXCEPTION 'outside_business_hours'
      USING ERRCODE = 'P0001',
            HINT = NEW.date::TEXT || ' ' || NEW.time_slot;
  END IF;

  RETURN NEW;
END $$;
