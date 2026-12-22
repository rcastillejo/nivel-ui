# Adopción de la app frente al chat de WhatsApp (paridad de simplicidad)

## Problem
Los clientes de Nivel reservan hoy avisando por el grupo de WhatsApp ("mañana 7:30 am, Diego"): un mensaje, sin cuenta y sin pasos. Diego confirma a mano y cuenta el aforo de memoria. La app de reservas resuelve la confirmación y el aforo, pero exige login y un flujo de varios pasos; si para el cliente habitual resulta más lenta o más compleja que el mensaje de WhatsApp, no la adoptará y Diego quedará atendiendo dos canales. Está por publicarse y no hay evidencia de cómo la recibirán los clientes.

## Evidence
- Chat "Noticias Nivel" (export de WhatsApp sin multimedia, 09/06/25 a 16/12/26): de 1.241 mensajes de clientes, 566 avisan que irán; 417 (74 %) con hora exacta y 149 (26 %) vagos ("llego temprano", "x2", "yo también").
- Mismo chat: los clientes habituales repiten la misma hora semana a semana (patrones fijos en la mañana y en la tarde); cada repetición es un solo mensaje.
- Mismo chat: Diego confirma con respuestas cortas ("Listo", "Queda") unas 125 veces; no hay otro mecanismo de confirmación ni de conteo de aforo.
- Mismo chat: unas 16 cancelaciones o reprogramaciones informales ("mañana no llego, voy el viernes"); dos preguntas básicas sin respuesta clara ("¿hay clase?", "¿qué horarios hay?").
- Mismo chat: los avisos de feriados y cierres comparten canal con ventas, cumpleaños y objetos olvidados.
- Mismo chat: hay clientes que entrenan en pareja o grupo ("con una amiga", "mi mamá y yo", "llegamos 2").
- El chat no menciona la app en ningún momento: no hay evidencia de cómo la reciben los clientes.
- Revisión heurística del flujo de reserva (2026-12-18, lectura de código, sin usuarios): login, fecha, hora por entrenador, zona y confirmar; sin reserva recurrente ni acompañante.
- QA de producción del 16/12/26 (PRD `qa-produccion-lanzamiento`): respuestas 429 por límite de envío de correo en el acceso.
- Assumption — que el cliente habitual es adulto y usa el celular con comodidad media; needs validation via entrevistas y observación con clientes piloto.
- Assumption — que Diego y JP quieren que el chat deje de ser el canal de reservas; needs validation via consulta a Diego y JP.

## Users
- **Primary**: cliente habitual de Nivel (entrena varias veces por semana, casi siempre a la misma hora); lo dispara querer avisar que irá con el mínimo esfuerzo.
- **Primary**: Diego y JP, entrenadores y dueños; necesitan saber quién viene a qué hora sin leer y contar mensajes.
- **Secondary**: cliente nuevo u ocasional, que hoy no sabe qué horarios hay ni a quién escribir.
- **Not for**: la vida social del grupo (cumpleaños, retos, ventas entre miembros); la app no pretende reemplazarla.

## Hypothesis
We believe **que reservar en la app sea tan simple y rápido como avisar por WhatsApp (en particular al repetir la hora de siempre) y que el lanzamiento se acompañe en el propio grupo** will **hacer que los clientes habituales dejen de avisar por chat y que Diego deje de confirmar y contar a mano** for **clientes habituales de Nivel y sus entrenadores**.
We'll know we're right when **durante la prueba piloto el cliente habitual reserva en la app en no más tiempo ni pasos que enviando el mensaje, y una parte TBD de sus reservas se hace en la app sin aviso paralelo por WhatsApp**.

## Success Metrics
| Metric | Target | How measured |
|---|---|---|
| Tiempo y pasos para reservar la hora de siempre, app vs. mensaje de WhatsApp | La app no es más lenta ni tiene más pasos que el mensaje (línea base del chat: 1 mensaje) | Observación cronometrada con clientes piloto |
| % de reservas de clientes piloto hechas por el propio cliente en la app (no registradas por el entrenador desde el chat) | TBD — needs validation via línea base de la prueba | Reservas con origen "cliente" vs. "entrenador" vs. mensajes de asistencia del grupo durante 4 semanas |
| Tiempo del entrenador en registrar una asistencia avisada por chat | Menor que contarla y confirmarla a mano hoy (TBD) | Observación cronometrada a Diego y JP |
| Mensajes de asistencia en el grupo por semana | Baja respecto a la línea base del chat (TBD) | Conteo semanal del chat durante la prueba |
| Clientes piloto que completan la primera reserva solos (sin pedir ayuda por WhatsApp) | TBD | Observación y consulta a los piloto |
| Tiempo de Diego confirmando y contando aforo | Baja respecto a hoy (TBD) | Entrevista a Diego y JP antes y después |

## Scope
**MVP** — Prueba piloto con 5–8 clientes habituales más Diego y JP durante 4 semanas, para validar que reservar en la app no cuesta más que escribir el mensaje. Se mide el primer acceso, la reserva de la hora de siempre, la cancelación o cambio, y la carga de Diego.

**Decisiones de Ricardo (2026-12-18)**
- **El chat sigue siendo un canal válido durante la prueba.** Es probable que los entrenadores registren a mano en la app las asistencias que los clientes avisan por el chat, salvo que exista una forma más simple. Por eso el MVP incluye que registrar una asistencia a nombre de un cliente sea rápido para el entrenador (hoy la app no lo ofrece; TBD confirmar).
- **"Repetir mi última hora" o reserva recurrente entra al MVP si hace la reserva más simple y fácil** (criterio: menos pasos que el flujo completo; se confirma en la prueba).

**Out of scope**
- Reemplazar el grupo de WhatsApp como espacio social — es comunidad, no reserva.
- Avisos automáticos por WhatsApp — cobran por mensaje y ya se decidió push con correo de respaldo (PRD `avisos-reservas`).
- Reserva con acompañante ("llegamos 2") — TBD si la prueba muestra que es necesaria; hoy es un plan dúo.
- Rediseño completo de pantallas — solo cambios que la prueba justifique.

## Delivery Milestones
<!-- Business outcomes, not engineering tasks. /plan turns each into a plan. -->
<!-- Status: pending | in-progress | complete -->

| # | Milestone | Outcome | Status | Plan |
|---|---|---|---|---|
| 1 | Línea base y reglas de convivencia | Se conoce el tiempo y los pasos de avisar por WhatsApp y se define qué canal vale durante la prueba | in-progress | `.claude/plans/adopcion-app-vs-chat-hito-1.plan.md` |
| 2 | Reserva habitual tan simple como el mensaje | El cliente habitual reserva "la hora de siempre" sin recorrer todo el flujo | complete | `.claude/plans/adopcion-app-vs-chat-hito-2.plan.md` |
| 2b | Registro rápido del entrenador | Diego y JP registran en la app la asistencia que un cliente avisó por chat, en pocos pasos | complete | `.claude/plans/adopcion-app-vs-chat-hito-2b.plan.md` |
| 3 | Primer acceso sin fricción | Un cliente nuevo entra y reserva su primera sesión sin pedir ayuda, sin fallos de envío de correo | complete | `.claude/plans/adopcion-app-vs-chat-hito-3.plan.md` |
| 4 | Lanzamiento acompañado en el grupo | Los clientes piloto reciben una guía corta en el grupo y Diego recibe avisos de cada reserva | complete | `.claude/plans/adopcion-app-vs-chat-hito-4.plan.md` |
| 5 | Lectura de la prueba | Decisión con datos: publicar a todos, ajustar o volver al chat | complete | `.claude/plans/adopcion-app-vs-chat-hito-5.plan.md` |

## Open Questions
- [x] ¿Debe la app ofrecer "repetir mi última hora" o reserva recurrente? — Sí, si hace la reserva más simple y fácil (decisión de Ricardo, 2026-12-18). Queda por definir cuál de las dos formas es más simple.
- [x] ¿Durante la prueba el chat sigue siendo canal válido? — Sí. Los entrenadores probablemente registren las asistencias a mano, salvo que haya una forma más simple (decisión de Ricardo, 2026-12-18).
- [ ] ¿Existe una forma más simple que el registro manual del entrenador para capturar lo que se avisa por el chat? (a explorar en `/plan`; hoy la app no tiene registro de reserva a nombre del cliente).
- [ ] ¿Qué aviso recibe Diego cuando alguien reserva, y desde qué hito de `avisos-reservas`? — Pendiente (Ricardo, 2026-12-18).
- [ ] ¿Qué se hace con las horas intermedias que el cliente usa hoy (6:10, 6:15, 7:45) frente a las franjas de 30 minutos?
- [ ] ¿Cómo se informan los cierres puntuales (feriados) dentro de la app?
- [ ] ¿Cuál es el perfil real (edad, comodidad con el celular, iPhone o Android) de los clientes habituales?
- [ ] ¿Cuál es el % de adopción que Diego y JP consideran éxito?
- [ ] ¿Quiénes son los 5–8 clientes piloto?

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| La app es más lenta que el mensaje para el cliente habitual y no se adopta | Alta | Alta | Medir tiempo y pasos antes de abrir a todos; priorizar la reserva habitual (hito 2) |
| Dos canales a la vez duplican reservas o dejan huecos (el chat sigue válido y el entrenador registra a mano) | Alta | Alta | Regla de convivencia explícita (hito 1) y registro rápido del entrenador (hito 2b) |
| El registro manual del entrenador recarga a Diego y JP y no baja su carga | Media | Alta | Medir su tiempo en la prueba; explorar una forma más simple antes de generalizar |
| Falla el envío de correos al entrar muchos clientes la misma semana | Media | Alta | Prueba escalonada con los piloto y revisión del acceso antes del lanzamiento |
| Diego no se entera de las reservas y pierde la confianza en la app | Media | Alta | Avisos activos antes de la prueba (hito 4) |
| El perfil del cliente es distinto al supuesto y el flujo no le resulta intuitivo | Media | Media | Observación con piloto reales antes de ajustar |
| Se confunde el chat social con el de reservas y se pierde comunidad | Baja | Media | Mantener el grupo social; la app solo cubre reservas |

## Related PRDs
- `avisos-reservas` — avisos a entrenadores y clientes (hito 4 depende de él).
- `guia-primeros-pasos` — orientación al usuario nuevo (apoya el hito 3).
- `mis-citas-cliente` — cancelar y reprogramar (apoya la sustitución de las cancelaciones por chat).
- `horario-atencion-gym` — horario y cierres (apoya el aviso de feriados).
- `qa-produccion-lanzamiento` — errores de acceso previos al lanzamiento.

---
*Status: DRAFT — requirements only. Implementation planning pending via /plan.*
