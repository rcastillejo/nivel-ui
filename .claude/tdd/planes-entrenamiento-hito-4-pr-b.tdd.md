# TDD: planes de entrenamiento, hito 4, PR B (reglas del freezing en la app)

**Source plan**: `.claude/plans/planes-entrenamiento-hito-4.plan.md` (Task 2)

## User journeys
- Como entrenador, congelo un plan desde la app y, si no se puede, veo el motivo antes de ir a la base.
- Como cliente, si intento reservar o reprogramar en un día congelado veo el periodo congelado; fuera de él reservo con mi plan.
- En modo local (sin Supabase) las reglas son las mismas que en la base.

## Task report

### Task 2: tipos, mapeo, errores, repositorio, reglas, modelo y VM
- **Comando**: `npx vitest run tests/unit/core tests/integration`
- **RED** (pruebas escritas, sin código):
  ```
  Test Files  6 failed | 26 passed (32)
       Tests  24 failed | 719 passed (743)
  ```
  Fallaban por lo que faltaba: `freezeAt`, motivo `frozen`, `ProgramFreezeError`, `programs.freeze`, `freezeProgram`/`freezeDaysLeft`/`countBookingsInRange`, el mapeo de `freezes` y los métodos del VM.
- **GREEN**:
  ```
  Test Files  32 passed (32)
       Tests  743 passed (743)
  ```
  Suite completa `npx vitest run`: 899/899. `npx tsc --noEmit` sin errores. `eslint --quiet` sin errores. `npm run build:functions` OK.
- **Cambios de especificación en pruebas existentes**: hasta el hito 3 el estado `frozen` no tenía reglas y algunas pruebas lo usaban como "plan que no sirve". Con el hito 4 un plan está congelado solo mientras hoy cae en uno de sus periodos (igual que `refresh_program_status`), y fuera de ellos se usa como vigente. Por eso:
  - en `planEligibility.test.ts`, los ejemplos de "estado que no cambia" y "sin plan → no_plan" usan `inactive` en lugar de `frozen`;
  - en `ProgramModel.test.ts`, los planes congelados de los ejemplos tienen un periodo que incluye hoy.
  La intención de cada prueba se mantiene; ninguna se saltó ni se desactivó.
- **Durante GREEN**: la prueba de integración partía de un plan cuyo inicio era mañana, y el código lo rechazó con `not_started` (regla correcta). Se corrigió el dato de la prueba a un plan que ya empezó.

## Test specification

| # | Qué se garantiza | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 1 | `freezeAt` encuentra el periodo que contiene un día | `planEligibility.test.ts: freezing (hito 4)` | unit | PASS |
| 2 | Un día congelado no es usable (`frozen` con el periodo); fuera del periodo sí | idem | unit | PASS |
| 3 | El estado sigue al periodo y un plan congelado no vence | idem | unit | PASS |
| 4 | Reservar en un día congelado falla con o sin bloqueo, con el mensaje del periodo, y no pasa al plan pendiente | idem | unit | PASS |
| 5 | `freezes` se lee y se escribe; sin periodos queda vacío | `ProgramMapper.test.ts: freezing (hito 4)` | unit | PASS |
| 6 | `programs.freeze` llama a `freeze_program`, devuelve plan y citas canceladas y traduce `freeze:<motivo>` | `SupabaseDataService.test.ts: freeze (hito 4)` | unit | PASS |
| 7 | `plan_required:frozen` se traduce con el periodo | `SupabaseDataService.test.ts: rescheduleWithProgram` | unit | PASS |
| 8 | `freezeProgram` valida con los mismos motivos que la base antes de llamarla; `freezeDaysLeft` y `countBookingsInRange` | `ProgramModel.test.ts: freezing (hito 4)` | unit | PASS |
| 9 | El VM reemplaza el plan congelado, devuelve las citas canceladas y muestra el motivo si falla | `ProgramViewModel.test.ts: congelar un plan (hito 4)` | unit | PASS |
| 10 | En modo local: congelar extiende el fin, cancela las citas del periodo, bloquea días congelados y no permite solapes | `ProgramPlanBooking.integration.test.ts: Freezing en modo local (hito 4)` | integration | PASS |

## Coverage and known gaps
- Las pantallas (botón "Congelar plan", modal y avisos al cliente) quedan para el PR C.
- La RLS de `freeze_program` (solo el entrenador) no se prueba localmente, como se anotó en el PR A.

## Merge evidence
RED 24 pruebas nuevas en rojo; GREEN 743/743 en core e integración y 899/899 en la suite completa.
