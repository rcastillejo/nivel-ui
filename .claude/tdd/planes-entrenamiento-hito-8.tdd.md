# TDD: Sección Planes jerárquica (hito 8)

**Source plan**: `.claude/plans/planes-entrenamiento-hito-8.plan.md`
**PRD**: `.claude/prds/planes-entrenamiento.prd.md` (hito 8)

## User journeys
- Como entrenador, quiero ver los seis planes (Mensual, Bimensual, Trimestral, Dúo Mensual, Dúo Trimestral, Especial) con sus clientes, para saber cuántos tengo en cada uno sin contar a mano.
- Como entrenador, quiero abrir un plan y ver sus grupos de sesiones con cantidad de clientes ("Plan Mensual": 8, 12, 16 sesiones).
- Como entrenador, quiero abrir un grupo y ver cada cliente con fecha de inicio, fecha de fin y sesiones tomadas sobre total ("Plan Mensual · 8 sesiones").
- Como entrenador, quiero cambiar entre planes en curso e historial dentro de la misma jerarquía, sin tarjetas ni tabla aparte.
- Como entrenador, quiero tocar la fila de un cliente para ver el estado del plan y registrar el siguiente, congelarlo o terminarlo.

## Task report
| Plan task | Summary | Validation | RED | GREEN |
|---|---|---|---|---|
| 1 planSummary | Etiquetas nuevas, alcance `ongoing`/`history`, filas con fechas y estado | `npx vitest run tests/unit/core/utils/planSummary.test.ts` | 6 pruebas fallaban (etiquetas, filas sin fechas, sin alcance historial) | PASS |
| 2 ProgramViewModel | `browseScope` + `setBrowseScope` que vuelve a la lista de planes | `npx vitest run tests/unit/core/view-models/ProgramViewModel.test.ts` | 2 fallaban | PASS |
| 3 PlanSessionsView | Filtro En curso/Historial, títulos "Plan {tipo}", tabla Cliente/Fecha inicio/Fecha fin/Sesiones (d/M/yyyy o "Pendiente"), fila desplegable | `npx vitest run tests/unit/components/trainer/PlanSessionsView.test.tsx` | 8 fallaban | 15/15 |
| 4 ProgramListView | Sin tarjetas ni historial; detalle desplegado con estado, Dúo, Siguiente, sesiones, congelamiento y acciones; "Cargando planes..." | `npx vitest run tests/unit/components/trainer/ProgramListView.test.tsx` | 8 fallaban | PASS |
| 5 Textos | Pestaña "Planes", "Planes de clientes", "Registrar nuevo plan"; e2e con selectores nuevos | `npm run validate` | — | 1045/1045, tsc limpio, eslint 0 errores |

RED de los cuatro archivos tocados: `Tests 24 failed | 115 passed (139)`.
GREEN completo (`npm run validate`): `Test Files 47 passed (47)`, `Tests 1045 passed (1045)`, tsc sin errores, eslint 0 errores.

## Test specification
| # | What is guaranteed | Test | Type | Result |
|---|---|---|---|---|
| 1 | Los seis planes se llaman Mensual, Bimensual, Trimestral, Dúo Mensual, Dúo Trimestral, Especial | `planSummary.test.ts: PLAN_CATEGORIES` | unit | PASS |
| 2 | En historial solo cuentan planes vencidos o terminados, en las tres vistas | `planSummary.test.ts: historial dentro de la jerarquía` | unit | PASS |
| 3 | Cada fila de cliente trae fecha de inicio y de fin | idem | unit | PASS |
| 4 | Cambiar a historial vuelve a la lista de planes | `ProgramViewModel.test.ts: al pasar al historial…` | unit | PASS |
| 5 | Vista 2 titulada "Plan {tipo}" con Sesiones y Clientes | `PlanSessionsView.test.tsx (hito 8)` | component | PASS |
| 6 | Vista 3 titulada "Plan {tipo} · {n} sesiones" con fechas d/M/yyyy y tomadas/total | idem | component | PASS |
| 7 | Un plan pendiente muestra "Pendiente" en sus fechas | idem | component | PASS |
| 8 | Tocar una fila despliega y repliega su detalle | idem | component | PASS |
| 9 | Ya no hay tarjetas en curso ni tabla de historial | `ProgramListView.test.tsx (hito 8)` | component | PASS |
| 10 | Registrar siguiente, congelar y terminar siguen funcionando desde el detalle desplegado | `ProgramListView.test.tsx (hitos 3–5)` | component | PASS |

## Coverage and known gaps
- El e2e `e2e/trainer-programs-flow.spec.ts` se actualizó a los selectores nuevos pero no se ejecutó: Playwright no tiene navegador en este entorno y el e2e no corre en CI.
- Las pruebas de renovar del e2e se saltan si no encuentran el botón, que ahora está dentro del detalle desplegado.
- "Bimensual" cambia solo la etiqueta de la sección; el catálogo y los nombres guardados siguen diciendo "Bimestral".
- Nada probado en navegador.

## Merge evidence
RED: 24 failed | 115 passed (139) en los cuatro archivos de prueba antes de tocar código de producción.
GREEN: 1045/1045 con `npm run validate`; refactor (quitar constante sin uso) sin cambios en pruebas.
