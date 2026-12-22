# Plan: Adopción app vs. chat — Hito 1, Línea base y reglas de convivencia

**Source PRD**: `.claude/prds/adopcion-app-vs-chat.prd.md`
**Selected Milestone**: 1 — Línea base y reglas de convivencia
**Complexity**: Small (solo documentación y protocolo de medición; sin migraciones ni código de producción)

## Summary
Antes de tocar el flujo hay que saber contra qué se compite: el mensaje de WhatsApp (1 mensaje, sin cuenta) y cuánto tarda hoy Diego en confirmar y contar. Este hito deja por escrito (a) la línea base de tiempo y pasos de la app frente al mensaje, con un protocolo de observación cronometrada reutilizable en los hitos 2, 2b y 5, y (b) las reglas de convivencia de canales durante la prueba piloto, que el PRD define como decisión de Ricardo (el chat sigue siendo válido; el entrenador registra a mano salvo que haya una forma más simple).

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Docs operativas | `docs/avisos-push.md`, `docs/seguridad-rpc.md` | Español, secciones con título claro, pasos y verificación; cita el PRD de origen en la introducción |
| Plan de solo docs | `.claude/plans/qa-produccion-lanzamiento-hito-7.plan.md` | Mismas secciones; validación con `typecheck && lint && vitest` aunque no cambie código |
| Nombre de plan por hito | `.claude/plans/avisos-reservas-hito-1.plan.md` | `{prd}-hito-{n}.plan.md` |
| Estado del PRD | `.claude/prds/qa-produccion-lanzamiento.prd.md:46-54` | Columna Status y celda Plan con la ruta del plan |
| Flujo actual de reserva | `src/components/BookingView.tsx`, `src/core/view-models/BookingViewModel.ts` | Fecha → hora por entrenador → zona → confirmar; el estado vive en el ViewModel |

No hay código existente que mida tiempos de uso ni orígenes de reserva (cliente vs. entrenador): se declara explícitamente y no se inventa un patrón. La instrumentación, si hiciera falta, es decisión de hitos posteriores.

## Files to Change
| File | Action | Why |
|---|---|---|
| `docs/adopcion-piloto.md` | CREATE | Línea base (app vs. mensaje), protocolo de observación cronometrada, reglas de convivencia de canales y plantillas de registro |
| `.claude/prds/adopcion-app-vs-chat.prd.md` | UPDATE | Hito 1 pasa a `in-progress` y su celda Plan apunta a este archivo; luego `complete` al cerrar |

## Tasks
### Task 1: Línea base de pasos y tiempo
- **Action**: documentar el recorrido actual del cliente habitual leyendo el código (login → fecha → hora por entrenador → zona → confirmar) con el conteo de toques por escenario: primer acceso, reserva de la hora de siempre con sesión abierta, cancelación/cambio. Contrastar con la línea base del chat (1 mensaje; 74 % con hora exacta). Dejar columnas vacías para los tiempos cronometrados.
- **Mirror**: estructura de `docs/avisos-push.md`; cifras del chat tomadas del PRD, sin recalcular.
- **Validate**: cada paso listado existe en `BookingView.tsx` / `BookingViewModel.ts` (revisión manual contra el código).

### Task 2: Protocolo de observación cronometrada
- **Action**: definir cómo medir con 5–8 clientes piloto y con Diego/JP: tarea exacta ("reserva tu hora de siempre"), qué cuenta como inicio/fin, dispositivo (iPhone/Android), si pidió ayuda por WhatsApp, y la tabla de registro. Incluir la medición del entrenador (contar y confirmar a mano hoy vs. registrar en la app) y las preguntas de entrevista previas (% de adopción que consideran éxito, perfil real del cliente, quiénes son los piloto) que el PRD deja abiertas.
- **Mirror**: métricas de la tabla "Success Metrics" del PRD (misma redacción, para que los resultados mapeen 1:1).
- **Validate**: cada métrica del PRD con "How measured" observacional tiene su fila en el protocolo.

### Task 3: Reglas de convivencia de canales
- **Action**: redactar las reglas durante la prueba: el chat sigue siendo canal válido; quién registra en la app lo que se avisa por chat (el entrenador, a mano, hasta el hito 2b); cómo evitar duplicados (si el cliente ya reservó en la app, el aviso por chat no se vuelve a registrar; el entrenador revisa la app antes de contar) y huecos; cómo se tratan cancelaciones informales; cierres y feriados siguen avisándose por el grupo hasta que se resuelva la pregunta abierta. Dejar marcado como TBD lo que el PRD aún no decide (aviso a Diego por reserva, horas intermedias, acompañante).
- **Mirror**: formato de reglas cortas y accionables de `docs/ambientes.md`.
- **Validate**: las reglas no contradicen las decisiones de Ricardo del 2026-12-18 ni los "Out of scope" del PRD; las preguntas abiertas quedan listadas, no resueltas por suposición.

### Task 4: Estado del PRD
- **Action**: marcar el hito 1 `in-progress` con la ruta de este plan en el PRD. Al cerrar el hito (tras confirmar las reglas con Diego y JP), marcarlo `complete`.
- **Validate**: la tabla de hitos del PRD conserva el formato; solo cambia la fila 1.

## Validation
```bash
npm run typecheck && npm run lint && npx vitest run
```
(No cambia código; se corre para confirmar que el árbol sigue verde.)

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| Medir con pocos clientes y sacar conclusiones débiles | Media | El protocolo declara que es observación cualitativa de 5–8 clientes; no se promedian como estadística |
| Las reglas de convivencia las impone el repo y Diego/JP no las aceptan | Media | Las reglas quedan como propuesta hasta confirmarlas con Diego y JP (supuesto del PRD por validar) |
| La línea base de pasos se desactualiza al cambiar el flujo en el hito 2 | Alta | El documento fecha la medición y el hito 2 la repite con el mismo protocolo |
| Mezclar el flujo social del grupo con el de reservas | Baja | Las reglas limitan el alcance a avisos de asistencia, cancelación y cambio |

## Acceptance
- [ ] `docs/adopcion-piloto.md` creado con línea base, protocolo y reglas de convivencia
- [ ] Cada métrica observacional del PRD tiene fila de registro
- [ ] Preguntas abiertas del PRD listadas sin resolver por suposición
- [ ] Hito 1 en `in-progress` en el PRD con la ruta del plan
- [ ] Validación pasa
- [ ] Patrones mirrored, no reinventados
