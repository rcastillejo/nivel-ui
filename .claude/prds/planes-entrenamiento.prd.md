# Planes de entrenamiento

## Problem
Diego y JP, entrenadores de Nivel Gym, venden planes mensuales, bimensuales, trimestrales y dúo de 8, 12 o 16 sesiones, pero en la app los registran a mano con fechas libres y sin catálogo. El sistema no aplica las reglas del negocio: no exige un plan vigente para reservar, no bloquea al agotar sesiones, no hace vencer los planes ni permite congelarlos. Sin esto, el control de sesiones y fechas sigue siendo manual y las reservas pueden quedar fuera de plan.

## Evidence
- 13 ago 2026, Diego: "tenemos planes mensuales, bimensuales trimestrales y duo y las sesiones son 8-12-16".
- 13 ago 2026, Diego: "nosotros tenemos que introducir manualmente… el plan adquirido"; pide dos desplegables y que el plan empiece con la primera sesión.
- 21 nov 2026, Diego: "debe estar activo para reservar", "debería bloquearse", "Debe terminar el plan para migrar a otro plan".
- 21 nov 2026, Diego: "mensuales tiene 7 días de freezing / bimensual 10 días / trimestrales 14 días".
- 21 nov 2026, JP: "se tendría que generar un bloqueo y reprogramación en fechas".
- Volumen de clientes y planes vendidos: Assumption — needs validation via entrevista con Diego y JP.

## Users
- **Primary**: entrenadores de Nivel Gym (Diego y JP) que venden un plan y lo registran en la app; lo dispara la venta o renovación de un plan, o un aviso de viaje o enfermedad del cliente.
- **Not for**: administración de precios y cobros; clientes que quieran comprar o congelar planes desde la app.

## Hypothesis
We believe **registrar planes por catálogo, con fechas automáticas, bloqueo de reservas sin plan vigente y freezing** will **eliminar el control manual de sesiones y fechas y las reservas fuera de plan** for **los entrenadores de Nivel Gym y sus clientes**.
We'll know we're right when **ninguna reserva nueva queda sin plan vigente y los planes se registran sin escribir fechas a mano**.

## Success Metrics
| Metric | Target | How measured |
|---|---|---|
| Reservas nuevas sin plan vigente | 0 | TBD — needs validation via consulta de reservas tras el lanzamiento |
| Planes registrados escribiendo fechas a mano | TBD — needs validation via entrevista con Diego y JP | Proporción de planes "Otro" frente al catálogo |

## Scope
**MVP** — Catálogo con dos desplegables (duración y sesiones) y opción "Otro"; plan pendiente hasta la primera reserva y fecha de fin calculada; bloqueo de reservas sin plan, sin sesiones o fuera de fechas; vencimiento al agotar sesiones o al llegar la fecha de fin; terminar un plan antes de pasar a otro; freezing de 7, 10 o 14 días registrado por el entrenador; plan dúo solo en el gym.

**Out of scope**
- Precios y cobros — no se pidió; el pago sigue fuera de la app.
- Freezing pedido por el cliente desde la app y aviso por correo — el cliente lo comunica por correo.
- Catálogo editable — los planes cambian poco.
- Registro de asistencia — no existe hoy.
- Reserva hecha por el entrenador en nombre del cliente — es otra iniciativa.
- Aforo del gym (#182 y #178) — se mantiene como está.

## Delivery Milestones
<!-- Business outcomes, not engineering tasks. /plan turns each into a plan. -->
<!-- Status: pending | in-progress | complete -->

| # | Milestone | Outcome | Status | Plan |
|---|---|---|---|---|
| 1 | Registrar plan por catálogo | El entrenador registra un plan con desplegables; queda pendiente hasta la primera reserva y su fecha de fin se calcula sola | pending | — |
| 2 | Reservar solo con plan vigente | Un cliente sin plan, sin sesiones o fuera de las fechas del plan no puede reservar; el plan vence al agotar sesiones o al llegar la fecha de fin | pending | — |
| 3 | Cambio de plan al terminar | Un cliente solo pasa a otro plan cuando el actual termina | pending | — |
| 4 | Freezing | El entrenador congela un plan 7, 10 o 14 días según su duración y las citas afectadas se bloquean o reprograman | pending | — |
| 5 | Plan dúo | Dos clientes comparten un plan y solo reservan en el gym | pending | — |

## Open Questions
- [ ] ¿Qué pasa con las sesiones no usadas al vencer el plan?
- [ ] ¿"Mensual" es un mes calendario o 30 días?
- [ ] ¿Cuánto plazo tiene el cliente para empezar el plan si no reserva?
- [ ] ¿El inicio es la fecha de la primera reserva o de la primera asistencia?
- [ ] Dúo: ¿las sesiones son compartidas o por persona? ¿Cuántos cupos ocupa?
- [ ] Freezing: ¿se puede partir en varios periodos? ¿Hay mínimo? ¿Quién lo registra? ¿Qué pasa con las citas ya reservadas?
- [ ] ¿Se puede dejar registrado el próximo plan antes de que termine el actual?
- [ ] Caso "Otro": ¿qué datos define el entrenador?
- [ ] ¿Qué se hace con los programas que ya existen?
- [ ] JP iba a enviar un audio sobre el freezing que no llegó al chat.

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Las respuestas del cliente a las preguntas abiertas cambian el alcance | Medium | Medium | Validarlas con Diego y JP antes de cerrar cada hito |
| Bloquear reservas deja sin reservar a clientes actuales sin plan cargado | High | High | Cargar los planes vigentes antes de activar el bloqueo y avisar a los entrenadores |
| La fecha de inicio cambia al cancelar o mover la primera reserva | Medium | Medium | TBD — needs validation via revisión de arquitectura |

---
*Status: DRAFT — requirements only. Implementation planning pending via /plan.*
