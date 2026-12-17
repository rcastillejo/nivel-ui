# Plan: Alta de planes sin bloqueos

**Source PRD**: `.claude/prds/qa-produccion-lanzamiento.prd.md`
**Selected Milestone**: 1 — Alta de planes sin bloqueos
**Complexity**: Small

## Summary
Tras registrar un plan, el botón "Registrar plan" queda deshabilitado porque `createProgram()` llama a `resetForm()`, que vacía `trainerId`, y nada lo restablece. Al rechazar un segundo plan, el cliente solo tiene un plan pendiente (sin empezar) y recibe un mensaje sobre el "siguiente plan" que no corresponde. El mismo error aparece dos veces porque `ProgramListView` y `CreateProgramForm` muestran el mismo `programVM.error`, y el aviso verde del plan anterior no se limpia al fallar.

## Causas confirmadas
| Síntoma | Causa | Capa |
|---|---|---|
| Botón deshabilitado tras crear | `resetForm()` vacía `trainerId`; `canCreateProgram` pasa a `false` | ViewModel |
| Mensaje incorrecto | `validateNoPendingProgram` lanza `NextProgramAlreadyExistsError` aunque no haya plan iniciado | Model |
| Mensaje repetido | `programVM.error` se pinta en `ProgramListView` y en `CreateProgramForm`, ambos en la misma pantalla | ViewModel + Presentation |
| Aviso verde junto al error | el `catch` de `createProgram` no cierra `showSuccessModal` | ViewModel |

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Errors | `src/core/types/errors.ts:209` (`NextProgramAlreadyExistsError`) | Error de dominio con `clientId` y `clientName` y mensaje en español |
| Model | `src/core/models/ProgramModel.ts:400` (`validateNoPendingProgram`) | Validación privada que recorre los clientes y lanza el error de dominio |
| ViewModel | `src/core/view-models/ProgramViewModel.ts:184` (`createProgram`) | `try/catch` con `runInAction`; el ViewModel traduce el error a `string` |
| Tests | `tests/unit/core/view-models/ProgramViewModel.test.ts:289` | Modelo mockeado con `vi.fn`, helper `fillForm` |
| Tests Model | `tests/unit/core/models/ProgramModel.test.ts` | Reglas de negocio con errores de dominio |

## Files to Change
| File | Action | Why |
|---|---|---|
| `src/core/types/errors.ts` | UPDATE | Nuevo `PendingProgramNotStartedError` |
| `src/core/models/ProgramModel.ts` | UPDATE | Elegir el error según haya o no un plan ya iniciado |
| `src/core/view-models/ProgramViewModel.ts` | UPDATE | `resetForm()` conserva `trainerId`; `createError` propio; limpiar éxito al fallar; mensaje genérico para errores que no son de dominio |
| `src/components/trainer/CreateProgramForm.tsx` | UPDATE | Mostrar `createError`; quitar la duplicación en "Limpiar" |
| `tests/unit/core/models/ProgramModel.test.ts` | UPDATE | Casos de ambos errores |
| `tests/unit/core/view-models/ProgramViewModel.test.ts` | UPDATE | Alta doble, error tras éxito, éxito tras error, error genérico |
| `e2e-supabase/planes-base.spec.ts` | UPDATE | Dos altas seguidas sin recargar y rechazo con mensaje correcto |
| `.claude/prds/qa-produccion-lanzamiento.prd.md` | UPDATE | Estado del milestone 1 |

## Tasks
### Task 1: Error de dominio nuevo (test primero)
- **Action**: `PendingProgramNotStartedError`: "El cliente 'X' ya tiene un plan registrado que aún no empieza. Empezará con su primera reserva; no se puede registrar otro todavía".
- **Mirror**: `NextProgramAlreadyExistsError`.
- **Validate**: `npx vitest run tests/unit/core/models/ProgramModel.test.ts`

### Task 2: Regla en el Model
- **Action**: con un plan pendiente y sin plan iniciado (`active` o `frozen`) lanzar `PendingProgramNotStartedError`; con un plan iniciado y uno pendiente mantener `NextProgramAlreadyExistsError`.
- **Validate**: tests del Model.

### Task 3: ViewModel
- **Action**: `resetForm()` conserva `trainerId`; añadir `createError` y usarlo en `createProgram()`; al fallar, `closeSuccessModal()`; al reintentar, limpiar `createError`; solo los errores de dominio muestran su mensaje y el resto, "No se pudo registrar el plan. Inténtalo de nuevo".
- **Validate**: `npx vitest run tests/unit/core/view-models/ProgramViewModel.test.ts`

### Task 4: Componente
- **Action**: `CreateProgramForm` muestra `createError`; "Limpiar" llama a `resetForm()` y `clearCreateError()`. `ProgramListView` sigue mostrando `error`.
- **Validate**: `npm run typecheck && npm run lint`

### Task 5: Prueba funcional
- **Action**: en `e2e-supabase/planes-base.spec.ts`, dos altas seguidas con el botón habilitado, y un tercer intento rechazado con un solo mensaje y sin aviso verde.
- **Validate**: `npx playwright test -c playwright.supabase.config.ts planes-base` (necesita Supabase local; si no está disponible, se deja documentado).

## Validation
```bash
npm run typecheck && npm run lint && npx vitest run && npm run build
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| Otros tests asumen que `resetForm()` vacía `trainerId` | Media | Actualizar `EMPTY_FORM` en el test y buscar usos de `resetForm` |
| `RenewProgramModal` depende de `error` | Baja | No se toca `error`; solo se añade `createError` |

## Acceptance
- [ ] Dos altas seguidas sin recargar
- [ ] Mensaje correcto, único y sin aviso verde al fallar
- [ ] Ningún `err.message` de infraestructura llega a la UI
- [ ] Validation passes
