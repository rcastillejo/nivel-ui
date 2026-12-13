# TDD: Horario de atención, hito 1 (una sola fuente, cumplida en el servidor)

**Source plan**: `.claude/plans/horario-atencion-gym-hito-1.plan.md`
**PRD**: `.claude/prds/horario-atencion-gym.prd.md` (hito 1)

## User journeys
- Como gimnasio, quiero que el horario de atención esté guardado en un solo lugar, con el horario actual cargado.
- Como gimnasio, quiero que nadie pueda reservar ni mover una cita a un día cerrado o a una hora fuera de atención, aunque el entrenador haya marcado esa hora como libre.
- Como cliente fuera de Lima, quiero que la hora de mi cita sea la del gimnasio y no la de mi teléfono.

## Task report
| Plan task | Summary | Validation | RED | GREEN |
|---|---|---|---|---|
| 1 Horario como dato | `DEFAULT_BUSINESS_HOURS`, `GYM_TIME_ZONE`, `businessHoursCheck` / `isWithinBusinessHours` (día de la semana tomado de la fecha escrita; apertura y último inicio incluidos) | `npx vitest run tests/unit/core/utils/businessHours.test.ts` | el archivo fallaba al no existir el módulo | PASS |
| 2 Tabla y repositorio | Migración `20261220000000_gym_business_hours.sql` (7 filas, CHECK de día, horas cada 30 min, día cerrado sin horas; RLS de lectura para authenticated; sin escritura de la app). `SupabaseBusinessHoursRepository` y repositorio local con el horario por defecto | `bash scripts/test-db.sh` con Postgres 16 local; `SupabaseDataService.test.ts`; `localStorageBusinessHours.test.ts` | `FAIL gym_business_hours.test.sql` (la tabla no existía); 4 pruebas de repositorio fallaban | `PASS gym_business_hours.test.sql` y el resto de pruebas SQL; PASS |
| 3 Cumplimiento | `BookingModel.checkAvailability` valida el horario antes que la disponibilidad del entrenador y lanza `BookingOutsideBusinessHoursError` (`closed_day` / `outside_hours`); `startsAt` en `America/Lima`; el handler responde 422 | `BookingModel.test.ts`, `BookingCommandsModel.test.ts`, `bookingsHandler.test.ts` | 7 pruebas fallaban | PASS |

RED de los seis archivos de prueba: `Test Files 6 failed (6); Tests 11 failed | 235 passed (246)`, más `FAIL gym_business_hours.test.sql` (relation "public.gym_business_hours" does not exist).
GREEN completo (`npm run validate`): `Test Files 63 passed (63)`, `Tests 1315 passed (1315)`, tsc sin errores, eslint 0 errores (8 avisos previos). `npm run build:functions` genera la función `bookings`.

El commit de checkpoint en rojo no es posible: el hook precommit corre `npm run validate`. La evidencia de rojo queda aquí.

## Test specification
| # | What is guaranteed | Test | Type | Result |
|---|---|---|---|---|
| 1 | El horario cargado es lunes a viernes 06:00–20:00, sábado 06:00–13:00 y domingo cerrado | `businessHours.test.ts`, `gym_business_hours.test.sql` | unit + db | PASS |
| 2 | 06:00 y el último inicio cuentan como dentro; 05:30, 20:30 y sábado 13:30, fuera | `businessHours.test.ts` | unit | PASS |
| 3 | El día de la semana no depende de la zona del servidor | `businessHours.test.ts` | unit | PASS |
| 4 | La base rechaza día fuera de 0–6, día abierto sin horas, apertura después del último inicio, horas que no son :00 o :30, día cerrado con horas y días repetidos; el domingo se puede abrir | `gym_business_hours.test.sql` | db | PASS |
| 5 | Usuarios autenticados leen los 7 días; anon no lee; nadie de la app inserta, cambia ni borra | `gym_business_hours.test.sql` | db | PASS |
| 6 | Si el horario no se puede leer o le faltan días, se avisa en vez de asumir uno | `SupabaseDataService.test.ts`, `BookingModel.test.ts` | unit | PASS |
| 7 | Reservar o mover a un día cerrado u hora fuera de horario falla sin guardar nada, aunque el entrenador tenga la hora libre | `BookingModel.test.ts` | unit | PASS |
| 8 | El inicio se calcula en hora de Lima aunque el cliente esté en otra zona; su zona se sigue guardando | `BookingCommandsModel.test.ts` | unit | PASS |
| 9 | La función responde 422 con "El gimnasio no atiende ese día" | `bookingsHandler.test.ts` | unit | PASS |

## Coverage and known gaps
- El calendario todavía no lee el horario (hito 2): un domingo se sigue ofreciendo, pero la función rechaza la reserva con un mensaje claro.
- Supuestos pendientes de Diego y JP: el horario real, que la hora de cierre sea el último inicio y las horas cada 30 minutos.
- Las reservas existentes no se tocan; solo se valida el destino al crear o mover.
- El e2e contra Supabase local corre en CI (lunes a sábado a las 10:00 y 11:00, dentro del horario).
