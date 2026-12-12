# TDD: Planes de entrenamiento, hito 6 (vistas Plan → Sesiones → Clientes)

**Source plan**: `.claude/plans/planes-entrenamiento-hito-6.plan.md` (Tasks 1 a 3)
**Source PRD**: `.claude/prds/planes-entrenamiento.prd.md` (hito 6)

## User journeys
- Como entrenador, quiero ver los seis planes del catálogo con cuántos clientes en curso tengo en cada uno, para no contarlos a mano.
- Como entrenador, quiero abrir un plan y ver una tabla de sesiones y clientes (por ejemplo, 8 sesiones → 5 clientes).
- Como entrenador, quiero abrir un grupo de sesiones y ver cada cliente con sesiones tomadas sobre las del plan; un dúo en una sola fila con su acompañante.

## Interpretación del plan
- Solo cuentan planes en curso (pendiente, vigente o congelado). La pregunta del PRD sobre vencidos sigue abierta.
- Un programa sin `planType` cuenta como "Otro"; "Otro" se agrupa por total de sesiones.
- La vista vive dentro de `ProgramListView`, que ya carga los programas del entrenador conectado; no hay una segunda carga.

## Task report
| Tarea | Resumen | Comando | RED | GREEN |
|---|---|---|---|---|
| 1. Utilidad `planSummary` | Seis categorías, conteo por plan, grupos por sesiones y filas de clientes | `npx vitest run tests/unit/core/utils/planSummary.test.ts` | Fallo de compilación esperado: `Failed to resolve import "@/core/utils/planSummary"` | `Tests 10 passed (10)` |
| 2. Navegación en `ProgramViewModel` | `openPlan`, `openSessions`, `backToSessions`, `backToPlans` y valores calculados | `npx vitest run tests/unit/core/view-models/ProgramViewModel.test.ts` | `Tests 7 failed \| 62 passed (69)` | `Tests 69 passed (69)` |
| 3. Pantalla `PlanSessionsView` en `ProgramListView` | Tarjetas de planes, tabla de sesiones, lista de clientes y migas de pan | `npx vitest run tests/unit/components/trainer` | `PlanSessionsView` sin resolver y `Tests 1 failed \| 77 passed (78)` en `ProgramListView` | `Test Files 6 passed (6)`, `Tests 87 passed (87)` |

Validación final:
- `npx vitest run`: `Test Files 47 passed (47)`, `Tests 1024 passed (1024)`.
- `npx tsc --noEmit`: sin errores.
- `npx eslint src tests`: 0 errores, 7 avisos (ya existentes).
- `npm run build:functions`: `bookings: supabase/functions/bookings/index.js (264 KB)` (este hito no toca la función).

## Test specification
| # | What is guaranteed | Test file or command | Test type | Result | Evidence |
|---|---|---|---|---|---|
| 1 | Los seis planes en orden: Mensual, Bimestral, Trimestral, Dúo mensual, Dúo trimestral, Otro | `planSummary.test.ts: PLAN_CATEGORIES` | unit | PASS | `npx vitest run` |
| 2 | El dúo se separa por duración; "Otro" y programas sin `planType` van a "Otro" | `planSummary.test.ts: planCategoryOf` | unit | PASS | idem |
| 3 | Se cuentan clientes en curso por plan, con cero donde no hay, sin vencidos ni inactivos | `planSummary.test.ts: summarizePlans` | unit | PASS | idem |
| 4 | Dentro de un plan, grupos por total de sesiones de menor a mayor, también en "Otro" | `planSummary.test.ts: sessionGroups` | unit | PASS | idem |
| 5 | Una fila por plan con tomadas/total; un dúo es una fila con su acompañante | `planSummary.test.ts: clientRows` | unit | PASS | idem |
| 6 | La navegación abre y cierra niveles y se recalcula al recargar programas | `ProgramViewModel.test.ts: vistas Plan → Sesiones → Clientes (hito 6)` | unit | PASS | idem |
| 7 | Las tarjetas muestran plan y "N clientes" (singular con 1) y abren el plan | `PlanSessionsView.test.tsx: nivel 1` | component | PASS | idem |
| 8 | La tabla muestra sesiones y clientes, avisa si no hay y abre el grupo | `PlanSessionsView.test.tsx: nivel 2` | component | PASS | idem |
| 9 | La lista muestra cliente y "tomadas / total"; un dúo es una fila "{representante} con {acompañante}"; las migas vuelven atrás | `PlanSessionsView.test.tsx: nivel 3` | component | PASS | idem |
| 10 | La vista aparece arriba de la lista de programas | `ProgramListView.test.tsx: vistas Plan → Sesiones → Clientes (hito 6)` | component | PASS | idem |

## Coverage and known gaps
- No hay proveedor de cobertura configurado en el repositorio; no se agregó.
- Sin prueba en navegador (descargas de Playwright deshabilitadas en este entorno).

## Merge evidence
- RED y GREEN por tarea en la tabla anterior; se integra con squash y este informe conserva la evidencia.
