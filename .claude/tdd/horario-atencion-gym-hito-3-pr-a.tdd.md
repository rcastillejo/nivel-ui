# TDD: Horario de atención, hito 3, PR A (base y dominio)

**Source plan**: `.claude/plans/horario-atencion-gym-hito-3.plan.md` (tareas 1 a 3)
**PRD**: `.claude/prds/horario-atencion-gym.prd.md` (hito 3)

Supuestos confirmados por Ricardo ("Avanza con supuestos"): la hora de cierre es el último inicio, las horas van cada 30 minutos y el domingo se puede abrir. El permiso de administrador es una tabla `gym_admins` aparte del rol (pregunta abierta del PRD); dar el permiso a Diego y JP es un paso manual documentado en el PR B.

## User journeys
- Como administrador del gimnasio, quiero guardar un horario semanal nuevo que rija desde una fecha (hoy o futura), para cambiar la atención sin borrar el horario que rige ahora.
- Como administrador, quiero saber antes de guardar cuántas reservas confirmadas quedan fuera del horario nuevo, para avisar a esos clientes.
- Como administrador, quiero ver quién cambió el horario y cuándo.
- Como cliente, quiero que cada fecha del calendario use el horario que rige ese día.
- Como entrenador, quiero que mi disponibilidad de las próximas semanas no quede abierta en horas que un horario futuro cierra.
- Como gimnasio, quiero que solo un administrador pueda cambiar el horario, aunque se llame a la base sin pasar por la app.

## Task report
| Plan task | Summary | Validation | RED | GREEN |
|---|---|---|---|---|
| 1 Base de datos | Migración `20261222000000_gym_business_hours_admin.sql`: `effective_from` en `gym_business_hours` (clave `effective_from, weekday`), `gym_business_hours_on(fecha)`, tablas cerradas `gym_admins` e historial `gym_business_hours_changes`, funciones `is_gym_admin`, `save_gym_business_hours` (P0001 `business_hours:not_admin`, `past_date`, `invalid`), `count_bookings_outside_business_hours`, `list_gym_business_hours_changes`; el trigger de disponibilidad usa el horario de la fecha | `bash scripts/test-db.sh` (`gym_business_hours_admin.test.sql`) | `ERROR: column "effective_from" does not exist` | 10/10 archivos SQL PASS |
| 2 Dominio | Tipos `BusinessHoursVersion`/`BusinessHoursSchedule`/`BusinessHoursChange`, `BusinessHoursSaveError`; `scheduleFrom`, `hoursOn`, `weeklyHoursProblem`, `normalizeWeeklyHours`; repositorio con `getSchedule`, `isAdmin`, `countBookingsOutside`, `save`, `listChanges` (Supabase y localStorage); nuevo `BusinessHoursModel` | `businessHours.test.ts`, `SupabaseDataService.test.ts`, `localStorageBusinessHours.test.ts`, `BusinessHoursModel.test.ts` | fallaban: funciones y métodos inexistentes | PASS |
| 3 Uso por fecha | `BookingModel` y los view models de reserva y reprogramación juzgan cada fecha con `hoursOn`; `TrainerModel` valida con el horario de hoy en Lima y `saveSchedule` del repositorio deja no disponibles las horas que un horario futuro cierra | `BookingModel.test.ts`, `BookingViewModel.test.ts`, `RescheduleViewModel.test.ts`, `TrainerModel.test.ts`, `ProgramModel.test.ts`, `SupabaseDataService.test.ts` | fallaban | PASS |

RED (antes de implementar): `npx vitest run` → `Tests 208 failed | 1176 passed (1384)` en 8 archivos, todos por funciones, métodos o módulos inexistentes; más `ERROR: column "effective_from" does not exist` en `gym_business_hours_admin.test.sql`.
GREEN: `npx vitest run` → `Test Files 65 passed (65)`, `Tests 1395 passed (1395)`; `npx tsc --noEmit` limpio; `npm run validate` sin errores (8 avisos previos de eslint); `bash scripts/test-db.sh` → 10/10 PASS; `npm run build:functions` genera `bookings`.

Durante GREEN se corrigió la propia prueba SQL: el trigger de `auth.users` ya crea el perfil (la ayuda pasa a upsert), el historial no es legible para `authenticated` (se cuenta con una ayuda de prueba con permisos de dueño) y las reservas de prueba necesitan `starts_at`.

El commit de checkpoint en rojo no es posible: el hook precommit corre `npm run validate`. La evidencia de rojo queda aquí.

## Test specification
| # | What is guaranteed | Test | Type | Result |
|---|---|---|---|---|
| 1 | Sin cambios, el horario inicial rige desde 2000-01-01 y no hay historial | `gym_business_hours_admin.test.sql` | db | PASS |
| 2 | `gym_admins` y el historial no se leen ni escriben directo; las funciones internas no se pueden llamar | `gym_business_hours_admin.test.sql` | db | PASS |
| 3 | Quien no es administrador no guarda ni ve el historial (`business_hours:not_admin`) | `gym_business_hours_admin.test.sql` | db | PASS |
| 4 | El administrador guarda un horario que rige desde una fecha; el día anterior sigue el horario viejo; guardar de nuevo la misma fecha la reemplaza; el historial guarda quién y cuándo | `gym_business_hours_admin.test.sql` | db | PASS |
| 5 | Fechas pasadas, días faltantes o repetidos, apertura después del último inicio, horas que no van cada 30 minutos y formatos raros se rechazan sin guardar nada | `gym_business_hours_admin.test.sql` | db | PASS |
| 6 | El conteo de reservas fuera solo cuenta confirmadas desde la fecha, no guarda ni cancela nada | `gym_business_hours_admin.test.sql` | db | PASS |
| 7 | La disponibilidad del entrenador se juzga con el horario de su fecha | `gym_business_hours_admin.test.sql` | db | PASS |
| 8 | `hoursOn` toma la última versión que rige en la fecha, aunque vengan desordenadas | `businessHours.test.ts` | unit | PASS |
| 9 | `weeklyHoursProblem` devuelve un mensaje en español por día ("Miércoles: la apertura debe ser antes o igual al último inicio") | `businessHours.test.ts` | unit | PASS |
| 10 | Los errores de la base se traducen a mensajes en español por motivo | `SupabaseDataService.test.ts` | unit | PASS |
| 11 | Guardar la disponibilidad deja no disponible un sábado que un horario futuro cierra | `SupabaseDataService.test.ts` | unit | PASS |
| 12 | El modelo valida fecha (hoy en Lima o futura) y semana antes de llamar a la base, y normaliza los días cerrados | `BusinessHoursModel.test.ts` | unit | PASS |
| 13 | Cliente y reprogramación usan el horario vigente en cada fecha | `BookingModel.test.ts`, `BookingViewModel.test.ts`, `RescheduleViewModel.test.ts` | unit | PASS |
| 14 | Sin conexión a Supabase (localStorage) nadie es administrador y guardar se rechaza | `localStorageBusinessHours.test.ts` | unit | PASS |

## Coverage and known gaps
- La pantalla del administrador, la guía y el E2E van en el PR B (tareas 4 y 5).
- La grilla del entrenador usa el horario de hoy: un domingo que abre en el futuro no se puede marcar hasta que rige. Queda escrito en la guía del PR B.
