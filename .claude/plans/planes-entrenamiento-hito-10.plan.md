# Plan: Fecha de inicio manual

**Source PRD**: `.claude/prds/planes-entrenamiento.prd.md`
**Selected Milestone**: 10 — Fecha de inicio manual
**Complexity**: Medium

## Summary
Al registrar o renovar un plan, el entrenador puede indicar una fecha de inicio opcional. Con fecha, el plan se guarda con fechas fijas (`auto_dates = false`, inicio indicado y fin calculado con `programEndDate`) y queda pendiente hasta que llega ese día, cuando pasa a vigente. Sin fecha, todo sigue igual: empieza con la primera reserva.

## Requirements Restatement
- Campo opcional "Fecha de inicio" en el registro (`CreateProgramForm`) y en la renovación (`RenewProgramModal`); vacío = primera reserva.
- La vista previa del fin usa la fecha indicada (30/60/90 días o 30 el Especial).
- Un plan con inicio manual se guarda `pending` con `start_date` y `end_date`, `auto_dates = false`.
- Pasa a `active` cuando llega su inicio y no hay otro plan vigente o congelado de los mismos clientes (app y base de datos).
- Al renovar, el inicio manual debe ser posterior al fin conocido del plan actual (regla "solo se cambia al terminar").
- Las reservas de un plan con inicio manual solo caben entre su inicio y su fin (ya lo hace la ventana fija).
- El congelamiento funciona en cuanto el plan empezó (aunque la fila siga `pending` hasta la próxima actualización).

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `src/core/view-models/ProgramViewModel.ts` (`setFormPlanType`, `setFormSessionsOption`) | Un `setFormX` por campo del formulario y `formData.x` como string |
| Errors | `src/core/models/ProgramModel.ts` (`validatePlanData`) | `ProgramValidationError(campo, mensaje en español)` |
| Data access | `src/core/models/ProgramModel.ts:createProgram` | El modelo arma el `Program` y llama a `dataService.programs.create`; el mapper convierte fechas con `format(...,'yyyy-MM-dd')` |
| Estado a la fecha | `src/core/utils/planEligibility.ts` (`frozenOnDate`, `statusOnDate`, `effectiveStatus`) | El estado se deriva del día de Lima sin escribir en la base |
| SQL | `supabase/migrations/20261215000000_programs_freeze.sql` (`refresh_program_status`, `freeze_program`) | `CREATE OR REPLACE`, `SET search_path = ''`, errores `P0001` con prefijo |
| Tests (unit) | `tests/unit/core/models/ProgramModel.test.ts` | Vitest con `dataService` simulado y reloj inyectado |
| Tests (componente) | `tests/unit/components/trainer/CreateProgramForm.test.tsx` | Testing Library con `data-testid` |
| Tests (SQL) | `supabase/tests/programs_freeze.test.sql` | Bloques `DO $$` con `RAISE EXCEPTION 'se esperaba …'` |

## Files to Change
| File | Action | Why |
|---|---|---|
| `src/core/models/ProgramModel.ts` | UPDATE | `startDate` opcional en `CreatePlanInput`/renovación; validación; fechas fijas |
| `src/core/utils/planEligibility.ts` | UPDATE | Un `pending` con inicio manual que ya llegó cuenta como vigente/congelado; freezing lo acepta |
| `src/core/view-models/ProgramViewModel.ts` | UPDATE | `formData.startDate`, `setFormStartDate`, vista previa del fin |
| `src/components/trainer/CreateProgramForm.tsx` | UPDATE | Campo `input-start-date` opcional con ayuda "Vacío: empieza con la primera reserva" |
| `src/components/trainer/RenewProgramModal.tsx` | UPDATE | Campo `renew-input-start-date`, mínimo el día siguiente al fin del plan actual |
| `supabase/migrations/20261218000000_programs_manual_start.sql` | CREATE | `refresh_program_status` promueve el pendiente con inicio manual; `freeze_program` lo refresca antes de validar |
| `supabase/tests/programs_manual_start.test.sql` | CREATE | Promoción, guardia de otro plan vigente, ventana fija, freezing |
| Tests unit/integración/componentes/e2e | UPDATE | Cubrir los casos anteriores |

## Tasks
### Task 1: Modelo y estado a la fecha
- **Action**: `startDate?: string` en la entrada; con fecha: `startDate`, `endDate = programEndDate(...)`, `autoDates: false`, `status: 'pending'`. Validar formato y, al renovar, inicio > fin del plan anterior ("La fecha de inicio debe ser posterior al fin del plan actual"). En `planEligibility`, un `pending` con `autoDates === false` e inicio ≤ hoy se trata como iniciado (vigente o congelado, y vence igual).
- **Mirror**: `validatePlanData`, `frozenOnDate`.
- **Validate**: `npx vitest run tests/unit/core/models/ProgramModel.test.ts tests/unit/core/utils/planEligibility.test.ts`

### Task 2: Base de datos
- **Action**: migración que redefine `refresh_program_status` (antes de alternar congelado/vigente: si `pending`, `auto_dates = false`, `start_date <= p_today` y ningún otro plan `active`/`frozen` comparte cliente, pasa a `active`) y `freeze_program` (llama a `refresh_program_status` antes de validar). La migración no toca filas.
- **Mirror**: migración de freezing.
- **Validate**: `npm run test:db`

### Task 3: ViewModel y formularios
- **Action**: `formData.startDate` ('' por defecto), `setFormStartDate`, `endDatePreview()` usa la fecha si está; registro y renovación envían `startDate` solo si no está vacía. Campos de fecha con ayuda y vista previa "Termina el d/M/yyyy".
- **Mirror**: `setFormSessionsOption`, select de sesiones.
- **Validate**: `npx vitest run tests/unit/core/view-models/ProgramViewModel.test.ts tests/unit/components/trainer`

### Task 4: E2E y validación completa
- **Action**: e2e del registro con fecha de inicio en `e2e/trainer-programs-flow.spec.ts`; `npm run validate`.
- **Validate**: `npm run validate`, CI E2E.

## Validation
```bash
npm run validate
TEST_DATABASE_URL=... npm run test:db
npm run build:functions
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| Dos planes vigentes si el inicio manual llega antes de que termine el actual | Medium | Validación al renovar y guardia en SQL que no promueve si hay otro vigente o congelado |
| La fila sigue `pending` hasta la próxima reserva o congelamiento | Medium | La app deriva el estado por fecha; `freeze_program` y las reservas refrescan antes de usar el plan |
| Fechas con zona horaria corrida un día | Low | Fechas como 'yyyy-MM-dd' y `parseISO`, igual que el mapper |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
