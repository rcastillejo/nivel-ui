# Plan: Horario de atención — hito 1 (una sola fuente del horario, cumplida en el servidor)

**Source PRD**: .claude/prds/horario-atencion-gym.prd.md
**Selected Milestone**: 1 — Una sola fuente del horario, cumplida en el servidor
**Complexity**: Medium

## Summary
El horario semanal de atención se guarda en una tabla nueva, con el horario actual cargado (lunes a viernes 06:00–20:00, sábado 06:00–13:00, domingo cerrado), y se lee con un repositorio del servicio de datos. La reserva y el movimiento de citas, que corren en la Edge Function `bookings`, rechazan una fecha u hora fuera de ese horario, juzgada con el reloj del gimnasio (fecha y hora de la cita) y con el inicio calculado en hora de Lima. Los clientes no notan cambios porque el horario cargado coincide con lo que la pantalla del entrenador ya permite.

Supuestos confirmados por Ricardo ("Avanza con supuestos", 2026-12-13): la hora de cierre es el último inicio de sesión (se puede empezar a las 20:00), las horas se ofrecen cada 30 minutos y cualquier día, también el domingo, puede abrirse. La edición, el historial y la fecha desde la que rige llegan en el hito 3; este hito no agrega políticas de escritura.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `src/core/services/SupabaseDataService.ts:54` | Un repositorio `Supabase{X}Repository` por agregado, expuesto en `SupabaseDataService` e `IDataService` |
| Naming | `src/core/utils/planEligibility.ts:13` | Constante `PLAN_TIME_ZONE = 'America/Lima'` y utilidades puras en `src/core/utils` |
| Errors | `src/core/types/errors.ts` | Clases de error de dominio con mensaje en español; el handler las traduce a 4xx |
| Errors | `src/core/models/BookingModel.ts:345` | `checkAvailability` lanza `BookingValidationError`; se usa al crear y al reprogramar |
| Data access | `supabase/migrations/20261218000000_programs_manual_start.sql` | Migración con encabezado que explica el cambio y "No modifica filas existentes" |
| Tests | `tests/unit/core/models/BookingCommandsModel.test.ts:57` | Vitest con modelos simulados, `describe`/`it` en inglés o español |
| Tests | `supabase/tests/programs_duo.test.sql` | Pruebas SQL por migración, cada caso con ROLLBACK, corridas por `ci.yml` |

## Files to Change
| File | Action | Why |
|---|---|---|
| `supabase/migrations/20261220000000_gym_business_hours.sql` | CREATE | Tabla `gym_business_hours` (día 0–6, abierto, apertura, último inicio), horario actual cargado, RLS de lectura |
| `supabase/tests/gym_business_hours.test.sql` | CREATE | Horario cargado, restricciones de día y horas, lectura sí y escritura no para usuarios |
| `src/core/types/index.ts` | UPDATE | Tipos `BusinessDayHours` y `WeeklyBusinessHours` |
| `src/core/utils/businessHours.ts` | CREATE | `DEFAULT_BUSINESS_HOURS`, `GYM_TIME_ZONE`, `isWithinBusinessHours(hours, date, time)` |
| `src/core/types/errors.ts` | UPDATE | `BookingOutsideBusinessHoursError` |
| `src/core/repositories/index.ts` | UPDATE | `IBusinessHoursRepository` y `businessHours` en `IDataService` |
| `src/core/services/SupabaseDataService.ts` | UPDATE | `SupabaseBusinessHoursRepository` (lee la tabla; si falla, error a la vista) |
| `src/core/repositories/localStorage.ts` | UPDATE | Repositorio local que devuelve el horario por defecto |
| `src/core/models/BookingModel.ts` | UPDATE | Validar el horario de atención al crear y al reprogramar |
| `src/core/models/BookingCommandsModel.ts` | UPDATE | `startsAt` en hora de Lima, sin depender de la zona del navegador |
| `src/server/bookingsHandler.ts` | UPDATE | Responder 422 con el mensaje del nuevo error |
| `tests/unit/...` | UPDATE/CREATE | Pruebas de utilidades, modelo, comandos, handler y simulaciones de `IDataService` |

## Tasks
### Task 1: Horario como dato y utilidad pura
- **Action**: Tipos, `DEFAULT_BUSINESS_HOURS` y `isWithinBusinessHours` (día de la semana tomado de la fecha `yyyy-MM-dd`, sin zona; hora entre apertura y último inicio, ambos incluidos; día cerrado = fuera).
- **Mirror**: utilidades puras de `planEligibility.ts`.
- **Validate**: `npx vitest run tests/unit/core/utils/businessHours.test.ts`

### Task 2: Tabla y repositorio
- **Action**: Migración con tabla, CHECK de día 0–6 y de apertura ≤ último inicio cuando abre, filas iniciales, RLS de lectura para usuarios autenticados y sin políticas de escritura. Repositorio Supabase y local; `businessHours` en `IDataService` y simulaciones de pruebas.
- **Mirror**: `SupabaseClientRepository.getAll`, migraciones de planes.
- **Validate**: pruebas SQL en CI (`Database tests`), `npx vitest run tests/unit/core/services/SupabaseDataService.test.ts`

### Task 3: Cumplimiento en el servidor
- **Action**: `BookingModel.checkAvailability` lee el horario y lanza `BookingOutsideBusinessHoursError` fuera de horario (crear y reprogramar). `BookingCommandsModel.resolveSlot` calcula `startsAt` en `America/Lima` y sigue guardando la zona del cliente. El handler responde 422.
- **Mirror**: `BookingPlanRequiredError` y su traducción en `bookingsHandler.ts`.
- **Validate**: `npx vitest run tests/unit/core/models tests/unit/server`

## Validation
```bash
npm run validate
npm run build:functions
# CI: Validate, Database tests, E2E (Supabase local)
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| Reservas existentes fuera del horario dejan de poder moverse dentro de él | Baja | Solo se valida el destino; las reservas existentes no se tocan |
| El horario cargado no coincide con el real | Media | Es el que la app ya permite; se valida con Diego y JP antes del hito 3 |
| Falla la lectura del horario y se bloquean todas las reservas | Baja | Error a la vista (no se asume un horario en silencio); prueba de handler |
| Un cliente fuera de Lima recibe un inicio distinto al de antes | Baja | `startsAt` en Lima es el comportamiento correcto; la zona del cliente se sigue guardando |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
