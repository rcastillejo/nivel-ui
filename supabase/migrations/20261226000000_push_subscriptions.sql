-- ============================================================
-- Suscripciones de avisos push (PRD avisos-reservas, hito 1)
--
-- Una fila por celular (endpoint) con sus claves de cifrado. La tabla no se
-- lee ni se escribe directo: solo con save_push_subscription y
-- delete_push_subscription, como el usuario de la sesión. Si otra persona
-- inicia sesión en el mismo celular y activa avisos, el celular pasa a ella.
-- El envío (hito 2) leerá la tabla con service_role.
--
-- Errores: P0001 con MESSAGE 'push:not_authenticated' | 'push:invalid'.
-- ============================================================

CREATE TABLE public.push_subscriptions (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint     TEXT        NOT NULL UNIQUE CHECK (endpoint LIKE 'https://%' AND length(endpoint) <= 2048),
  p256dh       TEXT        NOT NULL CHECK (length(p256dh) BETWEEN 1 AND 256),
  auth         TEXT        NOT NULL CHECK (length(auth) BETWEEN 1 AND 128),
  user_agent   TEXT        CHECK (user_agent IS NULL OR length(user_agent) <= 300),
  disabled_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.push_subscriptions IS
  'Celulares con avisos push activados. disabled_at NULL = activo. Se escribe solo con save/delete_push_subscription.';

CREATE INDEX push_subscriptions_user_id_idx ON public.push_subscriptions (user_id);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.push_subscriptions FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.push_subscriptions TO service_role;

-- Guarda o renueva el celular de la sesión actual
CREATE OR REPLACE FUNCTION public.save_push_subscription(
  p_endpoint   TEXT,
  p_p256dh     TEXT,
  p_auth       TEXT,
  p_user_agent TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user UUID := auth.uid();
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'push:not_authenticated';
  END IF;

  IF p_endpoint IS NULL OR p_endpoint NOT LIKE 'https://%' OR length(p_endpoint) > 2048
     OR coalesce(length(p_p256dh), 0) NOT BETWEEN 1 AND 256
     OR coalesce(length(p_auth), 0) NOT BETWEEN 1 AND 128 THEN
    RAISE EXCEPTION 'push:invalid';
  END IF;

  INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  VALUES (v_user, p_endpoint, p_p256dh, p_auth, left(nullif(p_user_agent, ''), 300))
  ON CONFLICT (endpoint) DO UPDATE
    SET user_id      = EXCLUDED.user_id,
        p256dh       = EXCLUDED.p256dh,
        auth         = EXCLUDED.auth,
        user_agent   = EXCLUDED.user_agent,
        disabled_at  = NULL,
        last_seen_at = now();
END $$;

-- Borra el celular si es de la sesión actual; true si borró algo
CREATE OR REPLACE FUNCTION public.delete_push_subscription(p_endpoint TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user UUID := auth.uid();
  v_count INT;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'push:not_authenticated';
  END IF;

  DELETE FROM public.push_subscriptions WHERE endpoint = p_endpoint AND user_id = v_user;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count > 0;
END $$;

REVOKE ALL ON FUNCTION public.save_push_subscription(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_push_subscription(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_push_subscription(TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_push_subscription(TEXT) TO authenticated, service_role;
