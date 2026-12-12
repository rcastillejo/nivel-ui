# Plan: Sección Planes jerárquica

**Source PRD**: `.claude/prds/planes-entrenamiento.prd.md`
**Selected Milestone**: 8 — Sección Planes jerárquica
**Complexity**: Medium

## Summary
La pestaña "Programas" del entrenador pasa a llamarse "Planes" y muestra solo la jerarquía de tres vistas del hito 6, ampliada: los seis planes (Mensual, Bimensual, Trimestral, Dúo Mensual, Dúo Trimestral, Especial) → sesiones con cantidad de clientes → clientes con fecha de inicio, fecha de fin y sesiones tomadas sobre total. Las tarjetas "Planes en curso" y la tabla "Historial" desaparecen: un filtro "En curso / Historial" decide qué planes cuentan en las tres vistas, y el detalle y las acciones de cada plan (estado, Dúo, Siguiente, congelamiento, registrar siguiente, congelar, terminar) se abren al tocar su fila en la tercera vista.

## Requirements (de las imágenes y el mensaje de Ricardo, 12 dic)
- Vista 1: seis tipos de plan con su cantidad de clientes; etiquetas "Mensual", "Bimensual", "Trimestral", "Dúo Mensual", "Dúo Trimestral", "Especial".
- Vista 2 (imagen 1): título "Plan {tipo}", tabla Sesiones | Clientes.
- Vista 3 (imagen 2): título "Plan {tipo} · {n} sesiones", tabla Cliente | Fecha inicio | Fecha fin | tomadas/total; fechas en formato d/M/yyyy; un plan pendiente sin fechas muestra "Pendiente".
- En curso e historial dentro de la misma jerarquía (filtro), sin secciones aparte.
- "Programa(s)" → "Plan(es)" en los textos visibles de la pestaña del entrenador.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `src/core/utils/planSummary.ts:9-19` | `PlanCategory` + `PLAN_CATEGORIES` con etiqueta; funciones puras `summarizePlans`/`sessionGroups`/`clientRows` |
| State | `src/core/view-models/ProgramViewModel.ts:77-78,459-476` | Estado de navegación observable (`browsePlan`, `browseSessions`) con métodos `openPlan`/`backToPlans`; getters derivados (`:515-528`) |
| UI | `src/components/trainer/PlanSessionsView.tsx` | Componente `observer` con `data-testid` por nivel (`plan-summary-{cat}`, `sessions-row-{n}`, `plan-client-row-{id}`) y migas |
| Errors | `src/components/trainer/ProgramListView.tsx:157-161` | Errores del VM en banner `program-list-error`; no hay logging en componentes |
| Tests | `tests/unit/core/utils/planSummary.test.ts`, `tests/unit/components/trainer/PlanSessionsView.test.tsx`, `ProgramListView.test.tsx` | Vitest + Testing Library; VM mockeado con `mockProgramVM(overrides)`; nombres de prueba en español |

## Files to Change
| File | Action | Why |
|---|---|---|
| `src/core/utils/planSummary.ts` | UPDATE | Etiquetas nuevas; `PlanScope = 'ongoing' \| 'history'` como parámetro de las tres funciones (historial = inactivo o vencido); filas con `startDate`, `endDate`, `status` |
| `src/core/view-models/ProgramViewModel.ts` | UPDATE | `browseScope` + `setBrowseScope(scope)` (vuelve a la vista 1); getters pasan el alcance |
| `src/components/trainer/PlanSessionsView.tsx` | UPDATE | Filtro En curso/Historial, títulos "Plan {tipo}", tabla de clientes con fechas, fila desplegable con `renderDetails(programId)` |
| `src/components/trainer/ProgramListView.tsx` | UPDATE | Quita tarjetas e historial; pasa a `PlanSessionsView` el detalle con estado, etiquetas, congelamiento y acciones; "Cargando planes..." |
| `src/app/trainer/page.tsx` | UPDATE | Pestaña "Planes", "Planes de clientes", "Registrar nuevo plan" |
| `tests/unit/core/utils/planSummary.test.ts` | UPDATE | Etiquetas, alcance historial, fechas en filas |
| `tests/unit/core/view-models/ProgramViewModel.test.ts` | UPDATE | `setBrowseScope` |
| `tests/unit/components/trainer/PlanSessionsView.test.tsx` | UPDATE | Filtro, títulos, columnas, fila desplegable |
| `tests/unit/components/trainer/ProgramListView.test.tsx` | UPDATE | Las pruebas de hitos 2–5 abren la fila del plan en la tercera vista en vez de buscar la tarjeta |
| `e2e/trainer-programs-flow.spec.ts` | UPDATE | Selectores de tarjetas/historial a la jerarquía (no se puede ejecutar aquí: Playwright sin navegador) |

## Tasks
### Task 1: Alcance y filas con fechas en planSummary
- **Action**: Etiquetas nuevas en `PLAN_CATEGORIES`; `scope` opcional (por defecto `'ongoing'`) en `summarizePlans`, `sessionGroups`, `clientRows`; `PlanClientRow` añade `startDate`, `endDate`, `status`.
- **Mirror**: funciones puras existentes del mismo archivo.
- **Validate**: `npx vitest run tests/unit/core/utils/planSummary.test.ts`

### Task 2: Filtro en el ProgramViewModel
- **Action**: `browseScope: PlanScope = 'ongoing'`; `setBrowseScope` cambia el alcance y vuelve a la vista de planes; `planSummary`, `browseSessionGroups`, `browseClientRows` usan el alcance.
- **Mirror**: `openPlan`/`backToPlans`.
- **Validate**: `npx vitest run tests/unit/core/view-models/ProgramViewModel.test.ts`

### Task 3: PlanSessionsView con las tres vistas de las imágenes
- **Action**: Botones "En curso" / "Historial" (`plan-scope-ongoing`, `plan-scope-history`); vista 2 con título `Plan {tipo}`; vista 3 con título `Plan {tipo} · {n} sesiones` y tabla `plan-clients-table` (Cliente, Fecha inicio, Fecha fin, Sesiones); fecha d/M/yyyy o "Pendiente"; tocar una fila la despliega (`plan-client-details-{id}`) con `renderDetails`.
- **Mirror**: estructura y testids del componente actual.
- **Validate**: `npx vitest run tests/unit/components/trainer/PlanSessionsView.test.tsx`

### Task 4: ProgramListView solo con la jerarquía
- **Action**: Quitar `active-programs-section` e `historical-programs-section`; el detalle desplegado reúne estado, Dúo, Siguiente, periodo y días de congelamiento y los botones con sus testids actuales (`renew-program-btn-{id}`, `freeze-program-btn-{id}`, `end-program-btn-{id}`); se mantienen avisos, clientes sin plan y modales.
- **Mirror**: lógica actual de `isNextPlan`, `hasNextPlan`, `STARTED_STATUSES`.
- **Validate**: `npx vitest run tests/unit/components/trainer/ProgramListView.test.tsx`

### Task 5: Textos "Planes" en la pestaña del entrenador
- **Action**: page.tsx y el texto de carga; e2e con los selectores nuevos.
- **Validate**: `npm run validate`

## Validation
```bash
npm run validate        # vitest + tsc + eslint (precommit)
npm run validate:full   # + next build (prepush)
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| Las pruebas de hitos 2–5 dependen de las tarjetas | High | Ayudante de prueba que abre la fila del plan en la vista 3; mismos testids de botones |
| "Bimensual" choca con el catálogo "Bimestral" que nombra planes guardados | Medium | Cambiar solo la etiqueta de la jerarquía; no tocar nombres guardados ni formularios |
| Un plan pendiente "Siguiente" y el vigente del mismo cliente aparecen en grupos distintos | Low | Etiqueta "Siguiente" en el detalle, como hoy |
| El e2e no se puede ejecutar aquí | Medium | Actualizar selectores y decirlo en el informe TDD |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
