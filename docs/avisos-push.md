# Avisos push: puesta en marcha

Guía del hito 1 del PRD `.claude/prds/avisos-reservas.prd.md`. Este hito deja la
app instalable y el botón **Activar avisos** en la cabecera del cliente y del
entrenador. Todavía no se envía ningún aviso: eso llega en el hito 2.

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

1. En tu computadora, genera el par de claves VAPID:

   ```bash
   npx web-push generate-vapid-keys
   ```

   Muestra una clave pública y una privada. La privada es un secreto: no la
   pegues en chats, issues ni en el repositorio.

2. En Vercel, proyecto nivel-ui, Settings > Environment Variables, crea
   `NEXT_PUBLIC_VAPID_PUBLIC_KEY` con la clave **pública**, para Production
   (y Preview si quieres probar en previews).

3. Guarda la clave **privada** en tu gestor de contraseñas. En el hito 2 irá
   como variable secreta del servidor (`VAPID_PRIVATE_KEY`), nunca con el
   prefijo `NEXT_PUBLIC_`.

4. Vuelve a desplegar producción (Deployments > Redeploy) para que la clave
   pública entre al build.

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

## Si cambias las claves

Las suscripciones guardadas quedan atadas a la clave pública con la que se
crearon. Si generas claves nuevas, cada persona debe apagar y volver a
activar los avisos.
