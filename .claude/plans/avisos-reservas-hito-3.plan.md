# Plan: Avisos de reservas, hito 3: aviso al cliente por citas canceladas por el gym

**Source PRD**: `.claude/prds/avisos-reservas.prd.md`
**Selected Milestone**: 3. Aviso al cliente por citas canceladas por el gym
**Complexity**: Medium

## Summary
Cuando el entrenador cancela una cita desde su pestaña o congela un plan (que cancela en bloque las citas del periodo, también las del acompañante de un plan dúo), cada cliente afectado recibe un push con sus propias citas canceladas, nunca quien hizo el cambio. El registro de cambios del hito 2 ya guarda estas cancelaciones con el entrenador como actor; falta una consulta de avisos pendientes para el cliente y una forma de enviarlos, porque estos caminos no pasan por la función `bookings`: el navegador del entrenador llama, después de cancelar o congelar, a una función nueva `notices` que envía en segundo plano todos los avisos pendientes (de entrenador y de cliente). Varias cancelaciones del mismo cliente en un mismo envío salen como un solo push.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `src/server/bookingsHandler.ts:160` | Lógica del servidor como función pura con dependencias inyectadas; el punto de entrada Deno solo arma las dependencias |
| Naming | `scripts/build-edge-functions.mjs:7` | Cada función en la lista `functions`, empaquetada a `supabase/functions/<nombre>/index.js` |
| Naming | `src/server/notifications/trainerNotice.ts` | Texto del aviso en español, fecha y hora de Lima con `formatLimaDateTime`, nombre corto con máximo y respaldo |
| Errors | `src/server/notifications/edgeDispatch.ts` | `runAfterResponse` nunca lanza; sin claves VAPID no se envía nada |
| Errors | `src/core/services/EdgeFunctionBookingCommands.ts` | Llamada a la función con `client.functions.invoke` |
| Data access | `supabase/migrations/20261227000000_booking_events.sql` | Funciones `SECURITY DEFINER` con `SET search_path = pg_catalog, public`, `EXECUTE` solo para `service_role`; pendientes sin fila previa en `notification_log` y de menos de 2 horas |
| Data access | `src/core/providers/ViewModelProvider.tsx:63` | Con Supabase se usa la implementación de servidor; en modo local, una implementación del navegador (aquí, una que no hace nada) |
| Logging | `src/server/edge/bookings.ts` | `console.warn` solo con el mensaje, nunca claves ni suscripciones |
| Tests | `supabase/tests/booking_events.test.sql` | Prueba SQL con helpers del esquema `te`, corrida por `npm run test:db` |
| Tests | `tests/unit/server/notifications/dispatchNotices.test.ts` | Vitest con dobles a mano del almacén y del envío |
| Tests | `tests/unit/core/view-models/TrainerViewModel.test.ts` | Vista-modelo con modelos de prueba |

## Files to Change
| File | Action | Why |
|---|---|---|
| `supabase/migrations/20261228000000_client_notices.sql` | CREATE | `pending_client_notices(p_limit)` solo para `service_role`: cancelaciones de menos de 2 horas hechas por alguien distinto del cliente, sin aviso push previo para ese cliente; devuelve el cliente como destinatario y el primer nombre del entrenador de la cita (de `trainers`, no del perfil). Usar el siguiente número libre en main al crearla |
| `supabase/tests/client_notices.test.sql` | CREATE | Cancelación del entrenador y congelamiento (incluido el acompañante dúo) generan aviso al cliente; la del propio cliente no; reservas y cambios no; avisos viejos o ya reservados no; nombre del entrenador; permisos |
| `src/server/notifications/types.ts` | UPDATE | Tipo del aviso al cliente y método `pendingClientNotices` en `NoticeStore` |
| `src/server/notifications/clientNotice.ts` | CREATE | Texto: "Cita cancelada" / "{Entrenador} canceló tu cita del {fecha} {zona}."; varias: "Citas canceladas" / "{Entrenador} canceló {n} de tus citas, la primera el {fecha}."; sin nombre o con entrenadores distintos, "El gym"; url `/client/citas` |
| `src/server/notifications/dispatchNotices.ts` | UPDATE | `dispatchClientNotices` agrupa por cliente, reserva cada cambio, envía un push por cliente y cierra cada cambio con el resultado; `dispatchAllNotices` corre entrenador y cliente |
| `src/server/notifications/supabaseNoticeStore.ts` | UPDATE | `pendingClientNotices` con la función nueva |
| `src/server/noticesHandler.ts` | CREATE | Solo POST; 401 sin sesión válida; 202 con cualquier cuenta con rol conocido; arranca el envío sin esperarlo |
| `src/server/edge/notices.ts` | CREATE | Punto de entrada Deno de la función `notices`, con CORS como `bookings` |
| `src/server/edge/bookings.ts` | UPDATE | Tras un 2xx usa `dispatchAllNotices` |
| `scripts/build-edge-functions.mjs`, `supabase/config.toml`, `.github/workflows/supabase-functions-deploy.yml` | UPDATE | Empaquetar, declarar (`verify_jwt = true`) y desplegar `notices` |
| `src/core/repositories/index.ts` | UPDATE | Interfaz `INoticeTrigger { flush(): void }` |
| `src/core/services/EdgeFunctionNoticeTrigger.ts` | CREATE | Llama a `notices` sin esperar ni mostrar errores; `NoopNoticeTrigger` para modo local |
| `src/core/view-models/TrainerViewModel.ts`, `ProgramViewModel.ts` | UPDATE | Disparador opcional: tras cancelar una cita, o congelar con al menos una cita cancelada, llama `flush()`; un fallo nunca cambia el resultado |
| `src/core/providers/ViewModelProvider.tsx` | UPDATE | Inyectar el disparador según el modo |
| `docs/avisos-push.md` | UPDATE | Qué avisa el hito 3 y que la función `notices` usa los mismos secretos |
| Pruebas unitarias nuevas | CREATE | `clientNotice`, `dispatchNotices` (cliente), `supabaseNoticeStore`, `noticesHandler`, `EdgeFunctionNoticeTrigger`, vista-modelos, empaquetado de `notices` |

## Tasks
### Task 1: Avisos pendientes para el cliente en la base
- **Action**: Escribir primero `client_notices.test.sql` (falla) y luego la migración. Solo `kind = 'cancelled'` con `actor_id IS DISTINCT FROM client_id` (el entrenador desde su sesión o el congelamiento); el actor nunca es el cliente, así que nunca se avisa a quien hizo el cambio. Cada cita del dúo tiene su propio cliente, así que cada uno recibe solo las suyas.
- **Mirror**: `20261227000000_booking_events.sql` y su prueba.
- **Validate**: `TEST_DATABASE_URL=postgresql://postgres@localhost:5432/postgres npm run test:db`

### Task 2: Texto y despacho del aviso al cliente
- **Action**: Pruebas primero de `clientNotice` y del despacho del cliente: un cliente con 3 cancelaciones recibe un solo push y las 3 quedan cerradas con el mismo resultado; un cambio que otro proceso ya reservó no se reenvía; sin celulares queda `sin_celulares`; 404/410 apaga el celular. Luego el código.
- **Mirror**: `trainerNotice.ts`, `dispatchNotices.ts`.
- **Validate**: `npx vitest --run tests/unit/server`

### Task 3: Función `notices`
- **Action**: Pruebas primero de `noticesHandler` (405, 401, 202 y que corre el envío) y de que `build:functions` empaqueta `notices`. Luego el handler, el punto de entrada, la configuración y el paso de despliegue. `bookings` pasa a usar `dispatchAllNotices`.
- **Mirror**: `bookingsHandler.ts`, `edge/bookings.ts`.
- **Validate**: `npx vitest --run tests/unit/server && npm run build:functions`

### Task 4: El navegador del entrenador pide el envío
- **Action**: Pruebas primero de `EdgeFunctionNoticeTrigger` (llama a `notices`, nunca lanza) y de las vista-modelos (llaman `flush` tras cancelar o congelar con citas canceladas; no lo llaman si falla o si no se canceló ninguna cita). Luego el código y la inyección en el proveedor.
- **Mirror**: `EdgeFunctionBookingCommands.ts`, `ViewModelProvider.tsx`.
- **Validate**: `npx vitest --run tests/unit/core`

### Task 5: Guía, validación completa e informe TDD
- **Action**: Actualizar `docs/avisos-push.md`; correr toda la validación; informe `.claude/tdd/avisos-reservas-hito-3.tdd.md`.
- **Validate**: ver abajo.

## Validation
```bash
TEST_DATABASE_URL=postgresql://postgres@localhost:5432/postgres npm run test:db
npm run validate
npm run build:functions
npm run build
```

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| El entrenador cierra la app antes de que salga la llamada a `notices` | Baja | Medio | El siguiente envío (cualquier reserva o cancelación en las 2 horas) recoge los pendientes |
| Cualquier cuenta puede llamar a `notices` | Media | Bajo | Solo envía lo pendiente, una vez por cambio y persona; no recibe datos |
| Congelar un plan genera muchos avisos al mismo cliente | Alta | Medio | Un solo push por cliente en cada envío |
| Cancelaciones hechas desde el panel de Supabase (sin sesión) se registran como del cliente y avisan al entrenador, no al cliente | Baja | Bajo | Se documenta; el panel no es un camino de uso normal |
| Choque de número de migración con otro hilo | Media | Medio | Revisar main justo antes de crear la migración; la prueba de versiones duplicadas lo detecta |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
