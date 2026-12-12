# Plan: Recorrido del plan dúo en E2E con Supabase local

**Source PRD**: `.claude/prds/e2e-planes-supabase-local.prd.md`
**Selected Milestone**: 3 — Recorrido del plan dúo
**Complexity**: Medium

## Summary
Agregar a la suite `e2e-supabase` el recorrido del plan dúo: un entrenador temporal registra un plan Mensual dúo de 8 sesiones con acompañante para un cliente temporal; el cliente reserva en el gym y Mi Plan descuenta una sesión; el entrenador ve en Citas que esa hora ocupa 2 cupos del gym y la cita marcada "Dúo · con …". Para "solo en el gym", el cliente reserva otra hora en el gabinete y Mi Plan no cambia, porque el plan dúo no se usa fuera del gym (con `BOOKINGS_REQUIRE_PLAN` apagado la reserva queda sin plan, como dice la migración `programs_duo`).

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `e2e-supabase/planes-base.spec.ts:1` | Spec por recorrido con cuentas temporales en `beforeAll` y borrado en `afterAll` |
| Errors | `e2e-supabase/support/booking.ts:1` | Mensajes de diagnóstico en las aserciones porque los artefactos de CI no se descargan desde aquí |
| Data access | `e2e-supabase/support/schedule.ts:1` | `seedTrainerSlot` para abrir horas del entrenador temporal |
| Tests | `tests/unit/components/trainer/TrainerAppointments.test.tsx:130` | Prueba unitaria del aforo dúo (2 cupos) con view models simulados |
| Selectors | `src/components/trainer/TrainerAppointments.tsx:214` | El aforo de cada hora no tiene `data-testid`; se agrega `slot-gym-occupancy-${yyyy-MM-dd}-${time}` siguiendo `appointment-duo-${id}` |
| Duo rules | `supabase/migrations/20261216000000_programs_duo.sql:15` | El plan dúo no es candidato fuera del gym; sin bloqueo la reserva sigue sin plan |

## Files to Change
| File | Action | Why |
|---|---|---|
| `src/components/trainer/TrainerAppointments.tsx` | UPDATE | `data-testid` en el aforo del gym por fecha y hora, para leerlo en E2E sin depender de clases |
| `tests/unit/components/trainer/TrainerAppointments.test.tsx` | UPDATE | Prueba del nuevo `data-testid` con la cita dúo (2 cupos) |
| `e2e-supabase/support/limaDate.ts` | UPDATE | `limaWeeksAhead(target, now)`: cuántas semanas avanzar en Citas para llegar a la fecha objetivo |
| `tests/unit/e2e/limaDate.test.ts` | UPDATE | Pruebas de `limaWeeksAhead` |
| `e2e-supabase/support/booking.ts` | UPDATE | Parametrizar la zona (gym o gabinete) en el paso de reserva |
| `e2e-supabase/support/plans.ts` | CREATE | Paso de UI del entrenador para registrar un plan (reutilizado por los hitos 2, 3 y 4) |
| `e2e-supabase/planes-base.spec.ts` | UPDATE | Usar el paso compartido de registro de plan |
| `e2e-supabase/planes-duo.spec.ts` | CREATE | Recorrido del plan dúo |
| `.claude/prds/e2e-planes-supabase-local.prd.md` | UPDATE | Fila 3 en progreso y luego completa |

## Tasks
### Task 1: Aforo del gym con data-testid
- **Action**: en la tarjeta de cada hora del calendario de Citas, envolver `gymOccupancy/max` con `data-testid={\`slot-gym-occupancy-${format(day,'yyyy-MM-dd')}-${time}\`}`.
- **Mirror**: `appointment-duo-${id}` en el mismo componente.
- **Validate**: `npx vitest run tests/unit/components/trainer/TrainerAppointments.test.tsx`

### Task 2: Semanas a avanzar en Citas
- **Action**: `limaWeeksAhead(target, now)` devuelve la diferencia de semanas (lunes a domingo) entre hoy en Lima y la fecha objetivo.
- **Mirror**: `nextBookableLimaDate`.
- **Validate**: `npx vitest run tests/unit/e2e/limaDate.test.ts`

### Task 3: Pasos compartidos
- **Action**: `createPlanAsTrainer(page, { clientId, sessions, duo?, companionName? })` en `plans.ts`; `bookSlot(page, target, trainerId, time, zone)` en `booking.ts` (con `bookGymSlot` como atajo).
- **Mirror**: `bookGymSlot` y el paso 1 de `planes-base.spec.ts`.
- **Validate**: el job E2E sigue verde con `planes-base`.

### Task 4: Spec del plan dúo
- **Action**: plan dúo con acompañante "Acompañante E2E"; reserva en el gym a las 10:00 → Mi Plan 1 / 8; reserva en el gabinete a las 11:00 → Mi Plan sigue 1 / 8; el entrenador en Citas ve `slot-gym-occupancy-…-10:00` = 2/10 y la marca "Dúo · con Acompañante E2E".
- **Mirror**: `e2e-supabase/planes-base.spec.ts`.
- **Validate**: job "E2E (Supabase local)" verde en el PR.

## Validation
```bash
npm run validate
npx vitest run tests/unit/e2e tests/unit/components/trainer/TrainerAppointments.test.tsx
# En CI: job "E2E (Supabase local)" (npm run test:e2e:supabase)
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| El gabinete tiene aforo global y otra prueba podría ocuparlo | Low | Solo este spec usa el gabinete, con workers 1 y una hora distinta |
| La fecha objetivo cae en la semana siguiente en Citas | Medium | `limaWeeksAhead` decide cuántas veces pulsar "Semana siguiente" |
| La pantalla del cliente ofrece el gabinete a un cliente dúo sin avisar | Medium | Se comprueba el comportamiento actual (no descuenta) y se reporta como hallazgo de UX, sin cambiarlo en este hito |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
