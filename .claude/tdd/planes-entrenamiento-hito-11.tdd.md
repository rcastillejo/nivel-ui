# TDD: Extensión de freezing por el entrenador (hito 11)

**Source plan**: `.claude/plans/planes-entrenamiento-hito-11.plan.md`
**PRD**: `.claude/prds/planes-entrenamiento.prd.md` (hito 11)

## User journeys
- Como entrenador, quiero congelar un plan más días que los incluidos cuando lo apruebo, con una nota corta, para cubrir casos como una indicación médica.
- Como entrenador, quiero elegir el fin del congelamiento con una fecha "Hasta" en lugar de contar días.
- Como entrenador, quiero que los días de extensión no gasten los días incluidos del plan.
- Como cliente, no veo la nota del entrenador; solo que mi plan está congelado y su nuevo fin.

## Task report
| Plan task | Summary | Validation | RED | GREEN |
|---|---|---|---|---|
| 1 Base de datos | Migración `20261219000000_programs_freeze_extension.sql`: `freeze_program(..., p_extension, p_note)`. Sin extensión, igual que antes. Con extensión y nota de 1 a 200 caracteres, el periodo guarda `extension_days` y `note`; los días de extensión no cuentan como usados; un plan sin días incluidos se congela solo con extensión. No toca filas | `npm run test:db` | `ERROR: function public.freeze_program(uuid, date, integer, boolean, text) does not exist` | PASS (8 casos nuevos en `programs_freeze_extension.test.sql`; el test de permisos de `programs_freeze.test.sql` nombra la firma nueva) |
| 2 Dominio y datos | `FreezePeriod.extensionDays/note`, `FreezeExtension`, `note_required`; `frozenDaysUsed` descuenta la extensión; `freezeExtensionDays`; `freezeError(..., extension)` en el mismo orden que la base; mapper, repositorio Supabase (`p_extension`, `p_note`) y local | `planEligibility`, `ProgramMapper`, `SupabaseDataService`, `ProgramModel`, `ProgramViewModel`, integración local | 18 fallaban (p. ej. "expected 'no_freeze_days' to be null", "expected 'too_many_days' to be 'start_in_past'") | PASS |
| 3 Interfaz del entrenador | Modal: sin tope de días, campo "Hasta" sincronizado, sección de extensión (casilla de aprobación, nota con máximo 200 y aviso de no escribir detalles médicos); el botón "Congelar plan" aparece en todo plan en curso; el periodo dice los días de extensión, nunca la nota | `FreezeProgramModal.test.tsx`, `ProgramListView.test.tsx` | 7 + 3 fallaban | PASS |

GREEN completo (`npm run validate`): `Test Files 60 passed (60)`, `Tests 1253 passed (1253)`, tsc sin errores, eslint 0 errores (8 avisos previos). `npm run test:db`: 7 archivos PASS.

El commit de checkpoint en rojo no es posible: el hook precommit corre `npm run validate`. La evidencia de rojo queda aquí.

## Test specification
| # | What is guaranteed | Test | Type | Result |
|---|---|---|---|---|
| 1 | Sin extensión, pasar de los días incluidos sigue fallando | `planEligibility.test.ts`, `programs_freeze_extension.test.sql` | unit + db | PASS |
| 2 | Con extensión aprobada se guardan los días de más y la nota recortada, se cancelan las citas y el fin se corre todos los días | `programs_freeze_extension.test.sql`, integración local | db + integration | PASS |
| 3 | Los días de extensión no gastan los incluidos | `planEligibility.test.ts`, `ProgramModel.test.ts`, SQL | unit + db | PASS |
| 4 | La extensión pide una nota de 1 a 200 caracteres (`note_required`) | unit, SQL | unit + db | PASS |
| 5 | Un plan sin días incluidos solo se congela con extensión | unit, SQL | unit + db | PASS |
| 6 | Inicio en el pasado, después del fin y cruce de periodos siguen rechazándose | unit, SQL | unit + db | PASS |
| 7 | No se reserva en un día de extensión | SQL, integración local | db + integration | PASS |
| 8 | El modal pide aprobación y nota antes de congelar de más y envía la extensión | `FreezeProgramModal.test.tsx` | unit | PASS |
| 9 | La lista muestra los días de extensión y no la nota | `ProgramListView.test.tsx` | unit | PASS |

## Coverage and known gaps
- No probado en navegador real; no hay E2E de congelamiento.
- Preguntas abiertas para el gimnasio: si pide certificado y si hay un máximo de días de extensión.
