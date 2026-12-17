# Seguridad de las funciones SQL (RPC)

Qué funciones de la base de datos puede ejecutar cada rol y por qué. Se revisa con el linter de Supabase (`get_issues` o el panel, sección Advisors) y lo vigila `supabase/tests/security_hardening.test.sql`.

## Reglas

- Toda función `SECURITY DEFINER` de `public` lleva `SET search_path = pg_catalog, public` (o la cadena vacía si califica todos sus nombres). La prueba falla si una función nueva lo olvida. Un `CREATE OR REPLACE` que omita el `SET` también lo borra.
- Cada función declara sus `GRANT` y `REVOKE`. El permiso por defecto de `PUBLIC` no se usa como permiso.
- Las funciones de trigger no se ejecutan como RPC: el permiso se comprueba al crear el trigger, no al dispararlo.
- Una migración nueva lleva un timestamp posterior a la última existente.

## Quién ejecuta qué

| Grupo | Funciones | Roles |
|---|---|---|
| Llamadas por la app con la sesión de la persona | `freeze_program`, `count_bookings_outside_business_hours`, `gym_require_plan`, `is_gym_admin`, `list_gym_business_hours_changes`, `save_gym_business_hours`, `set_gym_require_plan`, `save_push_subscription`, `delete_push_subscription` | `authenticated` |
| Auxiliar de las políticas RLS | `get_my_role` | `authenticated`, `service_role` |
| Solo el servidor (Edge Functions y backend) | `book_with_program`, `cancel_booking_with_program`, `reschedule_booking_with_program`, `claim_notice`, `finish_notice`, `pending_client_notices`, `pending_trainer_notices`, `consume_program_session`, `restore_program_session` | `service_role` |
| Triggers | `handle_new_user`, `guard_client_program_update`, `guard_user_profile_role` | nadie como RPC |

## Funciones `SECURITY DEFINER` abiertas a `authenticated` (aviso 0029 del linter)

El linter las marca por ser `SECURITY DEFINER` ejecutables por cuentas con sesión. Se mantienen abiertas porque la app las llama y cada una limita lo que hace según quién la ejecuta:

| Función | Qué comprueba dentro |
|---|---|
| `is_gym_admin` | Solo responde si quien llama (`auth.uid()`) está en `gym_admins`. No revela datos de otras personas |
| `gym_require_plan` | Devuelve el ajuste global "exigir plan", que el cliente necesita para saber si puede reservar sin plan. No contiene datos personales |
| `set_gym_require_plan` | Exige `is_gym_admin()` |
| `list_gym_business_hours_changes` | Exige `is_gym_admin()` |
| `save_gym_business_hours` | Verifica que quien llama sea administrador (`gym_business_hours_check_admin`) |
| `count_bookings_outside_business_hours` | Verifica que quien llama sea administrador (`gym_business_hours_check_admin`) |
| `save_push_subscription`, `delete_push_subscription` | Usan `auth.uid()`. Sin sesión fallan con `push:not_authenticated` |
| `get_my_role` | Devuelve solo el rol de quien llama. Las políticas RLS la necesitan |

## Pasos fuera del repositorio

- **Protección contra contraseñas filtradas** (aviso `auth_leaked_password_protection`): se activa en el panel de Supabase, Authentication, Sign In / Providers, Email, "Prevent use of leaked passwords". Requiere un plan de pago de Supabase.
- Tras integrar una migración, comprobar con `get_issues` que no aparecen avisos nuevos de seguridad.

## Fuera de esta revisión

Los avisos `auth_rls_initplan` (políticas que llaman a `auth.<función>()` por fila) son de rendimiento, no de seguridad. Se tratan aparte.
