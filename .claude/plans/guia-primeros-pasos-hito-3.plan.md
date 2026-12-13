# Plan: Guía de primeros pasos — Ayuda en pantallas vacías

**Source PRD**: .claude/prds/guia-primeros-pasos.prd.md
**Selected Milestone**: 3 — Ayuda en pantallas vacías
**Complexity**: Small

## Summary
Tres pantallas que hoy quedan vacías o mudas pasan a explicar qué pasa y qué hacer. El cliente sin plan ve en Mi Plan una tarjeta "Aún no tienes un plan" que le pide hablar con su entrenador y le recuerda que ya está registrado con su correo. Al elegir un día sin horas disponibles (al reservar y al mover una cita) aparece "No hay horas disponibles este día" con la razón probable y la invitación a elegir otro día. En Planes, la lista de clientes vacía explica que un cliente aparece después de entrar una vez a la app. Cada mensaje aparece solo cuando la carga terminó, para no mostrar un vacío falso.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Tarjeta | `src/components/ClientProgramView.tsx:27` | Tarjeta de plan vencido: `id="mi-plan"`, `tabIndex={-1}`, `data-testid="client-program-…"`, `bg-white rounded-xl shadow-lg p-4 sm:p-6` |
| Estado de carga | `src/components/trainer/CreateProgramForm.tsx:261` | Mensaje distinto mientras `isLoading`; el vacío se decide después |
| Mensaje de estado | `src/components/trainer/BusinessHoursEditor.tsx:101` | `<p role="status">` para avisos que no son errores |
| Errors | `src/core/view-models/ProgramViewModel.ts:160` | Si la carga falla, `error` queda con mensaje: no se muestra el vacío |
| Tests | `tests/unit/components/client/ClientProgramView.test.tsx`, `tests/unit/components/TimeSelectionView.test.tsx`, `tests/unit/components/trainer/CreateProgramForm.test.tsx` | VM del provider con `vi.mock`, props por `renderView` |
| E2E | `e2e-supabase/guia-cliente.spec.ts` | Cuenta temporal de cliente contra Supabase local |

## Files to Change
| File | Action | Why |
|---|---|---|
| `src/components/ClientProgramView.tsx` | UPDATE | Sin plan en curso ni vencido, y con la carga terminada sin error: tarjeta `client-program-none` |
| `src/components/TimeSelectionView.tsx` | UPDATE | Prop opcional `isLoadingSlots`; sin horas en ningún entrenador y sin carga: `no-slots-message` |
| `src/components/BookingView.tsx` | UPDATE | Pasa `isLoadingSlots={vm.isLoading}` |
| `src/components/client/RescheduleDialog.tsx` | UPDATE | Pasa `isLoadingSlots={vm.isLoading}` |
| `src/components/trainer/CreateProgramForm.tsx` | UPDATE | Lista vacía: explica que el cliente debe entrar una vez con su correo (`clients-empty`) |
| `tests/unit/components/client/ClientProgramView.test.tsx` | UPDATE | Tarjeta sin plan tras cargar; nada mientras carga o si falló |
| `tests/unit/components/TimeSelectionView.test.tsx` | UPDATE | Mensaje sin horas; nada mientras carga; nada si algún entrenador tiene horas |
| `tests/unit/components/trainer/CreateProgramForm.test.tsx` | UPDATE | Mensaje de lista vacía |
| `e2e-supabase/guia-cliente.spec.ts` | UPDATE | El cliente nuevo ve la tarjeta "Aún no tienes un plan" |
| `.claude/prds/guia-primeros-pasos.prd.md` | UPDATE | Fila 3 en progreso, luego completa |

## Tasks
### Task 1: Cliente sin plan
- **Action**: el componente espera a que termine su `loadActiveProgram` (estado local) y, sin plan en curso ni vencido y sin `error`, muestra la tarjeta.
- **Mirror**: tarjeta de plan vencido.
- **Validate**: `npm run test:run -- ClientProgramView`

### Task 2: Día sin horas
- **Action**: `isLoadingSlots` (por defecto `false`); si no carga y ningún entrenador tiene horas, mensaje con `role="status"`: "No hay horas disponibles este día. Puede que el gimnasio esté cerrado o que los entrenadores aún no marquen su disponibilidad. Elige otro día en el calendario."
- **Mirror**: `BusinessHoursEditor` (mensaje de estado).
- **Validate**: `npm run test:run -- TimeSelectionView`

### Task 3: Lista de clientes vacía
- **Action**: reemplazar "No hay clientes activos" por la explicación, solo sin error de carga.
- **Mirror**: mensaje de carga del mismo contenedor.
- **Validate**: `npm run test:run -- CreateProgramForm`

### Task 4: E2E
- **Action**: en `guia-cliente.spec.ts`, comprobar la tarjeta sin plan.
- **Validate**: `e2e.yml` en el PR.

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
| La tarjeta sin plan aparece un instante antes de que llegue el plan | Medium | Mostrarla solo cuando terminó la carga pedida por el componente |
| Otra prueba E2E espera que Mi Plan no exista sin plan | Low | Buscar `client-program` en e2e-supabase antes de integrar; CI E2E lo confirma |
| La tarjeta repite el texto de la guía | Low | Aceptado: la guía puede estar cerrada; la tarjeta es la ayuda en la pantalla misma |
| `ux-revision.spec.ts` exige márgenes y separación entre tarjetas | Medium | Misma clase de tarjeta que la de plan vencido |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
