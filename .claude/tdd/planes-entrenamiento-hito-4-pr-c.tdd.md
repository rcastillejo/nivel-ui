# TDD: planes de entrenamiento, hito 4, PR C (pantallas del freezing)

**Source plan**: `.claude/plans/planes-entrenamiento-hito-4.plan.md` (Task 3)

## User journeys
- Como entrenador, en la tarjeta de un plan vigente o congelado veo cuántos días de congelamiento le quedan y lo congelo desde "Congelar plan".
- Como entrenador, antes de congelar veo el periodo, el nuevo fin del plan y cuántas citas de esos días se cancelarán.
- Como cliente, si mi plan tiene un periodo congelado vigente o próximo, veo las fechas y que debo reservar de nuevo para después.

## Task report

### Task 3: FreezeProgramModal, ProgramListView y ClientProgramView
- **Comando**: `npx vitest run tests/unit/components tests/unit/core/view-models tests/unit/core/models/ProgramModel.test.ts tests/unit/core/utils/planEligibility.test.ts`
- **RED** (pruebas escritas, sin código):
  ```
  Test Files  6 failed | 13 passed (19)
       Tests  12 failed | 362 passed (374)
  ```
  `FreezeProgramModal.test.tsx` no compilaba porque el componente no existía (RED de compilación); el resto fallaba por `currentOrNextFreeze`, `today`, el botón "Congelar plan", la línea de días disponibles, el periodo en la tarjeta y el aviso al cliente.
- **GREEN**:
  ```
  Test Files  19 passed (19)
       Tests  384 passed (384)
  ```
  Suite completa `npx vitest run`: 925/925. `npx tsc --noEmit` y `eslint --quiet` sin errores.
- **Ajustes en pruebas existentes**: los mocks de `useProgramViewModel` de `ProgramListView.test.tsx` y `ClientProgramView.test.tsx` ganan `today`, `freezeDaysLeft`, `currentOrNextFreeze`, `countBookingsInRange` y `freezeProgram` con valores neutros (sin días, sin periodo). Ninguna prueba se saltó.

## Test specification

| # | Qué se garantiza | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 1 | El periodo a mostrar es el que incluye hoy o el próximo; nada si ya pasaron | `planEligibility.test.ts: periodo congelado a mostrar` | unit | PASS |
| 2 | El modelo da hoy en Lima y el periodo a mostrar; el VM los delega | `ProgramModel.test.ts`, `ProgramViewModel.test.ts` | unit | PASS |
| 3 | El modal propone hoy y todos los días que quedan, sin permitir antes de hoy ni más días | `FreezeProgramModal.test.tsx` | component | PASS |
| 4 | El modal muestra el periodo y el nuevo fin, y avisa cuántas citas se cancelan (singular, plural o nada) | idem | component | PASS |
| 5 | Congelar llama con inicio y días elegidos; si falla, muestra el motivo y no cierra | idem | component | PASS |
| 6 | La tarjeta ofrece "Congelar plan" solo a planes empezados con días disponibles, dice los días y el periodo congelado | `ProgramListView.test.tsx: congelar un plan (hito 4)` | component | PASS |
| 7 | Al congelar se recarga la lista y se avisa cuántas citas se cancelaron | idem | component | PASS |
| 8 | El cliente ve "Tu plan está congelado del … al …" mientras haya un periodo vigente o próximo | `ClientProgramView.test.tsx: plan congelado (hito 4)` | component | PASS |

## Coverage and known gaps
- El recorrido en navegador (entrenador congela, cliente ve el aviso) no se probó; las descargas de navegadores de Playwright están desactivadas en este entorno.
- El mensaje de `plan_required:frozen` al reservar con el periodo se cubrió en el PR B.

## Merge evidence
RED 12 pruebas en rojo; GREEN 384/384 en el objetivo y 925/925 en la suite completa.
