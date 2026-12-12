# TDD: planes de entrenamiento, hito 2, PR A (base de datos)

**Plan**: `.claude/plans/planes-entrenamiento-hito-2.plan.md` (Task 1)
**PRD**: `.claude/prds/planes-entrenamiento.prd.md`, hito 2

## Recorridos
- Como cliente sin plan vigente, al reservar recibo un motivo claro (sin plan, sin sesiones o fuera de fechas) en lugar de una reserva sin plan, cuando el bloqueo está activo.
- Como cliente, mi plan vence al pasar su fecha de fin o al usar todas sus sesiones, y si cancelo una cita vuelve a estar vigente mientras siga dentro de fechas.
- Como cliente, puedo reprogramar una cita solo dentro del periodo de mi plan; con el inicio aún por ocurrir, todas mis citas deben caber en el periodo.
- Como gimnasio, mientras el bloqueo esté apagado (por defecto) se sigue reservando como en el hito 1.

## Reporte por tarea
**Task 1 – migración `20261213000000_programs_require_plan.sql`**
- Resumen: nuevas funciones `refresh_program_status`, `program_window_check`, `pick_program_for_booking`, `booking_lima_date` y `reschedule_booking_with_program`; `book_with_program` gana `p_require_plan` (por defecto false) y reemplaza la versión de un parámetro; `cancel_booking_with_program` revive el plan vencido por sesiones.
- RED: `TEST_DATABASE_URL=… bash scripts/test-db.sh` → `ERROR: function public.book_with_program(jsonb, boolean) does not exist` / `FAIL programs_require_plan.test.sql` (commit 1d0911c).
- Primer GREEN parcial: `FALLA sin sesiones: se esperaba "plan_required:no_sessions", se obtuvo "plan_required:no_plan"`. El plan sin sesiones vence antes de elegir, así que se añadió: si no queda plan en curso y hay uno vencido por sesiones dentro de fechas, el motivo es `no_sessions`.
- GREEN: `PASS programs_plan_catalog.test.sql` y `PASS programs_require_plan.test.sql` (15 casos nuevos).

## Garantías
| # | Qué se garantiza | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 1 | Sin plan y con bloqueo: P0001 `plan_required:no_plan`, sin crear la reserva | sin plan no se reserva | SQL | PASS |
| 2 | Un plan pendiente permite reservar y se activa | un plan pendiente permite reservar | SQL | PASS |
| 3 | Plan sin sesiones libres: `plan_required:no_sessions`, sin descontar | sin sesiones no se reserva | SQL | PASS |
| 4 | Fecha fuera del periodo fijo: `out_of_range` con "inicio,fin" en HINT; el último día está incluido | fuera de fechas no se reserva | SQL | PASS |
| 5 | Inicio por ocurrir: se puede adelantar si todas las citas caben; si no, `out_of_range` | con inicio por ocurrir… | SQL | PASS |
| 6 | Un plan congelado no permite reservar | un plan congelado no permite reservar | SQL | PASS |
| 7 | Después del fin del plan vigente se usa el pendiente | después del plan vigente se usa el siguiente | SQL | PASS |
| 8 | Con el bloqueo apagado se reserva igual, pero un plan vencido no descuenta y queda `expired` | el plan vence al llegar su fecha de fin | SQL | PASS |
| 9 | Vence al agotar sesiones sin citas por venir; cancelar lo vuelve a vigente | vence al agotar sesiones y cancelar lo reactiva | SQL | PASS |
| 10 | Un plan vencido con sesiones libres (renovado) no revive al cancelar | un plan con sesiones libres no revive al cancelar | SQL | PASS |
| 11 | Reprogramar fuera del periodo falla sin mover la cita; dentro se mueve sin consumir otra sesión | reprogramar respeta las fechas del plan | SQL | PASS |
| 12 | Reprogramar la primera cita de un plan con inicio por ocurrir recalcula inicio y fin | reprogramar recalcula las fechas | SQL | PASS |
| 13 | Reprogramar una cita sin plan: `no_plan` con bloqueo, se mueve sin él; cita ajena no devuelve filas | reprogramar sin plan y citas ajenas | SQL | PASS |
| 14 | Reprogramar a un horario propio ocupado devuelve 23505 | reprogramar a un horario propio ocupado | SQL | PASS |
| 15 | Solo service_role ejecuta las funciones nuevas | permisos | SQL | PASS |
| 16 | Las 18 garantías del hito 1 siguen en verde con la nueva firma | `programs_plan_catalog.test.sql` | SQL | PASS |

## Huecos conocidos
- Ningún código llama todavía a `reschedule_booking_with_program` ni pasa `p_require_plan`: eso es el PR B. Mientras tanto la función de reservas desplegada sigue llamando `book_with_program` con un solo argumento, que resuelve a la nueva firma con el bloqueo apagado.
- Con el bloqueo apagado, desde esta migración los planes activos que pasaron su fin o agotaron sesiones pasan a `expired` en la siguiente reserva del cliente. Las pantallas que muestran "Vencido" llegan en el PR C.
- `refresh_program_status` solo se ejecuta al reservar, reprogramar o cancelar; no hay tarea programada que venza planes sin actividad. La pantalla calculará el estado efectivo (PR C).

## Evidencia para el squash
RED en 1d0911c (función inexistente), GREEN con ambos archivos de prueba SQL en PASS. `npm run validate` pasa en el hook de cada commit.
