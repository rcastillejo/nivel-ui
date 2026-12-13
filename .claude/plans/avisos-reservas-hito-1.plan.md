# Plan: Avisos de reservas, hito 1: app instalable y avisos activables

**Source PRD**: `.claude/prds/avisos-reservas.prd.md`
**Selected Milestone**: 1. App instalable y avisos activables
**Complexity**: Medium

## Summary
Nivel se vuelve una app instalable (manifest, íconos y service worker) y el cliente y el entrenador pueden activar o apagar los avisos en el celular desde la cabecera. Al activar, el celular se suscribe a push con la clave pública VAPID y la suscripción se guarda en una tabla nueva `push_subscriptions`, una fila por celular. En iPhone, si la app no está instalada, se muestra cómo agregarla a la pantalla de inicio. Todavía no se envía ningún aviso: eso es el hito 2.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `src/core/view-models/RescheduleViewModel.ts:14` | ViewModel MobX con `makeAutoObservable`, estado observable y acciones async con `runInAction`; dependencias por constructor (incluye funciones inyectables para pruebas) |
| Naming | `src/core/repositories/index.ts:150` | Interfaces `I…Repository` agrupadas en `IDataService`; implementación Supabase en `SupabaseDataService.ts` y otra en `localStorage.ts` |
| Errors | `src/core/types/errors.ts:5` | Errores de dominio como clases que extienden `Error` con `name` propio y mensaje en español para la UI |
| Errors | `src/core/services/SupabaseDataService.ts:566` | Errores de RPC (P0001 con prefijo) traducidos a errores de dominio |
| Data access | `supabase/migrations/20261222000000_gym_business_hours_admin.sql:61` | Tabla con RLS activado, `REVOKE ALL` a PUBLIC/anon/authenticated y escritura solo por funciones `SECURITY DEFINER` con `GRANT EXECUTE` a authenticated |
| Logging | (sin patrón de logging en el cliente) | Errores visibles en `error: string \| null` del ViewModel; Sentry ya captura excepciones |
| Tests | `tests/unit/core/view-models/RescheduleViewModel.test.ts` | Vitest con dobles a mano de modelos/repositorios |
| Tests | `tests/unit/components/LocalStorageFallbackBanner.test.tsx:8` | Componentes con Testing Library y `vi.mock` de los providers |
| Tests | `supabase/tests/gym_business_hours_admin.test.sql:1` | Prueba SQL por caso en transacción con helpers `th.eq` / `th.raises`, corrida por `npm run test:db` |
| Tests | `tests/unit/lib/contentSecurityPolicy.test.ts` | La CSP se prueba como función pura |

## Files to Change
| File | Action | Why |
|---|---|---|
| `supabase/migrations/20261226000000_push_subscriptions.sql` | CREATE | Tabla `push_subscriptions` (usuario, endpoint único, claves, agente, fechas, `disabled_at`) con RLS cerrado; funciones `save_push_subscription` (alta o reasignación del endpoint al usuario actual) y `delete_push_subscription` (solo la propia) |
| `supabase/tests/push_subscriptions.test.sql` | CREATE | Alta, reasignación del mismo celular a otro usuario, borrado solo propio, sin acceso directo a la tabla |
| `src/core/types/index.ts` | UPDATE | Tipos `PushSubscriptionKeys`, `DevicePushSubscription`, `PushStatus` |
| `src/core/types/errors.ts` | UPDATE | `PushPermissionDeniedError`, `PushSubscriptionError` |
| `src/core/repositories/index.ts` | UPDATE | `IPushSubscriptionRepository` (`save`, `remove`) e interfaz `IPushDevice` (permiso, suscribir, desuscribir, suscripción actual); se agrega a `IDataService` |
| `src/core/services/SupabaseDataService.ts` | UPDATE | `SupabasePushSubscriptionRepository` con las dos RPC |
| `src/core/repositories/localStorage.ts` | UPDATE | Repositorio local que guarda las suscripciones en el navegador (modo sin Supabase) |
| `src/core/services/BrowserPushDevice.ts` | CREATE | Envoltura de `Notification`, `serviceWorker` y `PushManager` (registro de `/sw.js`, `subscribe` con `applicationServerKey`) |
| `src/core/utils/pushSupport.ts` | CREATE | Funciones puras: soporte del navegador, iPhone sin instalar, conversión base64url de la clave |
| `src/core/view-models/NotificationsViewModel.ts` | CREATE | Estado del celular (no soportado, falta instalar, bloqueado, apagado, activado, ocupado), `enable()` en el toque del usuario y `disable()` |
| `src/core/providers/ViewModelProvider.tsx` | UPDATE | Crear `notificationsVM` con el repositorio y `BrowserPushDevice` |
| `src/core/view-models/AuthViewModel.ts` | UPDATE | Al cerrar sesión, quitar la suscripción de este celular para que no reciba avisos de la cuenta anterior |
| `src/components/NotificationsToggle.tsx` | CREATE | Botón "Activar avisos" / "Avisos activados", texto de bloqueado y ayuda de iPhone (Compartir → Agregar a inicio) |
| `src/app/client/page.tsx`, `src/app/trainer/page.tsx` | UPDATE | Mostrar `NotificationsToggle` en la cabecera, junto a "Cerrar sesión" |
| `src/app/manifest.ts` | CREATE | Manifest de Next: nombre "Nivel Gym", `short_name` "Nivel", `display: standalone`, colores, `start_url: "/"`, íconos |
| `public/icons/icon-192.png`, `public/icons/icon-512.png`, `public/icons/icon-maskable-512.png`, `src/app/apple-icon.png` | CREATE | Íconos para Android, iPhone y la pantalla de inicio |
| `public/sw.js` | CREATE | Service worker: `push` muestra el aviso (título, texto, url) y `notificationclick` enfoca o abre la app |
| `src/app/layout.tsx` | UPDATE | `appleWebApp` y `themeColor` en metadata/viewport |
| `src/lib/contentSecurityPolicy.ts` | UPDATE | `worker-src 'self'` y `manifest-src 'self'` explícitos |
| `next.config.ts` | UPDATE | Encabezados de `/sw.js`: `Cache-Control: no-cache` y tipo correcto |
| `src/lib/env.ts` | UPDATE | Lectura de `NEXT_PUBLIC_VAPID_PUBLIC_KEY`; sin clave el botón no aparece |
| `docs/avisos-push.md` | CREATE | Pasos de Ricardo: generar las claves VAPID, guardar la pública en Vercel y la privada como secreto para el hito 2 |
| Pruebas en `tests/unit/...` | CREATE | `pushSupport.test.ts`, `NotificationsViewModel.test.ts`, `NotificationsToggle.test.tsx`, casos nuevos en `SupabaseDataService.test.ts`, `contentSecurityPolicy.test.ts`, `AuthViewModel.test.ts`, `manifest.test.ts` |

## Tasks
### Task 1: Tabla y funciones de suscripciones
- **Action**: Escribir primero `push_subscriptions.test.sql` (falla) y luego la migración: tabla con FK a `auth.users` en cascada, `endpoint` único, RLS sin políticas para authenticated, y las dos funciones `SECURITY DEFINER` con `search_path` fijo que usan `auth.uid()`.
- **Mirror**: `20261222000000_gym_business_hours_admin.sql` (REVOKE/GRANT y funciones) y su prueba.
- **Validate**: `TEST_DATABASE_URL=… npm run test:db`

### Task 2: Utilidades de soporte de push
- **Action**: Pruebas y luego `pushSupport.ts`: detectar soporte (`serviceWorker`, `PushManager`, `Notification`), iPhone/iPad sin `standalone`, y `urlBase64ToUint8Array`.
- **Mirror**: `src/core/utils/businessHours.ts` (funciones puras con pruebas en `tests/unit/core/utils`).
- **Validate**: `npx vitest --run tests/unit/core/utils/pushSupport.test.ts`

### Task 3: Repositorio de suscripciones
- **Action**: Interfaz en `repositories/index.ts`, implementación Supabase (RPC y traducción de errores) e implementación local; pruebas con el cliente Supabase simulado.
- **Mirror**: `SupabaseBusinessHoursRepository` en `SupabaseDataService.ts:574` y sus pruebas.
- **Validate**: `npx vitest --run tests/unit/core/services/SupabaseDataService.test.ts`

### Task 4: ViewModel de avisos
- **Action**: Pruebas del ViewModel con un `IPushDevice` falso: estado inicial según soporte y permiso; `enable()` pide permiso, suscribe y guarda; permiso negado deja "bloqueado"; error al guardar deshace la suscripción; `disable()` desuscribe y borra; sin clave VAPID queda oculto.
- **Mirror**: `RescheduleViewModel.ts` y su prueba.
- **Validate**: `npx vitest --run tests/unit/core/view-models/NotificationsViewModel.test.ts`

### Task 5: Celular real y cierre de sesión
- **Action**: `BrowserPushDevice.ts` (registro de `/sw.js`, `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })`); en `AuthViewModel.signOut` quitar la suscripción de este celular antes de salir, sin bloquear el cierre si falla.
- **Mirror**: `EdgeFunctionBookingCommands.ts` (envoltura de una API externa detrás de una interfaz).
- **Validate**: `npx vitest --run tests/unit/core/view-models/AuthViewModel.test.ts`

### Task 6: Botón e instrucciones en la cabecera
- **Action**: `NotificationsToggle` con los estados del ViewModel, accesible (botón con `aria-pressed`, textos en español); ayuda para iPhone; integrarlo en las páginas de cliente y entrenador.
- **Mirror**: `LocalStorageFallbackBanner.tsx` y su prueba; estilos de la cabecera de `src/app/client/page.tsx`.
- **Validate**: `npx vitest --run tests/unit/components/NotificationsToggle.test.tsx`

### Task 7: App instalable
- **Action**: `manifest.ts`, íconos, `sw.js`, metadata de Apple y `themeColor`, CSP y encabezados del service worker; prueba del manifest y de la CSP.
- **Mirror**: `contentSecurityPolicy.ts` y su prueba.
- **Validate**: `npm run validate:full`

### Task 8: Guía de claves
- **Action**: `docs/avisos-push.md` con los pasos para crear las claves VAPID y guardarlas en Vercel y Supabase.
- **Mirror**: `docs/ambientes.md`.
- **Validate**: revisión manual.

## Validation
```bash
npm run validate
npm run build
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres npm run test:db
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| En iPhone el inicio con Google no vuelve a la app instalada | Media | Probarlo en un iPhone real antes de pedir a Diego y JP que instalen; si falla, evaluar inicio por enlace al correo en un hito aparte |
| Sin `NEXT_PUBLIC_VAPID_PUBLIC_KEY` en Vercel el botón no aparece | Alta | La guía deja el paso para Ricardo; la app sigue igual sin la clave |
| Un celular compartido recibe avisos de la cuenta anterior | Media | Cerrar sesión quita la suscripción de ese celular y la función reasigna el endpoint al usuario actual |
| El service worker en caché deja una versión vieja | Baja | `Cache-Control: no-cache` en `/sw.js` y el worker no guarda páginas |
| Chromium sin servicio de push en CI no permite suscribir en E2E | Alta | La suscripción se prueba con el dispositivo simulado; E2E solo revisa manifest y service worker |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
