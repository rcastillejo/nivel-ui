# TDD: Planes de entrenamiento, hito 7 (Plan en la pantalla del cliente)

**Source plan**: `.claude/plans/planes-entrenamiento-hito-7.plan.md` (Tasks 1 a 3)
**Source PRD**: `.claude/prds/planes-entrenamiento.prd.md` (hito 7)

## User journeys
- Como cliente, quiero ver mi "Plan" (no "Programa"), igual que lo llama el gimnasio.
- Como cliente, ya no quiero ver el recuadro de sesiones recomendadas en mi pantalla.

## Interpretación del plan
- Solo cambian los textos que ve el cliente: su tarjeta, el resumen de sesiones al reservar y reprogramar, y el mensaje de respaldo al fallar la carga de su plan.
- La pantalla del entrenador y los mensajes de la función de reservas no se tocan (fuera del hito, anotado en los riesgos del plan).

## Task report
| Tarea | Resumen | Comando | RED | GREEN |
|---|---|---|---|---|
| 1. Pantalla "Mi Plan" | Encabezado y avisos dicen "plan"; se quita el recuadro de sesiones recomendadas y su constante | `npx vitest run tests/unit/components/client/ClientProgramView.test.tsx` | 6 fallos (encabezado, avisos, recuadro) | pasa |
| 2. "Mi Plan" al reservar y reprogramar | Etiqueta del resumen y aviso de última sesión | `npx vitest run tests/unit/components/TimeSelectionView.test.tsx tests/unit/components/client/RescheduleDialog.test.tsx` | 2 fallos en `TimeSelectionView` | pasa |
| 3. Mensaje de error | Respaldo "Error cargando tu plan" | `npx vitest run tests/unit/core/view-models/ProgramViewModel.test.ts` | 1 fallo | pasa |

Corrida conjunta de los cuatro archivos: RED `Tests 9 failed | 105 passed (114)`; GREEN `Tests 114 passed (114)`.

Validación final:
- `npx vitest run`: `Test Files 47 passed (47)`, `Tests 1031 passed (1031)`.
- `npx tsc --noEmit`: sin errores.
- `npx eslint src tests`: 0 errores, 7 avisos (ya existentes).

## Test specification
| # | What is guaranteed | Test file or command | Test type | Result | Evidence |
|---|---|---|---|---|---|
| 1 | El encabezado de la tarjeta del cliente es "Mi Plan" | `ClientProgramView.test.tsx: el encabezado dice "Mi Plan"` | component | PASS | `npx vitest run` |
| 2 | Con pocas sesiones pide "renovar el plan" y la tarjeta no dice "programa" | `ClientProgramView.test.tsx: con pocas sesiones…` | component | PASS | idem |
| 3 | Con todas las sesiones tomadas dice "¡Plan completado!" y no dice "programa" | `ClientProgramView.test.tsx: con todas las sesiones tomadas…` | component | PASS | idem |
| 4 | No aparece el recuadro de sesiones recomendadas, ni antes ni después de 12 sesiones | `ClientProgramView.test.tsx: no muestra el recuadro… / tampoco lo muestra…` | component | PASS | idem |
| 5 | Al reservar se muestra "Mi Plan:" y se oculta al reprogramar | `TimeSelectionView.test.tsx`, `RescheduleDialog.test.tsx` | component | PASS | idem |
| 6 | Con una sesión pendiente avisa "Esta será tu última sesión del plan." | `TimeSelectionView.test.tsx: …última del plan (hito 7)` | component | PASS | idem |
| 7 | Si la carga del plan falla sin detalle, el error es "Error cargando tu plan" | `ProgramViewModel.test.ts: …habla de "tu plan" (hito 7)` | unit | PASS | idem |

## Coverage and known gaps
- No hay proveedor de cobertura configurado en el repositorio; no se agregó.
- Sin prueba en navegador (descargas de Playwright deshabilitadas en este entorno).

## Merge evidence
- RED y GREEN por tarea en la tabla anterior; se integra con squash y este informe conserva la evidencia.
