# TDD: Avisos de reservas, hito 1 (app instalable y avisos activables)

**Plan**: `.claude/plans/avisos-reservas-hito-1.plan.md`
**PRD**: `.claude/prds/avisos-reservas.prd.md`

## Recorridos

- Como cliente o entrenador, quiero activar los avisos en mi celular con un toque, para enterarme de reservas, cambios y cancelaciones.
- Como persona con iPhone, quiero que la app me diga cómo agregarla a inicio, porque sin eso no llegan avisos.
- Como persona que cierra sesión o apaga los avisos, quiero que ese celular deje de recibirlos.
- Como gimnasio, quiero que solo el dueño de la sesión guarde o borre su celular, y que nadie lea la tabla desde la app.

## RED (antes de escribir el código)

- `npx vitest run --project unit` sobre las pruebas nuevas: 3 pruebas nuevas de `AuthViewModel` (gancho antes de cerrar sesión) y la de `worker-src` en la CSP fallaron; `@/app/manifest`, `@/components/NotificationsToggle`, `pushSupport`, los repositorios y `NotificationsViewModel` no existían (import sin resolver). Las pruebas existentes de `AuthViewModel` y CSP pasaron.
- `npm run test:db` (Postgres 16 local): todas las pruebas SQL existentes pasaron; `push_subscriptions.test.sql` falló con `relation "public.push_subscriptions" does not exist`.
- El commit RED no se pudo crear aparte: el hook pre-commit corre `npm run validate` completo y `--no-verify` está bloqueado. Esta evidencia queda aquí y en el mensaje del commit.

## GREEN

| # | Qué queda garantizado | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 1 | Nadie (anon, authenticated) lee ni escribe `push_subscriptions` directo; RLS activo | `supabase/tests/push_subscriptions.test.sql` (permisos) | SQL | PASS |
| 2 | Guardar crea la fila; el mismo celular renueva claves sin duplicar; otro usuario que activa avisos en ese celular se lo queda | idem (guardar) | SQL | PASS |
| 3 | Sin sesión: `push:not_authenticated`; endpoint no https, claves vacías o endpoint de más de 2048: `push:invalid` | idem (datos inválidos) | SQL | PASS |
| 4 | Solo el dueño borra su celular; borrar dos veces devuelve false | idem (borrar) | SQL | PASS |
| 5 | Borrar el usuario borra sus celulares | idem (cascada) | SQL | PASS |
| 6 | Detección de soporte, iPhone/iPad fuera de la pantalla de inicio, clave VAPID a bytes, suscripción a datos guardables | `tests/unit/core/utils/pushSupport.test.ts` | unit | PASS (15) |
| 7 | El repositorio llama a las funciones correctas y traduce los errores a mensajes en español | `SupabasePushSubscriptionRepository.test.ts`, `LocalPushSubscriptionRepository.test.ts` | unit | PASS (6) |
| 8 | Estados oculto, instalar, sin soporte, bloqueado, apagado y activado; activar pide permiso solo si falta, deshace si no se guarda; apagar no desuscribe si el borrado falla; olvidar el celular nunca falla | `NotificationsViewModel.test.ts` | unit | PASS (18) |
| 9 | Al cerrar sesión se olvida el celular antes de salir, y un fallo ahí no impide salir | `AuthViewModel.test.ts` | unit | PASS (30) |
| 10 | El botón muestra cada estado con su texto, aria-pressed y la ayuda de iPhone | `NotificationsToggle.test.tsx` | unit | PASS (9) |
| 11 | Manifest instalable con íconos 192, 512 y adaptable, y los archivos existen | `tests/unit/app/manifest.test.ts` | unit | PASS (2) |
| 12 | La CSP permite el service worker y el manifest propios | `contentSecurityPolicy.test.ts` | unit | PASS (6) |

Comandos:

- `npm run validate`: 71 archivos, 1449 pruebas, typecheck y lint sin errores (8 avisos previos, ninguno en archivos nuevos).
- `TEST_DATABASE_URL=postgresql://postgres@localhost:5432/postgres npm run test:db`: 11 archivos PASS.
- `npm run build`: compila; rutas `/manifest.webmanifest` y `/apple-icon.png` generadas.

## Desviaciones del plan

- El repositorio de suscripciones vive fuera de `IDataService`, en sus propios archivos, para no chocar con el trabajo de horario sobre `SupabaseDataService` y sus mocks.

## Huecos conocidos

- `BrowserPushDevice` y `public/sw.js` envuelven APIs del navegador y no tienen prueba unitaria; se prueban a mano en Android e iPhone (pasos en `docs/avisos-push.md`).
- Sin E2E: el push real necesita un navegador con permiso y la clave VAPID.
- El botón queda oculto en producción hasta que exista `NEXT_PUBLIC_VAPID_PUBLIC_KEY` en Vercel.

## Corrección tras integrar

- La migración quedó como `20261226000000_push_subscriptions.sql`. Al integrar #275, `20261225000000` ya estaba tomada por `gym_admin_ricardo` (renombrada en #274 mientras #275 esperaba CI) y el despliegue a producción falló por versión duplicada. La transacción se deshizo: la tabla no se creó en producción.
