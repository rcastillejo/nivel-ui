# Plan: Planes de entrenamiento — Plan dúo

**Source PRD**: `.claude/prds/planes-entrenamiento.prd.md`
**Selected Milestone**: 5 — Plan dúo
**Complexity**: Large

## Summary
El entrenador registra un plan dúo: el mismo catálogo (Mensual, Bimestral, Trimestral u "Otro"; 8, 12, 16 u "Otro") marcado como dúo y con exactamente dos clientes. Cualquiera de los dos reserva para ambos: una reserva dúo incluye a los dos, ocupa 2 cupos en el gym, descuenta 1 sesión del plan compartido y la primera reserva de cualquiera lo activa; los dos la ven en sus citas y cualquiera puede cancelarla o reprogramarla. El plan dúo solo sirve en el gym (Diego, 21 nov 2026: "Plan dúo es solo para entrenamientos"). Supuestos por validar con el cliente (pregunta abierta "Dúo: ¿las sesiones son compartidas o por persona? ¿Cuántos cupos ocupa? ¿La primera reserva de cualquiera de los dos activa el plan?"): se toma el supuesto que Ricardo planteó en el chat (21 nov 2026: "un Duo (2 personas en una misma reserva) ocupa 2 cupos"), que Diego no corrigió; sesiones compartidas, una por reserva dúo; la primera reserva de cualquiera activa el plan. Los planes que no son dúo pasan a exigir un solo cliente (los programas existentes no cambian).

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `supabase/migrations/20261215000000_programs_freeze.sql:1-36`, `.claude/plans/planes-entrenamiento-hito-4.plan.md` | Migración `YYYYMMDDHHMMSS_descripcion.sql` con cabecera del porqué; plan `{prd}-hito-N.plan.md` |
| Errors (SQL) | `supabase/migrations/20261215000000_programs_freeze.sql:177-250` | `RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'plan_required:<motivo>'` |
| Errors (TS) | `src/core/types/errors.ts:83-115`, `src/core/services/SupabaseDataService.ts:25-40` | `PlanRequiredReason` con mensaje por motivo; el servicio traduce P0001 por prefijo; 23505 → `BookingDuplicateError` |
| Logging | — | No hay logging estructurado en Models ni VMs; no se añade |
| Data access (SQL) | `supabase/migrations/20261213000000_programs_require_plan.sql:199-235` (`book_with_program`), `supabase/migrations/20261214000000_programs_plan_change.sql:98-140` (`cancel_booking_with_program`), `supabase/migrations/20261215000000_programs_freeze.sql:177-330` (`pick_program_for_booking`, `reschedule_booking_with_program`) | Funciones SECURITY INVOKER solo `service_role`, con REVOKE/GRANT explícitos |
| Data access (RLS / índices) | `supabase/migrations/20260101000001_rls_policies.sql:104-111`, `supabase/migrations/20261110200000_bookings_unique_client_slot.sql:28-30` | Lectura de reservas por `client_id = auth.uid()`; índice único parcial de reservas confirmadas por cliente y horario |
| Data access (TS) | `src/core/services/SupabaseDataService.ts:256-263`, `:329`, `src/core/repositories/localStorage.ts:405` | Repositorio Supabase y local con las mismas reglas |
| Reglas en memoria | `src/core/utils/planEligibility.ts`, `src/core/models/BookingModel.ts:339-411` | `pickPlanForBooking`; `validateNoDuplicate`, `validateCapacity`, `getZoneOccupancy` |
| Mapeo de columnas | `src/core/mappers/ProgramMapper.ts`, `src/core/mappers/BookingMapper.ts` | snake_case ↔ camelCase; campos opcionales solo si vienen |
| Model | `src/core/models/ProgramModel.ts:47-110`, `:350-375` | `defaultPlanName`, `createProgram`, `validateNoPendingProgram`, validación de `clientIds` |
| UI | `src/components/trainer/CreateProgramForm.tsx:55-60`, `:211-230`, `src/components/trainer/ProgramListView.tsx`, `src/components/client/ClientAppointmentsView.tsx`, `src/components/trainer/TrainerAppointments.tsx` | Selección de clientes por casillas con `data-testid`; etiquetas en la tarjeta del plan; listas de citas |
| Tests | `supabase/tests/programs_freeze.test.sql`, `tests/unit/core/models/ProgramModel.test.ts`, `tests/unit/core/models/BookingModel.test.ts`, `tests/integration/ProgramPlanBooking.integration.test.ts`, `tests/unit/components/trainer/CreateProgramForm.test.tsx` | SQL con helpers `th.*`; Vitest con mocks y fecha fija; integración con `LocalStorageDataService` |

## Files to Change
| File | Action | Why |
|---|---|---|
| `supabase/migrations/20261216000000_programs_duo.sql` | CREATE | `programs.is_duo` (con CHECK de dos clientes); `bookings.partner_client_id` (CHECK distinto del cliente) e índice único parcial por compañero y horario; `pick_program_for_booking` con la zona: un plan dúo no sirve fuera del gym (`plan_required:gym_only`); `book_with_program` guarda al compañero y rechaza si el compañero ya tiene cita en ese horario (`duo:partner_busy`); cancelar y reprogramar aceptan al cliente o al compañero; lectura RLS también por `partner_client_id` |
| `supabase/tests/programs_duo.test.sql` | CREATE | Reglas del dúo en la base |
| `src/core/types/index.ts`, `src/core/types/supabase.ts` | UPDATE | `Program.isDuo?`, `Booking.partnerClientId?`; columnas en las filas |
| `src/core/mappers/ProgramMapper.ts`, `src/core/mappers/BookingMapper.ts` | UPDATE | Mapear `is_duo` y `partner_client_id` |
| `src/core/types/errors.ts` | UPDATE | Motivo `gym_only` con su mensaje; error de compañero ocupado |
| `src/core/services/SupabaseDataService.ts`, `src/core/repositories/localStorage.ts` | UPDATE | Citas del cliente como titular o compañero; cancelar y reprogramar por el compañero; traducir los errores nuevos; reglas locales iguales |
| `src/core/utils/planEligibility.ts` | UPDATE | `pickPlanForBooking` con la zona |
| `src/core/models/BookingModel.ts` | UPDATE | Una reserva dúo cuenta 2 en la ocupación; el duplicado se revisa para los dos clientes |
| `src/core/models/ProgramModel.ts`, `src/core/view-models/ProgramViewModel.ts` | UPDATE | `isDuo` al crear y renovar; dúo exige dos clientes y el resto uno; nombre por defecto "Mensual dúo · 12 sesiones" |
| `src/components/trainer/CreateProgramForm.tsx` | UPDATE | Casilla "Plan dúo" que pide elegir dos clientes |
| `src/components/trainer/ProgramListView.tsx`, `src/components/client/ClientAppointmentsView.tsx`, `src/components/trainer/TrainerAppointments.tsx` | UPDATE | Etiqueta "Dúo"; cita dúo con el nombre del compañero |
| `tests/**` | CREATE / UPDATE | Ver Tasks |

## Tasks
### Task 1: Migración del dúo (PR A, TDD)
- **Action**: Escribir primero `supabase/tests/programs_duo.test.sql` (rojo) y luego la migración. `programs.is_duo BOOLEAN NOT NULL DEFAULT false` con `CHECK (NOT is_duo OR jsonb_array_length(client_ids) = 2)`. `bookings.partner_client_id UUID NULL` con `CHECK (partner_client_id IS DISTINCT FROM client_id)` e índice único parcial `(partner_client_id, date, time_slot) WHERE status = 'confirmed' AND partner_client_id IS NOT NULL`. `pick_program_for_booking` recibe la zona (parámetro nuevo con valor por defecto, para no romper llamadas): un plan dúo solo es candidato en el gym; si es el único motivo, falla con `plan_required:gym_only` cuando se exige plan, y sin bloqueo la reserva sigue sin plan. `book_with_program`: con un plan dúo, `partner_client_id` es el otro cliente; falla con `P0001 'duo:partner_busy'` si el compañero ya tiene una cita confirmada en ese horario (como titular o compañero), o si el titular la tiene como compañero; descuenta 1 sesión. `cancel_booking_with_program` y `reschedule_booking_with_program` aceptan al titular o al compañero; reprogramar revisa el horario de los dos. Política de lectura: `client_id = auth.uid() OR partner_client_id = auth.uid()` o entrenador.
- **Mirror**: `pick_program_for_booking` y `reschedule_booking_with_program` de `20261215000000_programs_freeze.sql`; helpers de `programs_freeze.test.sql`.
- **Validate**: `TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres bash scripts/test-db.sh`

### Task 2: Reglas del modelo y datos (PR B, TDD)
- **Action**: Pruebas primero. Tipos, mapeo y errores (`gym_only`: "Tu plan dúo es solo para entrenamientos en el gym."; compañero ocupado: "Tu compañero de dúo ya tiene una cita en ese horario."). `bookings.getByClient` devuelve las citas como titular o compañero (Supabase con `or`, y local). `BookingModel`: una reserva con compañero cuenta 2 en `validateCapacity` y `getZoneOccupancy`, y el duplicado se revisa para el titular y el compañero; reservar dúo con 1 cupo libre falla por aforo. `planEligibility.pickPlanForBooking` con la zona. `ProgramModel.createProgram` y `renewProgram` con `isDuo`: dúo exige exactamente dos clientes, el resto exactamente uno; nombre por defecto con "dúo". Modo local con las mismas reglas que la base.
- **Mirror**: `validateCapacity`/`getZoneOccupancy` (`BookingModel.ts:358-411`), `cancelWithProgram` en `localStorage.ts`, `toBookingError` en `SupabaseDataService.ts`.
- **Validate**: `npx vitest run tests/unit/core tests/integration` y `npx tsc --noEmit`

### Task 3: Pantallas (PR C, TDD)
- **Action**: `CreateProgramForm` con casilla "Plan dúo"; marcada, pide dos clientes y no deja registrar con otro número; sin marcar, un cliente. `ProgramListView` muestra la etiqueta "Dúo" en la tarjeta. En `ClientAppointmentsView` una cita dúo dice "Dúo con {nombre}"; en `TrainerAppointments` muestra los dos nombres. El mensaje de `gym_only` y el de compañero ocupado salen al reservar.
- **Mirror**: casillas de clientes en `CreateProgramForm.tsx:211-230`, etiqueta "Siguiente" en `ProgramListView.tsx`, filas de citas en `ClientAppointmentsView.tsx`.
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
| Diego y JP responden que las sesiones del dúo son por persona o que cada uno reserva por separado | Medium | High | Supuesto tomado del propio chat y listado arriba; las reglas viven en `book_with_program` y `BookingModel`, así que el cambio queda acotado |
| Programas actuales con dos o más clientes | Medium | Medium | `is_duo` nace en `false` y la regla de un cliente solo aplica al registrar planes nuevos; esos programas siguen como están |
| El aforo del gym no se valida en la base (#182 y #178) | Medium | Medium | Se mantiene fuera de alcance como dice el PRD; la regla de 2 cupos se aplica donde hoy se valida el aforo (`BookingModel`) |
| El compañero no se entera de una cita que reservó el otro | Medium | Low | La cita aparece en sus citas con "Dúo con {nombre}"; avisos por correo quedan fuera de alcance |
| La función de reservas desplegada usa el `src/core` nuevo | Low | Medium | `npm run build:functions` y el despliegue automático al integrar, como en los hitos anteriores |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
