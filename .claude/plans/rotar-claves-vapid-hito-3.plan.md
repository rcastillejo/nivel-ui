# Plan: La clave pública de avisos viene de Supabase

**Source PRD**: `.claude/prds/rotar-claves-vapid.prd.md`
**Selected Milestone**: 3 — La clave pública viene de Supabase
**Complexity**: Medium

## Summary
La función `notices` responde a un GET con sesión devolviendo la clave pública VAPID (o `null` si el servidor no puede enviar avisos). La app la pide en `NotificationsViewModel.load()` a través de una nueva interfaz `IVapidKeySource`, en lugar de leer `NEXT_PUBLIC_VAPID_PUBLIC_KEY` al compilar. El Action `vapid-rotar` deja de usar Vercel (sin `VERCEL_TOKEN` ni redespliegue) y recibe el correo de contacto como entrada.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `src/core/services/EdgeFunctionNoticeTrigger.ts:10` | `EdgeFunction*` implementa una interfaz `I*` de `src/core/repositories`; variante `Noop*`/local para modo sin Supabase |
| Errors | `src/core/services/EdgeFunctionNoticeTrigger.ts:13` | Llamadas a la función que nunca lanzan hacia la UI; un fallo deja el estado como "sin avisos" |
| Handler | `src/server/noticesHandler.ts:31` | Handler puro con deps inyectadas, respuestas `{status, body}` y `errorResponse` |
| Edge | `src/server/edge/notices.ts:24` | La función arma deps desde `Deno.env` vía `vapidKeysFromEnv`; CORS en `src/server/edge/support.ts:9` |
| ViewModel | `src/core/view-models/NotificationsViewModel.ts:28` | `load()` resuelve el estado; `runInAction` para mutar tras await |
| Script CI | `scripts/vapid-rotar.sh` | Valida entradas antes de llamar; curl con token por stdin/headers, nunca como argumento; `::add-mask::` |
| Tests | `tests/unit/server/noticesHandler.test.ts:4`, `tests/unit/ci/helpers/fakeCli.ts` | Vitest con deps `vi.fn`; scripts con CLI falsa y reglas por "METHOD URL" |

## Files to Change
| File | Action | Why |
|---|---|---|
| `src/server/noticesHandler.ts` | UPDATE | Aceptar GET con sesión → 200 `{ publicKey }`; dep `publicKey: string \| null` |
| `src/server/edge/notices.ts` | UPDATE | Pasar `vapidKeys?.publicKey ?? null` |
| `src/server/edge/support.ts` | UPDATE | `Access-Control-Allow-Methods` incluye GET |
| `src/core/repositories/index.ts` | UPDATE | `IVapidKeySource { getPublicKey(): Promise<string \| null> }` |
| `src/core/services/EdgeFunctionVapidKeySource.ts` | CREATE | GET a `notices`; `null` ante cualquier fallo o respuesta inválida |
| `src/core/services/EnvVapidKeySource.ts` | CREATE | Modo local: clave de `getVapidPublicKey()` |
| `src/core/view-models/NotificationsViewModel.ts` | UPDATE | Recibe `IVapidKeySource`; `load()` pide y guarda la clave; `enable`/`forgetDevice` usan la guardada |
| `src/core/providers/ViewModelProvider.tsx` | UPDATE | Inyectar la fuente según haya Supabase o no |
| `scripts/vapid-rotar.sh` | UPDATE | Quitar Vercel y redespliegue; `mailto:` automático para un correo simple |
| `.github/workflows/vapid-rotar.yml` | UPDATE | Entrada `contacto`; sin `VERCEL_TOKEN` |
| `tests/unit/server/noticesHandler.test.ts` | UPDATE | GET devuelve clave / null / 401 |
| `tests/unit/core/services/EdgeFunctionVapidKeySource.test.ts` | CREATE | Cliente falso de functions |
| `tests/unit/core/view-models/NotificationsViewModel.test.ts` | UPDATE | Clave asíncrona |
| `tests/unit/ci/vapidRotar.test.ts`, `tests/unit/ci/vapidRotarWorkflow.test.ts` | UPDATE | Sin Vercel; contacto |
| `docs/avisos-push.md` | UPDATE | Único paso: ejecutar el Action escribiendo el correo |

## Tasks
### Task 1: La función entrega la clave pública
- **Action**: GET con sesión válida → 200 `{ publicKey }` (null si faltan claves); sin sesión 401; POST igual que hoy; otros métodos 405. CORS con GET.
- **Mirror**: `handleNoticesRequest` y sus tests.
- **Validate**: `npx vitest run tests/unit/server/noticesHandler.test.ts`

### Task 2: La app pide la clave
- **Action**: `IVapidKeySource`, `EdgeFunctionVapidKeySource` (invoke `notices` con GET, valida que `publicKey` sea string no vacío), `EnvVapidKeySource`.
- **Mirror**: `EdgeFunctionNoticeTrigger` y su test.
- **Validate**: `npx vitest run tests/unit/core/services`

### Task 3: El ViewModel usa la clave pedida
- **Action**: `load()` pide la clave si no la tiene (reintenta en el próximo `load` si llegó null); sin clave → `hidden`. `enable` y `forgetDevice` usan la clave guardada; `forgetDevice` funciona aunque la clave no haya llegado.
- **Mirror**: comportamiento actual de `NotificationsViewModel`.
- **Validate**: `npx vitest run tests/unit/core/view-models/NotificationsViewModel.test.ts`

### Task 4: Inyección en el provider
- **Action**: `EdgeFunctionVapidKeySource(supabase)` con Supabase; `EnvVapidKeySource` en modo local.
- **Validate**: `npm run typecheck`

### Task 5: El Action sin Vercel
- **Action**: Quitar `VERCEL_TOKEN`, la variable de Vercel y el redespliegue del script; contacto por entrada; agregar `mailto:` a un correo simple; mantener ROTAR y la máscara de la clave privada.
- **Mirror**: validaciones y tests actuales del script.
- **Validate**: `npx vitest run tests/unit/ci`

### Task 6: Guía
- **Action**: `docs/avisos-push.md`: único paso de Ricardo; mencionar que la variable de Vercel ya no se usa.

## Validation
```bash
npm run validate
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| Instancias de la función ya abiertas siguen sin claves tras guardar secretos | Media | Documentar: si el botón no aparece, esperar unos minutos y volver a abrir la app |
| La consulta agrega una llamada al abrir la app | Baja | Solo al montar el interruptor y se guarda una vez obtenida |
| E2E con Supabase local no tiene claves VAPID | Baja | Sin claves el botón queda oculto, igual que hoy |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
