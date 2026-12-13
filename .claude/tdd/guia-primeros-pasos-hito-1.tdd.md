# TDD: Guía de primeros pasos — hito 1 (guía del cliente)

**Source plan**: `.claude/plans/guia-primeros-pasos-hito-1.plan.md`
**PRD**: `.claude/prds/guia-primeros-pasos.prd.md`
**PR**: #284

Las pruebas corrieron en CI (workflow CI, job Validate, y workflow E2E); el contenedor de trabajo no tiene dependencias instaladas.

## User journeys
- Como cliente nuevo, quiero ver qué me falta para usar la app (plan, primera reserva, Mis citas, avisos), para empezar sin preguntar.
- Como cliente, quiero que cada paso me lleve a donde se hace, para no buscarlo.
- Como cliente, quiero cerrar la guía y que no vuelva a abrirse sola, sin perder el acceso ni el número de pendientes.

## Task report
| Plan task | Test target | RED (commit 1cd7500) | GREEN (commit d6b0ce7) |
|---|---|---|---|
| 1. Tipos y reglas (Model) | `tests/unit/core/models/OnboardingModel.test.ts` | FAIL: `Failed to resolve import "@/core/models/OnboardingModel"` | PASS |
| 2. Estado en el dispositivo | `tests/unit/core/services/LocalOnboardingStateStore.test.ts` | FAIL: `Failed to resolve import "@/core/services/LocalOnboardingStateStore"` | PASS |
| 3. OnboardingViewModel | `tests/unit/core/view-models/OnboardingViewModel.test.ts` | FAIL: `Failed to resolve import "@/core/view-models/OnboardingViewModel"` | PASS |
| 4. Componentes y página | `tests/unit/components/onboarding/OnboardingGuide.test.tsx`, `tests/unit/components/client/ClientOnboarding.test.tsx` | FAIL: módulos inexistentes | PASS |
| 5. E2E del cliente | `e2e-supabase/guia-cliente.spec.ts` | — (la app no compila sin la guía) | Ver corrida E2E del PR |

Comando en CI: `npm run test:run` (Validate). RED: `Test Files 5 failed | 85 passed (90)`. GREEN: `Test Files 90 passed (90)`, `Tests 1627 passed (1627)`; lint 0 errores; `next build` sin errores.

## Test specification
| # | What is guaranteed | Test | Type | Result |
|---|---|---|---|---|
| 1 | El cliente ve 4 pasos en orden: plan, primera reserva, Mis citas, avisos | OnboardingModel | unit | PASS |
| 2 | Plan en curso o por empezar = hecho; sin plan pide hablar con el entrenador; vencido pide renovarlo | OnboardingModel | unit | PASS |
| 3 | Con exigir plan y sin plan, la primera reserva queda "En espera" y no cuenta como pendiente | OnboardingModel | unit | PASS |
| 4 | Avisos: oculto/sin soporte no aparece; activados hecho; bloqueados informativo; iPhone sin instalar explica la pantalla de inicio | OnboardingModel | unit | PASS |
| 5 | Se abre sola solo con pendientes y si no se cerró en este dispositivo, y una sola vez | OnboardingModel, OnboardingViewModel | unit | PASS |
| 6 | Cerrar y pasos vistos se guardan por cuenta y perfil; datos dañados o sin almacenamiento no rompen la pantalla | LocalOnboardingStateStore, OnboardingViewModel | unit | PASS |
| 7 | El acceso dice "N pendientes" (singular/plural, "todo listo", sin número mientras carga) con `aria-expanded` | OnboardingGuide | component | PASS |
| 8 | Panel con título (recibe el foco), avance "X de Y listos" y botón por paso; "Cerrar guía" | OnboardingGuide | component | PASS |
| 9 | La guía usa los datos reales: carga plan, citas y exigir plan; marca hechos con plan y cita | ClientOnboarding | component | PASS |
| 10 | Acciones: activar avisos, ir a Mis citas (marca visto), llevar a la sección de reserva con foco | ClientOnboarding | component | PASS |
| 11 | Cliente nuevo ve la guía, la cierra, no se reabre sola tras recargar y puede reabrirla; ir a Mis citas deja el paso hecho | guia-cliente.spec.ts | E2E | ver PR |

## Coverage and known gaps
- No se midió cobertura (el CI no tiene paso de cobertura).
- No probado en un navegador real fuera de CI: lectores de pantalla, iPhone instalado como app.
- El paso de reservar tras una reserva nueva se actualiza recargando las citas al aparecer el aviso de éxito; cubierto solo por la lógica, no por E2E.

## Merge evidence
RED: commit `1cd7500` (solo pruebas) falló en Validate por módulos inexistentes. GREEN: commit `d6b0ce7` pasó Validate. Este resumen se conserva aquí porque el PR se integra con squash.
