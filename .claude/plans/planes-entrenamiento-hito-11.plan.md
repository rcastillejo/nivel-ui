# Plan: Extensión de freezing por el entrenador

**Source PRD**: `.claude/prds/planes-entrenamiento.prd.md`
**Selected Milestone**: 11 — Extensión de freezing por el entrenador
**Complexity**: Medium

## Summary
El freezing sigue gastando primero los días incluidos en el plan (7, 10 o 14; 7 el Especial). Cuando el periodo que se quiere congelar pasa esos días, el entrenador puede aprobar una extensión con una nota breve: el periodo se guarda entero, el fin del plan se corre todos sus días y los días que pasan el tope quedan marcados como extensión. El motivo no decide nada; solo se anota.

## Requirements Restatement
- Un congelamiento de `días` desde `inicio` usa primero los días incluidos que le quedan al plan.
- Si `días` pasa lo que queda, sin aprobar extensión falla como hoy (`too_many_days`, o `no_freeze_days` si el plan no incluye días).
- Con extensión aprobada se exige una nota de 1 a 200 caracteres (`note_required`); el periodo guarda `extension_days` (días que pasan el tope) y la nota.
- Los días de extensión no gastan días incluidos: `freezeDaysLeft` cuenta solo los incluidos.
- Las demás reglas no cambian: empieza hoy o después, antes del fin del plan, sin cruzarse con otro periodo, cancela las citas del periodo y devuelve sus sesiones, corre el fin del plan los días congelados.
- El entrenador puede elegir el último día del periodo ("Hasta") además de los días; ambos campos se mantienen sincronizados.
- El botón "Congelar plan" aparece en todo plan vigente o congelado (antes solo con días incluidos disponibles), porque la extensión siempre es posible.
- El cliente sigue viendo solo el periodo congelado; la nota no se le muestra.
- Sin máximo de días de extensión ni certificado médico hasta que el gimnasio diga otra cosa (pregunta abierta del PRD).

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `src/core/utils/planEligibility.ts:47` (`freezeDaysLeft`, `freezeEnd`, `freezeError`) | Funciones puras con el mismo orden de validaciones que la función SQL |
| Errors | `src/core/types/errors.ts:123` (`FreezeErrorReason`, `FREEZE_ERROR_MESSAGES`, `ProgramFreezeError`) | Motivo en código igual al sufijo `freeze:<motivo>` de la base, mensaje en español |
| Data access | `src/core/services/SupabaseDataService.ts:447` (`freeze` vía `rpc('freeze_program')`) y `src/core/repositories/localStorage.ts:579` (espejo local) | Misma regla en la base y en el repositorio local |
| Mapper | `src/core/mappers/ProgramMapper.ts:29` | La fila trae `freezes` en JSON; el mapper adapta a dominio |
| SQL | `supabase/migrations/20261218000000_programs_manual_start.sql:92` (`freeze_program`) | `SET search_path = ''`, errores `P0001` `freeze:<motivo>`, permisos `authenticated, service_role` |
| Componentes | `src/components/trainer/FreezeProgramModal.tsx` | Modal con `data-testid`, vista previa del periodo y del nuevo fin |
| Tests (unit) | `tests/unit/core/utils/planEligibility.test.ts`, `tests/unit/core/models/ProgramModel.test.ts` | Vitest, reloj inyectado |
| Tests (componente) | `tests/unit/components/trainer/FreezeProgramModal.test.tsx`, `ProgramListView.test.tsx` | Testing Library con `data-testid` |
| Tests (SQL) | `supabase/tests/programs_freeze.test.sql` | Helpers `th.*`, bloques `DO $$` con `RAISE EXCEPTION 'se esperaba …'` |

## Files to Change
| File | Action | Why |
|---|---|---|
| `supabase/migrations/20261219000000_programs_freeze_extension.sql` | CREATE | `freeze_program(..., p_extension BOOLEAN DEFAULT false, p_note TEXT DEFAULT NULL)`; días incluidos sin contar extensión; `freeze:note_required`; guarda `extension_days` y `note` |
| `supabase/tests/programs_freeze_extension.test.sql` | CREATE | Extensión aprobada, sin aprobar, sin nota, plan sin días incluidos, días incluidos que quedan |
| `src/core/types/index.ts` | UPDATE | `FreezePeriod.extensionDays?`, `FreezePeriod.note?` |
| `src/core/types/supabase.ts` | UPDATE | Tipo de fila con `extension_days` y `note` |
| `src/core/mappers/ProgramMapper.ts` | UPDATE | `extension_days`/`note` ↔ `extensionDays`/`note` |
| `src/core/types/errors.ts` | UPDATE | `note_required`; mensaje de `too_many_days` menciona la extensión |
| `src/core/utils/planEligibility.ts` | UPDATE | `frozenDaysUsed` cuenta solo días incluidos; `freezeError(..., extension?)`; `freezeExtensionDays` |
| `src/core/repositories/index.ts` | UPDATE | `freeze(id, start, days, extension?)` |
| `src/core/services/SupabaseDataService.ts` | UPDATE | Envía `p_extension` y `p_note` solo con extensión |
| `src/core/repositories/localStorage.ts` | UPDATE | Mismo cálculo que la base |
| `src/core/models/ProgramModel.ts` | UPDATE | `freezeProgram(..., extension?)` |
| `src/core/view-models/ProgramViewModel.ts` | UPDATE | `freezeProgram(..., extension?)` |
| `src/components/trainer/FreezeProgramModal.tsx` | UPDATE | Campo "Hasta", sección de extensión (casilla + nota) cuando los días pasan lo incluido |
| `src/components/trainer/ProgramListView.tsx` | UPDATE | Botón siempre en planes en curso; texto de días incluidos; periodo con días de extensión |
| Tests unitarios de los archivos anteriores | UPDATE | Casos nuevos |
| `.claude/tdd/planes-entrenamiento-hito-11.tdd.md` | CREATE | Evidencia TDD |

## Tasks
### Task 1: Base de datos
- **Action**: Prueba SQL nueva (RED), luego migración que reemplaza `freeze_program` (DROP de la firma de 3 argumentos y CREATE con 5, 2 con valor por defecto, para que las llamadas actuales sigan funcionando). Conserva la promoción del inicio manual del hito 10.
- **Mirror**: `20261218000000_programs_manual_start.sql`, `programs_freeze.test.sql`
- **Validate**: `npm run test:db` contra Postgres local

### Task 2: Dominio y datos
- **Action**: Tipos, mapper, `freezeError`/`frozenDaysUsed`/`freezeExtensionDays`, repositorios Supabase y local, modelo y view model.
- **Mirror**: reglas de `freezeError` en el mismo orden que la base
- **Validate**: `npx vitest run tests/unit/core`

### Task 3: Interfaz del entrenador
- **Action**: `FreezeProgramModal` con "Hasta" sincronizado, casilla `freeze-extension-approve`, nota `freeze-input-note` (máx. 200, con ayuda para no escribir detalles médicos), aviso de días de extensión y nuevo fin; `ProgramListView` con botón en todo plan en curso y periodo con extensión.
- **Mirror**: `FreezeProgramModal.tsx`, `RenewProgramModal.tsx`
- **Validate**: `npx vitest run tests/unit/components/trainer`

### Task 4: Documentación y entrega
- **Action**: Informe TDD, fila 11 del PRD a complete, PR, integración y verificación del despliegue.
- **Validate**: `npm run validate`, CI del PR, workflows de migración y funciones en main

## Validation
```bash
npm run validate
TEST_DATABASE_URL='postgresql://postgres@localhost:54329/postgres?host=/tmp/pgt2' npm run test:db
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| Cambiar la firma de `freeze_program` rompe llamadas existentes | Low | DROP + CREATE con valores por defecto; las pruebas SQL de hitos 4 y 10 siguen llamando con 3 argumentos |
| La nota termina guardando datos de salud | Medium | Nota opcionalmente breve con ayuda "sin detalles médicos"; no se muestra al cliente |
| Extensiones sin tope (error de tipeo con muchos días) | Medium | Vista previa del último día y del nuevo fin antes de confirmar; máximo queda como pregunta abierta al gimnasio |
| Periodos guardados antes no tienen `extension_days` | Low | Se lee como 0 |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
