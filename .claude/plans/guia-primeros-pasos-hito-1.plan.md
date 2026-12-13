# Plan: Guía de primeros pasos — Guía del cliente

**Source PRD**: .claude/prds/guia-primeros-pasos.prd.md
**Selected Milestone**: 1 — Guía del cliente
**Complexity**: Medium

## Summary
El cliente ve en /client, encima de Mi Plan, un acceso fijo "Primeros pasos" con cuántos pasos le faltan y una guía con cuatro pasos (plan, primera reserva, mis citas, avisos) cuyo avance sale de sus datos reales. Cada paso lleva a su sección con un toque; la guía aparece sola mientras falten pasos y no la haya cerrado en ese dispositivo. El cálculo de pasos queda en un Model puro reutilizable por el hito 2 (entrenador) y el estado de la guía (cerrada, pasos vistos) se guarda en el dispositivo, sin cambios en la base.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `src/core/view-models/NotificationsViewModel.ts:13` | ViewModel MobX con `makeAutoObservable`, dependencias por constructor, `runInAction` tras await |
| Data access | `src/core/services/LocalPushSubscriptionRepository.ts` | Interfaz `I…` en `src/core/repositories/index.ts` e implementación local en `src/core/services/` |
| Wiring | `src/core/providers/ViewModelProvider.tsx:79` | El VM se crea en `useMemo` del provider y se expone con un hook `use…ViewModel` |
| Types | `src/core/types/index.ts:293` | Uniones de dominio con `type` (`PushStatus`) |
| Errors | `src/core/view-models/NotificationsViewModel.ts:96` | Lo que no es esencial (guardar en el dispositivo) nunca rompe la pantalla: se ignora el fallo |
| Component | `src/components/NotificationsToggle.tsx` | `observer`, datos solo desde el hook del VM, `data-testid` en lo que prueba E2E |
| Tests | `tests/unit/components/NotificationsToggle.test.tsx:6` | Vitest + Testing Library, el hook del provider se reemplaza con `vi.mock` |
| Tests VM | `tests/unit/core/view-models/NotificationsViewModel.test.ts` | VM con dobles de sus dependencias, Arrange-Act-Assert |
| E2E | `e2e-supabase/exigir-plan.spec.ts` | Playwright contra Supabase local con cuentas temporales |

## Files to Change
| File | Action | Why |
|---|---|---|
| `src/core/types/index.ts` | UPDATE | Tipos `OnboardingStep`, `OnboardingStepId`, `OnboardingStepStatus`, `OnboardingAction`, `ClientOnboardingFacts`, `OnboardingState` |
| `src/core/models/OnboardingModel.ts` | CREATE | Regla pura: pasos del cliente según sus datos y los pasos vistos; conteo de pendientes; cuándo abrir sola |
| `src/core/repositories/index.ts` | UPDATE | Interfaz `IOnboardingStateStore` (leer y guardar el estado de la guía por cuenta y perfil) |
| `src/core/services/LocalOnboardingStateStore.ts` | CREATE | Guarda el estado en el almacenamiento del navegador; si falla, se comporta como estado vacío |
| `src/core/view-models/OnboardingViewModel.ts` | CREATE | Abrir, cerrar, marcar visto, abrir sola, pasos y pendientes a partir de los datos que le pasan |
| `src/core/providers/ViewModelProvider.tsx` | UPDATE | Crear `onboardingVM` y exponer `useOnboardingViewModel` |
| `src/components/onboarding/OnboardingGuide.tsx` | CREATE | Acceso fijo con pendientes y panel de pasos accesible (región con título, foco al abrir y al cerrar, avance anunciado) |
| `src/components/client/ClientOnboarding.tsx` | CREATE | Junta los datos del cliente (plan, citas, exigir plan, avisos) y conecta las acciones de cada paso |
| `src/app/client/page.tsx` | UPDATE | Una línea: `<ClientOnboarding />` antes de `<ClientProgramView />` (no toca el encabezado) |
| `src/components/ClientProgramView.tsx`, `src/components/BookingView.tsx` | UPDATE | Solo un `id` en la raíz para que los pasos lleven a la sección |
| `tests/unit/core/models/OnboardingModel.test.ts` | CREATE | Reglas de pasos del cliente |
| `tests/unit/core/services/LocalOnboardingStateStore.test.ts` | CREATE | Lectura, escritura, datos dañados, almacenamiento no disponible |
| `tests/unit/core/view-models/OnboardingViewModel.test.ts` | CREATE | Abrir sola, cerrar, marcar visto, persistencia |
| `tests/unit/components/onboarding/OnboardingGuide.test.tsx` | CREATE | Render, acceso, foco, acciones |
| `tests/unit/components/client/ClientOnboarding.test.tsx` | CREATE | Datos del cliente → pasos, acción de avisos |
| `e2e-supabase/guia-cliente.spec.ts` | CREATE | Cliente nuevo ve la guía; tras reservar el paso queda hecho; cerrar y volver a abrir |

## Tasks
### Task 1: Tipos y reglas del cliente (Model)
- **Action**: `OnboardingModel.clientSteps(facts, seen)` devuelve, en orden: `plan` (hecho si tiene plan en curso o pendiente de inicio; sin plan, el texto dice que lo pida a su entrenador y que ya está registrado con su correo; con plan vencido, que lo renueve), `first-booking` (hecho con al menos una cita, futura o pasada; si exige plan y no tiene plan, queda `blocked` con el texto "primero tu plan"), `appointments` (hecho si fue visto), `notifications` (no aparece con `hidden` o `unsupported`; hecho con `on`; con `blocked` aparece como `info` y no cuenta; con `needs-install` explica agregar a la pantalla de inicio). `pendingCount(steps)` cuenta solo `pending`. `shouldAutoOpen(state, pending)` = pendientes > 0 y no cerrada.
- **Mirror**: lógica pura en Model, tipos en `src/core/types`.
- **Validate**: `npx vitest --run tests/unit/core/models/OnboardingModel.test.ts`

### Task 2: Estado de la guía en el dispositivo
- **Action**: `IOnboardingStateStore.load(key)` / `save(key, state)`; clave por id de cuenta y perfil. `LocalOnboardingStateStore` usa `localStorage` con prefijo `nivel.onboarding.`; datos dañados o sin almacenamiento → `{ dismissed: false, seen: [] }`, y `save` nunca lanza.
- **Mirror**: `LocalPushSubscriptionRepository`.
- **Validate**: `npx vitest --run tests/unit/core/services/LocalOnboardingStateStore.test.ts`

### Task 3: OnboardingViewModel
- **Action**: `start(userId, profile)` carga el estado; `setClientFacts(facts)` recalcula pasos; `isOpen` se pone en `true` una vez si corresponde abrir sola; `open()`, `close()` (guarda cerrada), `markSeen(id)` (guarda); `steps`, `pendingCount`, `doneCount`, `total`.
- **Mirror**: `NotificationsViewModel`.
- **Validate**: `npx vitest --run tests/unit/core/view-models/OnboardingViewModel.test.ts`

### Task 4: Componentes y página
- **Action**: `OnboardingGuide` (presentación: botón "Primeros pasos · N pendientes" con `aria-expanded`, panel con título, lista de pasos con estado en texto y botón de acción, "Cerrar guía"); `ClientOnboarding` carga citas y el ajuste "exigir plan", toma plan y avisos de sus VMs, y resuelve acciones: ir a la sección de plan o reserva (desplazamiento suave y foco), ir a Mis citas (marca visto), activar avisos (llama al VM de avisos). Agregar `id` a las raíces de Mi Plan y de la reserva y la línea en `client/page.tsx`.
- **Mirror**: `NotificationsToggle`, `ClientProgramView`.
- **Validate**: `npx vitest --run tests/unit/components`

### Task 5: E2E del cliente
- **Action**: con Supabase local: cliente nuevo sin plan ve la guía abierta con el paso de plan pendiente; con plan registrado y una reserva, los pasos plan y primera reserva quedan hechos; cerrar la guía y recargar → no se abre sola, el acceso sigue mostrando pendientes; volver a abrirla.
- **Mirror**: `e2e-supabase/exigir-plan.spec.ts`
- **Validate**: workflow `e2e.yml` en CI

## Validation
```bash
npm run validate        # vitest --run, tsc --noEmit, eslint
npm run build
npm run test:e2e:supabase -- guia-cliente   # en CI (e2e.yml)
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| Choque con el trabajo de márgenes y encabezados en `client/page.tsx` | Medium | Una sola línea fuera del encabezado; rebase sobre main antes de integrar |
| La guía aparece mientras el plan aún carga y marca pendiente de más | Medium | Calcular pasos solo cuando plan, citas y ajuste terminaron de cargar; mientras tanto el acceso no muestra número |
| `localStorage` no disponible (modo privado) | Low | El store se comporta como estado vacío y no lanza |
| Sin dependencias instaladas en el contenedor | High | Pruebas corren en CI (Validate, DB, E2E); RED y GREEN se registran con las corridas de CI |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
