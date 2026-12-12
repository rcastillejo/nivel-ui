# TDD: planes de entrenamiento, hito 4, PR A (base de datos del freezing)

**Source plan**: `.claude/plans/planes-entrenamiento-hito-4.plan.md` (Task 1)

## User journeys
- Como entrenador, congelo el plan en curso de un cliente desde un día (hoy o después) por hasta los días que incluye el plan, para que no pierda sesiones ni días mientras no puede venir.
- Como cliente con el plan congelado, no puedo reservar ni reprogramar en los días congelados, pero sí antes y después con el mismo plan.

## Task report

### Task 1: columna `freezes`, `freeze_program` y reglas de reserva
- **Resumen**: pruebas SQL primero en `supabase/tests/programs_freeze.test.sql`; luego `supabase/migrations/20261215000000_programs_freeze.sql`.
- **Comando**: `TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres bash scripts/test-db.sh`
- **RED** (sin la migración):
  ```
  psql:.../supabase/tests/programs_freeze.test.sql:149: ERROR:  function public.freeze_program(uuid, date, integer) does not exist
  FAIL programs_freeze.test.sql
  ```
- **GREEN** (con la migración):
  ```
  PASS programs_freeze.test.sql
  PASS programs_plan_catalog.test.sql
  PASS programs_plan_change.test.sql
  PASS programs_require_plan.test.sql
  ```
- **Cambio de especificación**: el caso del hito 2 "un plan congelado no permite reservar" (`programs_require_plan.test.sql`) esperaba `plan_required:no_plan` para cualquier plan con estado `frozen`, cuando ese estado aún no tenía reglas. El plan del hito 4 define que un plan congelado bloquea solo sus días congelados, así que el caso ahora exige `plan_required:frozen` dentro del periodo y que fuera de él se reserve con ese plan. Al correr la suite con la migración, ese caso falló con el comportamiento anterior antes de actualizarlo.

## Test specification

| # | Qué se garantiza | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 1 | Congelar extiende el fin en los días, cancela las citas del plan dentro del periodo, devuelve sus sesiones y guarda el periodo; el plan sigue vigente si el periodo empieza después | `programs_freeze.test.sql: congelar extiende el fin...` | SQL | PASS |
| 2 | Un congelamiento que empieza hoy deja el plan `frozen` | `...empieza hoy deja el plan congelado` | SQL | PASS |
| 3 | Reservar en un día congelado falla con `plan_required:frozen` y el periodo en HINT, con y sin bloqueo, y no pasa al plan siguiente | `...no se reserva en días congelados` | SQL | PASS |
| 4 | Reprogramar a un día congelado falla igual, con y sin bloqueo; fuera del periodo se reprograma | `...no se reprograma a días congelados` | SQL | PASS |
| 5 | Un plan congelado se usa fuera del periodo para reservar, reprogramar y cancelar | `...un plan congelado se usa fuera del periodo` | SQL | PASS |
| 6 | Solo se congela un plan en curso que incluye congelamiento (`not_started`, `not_ongoing`, `no_freeze_days`) | `...solo se congela un plan en curso...` | SQL | PASS |
| 7 | Días (mínimo 1, suma dentro de lo incluido), inicio (no en el pasado, no después del fin) y solapes se validan; se puede partir en varios periodos | `...días, inicio y solapes se validan` | SQL | PASS |
| 8 | El estado sigue al periodo: `active`→`frozen` dentro, `frozen`→`active` al terminar, sin vencer mientras está congelado | `...el estado sigue al periodo congelado` | SQL | PASS |
| 9 | `freeze_program` la ejecuta `authenticated` (entrenador desde la app) y no `anon` | `...permisos de freeze_program` | SQL | PASS |
| 10 | Un plan `frozen` del hito 2 bloquea solo sus días congelados | `programs_require_plan.test.sql: un plan congelado no permite reservar en sus días congelados` | SQL | PASS |

## Coverage and known gaps
- Las pruebas SQL corren como superusuario con claims de `service_role`; el bootstrap local no da permisos de tabla a `authenticated`, así que la RLS (un cliente no puede congelar) no se prueba aquí. `freeze_program` es SECURITY INVOKER y no llama funciones reservadas a `service_role`, para que el entrenador pueda ejecutarla.
- Las pantallas y el código TypeScript quedan para los PR B y C.

## Merge evidence
RED: `freeze_program` inexistente (y el caso del hito 2 fallando con la regla nueva antes de actualizarlo). GREEN: las cuatro suites SQL en PASS.
