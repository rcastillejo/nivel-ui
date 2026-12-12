# TDD: planes de entrenamiento, hito 2, PR B (servidor y mensajes al cliente)

**Plan**: `.claude/plans/planes-entrenamiento-hito-2.plan.md` (Task 2 y Task 3)
**PRD**: `.claude/prds/planes-entrenamiento.prd.md`, hito 2

## Recorridos
- Como cliente sin plan usable, cuando el bloqueo está activo, al reservar o reprogramar veo por qué no se pudo (sin plan, sin sesiones o fuera de las fechas del plan) y qué hacer.
- Como gimnasio, el bloqueo se enciende solo con el secreto `BOOKINGS_REQUIRE_PLAN=true` de la función de reservas; apagado (por defecto) se reserva como en el hito 1.
- Como cliente en modo local (demo), las mismas reglas que en la base de datos.

## Reporte por tarea
**Task 2 – regla pura y error**
- Resumen: `src/core/utils/planEligibility.ts` replica en TypeScript las funciones SQL del PR A (`checkPlanWindow`, `checkPlanForDate`, `effectiveStatus`, `isExpiredBySessions`, `pickPlanForBooking`). `BookingPlanRequiredError` en `src/core/types/errors.ts` con los tres motivos y el periodo del plan.
- RED: `npx vitest run` → `planEligibility.test.ts` no carga (módulo inexistente) junto con el resto de pruebas nuevas.
- GREEN: `npx vitest run tests/unit/core/utils/planEligibility.test.ts` → 17/17 PASS.

**Task 3 – repositorios y casos de uso**
- Resumen: `createWithProgram(booking, { requirePlan })` envía `p_require_plan`; `rescheduleIfConfirmed` se reemplaza por `rescheduleWithProgram`, que llama a `reschedule_booking_with_program` (la base de datos recalcula las fechas del plan, ya no lo hace `BookingCommandsModel`). Los errores P0001 `plan_required:<motivo>` se traducen a `BookingPlanRequiredError` (HINT "inicio,fin" → periodo) y el manejador de la función responde 409 con el mensaje. `src/server/edge/bookings.ts` lee `BOOKINGS_REQUIRE_PLAN`. El repositorio local aplica las mismas reglas y revive el plan al cancelar.
- RED: `npx vitest run` → 34 pruebas en rojo (BookingModel, BookingCommandsModel, SupabaseDataService, bookingsHandler, integración local) por las firmas y el error nuevos; `npx tsc --noEmit` también falla por las firmas.
- Primer GREEN parcial: 806/807. La prueba "sin el bloqueo, un plan que pasó su fin vence" usaba ayer según el reloj de la máquina (UTC, ya en el día siguiente) y Lima seguía en ese día, así que el plan aún no vencía. Se ajustó la prueba a dos días atrás; la regla de producción no cambió.
- GREEN: `npx vitest run` → 43 archivos, 807 pruebas PASS. `npx tsc --noEmit` sin errores. `npm run lint` → 0 errores (7 avisos previos). `npm run build:functions` → `bookings` 256 KB.

## Garantías
| # | Qué se garantiza | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 1 | Sin plan con sesiones el periodo no importa; agotado → `no_sessions` | `planEligibility.test.ts` checkPlanForDate | unit | PASS |
| 2 | Fechas fijas: el primer y el último día cuentan; fuera devuelve el periodo | idem | unit | PASS |
| 3 | Inicio por ocurrir: se puede adelantar si todas las citas caben | idem | unit | PASS |
| 4 | Un plan vence al pasar su fin o al agotar sesiones sin citas por venir | `planEligibility.test.ts` effectiveStatus | unit | PASS |
| 5 | Elección del plan: vigente antes que pendiente; sin bloqueo como en el hito 1; con bloqueo el motivo del primer candidato | `planEligibility.test.ts` pickPlanForBooking | unit | PASS |
| 6 | `book_with_program` recibe `p_require_plan` (false por defecto) | `SupabaseDataService.test.ts` createWithProgram | unit | PASS |
| 7 | P0001 `plan_required:no_sessions` y `out_of_range` con HINT se traducen a `BookingPlanRequiredError` con periodo | idem | unit | PASS |
| 8 | `rescheduleWithProgram` envía la cita destino, devuelve la cita o null y traduce 23505 y P0001 | `SupabaseDataService.test.ts` rescheduleWithProgram | unit | PASS |
| 9 | `BookingModel` pasa `requirePlan` y propaga los errores del plan al reservar y reprogramar | `BookingModel.test.ts` | unit | PASS |
| 10 | `BookingCommandsModel` usa `requirePlan` del constructor (false por defecto) y ya no recalcula fechas | `BookingCommandsModel.test.ts` | unit | PASS |
| 11 | La función responde 409 con el mensaje del plan | `bookingsHandler.test.ts` | unit | PASS |
| 12 | Modo local con bloqueo: sin plan, pendiente, sin sesiones, fuera de fechas (reservar y reprogramar), plan vencido sin bloqueo, cancelar revive | `ProgramPlanBooking.integration.test.ts` | integration | PASS |
| 13 | Todo lo anterior del hito 1 sigue en verde | `npx vitest run` (807) | unit + integration | PASS |

## Decisiones y desvíos
- El mensaje "fuera de fechas" muestra el periodo completo ("Tu plan está vigente del 1 dic 2026 al 31 dic 2026. Elige una fecha dentro de ese periodo.") en lugar de solo la fecha de fin, porque con inicio por ocurrir el cliente también necesita saber desde cuándo.
- No hubo un commit RED aparte: el hook previo al commit ejecuta `npm run validate` (vitest + tsc + eslint) y rechaza un commit con pruebas en rojo. La evidencia RED queda en este reporte.

## Huecos conocidos
- El bloqueo sigue apagado en producción hasta que se configure `BOOKINGS_REQUIRE_PLAN=true` (PR C documenta cuándo).
- Las pantallas aún no muestran "Vencido" ni la lista de clientes sin plan (PR C).
- Sin prueba E2E en navegador (Playwright no corre aquí ni en CI).
