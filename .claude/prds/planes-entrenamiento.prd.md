# Planes de entrenamiento

## Problem
Diego y JP, entrenadores de Nivel Gym, venden planes mensuales, bimensuales, trimestrales y dúo de 8, 12 o 16 sesiones, pero en la app los registran a mano con fechas libres y sin catálogo. El sistema no aplica las reglas del negocio: no exige un plan vigente para reservar, no bloquea al agotar sesiones, no hace vencer los planes ni permite congelarlos. Sin esto, el control de sesiones y fechas sigue siendo manual y las reservas pueden quedar fuera de plan.

## Evidence
- 13 ago 2026, Diego: "tenemos planes mensuales, bimensuales trimestrales y duo y las sesiones son 8-12-16".
- 13 ago 2026, Diego: "nosotros tenemos que introducir manualmente… el plan adquirido"; pide dos desplegables y que la fecha de inicio sea la primera sesión del plan.
- 21 nov 2026, Diego: "debe estar activo para reservar", "debería bloquearse", "Debe terminar el plan para migrar a otro plan".
- 21 nov 2026, Diego: "mensuales tiene 7 días de freezing / bimensual 10 días / trimestrales 14 días"; el freezing se comunica por correo y solo por viajes o enfermedad.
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

Reglas de negocio del MVP:
- Un cliente tiene como máximo un plan pendiente, vigente o congelado a la vez.
- La fecha de inicio es la de la sesión reservada más temprana del plan. Mientras ninguna sesión haya ocurrido, cancelar o reprogramar recalcula el inicio y el fin; si se cancelan todas, el plan vuelve a pendiente. Cuando ocurre la primera sesión, el inicio queda fijo.
- Una sesión solo se puede reservar o reprogramar a una fecha dentro del periodo del plan y fuera de un congelamiento.
- Cancelar con la anticipación válida devuelve la sesión aunque fuera la última; el plan vuelve a vigente si sigue dentro de fechas.
- Al congelar, el fin se extiende los días congelados. Las citas dentro del congelamiento se cancelan, se devuelve la sesión y se avisa al cliente para que reserve de nuevo.
- Un plan pendiente no se puede congelar.
- Las fechas del plan se cuentan en la hora de Lima y el día de fin está incluido.

**Out of scope**
- Precios y cobros — no se pidió; el pago sigue fuera de la app.
- Freezing pedido por el cliente desde la app y aviso por correo — el cliente lo comunica por correo.
- Catálogo editable — los planes cambian poco.
- Registro de asistencia — no existe hoy.
- Reserva o reprogramación hecha por el entrenador en nombre del cliente — es otra iniciativa; tras un congelamiento el cliente reserva de nuevo.
- Aforo del gym (#182 y #178) — se mantiene como está.

## Delivery Milestones
<!-- Business outcomes, not engineering tasks. /plan turns each into a plan. -->
<!-- Status: pending | in-progress | complete -->

| # | Milestone | Outcome | Status | Plan |
|---|---|---|---|---|
| 1 | Registrar plan por catálogo | El entrenador registra un plan con desplegables (sin dúo todavía); queda pendiente hasta la primera reserva, que lo activa y empieza a descontar sesiones; cancelar o reprogramar esa reserva recalcula las fechas; un cliente no puede tener dos planes en curso | complete | `.claude/plans/planes-entrenamiento-hito-1.plan.md` |
| 2 | Reservar solo con plan vigente | Un cliente sin plan, sin sesiones o fuera de las fechas del plan no puede reservar ni reprogramar; el plan vence al agotar sesiones o al llegar la fecha de fin | complete | `.claude/plans/planes-entrenamiento-hito-2.plan.md` |
| 3 | Cambio de plan al terminar | Renovar ya no corta el plan actual ni fija 30 días; el entrenador puede terminar un plan antes de tiempo y el cliente pasa al siguiente solo cuando el actual termina | complete | `.claude/plans/planes-entrenamiento-hito-3.plan.md` |
| 4 | Freezing | El entrenador congela un plan vigente 7, 10 o 14 días según su duración; el fin se extiende y las citas afectadas se cancelan devolviendo la sesión | complete | `.claude/plans/planes-entrenamiento-hito-4.plan.md` |
| 5 | Plan dúo | El catálogo ofrece dúo; dos clientes comparten un plan y solo reservan en el gym | in-progress | `.claude/plans/planes-entrenamiento-hito-5.plan.md` |

## Open Questions
- [ ] ¿Qué pasa con las sesiones no usadas al vencer el plan?
- [ ] ¿"Mensual" es un mes calendario o 30 días?
- [ ] ¿Cuánto plazo tiene el cliente para empezar el plan si no reserva?
- [ ] ¿El inicio es la fecha de la primera reserva o de la primera asistencia?
- [ ] Dúo: ¿las sesiones son compartidas o por persona? ¿Cuántos cupos ocupa? ¿La primera reserva de cualquiera de los dos activa el plan?
- [ ] Freezing: ¿se puede partir en varios periodos? ¿Hay mínimo? ¿Quién lo registra? ¿Puede empezar en el pasado?
- [ ] ¿Se puede dejar registrado el próximo plan antes de que termine el actual?
- [ ] Caso "Otro": ¿qué datos define el entrenador?
- [ ] ¿Qué se hace con los programas que ya existen?
- [ ] ¿La validez del plan se mide por la fecha de la sesión o por el día en que se reserva?
- [ ] ¿Se puede reservar más allá del fin provisional mientras el plan está pendiente?
- [ ] ¿Qué pasa con las citas futuras cuando el entrenador termina o anula un plan antes de tiempo?
- [ ] JP iba a enviar un audio sobre el freezing que no llegó al chat.

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Las respuestas del cliente a las preguntas abiertas cambian el alcance | Medium | Medium | Validarlas con Diego y JP antes de cerrar cada hito |
| Bloquear reservas deja sin reservar a clientes actuales sin plan cargado | High | High | Cargar los planes vigentes antes de activar el bloqueo y avisar a los entrenadores |
| Programas actuales con fechas escritas a mano o ya vencidas bloquean a clientes que siguen pagando al activar el vencimiento | Medium | High | Revisar y corregir esas fechas antes del hito 2 |
| Hay reservas futuras fuera del periodo del nuevo plan | Medium | Medium | Listarlas antes de activar el bloqueo |
| El congelamiento cancela citas que el cliente no pidió cancelar | Medium | Medium | Avisar al cliente para que reserve de nuevo |

---
*Status: DRAFT — requirements only. Implementation planning pending via /plan.*
