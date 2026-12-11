# Planes de entrenamiento (catálogo, vigencia, bloqueo y freezing)

## Problem
Los entrenadores de Nivel Gym (Diego Lamas y Jean Pierre Casas) venden planes mensuales, bimensuales y trimestrales de 8, 12 o 16 sesiones, pero hoy registran cada "programa" a mano: nombre, número de sesiones y fechas de inicio y fin libres. El sistema no aplica las reglas del negocio: un cliente sin plan o con las sesiones agotadas puede reservar, un plan nunca vence por fecha, renovar corta el plan actual al instante y no existe forma de congelar un plan por viaje o enfermedad. Sin esto, el control de sesiones y vigencia sigue siendo manual y propenso a errores, y la app no puede usarse con clientes reales.

## Evidence
Conversación del grupo de WhatsApp "Gym Sistema" con el cliente (exportada el 2026-12-11):
- 13 ago 2026, Diego: "nosotros tenemos planes mensuales, bimensuales trimestrales y duo y las sesiones son 8-12-16 (muy atípico es que alguien quiera todos los días o menos de la cantidad minima que es 8)". Pide dos desplegables (duración y sesiones) con opción manual, y que "la fecha de inicio sea la primera sesión del plan", con fecha de fin automática.
- 13 ago 2026, Diego: "el cliente solo ingresa el dia/hora/servicio. nosotros tenemos que introducir manualmente, quizás por ahora, el plan adquirido".
- 21 nov 2026, Diego, respuestas a las preguntas de Ricardo: "Plan dúo es solo para entrenamientos", "debe estar activo para reservar", "debe renovar, es decir debería bloquearse", "Debe terminar el plan para migrar a otro plan".
- 21 nov 2026, Diego: "Los planes mensuales tiene 7 días de freezing / bimensual 10 días / trimestrales 14 días"; "El freezing se debería comunicar por correo electrónico y solo se da por viajes/enfermedad". JP: "Ahí se tendría que generar un bloqueo y reprogramación en fechas".
- Comportamiento actual (`main`, 1a6bdd6): la reserva se crea aunque el cliente no tenga programa activo ni sesiones; renovar crea un programa de 30 días fijos desde hoy y expira el anterior; ningún proceso vence programas por fecha.
- El volumen real (clientes, planes vendidos al mes) no se conoce: TBD — needs validation via entrevista con Diego y JP.

## Users
- **Primary**: entrenador de Nivel Gym que vende y registra el plan de un cliente y controla sus sesiones. Lo dispara la venta o renovación de un plan, o un aviso de viaje o enfermedad del cliente.
- **Secondary**: cliente del gimnasio que reserva desde la app; ve su plan, sus sesiones restantes y por qué no puede reservar.
- **Not for**: administración financiera (precios, cobros, comprobantes); el cliente no compra ni congela planes desde la app en este alcance.

## Hypothesis
We believe **un registro de planes por catálogo con vigencia calculada, bloqueo de reservas y freezing** will **eliminar el control manual de sesiones y fechas y las reservas fuera de plan** for **los entrenadores de Nivel Gym y sus clientes**.
We'll know we're right when **ninguna reserva confirmada queda sin plan vigente y los entrenadores registran un plan sin escribir fechas a mano** (meta numérica: TBD — needs validation via revisión con Diego y JP tras el piloto).

## Success Metrics
| Metric | Target | How measured |
|---|---|---|
| Reservas confirmadas sin plan vigente (creadas después del lanzamiento) | 0 | Consulta en la base de datos: reservas sin plan o fuera de las fechas del plan |
| Planes registrados con fechas escritas a mano | TBD (solo casos "Otro") | Proporción de planes de tipo "Otro" frente al catálogo |
| Correcciones manuales de sesiones o fechas por el entrenador | TBD — needs validation via entrevista tras 1 mes de uso | Entrevista con Diego y JP |

## Scope
**MVP**
- Catálogo de planes: Mensual (1 mes, 7 días de freezing), Bimensual (2 meses, 10), Trimestral (3 meses, 14) y "Otro" (duración y freezing indicados por el entrenador). Sesiones 8, 12, 16 u "Otro" con número libre.
- El entrenador registra el plan con dos desplegables; la fecha de compra queda registrada y el plan queda "pendiente de inicio".
- La fecha de inicio es la de la reserva confirmada más temprana del plan y se recalcula al reservar, cancelar o reprogramar; la de fin se calcula sola. No se admite un cambio que deje reservas fuera de las fechas del plan. El entrenador puede corregir la fecha de inicio.
- Reprogramar una cita respeta las fechas del plan y los periodos de freezing.
- Para reservar se necesita un plan vigente con sesiones restantes, y la cita debe caer dentro de sus fechas y fuera de un periodo de freezing. Las reglas se aplican en el servidor.
- El plan termina al agotar las sesiones o al pasar la fecha de fin, lo que ocurra primero.
- No se puede cambiar de plan hasta que el actual termine; el entrenador puede dejar registrado el próximo plan, que empieza cuando el actual termina.
- Freezing registrado por el entrenador (fechas, motivo y nota), con tope de días por plan; extiende la fecha de fin y lista las citas afectadas para cancelarlas o reprogramarlas. La cancelación de esas citas la hace el servidor y devuelve la sesión.
- Plan dúo: dos clientes comparten el plan y solo pueden reservar en zona gym.

**Out of scope**
- Precios, cobros y comprobantes — no se pidió; el pago sigue fuera del sistema.
- Solicitud de freezing por el cliente desde la app y avisos por correo — el cliente lo comunica por correo (Diego, 21 nov); diferido.
- Catálogo editable por un administrador — el catálogo cambia poco; queda fijo por ahora.
- Marcar asistencia ("asistió / no asistió") — no existe hoy; el inicio se basa en la primera reserva.
- Reserva hecha por el entrenador en nombre del cliente — está en SPEC pero es otra iniciativa.
- Aforo del gym por entrenador o global (#182) y aforo atómico (#178) — se mantienen como están.

## Supuestos para las preguntas abiertas del cliente
El 2026-12-11 Ricardo decidió avanzar sin esperar las respuestas del cliente. Cada supuesto se valida con Diego y JP antes de cerrar el hito que lo usa; si la respuesta cambia, se ajusta ese hito.

| # | Pregunta | Supuesto | Hito que lo usa |
|---|---|---|---|
| S1 | ¿Qué pasa con las sesiones no usadas al vencer? | Se pierden; el freezing es el único margen | 2 |
| S2 | ¿"Mensual" es un mes calendario o 30 días? | Mes calendario: fin = inicio + N meses − 1 día (15 ene → 14 feb) | 1 |
| S3 | ¿Cuánto se espera si el cliente no agenda la primera sesión? | 15 días desde la compra; al vencer, el plan arranca solo en esa fecha. La primera reserva no puede caer después del día de compra + 15 | 1 |
| S4 | ¿El inicio es la primera reserva o la primera asistencia? | La fecha de la primera reserva confirmada (no hay registro de asistencia) | 1 |
| S5 | Dúo: ¿sesiones compartidas o por persona? ¿Cupo? ¿Freezing? | Compartidas entre los dos; cada persona ocupa un cupo; solo zona gym; el freezing aplica al plan, o sea a los dos; la nota de salud solo la ve el entrenador | 5 |
| S6 | Freezing: ¿partido en periodos? ¿mínimo? ¿quién lo registra? ¿citas afectadas? | Lo registra el entrenador; puede partirse; sin mínimo; las citas dentro del periodo se listan y el entrenador confirma su cancelación (se devuelve la sesión) | 4 |
| S7 | ¿Se puede dejar registrado el siguiente plan? | Sí, como "próximo plan" pendiente; sigue la regla normal (empieza con su primera reserva o a los 15 días). Una reserva posterior al fin del plan actual consume del próximo plan | 3 |
| S8 | Caso "Otro": ¿qué define el entrenador? | Sesiones, duración en días y días de freezing | 1 |

## Delivery Milestones
| # | Milestone | Outcome | Status | Plan |
|---|---|---|---|---|
| 1 | Registrar plan por catálogo | El entrenador registra un plan con desplegables; el plan queda pendiente hasta la primera reserva, que lo activa y fija sus fechas; renovar deja de crear un plan de 30 días fijos. Aún no se bloquea ninguna reserva | in-progress | `.claude/plans/planes-entrenamiento-hito-1.plan.md` |
| 2 | Reservar solo con plan vigente | Un cliente sin plan vigente, sin sesiones, fuera de las fechas del plan o fuera de zona (dúo) no puede reservar y ve por qué; los planes vencen por fecha o por sesiones | pending | — |
| 3 | Cambio de plan al terminar | Renovar deja registrado el próximo plan sin cortar el actual; empieza cuando el actual termina | pending | — |
| 4 | Freezing | El entrenador congela un plan por viaje o salud dentro del tope; la fecha de fin se extiende y el servidor cancela las citas afectadas devolviendo la sesión, o el entrenador las reprograma | pending | — |
| 5 | Plan dúo | Dos clientes comparten un plan y solo reservan en zona gym | pending | — |

## Revisión de arquitectura (2026-12-11)
Revisión del agente arquitecto sobre el código de `main` (1a6bdd6). Cambios aplicados a este PRD:
- El hito 1 incluye la activación del plan con la primera reserva y adapta la renovación; sin eso un plan pendiente nunca consumiría sesiones. El bloqueo queda en el hito 2.
- Reservar, cancelar y reprogramar pasan a una operación atómica en el servidor que también recalcula la fecha de inicio.
- El vencimiento se evalúa al leer y al reservar (estado efectivo calculado con la fecha de Lima), sin depender de una tarea programada. Una tarea programada queda como mejora opcional y requiere el visto bueno de Ricardo por ser un cambio de configuración del proyecto.
- Los estados actuales no se renombran durante la transición: se añaden "pendiente" y "congelado", y "terminado" se representa con el estado vencido actual.
- La regla de dúo (solo zona gym) puede entrar en la validación del hito 2.

## Open Questions
- [ ] S1–S8 (tabla de supuestos) — validar con Diego y JP.
- [ ] ¿Qué pasa con los programas que ya existen en producción? Propuesta: quedan como tipo "Otro" con sus fechas actuales.
- [ ] ¿La regla de "plan vigente" aplica también a citas reservadas antes del lanzamiento? Propuesta: no se tocan; aplica a reservas nuevas.
- [ ] ¿El cliente debe ver en la app el motivo del bloqueo y a quién contactar? Propuesta: sí, con un mensaje fijo.
- [ ] JP iba a enviar un audio explicando el freezing; no llegó al chat. Puede cambiar el hito 4.

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Un supuesto (S1–S8) resulta distinto a lo que el cliente quiere | Medium | Medium | Validar cada supuesto antes de cerrar su hito; hitos pequeños y separados |
| Bloquear reservas deja sin poder reservar a clientes actuales sin plan cargado | High | High | Antes del hito 2, cargar los planes vigentes de los clientes reales y avisar a los entrenadores |
| Cancelar la primera reserva deja fechas incoherentes | Medium | Medium | Regla explícita: si no queda otra reserva, el plan vuelve a pendiente |
| Reserva creada sin consumir sesión si falla a mitad | Medium | Medium | Reservar y consumir en una sola operación atómica en el servidor |
| Desfase de zona horaria al calcular inicio y fin | Low | Medium | Fechas del plan en la zona del gimnasio (America/Lima) |
| La app usa reglas nuevas antes de que el servidor esté desplegado | Medium | Medium | Despliegue en orden: cambio de base de datos aditivo, luego servidor, luego pantalla, en PRs separados |
| El entrenador escribe planes directamente desde el navegador y el servidor no valida catálogo ni transiciones de estado | Medium | Medium | Mover las escrituras de planes del entrenador al servidor en un hito posterior; mientras tanto validar en el Model |
| La nota de salud del freezing queda visible para el compañero de un plan dúo | Low | High | La nota de freezing solo la lee el entrenador del plan |

---
*Status: DRAFT — requirements only. Implementation planning pending via /plan.*
