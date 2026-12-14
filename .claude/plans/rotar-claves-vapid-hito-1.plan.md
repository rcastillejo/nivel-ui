# Plan: Rotar claves VAPID, hito 1: reactivar avisos tras cambiar la clave

**Source PRD**: `.claude/prds/rotar-claves-vapid.prd.md`
**Selected Milestone**: 1. Los celulares pueden reactivar los avisos tras cambiar la clave
**Complexity**: Small

## Summary
Hoy `BrowserPushDevice.subscribe` llama a `pushManager.subscribe` sin revisar la suscripción existente. Si la clave VAPID cambió, el navegador rechaza la llamada (`InvalidStateError`) y el botón puede quedar en "Avisos activados" con una suscripción que ya no recibe nada. El dispositivo debe comparar la clave de la suscripción existente con la actual y, si difiere, darla de baja y suscribir de nuevo.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `src/core/services/BrowserPushDevice.ts` | Servicio del navegador detrás de la interfaz del repositorio de dispositivo |
| Errors | `src/core/services/BrowserPushDevice.ts:42` | `PushSubscriptionError` cuando no hay suscripción |
| Tests | `tests/unit/core/services/` (dispositivo push) | Doble a mano de `navigator.serviceWorker` |

## Files to Change
| File | Action | Why |
|---|---|---|
| `src/core/services/BrowserPushDevice.ts` | UPDATE | En `subscribe`, leer `getSubscription()`; si su `options.applicationServerKey` difiere de la clave actual, `unsubscribe()` y suscribir con la nueva; si coincide, reutilizarla |
| `src/core/view-models/*` (avisos) | UPDATE (si hace falta) | Que el estado "activado" use una suscripción vigente: si la clave difiere, mostrar "Activar avisos" |
| `tests/unit/core/services/BrowserPushDevice.test.ts` | UPDATE/CREATE | Casos: sin suscripción, misma clave (se reutiliza), clave distinta (se da de baja y se crea otra) |
| `docs/avisos-push.md` | UPDATE | "Si cambias las claves": tocar Activar avisos de nuevo |

## Tasks
### Task 1: Prueba y cambio de `subscribe`
- **Action**: Pruebas primero (clave igual, distinta y sin suscripción); luego el cambio. Comparar bytes de `applicationServerKey` con la clave decodificada.
- **Validate**: `npx vitest --run tests/unit/core`

### Task 2: Estado del botón con suscripción vencida
- **Action**: Prueba del view-model: con suscripción de otra clave, el estado es "inactivo" y no "activado". Luego el código.
- **Validate**: `npx vitest --run tests/unit/core`

### Task 3: Guía e informe TDD
- **Action**: Actualizar `docs/avisos-push.md`; `.claude/tdd/rotar-claves-vapid-hito-1.tdd.md`.
- **Validate**: `npm run validate && npm run build`

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| `options.applicationServerKey` no existe en algún navegador | Baja | Medio | Si no se puede leer, dar de baja y suscribir siempre |
| iOS se comporta distinto | Media | Medio | Probar en un iPhone antes de rotar en producción |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
