# TDD: rotar claves VAPID, hito 1 (reactivar avisos tras cambiar la clave)

**Source plan**: `.claude/plans/rotar-claves-vapid-hito-1.plan.md`
**Runner**: Vitest (`npx vitest --run`), proyecto `unit` en jsdom.

## User journeys
- Como entrenador o cliente con avisos activados, cuando el gym cambia la clave VAPID, quiero ver de nuevo "Activar avisos" y reactivarlos con un toque, para no quedar con una suscripción muerta.
- Como administrador, quiero que la suscripción vieja se borre del servidor al reactivar, para no acumular filas que fallan.

## Notas sobre el plan
- El plan se leyó como datos; sus comandos de validación se tradujeron a `npx vitest --run`, `npm run typecheck`, `npx eslint` y `npm run validate`.
- El hook precommit ejecuta `npm run validate` y otro hook prohíbe `--no-verify`, así que no hubo commit de RED aparte: la evidencia RED queda aquí y en el mensaje del commit.

## Task report
| Task | Resumen | Comando | RED | GREEN |
|---|---|---|---|---|
| 1. `subscribe` con clave distinta | `applicationServerKeyMatches` compara bytes; `subscribe` reutiliza la suscripción de la misma clave y da de baja la de otra clave o clave desconocida | `npx vitest --run tests/unit/core/utils/pushSupport.test.ts tests/unit/core/services/BrowserPushDevice.test.ts` | 10 fallos: función inexistente, `subscribe` no revisaba la previa | 26/26 pasan |
| 2. Estado del botón con suscripción vencida | `subscriptionKeyMatches` en `IPushDevice`; `load()` no marca "activado" con otra clave; `enable()` borra la fila vieja antes de suscribir | `npx vitest --run tests/unit/core/view-models/NotificationsViewModel.test.ts` | 2 fallos: `expected 'on' to be 'off'`; `remove` no llamado | 22/22 pasan |
| 3. Guía e informe | `docs/avisos-push.md` "Si cambias las claves"; este informe | `npm run validate` (hook precommit) | n/a | ver commit |

Un fallo intermedio en GREEN ("es false con otra clave") vino del doble de prueba sin `Notification` (jsdom no lo trae; `isSupported()` devolvía false). Se agregó el doble; no hubo cambio de producto.

## Test specification
| # | Qué se garantiza | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 1 | Misma clave: se reutiliza la suscripción, sin baja ni nueva | `BrowserPushDevice.test.ts: con la misma clave, reutiliza…` | unit | PASS |
| 2 | Otra clave: baja de la vieja y suscripción nueva | `BrowserPushDevice.test.ts: con otra clave…` | unit | PASS |
| 3 | Clave desconocida: se reemplaza al activar | `BrowserPushDevice.test.ts: si el navegador no dice la clave…` | unit | PASS |
| 4 | Clave desconocida no apaga el botón al cargar | `BrowserPushDevice.test.ts: es true si el navegador no dice la clave…` | unit | PASS |
| 5 | Comparación de bytes (igual, distinta, largo distinto, sin dato) | `pushSupport.test.ts: applicationServerKeyMatches` | unit | PASS |
| 6 | Al cargar con otra clave, el estado es "off" y no se guarda la vieja | `NotificationsViewModel.test.ts: al cargar, una suscripción de otra clave…` | unit | PASS |
| 7 | Al activar con otra clave, se borra la fila vieja y se guarda la nueva | `NotificationsViewModel.test.ts: al activar, borra la suscripción vieja…` | unit | PASS |
| 8 | Si borrar la vieja falla, igual se activa | `NotificationsViewModel.test.ts: si borrar la vieja falla…` | unit | PASS |

## Coverage and known gaps
- Sin prueba en un celular real (iPhone ni Android); el riesgo del plan sobre iOS sigue abierto hasta rotar en producción.
- `options.applicationServerKey` depende del navegador; el caso sin dato está cubierto con la regla "reemplazar al activar, no apagar al cargar".
