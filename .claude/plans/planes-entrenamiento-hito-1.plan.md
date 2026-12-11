# Plan: Planes de entrenamiento — Registrar plan por catálogo (Hito 1)

**Source PRD**: `.claude/prds/planes-entrenamiento.prd.md`
**Selected Milestone**: 1 — Registrar plan por catálogo
**Complexity**: Large (migración + funciones SQL atómicas + Edge Function + formulario del entrenador)
**Estado**: PROPUESTA — las decisiones D1–D10 son recomendaciones y esperan confirmación antes de escribir código

## Summary
El entrenador registra un plan eligiendo duración (Mensual, Bimensual, Trimestral u Otro) y sesiones (8, 12, 16 u Otro) en dos desplegables. El plan nace **pendiente**, sin fechas; la primera reserva confirmada lo **activa** y fija inicio y fin, que se recalculan al reservar, cancelar o reprogramar. Reservar + consumir sesión + recalcular fechas pasa a ser **una sola operación atómica en SQL**, llamada solo desde la Edge Function `bookings`. En este hito **no se bloquea ninguna reserva** (eso es el hito 2): sin plan o sin sesiones se reserva como hoy, sin consumir. Renovar deja de crear un plan de 30 días fijos y abre el mismo formulario de catálogo.

## Decisiones propuestas (confirmar antes de implementar)
| # | Tema | Propuesta | Alternativa descartada |
|---|---|---|---|
| D1 | Catálogo | Constante `PLAN_CATALOG` en `src/core/types/`: `monthly` (1 mes, 7 días de freezing), `bimonthly` (2, 10), `quarterly` (3, 14), `custom` (días y freezing indicados). Sesiones sugeridas `[8, 12, 16]` + número libre | Tabla editable en la base de datos (fuera de alcance en el PRD) |
| D2 | Fecha de fin | Mes calendario: `inicio + N meses − 1 día` (S2). `custom`: `inicio + días − 1`. Se calcula en SQL (autoridad) y en el Model solo para la vista previa | 30 días fijos por mes |
| D3 | Fecha de inicio | Fecha en Lima (`starts_at AT TIME ZONE 'America/Lima'`) de la reserva confirmada **más temprana** del plan; se recalcula al reservar, cancelar y reprogramar, salvo que el entrenador la haya fijado a mano (D8) | Fecha de la primera reserva creada (se rompe si luego reserva antes) |
| D4 | Plan del que sale la sesión | El activo; si no hay, el pendiente más antiguo por `purchased_at`. Misma regla en SQL y en modo local | Elegir el plan en la pantalla de reserva |
| D5 | Cancelar la única reserva | El plan vuelve a **pendiente** con fechas en blanco y la sesión se devuelve. Si la fecha estaba fijada a mano, queda activo | Dejar las fechas aunque no quede reserva |
| D6 | Arranque a los 15 días (S3) | En este hito solo se **muestra**: "Empieza a más tardar el {compra + 15}". El arranque efectivo y el bloqueo se aplican en el hito 2 con la evaluación al leer | Tarea programada que active planes (requiere cambio de configuración del proyecto) |
| D7 | Renovar | Abre el formulario de catálogo con el cliente ya elegido; crea un plan **pendiente**. El plan anterior se sigue expirando como hoy hasta el hito 3, que lo cambia por "próximo plan" | Mantener los 30 días fijos |
| D8 | Corregir inicio | El entrenador puede fijar la fecha de inicio desde la lista de planes; marca `start_date_overridden` y recalcula el fin. Se rechaza si deja reservas confirmadas fuera de las fechas | Fecha de inicio siempre automática |
| D9 | Nombre y descripción | Nombre autogenerado y editable ("Mensual · 12 sesiones"); descripción opcional. Se quita el texto de ejemplo "David Beckham $X" | Mantener ambos obligatorios |
| D10 | Programas existentes | Quedan como `custom` con sus fechas, estado y sesiones actuales; `purchased_at = created_at` en fecha | Pedir al entrenador que los vuelva a cargar |

## Hallazgos del código (grounding)
- `programs` (`supabase/migrations/20260101000000_initial_schema.sql:75-91`): `start_date`/`end_date` `NOT NULL`, `CHECK (end_date > start_date)` y `status IN ('active','inactive','expired')`. Hay que permitir fechas en blanco, cambiar el CHECK a `>=` (un plan "Otro" de 1 día) y añadir `pending` (y `frozen`, ya pensando en el hito 4) **sin renombrar** los valores actuales: la app y la función desplegadas siguen escribiendo valores válidos durante la transición.
- `ProgramModel.getActiveProgram` (`src/core/models/ProgramModel.ts:42`) solo busca `status === 'active'`: un plan pendiente nunca consumiría sesiones. Por eso la activación con la primera reserva entra en este hito.
- `BookingCommandsModel.createBooking` (`src/core/models/BookingCommandsModel.ts:39-66`) crea la reserva y **después** consume la sesión en otra llamada: si falla a mitad, queda una reserva sin sesión. Se reemplaza por una RPC atómica.
- `restore_program_session` (`supabase/migrations/20261110100000_programs_atomic_session_functions.sql:25-34`) exige `status='active'`: no devolvería la sesión de un plan que terminó al agotarlas. La nueva función de cancelar no tiene esa condición.
- `rescheduleBooking` no toca el programa; ahora debe recalcular el inicio del plan de la reserva.
- `guard_client_program_update` (`20261110000000_bookings_starts_at.sql:37`) quedó sin uso desde `20261111000000_close_direct_writes.sql`; se elimina en la migración para no tener que mantenerla con las columnas nuevas.
- `ProgramModel.validateProgramData` (`ProgramModel.ts:186-213`) exige fechas y rechaza inicio en el pasado; con fechas automáticas esas reglas salen y entran las del catálogo. Esto también resuelve el pendiente del 13 ago (no dejaba elegir hoy).
- El entrenador escribe `programs` directamente desde el navegador por RLS; el servidor no valida el catálogo. Se acepta en este hito (riesgo en el PRD) y se valida en el Model.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Migración | `supabase/migrations/20261110100000_programs_atomic_session_functions.sql` | Cabecera explicando el porqué; `CREATE OR REPLACE FUNCTION`; `REVOKE ... FROM PUBLIC, anon`; `GRANT EXECUTE` solo a `service_role` (como dejó `20261111000000_close_direct_writes.sql`) |
| RPC desde el repositorio | `src/core/services/SupabaseDataService.ts:379-383` (`callSessionFunction`) | `supabase.rpc(nombre, args)`; 0 filas → `null`; `23505` → `BookingDuplicateError` (`:235-245`) |
| Repositorio local | `src/core/repositories/localStorage.ts:397-450` | Misma interfaz, misma regla en memoria |
| Caso de uso | `src/core/models/BookingCommandsModel.ts:39-74` | `resolveSlot` → Model → programa; cliente desde la sesión |
| Validación de dominio | `src/core/models/ProgramModel.ts:186-213` | `ProgramValidationError(campo, mensaje)` |
| Errores | `src/core/types/errors.ts:80-122` | `class ...Error extends Error` con `name` y datos públicos |
| Handler HTTP | `src/server/bookingsHandler.ts:54-103`, `:122-146` | `parseCommand`, `toErrorResponse`; errores desconocidos → 500 |
| ViewModel | `src/core/view-models/ProgramViewModel.ts:100-170` | `isSubmitting`, `runInAction`, error como string |
| Formulario | `src/components/trainer/CreateProgramForm.tsx` | `data-testid` en cada control |
| Tests de Model | `tests/unit/core/models/ProgramModel.test.ts` | Mock de `IDataService`, fechas fijas |
| Tests de handler / gateway | `tests/unit/server/bookingsHandler.test.ts`, `tests/unit/core/services/SupabaseDataService.test.ts` | Casos por código HTTP; RPC mockeada |
| Integración | `tests/integration/ProgramFlow.integration.test.ts`, `BookingFlow.integration.test.ts` | `LocalStorageDataService` real |
| E2E | `e2e/trainer-programs-flow.spec.ts` | Modo local; entrar y navegar por enlaces |

## Files to Change
| File | Action | Why |
|---|---|---|
| `supabase/migrations/20261212000000_programs_plan_catalog.sql` | CREATE | Columnas `plan_type`, `duration_months`, `duration_days`, `freeze_days_allowed`, `purchased_at`, `start_date_overridden`; fechas nulas; CHECK `>=`; estados `pending`/`frozen`; backfill D10; quitar `guard_client_program_update` |
| `supabase/migrations/20261212100000_programs_booking_functions.sql` | CREATE | `program_end_date(...)`, `recompute_program_dates(program_id)`, `book_with_program(...)`, `cancel_booking_with_program(...)`; solo `service_role` |
| `src/core/types/index.ts` | UPDATE | `PlanType`, `PLAN_CATALOG`, `Program` con campos nuevos y `status` ampliado; `startDate`/`endDate` opcionales |
| `src/core/types/supabase.ts`, `src/core/mappers/ProgramMapper.ts` | UPDATE | Columnas nuevas y fechas nulas |
| `src/core/types/errors.ts` | UPDATE | `ProgramStartDateConflictError` (D8) |
| `src/core/repositories/index.ts` | UPDATE | `IBookingRepository.createWithProgram`, `cancelWithProgram`; `IProgramRepository.recomputeDates` |
| `src/core/services/SupabaseDataService.ts` | UPDATE | Llamadas a las RPC nuevas |
| `src/core/repositories/localStorage.ts` | UPDATE | Misma lógica en modo local (D3–D5) |
| `src/core/models/ProgramModel.ts` | UPDATE | `createProgram` por catálogo, `computeEndDate` (vista previa), `getCurrentProgram` (activo o pendiente), `overrideStartDate`, `renewProgram` (D7); validaciones nuevas |
| `src/core/models/BookingCommandsModel.ts` | UPDATE | Reservar y cancelar con las operaciones atómicas; reprogramar recalcula fechas |
| `src/core/models/BookingModel.ts` | UPDATE | Validaciones de reserva siguen aquí; la persistencia pasa a `createWithProgram` / `cancelWithProgram` |
| `src/server/bookingsHandler.ts` | UPDATE | Sin acciones nuevas; mapear errores nuevos si los hay |
| `src/core/view-models/ProgramViewModel.ts` | UPDATE | Estado del formulario por catálogo, vista previa de fin, renovar con catálogo, corregir inicio |
| `src/components/trainer/CreateProgramForm.tsx` | UPDATE | Dos desplegables + campos de "Otro"; sin fechas; nombre autogenerado (D9); negrita pendiente del 13 ago |
| `src/components/trainer/RenewProgramModal.tsx` | UPDATE | Reutiliza el formulario de catálogo |
| `src/components/trainer/ProgramListView.tsx` | UPDATE | Estado "Pendiente de inicio", fechas o "Empieza a más tardar el …", acción corregir inicio |
| `src/components/ClientProgramView.tsx` | UPDATE | Mostrar plan pendiente y su fecha límite de inicio |
| `tests/...`, `e2e/trainer-programs-flow.spec.ts` | CREATE/UPDATE | Ver Tasks |
| `DEVELOPMENT.md` | UPDATE | Orden de despliegue: migración → función → app |
| `.claude/prds/planes-entrenamiento.prd.md` | UPDATE | Hito 1 → `complete` al cerrar; D1–D10 al confirmarse |

## Tasks
### PR A — Base de datos (aditiva, sin cambios visibles)

### Task 1: Migración del catálogo
- **Action**: Columnas nuevas con valores por defecto (`plan_type 'custom'`, `freeze_days_allowed 0`, `purchased_at current_date`, `start_date_overridden false`); `start_date`/`end_date` admiten NULL; CHECK `end_date >= start_date`; CHECK de estado con `pending` y `frozen`; CHECK de coherencia (`custom` exige `duration_days`, el resto `duration_months`); backfill D10; `DROP FUNCTION guard_client_program_update` y su trigger.
- **Mirror**: `20261110100000_programs_atomic_session_functions.sql`
- **Validate**: `supabase db reset` local; la app actual sigue creando programas con fechas sin errores

### Task 2: Funciones SQL atómicas
- **Action**: `program_end_date(start, plan_type, months, days)`; `recompute_program_dates(id)` (D3, D5, respeta `start_date_overridden`); `book_with_program(...)`: elige el plan (D4) con `FOR UPDATE`, inserta la reserva, consume la sesión si hay, recalcula fechas y pasa a `active`; sin plan o sin sesiones inserta la reserva sin `program_id` (no bloquea en este hito); `cancel_booking_with_program(booking_id, client_id)`: cancela si está confirmada, devuelve la sesión sin exigir `active`, recalcula. `REVOKE` a `PUBLIC, anon, authenticated`; `GRANT` a `service_role`.
- **Validate**: script SQL contra el stack local: primera reserva activa el plan; reservar antes adelanta inicio y fin; cancelar la única vuelve a pendiente; cancelar con fecha fijada no la toca; concurrencia: dos reservas simultáneas consumen 2 sesiones

### PR B — Servidor y modelos (la función usa las RPC; se mergea después de verificar PR A en producción)

### Task 3: Tipos, catálogo y mapeo (TDD)
- **Action**: `PlanType`, `PLAN_CATALOG`, campos nuevos en `Program`, `ProgramRow` y `ProgramMapper` con fechas nulas.
- **Validate**: `npx tsc --noEmit`; `npx vitest run tests/unit/core/mappers`

### Task 4: Repositorios (TDD: tests primero)
- **Action**: `createWithProgram`, `cancelWithProgram`, `recomputeDates` en Supabase (RPC) y local (misma regla). `23505` → `BookingDuplicateError`.
- **Mirror**: `SupabaseDataService.ts:235-245`, `:379-383`; `localStorage.ts:397-450`
- **Validate**: `npx vitest run tests/unit/core/services/SupabaseDataService.test.ts tests/unit/core/repositories`

### Task 5: `ProgramModel` por catálogo (TDD)
- **Action**: `createProgram` con `planType`, `totalSessions`, `durationDays`/`freezeDays` para `custom`; estado `pending`; sin fechas. `computeEndDate` (15 ene → 14 feb; 31 ene + 1 mes → 27/28 feb; 30 días custom). `getCurrentProgram`. `overrideStartDate` con `ProgramStartDateConflictError`. `renewProgram` según D7. Se mantiene "no dos planes activos por cliente" y se permite uno pendiente.
- **Validate**: `npx vitest run tests/unit/core/models/ProgramModel.test.ts`

### Task 6: `BookingCommandsModel` y handler (TDD)
- **Action**: reservar → validaciones de `BookingModel` + `createWithProgram`; cancelar → `cancelWithProgram`; reprogramar → `recomputeDates` del plan de la reserva. El `clientId` sale del token.
- **Validate**: `npx vitest run tests/unit/core/models/BookingCommandsModel.test.ts tests/unit/server`

### Task 7: Integración y verificación con el stack local
- **Action**: `LocalStorageDataService` real: plan pendiente → reservar lo activa con fechas correctas → cancelar lo devuelve a pendiente → reservar sin plan crea la reserva sin consumir. Stack local con la función servida: mismos casos con 200/409.
- **Validate**: `npx vitest run tests/integration`; script de punta a punta local

### PR C — Pantalla del entrenador y del cliente

### Task 8: ViewModel y formulario (TDD)
- **Action**: `ProgramViewModel` con duración, sesiones, campos de "Otro", vista previa ("Termina 4 semanas después de la primera sesión" / fechas si ya empezó), renovar con catálogo y corregir inicio. `CreateProgramForm` y `RenewProgramModal` con los desplegables y `data-testid`.
- **Validate**: `npx vitest run tests/unit/core/view-models tests/unit/components/trainer`

### Task 9: Listas, E2E y cierre
- **Action**: `ProgramListView` y `ClientProgramView` con "Pendiente de inicio" y "Empieza a más tardar el …". E2E: crear plan Mensual 12 → aparece pendiente → el cliente reserva → aparece activo con fechas. Actualizar `DEVELOPMENT.md`, el PRD y registrar evidencia en `.claude/tdd/planes-entrenamiento-hito-1.tdd.md`.
- **Validate**: bloque Validation completo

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
| La función usa las RPC antes de que la migración esté en producción (500) | High si se mergea todo junto | 3 PRs en orden: migración → servidor → pantalla, verificando cada despliegue |
| Fechas en blanco rompen pantallas que asumen `startDate`/`endDate` | Medium | Tipos opcionales: `tsc` marca cada uso; tests de las vistas con plan pendiente |
| Cambiar el inicio deja reservas fuera de las fechas del plan | Medium | `recompute_program_dates` y `overrideStartDate` lo rechazan |
| Un supuesto (S2, S3, S4, S8) cambia tras hablar con el cliente | Medium | Reglas aisladas en `program_end_date` y `PLAN_CATALOG`; validar antes de cerrar el hito |
| Modo local no ejerce la garantía atómica | High | Se declara; misma regla en el repositorio local y verificación con el stack local (Task 7) |
| El entrenador puede escribir planes inválidos saltándose la app | Medium | Aceptado en el PRD; CHECK de coherencia en la tabla y validación en el Model |
| Sobreventa de cupos (aforo no atómico) | Medium | Sin cambios (#178/#182) |

## Acceptance
- [ ] D1–D10 confirmadas por Ricardo
- [ ] El entrenador registra un plan con los desplegables, sin escribir fechas, y queda pendiente
- [ ] La primera reserva confirmada activa el plan y fija inicio y fin según D2–D3; cancelar la única lo devuelve a pendiente
- [ ] Reservar, consumir la sesión y recalcular fechas ocurre en una sola operación en el servidor
- [ ] Ninguna reserva se bloquea todavía (comportamiento de hoy sin plan o sin sesiones)
- [ ] Migración y función desplegadas y verificadas antes de mergear la pantalla
- [ ] `lint`, `tsc`, `vitest`, `build` y E2E pasan; sin `any`; lógica en Models y servidor
