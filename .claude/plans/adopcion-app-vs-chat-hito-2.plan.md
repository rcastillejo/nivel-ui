# Plan: Adopción app vs. chat — Hito 2, Reserva habitual tan simple como el mensaje

**Source PRD**: `.claude/prds/adopcion-app-vs-chat.prd.md`
**Selected Milestone**: 2 — Reserva habitual tan simple como el mensaje
**Complexity**: Medium

## Summary
Hoy reservar con la sesión abierta pide 4 toques (día, hora por entrenador, zona, confirmar) contra 1 mensaje de WhatsApp (`docs/adopcion-piloto.md` §2). Este hito agrega, arriba del flujo de reserva del cliente, una tarjeta "Tu hora de siempre" que toma la última reserva no cancelada del cliente (entrenador, hora y zona) y ofrece los próximos días con cupo como botones: **un toque reserva** ese día a esa hora, igual que un mensaje. Se elige "repetir mi última hora" frente a la reserva recurrente porque no exige reglas nuevas en el servidor (usa el mismo comando de crear reserva, con sus validaciones de plan, aforo y duplicados) y cumple el criterio de la decisión de Ricardo: menos pasos que el flujo completo.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `src/core/models/BookingModel.ts:87` (`getClientAppointments`), `src/core/view-models/ClientAppointmentsViewModel.ts` | Model con reglas puras sobre `IDataService`; ViewModel MobX `makeAutoObservable` con `now` inyectable |
| Data access | `src/core/models/BookingModel.ts:246` (`getAvailableSlots(trainerId, date, now)`) | Cupos del entrenador filtrando horas ya pasadas; el horario de atención se respeta dentro del Model |
| Comandos | `src/core/view-models/BookingViewModel.ts:155` (`createBooking` con `commands.create`, `isSubmitting` anti doble clic) | Crear vía `IBookingCommands`; el backend valida plan, aforo y duplicados |
| Errores | `src/core/types/errors.ts`, `BookingViewModel.createBooking` | Model lanza `BookingValidationError`; ViewModel traduce a `error: string` |
| Inyección | `src/core/providers/ViewModelProvider.tsx:82-118` | VM creado en el provider, hook `use…ViewModel`, `clientId` sincronizado desde `authVM` |
| UI | `src/components/BookingView.tsx`, `src/components/ui/buttonStyles.ts` | Componente `observer`, botones con estilos comunes, `data-testid` |
| Tests | `tests/unit/core/models/BookingModel.test.ts`, `tests/unit/core/view-models/ClientAppointmentsViewModel.test.ts`, `tests/unit/components/TimeSelectionView.test.tsx`, `e2e-supabase/ux-cliente-botones.spec.ts` | Vitest + Testing Library con mocks del Model; e2e contra Supabase local |

No hay código previo que sugiera horas al cliente ni que reserve en un toque: se crea un Model y un ViewModel nuevos (SRP) en vez de crecer `BookingModel`/`BookingViewModel`.

## Files to Change
| File | Action | Why |
|---|---|---|
| `src/core/types/index.ts` | UPDATE | Tipos `UsualSlot` (entrenador, nombre, hora, zona) y `UsualSlotOption` (fecha disponible) |
| `src/core/models/UsualBookingModel.ts` | CREATE | `getUsualSlot(clientId, now)`: última reserva no cancelada; `getNextOptions(slot, clientId, now, max)`: próximos días (hasta 14) con la hora libre para ese entrenador y sin otra reserva del cliente ese día a esa hora |
| `src/core/view-models/UsualBookingViewModel.ts` | CREATE | Carga sugerencia y opciones; `book(option)` con `commands.create`; estados `isLoading`, `bookingKey`, `error`, `confirmed` |
| `src/core/providers/ViewModelProvider.tsx` | UPDATE | Instanciar el VM, exponer `useUsualBookingViewModel` |
| `src/components/client/UsualBookingCard.tsx` | CREATE | Tarjeta "Tu hora de siempre": texto "7:30 con Diego · Gym" y hasta 3 botones de día ("Mañana mié 23"); un toque reserva; confirmación en línea; se oculta si no hay historial |
| `src/components/BookingView.tsx` | UPDATE | Mostrar la tarjeta arriba del calendario; tras reservar, refrescar reservas y plan |
| `tests/unit/core/models/UsualBookingModel.test.ts` | CREATE | Reglas de sugerencia y opciones |
| `tests/unit/core/view-models/UsualBookingViewModel.test.ts` | CREATE | Estado, errores, anti doble toque |
| `tests/unit/components/client/UsualBookingCard.test.tsx` | CREATE | Render, un toque llama a reservar, oculto sin historial |
| `e2e-supabase/reserva-habitual.spec.ts` | CREATE | Cliente con una reserva previa reserva la misma hora otro día en un toque |
| `docs/adopcion-piloto.md` | UPDATE | Fila "Reservar la hora de siempre" pasa a 1 toque, fechada; el protocolo se repite igual |
| `.claude/prds/adopcion-app-vs-chat.prd.md` | UPDATE | Hito 2 `in-progress` → `complete` con la ruta del plan |

## Tasks
### Task 1: Model de la hora de siempre
- **Action**: `UsualBookingModel(dataService, bookingModel)`. `getUsualSlot`: entre `bookings.getByClient`, toma la reserva no cancelada con inicio más reciente (pasada o futura); `null` si no hay. `getNextOptions`: recorre desde hoy hasta 14 días, usa `bookingModel.getAvailableSlots(trainerId, date, now)` y conserva los días donde la hora sigue libre y el cliente no tiene ya una reserva confirmada ese día a esa hora; corta en `max` (3).
- **Mirror**: `getClientAppointments` (validación de `clientId` con `BookingValidationError`), `getAvailableSlots`.
- **Validate**: `npx vitest run tests/unit/core/models/UsualBookingModel.test.ts`

### Task 2: ViewModel
- **Action**: `load(clientId)`, `book(option)` (ignora si ya hay uno en curso), `dismissConfirmation()`; traduce errores a texto; recarga opciones tras reservar.
- **Mirror**: `ClientAppointmentsViewModel`, `BookingViewModel.createBooking`.
- **Validate**: `npx vitest run tests/unit/core/view-models/UsualBookingViewModel.test.ts`

### Task 3: Tarjeta y conexión
- **Action**: `UsualBookingCard` + provider + `BookingView`. Etiqueta de día relativa (Hoy / Mañana / día de semana y número) en español; zona con `ZONE_CONFIG[zone].name`. Con plan dúo solo aparece si la zona es gym (la última reserva dúo ya es gym).
- **Mirror**: `BookingView`, `buttonStyles`.
- **Validate**: `npx vitest run tests/unit/components/client/UsualBookingCard.test.tsx`

### Task 4: E2E y línea base
- **Action**: spec e2e contra Supabase local; actualizar la fila de la línea base en `docs/adopcion-piloto.md` (1 toque) y marcar el hito en el PRD.
- **Mirror**: `e2e-supabase/ux-cliente-botones.spec.ts`.
- **Validate**: CI `E2E (Supabase local)`.

## Validation
```bash
npm run typecheck && npm run lint && npx vitest run
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| Un toque sin confirmación reserva por error | Media | El botón nombra día, hora y entrenador; la reserva se cancela desde "Mis citas"; la confirmación en línea lo dice |
| La última reserva no es la "de siempre" (fue una excepción) | Media | Se acepta para el MVP; la prueba piloto dirá si hace falta la más frecuente |
| La zona elegida se llena aunque el entrenador tenga cupo | Baja | El servidor rechaza y la tarjeta muestra el mensaje; el flujo completo sigue debajo |
| Muchas consultas al recorrer 14 días | Baja | Se corta al llegar a 3 opciones; datos locales del cliente en caché del servicio |

## Acceptance
- [ ] Con una reserva previa, el cliente reserva la misma hora otro día en 1 toque
- [ ] Sin historial la tarjeta no aparece y el flujo completo sigue igual
- [ ] Línea base actualizada en `docs/adopcion-piloto.md`
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
