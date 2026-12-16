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
- Sin la variable `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, el botón no aparece.

## Pasos de Ricardo (una vez)

El Action **Rotar claves de avisos (VAPID)** genera las claves y las reparte:
la pública en Vercel (solo Production) y en Supabase, la privada solo en
Supabase, y redespliega producción. La privada nunca aparece en el log.

1. En Vercel, Account Settings > Tokens, crea un token con acceso al equipo del
   proyecto nivel-ui.
2. En GitHub, repositorio nivel-ui, Settings > Secrets and variables > Actions:
   - Secreto `VERCEL_TOKEN` con ese token.
   - Variable `VAPID_SUBJECT` con `mailto:` y el correo de contacto de los
     avisos (por ejemplo `mailto:contacto@tu-dominio`), o una dirección
     `https://`.
   - `SUPABASE_ACCESS_TOKEN` y `SUPABASE_PROJECT_ID` ya existen: son los de los
     despliegues de Supabase.
3. En Actions > **Rotar claves de avisos (VAPID)** > Run workflow, deja
   `confirmacion` vacío y ejecútalo. Si el ambiente `production` pide
   revisión, apruébala.
4. Espera el mensaje "Producción redesplegada y lista". Desde ahí el botón
   **Activar avisos** aparece en la app.

Si el Action falla, el mensaje dice en qué paso y con qué código HTTP. Se niega
a seguir si:

- Ya hay claves y `confirmacion` no dice `ROTAR` (ver "Si cambias las claves").
- `NEXT_PUBLIC_VAPID_PUBLIC_KEY` de Vercel la administra una integración o se
  comparte entre Production y otros ambientes: sepárala en el panel y ejecuta
  de nuevo.

Si Supabase rechaza los secretos después de que Vercel ya guardó la pública,
ejecuta de nuevo con `ROTAR`. Si el redespliegue falla (por ejemplo, por el
límite diario de despliegues del plan Hobby), las claves ya quedaron guardadas:
redespliega producción desde el panel de Vercel cuando se pueda.

## Alternativa: a mano

Si prefieres no usar el Action:

1. En tu computadora, genera el par de claves VAPID:

   ```bash
   npx web-push generate-vapid-keys
   ```

   Muestra una clave pública y una privada. La privada es un secreto: no la
   pegues en chats, issues ni en el repositorio.

2. En Vercel, proyecto nivel-ui, Settings > Environment Variables, crea
   `NEXT_PUBLIC_VAPID_PUBLIC_KEY` con la clave **pública**, para Production
   (y Preview si quieres probar en previews).

3. Guarda la clave **privada** en tu gestor de contraseñas. Va solo como
   secreto de la función de Supabase (paso 5), nunca con el prefijo
   `NEXT_PUBLIC_` ni en Vercel.

4. Vuelve a desplegar producción (Deployments > Redeploy) para que la clave
   pública entre al build.

5. Guarda los tres secretos de las funciones `bookings` y `notices` en Supabase
   (proyecto de producción; los secretos valen para todas las funciones). En tu computadora, con la CLI de Supabase enlazada al proyecto:

   ```bash
   supabase secrets set VAPID_PUBLIC_KEY=<clave pública> VAPID_SUBJECT=mailto:<correo del gym>
   supabase secrets set VAPID_PRIVATE_KEY=<clave privada>
   ```

   O en el panel: Edge Functions > Secrets. `VAPID_SUBJECT` debe empezar con
   `mailto:` o `https://`. Si falta cualquiera de los tres, la función no envía
   avisos y las reservas siguen igual. Los secretos rigen en la siguiente
   llamada; no hace falta volver a desplegar la función.

## Qué avisa el hito 2

- Al entrenador de la cita, cuando el **cliente** reserva, cancela o la mueve
  (de hora, de zona o de entrenador). Si cambia de entrenador, el anterior
  recibe "Cita movida" y el nuevo "Nueva reserva".
- El aviso muestra solo el primer nombre del cliente, la fecha y hora de Lima y
  la zona. Tocarlo abre la pestaña del entrenador.
- Cada cambio queda en `booking_events`; cada intento de envío, en
  `notification_log`. Un cambio de hace más de 2 horas ya no se envía.
- Si el entrenador no tiene celulares activos, el intento queda como `failed`
  con `sin_celulares` (el hito 4 lo enviará por correo).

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
- Sin celulares activos del cliente queda `failed` con `sin_celulares`.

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
