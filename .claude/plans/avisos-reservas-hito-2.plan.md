# Plan: Avisos de reservas, hito 2: aviso al entrenador por cambios de citas

**Source PRD**: `.claude/prds/avisos-reservas.prd.md`
**Selected Milestone**: 2. Aviso al entrenador por cambios de citas
**Complexity**: Large

## Summary
Cada cambio de cita (reserva, cancelación o cambio de fecha, hora, zona o entrenador) queda registrado en la base por un disparador sobre `bookings`, para todos los caminos (función de reservas, entrenador desde el navegador, congelamiento), sin poder hacer fallar el cambio. Después de cada reserva, cancelación o cambio que hace un cliente, la función `bookings` envía, sin demorar la respuesta, un push a todos los celulares del entrenador de la cita (a los dos entrenadores si la cita cambió de entrenador), nunca a quien hizo el cambio, y deja una fila por persona y canal en `notification_log`. El envío push se implementa con WebCrypto (VAPID ES256 y cifrado aes128gcm, RFC 8291/8292), sin dependencias nuevas, porque la función corre en Deno empaquetada con esbuild en modo `neutral`.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `src/server/bookingsHandler.ts:160` | Lógica del servidor como funciones puras con dependencias inyectadas (`deps`), probadas con dobles; el punto de entrada Deno solo arma las dependencias |
| Naming | `scripts/build-edge-functions.mjs:7` | Cada función se declara en la lista `functions` y se empaqueta a `supabase/functions/<nombre>/index.js` |
| Errors | `src/server/bookingsHandler.ts:186` | Errores del servidor capturados y traducidos; un fallo del aviso nunca cambia la respuesta de la reserva |
| Errors | `supabase/migrations/20261226000000_push_subscriptions.sql` | Funciones `SECURITY DEFINER` con `SET search_path = pg_catalog, public`, errores P0001 con prefijo |
| Data access | `supabase/migrations/20261226000000_push_subscriptions.sql` | Tablas con RLS y `REVOKE ALL` a PUBLIC/anon/authenticated; acceso del servidor solo con `service_role` |
| Data access | `src/core/services/SupabaseDataService.ts:319` | Llamadas RPC con el cliente de Supabase y mapeo de filas a tipos |
| Logging | `src/server/edge/bookings.ts` | Sin logger propio: `console.error` en la función (va a los logs de Supabase); nunca se registran claves ni el contenido de las suscripciones |
| Tests | `supabase/tests/push_subscriptions.test.sql:1` | Prueba SQL por caso en transacción con helpers `tp.eq`, `tp.raises`, `tp.act_as`, corrida por `npm run test:db` |
| Tests | `tests/unit/server/bookingsHandler.test.ts` | Vitest con dobles a mano para las dependencias del servidor |

## Files to Change
| File | Action | Why |
|---|---|---|
| `supabase/migrations/20261227000000_booking_events.sql` | CREATE | Tabla `booking_events` (registro de cambios), disparador `AFTER INSERT OR UPDATE` en `bookings` que nunca hace fallar el cambio, tabla `notification_log` con `UNIQUE (event_id, recipient_id, channel)`, y funciones solo para `service_role`: `pending_trainer_notices` (destinatarios y datos del aviso) y `claim_notice` / `finish_notice` (una sola vez por persona y canal) |
| `supabase/tests/booking_events.test.sql` | CREATE | Qué cambios se registran y con qué actor, que un error del registro no bloquea la cita, destinatarios (sin el actor, los dos entrenadores al cambiar de entrenador), avisos viejos descartados, una sola reserva del aviso, permisos |
| `src/server/push/webPush.ts` | CREATE | Cifrado aes128gcm del contenido (RFC 8291) y cabecera VAPID ES256 (RFC 8292) con WebCrypto; arma la petición al servicio de push |
| `src/server/notifications/trainerNotice.ts` | CREATE | Texto del aviso en español con fecha y hora de Lima, zona y nombre corto del cliente; sin datos del plan |
| `src/server/notifications/dispatchNotices.ts` | CREATE | Lee los avisos pendientes, reserva cada uno, envía a todos los celulares activos de la persona, apaga los celulares que el servicio da por vencidos (404/410) y cierra el registro como enviado o fallido |
| `src/server/notifications/supabaseNoticeStore.ts` | CREATE | Acceso a las funciones y a `push_subscriptions` con el cliente `service_role` |
| `src/server/edge/bookings.ts` | UPDATE | Tras una respuesta 200, lanzar el envío con `EdgeRuntime.waitUntil` si están las claves VAPID; sin claves no envía nada |
| `docs/avisos-push.md` | UPDATE | Pasos de Ricardo: secretos `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` y `VAPID_SUBJECT` en la función con `supabase secrets set`; cómo revisar el registro de avisos |
| `tests/unit/server/push/webPush.test.ts` | CREATE | Vector de prueba del RFC 8291 (Apéndice A) y JWT VAPID verificable con la clave pública |
| `tests/unit/server/notifications/*.test.ts` | CREATE | Texto del aviso y despacho con dobles |

## Tasks
### Task 1: Registro de cambios de citas en la base
- **Action**: Escribir primero `booking_events.test.sql` (falla) y luego la migración. El disparador registra `created` (alta confirmada), `cancelled` (de confirmada a cancelada) y `rescheduled` (cambia `starts_at`, `trainer_id` o `zone` en una cita confirmada), guarda los valores anteriores y nuevos, y el actor `coalesce(auth.uid(), client_id)`: sin sesión el cambio viene de la función de reservas, que solo atiende clientes. Envuelve el registro en `EXCEPTION WHEN OTHERS` con `RAISE WARNING` para que nunca falle la cita. No registra borrados (pregunta abierta del PRD).
- **Mirror**: `20261226000000_push_subscriptions.sql` y su prueba.
- **Validate**: `TEST_DATABASE_URL=postgresql://postgres@localhost:5432/postgres npm run test:db`

### Task 2: Destinatarios y registro de avisos
- **Action**: En la misma migración, `notification_log` y las funciones para `service_role`. `pending_trainer_notices(p_limit)` devuelve, por evento sin aviso de push al entrenador, el usuario del entrenador nuevo y, si cambió, el del anterior, excluyendo al actor; solo eventos de las últimas 2 horas cuyo actor es el cliente de la cita (los cambios del entrenador son del hito 3). `claim_notice` inserta la fila `sending` con `ON CONFLICT DO NOTHING` y dice si la reservó; `finish_notice` la cierra como `sent` o `failed` con un detalle corto.
- **Mirror**: Funciones `SECURITY DEFINER` y `GRANT EXECUTE` solo a `service_role`.
- **Validate**: `npm run test:db`

### Task 3: Envío web push con WebCrypto
- **Action**: Pruebas primero con el vector del RFC 8291 (claves y sal fijas inyectadas) y verificación de la firma ES256 del JWT con la clave pública. Luego `webPush.ts`: ECDH P-256, HKDF, AES-128-GCM con un solo registro, cabeceras `Content-Encoding: aes128gcm`, `TTL`, `Urgency: high` y `Authorization: vapid t=…, k=…`; el JWT dura 12 horas y `aud` es el origen del endpoint.
- **Mirror**: Funciones puras de `src/server`.
- **Validate**: `npx vitest --run tests/unit/server/push`

### Task 4: Texto del aviso y despacho
- **Action**: Pruebas y luego `trainerNotice.ts` (reserva, cancelación, cambio; al entrenador anterior "movió su cita a otro entrenador"; fecha y hora en `America/Lima`, zona "gym" o "gabinete", primer nombre del cliente o "Un cliente") y `dispatchNotices.ts` (reserva, envía a cada celular, 404/410 apaga el celular, éxito en al menos uno = `sent`, sin celulares = `failed` con detalle `sin_celulares` para el correo del hito 4).
- **Mirror**: `bookingsHandler.ts` y sus pruebas.
- **Validate**: `npx vitest --run tests/unit/server/notifications`

### Task 5: Conectar con la función de reservas y documentar
- **Action**: `supabaseNoticeStore.ts` y, en `edge/bookings.ts`, lanzar el despacho tras una respuesta 200 con `EdgeRuntime.waitUntil`, protegido con `try/catch`. Actualizar `docs/avisos-push.md` con los secretos de la función. Comprobar que `npm run build:functions` empaqueta sin módulos de Node.
- **Mirror**: Punto de entrada Deno actual.
- **Validate**: `npm run build:functions && npm run validate`

## Validation
```bash
TEST_DATABASE_URL=postgresql://postgres@localhost:5432/postgres npm run test:db
npx vitest --run tests/unit/server
npm run build:functions
npm run validate
npm run build
```

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Un error en el disparador hace fallar reservas | Baja | Alto | `EXCEPTION WHEN OTHERS` con aviso en el log; prueba SQL que fuerza el error y la cita igual se guarda |
| El cifrado propio no es compatible con los servicios de push | Media | Alto | Vector oficial del RFC 8291 en las pruebas; misma cabecera que usan las librerías conocidas |
| El aviso se pierde si la función termina antes de enviar | Media | Medio | El evento queda pendiente y se reintenta en la siguiente acción de un cliente (hasta 2 horas); el registro muestra lo no enviado |
| Las cancelaciones del entrenador y el congelamiento no pasan por la función | Alta | Medio | Quedan registradas desde ya; el envío al cliente es del hito 3, que necesita otro disparador del envío |
| Faltan los secretos VAPID en la función | Alta | Medio | Sin claves no se envía nada y la reserva sigue igual; pasos en `docs/avisos-push.md` |
| Un cambio con `service_role` fuera de la función se atribuye al cliente | Baja | Bajo | Solo la función de reservas escribe con `service_role` hoy; documentado en la migración |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
