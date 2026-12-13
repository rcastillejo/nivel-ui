# Horario de atención del gimnasio definido por el administrador

## Problem
Diego y JP, dueños de Nivel, no pueden definir en la app los días y horas en que el gimnasio atiende: el horario está fijo en el código (lunes a viernes de 6:00 a 20:00 y sábados de 6:00 a 13:00) y el calendario del cliente deja elegir días en que el gym está cerrado, como el domingo, donde el cliente no encuentra ninguna hora. Cambiar el horario o cerrar un día hoy necesita un desarrollador. Si no se resuelve, los clientes pierden tiempo buscando horas que no existen y cada cambio de horario del gym depende de un despliegue.

## Evidence
- Revisión de UX de los recorridos de planes (2026-12-12): el calendario del cliente permite elegir el domingo y, al elegirlo, no muestra ninguna hora.
- Diego reportó el 13/08/26 en el grupo "Gym Sistema" un problema con el calendario: un día aparecía pero no se podía elegir.
- El horario vive en el código en dos lugares que no coinciden: la lista de horas de reserva va de 6:00 a 21:30 cada 30 minutos y la pantalla de disponibilidad del entrenador ofrece de 6:00 a 20:00 cada hora (sábado de 6:00 a 13:00); el domingo no tiene horas.
- La app solo conoce dos roles, cliente y entrenador; no existe un rol de administrador ni una pantalla de configuración del gimnasio.
- Pedido de Ricardo (2026-12-13): "plantea un prd para el administrador del sistema el cual debe definir el horario de atencion del gym".
- Revisión de arquitecto (2026-12-13): la hora de una reserva se calcula con la zona horaria del navegador del cliente, no con la de Lima; la base solo admite los roles cliente y entrenador; el entrenador guarda su disponibilidad directo en la base, sin pasar por el servidor; el modelo semanal solo cubre de lunes a sábado; las sesiones duran 60 minutos, las horas de reserva van cada 30 y la disponibilidad del entrenador cada 60; mover una cita usa la misma validación que reservar.
- Assumption — que el horario real del gym es lunes a viernes de 6:00 a 20:00 y sábados de 6:00 a 13:00; el chat del cliente no lo menciona; needs validation via consulta a Diego y JP.

## Users
- **Primary**: Diego y JP, dueños y administradores de Nivel; necesitan abrir, cerrar o ajustar los días y horas de atención cuando el gimnasio cambia su horario.
- **Secondary**: clientes que reservan (solo ven días y horas de atención) y entrenadores que marcan su disponibilidad (solo dentro del horario de atención).
- **Not for**: entrenadores sin permiso de administrador; ellos siguen marcando su disponibilidad pero no cambian el horario del gimnasio.

## Hypothesis
We believe **que el administrador defina en la app los días y horas de atención del gimnasio** will **evitar que los clientes elijan días u horas en que el gym está cerrado y quitar la dependencia de un desarrollador para cambiar el horario** for **Diego y JP, y los clientes que reservan**.
We'll know we're right when **no se registran reservas fuera del horario de atención y un cambio de horario se hace desde la app, sin cambio de código ni despliegue**.

## Success Metrics
| Metric | Target | How measured |
|---|---|---|
| Reservas creadas fuera del horario de atención vigente | 0 | Consulta de reservas contra el horario guardado |
| Días cerrados que el calendario del cliente deja elegir | 0 | Prueba E2E del calendario con un día cerrado |
| Cambios de horario que requieren código o despliegue | 0 desde la entrega | Historial de cambios del horario hechos desde la app |
| Horario que ven los clientes al salir a producción | Igual al de hoy hasta que el administrador lo cambie | Prueba con el horario inicial cargado |

## Scope
**MVP** — Un horario semanal de atención editable por el administrador, que el calendario del cliente, la reserva y la disponibilidad del entrenador respetan. Requisitos del MVP:
- Diego y JP pueden ver y editar el horario como administradores; el resto de cuentas no puede cambiarlo.
- Cada día de la semana se marca como abierto o cerrado; un día abierto tiene una hora de apertura y una de cierre.
- Al salir, el horario inicial es el que la app usa hoy, para que nada cambie hasta que el administrador lo edite.
- El calendario del cliente no deja elegir los días cerrados y solo ofrece horas dentro del horario de atención.
- El entrenador solo puede marcar disponibilidad dentro del horario de atención.
- Una reserva fuera del horario de atención se rechaza también en el servidor, no solo en la pantalla.
- Las horas se validan en hora de Lima, aunque el cliente esté en otra zona horaria.
- Mover una cita también respeta el horario de atención.
- La disponibilidad del entrenador fuera de horario se rechaza también en el servidor, y la ya marcada fuera de horario deja de ofrecerse a los clientes.
- El horario define qué significa la hora de cierre (último inicio de sesión o fin de la última sesión) y cada cuántos minutos se ofrecen horas.
- Todos los días de la semana, incluido el domingo, pueden marcarse como abiertos o cerrados.
- Cada cambio de horario guarda quién lo hizo, cuándo y desde qué fecha rige, para juzgar cada reserva con el horario vigente en su momento.
- El permiso de administrador es aparte de los roles cliente y entrenador y se aplica al guardar en la base, no solo en la pantalla.

**Out of scope**
- Feriados y cierres especiales por fecha — se dejan para una segunda versión; primero se valida el horario semanal.
- Turnos partidos en un mismo día (por ejemplo, mañana y tarde con un corte) — el MVP admite un solo tramo por día.
- Horario distinto para gym y gabinete — ambas zonas comparten el horario del gimnasio.
- Mover o cancelar automáticamente las reservas ya hechas cuando cambia el horario — el MVP no toca reservas existentes; qué hacer con ellas es una pregunta abierta.

## Delivery Milestones
<!-- Business outcomes, not engineering tasks. /plan turns each into a plan. -->
<!-- Status: pending | in-progress | complete -->

| # | Milestone | Outcome | Status | Plan |
|---|---|---|---|---|
| 1 | Una sola fuente del horario, cumplida en el servidor | El horario de atención se guarda en un solo lugar con el horario actual cargado, y el servidor rechaza reservas y movimientos de citas fuera de él (en hora de Lima); los clientes no notan cambios | complete | .claude/plans/horario-atencion-gym-hito-1.plan.md |
| 2 | Calendario y disponibilidad según el horario | El calendario no deja elegir días cerrados y solo ofrece horas de atención; el entrenador solo marca disponibilidad dentro del horario | complete | .claude/plans/horario-atencion-gym-hito-2.plan.md |
| 3 | Horario editable por el administrador | Diego y JP ven y editan el horario semanal desde la app, con historial de quién lo cambió y desde cuándo rige | in-progress | .claude/plans/horario-atencion-gym-hito-3.plan.md |

## Open Questions
- [ ] ¿El administrador es un rol nuevo o un permiso dentro de las cuentas de entrenador de Diego y JP?
- [ ] ¿Cuál es el horario real de atención por día? Hoy la app asume lunes a viernes de 6:00 a 20:00 y sábados de 6:00 a 13:00.
- [ ] ¿Qué pasa con las reservas y la disponibilidad ya marcadas que quedan fuera de un horario nuevo: se mantienen, se avisa o se cancelan?
- [ ] ¿Necesitan cerrar fechas puntuales (feriados) desde el inicio?
- [ ] ¿Un cambio de horario rige de inmediato o desde una fecha futura?
- [ ] ¿La hora de cierre es el último inicio de sesión o el fin de la última sesión? Hoy se puede empezar a las 20:00 y terminar a las 21:00.
- [ ] ¿Las horas se ofrecen cada 30 o cada 60 minutos, y lo elige el administrador?
- [ ] ¿Se mantiene el límite de reservar hasta 2 meses adelante?

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Un cambio de horario deja reservas existentes fuera del horario | Media | Medio | El MVP no toca reservas existentes; se muestra al administrador cuántas quedan fuera antes de guardar |
| Se asigna el permiso de administrador a una cuenta equivocada | Baja | Alto | El permiso se otorga solo por migración o configuración revisada, no desde la app |
| El horario de la pantalla y el del servidor no coinciden | Media | Alto | Una sola fuente del horario, leída por la pantalla y por la función de reservas (hito 1) |
| Un cliente en otra zona horaria reserva fuera del horario de Lima | Baja | Medio | El servidor valida en hora de Lima |
| El entrenador guarda disponibilidad fuera de horario sin pasar por el servidor | Media | Medio | La regla se aplica al guardar en la base |
| Se deja editar el horario antes de que se cumpla | Media | Alto | La edición llega en el último hito, cuando reserva y disponibilidad ya lo respetan |
| El horario inicial no es el real del gym | Media | Bajo | Se carga el horario actual de la app y se valida con Diego y JP antes de activar |

---
*Status: DRAFT — requirements only. Implementation planning pending via /plan.*
