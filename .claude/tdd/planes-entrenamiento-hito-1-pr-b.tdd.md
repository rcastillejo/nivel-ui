# TDD: Planes de entrenamiento, hito 1, PR B (servidor y modelos)

**Source plan**: `.claude/plans/planes-entrenamiento-hito-1.plan.md` (Tasks 3 y 4)
**Source PRD**: `.claude/prds/planes-entrenamiento.prd.md`
**Depende de**: PR A (#221), con las funciones SQL ya aplicadas en producción.

## User journeys
- Como cliente, mi primera reserva activa mi plan pendiente: empieza ese día y vence según su duración.
- Como cliente, si reservo antes, cancelo o muevo mi primera sesión, el inicio y el fin de mi plan se ajustan.
- Como cliente sin plan o sin sesiones, puedo seguir reservando como hoy (la reserva queda sin plan).
- Como dueño del gym, la reserva y el descuento de la sesión no se separan: no hay sesiones perdidas ni dobles.

## Task report

### Task 3: tipos, mapeo y repositorios
- **Resumen**: `PlanType`, `ProgramStatus` (con `pending` y `frozen`), `PLAN_CATALOG` (1/7, 2/10, 3/14), campos de catálogo en `Program`, fechas `Date | null`; `ProgramMapper` lee y escribe las columnas nuevas (sin catálogo escribe "Otro" con fechas fijas, igual que el valor por defecto de la migración); `programEndDate` con la misma regla que `public.program_end_date`; `createWithProgram`, `cancelWithProgram` y `recomputeDates` llaman a las RPC `book_with_program`, `cancel_booking_with_program` y `recompute_program_dates`; el modo local aplica la misma regla en `localStorage`.
- **Comando**: `npx vitest run tests/unit/core/utils/planDates.test.ts tests/unit/core/mappers/ProgramMapper.test.ts tests/unit/core/services/SupabaseDataService.test.ts tests/integration/ProgramPlanBooking.integration.test.ts`

### Task 4: casos de uso de reservas
- **Resumen**: `BookingModel.createBooking` valida igual y persiste con `createWithProgram`; `cancelBooking` usa `cancelWithProgram(id, clientId)` (null = ya cancelada); `BookingCommandsModel` ya no consume ni adjunta el plan en pasos separados; reprogramar llama a `ProgramModel.recomputeDates` del plan de la reserva. El handler HTTP no cambia de contrato.
- **Comando**: `npx vitest run tests/unit/core/models/BookingModel.test.ts tests/unit/core/models/BookingCommandsModel.test.ts tests/integration tests/unit/server`

### RED
Suite completa (`npx vitest run`) con las pruebas nuevas y sin implementación:

```
Test Files  6 failed | 35 passed (41)
     Tests  27 failed | 694 passed (721)
```

Causas, todas por implementación ausente: `Failed to resolve import "@/core/utils/planDates"` (2 suites); `TypeError: Cannot read properties of null (reading 'split')` en `ProgramMapper.toDomain` con un plan pendiente; `createWithProgram`, `cancelWithProgram` y `recomputeDates` sin llamar a las RPC; el modelo seguía usando `create`/`cancelIfConfirmed` y consumía la sesión aparte.

No hay commit RED separado: el hook `precommit` del repositorio ejecuta la suite completa y el hook de ECC prohíbe `--no-verify`. La evidencia RED queda en este informe y en el mensaje del commit GREEN.

### GREEN
```
npx vitest run           → Test Files 41 passed (41) · Tests 737 passed (737)
npx tsc --noEmit         → sin errores
npm run lint             → 0 errores, 7 avisos (los mismos 7 que hay en main)
npm run build            → OK
npm run build:functions  → supabase/functions/bookings/index.js (248 KB)
```

## Test specification

| # | Qué se garantiza | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 1 | Fin de plan igual que en SQL: mes calendario menos un día, ajuste a fin de mes como Postgres, "Otro" = N días contando el inicio | `planDates.test.ts` | unit | PASS |
| 2 | El catálogo ofrece mensual 1 mes/7 días, bimestral 2/10, trimestral 3/14 | `planDates.test.ts: PLAN_CATALOG` | unit | PASS |
| 3 | Un plan pendiente se lee sin fechas; se leen tipo, duración, congelamiento, compra y fechas automáticas; existe el estado congelado | `ProgramMapper.test.ts: planes por catálogo` | unit | PASS |
| 4 | Un programa sin datos de catálogo se escribe como "Otro" con fechas fijas (la pantalla actual sigue funcionando) | `ProgramMapper.test.ts` | unit | PASS |
| 5 | Reservar llama a `book_with_program` con la fila completa y devuelve el plan usado; 23505 → `BookingDuplicateError` | `SupabaseDataService.test.ts: createWithProgram` | unit | PASS |
| 6 | Cancelar llama a `cancel_booking_with_program` con la cita y el cliente; sin fila → null | `SupabaseDataService.test.ts: cancelWithProgram` | unit | PASS |
| 7 | Recalcular llama a `recompute_program_dates` | `SupabaseDataService.test.ts: recomputeDates` | unit | PASS |
| 8 | El modelo valida igual y persiste con la operación atómica; cancela solo con la operación atómica | `BookingModel.test.ts` | unit | PASS |
| 9 | Reservar y cancelar no consumen ni devuelven la sesión en un paso aparte; reprogramar recalcula fechas solo si hay plan y solo si el cambio se aceptó | `BookingCommandsModel.test.ts` | unit | PASS |
| 10 | Modo local: la primera reserva activa el plan con inicio y fin; una reserva anterior adelanta el inicio | `ProgramPlanBooking.integration.test.ts` | integración | PASS |
| 11 | Modo local: sin plan o sin sesiones la reserva queda sin plan; el vigente se usa antes que el pendiente | `ProgramPlanBooking.integration.test.ts` | integración | PASS |
| 12 | Modo local: cancelar devuelve la sesión; sin sesiones el plan vuelve a pendiente; si era la primera, el inicio pasa a la siguiente | `ProgramPlanBooking.integration.test.ts` | integración | PASS |
| 13 | Modo local: reprogramar la primera sesión mueve inicio y fin; fechas fijas y planes ya iniciados no cambian; un plan vencido igual recupera la sesión | `ProgramPlanBooking.integration.test.ts` | integración | PASS |
| 14 | El flujo existente de reservar, cancelar y reprogramar sigue igual con programas de fechas fijas | `BookingFlow.integration.test.ts` (sin cambios) | integración | PASS |

## Coverage and known gaps
- El proyecto no tiene herramienta de cobertura instalada (`@vitest/coverage-*`); no se midió porcentaje.
- Las pruebas E2E de Playwright no se pudieron ejecutar aquí: el entorno no permite descargar el navegador. CI tampoco ejecuta E2E. Este PR solo toca la pantalla del entrenador para no romper con fechas nulas (etiquetas "Pendiente de inicio" y "Congelado"); el formulario por catálogo y su E2E son del PR C.
- El contrato con SQL se verificó comparando nombres: las claves de `BookingMapper.toInsert` coinciden con las que usan las pruebas SQL del PR A (`th.booking`) y los argumentos `p_booking`, `p_booking_id`, `p_client_id`, `p_program_id` con las firmas de las funciones.
- `ProgramModel.consumeSessionForClient`, `ProgramModel.restoreSession` y `BookingModel.attachProgram` quedan sin uso en reservas; se mantienen porque tienen pruebas propias. Se pueden retirar en un PR de limpieza.

## Merge evidence
- RED: 27 pruebas fallidas + 2 suites sin resolver (ver arriba).
- GREEN: 737/737, `tsc`, lint, build y bundle de la Edge Function OK.
- Orden de puesta en producción: las funciones SQL ya están en producción (PR #221); este PR despliega la Edge Function que las usa.
