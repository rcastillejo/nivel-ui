# Plan: Horario de atención — hito 2 (calendario y disponibilidad según el horario)

**Source PRD**: .claude/prds/horario-atencion-gym.prd.md
**Selected Milestone**: 2 — Calendario y disponibilidad según el horario
**Complexity**: Large

## Summary
El calendario del cliente (reservar y mover una cita) deja de ofrecer los días cerrados y solo muestra horas dentro del horario de atención guardado en `gym_business_hours` (hito 1); la disponibilidad ya marcada fuera de horario deja de ofrecerse. La pantalla de disponibilidad del entrenador muestra los días abiertos del horario (también el domingo si se abre) con horas cada 30 minutos entre la apertura y el último inicio, y la base rechaza disponibilidad marcada fuera de horario aunque se escriba sin pasar por la pantalla.

Supuestos confirmados por Ricardo ("Avanza con supuestos", 2026-12-13): la hora de cierre es el último inicio, las horas van cada 30 minutos y cualquier día puede abrirse. Con el horario cargado, el cliente sigue viendo los mismos días; el entrenador ve medias horas además de las horas en punto.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `src/core/utils/businessHours.ts` | Reglas puras del horario junto a `businessHoursCheck`; día de la semana desde la fecha escrita |
| Naming | `src/core/mappers/TrainerScheduleMapper.ts:9` | Semana del entrenador por índice de día (`DAY_NAMES`), filas por fecha en la base |
| Errors | `src/core/services/SupabaseDataService.ts:44` | `toBookingError` traduce P0001 con prefijo a un error de dominio con mensaje en español |
| Errors | `src/core/view-models/BookingViewModel.ts:71` | El view model guarda `error` con el mensaje y la vista lo muestra |
| Data access | `src/core/models/BookingModel.ts:241` | `listOpenSlots` arma las horas que se ofrecen al cliente; se usa al reservar y al mover |
| Data access | `supabase/migrations/20260905000000_programs_client_consume_session.sql:59` | Trigger de guarda sobre una tabla que la app escribe directo |
| Tests | `tests/unit/components/CalendarStep.test.tsx`, `tests/unit/core/mappers/TrainerScheduleMapper.test.ts` | Vitest + Testing Library; pruebas SQL en `supabase/tests`; e2e en `e2e-supabase` |

## Files to Change
| File | Action | Why |
|---|---|---|
| `src/core/utils/businessHours.ts` | UPDATE | `isDayOpen(hours, date)` y `slotsForWeekday(hours, weekday)` (cada 30 min, apertura a último inicio) |
| `src/core/models/BookingModel.ts` | UPDATE | `listOpenSlots` solo ofrece horas dentro del horario, también el domingo si abre; `getBusinessHours()` para los view models |
| `src/core/view-models/BookingViewModel.ts`, `RescheduleViewModel.ts` | UPDATE | Cargar el horario y exponer `isDateOpen(date)`; error visible si no se puede leer |
| `src/components/CalendarStep.tsx` | UPDATE | Prop `isDateOpen` (`filterDate` de react-datepicker) para no dejar elegir días cerrados |
| `src/components/BookingView.tsx`, `client/RescheduleDialog.tsx` | UPDATE | Pasar `isDateOpen` al calendario |
| `src/core/mappers/TrainerScheduleMapper.ts` | UPDATE | Semana de 7 días (lunes a domingo, índice 0–6); las filas del domingo ya no se descartan |
| `src/core/models/TrainerModel.ts` | UPDATE | Validar que lo marcado esté dentro del horario (`TrainerValidationError`) |
| `src/core/view-models/TrainerViewModel.ts` | UPDATE | Cargar el horario de atención para armar la grilla |
| `src/components/trainer/TrainerSchedule.tsx` | UPDATE | Grilla desde el horario: días abiertos y horas cada 30 minutos |
| `src/core/services/SupabaseDataService.ts` | UPDATE | Traducir el rechazo de la base al guardar disponibilidad fuera de horario |
| `supabase/migrations/20261221000000_trainer_schedules_business_hours.sql` | CREATE | Trigger que rechaza `is_available = true` fuera del horario del día de la fecha |
| `supabase/tests/trainer_schedules_business_hours.test.sql` | CREATE | Dentro sí, fuera no, no disponible sí, domingo abierto sí |
| `e2e-supabase/planes-base.spec.ts` (o spec nuevo) | UPDATE | El calendario no deja elegir el próximo domingo |
| `tests/unit/...` | UPDATE/CREATE | Utilidades, modelo, view models, componentes y mapper |

## Tasks
### Task 1: Reglas del horario para días y horas
- **Action**: `isDayOpen` y `slotsForWeekday` en `businessHours.ts`.
- **Mirror**: `businessHoursCheck`.
- **Validate**: `npx vitest run tests/unit/core/utils/businessHours.test.ts`

### Task 2: Horas que se ofrecen al cliente
- **Action**: `listOpenSlots` filtra por el horario (lo ya marcado fuera de horario deja de ofrecerse) y usa el día de la semana de 0 a 6. `getBusinessHours()` en `BookingModel`.
- **Mirror**: `checkAvailability` del hito 1.
- **Validate**: `npx vitest run tests/unit/core/models/BookingModel.test.ts tests/integration`

### Task 3: Calendario del cliente
- **Action**: Los view models de reservar y mover cargan el horario y exponen `isDateOpen`; `CalendarStep` recibe `isDateOpen` y deshabilita los días cerrados. Si el horario no se puede leer, mensaje de error visible y el servidor sigue rechazando.
- **Mirror**: carga y `error` de `BookingViewModel`.
- **Validate**: `npx vitest run tests/unit/components tests/unit/core/view-models`

### Task 4: Disponibilidad del entrenador
- **Action**: Semana de 7 días en el mapper; `TrainerModel` valida contra el horario; la grilla de `TrainerSchedule` sale del horario (días abiertos, horas cada 30 minutos); trigger en la base y traducción del error al guardar.
- **Mirror**: `TrainerScheduleMapper`, `toBookingError`, trigger de `programs_client_consume_session`.
- **Validate**: `bash scripts/test-db.sh`, `npx vitest run tests/unit/core/mappers tests/unit/core/models/TrainerModel.test.ts tests/unit/components/trainer`

### Task 5: E2E
- **Action**: El calendario no deja elegir el próximo domingo (con el horario cargado).
- **Validate**: CI "E2E (Supabase local)".

## Validation
```bash
npm run validate
npm run build:functions
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres bash scripts/test-db.sh
# CI: Validate, Database tests, E2E (Supabase local)
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| Disponibilidad ya marcada fuera de horario deja de verse y el entrenador no entiende por qué | Baja | La grilla solo muestra horas de atención; con el horario cargado no hay horas marcadas fuera |
| El cambio a semana de 7 días rompe índices del lunes al sábado | Media | El índice 0–5 no cambia; el domingo se agrega como 6; pruebas del mapper y de `listOpenSlots` |
| El trigger rechaza un guardado completo por una fila vieja | Baja | Solo se validan filas con `is_available = true` que se escriben; la grilla solo manda horas dentro |
| El horario no carga en el navegador | Baja | Error visible en la vista; el servidor sigue rechazando fuera de horario |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
