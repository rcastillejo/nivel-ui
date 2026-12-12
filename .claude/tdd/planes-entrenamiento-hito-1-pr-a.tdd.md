# TDD: Planes de entrenamiento, hito 1, PR A (migraciones y funciones SQL)

**Source plan**: `.claude/plans/planes-entrenamiento-hito-1.plan.md` (Tasks 1 y 2)
**Source PRD**: `.claude/prds/planes-entrenamiento.prd.md`

## User journeys
- Como entrenador, registro un plan por catálogo que queda pendiente hasta la primera reserva del cliente.
- Como cliente, mi primera reserva activa el plan; el inicio es la reserva más temprana y el fin se calcula.
- Como cliente, si cancelo con anticipación recupero la sesión y, si cancelo todas, el plan vuelve a pendiente.
- Como dueño del gym, los programas existentes y el flujo actual siguen funcionando igual.

## Task report

### Task 1: migración del catálogo
- **Resumen**: columnas de catálogo, estados `pending`/`frozen`, fechas opcionales solo en pendiente, fin inclusivo, backfill.
- **Comando**: `TEST_DATABASE_URL=... npm run test:db` (Postgres 16 local)
- **RED**: `ERROR: column "plan_type" of relation "programs" does not exist` (commit 285414a).
- **RED adicional (backfill con datos)**: `ERROR: clients can only consume one session at a time (used_sessions += 1)` en el `UPDATE` del backfill: `supabase db push` corre sin JWT y el trigger `guard_client_program_update` lo rechazaba. Habría fallado en producción con filas existentes.
- **GREEN**: `NOTICE: ok: backfill de programas existentes`, `ok: la creación actual de programas sigue funcionando`, `ok: restricciones del catálogo`.

### Task 2: funciones SQL atómicas
- **Resumen**: `program_end_date`, `recompute_program_dates`, `book_with_program`, `cancel_booking_with_program`; solo `service_role`.
- **RED**: mismo fallo de la Task 1 (las funciones no existían).
- **GREEN**: 18 casos `ok`, `PASS programs_plan_catalog.test.sql` (commit b984fe5).
- **Mutación**: quitando `FOR UPDATE` de `book_with_program`, el caso "última sesión" falla con `violates check constraint "programs_check1"`; con el bloqueo pasa.

## Test specification

| # | Qué se garantiza | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 1 | Los programas existentes quedan `custom`, con fechas fijas, `duration_days` = días inclusivos, compra = creación, sin tocar sesiones ni estado | `programs_plan_catalog.test.sql` backfill + `before/` | SQL | PASS |
| 2 | La app actual sigue creando programas activos con fechas | catálogo: legacy | SQL | PASS |
| 3 | Solo un plan pendiente puede no tener fechas; fin >= inicio; tipo y estado dentro del catálogo; cada tipo exige su duración | catálogo: restricciones | SQL | PASS |
| 4 | Fin del plan: mes calendario menos un día; "Otro" = N días inclusivos | fin del plan | SQL | PASS |
| 5 | La primera reserva activa el plan, descuenta y fija inicio/fin; una reserva anterior adelanta; una posterior no mueve | reservar con plan | SQL | PASS |
| 6 | Sin plan, o sin sesiones, la reserva se crea sin plan (como hoy) | reservar sin plan / sin sesiones | SQL | PASS |
| 7 | Programas con fechas fijas descuentan sin cambiar fechas; el vigente tiene prioridad sobre el pendiente | fechas fijas / prioridad | SQL | PASS |
| 8 | Reserva duplicada devuelve 23505 y no descuenta | duplicado | SQL | PASS |
| 9 | Cancelar devuelve la sesión y recalcula; sin reservas vuelve a pendiente; un plan ya iniciado conserva su inicio | cancelar | SQL | PASS |
| 10 | Solo se cancela la reserva propia y confirmada; la sesión se devuelve una vez; no exige plan activo | cancelar: límites | SQL | PASS |
| 11 | Recalcular tras reprogramar mueve inicio y fin | recalcular | SQL | PASS |
| 12 | `anon` y `authenticated` no ejecutan las funciones; `service_role` sí | permisos | SQL | PASS |
| 13 | Dos reservas simultáneas descuentan dos; con una sola sesión, solo una la consume y la otra queda sin plan | concurrencia (dblink) | SQL | PASS |

## Coverage and known gaps
- No hay herramienta de cobertura para SQL; cada rama de las funciones tiene al menos un caso arriba.
- Las pruebas corren en Postgres 16 con un bootstrap mínimo de Supabase (`supabase/tests/bootstrap.sql`); producción usa Postgres 17. El job de CI `Database tests` las corre en cada PR.
- No se leyó el esquema de producción: la lectura fue denegada en esta sesión. Por eso la migración quita los CHECK antiguos por su definición y no por nombre.
- Supuesto del plan: "Mensual" = mes calendario. Se añadió `auto_dates` (no estaba en el plan) para que los programas actuales con fechas fijas no cambien de fechas al reservar o cancelar.

## Merge evidence
RED 285414a (catálogo inexistente) → GREEN b984fe5 (18 casos ok, incluido el RED adicional del backfill con datos) → sin refactor adicional.
