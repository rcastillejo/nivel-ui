# Plan: Rotar claves VAPID, hito 1: clave pública desde el servidor y reactivación tras un cambio

**Source PRD**: `.claude/prds/rotar-claves-vapid.prd.md`
**Selected Milestone**: 1. La app obtiene la clave pública del servidor y puede reactivar tras un cambio
**Complexity**: Medium

## Summary
Hoy la clave pública VAPID se hornea en el build (`NEXT_PUBLIC_VAPID_PUBLIC_KEY`), así que rotar obliga a tocar Vercel y redesplegar, y `BrowserPushDevice.subscribe` no maneja una suscripción vieja con otra clave. Se adopta el diseño de `rcastillejo/expense-ingest`: una función `push-config` entrega la clave pública (con sesión), la app la pide al activar, y `subscribe` descarta la suscripción vieja si su clave difiere. Así el Action del hito 2 solo escribe secretos de Supabase.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `src/server/noticesHandler.ts`, `src/server/edge/notices.ts` | Handler puro con dependencias inyectadas y punto de entrada Deno aparte |
| Config | `scripts/build-edge-functions.mjs`, `supabase/config.toml` | Función en la lista, con `verify_jwt = true` |
| Data access | `src/core/repositories/index.ts` (`IPushDevice`) | Interfaz pequeña para lo que consulta la vista-modelo |
| Reference | `expense-ingest/supabase/functions/push-config/index.ts` | GET/POST con JWT, 503 si no hay clave, solo la pública |
| Tests | `tests/unit/server/` y `tests/unit/core/view-models/` | Dobles a mano |

## Files to Change
| File | Action | Why |
|---|---|---|
| `src/server/pushConfigHandler.ts` | CREATE | Responde `{ publicKey }` desde `VAPID_PUBLIC_KEY`; 405 si no es GET/POST; 503 si falta |
| `src/server/edge/push-config.ts` | CREATE | Punto de entrada Deno con CORS como `notices` |
| `scripts/build-edge-functions.mjs`, `supabase/config.toml`, `.github/workflows/supabase-functions.yml` | UPDATE | Empaquetar, declarar (`verify_jwt = true`) y desplegar `push-config` |
| `src/core/repositories/index.ts` | UPDATE | `IPushConfig { publicKey(): Promise<string \| null> }` |
| `src/core/services/EdgeFunctionPushConfig.ts` | CREATE | Llama a `push-config` con `client.functions.invoke`; `null` ante cualquier fallo; versión sin efecto para modo local |
| `src/core/view-models/NotificationsViewModel.ts` | UPDATE | Pide la clave al cargar y al activar en lugar de recibirla por constructor; sin clave, estado `hidden` |
| `src/core/services/BrowserPushDevice.ts` | UPDATE | `subscribe`: si hay suscripción con otra clave, `unsubscribe()` y suscribir de nuevo; si coincide, reutilizarla |
| `src/core/providers/ViewModelProvider.tsx` | UPDATE | Inyectar `IPushConfig` en lugar de `getVapidPublicKey()` |
| `src/lib/env.ts` | UPDATE | Eliminar `getVapidPublicKey` |
| `.github/workflows/e2e.yml`, `e2e-supabase/avisos-ux.spec.ts` | UPDATE | Quitar la variable de build; la prueba simula la respuesta de `push-config` |
| `docs/avisos-push.md` | UPDATE | Ya no hay variable en Vercel; "Si cambias las claves" |
| Pruebas | CREATE/UPDATE | `pushConfigHandler`, `EdgeFunctionPushConfig`, `BrowserPushDevice` (sin suscripción, misma clave, clave distinta), `NotificationsViewModel`, empaquetado |

## Tasks
### Task 1: Función `push-config`
- **Action**: Pruebas primero (405, 503 sin clave, 200 con clave, nunca la privada); luego handler, punto de entrada, empaquetado, configuración y despliegue.
- **Validate**: `npx vitest --run tests/unit/server && npm run build:functions`

### Task 2: La app pide la clave al servidor
- **Action**: Pruebas primero del servicio y de `NotificationsViewModel` (sin clave: oculto; con clave: activar usa esa clave; fallo de red: oculto sin error visible). Luego el código y la eliminación de `getVapidPublicKey`.
- **Validate**: `npx vitest --run tests/unit/core`

### Task 3: Reactivar tras un cambio de clave
- **Action**: Pruebas primero del dispositivo (clave igual, distinta y sin suscripción), y del view-model (suscripción de otra clave cuenta como inactiva). Luego el cambio.
- **Validate**: `npx vitest --run tests/unit/core`

### Task 4: E2E, guía e informe TDD
- **Action**: Ajustar `e2e.yml` y `avisos-ux.spec.ts`; actualizar `docs/avisos-push.md`; informe `.claude/tdd/rotar-claves-vapid-hito-1.tdd.md`.
- **Validate**: `npm run validate && npm run build && npm run build:functions`

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Entre el despliegue de la app y el de `push-config` el botón no aparece | Media | Bajo | Desplegar la función primero (el workflow de funciones ya corre en `main`); orden documentado |
| Una llamada más al abrir la app | Alta | Bajo | Se pide solo al activar y al mostrar el botón, una vez por sesión |
| `options.applicationServerKey` no se puede leer en algún navegador | Baja | Medio | Si no se puede leer, dar de baja y suscribir siempre |
| iOS se comporta distinto | Media | Medio | Probar en un iPhone antes de rotar en producción |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
