# TDD: Horario de atención, hito 2 (calendario y disponibilidad)

**Source plan**: `.claude/plans/horario-atencion-gym-hito-2.plan.md`
**PRD**: `.claude/prds/horario-atencion-gym.prd.md` (hito 2)

Supuestos confirmados por Ricardo ("Avanza con supuestos"): la hora de cierre es el último inicio de sesión (20:00 se ofrece), las horas van cada 30 minutos y el domingo se puede abrir.

## User journeys
- Como cliente, quiero que el calendario no me deje elegir un día en que el gimnasio está cerrado.
- Como cliente, quiero que solo se me ofrezcan horas dentro del horario de atención, aunque el entrenador tenga marcadas horas antiguas fuera de él.
- Como entrenador, quiero que mi grilla de disponibilidad muestre solo los días abiertos y las horas de atención, cada 30 minutos.
- Como gimnasio, quiero que la base rechace una hora disponible fuera del horario aunque se escriba sin pasar por la app.

## Task report
| Plan task | Summary | Validation | RED | GREEN |
|---|---|---|---|---|
| 1 Reglas del horario | `isOpenDay`, `businessDaySlots` (cada 30 min, apertura y último inicio incluidos) y `trainerDayWeekday` (semana del entrenador lunes=0 … domingo=6) | `businessHours.test.ts` | fallaba: funciones inexistentes | PASS |
| 2 Horas ofrecidas | `BookingModel.listOpenSlots` filtra las horas del entrenador (o las de respaldo) con el horario; `getBusinessHours()` | `BookingModel.test.ts` | 6 pruebas fallaban | PASS |
| 3 Calendario del cliente | `BookingViewModel` y `RescheduleViewModel` cargan el horario una vez y exponen `isDateOpen`; `CalendarStep` recibe `isDateOpen` como `filterDate`; si el horario no carga se muestra el error y el servidor sigue rechazando | `BookingViewModel.test.ts`, `RescheduleViewModel.test.ts`, `CalendarStep.test.tsx` | fallaban | PASS |
| 4 Disponibilidad del entrenador | Mapper con semana de 7 días; `TrainerModel.saveSchedule` valida contra el horario ("El Sábado a las 13:30 está fuera del horario de atención del gimnasio") y `generateDefaultSchedule` sale del horario; `TrainerViewModel.businessHours`; grilla de `TrainerSchedule` construida del horario (columnas de días abiertos, botones "Día HH:mm" con aria-pressed, texto de carga); trigger `trainer_schedules_within_business_hours` (P0001 `outside_business_hours`, HINT con fecha y hora) y traducción del error en `SupabaseDataService.saveSchedule` | `TrainerScheduleMapper.test.ts`, `TrainerModel.test.ts`, `TrainerViewModel.test.ts`, `TrainerSchedule.test.tsx`, `TrainerFlow.integration.test.ts`, `SupabaseDataService.test.ts`, `trainer_schedules_business_hours.test.sql` | fallaban; `FAIL trainer_schedules_business_hours.test.sql` ("se esperaba el rechazo fuera de horario, no falló") | PASS |
| 5 E2E | `e2e-supabase/horario-atencion.spec.ts`: el próximo domingo de Lima sale deshabilitado en el calendario del cliente y el siguiente día hábil no; la grilla del entrenador no tiene Domingo, Lunes 20:30 ni Sábado 13:30 | job E2E (Supabase local) en CI | escrito junto con la implementación (no se puede correr Supabase local en esta máquina) | ver CI del PR |

RED (antes de implementar): `Test Files 11 failed`, `Tests 41 failed | 1313 passed (1354)`, más `FAIL trainer_schedules_business_hours.test.sql`.
GREEN: `npx vitest run` → `Test Files 64 passed (64)`, `Tests 1354 passed (1354)`; `npm run validate` sin errores (8 avisos previos de eslint); `bash scripts/test-db.sh` → todas las pruebas SQL PASS; `npm run build:functions` genera `bookings`.

El commit de checkpoint en rojo no es posible: el hook precommit corre `npm run validate`. La evidencia de rojo queda aquí.

## Test specification
| # | What is guaranteed | Test | Type | Result |
|---|---|---|---|---|
| 1 | Lunes da 29 horas (06:00–20:00 cada 30 min), sábado 15 (06:00–13:00), un día cerrado ninguna | `businessHours.test.ts` | unit | PASS |
| 2 | El cliente solo ve horas del entrenador dentro del horario; un domingo cerrado no ofrece nada; un domingo abierto sí | `BookingModel.test.ts` | unit | PASS |
| 3 | El calendario deshabilita los días cerrados y no deja elegirlos; sin horario cargado no bloquea nada | `CalendarStep.test.tsx`, `BookingViewModel.test.ts`, `RescheduleViewModel.test.ts` | unit | PASS |
| 4 | La semana del entrenador tiene 7 días y el domingo se guarda en su fecha | `TrainerScheduleMapper.test.ts` | unit | PASS |
| 5 | Guardar una hora disponible fuera del horario se rechaza con un mensaje en español y no se guarda nada; las horas no disponibles fuera del horario se permiten | `TrainerModel.test.ts` | unit | PASS |
| 6 | La grilla del entrenador muestra solo días abiertos y horas de atención, y guarda los 7 días | `TrainerSchedule.test.tsx` | component | PASS |
| 7 | La base rechaza una hora disponible fuera del horario (insertar, actualizar a disponible, upsert), también para el entrenador autenticado; permite un domingo abierto | `trainer_schedules_business_hours.test.sql` | db | PASS |
| 8 | El rechazo de la base se muestra como "Hay horas marcadas fuera del horario de atención del gimnasio. Vuelve a cargar la página y guarda de nuevo." | `SupabaseDataService.test.ts` | unit | PASS |
| 9 | En el navegador el domingo no se puede elegir y la grilla no muestra horas fuera de atención | `horario-atencion.spec.ts` | e2e | CI |

## Coverage and known gaps
- Las horas disponibles guardadas antes fuera del horario quedan en la base sin cambios, pero ya no se ofrecen.
- La grilla del entrenador pasa de horas enteras a medias horas; las horas antiguas en punto siguen marcadas.
- `TrainerViewModel.selectedDayIndex` sigue sin vista para el domingo (solo lo usa la vista del día de hoy).
