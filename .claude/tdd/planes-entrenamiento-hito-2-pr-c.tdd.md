# TDD: planes de entrenamiento, hito 2, PR C (vistas y activación)

**Plan**: `.claude/plans/planes-entrenamiento-hito-2.plan.md` (Task 4 y Task 5)
**PRD**: `.claude/prds/planes-entrenamiento.prd.md`, hito 2 (queda `complete` con este PR)

## Recorridos
- Como entrenador, veo los planes vencidos en el historial como «Vencido», también los que pasaron su fin y la base de datos aún no marcó.
- Como entrenador, veo «Clientes sin plan en curso (n)» con sus nombres, para registrarles un plan antes de activar el bloqueo.
- Como cliente sin plan en curso, veo «Tu plan venció» con el nombre y el fin del plan, y que debo consultar con mi entrenador.
- Como entrenador, puedo registrar un plan nuevo a un cliente cuyo plan ya pasó su fin aunque siga marcado como vigente.

## Reporte por tarea
**Task 4 – vistas**
- Resumen: `statusOnDate` y `planToday` en `planEligibility.ts`; `ProgramModel` devuelve los planes con el estado a la fecha (reloj inyectable) y suma `getLatestExpiredProgram` y `getClientIdsWithoutOngoingPlan` (mira los planes de todos los entrenadores; la RLS deja leerlos a cualquier entrenador). `ProgramViewModel` gana `expiredProgram`, `clientsWithoutPlan` y `loadClientsWithoutPlan`. `ClientProgramView` muestra el aviso y `ProgramListView` la lista y la etiqueta «Vencido». El repositorio local usa `planToday` en vez de su propio cálculo del día.
- RED: `npx vitest run tests/unit/core/models/ProgramModel.test.ts tests/unit/core/utils/planEligibility.test.ts tests/unit/core/view-models/ProgramViewModel.test.ts tests/unit/components/client/ClientProgramView.test.tsx tests/unit/components/trainer/ProgramListView.test.tsx` → `Tests 18 failed | 114 passed (132)`.
- GREEN: `npx vitest run` → 43 archivos, 827 pruebas PASS. `npx tsc --noEmit` sin errores. `npm run lint` 0 errores (7 avisos previos). `npm run build` OK.

**Task 5 – documentar la activación**
- `DEVELOPMENT.md`, sección «Reservar solo con plan vigente (`BOOKINGS_REQUIRE_PLAN`)»: orden migración → función → pantalla, revisar la lista de clientes sin plan con los entrenadores antes de `supabase secrets set BOOKINGS_REQUIRE_PLAN=true`, y cómo apagarlo.

## Garantías
| # | Qué se garantiza | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 1 | Un vigente vence el día después de su fin; otros estados no cambian | `planEligibility.test.ts` statusOnDate | unit | PASS |
| 2 | «Hoy» es el día de Lima (02:00 UTC del 13 es el 12) | `planEligibility.test.ts` planToday | unit | PASS |
| 3 | Listas de planes con vencidos por fecha marcados como `expired` | `ProgramModel.test.ts` estado a la fecha | unit | PASS |
| 4 | Un plan vencido por fecha no es plan en curso ni vigente, y no impide registrar otro | idem | unit | PASS |
| 5 | El último plan vencido es el de fin más reciente; sin vencidos, null | idem | unit | PASS |
| 6 | Clientes sin plan en curso con cualquier entrenador (incluye dúo congelado como en curso) | idem | unit | PASS |
| 7 | El VM carga el plan vencido solo sin plan en curso; carga y error de la lista | `ProgramViewModel.test.ts` | unit | PASS |
| 8 | El cliente ve «Tu plan venció» con nombre, fin y a quién pedir la renovación; no con plan en curso | `ClientProgramView.test.tsx` | component | PASS |
| 9 | El entrenador ve «Vencido» en el historial y la lista «Clientes sin plan en curso (n)» con nombres | `ProgramListView.test.tsx` | component | PASS |
| 10 | La lista se pide con todos los clientes y, si no están cargados, se cargan | idem | component | PASS |

## Huecos conocidos
- El vencimiento por sesiones agotadas solo se muestra cuando la base de datos lo marca (al reservar o cancelar), porque depende de las citas; el vencimiento por fecha se muestra al momento.
- Sin prueba E2E en navegador (Playwright no corre aquí ni en CI).
- Activar `BOOKINGS_REQUIRE_PLAN` en producción es decisión de Ricardo; no se hizo.
