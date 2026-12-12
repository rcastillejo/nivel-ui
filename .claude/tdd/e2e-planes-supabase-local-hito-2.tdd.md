# TDD: recorrido base de planes (hito 2)

**Source plan**: `.claude/plans/e2e-planes-supabase-local-hito-2.plan.md`

## User journeys
- Como entrenador, registro un plan Mensual de 8 sesiones para un cliente, para que empiece con su primera reserva.
- Como cliente, veo mi plan "Pendiente de inicio", reservo una hora en el gym y luego veo 1 / 8 sesiones usadas y la fecha de vencimiento.

## Task report
| Task | Resumen | Validación | Evidencia |
|---|---|---|---|
| 1. Fecha objetivo en Lima | `nextBookableLimaDate` da el primer día de lunes a sábado desde mañana en `America/Lima` | `npx vitest run tests/unit/e2e/limaDate.test.ts` | RED: `Cannot find module '../../../e2e-supabase/support/limaDate'`. GREEN: `Tests 4 passed (4)` |
| 2. Horario del entrenador | `seedTrainerSlot` hace upsert en `trainer_schedules` | Job "E2E (Supabase local)" del PR #250 | La hora 10:00 se ofrece en el calendario |
| 3. Paso de reserva | `bookGymSlot` elige mes, año, día, hora, gym y confirma | Job "E2E (Supabase local)" del PR #250 | "¡Reserva Confirmada!" visible y cerrado |
| 4. Spec planes-base | Alta del plan, Pendiente de inicio, reserva, 1 / 8 y fechas, y se mantiene tras recargar | Job "E2E (Supabase local)" del PR #250 | `3 passed (6.2s)`; job de 2 min 32 s (16:41:24Z a 16:43:56Z) |

## Test specification
| # | What is guaranteed | Test file or command | Test type | Result | Evidence |
|---|---|---|---|---|---|
| 1 | La fecha objetivo usa la fecha de Lima, salta domingo y cruza mes y año | `tests/unit/e2e/limaDate.test.ts` | unit | PASS | `npx vitest run` |
| 2 | El entrenador puede registrar un plan para un cliente real de Supabase | `e2e-supabase/planes-base.spec.ts` | e2e | PASS | PR #250 |
| 3 | Un plan nuevo se ve "Pendiente de inicio" con 0 / 8 | `e2e-supabase/planes-base.spec.ts` | e2e | PASS | PR #250 |
| 4 | La primera reserva activa el plan y descuenta una sesión (1 / 8, con fecha de vencimiento) | `e2e-supabase/planes-base.spec.ts` | e2e | PASS | PR #250 |
| 5 | El descuento persiste al recargar | `e2e-supabase/planes-base.spec.ts` | e2e | PASS | PR #250 |

## Coverage and known gaps
- `npm run validate`: 55 archivos, 1109 pruebas pasan.
- Las ayudas de E2E (`schedule.ts`, `booking.ts`) se cubren con el job E2E, no con pruebas unitarias.
- Primera corrida verde, sin fallas que corregir.

## Merge evidence
RED: módulo faltante en `limaDate.test.ts`. GREEN: 4 pruebas unitarias y `3 passed` en el job E2E. Sin refactor.
