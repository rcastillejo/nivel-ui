# TDD: Planes de entrenamiento — hito 5, PR B (reglas del dúo en modelos y datos)

**Source plan**: `.claude/plans/planes-entrenamiento-hito-5.plan.md` (Task 2)
**PR A (base)**: #237, integrado; la migración `20261216000000_programs_duo.sql` ya está aplicada.

## User journeys

- Como entrenador, registro un plan dúo mensual o trimestral a un solo cliente (el representante), con el nombre opcional de su acompañante, para que ambos entrenen con una sola sesión por cita.
- Como representante de un dúo, reservo en el gym y la cita ocupa 2 cupos y me descuenta una sola sesión; en el gabinete mi plan dúo no sirve.
- Como entrenador, veo que una cita dúo cuenta 2 en la ocupación del horario, para no pasar del aforo.

## Interpretación del plan

- El plan pide que `BookingModel` sepa si la reserva nueva es dúo "antes de validar el aforo". Para no leer el plan del cliente en cada reserva (y no tocar la prueba existente que exige no consultar el repositorio de planes al reservar con cupo de sobra), el plan del cliente solo se consulta cuando queda **un único cupo**, que es el único caso en que 1 o 2 cupos cambian el resultado.
- Reprogramar una cita dúo al gabinete falla antes del aforo con `gym_only` (mensaje claro), igual que la base.
- Sin herramienta de cobertura configurada en el repositorio (`vitest` sin `@vitest/coverage-*`); no se añadió una dependencia. Las ramas nuevas tienen pruebas directas (tabla abajo).

## Task report

| Paso | Comando | Resultado |
|---|---|---|
| RED | `npx vitest run tests/unit/core tests/integration/ProgramPlanBooking.integration.test.ts` | `Test Files 7 failed | 20 passed (27)` / `Tests 31 failed | 658 passed (689)`. Fallos por lo que falta: `expected 2 to be 3` (ocupación), `promise resolved … instead of rejecting` (aforo dúo y `gym_only`), `expected Error: plan_required:gym_only to be an instance of BookingPlanRequiredError`, `isDuo` indefinido en mappers y en el modo local, nombre "Mensual dúo" no generado |
| GREEN | `npx vitest run` | `Test Files 45 passed (45)` / `Tests 970 passed (970)` |
| GREEN | `npx tsc --noEmit` | sin errores |
| GREEN | `npx eslint src tests` | 0 errores, 7 avisos ya existentes |
| Build | `npm run build:functions` | `bookings: supabase/functions/bookings/index.js (264 KB)` (el archivo se genera en CI, está en `.gitignore`) |

## Test specification

| # | What is guaranteed | Test | Type | Result |
|---|---|---|---|---|
| 1 | El mapeo lee y escribe `is_duo` y `companion_name` del plan; un plan personal no escribe esas columnas | `ProgramMapper.test.ts` › plan dúo (hito 5) | unit | PASS |
| 2 | La reserva lee y escribe `is_duo`, y el dúo viaja por el DTO de la función de reservas | `BookingMapper.test.ts` › reserva dúo (hito 5) | unit | PASS |
| 3 | `pickPlanForBooking` usa el dúo en el gym (zona por defecto `gym`), falla con `gym_only` en el gabinete con bloqueo, deja la reserva sin plan sin bloqueo y usa el plan personal si existe | `planEligibility.test.ts` › plan dúo solo en el gym | unit | PASS |
| 4 | El mensaje de `gym_only` es "Tu plan dúo es solo para entrenamientos en el gym." | `planEligibility.test.ts` › con bloqueo, en el gabinete… | unit | PASS |
| 5 | La base devuelve `plan_required:gym_only` y la app lo traduce a `BookingPlanRequiredError` | `SupabaseDataService.test.ts` › traduce plan_required:gym_only | unit | PASS |
| 6 | Una cita dúo cuenta 2 en la ocupación y en los horarios libres del entrenador | `BookingModel.test.ts` › plan dúo ocupa 2 cupos | unit | PASS |
| 7 | Con un solo cupo libre, una reserva dúo falla por aforo y una personal entra; con cupo de sobra no se lee el plan | `BookingModel.test.ts` › con un solo cupo libre… / con cupo de sobra… | unit | PASS |
| 8 | Reprogramar una cita dúo pide 2 cupos en el destino y no la deja ir al gabinete (`gym_only`) | `BookingModel.test.ts` › reprogramar una cita dúo | unit | PASS |
| 9 | El dúo es solo mensual o trimestral, para un cliente, con acompañante opcional recortado y de hasta 80 caracteres; nombre "Mensual dúo · 12 sesiones" | `ProgramModel.test.ts` › plan dúo (hito 5) | unit | PASS |
| 10 | Renovar un dúo lo mantiene dúo con el mismo acompañante, salvo que se indique otra cosa | `ProgramModel.test.ts` › renovar un dúo | unit | PASS |
| 11 | En modo local la reserva dúo queda marcada, descuenta una sesión, ocupa 2 cupos; en el gabinete falla con bloqueo o queda sin plan sin bloqueo; se reprograma solo dentro del gym | `ProgramPlanBooking.integration.test.ts` › Plan dúo en modo local (hito 5) | integration | PASS |

## Merge evidence

RED y GREEN se registran aquí porque el gancho de pre-commit ejecuta toda la validación y no admite un commit en rojo. El PR se integra con squash.
