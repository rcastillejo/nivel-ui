# TDD: planes de entrenamiento, hito 3, PR A (base de datos)

**Plan**: `.claude/plans/planes-entrenamiento-hito-3.plan.md` (Task 1)
**PRD**: `.claude/prds/planes-entrenamiento.prd.md`, hito 3

## Recorridos
- Como cliente con un plan siguiente registrado, cuando mi plan actual ya no me sirve para la fecha (sin sesiones o fuera de su periodo), la reserva usa el plan siguiente, también con el bloqueo apagado.
- Como entrenador, cuando termino un plan antes de tiempo, ese plan queda vencido aunque se cancele una de sus citas, y la siguiente reserva del cliente usa su plan siguiente.
- Como gimnasio, si el cliente no tiene plan siguiente, reservar con el bloqueo apagado funciona como en el hito 1.

## Reporte por tarea
**Task 1 – migración `20261214000000_programs_plan_change.sql`**
- Resumen: columna `programs.ended_early_on`; `cancel_booking_with_program` no reactiva un plan terminado antes de tiempo; `pick_program_for_booking` con el bloqueo apagado elige el primer plan usable y, si ninguno lo es, el primero con sesiones.
- RED (test nuevo contra las funciones del hito 2, con la columna añadida a mano para que compile):
  - `FALLA sin sesiones en el actual, usa el siguiente: se esperaba <plan siguiente>, se obtuvo <NULL>`
  - `FALLA después del fin del actual usa el siguiente: se esperaba <plan siguiente>, se obtuvo <plan actual>`
  - `FALLA el plan terminado sigue vencido: se esperaba expired, se obtuvo active`
  - Sin la columna, `scripts/test-db.sh` falla con `column "ended_early_on" of relation "programs" does not exist`.
- GREEN: `TEST_DATABASE_URL=… bash scripts/test-db.sh` → `PASS programs_plan_catalog.test.sql`, `PASS programs_plan_change.test.sql` (7 casos), `PASS programs_require_plan.test.sql`.

## Garantías
| # | Qué se garantiza | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 1 | Sin sesiones en el plan actual, la reserva usa el plan siguiente y lo activa, con el bloqueo apagado | sin sesiones pasa al plan siguiente | SQL | PASS |
| 2 | Fuera del periodo del plan actual, la reserva usa el siguiente, que empieza en esa cita | fuera del periodo pasa al plan siguiente | SQL | PASS |
| 3 | Sin plan siguiente, el bloqueo apagado sigue como en el hito 1 | sin plan siguiente el bloqueo apagado no cambia | SQL | PASS |
| 4 | Con el bloqueo encendido también pasa al siguiente | con el bloqueo pasa al plan siguiente | SQL | PASS |
| 5 | Cancelar una cita de un plan terminado antes de tiempo devuelve la sesión, el plan sigue vencido con su fin y las otras citas siguen confirmadas | un plan terminado antes de tiempo no revive al cancelar | SQL | PASS |
| 6 | Tras terminar el plan, la reserva usa el siguiente y el terminado no descuenta | tras terminar el plan la reserva usa el siguiente | SQL | PASS |
| 7 | `ended_early_on` es nulo por defecto | ended_early_on es nulo por defecto | SQL | PASS |
| 8 | Las pruebas de los hitos 1 y 2 siguen pasando | `programs_plan_catalog.test.sql`, `programs_require_plan.test.sql` | SQL | PASS |

## Cobertura y huecos
- Solo SQL; la app aún no escribe `ended_early_on` (PR B) ni lo muestra (PR C).
- Supuesto anotado en el plan: las citas futuras de un plan terminado se mantienen confirmadas.

## Evidencia para el squash
RED y GREEN arriba; ambos con `scripts/test-db.sh` contra Postgres 16 local, igual que el job "Database tests" del CI.
