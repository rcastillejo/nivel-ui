# TDD: Avisos de reservas, hito 3 (aviso push al cliente cuando el gym cancela)

**Plan**: `.claude/plans/avisos-reservas-hito-3.plan.md`
**PRD**: `.claude/prds/avisos-reservas.prd.md`

## Recorridos

- Como cliente, quiero un aviso en el celular cuando el entrenador me cancela una cita, para no ir al gym en vano.
- Como cliente con un plan congelado, quiero un solo aviso con las citas que se cancelaron, no uno por cita.
- Como entrenador, quiero que cancelar o congelar no espere al envío ni falle por un aviso.

## RED

- `npm run test:db`: `client_notices.test.sql` falló con `function public.pending_client_notices(integer) does not exist`; las otras pruebas SQL pasaron. Commit `2c1d383`.
- `npx vitest --run tests/unit/server`: `clientNotice.test.ts` falló con `Failed to resolve import "@/server/notifications/clientNotice"`; los casos nuevos de `dispatchNotices` y `supabaseNoticeStore` con `... is not a function`.
- `npx vitest --run tests/unit/server tests/unit/ci`: `noticesHandler.test.ts` falló con import sin resolver; `noticesFunction.test.ts`, 3 fallas (sin entrada en el build, en `config.toml` ni en los workflows).
- `npx vitest --run tests/unit/core`: `EdgeFunctionNoticeTrigger.test.ts` falló con import sin resolver; 2 pruebas de vista-modelo con `expected "spy" to be called 1 times, but got 0 times`.

El gancho pre-commit corre toda la validación, así que las pruebas TypeScript en RED no se pudieron guardar en un commit aparte; la evidencia RED queda aquí y en el mensaje de cada commit GREEN.

## GREEN

| # | Qué queda garantizado | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 1 | Pendientes del cliente: solo cancelaciones de menos de 2 horas que no hizo el propio cliente, sin aviso push ya reservado; primer nombre del entrenador desde `trainers` | `supabase/tests/client_notices.test.sql` | SQL | PASS |
| 2 | Solo `service_role` puede llamar `pending_client_notices` | idem (permisos) | SQL | PASS |
| 3 | Texto: una cita da "Cita cancelada" con fecha, hora de Lima y zona; varias dan un solo aviso con la cantidad y la primera; varios entrenadores dicen "El gym"; abre `/client/citas` | `tests/unit/server/notifications/clientNotice.test.ts` | unit | PASS (6) |
| 4 | Despacho al cliente: agrupa por cliente, reserva cada aviso una vez, un envío por cliente, cierra cada aviso con el mismo resultado, nunca lanza; 404/410 apaga el celular | `dispatchNotices.test.ts` | unit | PASS (18) |
| 5 | `dispatchAllNotices` envía entrenadores y clientes; un fallo de uno no corta al otro | idem | unit | PASS |
| 6 | El almacén llama `pending_client_notices` y convierte filas a fechas | `supabaseNoticeStore.test.ts` | unit | PASS (7) |
| 7 | La función `notices`: solo POST con sesión válida; 401 sin sesión o con sesión inválida; 500 si falla la verificación; 202 y envío en segundo plano | `tests/unit/server/noticesHandler.test.ts` | unit | PASS (6) |
| 8 | `notices` está en el build, en `config.toml` con `verify_jwt` y en los workflows de producción y staging | `tests/unit/ci/noticesFunction.test.ts` | unit | PASS (3) |
| 9 | El navegador pide el envío sin esperar y nunca lanza (error, rechazo o excepción inmediata); en modo local no hace nada | `tests/unit/core/services/EdgeFunctionNoticeTrigger.test.ts` | unit | PASS (5) |
| 10 | Cancelar una cita como entrenador pide el envío; si falla, no | `tests/unit/core/view-models/TrainerViewModel.test.ts` | unit | PASS |
| 11 | Congelar pide el envío solo si canceló citas; si falla o no canceló ninguna, no | `tests/unit/core/view-models/ProgramViewModel.test.ts` | unit | PASS |

## Validación completa

- `npm run validate` (con main integrado, que trae la corrección de rol #282): 1602 pruebas pasan, `tsc` limpio, eslint 0 errores (8 avisos previos).
- `TEST_DATABASE_URL=postgresql://postgres@localhost:5432/postgres npm run test:db`: 15 archivos SQL PASS, incluido `client_notices.test.sql`.
- `npm run build:functions`: `bookings` y `notices` (210 KB) sin imports `node:`.

## Huecos conocidos

- No probado en un celular real: requiere las claves VAPID de Ricardo.
- La migración se renumeró a `20261229000000` porque `20261228000000` es la corrección de rol, que se integró antes.
- Si la llamada del navegador a `notices` falla, el aviso espera a la siguiente acción y se descarta pasadas 2 horas (la misma ventana de 2 horas del hito 2).

## Evidencia para el squash

RED/GREEN arriba; commits `2c1d383` (RED SQL), `d6fe12c`, `a43e611`, `c1f926f`, `cb181c1` (GREEN por tarea).
