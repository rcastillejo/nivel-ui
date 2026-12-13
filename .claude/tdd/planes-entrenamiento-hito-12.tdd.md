# TDD: hito 12 de planes, exigir plan para reservar desde la app (PR A: base, dominio y función; PR B: interruptor)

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

## PR B: interruptor en la pantalla del administrador (tarea 4)

### Recorridos
- Como administrador, abro "Ajustes de reservas", veo si se exige plan y lo enciendo o apago tras confirmar.
- Como entrenador sin permiso, no veo esa pestaña.
- Como cliente sin plan, con el ajuste encendido, no puedo reservar y veo por qué.

### RED
- `npx vitest run` (4 archivos): 3 archivos no compilan porque `GymSettingsModel`, `GymSettingsViewModel` y
  `GymSettingsPanel` no existen; en `TrainerDashboard.test.tsx` falla "el administrador abre los ajustes de reservas"
  (no hay botón "Ajustes de reservas"). El hook de precommit impide guardar un commit en rojo, así que la evidencia queda aquí.

### GREEN
- `npx vitest run` (4 archivos): 25/25.

### Garantías
| # | Qué se garantiza | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 9 | El modelo lee y guarda el ajuste y deja pasar el rechazo de la base | `GymSettingsModel.test.ts` | unidad | PASS |
| 10 | Siempre se confirma antes de guardar; cancelar no cambia nada | `GymSettingsViewModel.test.ts` | unidad | PASS |
| 11 | Si no se pudo leer el ajuste, no se supone un valor ni se ofrece cambiarlo | ídem | unidad | PASS |
| 12 | Si la base rechaza el cambio, se muestra el motivo y el valor no cambia | ídem | unidad | PASS |
| 13 | El panel muestra el estado, avisa a quién afecta antes de encender y evita doble envío | `GymSettingsPanel.test.tsx` | componente | PASS |
| 14 | Solo el administrador ve la pestaña "Ajustes de reservas" | `TrainerDashboard.test.tsx` | componente | PASS |
| 15 | De punta a punta: el administrador lo enciende, queda guardado, un cliente sin plan no reserva, y se apaga | `e2e-supabase/exigir-plan.spec.ts` | E2E (CI) | ver CI del PR |

### Bug encontrado por la prueba de punta a punta
La primera corrida en CI del PR #276 falló en la garantía 15: el cliente recibió "El horario seleccionado no está
disponible" en vez del aviso de plan. Causa: al elegir una hora, `TimeSelectionView` pasaba el nombre del entrenador y
`BookingView` / `RescheduleDialog` lo buscaban por nombre. En la prueba hay dos entrenadores llamados igual, así que la
reserva se mandó al entrenador sin horario. En el gym real pasaría lo mismo con dos entrenadores del mismo nombre.

- RED: `npx vitest run tests/unit/components/TimeSelectionView.test.tsx`: 3 fallas (se esperaba el id `t1`/`t2`,
  llegaba "Entrenador Diego"; con nombres repetidos se resaltaba la hora del otro entrenador).
- GREEN: el componente pasa y resalta por `trainer.id` (`selectedTrainerId`); el nombre queda solo para la confirmación.
  `npx vitest run tests/unit/components`: 234/234. `npm run validate`: 1468/1468.

| # | Qué se garantiza | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 16 | Elegir una hora reserva con el entrenador correcto aunque dos se llamen igual | `TimeSelectionView.test.tsx` | componente | PASS |
| 17 | Solo se resalta la hora del entrenador elegido (por id) | ídem | componente | PASS |

## Pendiente
- `scripts/staging-preparar.sh` todavía pide y carga `BOOKINGS_REQUIRE_PLAN`, que la función ya no lee.
