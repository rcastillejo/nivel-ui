# TDD: rotar-claves-vapid, hito 3 — la clave pública viene de Supabase

**Source plan**: `.claude/plans/rotar-claves-vapid-hito-3.plan.md`

## User journeys
- Como Ricardo, quiero activar los avisos ejecutando el Action y escribiendo solo el correo de contacto, sin crear un token de Vercel ni redesplegar.
- Como persona con sesión en la app, quiero ver «Activar avisos» en cuanto el servidor tiene claves, sin esperar un nuevo despliegue.

## Task report
| Task | Resumen | Validación | RED | GREEN |
|---|---|---|---|---|
| 1. La función entrega la clave | GET con sesión → 200 `{ publicKey }`; sin sesión 401; otros métodos 405; CORS con GET | `npx vitest run tests/unit/server/noticesHandler.test.ts` | 4 fallos: GET respondía 405 | pasa |
| 2. La app pide la clave | `IVapidKeySource`, `EdgeFunctionVapidKeySource` (GET a `notices`, null ante error o forma inválida), `StaticVapidKeySource` para modo local | `npx vitest run tests/unit/core/services/EdgeFunctionVapidKeySource.test.ts` | el import no existía (falla de compilación esperada) | 11/11 |
| 3. El ViewModel usa la clave pedida | `load()` pide la clave y la guarda; reintenta si llegó null; `enable` la pide si falta; `forgetDevice` no depende de la clave | `npx vitest run tests/unit/core/view-models/NotificationsViewModel.test.ts` | 7 fallos (estado `off` en lugar de `hidden`, suscripción sin la clave pedida) | pasa |
| 4. Provider | Con Supabase usa la función; sin Supabase la variable de entorno | `npm run typecheck` | — | limpio |
| 5. Action sin Vercel | Script y workflow sin `VERCEL_TOKEN`, sin variable de Vercel ni redespliegue; entrada `contacto`; un correo solo pasa a `mailto:` | `npx vitest run tests/unit/ci` | 16 de 29 fallaban (llamadas a Vercel, sin `mailto:` automático, workflow con `VERCEL_TOKEN`) | 198/198 |
| 6. E2E y guía | `avisos-ux.spec.ts` simula la respuesta de `notices` con la clave de prueba; `e2e.yml` ya no compila la clave; `docs/avisos-push.md` con un solo paso | CI (E2E) | — | se valida en el PR |

Ejecución completa antes del commit: `npm run validate` → 99 archivos, 1766 pruebas pasan; tsc limpio; lint 0 errores (8 avisos previos). `npm run build:functions` compila `notices`.

Nota: el hook de pre-commit corre `validate`, así que las pruebas en RED no pueden ir en un commit propio; la evidencia RED queda en esta tabla.

## Test specification
| # | Qué se garantiza | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 1 | Solo una sesión válida recibe la clave pública | `noticesHandler.test.ts: GET sin sesión / sesión inválida` | unit | PASS |
| 2 | GET no dispara envíos | `noticesHandler.test.ts: GET con sesión entrega la clave…` | unit | PASS |
| 3 | Sin las tres claves el servidor responde `publicKey: null` | `noticesHandler.test.ts: GET responde null…` | unit | PASS |
| 4 | Cualquier fallo al pedir la clave deja el botón oculto, sin lanzar | `EdgeFunctionVapidKeySource.test.ts`, `NotificationsViewModel.test.ts: queda oculto si pedir la clave falla` | unit | PASS |
| 5 | La clave se pide una vez y se reintenta si no llegó | `NotificationsViewModel.test.ts: clave pedida al servidor` | unit | PASS |
| 6 | Cerrar sesión borra la suscripción aunque no haya clave | `NotificationsViewModel.test.ts: al cerrar sesión…` | unit | PASS |
| 7 | El Action no llama a Vercel; su única escritura son los tres secretos de Supabase | `vapidRotar.test.ts: solo Supabase` | unit (CLI falsa) | PASS |
| 8 | El contacto escrito como correo se guarda como `mailto:` | `vapidRotar.test.ts: contacto` | unit | PASS |
| 9 | La privada nunca se imprime y se enmascara en Actions | `vapidRotar.test.ts: generación del par` | unit | PASS |
| 10 | El workflow no usa Vercel y toma el contacto de la entrada | `vapidRotarWorkflow.test.ts` | unit | PASS |

## Coverage and known gaps
- No probado contra Supabase real ni en un celular: depende de que Ricardo ejecute el Action.
- Supuesto: tras guardar los secretos, la función los toma en minutos; la guía dice que se vuelva a abrir la app si el botón no aparece.
- El E2E simula la respuesta de `notices`; la ruta real se cubre con las pruebas del handler.
