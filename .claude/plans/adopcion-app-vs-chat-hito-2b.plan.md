# Plan: Registro rápido del entrenador (hito 2b, adopción app vs. chat)

**Source PRD**: `.claude/prds/adopcion-app-vs-chat.prd.md`
**Selected Milestone**: 2b — Registro rápido del entrenador
**Complexity**: Medium

## Summary
Durante la prueba el chat sigue siendo válido, así que Diego y JP necesitan registrar en la app,
en pocos toques, la asistencia que un cliente avisó por WhatsApp. Se agrega la acción `register`
en la Edge Function `bookings` (solo entrenadores, con el cliente elegido) que reutiliza todas las
reglas de `createBooking` (aforo, duplicados, plan), una columna `bookings.created_by` para medir el
origen (cliente vs. entrenador) que pide la métrica del PRD, y un formulario "Registrar asistencia"
en "Citas" del entrenador: cliente, hora (hoy por defecto, zona gym por defecto) y "Registrar".

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `src/core/models/BookingCommandsModel.ts:61` | Casos de uso `createBooking`/`rescheduleBooking` con `Input` tipado y `now` |
| Comandos | `src/server/bookingsHandler.ts:58` | `parseCommand` valida el cuerpo por acción; el cliente sale del token |
| Errors | `src/server/bookingsHandler.ts:99` | `toErrorResponse` mapea errores de dominio a 401/404/409/422 sin filtrar detalles |
| Data access | `src/core/services/SupabaseDataService.ts:316` | `createWithProgram` llama a `book_with_program` con `BookingMapper.toInsert` |
| Cliente HTTP | `src/core/services/EdgeFunctionBookingCommands.ts:33` | Cada comando hace `invoke({ action, ...request })` |
| Modo local | `src/core/services/LocalBookingCommands.ts:17` | Mismo caso de uso del Model en el navegador |
| Migraciones | `supabase/migrations/20261227000000_booking_events.sql:74` | `CREATE OR REPLACE` de funciones con cabecera explicativa |
| ViewModel | `src/core/view-models/UsualBookingViewModel.ts` | MobX `makeAutoObservable`, errores traducidos a texto, componente solo muestra |
| Tests | `tests/unit/server/bookingsHandler.test.ts:1` | Vitest con dependencias falsas (`vi.fn()`), un caso por regla |
| Tests SQL | `supabase/tests/booking_events.test.sql:1` | Esquema `te`, `te.eq`, cada caso con ROLLBACK |
| E2E | `e2e-supabase/reserva-habitual.spec.ts` | Playwright contra Supabase local, datos sembrados por prueba |

## Files to Change
| File | Action | Why |
|---|---|---|
| `supabase/migrations/20270102000000_bookings_created_by.sql` | CREATE | Columna `created_by`; `book_with_program` la guarda; el disparador usa ese actor al crear |
| `supabase/tests/bookings_created_by.test.sql` | CREATE | Origen guardado y actor del evento = entrenador; el cliente sigue siendo actor si reserva él |
| `src/core/types/index.ts` | UPDATE | `RegisterBookingCommand`, `Booking.createdBy?` y unión `BookingCommand` |
| `src/core/types/supabase.ts` | UPDATE | `created_by` en fila e inserción |
| `src/core/mappers/BookingMapper.ts` | UPDATE | Mapear `createdBy` |
| `src/core/models/BookingCommandsModel.ts` | UPDATE | `registerBooking(input, now)`: mismas reglas que crear, con `createdBy` |
| `src/server/bookingsHandler.ts` | UPDATE | Acción `register` solo para entrenadores; cliente existente y activo; resto sigue solo para clientes |
| `src/server/edge/bookings.ts` | UPDATE | Dependencia `isActiveClient` con el cliente admin |
| `src/core/repositories/index.ts` | UPDATE | `IBookingCommands.register` |
| `src/core/services/EdgeFunctionBookingCommands.ts` | UPDATE | `register` invoca la acción |
| `src/core/services/LocalBookingCommands.ts` | UPDATE | `register` en modo local |
| `src/core/view-models/RegisterAttendanceViewModel.ts` | CREATE | Estado del formulario: cliente, día, hora, zona, horarios libres, enviar |
| `src/core/providers/ViewModelProvider.tsx` | UPDATE | Crear y exponer el ViewModel |
| `src/components/trainer/RegisterAttendanceForm.tsx` | CREATE | Formulario corto en "Citas" del entrenador |
| `src/components/trainer/TrainerAppointments.tsx` | UPDATE | Botón "Registrar asistencia" y recarga de citas al registrar |
| `tests/unit/...` | CREATE/UPDATE | Handler, Model, servicios, ViewModel y componente |
| `e2e-supabase/registro-entrenador.spec.ts` | CREATE | El entrenador registra a un cliente y el cliente la ve en "Mis citas" |
| `docs/adopcion-piloto.md` | UPDATE | Toques del registro y consulta SQL del origen para la métrica |

## Tasks
### Task 1: Origen de la reserva en la base
- **Action**: Migración con `bookings.created_by UUID NULL REFERENCES auth.users ON DELETE SET NULL`; `book_with_program` inserta `v_row.created_by`; `record_booking_event` usa `coalesce(auth.uid(), NEW.created_by, NEW.client_id)` solo al crear (cancelar y mover no cambian). Así una cita registrada por el entrenador no le avisa a él mismo (`pending_trainer_notices` exige actor = cliente). Prueba SQL.
- **Mirror**: `20261216000000_programs_duo.sql` (última versión de `book_with_program`) y `20261227000000_booking_events.sql`.
- **Validate**: workflow "Database tests" en CI.

### Task 2: Caso de uso y acción `register`
- **Action**: `BookingCommandsModel.registerBooking({ clientId, trainerId, date, time, zone, timeZone, registeredBy })` reutiliza `resolveSlot` y `createBooking` del `BookingModel` (aforo, duplicados, plan, no en el pasado). El handler acepta `register` solo con rol `trainer`, exige `clientId` de un cliente activo (`isActiveClient`) y deja `create`/`cancel`/`reschedule` solo para clientes. Servicios Edge y local con `register`.
- **Mirror**: `createBooking` y `parseCommand` existentes.
- **Validate**: `npx vitest run tests/unit/server tests/unit/core/models tests/unit/core/services`

### Task 3: Formulario "Registrar asistencia"
- **Action**: `RegisterAttendanceViewModel` (clientes activos ordenados por nombre, día Hoy/Mañana/otra fecha, horarios libres del entrenador conectado con `getAvailableSlots`, zona gym por defecto, `submit` con mensajes del servidor). `RegisterAttendanceForm` en "Citas": cliente (lista), día, hora (botones), zona, "Registrar"; confirma "Listo, quedó registrada la cita de {cliente} a las {hora}" y se puede registrar otra. Toques típicos: abrir, cliente, hora, registrar (4).
- **Mirror**: `UsualBookingViewModel`/`UsualBookingCard`, estilos de `src/components/ui/buttonStyles.ts`.
- **Validate**: `npx vitest run tests/unit/core/view-models tests/unit/components`

### Task 4: E2E y guía del piloto
- **Action**: E2E: el entrenador registra la asistencia de un cliente para mañana y el cliente la ve en "Mis citas"; un cliente no puede usar `register`. Actualizar `docs/adopcion-piloto.md` (tarea 3.3 con la app, consulta del origen por `created_by`) y la fila 2b del PRD.
- **Mirror**: `e2e-supabase/reserva-habitual.spec.ts`.
- **Validate**: workflow "E2E (Supabase local)" en CI.

## Validation
```bash
npm run typecheck && npm run lint && npx vitest run
npm run build:functions
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| Un entrenador registra para otro entrenador y este no recibe aviso (actor = entrenador) | Media | Por defecto el entrenador conectado; elegir otro queda permitido pero se anota como supuesto para Diego y JP |
| Avisos vagos del chat ("llego temprano") no tienen hora exacta | Alta | El entrenador elige la hora más cercana; el 26 % vago queda para la lectura del piloto |
| Migraciones simultáneas de otros hilos | Media | Revisar main antes de integrar y usar un número libre |
| El formulario recarga a Diego más que contar a mano | Media | Medir con la tarea 3.3 del protocolo antes de generalizar |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
