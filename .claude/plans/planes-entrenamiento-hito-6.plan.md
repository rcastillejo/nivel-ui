# Plan: Planes de entrenamiento, hito 6 (vistas Plan → Sesiones → Clientes)

**Source PRD**: `.claude/prds/planes-entrenamiento.prd.md`
**Selected Milestone**: 6. Vistas Plan → Sesiones → Clientes
**Complexity**: Medium

## Summary
El entrenador navega sus planes en tres niveles sin contar a mano: los planes del catálogo con cuántos clientes tiene en cada uno, dentro de un plan una tabla de sesiones y clientes, y dentro de un grupo de sesiones la lista de clientes con sesiones tomadas sobre las del plan. Es solo lectura y se arma en el cliente con los programas que la pantalla ya carga del entrenador conectado; no cambia la base ni la función de reservas.

## Decisiones tomadas para este hito
- **Seis planes**: Mensual, Bimestral, Trimestral, Dúo mensual, Dúo trimestral y Otro (como en el PR #218, donde "Especial" es nuestro "Otro"). Un programa sin `planType` (anterior al catálogo) cuenta como "Otro".
- **Qué se cuenta**: solo planes en curso (pendiente, vigente o congelado), igual que la sección "En curso" de `ProgramListView`. Los vencidos y terminados siguen en el historial. La pregunta abierta del PRD sobre contar vencidos queda abierta; cambiar el filtro es una línea si el gimnasio pide otra cosa.
- **Un cliente por fila**: cada programa en curso es una fila; un dúo es una sola fila con el representante y "con {acompañante}" si existe. Un programa antiguo con varios clientes también es una fila con todos sus nombres.
- **"Otro"** se agrupa por su total de sesiones, igual que los demás.
- **Por entrenador**: la lista ya viene de `getProgramsByTrainer` del entrenador conectado.
- **Ubicación**: arriba de la pestaña de programas, dentro de `ProgramListView`, que ya carga los programas; así no se cargan dos veces.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `src/core/utils/planDates.ts:10` | Utilidades puras en `src/core/utils/` con funciones exportadas y comentario en español |
| Estados en curso | `src/components/trainer/ProgramListView.tsx:34` | `ONGOING_STATUSES = ['pending','active','frozen']` para separar en curso del historial |
| Tarjetas y tabla | `src/components/trainer/ProgramListView.tsx:196` y `:303` | Grilla de tarjetas `program-card-*` y tabla `historical-programs-table` con `data-testid` por fila |
| Etiquetas del catálogo | `src/core/types/index.ts:123` | `PLAN_CATALOG[planType].label` para nombres de plan; "Dúo" como en `ProgramListView` (hito 5) |
| Errores | (ninguno) | Vista de solo lectura sin operaciones que fallen; los errores de carga ya los muestra `ProgramListView` (`program-list-error`) |
| Logging | (ninguno) | El área no registra logs en el cliente; no se agrega |
| Tests de utilidades | `tests/unit/core/utils/planDates.test.ts:1` | Vitest con `describe` por función y casos en español |
| Tests de componentes | `tests/unit/components/trainer/ProgramListView.test.tsx:24` y `:40` | `makeProgram()` y `mockProgramVM()` con proveedores simulados |

## Files to Change
| File | Action | Why |
|---|---|---|
| `src/core/utils/planSummary.ts` | CREATE | Agrupar programas en curso por plan (6 categorías), por sesiones y en filas de clientes |
| `tests/unit/core/utils/planSummary.test.ts` | CREATE | Pruebas de los conteos, el dúo como una fila, "Otro" por sesiones y el filtro en curso |
| `src/core/view-models/ProgramViewModel.ts` | UPDATE | Estado de navegación (plan y sesiones elegidos) y valores calculados con la utilidad |
| `tests/unit/core/view-models/ProgramViewModel.test.ts` | UPDATE | Pruebas de la navegación y de volver atrás |
| `src/components/trainer/PlanSessionsView.tsx` | CREATE | Las tres vistas con migas de pan ("Planes › Mensual › 8 sesiones") |
| `tests/unit/components/trainer/PlanSessionsView.test.tsx` | CREATE | Pruebas de los tres niveles, el dúo en una fila y la navegación |
| `src/components/trainer/ProgramListView.tsx` | UPDATE | Mostrar `PlanSessionsView` arriba, con los programas ya cargados |
| `tests/unit/components/trainer/ProgramListView.test.tsx` | UPDATE | Comprobar que la vista de planes aparece |

## Tasks
### Task 1: Resumen por plan, sesiones y clientes (utilidad pura)
- **Action**: `planCategoryOf(program)` devuelve `monthly`, `bimonthly`, `quarterly`, `duo-monthly`, `duo-quarterly` o `custom`. `PLAN_CATEGORIES` lista las seis con su etiqueta. `summarizePlans(programs)` devuelve las seis con el número de clientes en curso (cero incluido). `sessionGroups(programs, category)` devuelve `{ totalSessions, clientCount }` ordenado de menor a mayor. `clientRows(programs, category, totalSessions)` devuelve `{ programId, clientIds, companionName, usedSessions, totalSessions }`.
- **Mirror**: `planDates.ts` y `ONGOING_STATUSES` de `ProgramListView.tsx:34`.
- **Validate**: `npx vitest run tests/unit/core/utils/planSummary.test.ts`

### Task 2: Navegación en el ViewModel
- **Action**: `ProgramViewModel` agrega `browsePlan` (categoría o null) y `browseSessions` (número o null), con `openPlan`, `openSessions`, `backToPlans` y `backToSessions`, y valores calculados `planSummary`, `browseSessionGroups` y `browseClientRows` sobre `programs`. Volver a cargar programas no borra la navegación.
- **Mirror**: valores calculados `suggestedName` y `endDatePreview` de `ProgramViewModel.ts`.
- **Validate**: `npx vitest run tests/unit/core/view-models/ProgramViewModel.test.ts`

### Task 3: Pantalla Plan → Sesiones → Clientes
- **Action**: `PlanSessionsView` muestra (1) seis tarjetas `plan-summary-{categoría}` con "N clientes"; (2) al abrir una, la tabla `plan-sessions-table` con filas `sessions-row-{n}` "n sesiones | m clientes"; (3) al abrir una fila, la lista `plan-clients-list` con filas `plan-client-row-{programId}`: nombres del cliente (`getClientNames`), "con {acompañante}" si es dúo, y "tomadas / total". Migas de pan para volver. Sin clientes muestra un texto vacío. `ProgramListView` la muestra arriba de "En curso".
- **Mirror**: tarjetas y tabla de `ProgramListView.tsx:196` y `:303`, etiquetas del hito 5.
- **Validate**: `npx vitest run tests/unit/components/trainer`

## Validation
```bash
npx vitest run
npx tsc --noEmit
npx eslint src tests
npm run build:functions
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| El gimnasio quiere contar también vencidos o terminados | Medium | El filtro está en un solo lugar (`planSummary.ts`); la pregunta sigue abierta en el PRD |
| Programas antiguos con varios clientes o sin `planType` | Medium | Cuentan como una fila en "Otro" con todos sus nombres |
| La pestaña crece y se vuelve larga | Low | La vista va arriba y ocupa poco en el primer nivel; el historial sigue abajo |
| Muchos programas por entrenador | Low | Agrupar en el cliente es lineal sobre la lista que ya se carga |

## Acceptance
- [x] All tasks complete
- [x] Validation passes
- [x] Patterns mirrored, not reinvented
