# TDD: recorrido del plan dúo (hito 3)

**Source plan**: `.claude/plans/e2e-planes-supabase-local-hito-3.plan.md`

## User journeys
- Como entrenador, registro un plan Mensual dúo de 8 sesiones con acompañante para un cliente.
- Como cliente dúo, reservo en el gym y Mi Plan descuenta una sesión; una reserva en el gabinete no usa el plan dúo.
- Como entrenador, veo en Citas que la hora del gym ocupa 2 cupos y la cita lleva "Dúo · con …".

## Task report
| Task | Resumen | Validación | Evidencia |
|---|---|---|---|
| 1. Aforo con data-testid | `slot-gym-occupancy-{fecha}-{hora}` en Citas | `npx vitest run tests/unit/components/trainer/TrainerAppointments.test.tsx` | RED: `Unable to find an element by: [data-testid="slot-gym-occupancy-2026-12-15-10:00"]`. GREEN: 8 pasan |
| 2. Semanas a avanzar | `limaWeeksAhead` | `npx vitest run tests/unit/e2e/limaDate.test.ts` | RED: `limaWeeksAhead is not a function` (3). GREEN: 7 pasan |
| 3. Pasos compartidos | `createPlanAsTrainer`, `bookSlot(zona)` | Job E2E | `planes-base` sigue verde |
| 4. Spec del plan dúo | 1 / 8 tras el gym, sigue 1 / 8 tras el gabinete, 2/10 y una sola marca dúo en Citas | Job "E2E (Supabase local)" del PR #251 | 1.ª corrida: falló la segunda reserva del mismo día (`no se ofrece la hora 11:00 del 2026-12-14`). Tras la corrección: `4 passed (11.8s)`, job de 2 min 31 s |

## Falla encontrada por el E2E y corregida
Después de reservar y cerrar "¡Reserva Confirmada!", el formulario limpiaba la fecha pero el calendario seguía marcando el día; pulsar ese mismo día no hacía nada porque react-datepicker no avisa si se pulsa el día ya elegido. El cliente tenía que elegir otro día o recargar para reservar otra hora ese día.
- RED: `tests/unit/components/CalendarStep.test.tsx`: `expected "spy" to be called 2 times, but got 1 times` y un día marcado sin fecha en el formulario.
- GREEN: `CalendarStep` sigue la fecha del formulario (`selected={selectedDate}`); 3 pruebas pasan, `RescheduleDialog` sigue verde.

## Hallazgo de UX (sin cambio en este hito)
La pantalla del cliente le ofrece el gabinete a un cliente con plan dúo sin avisar que esa cita no usa su plan. Con `BOOKINGS_REQUIRE_PLAN` apagado la reserva se crea sin plan, como dice la migración `programs_duo`.

## Test specification
| # | What is guaranteed | Test file or command | Test type | Result | Evidence |
|---|---|---|---|---|---|
| 1 | El aforo del gym de cada hora se puede leer por fecha y hora | `TrainerAppointments.test.tsx` | unit | PASS | vitest |
| 2 | Semanas de Lima entre hoy y la fecha objetivo | `limaDate.test.ts` | unit | PASS | vitest |
| 3 | Tras limpiar la fecha se puede volver a elegir el mismo día | `CalendarStep.test.tsx` | unit | PASS | vitest |
| 4 | Una cita dúo en el gym descuenta una sesión | `planes-duo.spec.ts` | e2e | PASS | PR #251 |
| 5 | El plan dúo no se usa en el gabinete | `planes-duo.spec.ts` | e2e | PASS | PR #251 |
| 6 | Una cita dúo ocupa 2 cupos del gym y lleva la marca con el acompañante | `planes-duo.spec.ts` | e2e | PASS | PR #251 |

## Coverage and known gaps
- `npm run validate`: 1116 pruebas pasan.
- No se prueba con `BOOKINGS_REQUIRE_PLAN` encendido (fuera del MVP del PRD).

## Merge evidence
RED/GREEN arriba; el commit de la corrección del calendario lleva su propio RED/GREEN.
