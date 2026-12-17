# Plan: QA producción — Hito 5, Duración de reserva y aforo

**Source PRD**: `.claude/prds/qa-produccion-lanzamiento.prd.md`
**Selected Milestone**: 5 — Duración de reserva y aforo
**Complexity**: Medium

## Decisión del usuario
Una reserva dura **60 minutos** (ocupa dos franjas de 30). Respuesta a la consulta del PRD, 17 dic 2026.

## Summary
Las reservas se guardan con `duration_minutes = 60`, pero el aforo, la disponibilidad y los duplicados comparan solo la hora de inicio exacta (`b.time === slot`). Una reserva de 09:00 no ocupa nada a las 09:30, así que un entrenador con franjas cada 30 minutos puede quedar sobrerreservado y un cliente puede reservar 09:00 y 09:30 a la vez. Se pasa a medir por **solape de intervalos** (inicio + duración).

## Diagnóstico (medido en producción)
- 49 reservas confirmadas, todas de 60 minutos, ninguna se solapa con otra del mismo entrenador y día.
- Las franjas que marcan los entrenadores son todas **horarias** (0 franjas `:30` en `trainer_schedules`). Por eso no se exige que la segunda media hora esté marcada: dejaría sin disponibilidad a todos. La segunda media hora cuenta para el aforo y los duplicados, no para la oferta del entrenador.
- El horario del gimnasio usa "último inicio": el cierre no cambia.
- El aforo solo lo aplica `BookingModel` (TypeScript); no hay regla de aforo en SQL. El índice único `uq_bookings_client_slot_confirmed` solo cubre la misma hora exacta y se deja como red de seguridad.
- No hay migración en este hito.

## Reglas
- Una reserva ocupa `[inicio, inicio + duración)`. Dos reservas se solapan si `inicioA < finB` y `inicioB < finA`.
- Aforo (gym 10, gabinete 1; una reserva dúo ocupa 2): se mide el **pico** de cupos ocupados en cada media hora del intervalo de la reserva nueva, no la suma de las que se solapan (dos reservas que no coinciden entre sí no suman).
- Oferta de horarios del entrenador (`listOpenSlots`): una hora se ofrece si, con una reserva de 60 minutos que empiece ahí, el pico de ese entrenador queda por debajo de 10.
- Duplicado de cliente: dos reservas confirmadas del mismo cliente que se solapan el mismo día.
- Ocupación mostrada (`getZoneOccupancy`): las reservas activas a esa hora (inicio ≤ hora < fin).
- Reprogramar usa las mismas reglas, sin contar la cita que se mueve.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Utilidades puras | `src/core/utils/businessHours.ts` | funciones sin estado, `toMinutes` |
| Modelo | `src/core/models/BookingModel.ts` | `seatsTaken`, `validateCapacity`, `getBookingsExcluding` |
| Tests | `tests/unit/core/models/BookingModel.test.ts` | mocks de `IDataService`, fechas relativas |

## Files to Change
| File | Action | Why |
|---|---|---|
| `src/core/utils/bookingSlots.ts` | CREATE | `BOOKING_DURATION_MINUTES`, `SLOT_MINUTES`, `bookingsOverlap`, `peakSeats` |
| `tests/unit/core/utils/bookingSlots.test.ts` | CREATE | reglas de solape y pico |
| `src/core/models/BookingModel.ts` | UPDATE | oferta, aforo, duplicados y ocupación por intervalo |
| `tests/unit/core/models/BookingModel.duration.test.ts` | CREATE | reserva, reprogramación y aforo con solapes |
| `src/core/models/BookingCommandsModel.ts` | UPDATE | usa `BOOKING_DURATION_MINUTES` compartido |

## Tasks
1. **RED**: pruebas de la utilidad y del modelo (aforo, oferta, duplicados, ocupación, reprogramación). Validar: fallan.
2. **GREEN**: utilidad y cambios del modelo. Validar: `npx vitest run`.
3. **Regresión**: las pruebas existentes de `BookingModel` siguen pasando (todas usan franjas de inicio exacto).

## Validation
```bash
npm run typecheck && npm run lint && npx vitest run
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| Cambiar el aforo deja horas sin oferta | Baja | Con la grilla horaria de producción el resultado es idéntico; solo cambia con solapes reales |
| El servidor y el cliente calculan distinto | Baja | Una sola utilidad en `src/core/utils`, usada por el modelo en ambos lados |

## Acceptance
- [ ] Una reserva de 09:00 (60 min) cuenta en el aforo de 09:30 y no en el de 10:00
- [ ] Un cliente no puede reservar 09:00 y 09:30
- [ ] Reprogramar respeta lo mismo, sin colisionar consigo misma
- [ ] Validación pasa y CI en verde
