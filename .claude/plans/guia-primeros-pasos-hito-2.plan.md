# Plan: Guía de primeros pasos — Guía del entrenador y del administrador

**Source PRD**: .claude/prds/guia-primeros-pasos.prd.md
**Selected Milestone**: 2 — Guía del entrenador y del administrador
**Complexity**: Medium

## Summary
El entrenador ve en su panel, entre el encabezado y las pestañas, el mismo acceso "Primeros pasos" del cliente con sus propios pasos: marcar su disponibilidad (hecho solo si tiene al menos una hora disponible desde esta semana), registrar al menos un plan (avisando que el cliente debe entrar una vez antes de aparecer), revisar sus citas y activar avisos en este celular. Un administrador (gym_admins) ve además "Revisa el horario del gimnasio" y "Decide si se exige plan para reservar", que cuentan como hechos al abrir su pestaña. Cada acción cambia a la pestaña correcta del panel. Una cuenta de entrenador sin vínculo con la lista de entrenadores ve un único paso que le pide al administrador que la habilite. Se reutiliza el Model, el VM, el store y el componente del hito 1.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `src/core/models/OnboardingModel.ts:9` | `clientSteps(facts, seen)` puro; el entrenador suma `trainerSteps(facts, seen)` con el mismo formato de paso |
| Types | `src/core/types/index.ts` (`ClientOnboardingFacts`) | Hechos de entrada como interfaz; nuevos ids y acciones extienden las uniones existentes |
| VM | `src/core/view-models/OnboardingViewModel.ts:36` | `setClientFacts` abre sola una vez; `setTrainerFacts` igual, y `steps` elige por perfil |
| Data access | `src/core/services/LocalOnboardingStateStore.ts` | Valida ids conocidos; los nuevos ids se agregan a su lista o se descartarían al leer |
| Component | `src/components/client/ClientOnboarding.tsx` | `observer` que carga datos con `Promise.allSettled`, calcula hechos en el render y los pasa al VM en un `useEffect` |
| Errors | `src/core/view-models/TrainerViewModel.ts:86` | "No se encontró un entrenador asociado": solo ese caso cuenta como cuenta sin vínculo; otro error deja la guía sin datos (no muestra pasos falsos) |
| Page | `src/app/trainer/page.tsx:21` | La pestaña vive en `useState<TrainerView>`; la guía recibe `onNavigate(view)` en vez de duplicar el estado |
| Tests | `tests/unit/components/client/ClientOnboarding.test.tsx` | Hooks del provider con `vi.mock`, VM real de la guía con store falso |
| Tests página | `tests/unit/app/TrainerDashboard.test.tsx` | Componentes de pestañas reemplazados con `vi.mock` |
| E2E | `e2e-supabase/guia-cliente.spec.ts`, `support/accounts.ts` (`grantGymAdmin`), `support/schedule.ts` (`seedTrainerSlot`) | Cuentas temporales de entrenador contra Supabase local |

## Files to Change
| File | Action | Why |
|---|---|---|
| `src/core/types/index.ts` | UPDATE | Ids `availability`, `programs`, `gym-hours`, `booking-settings`, `trainer-link`; acciones `go-availability`, `go-programs`, `go-gym-hours`, `go-booking-settings`; `TrainerOnboardingFacts { linked, hasAvailability, programCount, isAdmin, notifications }` |
| `src/core/models/OnboardingModel.ts` | UPDATE | `trainerSteps(facts, seen)` y `scheduleHasAvailability(schedule)`; el paso de avisos se comparte con textos del entrenador |
| `src/core/services/LocalOnboardingStateStore.ts` | UPDATE | Aceptar los nuevos ids al leer |
| `src/core/view-models/OnboardingViewModel.ts` | UPDATE | `setTrainerFacts`, `isReady` y `steps` según el perfil iniciado |
| `src/components/trainer/TrainerOnboarding.tsx` | CREATE | Carga entrenador y sus planes, arma los hechos, resuelve acciones con `onNavigate` y marca vistos |
| `src/app/trainer/page.tsx` | UPDATE | Muestra la guía, le pasa `onNavigate`; abrir Citas, Horario o Ajustes desde su pestaña también los marca vistos; el panel de la pestaña recibe foco tras navegar desde la guía |
| `tests/unit/core/models/OnboardingModel.test.ts` | UPDATE | Pasos del entrenador y del administrador, cuenta sin vínculo, disponibilidad vacía |
| `tests/unit/core/services/LocalOnboardingStateStore.test.ts` | UPDATE | Los ids nuevos se conservan al leer |
| `tests/unit/core/view-models/OnboardingViewModel.test.ts` | UPDATE | `setTrainerFacts` abre sola una vez y los pasos cambian con los hechos |
| `tests/unit/components/trainer/TrainerOnboarding.test.tsx` | CREATE | Carga, cuenta sin vínculo, acciones cambian de pestaña, admin ve dos pasos más |
| `tests/unit/app/TrainerDashboard.test.tsx` | UPDATE | Mock de la guía; abrir citas marca visto; la acción de la guía cambia la pestaña |
| `e2e-supabase/guia-entrenador.spec.ts` | CREATE | Entrenador nuevo ve disponibilidad pendiente y "Ir a Planes" abre Planes; con una hora disponible queda hecho; admin ve sus dos pasos |
| `.claude/prds/guia-primeros-pasos.prd.md` | UPDATE | Fila 2 en progreso con este plan; completa al integrar |

## Tasks
### Task 1: Reglas del entrenador en el Model
- **Action**: `trainerSteps`: sin vínculo → un único paso `trainer-link` pendiente sin acción ("Pide al administrador que habilite tu cuenta de entrenador"). Con vínculo: `availability` (hecho si `hasAvailability`, acción `go-availability`), `programs` (hecho si `programCount > 0`, texto sobre que el cliente entre una vez, acción `go-programs`), `appointments` (visto → hecho, `go-appointments`), avisos como en el cliente, y si `isAdmin`: `gym-hours` y `booking-settings` (vistos → hecho). `scheduleHasAvailability(null | schedule)` = alguna hora disponible.
- **Mirror**: `clientSteps` y sus pasos privados.
- **Validate**: `npm run test:run -- OnboardingModel`

### Task 2: Store y VM
- **Action**: agregar ids al store; `setTrainerFacts` con la misma regla de abrir sola; `steps` por perfil.
- **Mirror**: `setClientFacts`.
- **Validate**: `npm run test:run -- Onboarding`

### Task 3: Componente del entrenador
- **Action**: `TrainerOnboarding({ onNavigate })`: `start(userId, 'trainer')`, carga `trainerVM.loadCurrentTrainer` y luego `programVM.loadPrograms(trainerId)`; hechos reactivos (guardar disponibilidad o crear un plan actualiza el paso); acciones: `go-availability` → `schedule`, `go-programs` → `programs`, `go-appointments` → `appointments` + visto, `go-gym-hours` → `hours` + visto, `go-booking-settings` → `settings` + visto, `enable-notifications` → `notificationsVM.enable()`.
- **Mirror**: `ClientOnboarding`.
- **Validate**: `npm run test:run -- TrainerOnboarding`

### Task 4: Panel del entrenador
- **Action**: insertar la guía antes de las pestañas; `navigate(view)` cambia la pestaña, marca vistos los que se comprueban al abrirse y lleva el foco al panel (`id="trainer-panel"`, `tabIndex={-1}`).
- **Mirror**: `src/app/client/page.tsx` y las secciones con foco del hito 1.
- **Validate**: `npm run test:run -- TrainerDashboard`

### Task 5: E2E
- **Action**: `guia-entrenador.spec.ts` con cuenta temporal de entrenador; segundo caso con `seedTrainerSlot` y `grantGymAdmin`.
- **Mirror**: `guia-cliente.spec.ts`.
- **Validate**: workflow `e2e.yml` en el PR.

## Validation
```bash
npm run test:run
npm run lint
npm run build
# E2E (Supabase local) en CI: e2e.yml
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| La disponibilidad se lee por día de la semana desde el lunes actual, así que una hora de un día ya pasado de esta semana cuenta como disponible | Medium | Aceptado: la semana actual es lo que el panel muestra; el paso vuelve a pendiente cuando no queda ninguna hora guardada desde esta semana |
| La lista de planes del VM es compartida con la pestaña Planes | Low | Se carga con el mismo `loadPrograms(trainerId)` que usa la pestaña, sin filtros distintos |
| Un error de red se confunde con cuenta sin vínculo | Medium | Solo el mensaje "No se encontró un entrenador asociado" cuenta como sin vínculo; otro error deja la guía sin datos |
| El permiso de administrador llega después de los demás datos | Medium | Los pasos son reactivos; los dos pasos de admin aparecen al llegar `isAdmin` |
| Varios hilos tocan `src/app/trainer/page.tsx` | Medium | Cambios pequeños; merge de main antes de integrar |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
