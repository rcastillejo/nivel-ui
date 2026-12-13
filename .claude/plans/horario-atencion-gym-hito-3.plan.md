# Plan: Horario editable por el administrador

**Source PRD**: `.claude/prds/horario-atencion-gym.prd.md`
**Selected Milestone**: 3 — Horario editable por el administrador
**Complexity**: Large

## Summary
Diego y JP, con un permiso de administrador del gimnasio aparte de los roles cliente y entrenador, ven y editan el horario semanal desde el panel del entrenador, eligiendo desde qué fecha rige. Cada cambio guarda quién lo hizo y cuándo; la reserva, el calendario, las horas ofrecidas y la disponibilidad del entrenador juzgan cada fecha con el horario vigente ese día. El permiso se cumple en la base: solo una función de la base escribe el horario y solo para administradores, y el permiso se otorga por SQL revisado, no desde la app.

Supuestos (Ricardo pidió avanzar con supuestos; quedan como preguntas abiertas del PRD para Diego y JP):
- El administrador es un permiso aparte (tabla `gym_admins`), que se da a cuentas existentes de Diego y JP; la pestaña aparece solo en el panel del entrenador.
- Un cambio rige desde la fecha que elige el administrador: hoy o una fecha futura, nunca pasada. Guardar otra vez la misma fecha reemplaza ese horario.
- Antes de guardar se muestra cuántas reservas confirmadas quedan fuera del nuevo horario; no se cancelan ni se mueven.
- La hora de cierre es el último inicio y las horas van cada 30 minutos (supuestos del hito 2).

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `supabase/migrations/20261219000000_programs_freeze_extension.sql:22` | Función SQL `verbo_objeto`, `SET search_path = ''`, `REVOKE ... FROM PUBLIC, anon` y `GRANT EXECUTE ... TO authenticated` |
| Errors | `supabase/migrations/20261219000000_programs_freeze_extension.sql:46` | `RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'prefijo:motivo'`, traducido a error de dominio en `SupabaseDataService.ts:471` (`freeze`) |
| Data access | `src/core/services/SupabaseDataService.ts:518` | `SupabaseBusinessHoursRepository`: lee filas, las pasa a dominio y avisa si faltan días |
| Domain rules | `src/core/utils/businessHours.ts` | Funciones puras sobre `WeeklyBusinessHours`, con fecha 'yyyy-MM-dd' en hora del gimnasio |
| View model | `src/core/view-models/ProgramViewModel.ts:62` | `makeAutoObservable`, `runInAction`, `error` en español, registrado en `ViewModelProvider.tsx` |
| UI | `src/app/trainer/page.tsx:47` | Pestañas del panel con `data-testid="tab-…"` |
| Tests | `supabase/tests/programs_freeze_extension.test.sql`, `tests/unit/core/models/BookingModel.test.ts`, `e2e-supabase/horario-atencion.spec.ts` | SQL por transacción con ROLLBACK; Vitest con mocks del dataService; Playwright con cuentas temporales |

## Files to Change
| File | Action | Why |
|---|---|---|
| `supabase/migrations/20261222000000_gym_business_hours_admin.sql` | CREATE | Columna `effective_from` y clave (effective_from, weekday); `gym_admins`, `is_gym_admin()`; `gym_business_hours_changes`; `gym_business_hours_on(date)`; trigger de disponibilidad por fecha; `save_gym_business_hours`, `count_bookings_outside_business_hours`, `list_gym_business_hours_changes` |
| `supabase/tests/gym_business_hours_admin.test.sql` | CREATE | Permiso, versiones por fecha, historial, conteo y trigger por fecha |
| `supabase/tests/gym_business_hours.test.sql` | UPDATE | Días repetidos ahora por fecha de vigencia |
| `src/core/types/index.ts` | UPDATE | `BusinessHoursSchedule`, `BusinessHoursChange` |
| `src/core/types/errors.ts` | UPDATE | `BusinessHoursSaveError` con motivos |
| `src/core/utils/businessHours.ts` | UPDATE | `hoursOn(schedule, date)`, opciones de horas para el editor, validación del borrador |
| `src/core/repositories/index.ts`, `localStorage.ts`, `src/core/services/SupabaseDataService.ts` | UPDATE | `getSchedule()`, `isAdmin()`, `countBookingsOutside()`, `save()`, `listChanges()`; `saveSchedule` del entrenador marca como no disponibles las horas que caen fuera del horario de su fecha |
| `src/core/models/BookingModel.ts`, `TrainerModel.ts` | UPDATE | Usan el horario vigente en cada fecha |
| `src/core/models/BusinessHoursModel.ts` | CREATE | Casos de uso del administrador |
| `src/core/view-models/BookingViewModel.ts`, `RescheduleViewModel.ts`, `TrainerViewModel.ts` | UPDATE | Guardan el calendario de horarios; `isDateOpen` por fecha |
| `src/core/view-models/BusinessHoursViewModel.ts` | CREATE | Borrador, fecha de vigencia, aviso de reservas fuera, guardar, historial |
| `src/core/providers/ViewModelProvider.tsx` | UPDATE | Registra el nuevo view model |
| `src/components/trainer/BusinessHoursEditor.tsx` | CREATE | Pantalla del horario del gimnasio |
| `src/app/trainer/page.tsx` | UPDATE | Pestaña "Horario del gimnasio" solo para administradores |
| `docs/horario-atencion.md` | CREATE | Cómo dar o quitar el permiso de administrador (SQL revisado) |
| `e2e-supabase/horario-admin.spec.ts`, `e2e-supabase/support/accounts.ts` | CREATE / UPDATE | El administrador cierra un día y el cliente ya no puede elegirlo; un entrenador sin permiso no ve la pestaña |

## Tasks
### Task 1: Horario con fecha de vigencia y permiso de administrador en la base
- **Action**: Migración: `effective_from DATE NOT NULL DEFAULT '2000-01-01'` y clave primaria (effective_from, weekday); `gym_admins(user_id)` sin escritura desde la app; `is_gym_admin()`; `gym_business_hours_on(date)`; el trigger de `trainer_schedules` usa el horario de `NEW.date`; `save_gym_business_hours(p_effective_from, p_days)` (solo administradores, fecha no pasada en Lima, 7 días válidos, reemplaza esa fecha y anota el cambio con quién y cuándo); `count_bookings_outside_business_hours` (reservas confirmadas desde esa fecha hasta el siguiente cambio); `list_gym_business_hours_changes` (con el nombre de quien cambió).
- **Mirror**: `programs_freeze_extension.sql` (errores `prefijo:motivo`, permisos de funciones).
- **Validate**: `bash scripts/test-db.sh`

### Task 2: El horario vigente en cada fecha
- **Action**: `hoursOn(schedule, date)`; el repositorio devuelve todas las versiones (`getSchedule`); reserva, horas ofrecidas, calendario y grilla del entrenador usan la versión de cada fecha; al guardar la disponibilidad, una hora fuera del horario de su fecha se guarda como no disponible en lugar de fallar.
- **Mirror**: `businessHours.ts`, `SupabaseBusinessHoursRepository`.
- **Validate**: `npx vitest run tests/unit/core`

### Task 3: Casos de uso del administrador
- **Action**: Repositorio (`isAdmin`, `countBookingsOutside`, `save`, `listChanges`) con errores traducidos (`business_hours:not_admin`, `business_hours:past_date`, `business_hours:invalid`); `BusinessHoursModel` valida el borrador (apertura ≤ último inicio, horas cada 30 minutos) antes de llamar a la base.
- **Mirror**: `freeze` en `SupabaseDataService.ts`, `ProgramModel`.
- **Validate**: `npx vitest run tests/unit/core/models/BusinessHoursModel.test.ts tests/unit/core/services/SupabaseDataService.test.ts`

### Task 4: Pantalla del horario del gimnasio
- **Action**: `BusinessHoursViewModel` y `BusinessHoursEditor`: siete días con "Abierto", apertura y último inicio; "Rige desde" (hoy por defecto, sin fechas pasadas); antes de guardar muestra cuántas reservas quedan fuera y que no se cancelan; historial con fecha del cambio, quién y desde cuándo rige. Pestaña visible solo si `is_gym_admin()`.
- **Mirror**: `TrainerSchedule.tsx`, `ProgramViewModel`.
- **Validate**: `npx vitest run tests/unit/components tests/unit/core/view-models`

### Task 5: Documentación y E2E
- **Action**: `docs/horario-atencion.md` con el SQL para dar el permiso a Diego y JP; E2E: un administrador temporal cierra el próximo lunes desde la app y el cliente no puede elegirlo; un entrenador sin permiso no ve la pestaña.
- **Mirror**: `e2e-supabase/horario-atencion.spec.ts`, `docs/ambientes.md`.
- **Validate**: job E2E (Supabase local) en CI

## Validation
```bash
npm run validate
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres bash scripts/test-db.sh
npm run build:functions
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| Cambiar la clave de `gym_business_hours` rompe la lectura actual en producción entre la migración y el despliegue de Vercel | Media | El repositorio nuevo toma la última versión vigente; el viejo leería 7 filas mientras haya una sola versión (la migración no agrega versiones) |
| La función de reservas desplegada antes que la app lee varias versiones | Baja | Mientras el administrador no guarde, hay una sola versión; ambos se despliegan en el mismo merge |
| Nadie tiene el permiso al salir | Alta | Documentado en `docs/horario-atencion.md`; Ricardo da el permiso a Diego y JP con SQL revisado |
| Un cambio deja reservas fuera del horario | Media | Se muestra el número antes de guardar; no se tocan reservas |
| Disponibilidad guardada para semanas siguientes choca con un cambio futuro | Media | Al guardar, esas horas quedan como no disponibles en vez de fallar |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
