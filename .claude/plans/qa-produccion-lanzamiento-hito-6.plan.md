# Plan: QA producción — Hito 6, Reservas y calendario

**Source PRD**: `.claude/prds/qa-produccion-lanzamiento.prd.md`
**Selected Milestone**: 6 — Reservas y calendario
**Complexity**: Medium

## Decisiones del usuario (17 dic 2026)
- **Festivos**: sin festivos por ahora. Queda fuera de este hito; si luego se definen, las citas ya reservadas en un festivo se mantienen.
- Duración de la reserva: 60 minutos (hito 5, ya integrado).

## Summary
Cuatro desajustes del issue #297 que no dependen de decisiones abiertas.

| Punto | Hoy | Después |
|---|---|---|
| "Horas disponibles" | Cuenta franjas de 30 minutos como horas (4 franjas = "4 horas") | Muestra horas reales: 4 franjas = "2 horas", 3 = "1,5 horas" |
| Etiquetas de accesibilidad del calendario | "Choose …", "Not available", "Previous Month" (inglés) | Español: "Elegir …", "No disponible …", "Mes anterior" |
| Reprogramar | No se preselecciona la ubicación actual de la cita | Viene elegida la zona actual; se cambia solo si se quiere otra |
| `client_timezone` | La base acepta cualquier texto (el servidor ya valida) | CHECK con `is_valid_timezone()`; solo zonas conocidas o nulo |

## Diagnóstico
- Producción: `client_timezone` solo tiene `UTC` (52) y `America/Lima` (35), ambas válidas; se puede añadir el CHECK sin depurar filas.
- Las franjas del horario del entrenador son de 30 minutos (`SaveScheduleModal`, `ScheduleSavedModal`, `TrainerSchedule`); el contador las mostraba como horas.
- `react-datepicker` v9 tiene props para todas las etiquetas (`chooseDayAriaLabelPrefix`, `disabledDayAriaLabelPrefix`, `previous/nextMonthAriaLabel`…); las fechas ya salen en español por el `locale`.
- `RescheduleViewModel.resetSelection()` y `clearSlot()` dejaban `selectedZone = null`.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Textos | `src/core/utils/plurals.ts` (`sessionsLabel`) | función pura con su prueba |
| CHECK en la base | `20261110200000_bookings_unique_client_slot.sql` | consulta previa en el comentario |
| Función SQL | `20261231000000_expire_due_programs_and_skipped_notices.sql` | `search_path` fijo y GRANT explícitos |

## Files to Change
| File | Action | Why |
|---|---|---|
| `src/core/utils/plurals.ts` | UPDATE | `hoursLabel(franjas)` |
| `tests/unit/core/utils/plurals.test.ts` | UPDATE | pruebas de `hoursLabel` |
| `src/components/trainer/SaveScheduleModal.tsx`, `ScheduleSavedModal.tsx`, `TrainerSchedule.tsx` | UPDATE | muestran horas reales (`totalSlots`) |
| `tests/unit/components/ScheduleModals.test.tsx` | CREATE | resumen del horario con horas reales |
| `src/components/CalendarStep.tsx` | UPDATE | etiquetas en español |
| `tests/unit/components/CalendarStep.test.tsx` | UPDATE | etiquetas de días y botones |
| `src/core/view-models/RescheduleViewModel.ts` | UPDATE | preselecciona la zona actual |
| `tests/unit/core/view-models/RescheduleViewModel.test.ts` | UPDATE | zona preseleccionada |
| `supabase/migrations/20261231100000_bookings_client_timezone_valid.sql` | CREATE | `is_valid_timezone()` y CHECK |
| `supabase/tests/bookings_client_timezone.test.sql` | CREATE | acepta zonas válidas y nulo, rechaza el resto |

## Tasks
1. **RED**: pruebas de `hoursLabel`, modales, calendario, ViewModel y SQL. Validar: fallan.
2. **GREEN**: los cambios de la tabla. Validar: `npx vitest run` y `scripts/test-db.sh`.
3. **Ajuste**: la prueba "canConfirm" del ViewModel describía la zona sin preseleccionar; se actualiza.

## Validation
```bash
TEST_DATABASE_URL="postgresql://postgres@localhost:54329/postgres" bash scripts/test-db.sh
npm run typecheck && npm run lint && npx vitest run
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| El CHECK rechaza una zona válida del navegador y falla una reserva | Baja | Postgres incluye todas las zonas IANA y sus alias; hoy solo hay `UTC` y `America/Lima`; la prueba cubre ambas |
| La migración se aplica sola en producción al integrar | Alta | Cambio aditivo; consulta de verificación en el comentario |

## Acceptance
- [x] "Horas disponibles" muestra horas reales
- [x] Etiquetas del calendario en español
- [x] Al reprogramar viene elegida la ubicación actual
- [x] `client_timezone` solo guarda zonas válidas
- [ ] CI en verde y migración aplicada en producción
