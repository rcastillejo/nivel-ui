# TDD: rotar claves VAPID, hito 2 (Action de generación y rotación)

**Plan**: `.claude/plans/rotar-claves-vapid-hito-2.plan.md`
**PRD**: `.claude/prds/rotar-claves-vapid.prd.md`

## Recorridos
- Como Ricardo, quiero ejecutar un Action que genere las claves de los avisos y las reparta en Vercel y Supabase, para no copiar la privada a mano.
- Como Ricardo, quiero que el Action se niegue a cambiar claves que ya existen sin una confirmación escrita, para no apagar los avisos de todos por error.

## Reporte por tarea
| Tarea | Resumen | Comando | Evidencia |
|---|---|---|---|
| 1. Generación del par | `node` con ECDH `prime256v1`; pública de 65 bytes y privada de 32, en base64url | `npx vitest --run tests/unit/ci/vapidRotar.test.ts` | RED: 29 de 30 fallaban (no existían el script ni el workflow). GREEN: 24/24 |
| 2. Guardas y orden | Valida entradas sin llamar a nada; lee solo nombres; exige `ROTAR` si hay claves; Vercel → Supabase → redespliegue; falla con HTTP no 2xx | igual | GREEN 24/24; un fallo intermedio fue el texto de la prueba ("listo" vs "lista"), se ajustó la prueba |
| 3. Workflow | Solo `workflow_dispatch`, ambiente `production`, `contents: read`, `concurrency`, sin artefactos, secretos e entrada por env | `npx vitest --run tests/unit/ci/vapidRotarWorkflow.test.ts` | RED: el archivo no existía. GREEN: 7/7 |
| 4. Guía | `docs/avisos-push.md`: pasos con el Action; el camino a mano queda como alternativa | revisión manual | — |

## Garantías
| # | Qué se garantiza | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 1 | El par es P-256 válido (la privada reproduce la pública) y la misma pública va a Vercel y a Supabase | `vapidRotar.test.ts: genera un par P-256 válido…` | unit (script con dobles) | PASS |
| 2 | Cada ejecución genera claves distintas | `cada ejecución genera claves distintas` | unit | PASS |
| 3 | La privada nunca aparece en stdout ni stderr; en Actions solo en la orden `::add-mask::` | `nunca imprime…`, `en GitHub Actions la enmascara…` | unit | PASS |
| 4 | Los tokens nunca van como argumentos de curl | `los tokens nunca van como argumentos de curl` | unit | PASS |
| 5 | Credenciales, ref o remitente mal formados detienen el script sin ninguna llamada | `se detiene sin llamar a nada si …` (6 casos) | unit | PASS |
| 6 | Con claves existentes (Supabase o Vercel) y sin `ROTAR`, no escribe nada | `se niega a cambiar…`, `se niega si la pública ya está en Vercel…` | unit | PASS |
| 7 | Variable de Vercel de una integración o compartida con previews: no escribe nada | `se niega si la variable…` (2) | unit | PASS |
| 8 | Orden: Vercel, luego Supabase, luego redespliegue; la pública solo para Production | `guarda en Vercel, luego…`, `carga la pública solo para Production…` | unit | PASS |
| 9 | Redespliega el último despliegue listo de producción y espera READY; ERROR falla | `redespliega el último…`, `falla si el despliegue nuevo…` | unit | PASS |
| 10 | HTTP 403 de Vercel: no toca Supabase; HTTP 500 de Supabase: no redespliega y pide repetir con ROTAR | `si Vercel rechaza…`, `si Supabase rechaza…` | unit | PASS |
| 11 | El script no activa el eco de comandos | `nunca activa el eco de comandos` | unit | PASS |
| 12 | El workflow solo corre a mano, en `production`, con permisos mínimos, sin artefactos ni secretos dentro de `run` | `vapidRotarWorkflow.test.ts` (7) | unit | PASS |

## Decisiones frente al plan
- Los secretos de Supabase se leen y escriben con la API de administración (`/v1/projects/{ref}/secrets`, solo nombres al leer) en lugar de la CLI: así no hace falta instalarla en el runner y el mismo doble de `curl` prueba todo.
- Una sola entrada `confirmacion` (vacía o `ROTAR`) en vez de `rotar` y `confirmacion`.

## Cobertura y huecos
- `npx vitest --run tests/unit/ci`: 13 archivos, 200 pruebas en verde.
- No se ejecutó contra Vercel ni Supabase reales (la primera ejecución es de Ricardo, con sus secretos). Supuestos sin probar en real: el redespliegue por `deploymentId` con `forceNew=1` y el filtro `projectId` de `/v6/deployments`.
- Sin prueba en un celular real.

## Evidencia para el squash
RED: script y workflow inexistentes, 29 de 30 pruebas en rojo. GREEN: 31/31 en las dos suites nuevas y 200/200 en `tests/unit/ci`. El commit de RED no se pudo separar: el hook de pre-commit corre `npm run validate` y el hook de ecc bloquea `--no-verify`.
