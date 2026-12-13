# TDD: Fecha de inicio manual (hito 10)

**Source plan**: `.claude/plans/planes-entrenamiento-hito-10.plan.md`
**PRD**: `.claude/prds/planes-entrenamiento.prd.md` (hito 10)

## User journeys
- Como entrenador, quiero indicar la fecha de inicio al registrar un plan, para que empiece ese día sin esperar a la primera reserva.
- Como entrenador, quiero dejar la fecha vacía y que el plan siga empezando con la primera reserva.
- Como entrenador, quiero indicar la fecha de inicio al renovar, siempre después del fin del plan actual.
- Como cliente, quiero ver cuándo empieza mi plan si ya tiene fecha.

## Task report
| Plan task | Summary | Validation | RED | GREEN |
|---|---|---|---|---|
| 1 Modelo | `CreatePlanInput.startDate`; con fecha guarda inicio, fin (`programEndDate`) y `autoDates: false`; valida la fecha y que sea posterior al fin del plan en curso; renovar la pasa | `ProgramModel.test.ts` | 6 fallaban (p. ej. "expected null to be '2026-12-20'") | PASS |
| 2 Estado por fecha | `startedByManualDate`: el pendiente de inicio manual cuyo inicio llegó cuenta como vigente (estado, vencimiento, freezing); la lista lo deja pendiente si otro plan del cliente sigue en curso | `planEligibility.test.ts`, `ProgramModel.test.ts` | 3 fallaban ("expected 'pending' to be 'active'") | PASS |
| 3 ViewModel | `startDate` en el formulario, `setFormStartDate`, `hasManualStart`, vista previa del fin desde la fecha; solo se envía si está escrita | `ProgramViewModel.test.ts` | 6 fallaban | PASS |
| 4 Formularios | Campo opcional `input-start-date` (registro) y `renew-input-start-date` (renovación, mínimo el día siguiente al fin actual); avisos de inicio y fin; Mi Plan del cliente dice el día en que empieza | `CreateProgramForm.test.tsx`, `RenewProgramModal.test.tsx`, `ClientProgramView.test.tsx` | 3 + 2 + 1 fallaban | PASS |
| 5 Base de datos | Migración `20261218000000_programs_manual_start.sql`: `program_manual_start_due`; `refresh_program_status` y `freeze_program` pasan a vigente el plan cuyo inicio llegó si no hay otro en curso. No toca filas | `npm run test:db` | `FALLA su inicio es hoy: vigente: se esperaba active, se obtuvo pending` | PASS (duo, freeze, manual_start, plan_catalog, plan_change, require_plan) |
| 6 E2E | Plan con fecha de inicio hoy: el cliente lo ve vigente con 0 / 12 sin reservar | `e2e-supabase/planes-base.spec.ts` | — (corre en CI) | CI |

GREEN completo (`npm run validate`): `Test Files 60 passed (60)`, `Tests 1228 passed (1228)`, tsc sin errores, eslint 0 errores (8 avisos previos).

El commit de checkpoint en rojo no es posible: el hook precommit corre `npm run validate`. La evidencia de rojo queda aquí.

## Test specification
| # | What is guaranteed | Test | Type | Result |
|---|---|---|---|---|
| 1 | Sin fecha de inicio todo sigue igual: sin fechas, `autoDates` true | `ProgramModel.test.ts` | unit | PASS |
| 2 | Con fecha, el fin es inicio + 30/60/90 días − 1 (Especial 30) | `ProgramModel.test.ts` | unit | PASS |
| 3 | Fecha inválida o no posterior al fin del plan en curso se rechaza | `ProgramModel.test.ts` | unit | PASS |
| 4 | El plan empieza en su fecha, vence si su fin pasó y no empieza mientras otro plan siga en curso | `planEligibility.test.ts`, `programs_manual_start.test.sql` | unit + db | PASS |
| 5 | Las reservas solo caben entre sus fechas fijas y no mueven el inicio | `programs_manual_start.test.sql` | db | PASS |
| 6 | Se puede congelar en cuanto empieza, no antes | `planEligibility.test.ts`, `programs_manual_start.test.sql` | unit + db | PASS |
| 7 | Registro, renovación y Mi Plan muestran y envían la fecha | tests de componentes | unit | PASS |

## Coverage and known gaps
- No probado en navegador real fuera del E2E de CI.
- Si otro plan del cliente venció por sesiones y la base aún no lo marca, el plan de inicio manual espera a la siguiente reserva para pasar a vigente en la base (la app ya lo muestra por fecha).
