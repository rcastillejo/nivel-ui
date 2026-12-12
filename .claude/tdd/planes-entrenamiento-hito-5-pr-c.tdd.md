# TDD: Planes de entrenamiento, hito 5, PR C (pantallas del plan dúo)

**Source plan**: `.claude/plans/planes-entrenamiento-hito-5.plan.md` (Task 3)
**Source PRD**: `.claude/prds/planes-entrenamiento.prd.md` (hito 5, Plan dúo)
**Base**: `main` con PR #237 (datos) y PR #238 (reglas en modelos) integrados.

## User journeys
- Como entrenador, quiero marcar "Plan dúo" al registrar un plan Mensual o Trimestral y escribir el nombre del acompañante, para que el representante y su acompañante entrenen con un solo plan.
- Como entrenador, quiero ver en la lista de planes cuáles son dúo y con quién entrena el representante.
- Como entrenador, quiero ver en mis citas cuáles son dúo, con el acompañante, y que el aforo del gym cuente 2 cupos por cita dúo.
- Como cliente representante, quiero ver en mis citas que la cita es dúo.
- Como cliente con plan dúo, si intento reservar en el gabinete, quiero un mensaje claro de que el dúo es solo para el gym.

## Interpretación del plan
- El formulario sigue pidiendo un cliente; con el dúo marcado debe ser exactamente uno (el representante). El acompañante no tiene cuenta y va por nombre (opcional, hasta 80 caracteres, el mismo límite de la base).
- Cambiar a Bimestral u Otro desmarca el dúo y borra el nombre, porque la base solo admite dúo mensual o trimestral.
- `TrainerAppointments` obtiene el nombre del acompañante del plan de la cita (`booking.programId`), cargando los planes del entrenador conectado.
- El mensaje `gym_only` ya viaja como mensaje del servidor (409) hasta `BookingViewModel.error`; se agrega una prueba que lo fija.
- `DUO_PLAN_TYPES` y `COMPANION_NAME_MAX` se exportan desde `ProgramModel` para no duplicar las reglas en la vista.

## Task report
| Tarea | Resumen | Comando | Evidencia |
|---|---|---|---|
| RED | Pruebas nuevas de dúo en `ProgramViewModel`, `CreateProgramForm`, `ProgramListView`, `TrainerAppointments`, `ClientAppointmentsView` y `BookingViewModel` | `npx vitest run tests/unit/components tests/unit/core/view-models` | `Test Files 5 failed \| 12 passed (17)`, `Tests 25 failed \| 283 passed (308)`; fallan por `setFormIsDuo is not a function`, testids `checkbox-duo`, `duo-label-*`, `appointment-duo-*` inexistentes, aforo `3/10` no encontrado y `EMPTY_FORM` sin `isDuo`/`companionName` |
| GREEN | Formulario, ViewModel, lista de planes, citas del entrenador y del cliente | mismo comando | `Test Files 17 passed (17)`, `Tests 308 passed (308)` |
| Suite completa | | `npx vitest run` | `Test Files 45 passed (45)`, `Tests 997 passed (997)` |
| Tipos | | `npx tsc --noEmit` | sin errores |
| Lint | | `npx eslint src tests` | 0 errores, 7 avisos (ya existentes) |
| Función de reservas | | `npm run build:functions` | `bookings: supabase/functions/bookings/index.js (264 KB)` |

La prueba de `BookingViewModel` para `gym_only` pasó desde el inicio: documenta un camino que ya funcionaba (el mensaje del servidor llega tal cual), no un cambio de código.

## Test specification
| # | What is guaranteed | Test file or command | Test type | Result | Evidence |
|---|---|---|---|---|---|
| 1 | El dúo solo se ofrece con Mensual o Trimestral | `ProgramViewModel.test.ts: el dúo se ofrece solo con Mensual o Trimestral` | unit | PASS | `npx vitest run` |
| 2 | Pasar a Bimestral u Otro quita el dúo y el acompañante | `ProgramViewModel.test.ts: cambiar a Bimestral u Otro quita el dúo y el acompañante` | unit | PASS | idem |
| 3 | El dúo exige exactamente un cliente | `ProgramViewModel.test.ts: el dúo pide exactamente un cliente: el representante` | unit | PASS | idem |
| 4 | El nombre sugerido dice "dúo" | `ProgramViewModel.test.ts: el nombre sugerido dice que es dúo` | unit | PASS | idem |
| 5 | Se registra `isDuo` y el acompañante recortado; sin acompañante no se envía nombre | `ProgramViewModel.test.ts: registra el plan dúo...`, `un dúo sin acompañante no envía nombre` | unit | PASS | idem |
| 6 | Casilla "Plan dúo" habilitada solo si el plan lo admite; el nombre del acompañante aparece al marcarla, opcional y con máximo 80 | `CreateProgramForm.test.tsx: plan dúo (hito 5)` | component | PASS | idem |
| 7 | Con dúo, la etiqueta dice "Cliente representante" y explica que cada cita cuenta para los dos | `CreateProgramForm.test.tsx: con el dúo se elige un solo cliente` | component | PASS | idem |
| 8 | La tarjeta y el historial de planes muestran "Dúo" y "con {acompañante}" | `ProgramListView.test.tsx: plan dúo (hito 5)` | component | PASS | idem |
| 9 | Las citas del entrenador marcan el dúo con el acompañante y cargan los planes del entrenador | `TrainerAppointments.test.tsx: citas dúo (hito 5)` | component | PASS | idem |
| 10 | En el aforo del gym de la agenda del entrenador una cita dúo cuenta 2 cupos | `TrainerAppointments.test.tsx: en el aforo del gym la cita dúo cuenta dos cupos` | component | PASS | idem |
| 11 | El cliente ve "Dúo" en sus citas | `ClientAppointmentsView.test.tsx: citas dúo (hito 5)` | component | PASS | idem |
| 12 | Reservar en el gabinete con plan dúo muestra "Tu plan dúo es solo para entrenamientos en el gym." | `BookingViewModel.test.ts: con un plan dúo, reservar en el gabinete...` | unit | PASS | idem |

## Coverage and known gaps
- El repositorio no tiene proveedor de cobertura configurado (`@vitest/coverage-*` no está instalado); no se agregó una dependencia nueva para esto.
- Sin prueba en navegador: las descargas de navegadores de Playwright están deshabilitadas en este entorno.
- Este PR no cambia SQL; las pruebas de base corren en CI ("Database tests").

## Merge evidence
- RED: 25 pruebas fallando por la funcionalidad faltante (ver tabla).
- GREEN: 997/997 en la suite completa, `tsc` limpio, `eslint` sin errores, función de reservas empaquetada.
- Se integra con squash; este informe conserva la evidencia.
