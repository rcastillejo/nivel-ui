# TDD: Plan Especial y duraciones del gimnasio (hito 9)

**Source plan**: `.claude/plans/planes-entrenamiento-hito-9.plan.md`
**PRD**: `.claude/prds/planes-entrenamiento.prd.md` (hito 9)

## User journeys
- Como entrenador, quiero que Mensual, Bimensual y Trimestral duren 30, 60 y 90 días desde la primera reserva, como en el Excel del gimnasio.
- Como entrenador, quiero registrar Mensual, Bimensual, Trimestral y los dúo solo con 8, 12 o 16 sesiones.
- Como entrenador, quiero registrar un plan Especial personal con las sesiones que yo indique, que dure 30 días y tenga 7 días de freezing.
- Como entrenador y cliente, quiero leer "Bimensual" y "Especial" en el registro, la renovación y la sección Planes.

## Task report
| Plan task | Summary | Validation | RED | GREEN |
|---|---|---|---|---|
| 1 Duraciones | `programEndDate` y `public.program_end_date` usan 30 días por mes (migración `20261217000000_programs_plan_days.sql`, sin tocar filas) | `npx vitest run tests/unit/core/utils/planDates.test.ts`; `npm run test:db` | planDates fallaba; SQL: "se esperaba 2027-02-13, se obtuvo 2027-02-14" | PASS; test:db PASS (duo, freeze, plan_catalog, plan_change, require_plan) |
| 2 Catálogo y Especial | `SPECIAL_PLAN` (30 días, 7 de freezing), `PLAN_SESSION_OPTIONS` 8/12/16, validación "Elige 8, 12 o 16 sesiones", nombres "Especial · N sesiones" | `ProgramModel.test.ts`, `ProgramFlow.integration.test.ts` | fallaban | PASS |
| 3 ViewModel | Sin campo de días; al cambiar a un plan del catálogo propone 12 sesiones; Especial válido con cualquier entero ≥ 1 | `ProgramViewModel.test.ts` | fallaban | PASS |
| 4 Formularios | Registro y renovación: Especial muestra número de sesiones; el resto solo 8/12/16; sin campo de días; programas antiguos se renuevan como Especial | `CreateProgramForm.test.tsx`, `RenewProgramModal.test.tsx` | fallaban | PASS |
| 5 Textos | Bimensual y Especial en etiquetas y resúmenes; e2e con selectores nuevos | `npm run validate` | — | PASS |

RED de los seis archivos tocados: `Test Files 6 failed (6); Tests 38 failed | 190 passed (228)`, más `FAIL programs_plan_catalog.test.sql`.
GREEN completo (`npm run validate`): `Test Files 60 passed (60)`, `Tests 1202 passed (1202)`, tsc sin errores, eslint 0 errores (8 avisos previos).

El commit de checkpoint en rojo no es posible: el hook precommit corre `npm run validate`. La evidencia de rojo queda aquí.

## Test specification
| # | What is guaranteed | Test | Type | Result |
|---|---|---|---|---|
| 1 | Mensual, Bimensual y Trimestral terminan a los 30, 60 y 90 días contando el inicio | `planDates.test.ts`, `programs_plan_catalog.test.sql` | unit + db | PASS |
| 2 | La función SQL y la de la app dan la misma fecha de fin | ídem | unit + db | PASS |
| 3 | Los planes del catálogo y dúo rechazan sesiones fuera de 8/12/16 | `ProgramModel.test.ts`, `ProgramFlow.integration.test.ts` | unit + integration | PASS |
| 4 | El Especial guarda 30 días y 7 de freezing y acepta 1 o 20 sesiones, no 0 | `ProgramModel.test.ts` | unit | PASS |
| 5 | El formulario no muestra días; el Especial muestra el número de sesiones | `CreateProgramForm.test.tsx` | component | PASS |
| 6 | La renovación de un programa antiguo propone Especial con sus sesiones | `RenewProgramModal.test.tsx` | component | PASS |
| 7 | Las etiquetas dicen Bimensual y Especial | `planSummary.test.ts`, `planDates.test.ts` | unit | PASS |

## Coverage and known gaps
- Sin prueba en navegador local (Playwright sin navegador aquí); el e2e corre en CI.
- Los planes automáticos ya empezados toman el nuevo fin la próxima vez que cambien sus reservas (`recompute_program_dates`); la migración no toca filas.
- Freezing del Especial (7 días) es un supuesto pendiente de confirmar con el gimnasio.
