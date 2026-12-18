# Avisos push: puesta en marcha

Guía de los hitos 1 a 3 del PRD `.claude/prds/avisos-reservas.prd.md`. El hito 1
deja la app instalable y el botón **Activar avisos** en la cabecera del cliente y
del entrenador. El hito 2 envía el aviso al entrenador cuando un cliente reserva,
cancela o mueve su cita. El hito 3 avisa al cliente cuando el gym le cancela una
cita.

## Qué hace la app

- Es instalable (manifest, íconos y `/sw.js`). En iPhone los avisos solo
  funcionan con iOS 16.4 o más nuevo y con la app abierta desde el ícono de
  inicio; la app lo explica al tocar **Activar avisos**.
- Al activar, el celular pide permiso y se guarda una fila en
  `push_subscriptions` (solo con las funciones `save_push_subscription` y
  `delete_push_subscription`; nadie lee la tabla desde la app).
- Al apagar o al cerrar sesión, se borra la fila de ese celular.
- La clave pública la pide la app a la función `notices` de Supabase (con la
  sesión de quien entró). Si a Supabase le falta alguna de las tres claves, la
  función responde sin clave y el botón no aparece. En modo local (sin
  Supabase), la clave sale de `NEXT_PUBLIC_VAPID_PUBLIC_KEY`.

## Paso de Ricardo (una vez)

El Action **Rotar claves de avisos (VAPID)** genera las claves y las guarda en
Supabase. No usa Vercel ni redespliega: la app pide la clave pública a Supabase.
La privada nunca aparece en el log.

1. En GitHub, repositorio nivel-ui, Actions > **Rotar claves de avisos (VAPID)** >
   Run workflow.
2. En `contacto`, escribe el correo de contacto de los avisos (por ejemplo el del
   gimnasio). Deja `confirmacion` vacío.
3. Ejecútalo. Si el ambiente `production` pide revisión, apruébala.
4. Espera el mensaje "Listo". En unos minutos el botón **Activar avisos** aparece
   en la app; si no, ciérrala y ábrela de nuevo.

Usa los secretos `SUPABASE_ACCESS_TOKEN` y `SUPABASE_PROJECT_ID`, que ya tienen
los despliegues de Supabase. Si el Action falla, el mensaje dice en qué paso y
con qué código HTTP. Se niega a seguir si ya hay claves y `confirmacion` no dice
`ROTAR` (ver "Si cambias las claves"), o si el contacto no es un correo o una
dirección `https://`.

Si existe `NEXT_PUBLIC_VAPID_PUBLIC_KEY` en Vercel, la app ya no la usa con
Supabase; se puede borrar desde el panel cuando quieras.

## Alternativa: a mano

Si prefieres no usar el Action:

1. En tu computadora, genera el par de claves VAPID:

   ```bash
   npx web-push generate-vapid-keys
   ```

   Muestra una clave pública y una privada. La privada es un secreto: no la
   pegues en chats, issues ni en el repositorio.

2. Guarda la clave **privada** en tu gestor de contraseñas. Va solo como
   secreto de la función de Supabase (paso 3), nunca con el prefijo
   `NEXT_PUBLIC_` ni en Vercel.

3. Guarda los tres secretos de las funciones `bookings` y `notices` en Supabase
   (proyecto de producción; los secretos valen para todas las funciones). En tu computadora, con la CLI de Supabase enlazada al proyecto:

   ```bash
   supabase secrets set VAPID_PUBLIC_KEY=<clave pública> VAPID_SUBJECT=mailto:<correo del gym>
   supabase secrets set VAPID_PRIVATE_KEY=<clave privada>
   ```

   O en el panel: Edge Functions > Secrets. `VAPID_SUBJECT` debe empezar con
   `mailto:` o `https://`. Si falta cualquiera de los tres, la función no envía
   avisos, no entrega la clave y las reservas siguen igual. No hace falta
   desplegar la función ni la app.

## Qué avisa el hito 2

- Al entrenador de la cita, cuando el **cliente** reserva, cancela o la mueve
  (de hora, de zona o de entrenador). Si cambia de entrenador, el anterior
  recibe "Cita movida" y el nuevo "Nueva reserva".
- El aviso muestra solo el primer nombre del cliente, la fecha y hora de Lima y
  la zona. Tocarlo abre la pestaña del entrenador.
- Cada cambio queda en `booking_events`; cada intento de envío, en
  `notification_log`. Un cambio de hace más de 2 horas ya no se envía.
- Si el entrenador no tiene celulares activos, el intento queda como `skipped`
  con `sin_celulares`: no es un error, no había a dónde enviar. El correo
  de respaldo para estos casos está diferido (issue #308). `failed` queda para los envíos que sí se intentaron y
  fallaron.

## Qué avisa el hito 3

- Al cliente, cuando el **gym** le cancela una cita: el entrenador la cancela
  desde su pestaña, o congela el plan del cliente y eso cancela citas.
- Lo que hace el propio cliente nunca le avisa a él.
- Varias citas canceladas a la vez van en un solo aviso ("Diego canceló 3 de tus
  citas, la primera el …"). Si las canceló más de un entrenador, dice "El gym".
  Tocarlo abre **Mis citas**.
- El entrenador no espera el envío: tras cancelar o congelar, su app llama a la
  función `notices`, que responde enseguida y envía en segundo plano. Las
  reservas del cliente también envían lo pendiente del otro lado.
- Si esa llamada falla, el aviso queda pendiente y sale con la siguiente
  cancelación o reserva, siempre que no hayan pasado 2 horas.
- Sin celulares activos del cliente queda `skipped` con `sin_celulares`.

## Cómo probar

1. Abre la app en un Android con Chrome, inicia sesión y toca **Activar avisos**.
   Acepta el permiso: el botón cambia a **Avisos activados**.
2. En iPhone: Compartir > Agregar a inicio, abre Nivel desde ese ícono y toca
   **Activar avisos**.
3. Para ver cuántos celulares hay activos (como administrador, en el SQL editor
   de Supabase):

   ```sql
   SELECT count(*) FROM public.push_subscriptions WHERE disabled_at IS NULL;
   ```

4. Para ver los últimos avisos y cómo terminaron:

   ```sql
   SELECT e.kind, e.starts_at, l.status, l.devices, l.detail, l.created_at
   FROM public.notification_log l
   JOIN public.booking_events e ON e.id = l.event_id
   ORDER BY l.created_at DESC
   LIMIT 20;
   ```

## Si cambias las claves

Para cambiarlas, ejecuta el Action con `confirmacion` = `ROTAR`.

Las suscripciones guardadas quedan atadas a la clave pública con la que se
crearon. Tras cambiar las claves, cada persona ve de nuevo **Activar avisos**
(la app nota que la suscripción del celular es de otra clave) y basta un toque:
la app da de baja la suscripción vieja, borra su fila y crea una nueva con la
clave actual. Si el navegador no informa con qué clave se creó la suscripción,
la app la reemplaza igual al tocar **Activar avisos**.
