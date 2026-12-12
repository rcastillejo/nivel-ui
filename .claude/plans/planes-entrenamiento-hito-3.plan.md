# Plan: Planes de entrenamiento — Cambio de plan al terminar

**Source PRD**: `.claude/prds/planes-entrenamiento.prd.md`
**Selected Milestone**: 3 — Cambio de plan al terminar
**Complexity**: Medium

## Summary
"Renovar" deja de cortar el plan actual y de fijar 30 días: ahora registra el siguiente plan por catálogo (mismos desplegables que al crear), que queda pendiente y enlazado al anterior; el cliente lo empieza a usar solo cuando el actual termina (por fecha, por sesiones o porque el entrenador lo termina). El entrenador puede "Terminar plan" antes de tiempo: el plan pasa a vencido con fin hoy y ya no vuelve a vigente al cancelar una cita. Al reservar, si el plan vigente no sirve para esa fecha (sin sesiones o fuera de su periodo), se usa el siguiente pendiente también con el bloqueo apagado. Supuestos por validar con el cliente: se puede dejar registrado como máximo un plan siguiente mientras el actual sigue en curso (pregunta abierta "¿Se puede dejar registrado el próximo plan…?"); al terminar un plan antes de tiempo, sus citas futuras se mantienen confirmadas y enlazadas a ese plan, y la pantalla avisa cuántas hay antes de confirmar (pregunta abierta "¿Qué pasa con las citas futuras…?").

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `supabase/migrations/20261213000000_programs_require_plan.sql`, `.claude/plans/planes-entrenamiento-hito-2.plan.md` | Migración `YYYYMMDDHHMMSS_descripcion.sql` con cabecera del porqué; plan `{prd}-hito-N.plan.md` |
| Errors | `src/core/types/errors.ts:131-139` | `ActiveProgramAlreadyExistsError` con `clientId` y nombre; mensaje en español para la pantalla |
| Errors (VM) | `src/core/view-models/ProgramViewModel.ts:188-200` | El VM captura el error, guarda `error` y devuelve `false` |
| Logging | — | No hay logging estructurado en Models ni VMs; no se añade |
| Data access | `src/core/models/ProgramModel.ts:61-87`, `:180-191` | `programs.create` para registrar; `programs.save` para cambiar estado (el entrenador escribe por RLS) |
| Data access (SQL) | `supabase/migrations/20261213000000_programs_require_plan.sql:118-170`, `:298-345` | `pick_program_for_booking` elige plan; `cancel_booking_with_program` devuelve la sesión y reactiva |
| Data access (local) | `src/core/repositories/localStorage.ts` | Misma regla de elección de plan en memoria |
| Mapeo de columnas | `src/core/services/SupabaseDataService.ts` (mapeo de `programs`) | snake_case en la base ↔ camelCase en `Program` |
| UI | `src/components/trainer/RenewProgramModal.tsx`, `src/components/trainer/CreateProgramForm.tsx:16-18`, `:97` | Modal con `data-testid`; desplegables del catálogo `PLAN_CATALOG` |
| Tests | `supabase/tests/programs_require_plan.test.sql`, `tests/unit/core/models/ProgramModel.test.ts:335`, `tests/unit/components/trainer/ProgramListView.test.tsx`, `tests/integration/ProgramPlanBooking.integration.test.ts` | SQL contra la base del CI; Vitest con mocks y fecha fija; integración con `LocalStorageDataService` |

## Files to Change
| File | Action | Why |
|---|---|---|
| `supabase/migrations/20261214000000_programs_plan_change.sql` | CREATE | Columna `ended_early_on`; `cancel_booking_with_program` no reactiva un plan terminado antes de tiempo; `pick_program_for_booking` pasa al plan pendiente cuando el vigente no sirve, también con el bloqueo apagado |
| `supabase/tests/programs_plan_change.test.sql` | CREATE | Reglas de cambio de plan y de término anticipado en la base |
| `src/core/types/index.ts` | UPDATE | `Program.endedEarlyOn?: Date \| null` |
| `src/core/services/SupabaseDataService.ts`, `src/core/repositories/localStorage.ts` | UPDATE | Mapear `ended_early_on`; misma elección de plan y misma regla al cancelar en modo local |
| `src/core/types/errors.ts` | UPDATE | `NextProgramAlreadyExistsError` (ya tiene un plan siguiente registrado); mensaje de `ActiveProgramAlreadyExistsError` ajustado |
| `src/core/models/ProgramModel.ts` | UPDATE | `createProgram` admite un plan siguiente; `renewProgram(programId, plan)` registra el siguiente por catálogo; `endProgramEarly(programId)`; `countFutureBookings(programId)`; `getNextProgram(clientId)` |
| `src/core/view-models/ProgramViewModel.ts` | UPDATE | `renewProgram`, `endProgramEarly`, plan siguiente del cliente |
| `src/components/trainer/RenewProgramModal.tsx` | UPDATE | Registrar el siguiente plan con los desplegables del catálogo |
| `src/components/trainer/ProgramListView.tsx` | UPDATE | Botón "Terminar plan" con confirmación y aviso de citas futuras; plan pendiente marcado "Siguiente" cuando el cliente tiene uno en curso |
| `src/components/ClientProgramView.tsx` | UPDATE | Mostrar "Siguiente plan" cuando existe |
| `tests/**` | CREATE / UPDATE | Ver Tasks |

## Tasks
### Task 1: Migración del cambio de plan (PR A)
- **Action**: `ALTER TABLE programs ADD COLUMN ended_early_on DATE`. `cancel_booking_with_program`: no reactiva un plan con `ended_early_on` no nulo. `pick_program_for_booking`: con el bloqueo apagado elige el primer plan usable (con sesiones y con la fecha dentro de su periodo, como con el bloqueo); si ninguno es usable, mantiene lo de hoy (el primero con sesiones, si no sin plan). Con el bloqueo encendido no cambia. `refresh_program_status` y `recompute_program_dates` no tocan planes vencidos, así que un plan terminado no recalcula fechas.
- **Mirror**: `20261213000000_programs_require_plan.sql`
- **Validate**: `supabase/tests/programs_plan_change.test.sql` en el CI (Database tests): con un plan vigente sin sesiones y un pendiente, la reserva usa el pendiente con el bloqueo apagado; fuera del periodo del vigente, usa el pendiente; cancelar una cita de un plan terminado devuelve la sesión y el plan sigue vencido.

### Task 2: Reglas del modelo (PR B, TDD)
- **Action**: Un cliente puede tener a la vez un plan en curso (vigente o congelado) y como máximo un plan pendiente; un segundo pendiente lanza `NextProgramAlreadyExistsError`. `renewProgram(programId, { planType, totalSessions, durationDays?, name? })` valida que el plan exista y no esté vencido, y registra el siguiente con `createProgram` y `previousProgramId`; ya no vence el actual ni fija fechas. `endProgramEarly(programId, now)`: solo planes vigentes o congelados; estado `expired`, `endedEarlyOn` hoy en Lima y fin = hoy (o el inicio si el inicio es posterior, para respetar el orden de fechas); un plan pendiente no se termina (sin reservas, se puede anular en otro hito). `countFutureBookings(programId)`: citas confirmadas del plan desde hoy. El repositorio local y el de Supabase mapean `endedEarlyOn` y aplican la misma elección de plan.
- **Mirror**: `ProgramModel.ts:61-87`, `:180-191`; `errors.ts:131-139`
- **Validate**: `npx vitest run tests/unit/core tests/integration`

### Task 3: Pantallas (PR C, TDD)
- **Action**: `RenewProgramModal` pide tipo de plan, sesiones y días (si es "Otro") con los mismos desplegables que `CreateProgramForm`, y explica que el plan siguiente empieza cuando termine el actual. En `ProgramListView`, cada plan vigente o congelado muestra "Registrar siguiente plan" (si no tiene uno) y "Terminar plan", que abre una confirmación con "Este plan tiene n citas futuras; se mantienen confirmadas." cuando n > 0. Un plan pendiente de un cliente con plan en curso se etiqueta "Siguiente". `ClientProgramView` muestra "Siguiente plan: {nombre}" bajo el plan actual.
- **Mirror**: `RenewProgramModal.tsx`, `ProgramListView.tsx:183-191`, `ClientProgramView.tsx`
- **Validate**: `npx vitest run tests/unit/components tests/unit/core/view-models`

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
| El cliente responde que no se puede registrar el próximo plan por adelantado | Medium | La regla vive en `createProgram` y en la elección de plan; supuesto anotado arriba |
| Las citas futuras de un plan terminado deberían cancelarse o moverse al siguiente plan | Medium | Se mantienen y se avisa cuántas hay; la pregunta queda abierta en el PRD |
| Planes antiguos con fechas escritas a mano y un plan siguiente se solapan | Low | La elección de plan usa el periodo de cada plan; con fechas manuales `recompute_program_dates` no cambia nada |
| La regla de SQL y la del modo local divergen | Medium | Los mismos casos en el test SQL y en la integración con `LocalStorageDataService` |
| El cambio en la elección con el bloqueo apagado mueve reservas a otro plan en producción | Low | Solo afecta a clientes con plan siguiente registrado, que hoy no existen porque el modelo no lo permite |

## Acceptance
- [x] All tasks complete
- [x] Validation passes
- [x] Patterns mirrored, not reinvented
