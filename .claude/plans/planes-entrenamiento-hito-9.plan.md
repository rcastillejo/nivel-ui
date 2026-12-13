# Plan: Plan Especial y duraciones del gimnasio

**Source PRD**: `.claude/prds/planes-entrenamiento.prd.md`
**Selected Milestone**: 9 — Plan Especial y duraciones del gimnasio
**Complexity**: Medium

## Summary
Alinear la app con el Excel del gimnasio, el documento de reunión del 28 nov y el PR #218: los planes duran 30, 60 o 90 días desde la primera reserva (hoy son meses calendario); Mensual, Bimensual, Trimestral y los dúo solo admiten 8, 12 o 16 sesiones; el plan Especial (hoy "Otro") es personal, con sesiones a mano, dura 30 días y trae 7 días de freezing; los textos dicen Bimensual y Especial en registro y renovación. El inicio sigue siendo la primera reserva (Ricardo, 13 dic). Los planes ya registrados conservan sus fechas.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `src/core/types/index.ts:117-127` | `PlanType` y `PLAN_CATALOG` (label, months, freezeDays) como única fuente de los planes |
| Dates | `src/core/utils/planDates.ts:10-20` | `programEndDate` replica en TS la función SQL `public.program_end_date` (strings yyyy-MM-dd, fin inclusivo) |
| Errors | `src/core/models/ProgramModel.ts:393-430` | `validatePlanData` lanza `ProgramValidationError(campo, mensaje en español)` |
| Data access | `src/core/models/ProgramModel.ts:94-122` | `createProgram` arma el insert con los datos del catálogo; `ProgramMapper` traduce columnas |
| Migrations | `supabase/migrations/20261212100000_programs_booking_functions.sql:20-37` | `CREATE OR REPLACE FUNCTION` con cabecera en español que explica la regla |
| Tests (SQL) | `supabase/tests/programs_plan_catalog.test.sql:207-210` | `th.eq(public.program_end_date(...), fecha, 'mensaje')`, `npm run test:db` |
| Tests (TS) | `tests/unit/core/utils/planDates.test.ts`, `tests/unit/components/trainer/CreateProgramForm.test.tsx` | Vitest + Testing Library, `data-testid`, `userEvent` |

## Files to Change
| File | Action | Why |
|---|---|---|
| `supabase/migrations/20261217000000_programs_plan_days.sql` | CREATE | `program_end_date`: catálogo = inicio + meses × 30 − 1; Especial sigue con sus días |
| `supabase/tests/programs_plan_catalog.test.sql` | UPDATE | Fechas esperadas con 30/60/90 días |
| `supabase/tests/programs_require_plan.test.sql`, `programs_freeze.test.sql`, `programs_duo.test.sql` | UPDATE (si fallan) | Fechas o textos que dependan del mes calendario o de "Otro" |
| `src/core/types/index.ts` | UPDATE | `PLAN_CATALOG.bimonthly.label = 'Bimensual'`; `SPECIAL_PLAN = { label: 'Especial', days: 30, freezeDays: 7 }`; `PLAN_SESSION_OPTIONS = [8, 12, 16]` |
| `src/core/utils/planDates.ts` | UPDATE | Misma regla de 30 días que SQL |
| `src/core/models/ProgramModel.ts` | UPDATE | Especial: 30 días y 7 de freezing al crear/renovar; catálogo solo 8/12/16; nombre por defecto "Especial · N sesiones" |
| `src/core/view-models/ProgramViewModel.ts` | UPDATE | Sin `durationDays` en el formulario; sesiones a mano solo en Especial; vista previa del fin |
| `src/components/trainer/CreateProgramForm.tsx` | UPDATE | Opción "Especial", sin campo de días; catálogo con 8/12/16; Especial con número de sesiones |
| `src/components/trainer/RenewProgramModal.tsx` | UPDATE | Mismo comportamiento que el formulario de registro |
| `src/core/mappers/ProgramMapper.ts` | UPDATE (si aplica) | Textos "Otro" |
| `tests/unit/...` (planDates, ProgramModel, ProgramViewModel, CreateProgramForm, RenewProgramModal, planSummary) | UPDATE | Pruebas primero de cada regla |
| `e2e/trainer-programs-flow.spec.ts` | UPDATE | Selectores del formulario (sin campo de días) |

## Tasks
### Task 1: Duración de 30, 60 y 90 días (SQL y TS)
- **Action**: Nueva migración que reemplaza `public.program_end_date` (catálogo: `p_start + p_months * 30 - 1`; custom igual). `programEndDate` en TS con la misma regla. No se reescriben fechas de planes ya activos.
- **Mirror**: migración 20261212100000 y `planDates.ts`.
- **Validate**: `npm run test:db`, `npx vitest run tests/unit/core/utils/planDates.test.ts`

### Task 2: Plan Especial en el dominio
- **Action**: `SPECIAL_PLAN` en tipos; `createProgram` y renovar guardan `durationDays = 30` y `freezeDaysAllowed = 7` para `custom`; `validatePlanData` exige 8, 12 o 16 sesiones en planes del catálogo (y dúo) y cualquier entero ≥ 1 en Especial; ya no pide días; nombre por defecto "Especial · N sesiones"; etiqueta Bimensual.
- **Mirror**: `validatePlanData`, `defaultPlanName`.
- **Validate**: `npx vitest run tests/unit/core/models/ProgramModel.test.ts`

### Task 3: Formulario de registro y renovación
- **Action**: Opción "Especial" en el desplegable de plan; al elegirla se ocultan las opciones 8/12/16 y aparece "Número de sesiones"; en los demás planes solo 8, 12 y 16; se quita el campo de días; la vista previa del fin usa 30/60/90. Igual en `RenewProgramModal`.
- **Mirror**: `CreateProgramForm.tsx`, `RenewProgramModal.tsx`, `ProgramViewModel` (setters del formulario).
- **Validate**: `npx vitest run tests/unit/components/trainer tests/unit/core/view-models`

### Task 4: Pruebas E2E y documentación
- **Action**: Actualizar `e2e/trainer-programs-flow.spec.ts` (selectores) e informe TDD en `.claude/tdd/planes-entrenamiento-hito-9.tdd.md`; marcar el hito 9 como completo en el PRD.
- **Validate**: `npm run validate`

## Validation
```bash
npm run test:db
npm run validate
npm run validate:full
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| Planes ya activos quedan con fin de mes calendario y los nuevos con 30 días | High | Aceptado: no se reescriben fechas ya fijadas; solo los planes que se activen o recalculen después usan la regla nueva |
| Un plan del catálogo registrado antes con sesiones fuera de 8/12/16 no se puede renovar igual | Low | Al renovar se elige otra vez; si no encaja, se registra como Especial |
| El gimnasio no confirma los 7 días de freezing del Especial | Medium | Pregunta abierta en el PRD; es un valor en `SPECIAL_PLAN` |
| Programas anteriores al catálogo siguen apareciendo como Especial | Medium | Fuera de este hito; pregunta abierta para Diego y JP |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
