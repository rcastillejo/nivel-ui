-- Da el permiso de administrador del gimnasio (horario de atención y configuración
-- del sistema) a la cuenta ricardo@nivel.gym, a pedido de Ricardo.
-- Idempotente: si la cuenta no existe o ya es administradora, no cambia nada.
DO $$
DECLARE
  granted integer;
BEGIN
  INSERT INTO public.gym_admins (user_id)
  SELECT id FROM auth.users WHERE lower(email) = 'ricardo@nivel.gym'
  ON CONFLICT (user_id) DO NOTHING;

  GET DIAGNOSTICS granted = ROW_COUNT;

  RAISE NOTICE 'gym_admins: % fila(s) nuevas para ricardo@nivel.gym (total admins: %)',
    granted, (SELECT count(*) FROM public.gym_admins);
END
$$;
