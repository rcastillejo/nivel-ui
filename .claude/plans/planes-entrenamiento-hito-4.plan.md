# Plan: Planes de entrenamiento — Freezing

**Source PRD**: `.claude/prds/planes-entrenamiento.prd.md`
**Selected Milestone**: 4 — Freezing
**Complexity**: Large

## Summary
El entrenador congela un plan que ya empezó (vigente o congelado) eligiendo el día de inicio y cuántos días, hasta los que incluye el plan (mensual 7, bimestral 10, trimestral 14; "Otro" no incluye). Al congelar, el fin del plan se extiende esos días, las citas confirmadas del plan dentro del congelamiento se cancelan y sus sesiones vuelven al plan, y durante esos días el cliente no puede reservar ni reprogramar (el plan figura como "Congelado"); el cliente ve el periodo y que debe reservar de nuevo. Supuestos por validar con el cliente (pregunta abierta "Freezing: ¿se puede partir en varios periodos? ¿Hay mínimo? ¿Quién lo registra? ¿Puede empezar en el pasado?"): lo registra solo el entrenador; se puede partir en varios periodos sin solaparse mientras la suma no pase lo incluido; mínimo 1 día; empieza hoy o después y dentro del periodo del plan. Un plan pendiente no se congela (regla del PRD). El bloqueo de fechas congeladas aplica aunque `BOOKINGS_REQUIRE_PLAN` esté apagado, porque solo afecta a clientes que su entrenador congeló. El aviso al cliente es dentro de la app; el correo queda fuera de alcance (PRD).

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `supabase/migrations/20261214000000_programs_plan_change.sql:1-12`, `.claude/plans/planes-entrenamiento-hito-3.plan.md` | Migración `YYYYMMDDHHMMSS_descripcion.sql` con cabecera del porqué; plan `{prd}-hito-N.plan.md` |
| Errors (SQL) | `supabase/migrations/20261213000000_programs_require_plan.sql:181-186` | `RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'plan_required:<motivo>', HINT = 'inicio,fin'` |
| Errors (TS) | `src/core/types/errors.ts:83-115`, `src/core/services/SupabaseDataService.ts:25-40` | `PlanRequiredReason` con mensaje en español por motivo; el servicio traduce P0001 por prefijo |
| Errors (VM) | `src/core/view-models/ProgramViewModel.ts:215-230` | El VM captura el error, guarda `error` y devuelve `false` |
| Logging | — | No hay logging estructurado en Models ni VMs; no se añade |
| Data access (SQL) | `supabase/migrations/20261213000000_programs_require_plan.sql:37-73`, `:118-187`, `:238-295` | `refresh_program_status` ajusta estado; `pick_program_for_booking` y `reschedule_booking_with_program` validan la fecha; funciones SECURITY INVOKER con REVOKE/GRANT explícitos (`:347-361`) |
| Data access (TS) | `src/core/repositories/index.ts:86-110`, `src/core/services/SupabaseDataService.ts:426-445` | Operación atómica del repositorio vía `rpc`, con equivalente en `localStorage.ts` |
| Reglas en memoria | `src/core/utils/planEligibility.ts:37-160` | `checkPlanWindow`, `checkPlanForDate`, `statusOnDate`, `pickPlanForBooking` replican la base para el modo local |
| Mapeo de columnas | `src/core/mappers/ProgramMapper.ts:28`, `:52` | snake_case ↔ camelCase, fechas `yyyy-MM-dd` |
| Model | `src/core/models/ProgramModel.ts:169-200` | `endProgramEarly` y `countFutureBookings` con `planToday(this.now())` |
| UI | `src/components/trainer/RenewProgramModal.tsx`, `src/components/trainer/ProgramListView.tsx:107-120`, `:225-240`, `src/components/ClientProgramView.tsx` | Modal con `data-testid`; botones en planes vigentes o congelados; confirmación con conteo de citas |
| Tests | `supabase/tests/programs_plan_change.test.sql:13-110`, `tests/unit/core/models/ProgramModel.test.ts` (describe hito 3), `tests/unit/core/utils/planEligibility.test.ts`, `tests/integration/ProgramPlanBooking.integration.test.ts`, `tests/unit/components/trainer/ProgramListView.test.tsx` | SQL con helpers `th.*` contra la base del CI; Vitest con mocks y fecha fija; integración con `LocalStorageDataService` |

## Files to Change
| File | Action | Why |
|---|---|---|
| `supabase/migrations/20261215000000_programs_freeze.sql` | CREATE | Columna `programs.freezes` (JSONB, periodos `{start,end}` inclusivos); `freeze_program(p_program_id, p_start, p_days)`; `refresh_program_status` alterna vigente/congelado según el día; `pick_program_for_booking` y `reschedule_booking_with_program` rechazan fechas congeladas (`plan_required:frozen`) y aceptan planes congelados fuera de esas fechas |
| `supabase/tests/programs_freeze.test.sql` | CREATE | Reglas del congelamiento en la base |
| `src/core/types/index.ts`, `src/core/types/supabase.ts` | UPDATE | `FreezePeriod`; `Program.freezes?: FreezePeriod[]`; `ProgramRow.freezes` |
| `src/core/mappers/ProgramMapper.ts` | UPDATE | Mapear `freezes` |
| `src/core/types/errors.ts` | UPDATE | Motivo `frozen` en `PlanRequiredReason` con su mensaje; `ProgramFreezeError(reason)` con mensajes para el entrenador |
| `src/core/repositories/index.ts`, `src/core/services/SupabaseDataService.ts`, `src/core/repositories/localStorage.ts` | UPDATE | `programs.freeze(id, start, days)` atómico (`rpc('freeze_program')` y su equivalente local); traducir `freeze:<motivo>` y `plan_required:frozen` |
| `src/core/utils/planEligibility.ts` | UPDATE | Fecha dentro de un congelamiento → `frozen`; planes congelados como candidatos; estado según el día |
| `src/core/models/ProgramModel.ts` | UPDATE | `freezeProgram(programId, start, days)`, `freezeDaysLeft(program)`, `countBookingsInRange(programId, start, end)` |
| `src/core/view-models/ProgramViewModel.ts` | UPDATE | `freezeProgram`, `countBookingsInRange` |
| `src/components/trainer/FreezeProgramModal.tsx` | CREATE | Inicio y días, nuevo fin, citas que se cancelarán |
| `src/components/trainer/ProgramListView.tsx` | UPDATE | Botón "Congelar plan" si quedan días; periodo congelado en la tarjeta |
| `src/components/ClientProgramView.tsx` | UPDATE | Aviso del congelamiento y de reservar de nuevo |
| `tests/**` | CREATE / UPDATE | Ver Tasks |

## Tasks
### Task 1: Migración del congelamiento (PR A, TDD)
- **Action**: Escribir primero `supabase/tests/programs_freeze.test.sql` (rojo) y luego la migración. `freeze_program` (SECURITY INVOKER, solo `authenticated` y `service_role`; un cliente no pasa la RLS de `programs` y la función falla si no actualizó la fila) valida y falla con `P0001 'freeze:<motivo>'`: `not_started` (pendiente o sin inicio hasta hoy), `not_ongoing` (vencido o inactivo), `no_freeze_days`, `too_many_days` (días < 1 o suma > incluidos), `start_in_past`, `start_after_end`, `overlap`. Si pasa: agrega el periodo, suma los días al fin, cancela las citas confirmadas del plan cuyo día en Lima cae en el periodo, resta esas sesiones de `used_sessions` y deja el plan `frozen` si el periodo incluye hoy. Devuelve el plan y cuántas citas canceló. `refresh_program_status` pasa a `frozen` si hoy cae en un periodo y vuelve a `active` al salir; no vence un plan mientras está congelado. Reservar o reprogramar a un día congelado de un plan vigente o congelado del cliente falla con `plan_required:frozen` (HINT del periodo) con o sin bloqueo; fuera de esos días un plan congelado se usa como vigente.
- **Mirror**: `program_window_check` y `pick_program_for_booking` de `20261213000000_programs_require_plan.sql`; helpers de `programs_plan_change.test.sql`.
- **Validate**: `TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres bash scripts/test-db.sh`

### Task 2: Reglas del modelo y datos (PR B, TDD)
- **Action**: Pruebas primero. Tipos, mapeo y errores; `programs.freeze` en Supabase (`rpc`) y en local con las mismas reglas; `planEligibility` con el motivo `frozen`, planes congelados como candidatos y estado por día; `ProgramModel.freezeProgram` (valida antes de llamar al repositorio con los mismos motivos, para dar el mensaje sin ir a la base), `freezeDaysLeft`, `countBookingsInRange`; métodos del VM.
- **Mirror**: `endProgramEarly`/`countFutureBookings` (`ProgramModel.ts:169-200`), `cancelWithProgram` en `localStorage.ts`, `toBookingError` en `SupabaseDataService.ts:33-40`.
- **Validate**: `npx vitest run tests/unit/core tests/integration` y `npx tsc --noEmit`

### Task 3: Pantallas (PR C, TDD)
- **Action**: `FreezeProgramModal` con día de inicio (hoy por defecto, no antes) y días (por defecto los que quedan, como máximo esos), que muestra el nuevo fin y "Se cancelarán n citas de esos días y sus sesiones vuelven al plan." cuando n > 0. En `ProgramListView`, los planes vigentes o congelados con días disponibles muestran "Congelar plan"; la tarjeta muestra "Congelado del {inicio} al {fin}" y los días de congelamiento que quedan. `ClientProgramView` muestra "Tu plan está congelado del {inicio} al {fin}. Las citas de esos días se cancelaron y las sesiones volvieron a tu plan; reserva de nuevo para después." mientras haya un periodo vigente o por venir. El mensaje de `plan_required:frozen` al reservar dice el periodo.
- **Mirror**: `RenewProgramModal.tsx`, confirmación de "Terminar plan" en `ProgramListView.tsx`, avisos de `ClientProgramView.tsx`.
- **Validate**: `npx vitest run tests/unit/components tests/unit/core/view-models`

## Validation
```bash
npx vitest run
npx tsc --noEmit
npx eslint src tests
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres bash scripts/test-db.sh
npm run build:functions
```

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Diego y JP responden distinto a las preguntas del freezing (varios periodos, mínimo, inicio en el pasado) | Medium | Medium | Reglas concentradas en `freeze_program` y en `ProgramModel.freezeProgram`; supuestos listados arriba |
| Cancelar citas que el cliente no pidió cancelar | Medium | Medium | La confirmación del entrenador dice cuántas citas se cancelan; el cliente ve el aviso en la app (riesgo ya listado en el PRD) |
| El cliente reserva con el plan siguiente durante el congelamiento | Medium | Medium | El rechazo `frozen` se evalúa antes de elegir plan, así que no pasa al siguiente |
| El estado `frozen` queda desfasado si nadie reserva | Medium | Low | `refresh_program_status` lo corrige en cada reserva; las pantallas leen el periodo, no solo el estado |
| La función de reservas desplegada usa el `src/core` nuevo | Low | Medium | `npm run build:functions` y el despliegue automático al integrar, como en los hitos anteriores |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
