# TDD: planes de entrenamiento, hito 5, PR A (base de datos del plan dúo)

**Source plan**: `.claude/plans/planes-entrenamiento-hito-5.plan.md` (Task 1)

## User journeys
- Como entrenador, registro un plan dúo mensual o trimestral a un cliente representante y, si quiero, anoto el nombre del acompañante.
- Como representante de un dúo, reservo en el gym y cada reserva descuenta una sola sesión de mi plan; no puedo usar el plan dúo en el gabinete.

## Task report

### Task 1: columnas del dúo, zona en la elección del plan y reglas de reserva
- **Resumen**: pruebas SQL primero en `supabase/tests/programs_duo.test.sql`; luego `supabase/migrations/20261216000000_programs_duo.sql`.
- **Comando**: `TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres bash scripts/test-db.sh`
- **RED** (sin la migración):
  ```
  psql:.../supabase/tests/programs_duo.test.sql:170: ERROR:  column "is_duo" of relation "programs" does not exist
  FAIL programs_duo.test.sql
  PASS programs_freeze.test.sql
  PASS programs_plan_catalog.test.sql
  PASS programs_plan_change.test.sql
  PASS programs_require_plan.test.sql
  ```
- **GREEN** (con la migración):
  ```
  PASS programs_duo.test.sql
  PASS programs_freeze.test.sql
  PASS programs_plan_catalog.test.sql
  PASS programs_plan_change.test.sql
  PASS programs_require_plan.test.sql
  ```

## Test specification

| # | Qué se garantiza | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 1 | Un plan dúo puede ser mensual o trimestral, con o sin nombre del acompañante; un plan nuevo no es dúo | `programs_duo.test.sql`: "dúo mensual o trimestral con acompañante opcional" | SQL | PASS |
| 2 | La base rechaza un dúo bimestral u "Otro", con dos clientes, un acompañante en un plan personal o un nombre de más de 80 caracteres | "el dúo es solo mensual o trimestral, de un cliente…" | SQL | PASS |
| 3 | Una reserva del plan dúo queda marcada como dúo, descuenta una sesión al representante y la activa; cancelar devuelve la sesión | "una reserva dúo descuenta una sesión al representante" | SQL | PASS |
| 4 | Una reserva de un plan personal no es dúo | "un plan personal no marca la reserva como dúo" | SQL | PASS |
| 5 | Con bloqueo, reservar en el gabinete con solo un plan dúo falla con `plan_required:gym_only` sin descontar | "con bloqueo, el plan dúo no sirve para el gabinete" | SQL | PASS |
| 6 | Sin bloqueo, la reserva del gabinete queda sin plan y no toca el plan dúo | "sin bloqueo, el gabinete no usa el plan dúo" | SQL | PASS |
| 7 | Una cita dúo se reprograma dentro del gym conservando `is_duo` y las sesiones; moverla al gabinete falla con `gym_only`, con o sin bloqueo | "una cita dúo se reprograma solo dentro del gym" | SQL | PASS |
| 8 | Solo `service_role` ejecuta las funciones; la firma anterior de `pick_program_for_booking` ya no existe | "permisos del dúo" | SQL | PASS |

## Coverage and known gaps
- El aforo (2 cupos por reserva dúo) no se valida en la base, como el resto del aforo (#182 y #178); lo cubre el PR B en `BookingModel` usando `bookings.is_duo`.
- La app todavía no envía la zona de forma explícita ni lee `is_duo`/`companion_name`: PR B. `book_with_program` ya pasa la zona de la fila, así que la función desplegada aplica `gym_only` desde que se integra este PR.

## Merge evidence
RED y GREEN arriba; el PR se integra con squash.
