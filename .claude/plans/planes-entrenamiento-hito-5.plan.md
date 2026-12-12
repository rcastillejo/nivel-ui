# Plan: Planes de entrenamiento — Plan dúo

**Source PRD**: `.claude/prds/planes-entrenamiento.prd.md`
**Selected Milestone**: 5 — Plan dúo
**Complexity**: Medium

## Summary
El entrenador registra un plan dúo mensual o trimestral a un solo cliente registrado, el representante, y puede anotar el nombre del acompañante, que no tiene cuenta. Cada reserva que sale de un plan dúo cubre a ambas personas: ocupa 2 cupos en el gym, descuenta una sesión al representante y no se puede hacer en el gabinete (`plan_required:gym_only`). El modelo sigue lo que el gimnasio respondió en la conversación del PR #218 (dúo solo para entrenamientos, 2 cupos) y la decisión de Ricardo del 12 dic 2026 (representante y acompañante); reemplaza la versión anterior de este plan, que usaba dos clientes registrados.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `supabase/migrations/20261215000000_programs_freeze.sql:1-36`, `.claude/plans/planes-entrenamiento-hito-4.plan.md` | Migración `YYYYMMDDHHMMSS_descripcion.sql` con cabecera del porqué; plan `{prd}-hito-N.plan.md` |
| Errors (SQL) | `supabase/migrations/20261215000000_programs_freeze.sql:177-250` | `RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'plan_required:<motivo>'` |
| Errors (TS) | `src/core/types/errors.ts:83-115`, `src/core/services/SupabaseDataService.ts:25-40` | `PlanRequiredReason` con mensaje por motivo; el servicio traduce P0001 por prefijo |
| Logging | — | No hay logging estructurado en Models ni VMs; no se añade |
| Data access (SQL) | `supabase/migrations/20261213000000_programs_require_plan.sql:199-235` (`book_with_program`), `supabase/migrations/20261215000000_programs_freeze.sql:177-330` (`pick_program_for_booking`, `reschedule_booking_with_program`) | Funciones SECURITY INVOKER solo `service_role`, con REVOKE/GRANT explícitos y firma nueva con valor por defecto |
| Catálogo | `src/core/types/index.ts:115-124` (`PlanType`, `PLAN_CATALOG`), `supabase/migrations/20261212000000_programs_plan_catalog.sql:20-73` | Columnas con CHECK por tipo de plan; catálogo en `src/core/types` |
| Data access (TS) | `src/core/services/SupabaseDataService.ts`, `src/core/repositories/localStorage.ts:340-360` | Repositorio Supabase y local con las mismas reglas; el local usa `pickPlanForBooking` |
| Reglas en memoria | `src/core/utils/planEligibility.ts:185-235`, `src/core/models/BookingModel.ts:358-411` | `pickPlanForBooking`; `validateCapacity` y `getZoneOccupancy` cuentan reservas confirmadas por zona y horario |
| Mapeo de columnas | `src/core/mappers/ProgramMapper.ts`, `src/core/mappers/BookingMapper.ts` | snake_case ↔ camelCase; campos opcionales solo si vienen |
| Model | `src/core/models/ProgramModel.ts:47-110` | `defaultPlanName`, `createProgram`, `validateNoPendingProgram` |
| UI | `src/components/trainer/CreateProgramForm.tsx:55-60`, `:211-230`, `src/components/trainer/ProgramListView.tsx`, `src/components/trainer/TrainerAppointments.tsx` | Desplegables del catálogo y selección de cliente con `data-testid`; etiquetas en la tarjeta del plan; filas de citas |
| Tests | `supabase/tests/programs_freeze.test.sql`, `tests/unit/core/models/BookingModel.test.ts`, `tests/unit/core/models/ProgramModel.test.ts`, `tests/integration/ProgramPlanBooking.integration.test.ts`, `tests/unit/components/trainer/CreateProgramForm.test.tsx` | SQL con helpers `th.*` y casos en `BEGIN … ROLLBACK`; Vitest con mocks y fecha fija; integración con `LocalStorageDataService` |

## Files to Change
| File | Action | Why |
|---|---|---|
| `supabase/migrations/20261216000000_programs_duo.sql` | CREATE | `programs.is_duo` y `programs.companion_name` con CHECK (dúo solo mensual o trimestral, un solo cliente, nombre solo en dúo); `bookings.is_duo`; `pick_program_for_booking` con la zona (`plan_required:gym_only`); `book_with_program` y `reschedule_booking_with_program` marcan y validan la reserva dúo |
| `supabase/tests/programs_duo.test.sql` | CREATE | Reglas del dúo en la base |
| `src/core/types/index.ts`, `src/core/types/supabase.ts` | UPDATE | `Program.isDuo?`, `Program.companionName?`, `Booking.isDuo?`; columnas en las filas |
| `src/core/mappers/ProgramMapper.ts`, `src/core/mappers/BookingMapper.ts` | UPDATE | Mapear `is_duo`, `companion_name` y `bookings.is_duo` |
| `src/core/types/errors.ts` | UPDATE | Motivo `gym_only` con su mensaje |
| `src/core/utils/planEligibility.ts` | UPDATE | `pickPlanForBooking` con la zona |
| `src/core/repositories/localStorage.ts`, `src/core/services/SupabaseDataService.ts` | UPDATE | Guardar y leer los campos nuevos; reglas locales iguales a la base; traducir `gym_only` |
| `src/core/models/BookingModel.ts` | UPDATE | Una reserva dúo cuenta 2 en el aforo y en la ocupación; la reserva nueva sabe si es dúo por el plan que la cubre |
| `src/core/models/ProgramModel.ts`, `src/core/view-models/ProgramViewModel.ts` | UPDATE | `isDuo` y `companionName` al crear y renovar; validaciones; nombre por defecto "Mensual dúo · 12 sesiones" |
| `src/components/trainer/CreateProgramForm.tsx` | UPDATE | Casilla "Plan dúo" (solo con Mensual o Trimestral) y campo opcional "Nombre del acompañante" |
| `src/components/trainer/ProgramListView.tsx`, `src/components/trainer/TrainerAppointments.tsx`, `src/components/client/ClientAppointmentsView.tsx` | UPDATE | Etiqueta "Dúo" con el acompañante; cita dúo marcada |
| `tests/**` | CREATE / UPDATE | Ver Tasks |

## Tasks
### Task 1: Migración del dúo (PR A, TDD)
- **Action**: Escribir primero `supabase/tests/programs_duo.test.sql` (rojo) y luego la migración. `programs.is_duo BOOLEAN NOT NULL DEFAULT false`, `programs.companion_name TEXT NULL` (recortado, máximo 80 caracteres) con `CHECK (companion_name IS NULL OR is_duo)`, `CHECK (NOT is_duo OR plan_type IN ('monthly','quarterly'))` y `CHECK (NOT is_duo OR jsonb_array_length(client_ids) = 1)`. `bookings.is_duo BOOLEAN NOT NULL DEFAULT false`. `pick_program_for_booking` recibe la zona como parámetro nuevo con valor por defecto `'gym'`: un plan dúo no es candidato fuera del gym; si es lo único que impide reservar, falla con `plan_required:gym_only` cuando se exige plan, y sin bloqueo la reserva sigue sin plan. `book_with_program` pasa la zona y guarda `is_duo` según el plan elegido. `reschedule_booking_with_program` vuelve a validar la zona y conserva `is_duo`. `cancel_booking_with_program` no cambia (la sesión vuelve al representante). Mantener REVOKE/GRANT para la firma nueva.
- **Mirror**: `pick_program_for_booking` y `reschedule_booking_with_program` de `20261215000000_programs_freeze.sql`; helpers de `programs_freeze.test.sql`.
- **Validate**: `TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres bash scripts/test-db.sh`

### Task 2: Reglas del modelo y datos (PR B, TDD)
- **Action**: Pruebas primero. Tipos, mapeo y error `gym_only` ("Tu plan dúo es solo para entrenamientos en el gym."). `planEligibility.pickPlanForBooking` con la zona. `BookingModel`: antes de validar el aforo, averigua con el plan del cliente si la reserva nueva es dúo; `validateCapacity` y `getZoneOccupancy` suman 2 por cada reserva dúo confirmada; reservar dúo con un solo cupo libre falla por aforo; reprogramar una cita dúo valida 2 cupos en el destino. `ProgramModel.createProgram` y la renovación con `isDuo` y `companionName`: dúo solo mensual o trimestral y con un solo cliente; el nombre del acompañante se recorta y solo se guarda en dúo; nombre por defecto con "dúo". Modo local con las mismas reglas que la base.
- **Mirror**: `validateCapacity`/`getZoneOccupancy` (`BookingModel.ts:358-411`), `pickPlanForBooking` en `localStorage.ts:346`, `toBookingError` en `SupabaseDataService.ts`.
- **Validate**: `npx vitest run tests/unit/core tests/integration` y `npx tsc --noEmit`

### Task 3: Pantallas (PR C, TDD)
- **Action**: `CreateProgramForm` con casilla "Plan dúo", habilitada solo con Mensual o Trimestral, y campo opcional "Nombre del acompañante" que aparece al marcarla; sigue pidiendo un cliente. `ProgramListView` muestra "Dúo" y, si existe, "con {acompañante}" en la tarjeta. `TrainerAppointments` marca la cita dúo con el acompañante. `ClientAppointmentsView` muestra "Dúo" en las citas del representante. El mensaje de `gym_only` sale al intentar reservar en el gabinete.
- **Mirror**: desplegables y casillas de `CreateProgramForm.tsx:55-60` y `:211-230`, etiqueta "Siguiente" en `ProgramListView.tsx`, filas de citas en `TrainerAppointments.tsx`.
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
| Risk | Likelihood | Mitigation |
|---|---|---|
| El aforo del gym no se valida en la base (#182 y #178) | Medium | Se mantiene fuera de alcance como dice el PRD; los 2 cupos se aplican donde hoy se valida el aforo (`BookingModel`) y `bookings.is_duo` queda guardado para cuando se mueva a la base |
| Programas actuales con dos o más clientes en `client_ids` | Medium | `is_duo` nace en `false`, así que el CHECK de un cliente no los toca; solo el formulario nuevo pide un cliente |
| La reserva y el plan pueden discrepar si el plan cambia entre el aforo y la RPC | Low | La RPC fija `bookings.is_duo` con el plan que realmente descuenta; el aforo usa ese campo en las reservas guardadas |
| El acompañante no ve la cita | Low | Es lo que definió el gimnasio: no tiene cuenta; su nombre se muestra al entrenador |
| La función de reservas desplegada usa el `src/core` nuevo | Low | `npm run build:functions` y el despliegue automático al integrar, como en los hitos anteriores |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
