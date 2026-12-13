# Guía de primeros pasos para clientes y entrenadores

## Problem
Un cliente o un entrenador que entra a Nivel por primera vez no recibe ninguna orientación sobre qué tiene que hacer o configurar para que la app le sirva. El cliente nuevo ve una pantalla sin su plan y un calendario que puede no ofrecer ninguna hora sin explicar por qué; el entrenador nuevo ve cinco pestañas y nada le dice que, si no marca su disponibilidad, ningún cliente lo puede reservar, o que un cliente debe entrar una vez antes de que él pueda registrarle un plan. Si no se resuelve, cada persona nueva depende de que Diego, JP o Ricardo le expliquen la app por WhatsApp, y la puesta en marcha con clientes reales se traba en pasos que nadie sabe que faltan.

## Evidence
- Pedido de Ricardo (2026-12-13): "revises la aplicacion y des una guia interactiva para darle una orientacion de lo basico a configurar para usar la app de forma simple e intuitiva. Tanto para los perfiles de clientes como entrenador".
- Revisión del código (main 0ff5791, 2026-12-13): un cliente sin plan en curso ni plan vencido no ve ninguna tarjeta de plan (la sección Mi Plan desaparece); el paso de elegir hora no muestra ningún mensaje cuando ningún entrenador tiene horas ese día; la portada solo dice "Selecciona fecha y hora / Elige tu entrenador / Confirma tu reserva".
- Revisión del código: el entrenador entra a la pestaña "Registra tu disponibilidad", pero nada indica que sin disponibilidad guardada no aparece para reservar; la pestaña Planes muestra "No hay clientes activos" sin decir que el cliente debe entrar primero a la app.
- Excel del gimnasio "Sistema Reserva Nivel", hoja Funcionalidades, sección Errores: "Mostrar todos los clientes en la opcion de Programas — Cliente solo necesita estar registrado". Confirma que el entrenador no encuentra al cliente si este no entró antes.
- Revisión del código: la cuenta nueva se crea al entrar con Google o con correo; es entrenador solo si su correo está en la lista de entrenadores activos, si no queda como cliente.
- Funciones que el usuario nuevo no descubre solo: instalar la app y "Activar avisos" (solo aparece si el teléfono lo admite), "Exigir plan para reservar" y "Horario del gimnasio" (solo administradores).
- Revisión de arquitecto (2026-12-13): los avisos se activan por celular, no por cuenta, y "instalar la app" solo se puede detectar en iPhone; la disponibilidad del entrenador se guarda por 4 semanas y puede quedar guardada sin ninguna hora disponible; los planes son de cada entrenador, pero la lista de clientes es de todo el gimnasio y no hay relación "mis clientes"; el horario del gimnasio y "Exigir plan" ya vienen con valor inicial, así que no hay forma de saber si alguien los revisó; no queda registro de que alguien abrió sus citas; el rol se fija la primera vez que la persona entra, y un entrenador cuyo correo no estaba registrado queda como cliente; una cuenta de entrenador sin vínculo con la lista de entrenadores ve "No se encontró un entrenador asociado"; la pestaña del entrenador no tiene dirección propia; el cliente sí puede saber si el gimnasio exige plan para reservar.
- Assumption — que hoy la orientación se da de palabra o por WhatsApp; el chat del grupo "Gym Sistema" no se volvió a revisar para este PRD; needs validation via consulta a Diego y JP.

## Users
- **Primary**: cliente de Nivel que entra por primera vez desde su celular, con o sin plan registrado, y necesita saber cómo dejar lista su cuenta y reservar su primera sesión.
- **Primary**: entrenador de Nivel que entra por primera vez y necesita dejar marcada su disponibilidad y los planes de sus clientes para que estos puedan reservar.
- **Secondary**: los administradores (hoy Diego, JP y Ricardo), que además deben revisar el horario del gimnasio y decidir si se exige plan para reservar.
- **Not for**: personas que todavía no tienen cuenta ni rol (la guía empieza después de entrar); Ricardo como desarrollador; manuales de soporte fuera de la app.

## Hypothesis
We believe **una guía dentro de la app, distinta para cliente y entrenador, que muestra los pasos básicos con su avance real y lleva directo a cada pantalla** will **permitir que una persona nueva deje su cuenta lista y haga su primera acción útil sin que nadie se lo explique** for **clientes y entrenadores nuevos de Nivel**.
We'll know we're right when **los entrenadores activos tienen su disponibilidad guardada y los clientes nuevos con plan hacen su primera reserva, sin pedir ayuda por WhatsApp para estos pasos**.

## Success Metrics
| Metric | Target | How measured |
|---|---|---|
| Entrenadores activos con disponibilidad guardada | 100% | Consulta de entrenadores activos contra disponibilidad registrada |
| Clientes nuevos con plan que hacen su primera reserva | TBD — needs validation via línea base con Diego y JP | Consulta de primera reserva tras el registro del plan |
| Preguntas de uso básico en el grupo del gimnasio tras la entrega | TBD — needs validation via conversación con Diego y JP | Revisión del grupo "Gym Sistema" |
| Pasos de la guía que llevan a una pantalla equivocada o marcan como hecho algo que no lo está | 0 | Pruebas de los recorridos de la guía |

## Scope
**MVP** — Una guía de primeros pasos para cada perfil, que aparece sola la primera vez y se puede volver a abrir. Requisitos del MVP:
- Cliente: los pasos son revisar su plan (o, si no tiene, saber que debe pedirlo a su entrenador y que ya está registrado), reservar su primera sesión, saber dónde ver, mover o cancelar sus citas, y activar avisos en este celular cuando el celular lo admite (en iPhone, primero instalar la app).
- Si el gimnasio exige plan para reservar, el cliente sin plan ve que primero debe pedir su plan; si no lo exige, ve que puede reservar.
- Entrenador: los pasos son marcar su disponibilidad semanal, registrar al menos un plan (sabiendo que el cliente debe entrar una vez antes de aparecer en la lista), revisar sus citas y activar avisos en este celular.
- Administrador: además, revisar el horario del gimnasio y decidir si se exige plan para reservar.
- Cada paso que se puede comprobar muestra si ya está hecho según lo que la persona realmente tiene en la app: plan en curso o pendiente, al menos una reserva, avisos activos en este celular, al menos una hora disponible a futuro, al menos un plan registrado por ese entrenador.
- Los pasos que no se pueden comprobar (ver sus citas, revisar el horario del gimnasio, decidir "Exigir plan") cuentan como hechos cuando la persona los abre desde la guía o los marca como vistos.
- La disponibilidad del entrenador vuelve a quedar pendiente cuando ya no tiene horas disponibles a futuro.
- Si los avisos no se pueden usar en el celular, ese paso no aparece; si la persona los bloqueó, el paso explica cómo desbloquearlos pero no cuenta como pendiente.
- Una cuenta de entrenador que no está vinculada a la lista de entrenadores no ve los pasos, sino que debe pedir al administrador que la habilite.
- Cada paso tiene una acción que lleva a la pantalla o pestaña donde se hace, incluida la pestaña correcta del panel del entrenador.
- La guía se puede cerrar y volver a abrir desde un acceso fijo que cabe en un celular de 390 px sin desplazar los botones de cuenta; aparece sola mientras falten pasos y no se haya cerrado en ese dispositivo, y no vuelve a aparecer sola al terminar todos los pasos.
- El acceso fijo muestra cuántos pasos faltan, también después de cerrar la guía.
- El cierre de la guía y los pasos marcados como vistos se recuerdan en el dispositivo; no se guarda nada nuevo en la base.
- La guía se usa con teclado y lector de pantalla: avance anunciado, foco al abrir y cerrar, pasos con nombre claro.
- Textos cortos en español, pensados para el celular, sin términos técnicos.
- Mensajes de ayuda en las pantallas vacías clave: cliente sin plan, día sin horas disponibles y lista de clientes vacía en Planes.
- La guía no cambia ninguna regla de reserva ni de planes; solo orienta.

**Out of scope**
- Recorrido con burbujas que señalan elementos uno por uno sobre la pantalla — más frágil ante cambios de diseño; se evalúa después de ver si la lista de pasos basta.
- Videos o manual descargable — no hay material grabado ni quien lo mantenga.
- Invitar clientes desde la app o crear cuentas por otros — es otro trabajo; la guía solo explica que el cliente debe entrar primero.
- Registro del nombre o teléfono del cliente dentro de la guía — la app no lo pide hoy y pedirlo es otra decisión.
- Guía para la portada sin sesión o la pantalla de ingreso — la guía empieza después de entrar.
- Medición automática de uso dentro de la app — no hay herramienta de analítica; se mide con consultas a la base.
- Guía en el modo de prueba sin Supabase (datos en el navegador) — debe funcionar sin fallar, pero no es objetivo del MVP.
- Corregir el rol de un entrenador que entró antes de estar registrado — la guía solo lo señala; corregirlo es otro trabajo.
- Detectar "instalar la app" en Android — solo se detecta en iPhone; en Android el paso es activar avisos.

## Delivery Milestones
<!-- Business outcomes, not engineering tasks. /plan turns each into a plan. -->
<!-- Status: pending | in-progress | complete -->

| # | Milestone | Outcome | Status | Plan |
|---|---|---|---|---|
| 1 | Guía del cliente | El cliente nuevo ve sus primeros pasos con su avance real, va a cada paso con un toque y puede cerrar y volver a abrir la guía | complete | .claude/plans/guia-primeros-pasos-hito-1.plan.md |
| 2 | Guía del entrenador y del administrador | El entrenador nuevo ve sus pasos (disponibilidad, planes, citas, avisos) y el administrador además los del horario y el ajuste de reservas; cada paso abre la pestaña correcta | complete | .claude/plans/guia-primeros-pasos-hito-2.plan.md |
| 3 | Ayuda en pantallas vacías | El cliente sin plan, el día sin horas y la lista de clientes vacía ("No hay clientes activos") explican qué pasa y qué hacer | in-progress | .claude/plans/guia-primeros-pasos-hito-3.plan.md |

## Open Questions
- [ ] ¿Basta con recordar el cierre en el dispositivo (supuesto del MVP) o Diego y JP esperan que se recuerde en todos los dispositivos de la persona?
- [ ] ¿Diego y JP quieren algún paso propio del gimnasio en la guía del cliente (por ejemplo, reglas de cancelación o datos de contacto)?
- [ ] Con "Exigir plan para reservar" apagado, ¿el gimnasio quiere igual que el cliente sin plan pida su plan antes de reservar? (supuesto del MVP: puede reservar).
- [ ] ¿Quién vincula la cuenta de un entrenador nuevo con la lista de entrenadores y cómo se entera el entrenador si falta?
- [ ] ¿Cómo se entera hoy un cliente nuevo de la dirección de la app y de que debe entrar con Google? (fuera de la app, pero define el primer paso real).

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| La guía tapa o desordena pantallas que otros trabajos cambian a la vez (encabezados, márgenes, avisos) | Medium | Medium | Que la guía sea una pieza aparte con un solo punto de entrada por pantalla |
| Un paso aparece como hecho cuando no lo está, o al revés | Medium | High | Que el avance salga de los mismos datos que usa la pantalla, con pruebas por cada paso |
| La guía molesta a quien ya usa la app | Medium | Low | Que aparezca sola solo mientras falten pasos y se pueda cerrar |
| Un entrenador entra antes de que su correo esté registrado y ve la guía del cliente | Medium | Medium | Que la guía del cliente diga a quién avisar si es entrenador; la corrección del rol queda fuera |
| La disponibilidad vence a las 4 semanas y el entrenador deja de aparecer sin saberlo | High | High | Que el paso vuelva a pendiente y el acceso fijo a la guía muestre cuántos pasos faltan, aunque la guía se haya cerrado |
| "Activar avisos" no está disponible en todos los teléfonos o sin las claves del servidor | High | Low | Que ese paso solo aparezca cuando el teléfono y la app lo admiten |

---
*Status: DRAFT — requirements only. Implementation planning pending via /plan.*
