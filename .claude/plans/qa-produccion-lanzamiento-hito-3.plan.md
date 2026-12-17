# Plan: Seguridad de la base de datos

**Source PRD**: `.claude/prds/qa-produccion-lanzamiento.prd.md`
**Selected Milestone**: 3 — Seguridad de la base de datos
**Complexity**: Medium

## Summary
Una migración nueva fija el `search_path` de las 4 funciones que lo tienen mutable y retira permisos de ejecución que nadie necesita (`anon` en `get_my_role`; `anon` y `authenticated` en las funciones de trigger). Un test SQL fija el inventario de RPC que usa la app y comprueba que sigue pudiendo llamarlas. Un documento justifica por escrito las funciones `SECURITY DEFINER` que `authenticated` debe seguir ejecutando. La protección contra contraseñas filtradas es un ajuste del panel de Supabase (no del repo) y queda documentada.

## Estado real de producción (proyecto `nivel-gym2026`, consultado con `get_issues` y `pg_proc`)
| Función | Hallazgo | Decisión |
|---|---|---|
| `consume_program_session`, `restore_program_session` | `search_path` mutable; ya cerradas a `authenticated` (migración `close_direct_writes`): la app consume sesiones solo por `book_with_program` | Fijar `search_path`; no tocar permisos |
| `guard_client_program_update` | `search_path` mutable; función de trigger ejecutable por `anon` y `authenticated` | Fijar `search_path`; retirar `EXECUTE` a `PUBLIC`, `anon`, `authenticated` |
| `get_my_role` | `SECURITY DEFINER`, `search_path` mutable, ejecutable por `anon` | Fijar `search_path`; retirar `anon`; conservar `authenticated` y `service_role` (las 7 políticas que la usan son `TO authenticated`) |
| `handle_new_user` | `SECURITY DEFINER` ejecutable por `anon` y `authenticated` (solo es el trigger de `auth.users`) | Retirar `EXECUTE` a `PUBLIC`, `anon`, `authenticated`; el trigger sigue funcionando porque el permiso se comprueba al crearlo |
| `guard_user_profile_role` | Función de trigger ejecutable por `anon` y `authenticated` | Retirar `EXECUTE` (sin aviso del linter, mismo riesgo) |
| `count_bookings_outside_business_hours`, `delete_push_subscription`, `gym_require_plan`, `is_gym_admin`, `list_gym_business_hours_changes`, `save_gym_business_hours`, `save_push_subscription`, `set_gym_require_plan` | `SECURITY DEFINER` ejecutables por `authenticated`: son RPC que la app llama (inventario abajo) | Se mantienen; se justifican en `docs/seguridad-rpc.md` |

## Inventario de RPC que invoca la app
Medido en producción con `has_function_privilege`, no solo leyendo el código.
- **Directas como `authenticated`** (9; ejecutan `SupabaseDataService` y `SupabasePushSubscriptionRepository` con la sesión de la persona): `freeze_program`, `count_bookings_outside_business_hours`, `gym_require_plan`, `is_gym_admin`, `list_gym_business_hours_changes`, `save_gym_business_hours`, `set_gym_require_plan`, `save_push_subscription`, `delete_push_subscription`.
- **Solo `service_role`** (las migraciones las cerraron a propósito; la app reserva por la Edge Function de `EdgeFunctionBookingCommands`): `book_with_program`, `cancel_booking_with_program`, `reschedule_booking_with_program`, `claim_notice`, `finish_notice`, `pending_client_notices`, `pending_trainer_notices`, `consume_program_session`, `restore_program_session`.
- **Auxiliar de las políticas RLS** (`authenticated`): `get_my_role`.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Migración | `supabase/migrations/20261226000000_push_subscriptions.sql:44,90` | `SET search_path = pg_catalog, public`, `REVOKE ALL ... FROM PUBLIC, anon` y `GRANT EXECUTE` explícito |
| Test de permisos | `supabase/tests/push_subscriptions.test.sql:77` | `has_function_privilege('anon', 'firma', 'EXECUTE')` con `tur.eq` |
| Runner | `scripts/test-db.sh` | Aplica cada migración en su transacción y luego cada `supabase/tests/*.test.sql` |
| Documentación | `docs/avisos-push.md` | Documento corto en español por tema |

## Files to Change
| File | Action | Why |
|---|---|---|
| `supabase/tests/security_hardening.test.sql` | CREATE | Prueba primero: `search_path`, permisos, inventario de RPC, triggers vivos y una regla general contra `SECURITY DEFINER` sin `search_path` |
| `supabase/migrations/20261230000000_security_hardening.sql` | CREATE | `ALTER FUNCTION ... SET search_path`, `REVOKE` y `GRANT` explícitos |
| `docs/seguridad-rpc.md` | CREATE | Justificación de las RPC `SECURITY DEFINER` abiertas a `authenticated`, la protección contra contraseñas filtradas y cómo verificar con `get_issues` |
| `.claude/prds/qa-produccion-lanzamiento.prd.md` | UPDATE | Estado de los milestones 2 y 3 |

## Tasks
### Task 1: Test SQL (RED)
- **Action**: tests que fallan sobre el esquema actual: 4 funciones con `search_path`; `anon` sin `EXECUTE` en `get_my_role`, `handle_new_user` y las dos de guarda; `authenticated` con `EXECUTE` en `get_my_role` y sin él en `handle_new_user`; las 9 RPC directas con `authenticated` y sin `anon`; las 9 del servidor solo con `service_role` y sin `authenticated`; un alta en `auth.users` sigue creando su perfil; ninguna función `SECURITY DEFINER` de `public` sin `search_path`.
- **Validate**: `TEST_DATABASE_URL=postgresql://postgres@localhost:54329/postgres bash scripts/test-db.sh` falla solo en `security_hardening.test.sql`.

### Task 2: Migración (GREEN)
- **Action**: crear `20261230000000_security_hardening.sql` (posterior a `20261229000000`). Idempotente. Para `get_my_role`: `REVOKE ... FROM PUBLIC, anon` y luego `GRANT EXECUTE ... TO authenticated, service_role`, porque `authenticated` hoy lo tiene solo vía `PUBLIC`.
- **Validate**: el mismo comando pasa completo (todas las migraciones y todos los tests SQL).

### Task 3: Documento
- **Action**: `docs/seguridad-rpc.md` con la tabla de justificación y el paso manual de contraseñas filtradas (Authentication, Providers, Email, protección contra contraseñas filtradas), que requiere un plan de pago de Supabase.
- **Validate**: revisión de que cada función del linter 0028/0029 está o corregida o justificada.

## Validation
```bash
TEST_DATABASE_URL=postgresql://postgres@localhost:54329/postgres bash scripts/test-db.sh
npm run typecheck && npm run lint && npx vitest run
```
Tras el merge, la migración la aplica el workflow `supabase-migrate`; se verifica con `get_issues` sobre `nivel-gym2026`.

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| Retirar `PUBLIC` deja a `authenticated` sin `get_my_role` y rompe las políticas RLS | Media | `GRANT` explícito en la misma migración y test de `has_function_privilege`; además los tests SQL existentes ejercen las políticas |
| `SET search_path` rompe nombres sin calificar en el cuerpo de una función | Baja | Se usa `pg_catalog, public` (como las demás funciones del repo), no la cadena vacía |
| Un `CREATE OR REPLACE` futuro vuelve a dejar `search_path` mutable | Media | La regla general del test falla si una función `SECURITY DEFINER` de `public` queda sin `search_path` |
| La migración se aplica en producción al integrar | Media | Cambia solo permisos y configuración, sin datos; el CI la prueba contra una base nueva antes de integrar |
| Lo que no se puede arreglar desde el repo (contraseñas filtradas) | Alta | Documentado como paso manual y como casilla visible en el issue |

## Fuera de alcance
Los 9 avisos `auth_rls_initplan` (rendimiento, no seguridad) y los permisos de las RPC de la app, que son intencionales.

## Acceptance
- [ ] Las 4 funciones tienen `search_path` fijo
- [ ] `anon` no ejecuta `get_my_role`, `handle_new_user` ni las funciones de guarda
- [ ] La app sigue pudiendo llamar sus 9 RPC directas y las del servidor siguen cerradas a las personas (test de inventario)
- [ ] Documento con la justificación de lo que se mantiene abierto
- [ ] Validation passes
