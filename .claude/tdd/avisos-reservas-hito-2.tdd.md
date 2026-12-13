# TDD: Avisos de reservas, hito 2 (aviso push al entrenador)

**Plan**: `.claude/plans/avisos-reservas-hito-2.plan.md`
**PRD**: `.claude/prds/avisos-reservas.prd.md`

## Recorridos

- Como entrenador, quiero un aviso en el celular cuando un cliente reserva, cancela o mueve su cita conmigo, para no enterarme tarde.
- Como entrenador que pierde una cita porque el cliente se pasó a otro entrenador, quiero saber que ya no la tengo; el nuevo entrenador la recibe como reserva.
- Como gimnasio, quiero que una falla de avisos nunca impida ni cambie una reserva, y que cada aviso se envíe una sola vez.

## RED

- `npm run test:db` (Postgres 16 local): `booking_events.test.sql` falló con `relation "public.booking_events" does not exist`; las otras 12 pruebas SQL pasaron. Commit `4415b41`.
- `npx vitest --run tests/unit/server`: `webPush`, `trainerNotice`, `dispatchNotices`, `supabaseNoticeStore` y `edgeDispatch` fallaron con import sin resolver; después de `webPush`, la prueba nueva de `createPushSender` falló con `createPushSender is not a function`.

## GREEN

| # | Qué queda garantizado | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 1 | Toda reserva creada, cancelada o movida (hora, zona, entrenador) queda en `booking_events`, por cualquier camino; cambiar solo el nombre no registra nada | `supabase/tests/booking_events.test.sql` | SQL | PASS |
| 2 | Si el registro falla, la reserva se guarda igual (WARNING, sin error) | idem (fallo forzado) | SQL | PASS |
| 3 | Pendientes: solo cambios del cliente, de menos de 2 horas, sin aviso previo; nuevo y anterior entrenador; primer nombre del cliente | idem (pendientes) | SQL | PASS |
| 4 | Cada aviso se reserva una vez; uno terminado no se reescribe; estado o canal inválidos lanzan `notice:invalid` | idem (reservar y cerrar) | SQL | PASS |
| 5 | Nadie fuera de `service_role` lee las tablas ni llama las funciones | idem (permisos) | SQL | PASS |
| 6 | Cifrado aes128gcm igual al vector de RFC 8291; JWT VAPID ES256 verificable con aud del servicio | `tests/unit/server/push/webPush.test.ts` | unit | PASS (8) |
| 7 | Textos en español con fecha y hora de Lima y zona, para crear, cancelar, mover y cambio de entrenador | `trainerNotice.test.ts` | unit | PASS |
| 8 | Despacho: sin celulares queda `sin_celulares`; 404/410 apaga el celular; envío parcial cuenta como enviado; error no corta el lote | `dispatchNotices.test.ts` | unit | PASS |
| 9 | El almacén llama a las funciones correctas y convierte filas a fechas | `supabaseNoticeStore.test.ts` | unit | PASS |
| 10 | Sin los tres secretos VAPID (o con subject inválido) no se envía nada; un error del envío no sale de la tarea en segundo plano | `edgeDispatch.test.ts` | unit | PASS (7) |

## Validación

- `npx vitest --run tests/unit/server`: 7 archivos, 80 pruebas PASS.
- `npm run validate`: 82 archivos, 1539 pruebas PASS; lint sin errores.
- `npm run test:db`: 13 archivos PASS.
- `npm run build:functions`: `bookings` 277 KB, sin imports `node:`.
- `npm run build`: OK.

## Pendiente y supuestos

- No se probó un envío real a un celular: requiere los secretos VAPID que pone Ricardo (`docs/avisos-push.md`, paso 5).
- Lo que cambia el entrenador no avisa a nadie todavía (hito 3). El correo de respaldo es el hito 4.
