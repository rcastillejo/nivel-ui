# Plan: Recorrido de las vistas de Planes en E2E con Supabase local

**Source PRD**: `.claude/prds/e2e-planes-supabase-local.prd.md`
**Selected Milestone**: 4 — Recorrido de las vistas de Planes
**Complexity**: Medium

## Summary
Agregar a la suite `e2e-supabase` el recorrido de la sección Planes del entrenador (hito 8 del PRD de planes): un entrenador temporal registra un plan Mensual de 8 sesiones para un cliente que luego reserva y un Trimestral de 12 para otro que no reserva. En Planes → En curso, el entrenador baja de Plan a Sesiones a Clientes y ve a cada cliente con sus fechas y sesiones tomadas (1/8 con fechas; 0/12 "Pendiente"), despliega la fila para ver las acciones, vuelve con la ruta de navegación y comprueba que Historial no los cuenta.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `e2e-supabase/planes-duo.spec.ts:1` | Spec por recorrido, cuentas temporales en `beforeAll`, borrado en `afterAll` |
| Steps | `e2e-supabase/support/plans.ts:1` | `createPlanAsTrainer` para registrar planes desde la UI |
| Booking | `e2e-supabase/support/booking.ts:1` | `bookGymSlot` para activar el plan con la primera reserva |
| Tests | `tests/unit/e2e/limaDate.test.ts:1` | Funciones puras de soporte con prueba en Vitest |
| Selectors | `src/components/trainer/PlanSessionsView.tsx:45` | `plan-scope-{ongoing,history}`, `plan-summary-{categoría}`, `sessions-row-{n}`, `plan-client-row-{id}`, `plan-client-start-{id}`, `plan-client-end-{id}`, `plan-client-details-{id}`, `breadcrumb-plans`, `breadcrumb-plan` |
| Dates | `src/components/trainer/PlanSessionsView.tsx:11` | Las fechas de la tabla van como `d/M/yyyy`; sin fecha, "Pendiente" |

## Files to Change
| File | Action | Why |
|---|---|---|
| `e2e-supabase/support/limaDate.ts` | UPDATE | `planTableDate(isoDate)`: la fecha como la muestra la tabla de clientes (`d/M/yyyy`) |
| `tests/unit/e2e/limaDate.test.ts` | UPDATE | Prueba de `planTableDate` |
| `e2e-supabase/planes-vistas.spec.ts` | CREATE | Recorrido Plan → Sesiones → Clientes |
| `.claude/prds/e2e-planes-supabase-local.prd.md` | UPDATE | Fila 4 en progreso y luego completa |

## Tasks
### Task 1: Fecha como en la tabla
- **Action**: `planTableDate('2026-12-14')` → `'14/12/2026'`.
- **Mirror**: `nextBookableLimaDate`.
- **Validate**: `npx vitest run tests/unit/e2e/limaDate.test.ts`

### Task 2: Spec de las vistas de Planes
- **Action**: beforeAll crea un entrenador y dos clientes y abre la hora 10:00 de la fecha objetivo; el entrenador registra Mensual 8 para el cliente A y Trimestral 12 para el cliente B; el cliente A reserva en el gym; el entrenador abre Planes: `plan-summary-monthly` dice "1 cliente" → `sessions-row-8` → la fila del cliente A muestra inicio = fecha objetivo, fin con fecha y 1/8; al tocarla aparecen sus detalles; `breadcrumb-plans` vuelve; `plan-summary-quarterly` → `sessions-row-12` → la fila del cliente B muestra "Pendiente", "Pendiente" y 0/12; en Historial `plan-summary-monthly` dice "0 clientes".
- **Mirror**: `e2e-supabase/planes-duo.spec.ts`.
- **Validate**: job "E2E (Supabase local)" verde en el PR.

## Validation
```bash
npm run validate
npx vitest run tests/unit/e2e
# En CI: job "E2E (Supabase local)" (npm run test:e2e:supabase)
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| La lista de planes del entrenador no se recarga tras registrar | Low | Se vuelve a entrar como entrenador después de la reserva |
| Los clientes temporales comparten el nombre "Cliente E2E" | Medium | Cada grupo (Mensual 8, Trimestral 12) tiene un solo cliente: se exige una sola fila `plan-client-row-` por grupo |
| La suma de specs alarga el job | Low | Se mide el tiempo del job en el PR |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
