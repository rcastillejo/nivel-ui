-- Filas como las de producción antes de la migración 20261231000000:
-- un plan vigente cuyo fin ya pasó (sigue 'active' porque nadie reservó) y uno que sigue en fecha.
DO $$
DECLARE
  v_user    UUID;
  v_trainer UUID;
  v_old     UUID;
  v_ok      UUID;
BEGIN
  INSERT INTO auth.users DEFAULT VALUES RETURNING id INTO v_user;
  INSERT INTO public.trainers (user_id, name, email)
  VALUES (v_user, 'Test', 'qa4-trainer@test.local')
  RETURNING id INTO v_trainer;

  INSERT INTO auth.users DEFAULT VALUES RETURNING id INTO v_old;
  INSERT INTO auth.users DEFAULT VALUES RETURNING id INTO v_ok;

  INSERT INTO public.programs (name, trainer_id, client_ids, start_date, end_date,
                               total_sessions, used_sessions, status)
  VALUES
    ('qa4-vencido', v_trainer, jsonb_build_array(v_old::text),
     ((now() AT TIME ZONE 'America/Lima')::date - 60), ((now() AT TIME ZONE 'America/Lima')::date - 10),
     12, 0, 'active'),
    ('qa4-vigente', v_trainer, jsonb_build_array(v_ok::text),
     ((now() AT TIME ZONE 'America/Lima')::date - 5), ((now() AT TIME ZONE 'America/Lima')::date + 25),
     12, 0, 'active');
END $$;
