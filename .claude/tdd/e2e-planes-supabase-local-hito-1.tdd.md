# TDD: Inicio de sesión real en CI (hito 1)

**Plan**: [e2e-planes-supabase-local-hito-1.plan.md](../plans/e2e-planes-supabase-local-hito-1.plan.md)
**PRD**: [e2e-planes-supabase-local.prd.md](../prds/e2e-planes-supabase-local.prd.md)

## User journeys

- Como Ricardo, quiero que cada PR levante un Supabase local y pruebe el inicio de sesión real de un entrenador y un cliente, para detectar fallos de integración antes de producción.
- Como Ricardo, quiero que la suite nunca corra contra staging o producción, para no crear cuentas de prueba en datos reales.
- Como Ricardo, quiero capturas, video y logs cuando algo falla, para entender el fallo sin repetirlo a mano.

## Task report

| Tarea del plan | Resumen | Validación | RED | GREEN |
|---|---|---|---|---|
| 1. Pruebas RED del workflow y la guardia | Pruebas de estructura de `e2e.yml`, de `playwright.supabase.config.ts`, de la guardia y de las cuentas temporales | `npx vitest run tests/unit/ci/e2eWorkflow.test.ts tests/unit/e2e` | 3 archivos fallan, 14 pruebas fallan, 1 pasa (faltan módulos y archivos) | 3 archivos, 25 pruebas pasan |
| 2. Guardia y cuentas temporales | `localSupabaseGuard.ts` exige host 127.0.0.1 o localhost; `accounts.ts` crea y borra cuentas con correo `e2e-<rol>-<uuid>@example.test` y contraseña aleatoria | misma orden | ver arriba | ver arriba |
| 3. Config, spec de login y script | `playwright.supabase.config.ts` (sin reintentos, hora de Lima, artefactos al fallar), `login.spec.ts`, `npm run test:e2e:supabase` | misma orden; la spec corre solo en CI | — | pendiente de la corrida en CI |
| 4. Workflow `e2e.yml` | CLI 3.1.0 fijo, función construida antes de `supabase start`, chequeo de `/functions/v1/bookings` con respaldo `functions serve`, variables desde `supabase status -o env`, artefactos y logs al fallar, `supabase stop` siempre | misma orden | — | pendiente de la corrida en CI |
| 5. Documentación | Sección "Pruebas E2E con Supabase local" en DEVELOPMENT.md | `npm run validate` | — | pasa |

## Test specification

| # | Qué se garantiza | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 1 | El workflow corre en PR a main y staging, sin secretos | `tests/unit/ci/e2eWorkflow.test.ts` | unit | PASS |
| 2 | La función se construye antes de levantar Supabase y responde antes de la suite | `tests/unit/ci/e2eWorkflow.test.ts` | unit | PASS |
| 3 | Al fallar se suben reporte, resultados y logs; Supabase se detiene siempre | `tests/unit/ci/e2eWorkflow.test.ts` | unit | PASS |
| 4 | La suite no reintenta, usa la hora de Lima y guarda traza, captura y video al fallar | `tests/unit/ci/e2eWorkflow.test.ts` | unit | PASS |
| 5 | La suite se niega a correr contra un Supabase que no es local, incluso con hosts engañosos | `tests/unit/e2e/localSupabaseGuard.test.ts` | unit | PASS |
| 6 | Falta de variables produce un error que las nombra | `tests/unit/e2e/localSupabaseGuard.test.ts` | unit | PASS |
| 7 | Correos y contraseñas de prueba son únicos y en un dominio reservado | `tests/unit/e2e/accounts.test.ts` | unit | PASS |
| 8 | Entrenador y cliente temporales entran por /login y ven su pantalla | `e2e-supabase/login.spec.ts` | E2E | pendiente de CI |

## Coverage and known gaps

- La spec E2E no se pudo correr en esta máquina: Docker no descarga las imágenes de Supabase (límite de datos del proxy). Su verificación es el job `E2E (Supabase local)` del PR.
- `accounts.ts` (crear y borrar en Supabase) se cubre por la spec E2E, no por pruebas unitarias.

## Merge evidence

- RED: `npx vitest run tests/unit/ci/e2eWorkflow.test.ts tests/unit/e2e` → 14 fallan, 1 pasa.
- GREEN: la misma orden → 25 pasan; `npm run validate` pasa (solo advertencias previas de lint).
