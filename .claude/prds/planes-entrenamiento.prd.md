# Planes de entrenamiento

## Problem
Diego y JP, entrenadores de Nivel Gym, venden planes mensuales, bimensuales, trimestrales y dúo de 8, 12 o 16 sesiones, pero en la app los registran a mano con fechas libres y sin catálogo. El sistema no aplica las reglas del negocio: no exige un plan vigente para reservar, no bloquea al agotar sesiones, no hace vencer los planes ni permite congelarlos. Sin esto, el control de sesiones y fechas sigue siendo manual y las reservas pueden quedar fuera de plan.

## Evidence
- 13 ago 2026, Diego: "tenemos planes mensuales, bimensuales trimestrales y duo y las sesiones son 8-12-16".
- 13 ago 2026, Diego: "nosotros tenemos que introducir manualmente… el plan adquirido"; pide dos desplegables y que la fecha de inicio sea la primera sesión del plan.
- 21 nov 2026, Diego: "debe estar activo para reservar", "debería bloquearse", "Debe terminar el plan para migrar a otro plan".
- 21 nov 2026, Diego: "mensuales tiene 7 días de freezing / bimensual 10 días / trimestrales 14 días"; el freezing se comunica por correo y solo por viajes o enfermedad.
- 21 nov 2026, JP: "se tendría que generar un bloqueo y reprogramación en fechas".
- 21 nov 2026, gimnasio (respuestas recogidas en el PR #218): el dúo es solo para entrenamientos en el gym y ocupa 2 cupos; las vistas son por entrenador.
- Volumen de clientes y planes vendidos: Assumption — needs validation via entrevista con Diego y JP.

## Users
- **Primary**: entrenadores de Nivel Gym (Diego y JP) que venden un plan y lo registran en la app; lo dispara la venta o renovación de un plan, o un aviso de viaje o enfermedad del cliente. También necesitan ver cuántos clientes tienen por plan y por cantidad de sesiones sin contarlos a mano.
- **Secondary**: clientes del gimnasio; en su pantalla solo cambia el nombre (Programa → Plan) y desaparece el recuadro de sesiones recomendadas.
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
**MVP** — Catálogo con dos desplegables (duración y sesiones) y opción "Otro"; plan pendiente hasta la primera reserva y fecha de fin calculada; bloqueo de reservas sin plan, sin sesiones o fuera de fechas; vencimiento al agotar sesiones o al llegar la fecha de fin; terminar un plan antes de pasar a otro; freezing de 7, 10 o 14 días registrado por el entrenador; plan dúo mensual o trimestral con un cliente representante y un acompañante opcional, solo en el gym; vistas del entrenador Plan → Sesiones → Clientes; en la pantalla del cliente, Programa pasa a llamarse Plan y se quita el recuadro de sesiones recomendadas.

Reglas de negocio del MVP:
- Un cliente tiene como máximo un plan pendiente, vigente o congelado a la vez.
- La fecha de inicio es la de la sesión reservada más temprana del plan. Mientras ninguna sesión haya ocurrido, cancelar o reprogramar recalcula el inicio y el fin; si se cancelan todas, el plan vuelve a pendiente. Cuando ocurre la primera sesión, el inicio queda fijo.
- Una sesión solo se puede reservar o reprogramar a una fecha dentro del periodo del plan y fuera de un congelamiento.
- Cancelar con la anticipación válida devuelve la sesión aunque fuera la última; el plan vuelve a vigente si sigue dentro de fechas.
- Al congelar, el fin se extiende los días congelados. Las citas dentro del congelamiento se cancelan, se devuelve la sesión y se avisa al cliente para que reserve de nuevo.
- Un plan pendiente no se puede congelar.
- Las fechas del plan se cuentan en la hora de Lima y el día de fin está incluido.
- Dúo: solo mensual (7 días de freezing) o trimestral (14 días). El plan es de un cliente registrado, el representante; del acompañante solo se guarda su nombre, que es opcional y no tiene cuenta. Las sesiones se cuentan al representante. Cada reserva cubre a ambas personas, ocupa 2 cupos y solo se puede hacer en el gym, no en el gabinete.
- Vistas del entrenador: (1) los planes del catálogo; (2) dentro de un plan, una tabla de sesiones y clientes (por ejemplo, 8 sesiones → 5 clientes); (3) dentro de un grupo de sesiones, la lista de clientes con sesiones tomadas sobre sesiones del plan. Un dúo es una sola fila con el representante y, si existe, el acompañante. Los planes "Otro" se agrupan por su total de sesiones. Cada entrenador ve solo sus clientes.

**Out of scope**
- Precios y cobros — no se pidió; el pago sigue fuera de la app.
- Freezing pedido por el cliente desde la app y aviso por correo — el cliente lo comunica por correo.
- Catálogo editable — los planes cambian poco.
- Registro de asistencia — no existe hoy.
- Reserva o reprogramación hecha por el entrenador en nombre del cliente — es otra iniciativa; tras un congelamiento el cliente reserva de nuevo.
- Aforo del gym (#182 y #178) — se mantiene como está.
- Acompañante del dúo como cliente registrado — el gimnasio lo definió como un nombre opcional.
- Vista general del gimnasio con todos los entrenadores — aumentaría la complejidad.
- Otros cambios en la pantalla del cliente — solo cambia el nombre y se quita el recuadro.

## Delivery Milestones
<!-- Business outcomes, not engineering tasks. /plan turns each into a plan. -->
<!-- Status: pending | in-progress | complete -->

| # | Milestone | Outcome | Status | Plan |
|---|---|---|---|---|
| 1 | Registrar plan por catálogo | El entrenador registra un plan con desplegables (sin dúo todavía); queda pendiente hasta la primera reserva, que lo activa y empieza a descontar sesiones; cancelar o reprogramar esa reserva recalcula las fechas; un cliente no puede tener dos planes en curso | complete | `.claude/plans/planes-entrenamiento-hito-1.plan.md` |
| 2 | Reservar solo con plan vigente | Un cliente sin plan, sin sesiones o fuera de las fechas del plan no puede reservar ni reprogramar; el plan vence al agotar sesiones o al llegar la fecha de fin | complete | `.claude/plans/planes-entrenamiento-hito-2.plan.md` |
| 3 | Cambio de plan al terminar | Renovar ya no corta el plan actual ni fija 30 días; el entrenador puede terminar un plan antes de tiempo y el cliente pasa al siguiente solo cuando el actual termina | complete | `.claude/plans/planes-entrenamiento-hito-3.plan.md` |
| 4 | Freezing | El entrenador congela un plan vigente 7, 10 o 14 días según su duración; el fin se extiende y las citas afectadas se cancelan devolviendo la sesión | complete | `.claude/plans/planes-entrenamiento-hito-4.plan.md` |
| 5 | Plan dúo | El catálogo ofrece dúo mensual y trimestral; el entrenador lo registra a un cliente representante con el nombre opcional del acompañante; cada reserva dúo ocupa 2 cupos, descuenta una sesión al representante y solo se hace en el gym | complete | `.claude/plans/planes-entrenamiento-hito-5.plan.md` |
| 6 | Vistas Plan → Sesiones → Clientes | El entrenador navega de los planes a una tabla de sesiones y clientes, y de ahí a la lista de clientes con sesiones tomadas sobre total, sin contar a mano | complete | `.claude/plans/planes-entrenamiento-hito-6.plan.md` |
| 7 | Plan en la pantalla del cliente | El cliente ve "Plan" en lugar de "Programa" y ya no ve el recuadro de sesiones recomendadas | complete | `.claude/plans/planes-entrenamiento-hito-7.plan.md` |
| 8 | Sección Planes jerárquica | La pestaña del entrenador se llama "Planes" y muestra solo la jerarquía: los seis planes (Mensual, Bimensual, Trimestral, Dúo Mensual, Dúo Trimestral, Especial) → sesiones con cantidad de clientes → clientes con fecha de inicio, fecha de fin y sesiones tomadas sobre total; los planes en curso y el historial se eligen con un filtro dentro de esa misma jerarquía, sin tarjetas ni tabla aparte | complete | `.claude/plans/planes-entrenamiento-hito-8.plan.md` |
| 9 | Plan Especial y duraciones del gimnasio | Los planes duran 30, 60 o 90 días desde la primera reserva; Mensual, Bimensual, Trimestral y los dúo solo se registran con 8, 12 o 16 sesiones; el plan Especial es personal, con sesiones a mano, dura 30 días y tiene 7 días de freezing; la app dice Bimensual y Especial en el registro, la renovación y la sección Planes | complete | `.claude/plans/planes-entrenamiento-hito-9.plan.md` |
| 10 | Fecha de inicio manual | Al registrar o renovar un plan, el entrenador puede indicar la fecha de inicio y la app calcula la fecha de fin; si no la indica, el plan sigue empezando con la primera reserva | complete | `.claude/plans/planes-entrenamiento-hito-10.plan.md` |
| 11 | Extensión de freezing por el entrenador | Cuando el plan ya usó sus días de freezing, el entrenador puede aprobar una extensión con fecha de fin y una nota breve, por cualquier motivo; el fin del plan se corre esos días y el motivo no cambia cuántos días se permiten | complete | `.claude/plans/planes-entrenamiento-hito-11.plan.md` |
| 12 | Exigir plan para reservar, desde la app | El administrador del gimnasio activa o desactiva desde la app la exigencia de un plan vigente para reservar y reprogramar; el cambio rige en la siguiente reserva sin tocar secretos del servidor | in-progress | `.claude/plans/planes-entrenamiento-hito-12.plan.md` |

## Open Questions
- [ ] ¿Qué pasa con las sesiones no usadas al vencer el plan?
- [x] ¿"Mensual" es un mes calendario o 30 días? — 30 días: Bimensual 60 y Trimestral 90 (Excel del gimnasio y documento de reunión del 28 nov; Ricardo, 13 dic, hito 9).
- [ ] ¿Cuánto plazo tiene el cliente para empezar el plan si no reserva?
- [x] ¿El inicio es la fecha de la primera reserva o de la primera asistencia? — El entrenador puede fijarla al registrar el plan; si no la fija, es la primera reserva (Ricardo, 13 dic, hito 10).
- [x] Dúo: el plan es del representante, las sesiones se le cuentan a él, cada reserva ocupa 2 cupos y solo en el gym (gimnasio, 21 nov; decisión de Ricardo, 12 dic).
- [ ] Freezing: ¿se puede partir en varios periodos? ¿Hay mínimo? ¿Quién lo registra? ¿Puede empezar en el pasado?
- [ ] ¿Se puede dejar registrado el próximo plan antes de que termine el actual?
- [x] Caso "Otro": ¿qué datos define el entrenador? — Es el plan Especial: personal, el entrenador define las sesiones y dura 30 días; freezing de 7 días como el mensual hasta que el gimnasio diga otra cosa (Ricardo, 13 dic, hito 9).
- [ ] ¿El plan Especial tiene freezing, y de cuántos días? (se asumen 7, como el mensual)
- [x] ¿Qué se hace con los programas que ya existen? — Quedan como plan Especial (Ricardo, 13 dic).
- [ ] ¿La validez del plan se mide por la fecha de la sesión o por el día en que se reserva?
- [ ] ¿Se puede reservar más allá del fin provisional mientras el plan está pendiente?
- [ ] ¿Qué pasa con las citas futuras cuando el entrenador termina o anula un plan antes de tiempo?
- [x] ¿Las vistas del entrenador cuentan también los planes vencidos o terminados, o solo los que están en curso? — Ricardo (12 dic): el historial se acomoda dentro de la misma jerarquía (hito 8).
- [ ] JP iba a enviar un audio sobre el freezing que no llegó al chat.
- [x] Freezing más allá de los días fijos (por ejemplo, por salud): el entrenador aprueba una extensión con fecha de fin y nota; el motivo se anota pero no define los días (Ricardo, 13 dic, hito 11).
- [ ] Extensión de freezing: ¿el gimnasio pide certificado médico? ¿Hay un máximo de días de extensión?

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
