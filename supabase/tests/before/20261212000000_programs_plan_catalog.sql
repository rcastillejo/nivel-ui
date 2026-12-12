-- Datos como los de producción antes de aplicar 20261212000000_programs_plan_catalog.sql:
-- programas con fechas fijas, creados por la app actual. Se aplica sin JWT, igual que
-- `supabase db push`, para comprobar que el backfill pasa el trigger
-- guard_client_program_update.
INSERT INTO auth.users (id) VALUES ('0b0b0b0b-0000-0000-0000-000000000001');
INSERT INTO public.trainers (id, user_id, name, email)
VALUES ('0b0b0b0b-0000-0000-0000-0000000000a1', '0b0b0b0b-0000-0000-0000-000000000001',
        'Legacy', 'legacy-trainer@test.local');

INSERT INTO public.programs (id, name, trainer_id, client_ids, start_date, end_date,
                             total_sessions, used_sessions, status, created_at)
VALUES
  ('0b0b0b0b-0000-0000-0000-0000000000b1', 'Vigente', '0b0b0b0b-0000-0000-0000-0000000000a1', '[]',
   '2026-11-01', '2026-11-30', 12, 5, 'active', '2026-10-28 15:00+00'),
  ('0b0b0b0b-0000-0000-0000-0000000000b2', 'Vencido', '0b0b0b0b-0000-0000-0000-0000000000a1', '[]',
   '2026-09-01', '2026-10-01', 8, 8, 'expired', '2026-08-30 15:00+00');
