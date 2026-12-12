# TDD: recorrido de las vistas de Planes (hito 4)

**Source plan**: `.claude/plans/e2e-planes-supabase-local-hito-4.plan.md`

## User journeys
- Como entrenador, en Planes → En curso bajo de Plan a Sesiones a Clientes y veo a cada cliente con sus fechas y sesiones tomadas, despliego su fila para ver acciones y vuelvo con la ruta de navegación; Historial no cuenta planes en curso.

## Task report
| Task | Resumen | Validación | Evidencia |
|---|---|---|---|
| 1. Fecha como en la tabla | `planTableDate` (`d/M/yyyy`) | `npx vitest run tests/unit/e2e/limaDate.test.ts` | RED: `planTableDate is not a function`. GREEN: 8 pasan |
| 2. Spec de vistas | Mensual 8 activo (inicio = fecha de la reserva, fin con fecha, 1/8, detalle desplegable) y Trimestral 12 pendiente ("Pendiente", 0/12); ruta de navegación; Historial en 0 | Job "E2E (Supabase local)" del PR #252 | `5 passed (19.8s)`; job de 3 min 2 s (17:13:26Z a 17:16:28Z), verde a la primera |

## Test specification
| # | What is guaranteed | Test file or command | Test type | Result | Evidence |
|---|---|---|---|---|---|
| 1 | La fecha se escribe como en la tabla de clientes | `limaDate.test.ts` | unit | PASS | vitest |
| 2 | Cada tipo de plan cuenta a sus clientes en curso | `planes-vistas.spec.ts` | e2e | PASS | PR #252 |
| 3 | La fila del cliente muestra inicio, fin y sesiones tomadas sobre el total | `planes-vistas.spec.ts` | e2e | PASS | PR #252 |
| 4 | Un plan sin reservas sale "Pendiente" y 0/total | `planes-vistas.spec.ts` | e2e | PASS | PR #252 |
| 5 | Al tocar la fila se despliegan sus detalles | `planes-vistas.spec.ts` | e2e | PASS | PR #252 |
| 6 | Historial no cuenta planes en curso | `planes-vistas.spec.ts` | e2e | PASS | PR #252 |

## Coverage and known gaps
- `npm run validate`: 1117 pruebas pasan.
- No se recorre un plan terminado o vencido en Historial (necesitaría mover fechas en la base).

## Merge evidence
RED/GREEN arriba. Sin refactor.
