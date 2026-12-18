# Avisos de reservas, cancelaciones y cambios de citas

## Problem
Los entrenadores de Nivel (Diego y JP) no se enteran de que un cliente reservó, canceló o movió una cita en su horario si no abren la app, y el cliente tampoco se entera cuando el gym le cancela una cita (por ejemplo, al congelarle el plan). La app no envía ningún aviso. Si no se resuelve, una cancelación hecha a tiempo según la política del gym (1 hora en el gym, 24 horas en el gabinete) igual deja la sesión vacía porque nadie la vio, y el cliente puede ir a una cita que ya no existe.

## Evidence
- Excel de requerimientos del gym, hoja "Funcionalidades", sección "Puntos Dolor": "Notificaciones por whatsapp de reservas, cambios o cancelaciones".
- Excel, hoja "Reunion 24 Febrero", sección "Cancelar Cita": "Alerta de cancelacion".
- Excel, hoja "Reunion 8 Abril": el cliente debe cancelar con 1 o 2 horas de anticipación para no pagar la sesión; la política solo le sirve al gym si alguien se entera a tiempo.
- Grupo "Gym Sistema", 21/11/26, Diego: el freezing "se debería comunicar por correo electrónico".
- La app no tiene ningún aviso (ni correo, ni push, ni WhatsApp) y no guarda teléfonos: 0 de 9 cuentas en producción tienen teléfono (2026-12-13).
- Decisión de Ricardo (2026-12-12): avisos push en el celular con correo de respaldo, porque ambos son gratis; WhatsApp automático cobra por mensaje (unos S/ 0.10 por aviso de utilidad en Perú desde octubre de 2026).
- Revisión de arquitecto (2026-12-13): las citas cambian por tres caminos que no pasan todos por el servidor: el cliente reserva, cancela o mueve desde la función de reservas; el entrenador congela un plan (cancela en bloque las citas del periodo, también las de un plan dúo) y cancela citas sueltas directo desde el navegador. Al mover una cita puede cambiar el entrenador. Borrar un usuario o un entrenador borra sus citas sin aviso. El correo confiable de cada persona es el de su cuenta de acceso; el del perfil lo puede cambiar el propio usuario. En iPhone la app instalada no comparte la sesión con Safari y el inicio con Google dentro de la app instalada no está probado. Vercel Hobby es para uso personal, no comercial.
- Assumption — cuántas cancelaciones o reservas no se ven a tiempo hoy; los datos de producción (37 de 86 citas canceladas) parecen de prueba; needs validation via consulta a Diego y JP.

## Users
- **Primary**: Diego y JP, entrenadores y dueños de Nivel; necesitan saber al momento cuándo un cliente reserva, cancela o mueve una cita en su horario para organizar el día.
- **Secondary**: clientes de Nivel; necesitan saber cuándo el gym les cancela una cita que ellos no cancelaron (por ejemplo, al congelarles el plan).
- **Not for**: avisos de marketing o promociones; personas sin cuenta en la app.

## Hypothesis
We believe **avisos push en el celular, con un correo de respaldo para quien no los active,** will **hacer que entrenadores y clientes se enteren de reservas, cancelaciones y cambios sin abrir la app** for **Diego, JP y los clientes de Nivel**.
We'll know we're right when **los 2 entrenadores tienen el push activo y cada reserva, cancelación o cambio de cita genera un aviso (push o correo) en menos de 1 minuto**.

## Success Metrics
| Metric | Target | How measured |
|---|---|---|
| Entrenadores con avisos push activos | 2 de 2 en las 2 semanas siguientes a la entrega | Suscripciones activas por entrenador |
| Reservas, cancelaciones y cambios con aviso enviado (push o correo) | 100% | Registro de avisos contra los cambios de citas |
| Tiempo entre el cambio de la cita y el envío del aviso | Menos de 1 minuto | Registro de avisos (hora del cambio y hora del envío) |
| Costo mensual de los avisos | S/ 0 | Facturas de los servicios usados |

## Scope
**MVP** — La app se puede instalar en el celular y avisa con push, o con correo a quien no tenga el push activo, los cambios de citas que la otra parte necesita saber. Requisitos del MVP:
- La app se puede instalar en el celular (Android y iPhone), con instrucciones para agregarla a la pantalla de inicio en iPhone.
- El cliente y el entrenador pueden activar y apagar los avisos con un botón.
- El entrenador recibe un aviso cuando un cliente reserva, cancela o reprograma una cita en su horario.
- El cliente recibe un aviso cuando el gym le cancela una cita que él no canceló (por ejemplo, al congelarle el plan).
- Quien no tenga el push activo recibe un correo con el mismo aviso.
- Queda registro de cada aviso enviado o fallido.
- El aviso nunca bloquea ni hace fallar la reserva, la cancelación o el cambio; se envía después de que el cambio quedó guardado.
- Se avisa a la otra parte de todo cambio de cita, sin importar desde dónde se hizo (cliente, entrenador o congelamiento del plan), y nunca a quien hizo el cambio.
- Si una cita se mueve de un entrenador a otro, se avisa a los dos.
- Cada cambio genera un solo aviso por persona y canal, aunque se reintente el envío.
- Si todos los push de una persona fallan, sale el correo para ese mismo cambio.
- El aviso muestra fecha y hora en hora de Lima, la zona (gym o gabinete) y el nombre corto de la otra persona; no muestra datos del plan, de salud ni otros datos personales.
- El push llega a todos los celulares donde la persona activó los avisos; apagarlos en un celular no los apaga en los demás.
- El correo se envía a la dirección de la cuenta de acceso, no a una que el usuario pueda cambiar en su perfil.
- En un plan dúo, cada cliente recibe solo los avisos de sus propias citas.

**Out of scope**
- WhatsApp y SMS — cobran por mensaje; el gym tiene presupuesto de hosting S/ 0.
- Recordatorios antes de la cita — necesitan una tarea programada; se evalúan después del MVP.
- Resumen diario de citas para el entrenador — se evalúa después de ver cuánto ruido generan los avisos.
- Elegir qué tipos de aviso recibir — el MVP tiene solo activar o apagar todos.
- Avisos de marketing o promociones.

## Delivery Milestones
<!-- Business outcomes, not engineering tasks. /plan turns each into a plan. -->
<!-- Status: pending | in-progress | complete -->

| # | Milestone | Outcome | Status | Plan |
|---|---|---|---|---|
| 1 | App instalable y avisos activables | Cliente y entrenador pueden instalar la app en el celular y activar o apagar los avisos en ese celular; iPhone muestra cómo agregarla a la pantalla de inicio | complete | `.claude/plans/avisos-reservas-hito-1.plan.md` |
| 2 | Aviso al entrenador por cambios de citas | Todo cambio de cita queda registrado sin afectar la reserva, y el entrenador recibe un push cuando un cliente reserva, cancela o reprograma en su horario (a los dos si cambia de entrenador), con registro de cada aviso | complete | `.claude/plans/avisos-reservas-hito-2.plan.md` |
| 3 | Aviso al cliente por citas canceladas por el gym | El cliente recibe un push cuando el entrenador le cancela una cita o le congela el plan | complete | `.claude/plans/avisos-reservas-hito-3.plan.md` |
| 4 | Correo de respaldo | Quien no tiene el push activo recibe el mismo aviso por correo | deferred (issue #308) | — |

## Open Questions
Decisiones de Ricardo (2026-12-18), tras probar los avisos push con éxito:
- [x] Diego no recibe copia de los avisos: cada entrenador recibe solo los de su horario.
- [x] Los avisos al entrenador quedan como están hoy (reserva, cancelación y cambio).
- [x] No hay horario de silencio.
- [x] No se avisa al borrar un usuario o un entrenador.
- [x] Probado en celulares: el push funciona.

Diferidas con el hito 4 (issue #308):
- [ ] ¿Desde qué correo se envían los avisos? El envío gratis necesita un dominio propio verificado; no se sabe si el gym tiene uno.
- [ ] ¿El correo de respaldo necesita un enlace para darse de baja?
- [ ] ¿El correo de respaldo se envía solo a quien nunca activó el push o también cuando el push falla?

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Un usuario de iPhone no agrega la app a la pantalla de inicio y no recibe push | Alta | Medio | Instrucciones en la app y correo de respaldo |
| El push no llega (permiso negado, cambio de celular, ahorro de batería) | Media | Medio | Correo de respaldo para quien no tiene push activo y registro de fallos |
| Avisos de cada reserva saturan al entrenador y los apaga | Media | Medio | Pregunta abierta sobre qué avisos quieren; botón para apagar |
| No hay dominio de correo y los correos caen en spam o no salen | Media | Medio | Resolver el remitente antes del hito 4 |
| Un cambio de cita hecho fuera del servidor (entrenador desde el navegador, congelamiento) no genera aviso | Alta | Alto | El registro de cambios se toma en la base, para todos los caminos (hito 2) |
| En iPhone el inicio con Google no vuelve a la app instalada | Media | Alto | Probarlo en el hito 1 antes de pedir que instalen la app |
| Un usuario cambia su propio rol o correo de perfil y recibe avisos ajenos | Media | Alto | Los destinatarios salen de la cita, de la tabla de entrenadores y del correo de la cuenta de acceso, no del perfil |
| Vercel Hobby es para uso no comercial | Media | Medio | Mantener el envío en Supabase cuando sea posible; revisar el plan antes de salir con clientes reales |

---
*Status: hitos 1 a 3 completos y probados; hito 4 diferido (issue #308).*
