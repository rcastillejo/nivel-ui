# Plan: Exigir plan para reservar, desde la app

**Source PRD**: `.claude/prds/planes-entrenamiento.prd.md`
**Selected Milestone**: 12 — Exigir plan para reservar, desde la app
**Complexity**: Medium

## Summary
Hoy la exigencia de un plan vigente para reservar y reprogramar se enciende solo con el secreto
`BOOKINGS_REQUIRE_PLAN` de la Edge Function `bookings`, que nadie del gimnasio puede ver ni cambiar.
Este hito la guarda como un ajuste del gimnasio en la base (apagado por defecto), editable solo por
un administrador (`is_gym_admin()`, del PRD de horario), y hace que la función `bookings` lo lea en
cada reserva. El ajuste pasa a ser la única fuente: el secreto deja de leerse.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `supabase/migrations/20261222000000_gym_business_hours_admin.sql:1` | Migración `YYYYMMDD000000_gym_<tema>.sql` con cabecera que explica reglas y errores |
| Errors (SQL) | `supabase/migrations/20261222000000_gym_business_hours_admin.sql:17` | `RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '<prefijo>:<motivo>'` |
| Errors (TS) | `src/core/types/errors.ts:79` | Tipo de motivos + mensajes en español + clase `...SaveError` con `reason` |
| Errors (servicio) | `src/core/services/SupabaseDataService.ts:565` | Traducir `P0001 '<prefijo>:<motivo>'` a la clase de error del dominio |
| Data access | `src/core/services/SupabaseDataService.ts:574` | Repositorio Supabase por tema (`SupabaseBusinessHoursRepository`) con RPC; `IDataService` lo expone |
| Permisos | `supabase/migrations/20261222000000_gym_business_hours_admin.sql:86` | Tabla con RLS y grants solo a service_role; funciones SECURITY DEFINER con `SET search_path = ''` que piden `is_gym_admin()` |
| Modo local | `src/core/repositories/localStorage.ts:730` | Repositorio local que niega lo que solo puede hacer un administrador |
| Tests (SQL) | `supabase/tests/gym_business_hours_admin.test.sql:1` | `th.eq` / `th.raises`, un caso por transacción con ROLLBACK |
| Tests (TS) | `tests/unit/core/models/BookingCommandsModel.test.ts`, `tests/unit/core/services/SupabaseDataService.test.ts` | Vitest con dobles del data service y del cliente Supabase |

## Files to Change
| File | Action | Why |
|---|---|---|
| `supabase/migrations/20261224000000_gym_settings_require_plan.sql` | CREATE | Tabla de una fila `gym_settings` (`require_plan BOOLEAN NOT NULL DEFAULT false`), historial `gym_settings_changes`, `gym_require_plan()` (lectura) y `set_gym_require_plan(p_enabled)` (solo administrador) |
| `supabase/tests/gym_settings_require_plan.test.sql` | CREATE | Apagado por defecto, solo administrador cambia, historial, lectura para autenticados |
| `src/core/types/errors.ts` | UPDATE | `GymSettingsSaveReason = 'not_admin'` y `GymSettingsSaveError` |
| `src/core/repositories/index.ts` | UPDATE | `IGymSettingsRepository { getRequirePlan(); setRequirePlan(enabled) }` y `settings` en `IDataService`; `requirePlan` del caso de uso acepta valor o función |
| `src/core/services/SupabaseDataService.ts` | UPDATE | `SupabaseGymSettingsRepository` con las RPC |
| `src/core/repositories/localStorage.ts` | UPDATE | Repositorio local: lee apagado, guardar lo niega como no administrador |
| `src/core/models/BookingCommandsModel.ts` | UPDATE | Resolver `requirePlan` en cada reserva/reprogramación cuando es una función |
| `src/server/edge/bookings.ts` | UPDATE | Leer el ajuste de la base en cada solicitud en lugar del secreto |
| `DEVELOPMENT.md`, `docs/ambientes.md`, `.github/workflows/e2e.yml` (comentario) | UPDATE | Documentar el ajuste y que el secreto ya no se lee |
| Pantalla del administrador (PR B) | UPDATE | Interruptor con confirmación; depende de la pantalla del hilo de horario |

## Tasks
### Task 1: Base de datos (PR A)
- **Action**: Pruebas SQL primero (fallan porque no existen las funciones), luego la migración. Una sola fila garantizada (`id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id)`), sembrada en `false`. `gym_require_plan()` STABLE, a authenticated y service_role. `set_gym_require_plan(p_enabled BOOLEAN)` SECURITY DEFINER: sin `is_gym_admin()` lanza `gym_settings:not_admin`; guarda valor, `updated_at`, `updated_by` y una fila de historial.
- **Mirror**: migración y pruebas del horario hito 3.
- **Validate**: `npm run test:db`

### Task 2: Dominio y servicio (PR A)
- **Action**: Pruebas Vitest primero: repositorio Supabase (lee, guarda, traduce `not_admin`, error de lectura se propaga), repositorio local, `BookingCommandsModel` con `requirePlan` como función (se consulta en cada reserva y reprogramación, no al construir; si la lectura falla, la reserva falla con ese error y no se reserva sin regla).
- **Mirror**: `SupabaseBusinessHoursRepository`, `BusinessHoursSaveError`.
- **Validate**: `npm run validate`

### Task 3: Función `bookings` y documentación (PR A)
- **Action**: `requirePlan: () => dataService.settings.getRequirePlan()`; quitar la lectura del secreto; actualizar DEVELOPMENT.md (cómo verlo y cambiarlo por SQL mientras no exista el interruptor), docs/ambientes.md y el comentario de e2e.yml.
- **Validate**: `npm run validate:full`; tras integrar, workflows Supabase Migrate y Functions Deploy en verde.

### Task 4: Interruptor en la pantalla del administrador (PR B)
- **Action**: Cuando la pantalla del administrador del hilo de horario esté integrada en main: sección "Reservas" con el interruptor "Exigir plan para reservar", estado actual, confirmación al encender (aviso de que los clientes sin plan vigente no podrán reservar) y mensaje de error si no es administrador. Model/ViewModel con pruebas y prueba E2E en `e2e-supabase/`.
- **Mirror**: la pantalla y el ViewModel del horario.
- **Validate**: `npm run validate`, E2E en CI.

## Validation
```bash
npm run test:db
npm run validate
npm run validate:full
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| El secreto estaba en `true` en producción y al dejar de leerlo se apaga la exigencia | Low | Se cree apagado; el informe lo dice y explica cómo encender el ajuste |
| Una consulta extra por reserva | Low | Lectura de una fila por clave primaria |
| Choque con la pantalla del administrador del hilo de horario | Medium | PR B solo después de que esa pantalla esté en main; PR A no toca la UI |
| Nadie es administrador en producción | High | Se da a mano con SQL (guía del horario); hasta entonces el ajuste queda apagado |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
