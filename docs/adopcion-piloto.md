# Prueba piloto: la app frente al chat de WhatsApp

Guía del hito 1 del PRD `.claude/prds/adopcion-app-vs-chat.prd.md` (plan:
`.claude/plans/adopcion-app-vs-chat-hito-1.plan.md`). Deja por escrito tres cosas:

1. **La línea base**: cuánto cuesta hoy avisar por el chat y cuánto cuesta reservar en la app.
2. **El protocolo** para medirlo con 5–8 clientes piloto y con Diego y JP, que se repite en los
   hitos 2, 2b y 5.
3. **Las reglas de convivencia** entre el chat y la app durante las 4 semanas de la prueba.

> **Estado**: las reglas de la sección 4 son una **propuesta**. Hasta que Diego y JP las confirmen
> (supuesto del PRD por validar), el hito 1 sigue en `in-progress`.

La pregunta que responde la prueba: ¿reservar en la app cuesta **no más tiempo ni pasos** que
mandar el mensaje? Si no, el cliente habitual no la adopta.

Para invitar a los piloto (lista previa para Diego y JP, mensaje para el grupo y qué avisos recibe
cada entrenador), ver `docs/lanzamiento-grupo.md` (hito 4).

---

## 1. Línea base: el chat

Cifras del grupo "Noticias Nivel" (export de WhatsApp sin multimedia, 09/06/25 a 16/12/26), tal
como las recoge el PRD. No se recalculan aquí.

| Qué | Dato |
|---|---|
| Mensajes de clientes | 1.241 |
| Avisos de que irán | 566 |
| Con hora exacta | 417 (74 %) |
| Vagos ("llego temprano", "x2", "yo también") | 149 (26 %) |
| Confirmaciones de Diego ("Listo", "Queda") | unas 125 |
| Cancelaciones o reprogramaciones informales | unas 16 |

**Costo del cliente por aviso: 1 mensaje, sin cuenta ni login.** Los habituales repiten la misma
hora semana a semana, y cada repetición es un solo mensaje. Ese es el listón: la reserva de "la
hora de siempre" en la app no debe superarlo.

**Costo de Diego**: lee el mensaje, responde "Listo" o "Queda" y cuenta el aforo de memoria. No
hay otro mecanismo de confirmación ni de conteo.

Lo que el chat no mide y la app sí cambia: el 26 % de avisos vagos no trae hora exacta, así que
Diego los interpreta hoy; la app obliga a elegir una hora de una franja de 30 minutos.

## 2. Línea base: la app

Recorrido leído en el código el 2026-12-22 (sin usuarios). Un **toque** es una acción del cliente:
tocar un botón o escribir en un campo. Los **tiempos** se rellenan con el protocolo de la
sección 3; este documento no inventa cifras.

| Escenario | Pasos hoy | Toques | Tiempo medido |
|---|---|---|---|
| Reservar con la sesión ya abierta | 1. elegir el día en el calendario · 2. elegir la hora en el bloque del entrenador · 3. elegir la zona (gym o gabinete) · 4. "Confirmar reserva" | 4 (más cerrar el aviso de éxito) | _por medir_ |
| Reservar la hora de siempre (desde el hito 2, 2026-12-22) | Tarjeta "Tu hora de siempre" arriba del calendario: un botón por día libre ("Mañana 07:30") con la hora, entrenador y zona de su última reserva | 1 | _por medir_ |
| Reservar la hora de siempre (antes del hito 2) | Los mismos 4 pasos: la app no recordaba la última hora ni ofrecía repetirla | 4 | _por medir_ |
| Reservar con plan dúo | Igual, pero solo se ofrece el gym; la zona sigue siendo un toque | 4 | _por medir_ |
| Primer acceso de un cliente con cuenta | Correo, contraseña e "Iniciar sesión" (2 campos y 1 botón), o "Continuar con Google"; luego los 4 pasos de reservar | 3 (o 1 con Google) + 4 | _por medir_ |
| Cancelar una cita | "Mis citas" → "Cancelar cita" → confirmar en el diálogo | 3 | _por medir_ |
| Cambiar una cita | "Mis citas" → "Reprogramar" → elegir día, hora y zona nuevas → confirmar | por contar al medir | _por medir_ |

Fuentes: `src/components/BookingView.tsx`, `src/components/TimeSelectionView.tsx`
(`time-slot-*`, `zone-*`, `time-selection-confirm`), `src/app/login/page.tsx`,
`src/components/client/ClientAppointmentsView.tsx`, `CancelAppointmentDialog.tsx` y
`RescheduleDialog.tsx`.

Lectura honesta de la comparación: con la sesión abierta, la app pedía **4 toques contra 1
mensaje**, y el primer acceso suma el login. Desde el hito 2, la hora de siempre se reserva con
**1 toque** (igual que el mensaje) si el cliente ya reservó antes; otra hora o la primera reserva
siguen con los 4 pasos. La tarjeta toma la última reserva no cancelada y ofrece hasta 3 días con
esa hora libre en las próximas 2 semanas. Esta tabla se vuelve a llenar, con el mismo protocolo, cuando cambie el flujo.

Fuera de esta línea base: el alta de cuenta de un cliente nuevo y los fallos de envío de correo
(hito 3), y el aviso que recibe Diego por cada reserva (hito 4).

## 3. Protocolo de observación cronometrada

Observación **cualitativa** de 5–8 clientes habituales más Diego y JP. No se promedia como
estadística: se anota cada caso y se buscan patrones y fricciones.

### 3.1 Antes de empezar (entrevistas cortas)

Completan las preguntas abiertas del PRD. Se anotan las respuestas con la fecha.

- A Diego y JP: ¿qué % de reservas hechas por el propio cliente en la app consideran éxito?
- A Diego y JP: ¿cuánto tiempo dedican hoy, en una semana normal, a confirmar y contar aforo?
- A Diego y JP: ¿quiénes son los 5–8 clientes piloto?
- A cada cliente piloto: ¿iPhone o Android, y qué tan cómodo se siente con el celular?
- A cada cliente piloto: ¿qué hora usa casi siempre y con cuánta frecuencia cambia?

### 3.2 Medición del cliente

**Tarea**: "Reserva tu hora de siempre para mañana", desde el celular que el cliente usa a diario.

| Regla | Detalle |
|---|---|
| Inicio | El cliente toca el ícono de la app (o abre el enlace). |
| Fin | Ve el aviso de reserva confirmada. |
| Referencia | Se cronometra también enviar el mensaje de WhatsApp equivalente, desde abrir el grupo hasta tocar "enviar". |
| Intentos | Dos por cliente: primera vez y repetición una semana después (aprendizaje). |
| Ayuda | Se anota si pidió ayuda y a quién (observador, Diego, chat). Un intento con ayuda no cuenta como "solo". |
| Qué no se hace | No se guía al cliente ni se le adelanta el siguiente paso. |

Registro por intento:

| Cliente | Dispositivo | Intento (1.º / repetición) | Canal (app / mensaje) | Segundos | Toques | Pidió ayuda (sí/no, a quién) | Fricción observada |
|---|---|---|---|---|---|---|---|
| | | | | | | | |

"La app no es más lenta ni tiene más pasos que el mensaje" se lee así: en la repetición, el tiempo
de la app no supera al del mensaje en los mismos clientes, y los toques no superan los del mensaje
(1). Mientras eso no se cumpla, el hito 2 no está terminado.

### 3.3 Medición de Diego y JP

**Tarea**: "Registra esta asistencia que un cliente avisó por el chat" (mensaje real o de ejemplo).

| Qué | Cómo se mide |
|---|---|
| Hoy (línea base) | Desde que lee el mensaje hasta responder "Listo" o "Queda" y contar el aforo. |
| Con la app (hito 2b) | Desde que lee el mensaje hasta que la asistencia queda registrada en la app. |
| Semanal | Minutos que dice dedicar a confirmar y contar, antes y después (entrevista). |

Con la app (hito 2b): en **Citas**, el botón **Registrar una cita** abre el formulario. Se elige el
cliente, el día (hoy por defecto), una hora libre y la zona (gym por defecto) y se toca
**Registrar**: son 4 toques en el caso típico. Se aplican las mismas reglas que a una reserva del
cliente (aforo, duplicados, plan, horario de atención) y la app confirma "Listo, quedó registrada
la cita de {cliente} a las {hora}".

Registro por observación:

| Quién | Fecha | Mensaje de ejemplo | Tiempo hoy (s) | Tiempo con la app (s) | Observaciones |
|---|---|---|---|---|---|
| | | | | | |

### 3.4 Conteo semanal

Cada semana, de lunes a domingo, durante las 4 semanas:

| Semana | Mensajes de asistencia en el grupo | Reservas de piloto hechas por el cliente en la app | Asistencias registradas por el entrenador desde el chat | Clientes que completaron la primera reserva solos |
|---|---|---|---|---|
| Línea base (previa) | | n/d | n/d | n/d |
| 1 | | | | |
| 2 | | | | |
| 3 | | | | |
| 4 | | | | |

Desde el hito 2b cada reserva guarda quién la registró (`bookings.created_by`): vacío si la hizo
el propio cliente y el id del entrenador si la registró él. Las dos columnas de la app salen de esta
consulta en Supabase (SQL Editor), cambiando las fechas de la semana:

```sql
select
  count(*) filter (where created_by is null)  as hechas_por_el_cliente,
  count(*) filter (where created_by is not null) as registradas_por_el_entrenador
from public.bookings
where status <> 'cancelled'
  and created_at >= '2027-01-04' and created_at < '2027-01-11' -- lunes a lunes
  and client_id in (select id from public.user_profiles where email in ('cliente1@…', 'cliente2@…')); -- solo los piloto
```

Las reservas anteriores al hito 2b no tienen este dato y cuentan como hechas por el cliente.

Al cierre de la prueba (hito 5), la función `pilot_weekly_report` devuelve las 4 semanas de una vez,
con las canceladas y los piloto que hicieron solos su primera reserva. La consulta y la regla para
decidir entre publicar, ajustar o volver al chat están en `docs/lectura-prueba.md`.

### 3.5 Cómo se corresponde con las métricas del PRD

| Métrica del PRD | Dónde se mide |
|---|---|
| Tiempo y pasos de reservar la hora de siempre, app frente a mensaje | 3.2, repetición |
| % de reservas de piloto hechas por el cliente en la app | 3.4 |
| Tiempo del entrenador en registrar una asistencia avisada por chat | 3.3 |
| Mensajes de asistencia en el grupo por semana | 3.4 |
| Clientes que completan la primera reserva solos | 3.2 (primer intento) y 3.4 |
| Tiempo de Diego confirmando y contando aforo | 3.1 y 3.3 |

## 4. Reglas de convivencia (propuesta)

Valen durante las 4 semanas, solo para los **clientes piloto**. Parten de la decisión de Ricardo
del 2026-12-18: el chat sigue siendo un canal válido. Se confirman con Diego y JP antes de
publicarlas en el grupo (hito 4).

1. **Los dos canales valen.** Un cliente piloto puede reservar en la app o avisar por el chat.
   Nadie queda sin reserva por no usar la app.
2. **Un solo aviso por reserva.** Quien reserva en la app no repite el aviso por el chat, y quien
   avisa por el chat no reserva también en la app.
3. **El chat se sigue confirmando como hoy** ("Listo", "Queda") hasta que exista el registro
   rápido del entrenador (hito 2b). Cuando exista, Diego o JP registran en la app lo que se avisó
   por el chat, de modo que el aforo quede en un solo lugar.
4. **Antes de contar el aforo, se revisa la app.** Si hay una reserva en la app a esa hora, no se
   vuelve a contar el mismo aviso del chat; así se evitan los duplicados.
5. **Cancelar y cambiar**: también valen por el chat. La app cubre cancelar y reprogramar desde
   "Mis citas", y se alienta a usarla, pero no es obligatoria durante la prueba.
6. **El grupo social no cambia.** Cumpleaños, ventas y objetos olvidados siguen en el grupo; la
   app solo cubre reservas, cancelaciones y cambios.

Queda fuera de las reglas y **sin decidir**:

- Cómo se informan los cierres y feriados dentro de la app: hasta entonces siguen por el grupo.
- Las preguntas "¿hay clase?" y "¿qué horarios hay?": no tienen un canal definido.
- Las horas intermedias que usan algunos clientes (6:10, 6:15, 7:45) frente a las franjas de 30
  minutos.
- Reservar con acompañante ("llegamos 2"): hoy solo existe el plan dúo.
- Qué aviso recibe Diego cuando alguien reserva, y desde qué hito de `avisos-reservas`.

### 4.1 Primer acceso de los clientes piloto (hito 3)

La app **no tiene registro con correo**: un cliente nuevo crea su cuenta tocando
**«Continuar con Google»**, que aparece primero en la pantalla de acceso con la indicación
"¿Primera vez? Entra con tu cuenta de Google. No necesitas crear una contraseña." Entrar con Google
no envía correo, así que no lo afecta el límite de envío de Supabase.

Antes de invitar a los piloto:

- [ ] Cada cliente piloto tiene una cuenta de Google en el celular con el que reservará. Si alguno
      no la tiene, el entrenador le crea una cuenta con correo y contraseña y se la entrega en persona.
- [ ] El SMTP propio de producción está configurado (`docs/correo-acceso.md`). Sin él, el correo
      integrado de Supabase permite unos 2 correos por hora y vuelve el error 429 que vio el QA del
      16/12. Es un paso del panel de Supabase, fuera del repo.
- [ ] Los piloto se invitan en tandas pequeñas (2 o 3 por día), no todos el mismo día.

Si algo falla, la app ya lo explica en español: clave errada, demasiados intentos, sin conexión o
"No pudimos enviarte el correo en este momento. Entra con Google o inténtalo más tarde."

## 5. Para cerrar el hito 1

- [ ] Diego y JP confirman o ajustan las reglas de la sección 4.
- [ ] Hechas las entrevistas de 3.1 y la línea base de 3.2 y 3.3 con el chat y la app actuales.
- [ ] Las preguntas abiertas del PRD quedan contestadas o marcadas como pendientes de otro hito.
- [ ] El hito 1 pasa a `complete` en el PRD.
