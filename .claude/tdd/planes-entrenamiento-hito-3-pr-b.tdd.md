# TDD: planes de entrenamiento, hito 3, PR B (reglas del modelo)

**Plan**: `.claude/plans/planes-entrenamiento-hito-3.plan.md` (Task 2)
**PRD**: `.claude/prds/planes-entrenamiento.prd.md`, hito 3

## Recorridos
- Como entrenador, registro el siguiente plan de un cliente mientras el actual sigue en curso; queda pendiente y enlazado al actual, que no cambia.
- Como entrenador, no puedo dejar dos planes siguientes para el mismo cliente.
- Como entrenador, termino un plan vigente o congelado antes de tiempo: vence hoy (día de Lima) y sus citas futuras se mantienen; antes sé cuántas hay.
- Como cliente, veo mi plan siguiente y, en modo local, la reserva usa ese plan cuando el actual ya no sirve para la fecha.

## Reporte por tarea
**Task 2 – reglas del modelo**
- Resumen: `createProgram` admite un plan siguiente (como máximo un pendiente por cliente, `NextProgramAlreadyExistsError`); `renewProgram(programId, plan)` registra el siguiente por catálogo con `previousProgramId` y ya no vence el actual ni fija 30 días; `endProgramEarly`, `countFutureBookings` y `getNextProgram` en `ProgramModel`; `ProgramViewModel` con `renewProgram(programId, plan)`, `endProgramEarly`, `countFutureBookings` y `nextProgram`; `Program.endedEarlyOn` mapeado a `ended_early_on`; `pickPlanForBooking` sin bloqueo elige el primer plan usable; el repositorio local no revive un plan terminado al cancelar. `RenewProgramModal` llama con el mismo tipo de plan (las pantallas con el catálogo llegan en PR C).
- RED: `npx vitest run tests/unit/core/models/ProgramModel.test.ts tests/unit/core/utils/planEligibility.test.ts tests/unit/core/mappers/ProgramMapper.test.ts tests/integration/ProgramPlanBooking.integration.test.ts` → 22 fallidas (p. ej. "con un plan active en curso registra el siguiente como pendiente", "terminar un plan vigente lo vence hoy y anota el día", "sin bloqueo, un vigente sin sesiones pasa al siguiente", "cancelar una cita de un plan terminado antes de tiempo no lo revive"). `npx vitest run tests/unit/core/view-models/ProgramViewModel.test.ts` → 6 fallidas de 47.
- Primer GREEN parcial: 2 fallidas. En modo local `endedEarlyOn` volvía como texto (`expected '2026-12-11T00:00:00.000Z' to be an instance of Date`): se lee como fecha al cargar. El aviso de `createProgram` cambió de texto ("ya tiene registrado su siguiente plan"): se actualizó la prueba que lo verifica.
- Pruebas del comportamiento anterior que se cambiaron a propósito: en `ProgramFlow.integration.test.ts` y `ProgramModel.test.ts`, renovar ya no vence el actual ni crea un plan vigente, y un cliente con plan vigente sí puede tener un plan siguiente.
- GREEN: `npx vitest run` → 43 archivos, 853 pruebas pasan; `npx tsc --noEmit` sin errores; `npx eslint src tests` 0 errores (7 avisos que ya existían).

## Garantías
| # | Qué se garantiza | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 1 | Con un plan vigente o congelado se registra el siguiente como pendiente, sin fechas | `ProgramModel.test.ts: con un plan %s en curso registra el siguiente como pendiente` | unit | PASS |
| 2 | Un segundo plan pendiente se rechaza con el nombre del cliente | `ProgramModel.test.ts: rechaza si el cliente ya tiene un plan pendiente`, `el aviso nombra al cliente…` | unit | PASS |
| 3 | Renovar registra el siguiente por catálogo, pendiente, enlazado, sin tocar el actual | `ProgramModel.test.ts: registra el siguiente plan por catálogo…`; `ProgramFlow.integration.test.ts: registra el siguiente plan pendiente y el actual sigue vigente` | unit + integración | PASS |
| 4 | Terminar un plan: vencido, fin y `endedEarlyOn` hoy en Lima; si aún no empieza, el fin queda en su inicio; solo vigente o congelado | `ProgramModel.test.ts: cambio de plan al terminar (hito 3)` | unit | PASS |
| 5 | Cuenta las citas confirmadas del plan desde hoy, de todos sus clientes, sin repetir | `ProgramModel.test.ts: cuenta las citas confirmadas del plan desde hoy` | unit | PASS |
| 6 | El plan siguiente es el pendiente solo si hay uno vigente o congelado | `ProgramModel.test.ts: el plan siguiente es…`, `sin plan en curso…` | unit | PASS |
| 7 | Sin bloqueo, la reserva pasa al siguiente si el actual no tiene sesiones o la fecha queda fuera | `planEligibility.test.ts`; `ProgramPlanBooking.integration.test.ts: Cambio de plan al terminar en modo local` | unit + integración | PASS |
| 8 | En modo local, cancelar una cita de un plan terminado no lo revive | `ProgramPlanBooking.integration.test.ts: cancelar una cita de un plan terminado…` | integración | PASS |
| 9 | `ended_early_on` se lee y se escribe | `ProgramMapper.test.ts: término anticipado (hito 3)` | unit | PASS |
| 10 | El VM agrega el siguiente plan, reemplaza el terminado, cuenta citas (0 si falla) y carga `nextProgram` | `ProgramViewModel.test.ts` | unit | PASS |

## Cobertura y huecos
- La pantalla de renovar con los desplegables, el botón "Terminar plan" y la etiqueta "Siguiente" llegan en PR C.
- Supuestos del plan: un plan siguiente como máximo; las citas futuras de un plan terminado se mantienen.

## Evidencia para el squash
RED y GREEN arriba, con los comandos y resultados reales.
