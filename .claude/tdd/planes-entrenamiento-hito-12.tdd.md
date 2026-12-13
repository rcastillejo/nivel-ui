# TDD: hito 12 de planes, exigir plan para reservar desde la app (PR A: base, dominio y función)

**Plan**: `.claude/plans/planes-entrenamiento-hito-12.plan.md` (tareas 1, 2 y 3; la tarea 4, el interruptor en la
pantalla del administrador, va en un PR aparte cuando esa pantalla esté en main).

## Recorridos
- Como administrador del gimnasio, quiero encender o apagar "exigir plan para reservar" sin tocar secretos del
  servidor, para que la regla rija en la siguiente reserva.
- Como entrenador o cliente, puedo saber si la regla está activa, pero no cambiarla.
- Como cliente, si la función no puede leer la regla, mi reserva falla en lugar de hacerse con una regla supuesta.

## RED
- `npm run test:db`: `gym_settings_require_plan.test.sql` falla con `relation "public.gym_settings_changes" does not exist`; el resto PASS.
- `npx vitest run` (3 archivos): 12 pruebas fallan (repositorio Supabase y local inexistentes, `requirePlan` como función no se consulta).

## GREEN
- `npm run test:db`: 12 archivos PASS, incluido `gym_settings_require_plan.test.sql` (6 casos).
- `npx vitest run` (3 archivos): 129/129.
- `npm run validate`: 66 archivos, 1408 pruebas, tsc limpio, eslint 0 errores (8 advertencias previas).

## Garantías
| # | Qué se garantiza | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 1 | El ajuste nace apagado, en una sola fila, sin historial | `gym_settings_require_plan.test.sql: nace apagado / una sola fila` | base | PASS |
| 2 | anon no lo lee ni lo cambia; nadie escribe las tablas directo; RLS activo | `… permisos` | base | PASS |
| 3 | Sin permiso de administrador o sin sesión no se cambia (`gym_settings:not_admin`) | `… no administrador / sin sesión` | base | PASS |
| 4 | El administrador lo enciende y apaga; queda quién y cada cambio en el historial; NULL se rechaza | `… el administrador cambia el ajuste` | base | PASS |
| 5 | La regla se consulta en cada reserva y reprogramación, no al arrancar | `BookingCommandsModel.test.ts: requirePlan from the gym settings` | unidad | PASS |
| 6 | Si la regla no se puede leer, no se reserva ni se reprograma | ídem, `does not book when the setting cannot be read` | unidad | PASS |
| 7 | El repositorio Supabase lee con `gym_require_plan`, solo `true` enciende, traduce `not_admin` y falla al no poder leer | `SupabaseDataService.test.ts: SupabaseGymSettingsRepository` | unidad | PASS |
| 8 | En modo demostración no se exige plan y nadie cambia el ajuste | `localStorageGymSettings.test.ts` | unidad | PASS |

## Pendiente
- Interruptor en la pantalla del administrador y prueba E2E (tarea 4).
- `scripts/staging-preparar.sh` todavía pide y carga `BOOKINGS_REQUIRE_PLAN`, que la función ya no lee.
