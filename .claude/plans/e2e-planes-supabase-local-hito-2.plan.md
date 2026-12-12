# Plan: Recorrido base de planes en E2E con Supabase local

**Source PRD**: `.claude/prds/e2e-planes-supabase-local.prd.md`
**Selected Milestone**: 2 — Recorrido base de planes
**Complexity**: Medium

## Summary
Agregar a la suite `e2e-supabase` el recorrido base: un entrenador temporal registra un plan Mensual de 8 sesiones para un cliente temporal, el cliente ve "Pendiente de inicio" en Mi Plan, reserva una cita en el gym y luego Mi Plan muestra 1 / 8 con fechas. Los horarios del entrenador se siembran con la llave de servicio porque sin `trainer_schedules` no hay horas que reservar. Todo corre contra Supabase local en CI, en hora de Lima y con `BOOKINGS_REQUIRE_PLAN` apagado.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `e2e-supabase/login.spec.ts:1` | Specs `*.spec.ts` en `e2e-supabase/`, ayudas en `e2e-supabase/support/` con funciones en camelCase y mensajes en español |
| Errors | `e2e-supabase/support/accounts.ts:1` | Errores de Supabase admin se lanzan con `throw new Error(\`...: ${error.message}\`)` y se limpia lo creado antes de lanzar |
| Data access | `e2e-supabase/support/accounts.ts:1` | `adminSupabase()` (llave de servicio, solo local por `readLocalSupabaseEnv`) para sembrar datos |
| Tests | `tests/unit/e2e/accounts.test.ts:1` | Funciones puras de soporte con prueba unitaria en Vitest bajo `tests/unit/e2e/` |
| Selectors | `src/components/trainer/CreateProgramForm.tsx:90` | `data-testid` existentes: `tab-programs`, `select-plan-type`, `select-sessions`, `client-checkbox-${id}`, `btn-submit-program`, `create-program-success`, `client-program-pending`, `client-program-dates`, `time-slot-${trainerId}-${time}`, `zone-gym`, `time-selection-confirm` |
| Calendar | `src/components/CalendarStep.tsx:38` | react-datepicker inline con selector de mes y año (`dropdownMode="select"`); los días se eligen por la clase `react-datepicker__day--0DD` fuera de `--outside-month` |
| Activation | `supabase/migrations/20261212100000_programs_booking_functions.sql:40` | `recompute_program_dates` activa el plan con la fecha de la primera reserva confirmada en hora de Lima |

## Files to Change
| File | Action | Why |
|---|---|---|
| `e2e-supabase/support/limaDate.ts` | CREATE | Calcular la próxima fecha de lunes a sábado en Lima (mañana o después) para reservar sin depender de la hora del runner |
| `tests/unit/e2e/limaDate.test.ts` | CREATE | Prueba unitaria de la fecha objetivo (salta domingo, usa la zona de Lima) |
| `e2e-supabase/support/schedule.ts` | CREATE | Sembrar `trainer_schedules` del entrenador temporal para la fecha objetivo |
| `e2e-supabase/support/booking.ts` | CREATE | Paso de UI: elegir la fecha en el calendario, la hora, el gym y confirmar |
| `e2e-supabase/planes-base.spec.ts` | CREATE | Recorrido base del hito 2 |
| `tests/unit/ci/e2eWorkflow.test.ts` | UPDATE (si hace falta) | Solo si cambia el workflow |
| `.claude/prds/e2e-planes-supabase-local.prd.md` | UPDATE | Fila 2 en progreso y luego completa |

## Tasks
### Task 1: Fecha objetivo en Lima
- **Action**: `nextBookableLimaDate(now: Date)` devuelve `{ isoDate, year, monthIndex, day }` del primer día de lunes a sábado a partir de mañana en `America/Lima`.
- **Mirror**: funciones puras de `e2e-supabase/support/localSupabaseGuard.ts`.
- **Validate**: `npx vitest run tests/unit/e2e/limaDate.test.ts`

### Task 2: Sembrar horario del entrenador
- **Action**: `seedTrainerSlot(trainerId, isoDate, time)` hace upsert en `trainer_schedules` con `is_available = true`.
- **Mirror**: `createTestAccount` en `accounts.ts`.
- **Validate**: lo ejercita el spec en CI.

### Task 3: Paso de reserva en la UI
- **Action**: `bookGymSlot(page, target, trainerId, time)` elige mes y año en los selectores del calendario, hace clic en el día, luego `time-slot-…`, `zone-gym`, `time-selection-confirm` y espera "¡Reserva Confirmada!".
- **Mirror**: `signIn` en `auth.ts` (mensajes de diagnóstico en el fallo).
- **Validate**: lo ejercita el spec en CI.

### Task 4: Spec del recorrido base
- **Action**: beforeAll crea entrenador y cliente temporales y siembra el horario; el entrenador crea un plan Mensual de 8 sesiones para el cliente y ve `create-program-success`; el cliente ve `client-program-pending`, reserva en el gym y luego ve "1 / 8" y `client-program-dates`; afterAll borra ambas cuentas (en cascada se borran plan, horario y reserva).
- **Mirror**: `e2e-supabase/login.spec.ts`.
- **Validate**: job "E2E (Supabase local)" verde en el PR.

## Validation
```bash
npm run validate
npx vitest run tests/unit/e2e
# En CI: job "E2E (Supabase local)" (npm run test:e2e:supabase)
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| El calendario en otro mes o la etiqueta del día no coincide | Medium | Usar los selectores de mes y año y la clase del día, no el texto en inglés |
| El horario no aparece por el filtro de semana o la hora pasada | Medium | Reservar mañana o después y sembrar por fecha exacta |
| La reserva queda sin plan si el plan no se ve como pendiente | Low | El spec verifica `client-program-pending` antes de reservar |
| Docker no corre aquí, solo en CI | High | Diagnóstico en los mensajes de las aserciones |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
