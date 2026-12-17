# Plan: Textos y contadores del cliente

**Source PRD**: `.claude/prds/qa-produccion-lanzamiento.prd.md`
**Selected Milestone**: 2 — Textos y contadores del cliente
**Complexity**: Medium

## Summary
Cuatro correcciones en lo que ve el cliente. "Sesiones realizadas" deja de usar `usedSessions` (que es el saldo consumido por reservas, futuras incluidas) y pasa a contar citas confirmadas ya pasadas, con un dato nuevo derivado de las reservas. El aviso de reserva deja de prometer un correo que no se envía. La pluralización "sesiónes" se corrige con una utilidad única. El paso "Revisa tus citas" de la guía se marca al ver Mis citas por cualquier vía, con un solo punto de marcado.

## Decisiones (de las preguntas abiertas del PRD)
- **Sesión cumplida**: cita `confirmed` del plan cuyo día (`sessionDay`) es anterior a hoy (`planToday`). Es la misma regla de día que usa `countFutureBookings` (`>= hoy` es futura), así que ninguna cita queda contada en ambos lados. Las no asistidas cuentan, porque la sesión se consumió. Las canceladas no cuentan.
- **`usedSessions` no cambia**: sigue siendo el saldo (pendientes = total − usadas).
- **Aviso de reserva**: se quita la promesa del correo y se apunta a Mis citas, que sí existe. Cuando el hito 4 de avisos envíe correos se podrá reponer.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Model | `src/core/models/ProgramModel.ts:245` (`countFutureBookings`) | Recorre las reservas de los clientes del plan, filtra `programId` y `confirmed`, usa `sessionDay` y `planToday(this.now())` y deduplica por id |
| ViewModel | `src/core/view-models/ProgramViewModel.ts:166` (`loadActiveProgram`) | Carga en paralelo, descarta respuestas de cargas cruzadas con `activeProgramRequest` y muta con `runInAction` |
| Utilidad pura | `src/core/utils/planSummary.ts` | Funciones puras en `src/core/utils/` con tests en `tests/unit/core/utils` |
| Guía | `src/app/trainer/page.tsx:25` (`SEEN_ON_OPEN`) | La vista que se abre marca su paso como visto con `markSeen` |
| Tests Model | `tests/unit/core/models/ProgramModel.test.ts` (`countFutureBookings`) | Repositorio mockeado con `vi.fn` |
| Tests componente | `tests/unit/components/client/ClientProgramView.test.tsx` | `mockProgramVM` con los campos del ViewModel |

## Files to Change
| File | Action | Why |
|---|---|---|
| `src/core/models/ProgramModel.ts` | UPDATE | `countCompletedSessions(programId)` |
| `src/core/view-models/ProgramViewModel.ts` | UPDATE | `completedSessions` (observable) cargado con el plan activo |
| `src/components/ClientProgramView.tsx` | UPDATE | "Sesiones realizadas" usa `completedSessions`; plural correcto |
| `src/core/utils/plurals.ts` | CREATE | `sessionsLabel(n)`: "1 sesión" / "2 sesiones" |
| `src/components/TimeSelectionView.tsx` | UPDATE | Usa `sessionsLabel` (errata "sesiónes") |
| `src/components/SuccessModal.tsx` | UPDATE | Sin promesa de correo; apunta a Mis citas |
| `src/components/client/ClientAppointmentsView.tsx` | UPDATE | Al abrirse, inicia la guía del cliente y marca `appointments` |
| `src/components/client/ClientOnboarding.tsx` | UPDATE | Quita el `markSeen` de `go-appointments` (único punto: la vista) |
| `tests/unit/core/models/ProgramModel.test.ts` | UPDATE | `countCompletedSessions` |
| `tests/unit/core/view-models/ProgramViewModel.test.ts` | UPDATE | `completedSessions` se carga y falla con gracia |
| `tests/unit/core/utils/plurals.test.ts` | CREATE | Plural de sesiones |
| `tests/unit/components/client/ClientProgramView.test.tsx` | UPDATE | Etiqueta y contador |
| `tests/unit/components/TimeSelectionView.test.tsx` | UPDATE | Sin "sesiónes" |
| `tests/unit/components/client/ClientAppointmentsView.test.tsx` | UPDATE | Marca el paso al abrirse |
| `tests/unit/components/client/ClientOnboarding.test.tsx` | UPDATE | El paso ya no se marca desde la guía |
| `e2e-supabase/guia-cliente.spec.ts` | UPDATE | El paso se completa entrando por Mis citas y tras recargar |
| `.claude/prds/qa-produccion-lanzamiento.prd.md` | UPDATE | Estado de los milestones 1 y 2 |

## Tasks
### Task 1: `sessionsLabel` (RED → GREEN)
- **Action**: utilidad pura con singular y plural correctos.
- **Validate**: `npx vitest run tests/unit/core/utils/plurals.test.ts`

### Task 2: `countCompletedSessions` en el Model
- **Action**: confirmadas del plan con `sessionDay < hoy`, sin duplicar por cliente (planes dúo), sin canceladas ni futuras.
- **Mirror**: `countFutureBookings`.
- **Validate**: tests del Model.

### Task 3: ViewModel
- **Action**: `completedSessions: number | null`; `loadActiveProgram` lo carga tras resolver el plan; si el conteo falla queda `null` y no afecta al resto.
- **Validate**: tests del ViewModel.

### Task 4: Vista de Mi Plan y textos
- **Action**: "Sesiones realizadas" muestra `completedSessions` (con "—" si es `null`); plural con `sessionsLabel` en `ClientProgramView` y `TimeSelectionView`; `SuccessModal` sin promesa de correo.
- **Validate**: tests de componentes.

### Task 5: Paso "Revisa tus citas"
- **Action**: `ClientAppointmentsView` llama a `onboarding.start(userId, 'client')` (idempotente) y `markSeen('appointments')` al abrirse; se quita el `markSeen` de la acción de la guía.
- **Validate**: tests de componente y E2E.

## Validation
```bash
npm run typecheck && npm run lint && npx vitest run && npm run build
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| Otras pantallas usan `usedSessions` como "realizadas" | Media | Solo cambia `ClientProgramView`; el entrenador sigue viendo el saldo ("usadas") |
| `start()` en la vista de citas pisa el estado de la guía | Baja | `start` es idempotente por clave; el test comprueba que se conserva lo visto |
| Un conteo lento retrasa Mi Plan | Baja | Se carga en la misma tanda y no bloquea el plan si falla |

## Acceptance
- [ ] "Sesiones realizadas" no cuenta reservas futuras ni canceladas
- [ ] El aviso de reserva no promete correos
- [ ] Sin "sesiónes" en ninguna pantalla
- [ ] El paso "Revisa tus citas" se completa por cualquier vía de entrada
- [ ] Validation passes
