# TDD: Guía de primeros pasos — hito 2 (entrenador y administrador)

**Source plan**: `.claude/plans/guia-primeros-pasos-hito-2.plan.md`
**PR**: #287 (rama `feat/guia-primeros-pasos-hito-2`)

## User journeys
- Como entrenador nuevo, quiero ver qué me falta dejar listo (disponibilidad, planes, citas, avisos), para que mis clientes puedan reservarme sin pedir ayuda.
- Como administrador del gimnasio, quiero que la guía me recuerde revisar el horario del gimnasio y el ajuste de exigir plan, para dejar el gimnasio listo.
- Como entrenador cuya cuenta no está vinculada a la lista de entrenadores, quiero saber que debo pedir al administrador que me habilite, en vez de ver pasos que no puedo cumplir.

## Task report
| Task | Resumen | Validación | Evidencia |
|---|---|---|---|
| 1 Model | `trainerSteps` y `scheduleHasAvailability` | CI Validate (vitest) | RED: `model.trainerSteps is not a function` (10), `model.scheduleHasAvailability is not a function` (3). GREEN: pasan |
| 2 Store y VM | ids nuevos; `setTrainerFacts`, `hasAvailability`, `steps` por perfil | CI Validate | RED: `vm.setTrainerFacts is not a function` (3) y el store descartaba los ids nuevos. GREEN: pasan |
| 3 Componente | `TrainerOnboarding` arma hechos y lleva cada paso a su pestaña | CI Validate | RED: `Failed to resolve import "@/components/trainer/TrainerOnboarding"`. GREEN: pasan |
| 4 Panel | guía antes de las pestañas; abrir Citas, Horario o Ajustes marca visto; foco al contenido | CI Validate | RED: `expected "spy" to be called with arguments: [ 'appointments' ]`. GREEN: pasan |
| 5 E2E | `e2e-supabase/guia-entrenador.spec.ts` | CI E2E (Supabase local) | GREEN: `24 passed (51.1s)` (incluye los 2 casos de guia-entrenador) |

RED (commit `test:` de la rama, Validate): `Test Files 5 failed | 90 passed (95)`.
GREEN (commit `5bc153a`, Validate): `Test Files 95 passed (95)`, `Tests 1694 passed (1694)`, lint `0 errors, 8 warnings` (advertencias previas), build correcto.

## Test specification
| # | Qué se garantiza | Prueba | Tipo |
|---|---|---|---|
| 1 | El entrenador ve disponibilidad, planes, citas y avisos en ese orden | `OnboardingModel.test.ts: devuelve los cuatro pasos del entrenador en orden` | unit |
| 2 | El administrador ve además horario del gimnasio y ajustes de reservas | `OnboardingModel.test.ts: un administrador ve además…` | unit |
| 3 | Una cuenta sin vínculo solo ve pedir al administrador que la habilite | `OnboardingModel.test.ts`, `TrainerOnboarding.test.tsx` | unit |
| 4 | Disponibilidad hecha solo con al menos una hora abierta; vuelve a pendiente sin horas | `OnboardingModel.test.ts: paso de la disponibilidad`, `scheduleHasAvailability` | unit |
| 5 | Planes: pendiente con aviso de que el cliente debe entrar una vez; hecho con un plan | `OnboardingModel.test.ts: paso de los planes` | unit |
| 6 | Citas, horario y ajustes cuentan como hechos al abrirse | `OnboardingModel.test.ts`, `TrainerDashboard.test.tsx` | unit |
| 7 | Un error de red no muestra pasos inventados | `TrainerOnboarding.test.tsx: si la carga falla por otra razón…` | unit |
| 8 | Cada acción abre la pestaña correcta y el foco va a su contenido | `TrainerOnboarding.test.tsx: cada paso lleva a su pestaña`, `TrainerDashboard.test.tsx: la guía cambia a la pestaña…` | unit |
| 9 | La guía se abre sola una vez y los pasos cambian con los datos | `OnboardingViewModel.test.ts: perfil de entrenador` | unit |
| 10 | Los pasos vistos del entrenador se conservan en el dispositivo | `LocalOnboardingStateStore.test.ts` | unit |
| 11 | Flujo real: entrenador nuevo, Ir a Planes, Ver mis citas; admin con una hora disponible y Revisar ajustes | `e2e-supabase/guia-entrenador.spec.ts` | E2E |

## Coverage and known gaps
- Cobertura no medida (las pruebas corren solo en CI; no se instalaron dependencias en esta sesión).
- La disponibilidad se lee desde el lunes de esta semana, así que una hora de un día ya pasado de esta semana cuenta como disponible (riesgo aceptado en el plan).
- No probado en un navegador real fuera de CI ni con lector de pantalla.
