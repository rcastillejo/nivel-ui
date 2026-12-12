# Plan: Planes de entrenamiento — Registrar plan por catálogo

**Source PRD**: `.claude/prds/planes-entrenamiento.prd.md`
**Selected Milestone**: 1 — Registrar plan por catálogo
**Complexity**: Large

## Summary
El entrenador registra un plan con dos desplegables (Mensual, Bimensual, Trimestral u Otro; 8, 12, 16 u Otro) y el plan nace pendiente, sin fechas. La primera reserva confirmada lo activa, descuenta la sesión y fija inicio y fin (inicio = sesión reservada más temprana, en hora de Lima; fin = inicio + N meses − 1 día, o + días − 1 en "Otro"). Mientras ninguna sesión haya ocurrido, cancelar o reprogramar recalcula las fechas y, si se cancelan todas, el plan vuelve a pendiente. Reservar, cancelar y recalcular pasan a funciones SQL atómicas que solo ejecuta el servidor. No se bloquea ninguna reserva todavía (hito 2), el catálogo no ofrece dúo (hito 5) y renovar no cambia (hito 3). Supuesto por validar con el cliente: "Mensual" es mes calendario.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `.claude/plans/retirar-sdd-hito-2.plan.md`, `supabase/migrations/20261110100000_programs_atomic_session_functions.sql` | Plan `{prd}-hito-N.plan.md`; migración `YYYYMMDDHHMMSS_descripcion.sql` con cabecera que explica el porqué |
| Errors | `src/core/types/errors.ts:80-122`, `src/core/models/ProgramModel.ts:186-213` | `class ...Error extends Error` con `name`; solo los Models lanzan; `ProgramValidationError(campo, mensaje)` |
| Errors (HTTP) | `src/server/bookingsHandler.ts:98-119` | `toErrorResponse`: 404/409/422; lo desconocido → 500 sin detalles |
| Logging | — | No hay logging estructurado en Models ni handler; no se añade |
| Data access | `src/core/services/SupabaseDataService.ts:235-245`, `:318-414` | Repositorio por entidad; RPC con `supabase.rpc`; 0 filas → `null`; `23505` → `BookingDuplicateError` |
| Data access (local) | `src/core/repositories/localStorage.ts:397-450` | Misma interfaz y misma regla en memoria |
| Atomicidad SQL | `supabase/migrations/20261110100000_programs_atomic_session_functions.sql` | `UPDATE` condicional en una sentencia; `REVOKE ... FROM PUBLIC, anon`; `GRANT EXECUTE` a `service_role` (`20261111000000_close_direct_writes.sql`) |
| Caso de uso | `src/core/models/BookingCommandsModel.ts:39-74` | `resolveSlot` → `BookingModel` → programa; `clientId` del token |
| ViewModel | `src/core/view-models/ProgramViewModel.ts:100-170` | `isSubmitting`, `runInAction`, error como string |
| Tests | `tests/unit/core/models/ProgramModel.test.ts`, `tests/unit/server/bookingsHandler.test.ts`, `tests/integration/BookingFlow.integration.test.ts`, `e2e/trainer-programs-flow.spec.ts` | Vitest con mock de `IDataService` y fechas fijas; integración con `LocalStorageDataService` real; E2E en modo local |

## Files to Change
| File | Action | Why |
|---|---|---|
| `supabase/migrations/20261212000000_programs_plan_catalog.sql` | CREATE | `plan_type`, `duration_months`, `duration_days`, `freeze_days_allowed`, `purchased_at`; fechas nulas mientras está pendiente; CHECK `end_date >= start_date`; estados `pending` y `frozen`; backfill de programas existentes como `custom` |
| `supabase/migrations/20261212100000_programs_booking_functions.sql` | CREATE | `program_end_date`, `recompute_program_dates`, `book_with_program`, `cancel_booking_with_program`; solo `service_role` |
| `src/core/types/index.ts` | UPDATE | `PlanType`, `PLAN_CATALOG`, campos nuevos de `Program`, `status` ampliado, fechas opcionales |
| `src/core/types/supabase.ts`, `src/core/mappers/ProgramMapper.ts` | UPDATE | Columnas nuevas y fechas nulas |
| `src/core/repositories/index.ts` | UPDATE | `IBookingRepository.createWithProgram`, `cancelWithProgram`; `IProgramRepository.recomputeDates` |
| `src/core/services/SupabaseDataService.ts` | UPDATE | Llamadas a las RPC nuevas |
| `src/core/repositories/localStorage.ts` | UPDATE | Misma regla en modo local |
| `src/core/models/BookingCommandsModel.ts` | UPDATE | Reservar y cancelar con las operaciones atómicas; reprogramar recalcula fechas |
| `src/core/models/ProgramModel.ts` | UPDATE | `createProgram` por catálogo (pendiente, sin fechas), `computeEndDate` para vista previa, `getCurrentProgram` (vigente o pendiente), un solo plan en curso por cliente |
| `src/core/view-models/ProgramViewModel.ts` | UPDATE | Estado del formulario por catálogo |
| `src/components/trainer/CreateProgramForm.tsx` | UPDATE | Dos desplegables y campos de "Otro"; sin fechas |
| `src/components/trainer/ProgramListView.tsx`, `src/components/ClientProgramView.tsx` | UPDATE | Mostrar "Pendiente de inicio" y fechas cuando existan |
| `tests/**`, `e2e/trainer-programs-flow.spec.ts` | CREATE / UPDATE | Ver Tasks |
| `DEVELOPMENT.md` | UPDATE | Orden de despliegue: migración → función → pantalla |

## Tasks
### Task 1: Migración del catálogo (PR A)
- **Action**: Columnas nuevas con valores por defecto (`plan_type 'custom'`, `freeze_days_allowed 0`, `purchased_at current_date`); `start_date`/`end_date` admiten NULL con CHECK `status = 'pending' OR (start_date IS NOT NULL AND end_date IS NOT NULL)`; CHECK `end_date >= start_date`; CHECK de estado con `pending` y `frozen` sin renombrar los actuales; CHECK de coherencia (`custom` exige `duration_days`, el resto `duration_months`); backfill `purchased_at = created_at::date` y `duration_days = end_date - start_date + 1`.
- **Mirror**: `20261110100000_programs_atomic_session_functions.sql`
- **Validate**: `supabase db reset` en local; la app actual sigue creando y listando programas

### Task 2: Funciones SQL atómicas (PR A)
- **Action**: `program_end_date(start, plan_type, months, days)`. `recompute_program_dates(id)`: si el inicio ya ocurrió (≤ hoy en Lima) no cambia; si no, inicio = fecha en Lima de la reserva confirmada más temprana del plan y fin calculado; sin reservas → `pending` con fechas nulas. `book_with_program(...)`: bloquea con `FOR UPDATE` el plan del cliente (vigente; si no, el pendiente más antiguo), inserta la reserva, descuenta si quedan sesiones, guarda `program_id`, activa y recalcula; sin plan o sin sesiones inserta la reserva sin plan (como hoy). `cancel_booking_with_program(booking_id, client_id)`: cancela si está confirmada y es del cliente, devuelve la sesión sin exigir estado `active` y recalcula. `REVOKE` a `PUBLIC, anon, authenticated`; `GRANT` a `service_role`.
- **Mirror**: `20261110100000_programs_atomic_session_functions.sql`, `20261111000000_close_direct_writes.sql`
- **Validate**: script SQL contra el stack local: la primera reserva activa; reservar antes adelanta inicio y fin; cancelar la única vuelve a pendiente; dos reservas simultáneas descuentan 2; duplicado → `23505`

### Task 3: Tipos, mapeo y repositorios (PR B, TDD)
- **Action**: `PlanType`, `PLAN_CATALOG` (monthly 1 mes/7 días, bimonthly 2/10, quarterly 3/14, custom), campos nuevos en `Program`, `ProgramRow` y `ProgramMapper`; `createWithProgram`, `cancelWithProgram`, `recomputeDates` en Supabase (RPC) y local.
- **Mirror**: `SupabaseDataService.ts:235-245`, `:379-383`; `localStorage.ts:397-450`
- **Validate**: `npx vitest run tests/unit/core/services/SupabaseDataService.test.ts tests/unit/core/repositories tests/unit/core/mappers`

### Task 4: Casos de uso de reservas (PR B, TDD)
- **Action**: `BookingCommandsModel.createBooking` valida con `BookingModel` y persiste con `createWithProgram`; `cancelBooking` con `cancelWithProgram`; `rescheduleBooking` llama a `recomputeDates` del plan de la reserva. El handler no cambia de contrato.
- **Mirror**: `BookingCommandsModel.ts:39-74`; `bookingsHandler.ts:98-119`
- **Validate**: `npx vitest run tests/unit/core/models/BookingCommandsModel.test.ts tests/unit/server tests/integration`

### Task 5: Registro por catálogo (PR C, TDD)
- **Action**: `ProgramModel.createProgram` con `planType`, `totalSessions` y `durationDays` para "Otro"; nace `pending` sin fechas; nombre por defecto "Mensual · 12 sesiones"; rechaza si el cliente ya tiene un plan pendiente, vigente o congelado. `computeEndDate` para la vista previa (15 ene → 14 feb; 31 ene + 1 mes → 28 feb). `ProgramViewModel` y `CreateProgramForm` con los desplegables y `data-testid`; sin opción dúo.
- **Mirror**: `ProgramModel.ts:14-40`, `:186-213`; `ProgramViewModel.ts:100-150`
- **Validate**: `npx vitest run tests/unit/core/models/ProgramModel.test.ts tests/unit/core/view-models tests/unit/components/trainer`

### Task 6: Vistas y E2E (PR C)
- **Action**: `ProgramListView` y `ClientProgramView` muestran "Pendiente de inicio" o las fechas. E2E: crear plan Mensual 12 → aparece pendiente → el cliente reserva → aparece vigente con fechas. Actualizar `DEVELOPMENT.md`.
- **Mirror**: `e2e/trainer-programs-flow.spec.ts`
- **Validate**: `npx playwright test e2e/trainer-programs-flow.spec.ts`

## Validation
```bash
npm run lint
npx tsc --noEmit
npx vitest run
npm run build
npx playwright test e2e/trainer-programs-flow.spec.ts
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| La función de reservas llama a las RPC antes de que la migración esté en producción | High si se integra todo junto | PR A (migración) → verificar en producción → PR B (servidor) → PR C (pantalla) |
| Fechas nulas rompen pantallas que asumen inicio y fin | Medium | Tipos opcionales para que `tsc` marque cada uso; tests con plan pendiente |
| "Mensual" resulta ser 30 días y no mes calendario | Medium | Regla aislada en `program_end_date` y `computeEndDate`; validar con Diego y JP |
| El entrenador escribe planes directamente y se salta "un solo plan en curso" | Medium | Validación en el Model; mover la escritura al servidor en un hito posterior |
| Modo local no ejerce la atomicidad del servidor | High | Misma regla en el repositorio local y verificación contra el stack local |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
