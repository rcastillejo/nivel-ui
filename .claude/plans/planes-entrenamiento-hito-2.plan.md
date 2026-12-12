# Plan: Planes de entrenamiento — Reservar solo con plan vigente

**Source PRD**: `.claude/prds/planes-entrenamiento.prd.md`
**Selected Milestone**: 2 — Reservar solo con plan vigente
**Complexity**: Large

## Summary
Reservar y reprogramar exigen un plan usable: vigente o pendiente, con sesiones libres y con la fecha de la sesión (en hora de Lima) dentro del periodo del plan. Sin plan, sin sesiones o fuera de fechas, la función de reservas responde 409 con un mensaje claro para el cliente. El plan vence al llegar su fecha de fin o al agotar sesiones sin citas futuras, y cancelar una cita lo vuelve a vigente si sigue dentro de fechas. El bloqueo queda detrás de una variable de la función (`BOOKINGS_REQUIRE_PLAN`, apagada por defecto) para que los entrenadores carguen los planes vigentes antes de activarlo (riesgo "High/High" del PRD). Supuestos por validar con el cliente: la validez se mide por la fecha de la sesión, no por el día en que se reserva; mientras el inicio no ocurrió, se puede reservar cualquier fecha si todas las citas del plan caben en el periodo que resulta.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `supabase/migrations/20261212100000_programs_booking_functions.sql`, `.claude/plans/planes-entrenamiento-hito-1.plan.md` | Migración `YYYYMMDDHHMMSS_descripcion.sql` con cabecera del porqué; plan `{prd}-hito-N.plan.md` |
| Errors | `src/core/types/errors.ts:69-78` | `class ...Error extends Error` con `name` y datos del caso (`BookingCapacityError`) |
| Errors (HTTP) | `src/server/bookingsHandler.ts:98-119` | Reglas de negocio → 409; lo desconocido → 500 sin detalles |
| Errors (cliente) | `src/core/services/EdgeFunctionBookingCommands.ts:16-56`, `src/core/view-models/BookingViewModel.ts:153-166` | El mensaje del servidor llega tal cual a la pantalla |
| Logging | — | No hay logging estructurado en Models ni handler; no se añade |
| Data access | `src/core/services/SupabaseDataService.ts:247-255`, `:310-330` | RPC con `supabase.rpc`; códigos SQL → errores de dominio (`23505` → `BookingDuplicateError`) |
| Data access (local) | `src/core/repositories/localStorage.ts:327-430`, `:500` | Misma regla en memoria |
| Atomicidad SQL | `supabase/migrations/20261212100000_programs_booking_functions.sql` | `FOR UPDATE` sobre el plan; `REVOKE ... FROM PUBLIC, anon, authenticated`; `GRANT EXECUTE` a `service_role` |
| Configuración del servidor | `src/server/edge/bookings.ts:16-53` | `Deno.env.get` al construir los casos de uso |
| Reglas de fechas | `src/core/utils/planDates.ts` | Funciones puras con fechas `yyyy-MM-dd`, igual que en SQL |
| Tests | `supabase/tests/programs_plan_catalog.test.sql`, `tests/unit/core/models/BookingCommandsModel.test.ts`, `tests/unit/server/bookingsHandler.test.ts`, `tests/integration/ProgramPlanBooking.integration.test.ts` | SQL contra la base del CI; Vitest con mocks y fechas fijas; integración con `LocalStorageDataService` |

## Files to Change
| File | Action | Why |
|---|---|---|
| `supabase/migrations/20261213000000_programs_require_plan.sql` | CREATE | `refresh_program_status`; `book_with_program` y `reschedule_booking_with_program` con `p_require_plan`; `cancel_booking_with_program` reactiva el plan |
| `supabase/tests/programs_require_plan.test.sql` | CREATE | Reglas del bloqueo y del vencimiento en la base |
| `src/core/types/errors.ts` | UPDATE | `BookingPlanRequiredError` con motivo `no_plan`, `no_sessions` u `out_of_range` |
| `src/core/utils/planEligibility.ts` | CREATE | Regla pura: plan usable para una fecha y estado efectivo (vencido por fecha o por sesiones) |
| `src/core/repositories/index.ts` | UPDATE | `createWithProgram(booking, { requirePlan })`; `rescheduleWithProgram` reemplaza a `rescheduleIfConfirmed` |
| `src/core/services/SupabaseDataService.ts`, `src/core/repositories/localStorage.ts` | UPDATE | Llamadas a las RPC y misma regla en modo local |
| `src/core/models/BookingCommandsModel.ts`, `src/core/models/BookingModel.ts` | UPDATE | Opción `requirePlan`; reprogramar con la operación atómica |
| `src/server/bookingsHandler.ts`, `src/server/edge/bookings.ts` | UPDATE | 409 para el error nuevo; leer `BOOKINGS_REQUIRE_PLAN` |
| `src/core/models/ProgramModel.ts` | UPDATE | Estado efectivo en `getCurrentProgram` y en el listado |
| `src/components/trainer/ProgramListView.tsx`, `src/components/ClientProgramView.tsx` | UPDATE | Mostrar "Vencido" y la lista de clientes sin plan en curso |
| `DEVELOPMENT.md` | UPDATE | Cómo activar el bloqueo |
| `tests/**` | CREATE / UPDATE | Ver Tasks |

## Tasks
### Task 1: Migración del bloqueo y del vencimiento (PR A)
- **Action**: `refresh_program_status(id, p_today)`: tras `recompute_program_dates`, un plan `active` pasa a `expired` si su fin es anterior a hoy en Lima o si no le quedan sesiones y no tiene citas confirmadas desde hoy; un `expired` por sesiones vuelve a `active` si recupera una sesión y sigue dentro de fechas. `book_with_program(p_booking, p_require_plan DEFAULT false)`: refresca los planes del cliente, elige el vigente usable y si no el pendiente; con `p_require_plan` y sin plan usable lanza `P0001` con mensaje `plan_required:no_plan|no_sessions|out_of_range` y el fin del plan en `HINT`; sin `p_require_plan` se comporta como hoy. Ventana: con inicio fijo, `[start_date, end_date]`; con inicio aún por ocurrir, la fecha cabe si todas las citas confirmadas del plan y la nueva caben en `program_end_date(min(fechas))`. `reschedule_booking_with_program(p_booking_id, p_client_id, p_target, p_require_plan DEFAULT false)`: mueve la cita confirmada, valida la ventana sin contarse a sí misma, recalcula fechas y estado. `cancel_booking_with_program` llama a `refresh_program_status`. Se quitan las versiones anteriores para no dejar sobrecargas ambiguas; la llamada actual con solo `p_booking` sigue funcionando por el valor por defecto.
- **Mirror**: `20261212100000_programs_booking_functions.sql`
- **Validate**: `supabase/tests/programs_require_plan.test.sql` en el CI (Database tests)

### Task 2: Regla pura y error (PR B, TDD)
- **Action**: `planEligibility.ts`: `effectiveStatus(plan, bookings, today)` y `checkPlanForDate(plan, bookings, date, today)` → `ok` o el motivo, misma regla que SQL. `BookingPlanRequiredError` con mensajes: "Necesitas un plan vigente para reservar. Consulta con tu entrenador.", "Ya usaste todas las sesiones de tu plan. Consulta con tu entrenador para renovarlo.", "Tu plan está vigente hasta el d MMM yyyy. Elige una fecha dentro de ese periodo."
- **Mirror**: `src/core/utils/planDates.ts`, `errors.ts:69-78`
- **Validate**: `npx vitest run tests/unit/core/utils`

### Task 3: Repositorios y casos de uso (PR B, TDD)
- **Action**: `createWithProgram` y `rescheduleWithProgram` pasan `requirePlan` a las RPC y traducen `plan_required:*` a `BookingPlanRequiredError`; el repositorio local aplica `checkPlanForDate`. `BookingCommandsModel` recibe `{ requirePlan }` (por defecto `false`); la función lo lee de `BOOKINGS_REQUIRE_PLAN === 'true'`; el handler responde 409.
- **Mirror**: `SupabaseDataService.ts:247-255`, `localStorage.ts:327-430`, `bookingsHandler.ts:98-119`, `edge/bookings.ts:16-53`
- **Validate**: `npx vitest run tests/unit/core tests/unit/server tests/integration`

### Task 4: Vistas (PR C, TDD)
- **Action**: `ProgramModel` usa el estado efectivo: un plan vencido deja de estar "en curso" y pasa al historial como "Vencido". El cliente ve "Tu plan venció" cuando corresponde. El entrenador ve "Clientes sin plan en curso (n)" con sus nombres, para cargar los planes antes de activar el bloqueo.
- **Mirror**: `ProgramListView.tsx:93-160`, `ClientProgramView.tsx`
- **Validate**: `npx vitest run tests/unit/components tests/unit/core/models`

### Task 5: Documentar la activación (PR C)
- **Action**: `DEVELOPMENT.md`: orden migración → función → pantalla, y activar con `supabase secrets set BOOKINGS_REQUIRE_PLAN=true` solo cuando la lista de clientes sin plan esté vacía o revisada con los entrenadores.
- **Mirror**: sección "Planes de entrenamiento por catálogo" de `DEVELOPMENT.md`
- **Validate**: revisión del texto

## Validation
```bash
npm run lint
npx tsc --noEmit
npx vitest run
npm run build
npm run build:functions
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| Activar el bloqueo deja sin reservar a clientes sin plan cargado | High | Bloqueo apagado por defecto; lista de clientes sin plan; activación manual documentada |
| Programas antiguos con fechas escritas a mano aparecen vencidos | Medium | Solo cambia la vista y el "plan en curso" mientras el bloqueo está apagado; revisar con los entrenadores antes de activarlo |
| La función desplegada llama a una firma SQL que ya no existe | Medium | El parámetro nuevo tiene valor por defecto; PR A (migración) → PR B (función) → PR C (pantalla) |
| La regla de SQL y la del modo local divergen | Medium | Los mismos casos en el test SQL y en las pruebas unitarias de `planEligibility` |
| El cliente responde distinto a las preguntas abiertas de validez | Medium | Regla aislada en `planEligibility` y en la función SQL; supuestos anotados arriba |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
