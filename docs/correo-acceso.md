# Correo de acceso (Supabase Auth)

Los correos de acceso (confirmación, enlace mágico/código, recuperación de contraseña) los envía **Supabase Auth**.
Este documento explica por qué producción necesita un remitente propio antes del lanzamiento y cómo configurarlo.
Es un ajuste **del panel de Supabase**: producción no se configura desde el repo (`supabase/config.toml` solo
tiene el bloque `[remotes.staging]`).

## El problema que vimos

El 16–17 dic 2026 el registro de errores de producción mostró dos respuestas `429 over_email_send_rate_limit`
sobre `/otp`. Es el límite del **servidor de correo integrado de Supabase**: está pensado para pruebas, envía solo
a miembros del equipo del proyecto y permite del orden de **2 correos por hora** en todo el proyecto. Con clientes
reales, la tercera persona que pida un correo en esa hora no lo recibe.

La app no puede arreglarlo por sí sola: hace falta un SMTP propio.

## Qué configurar (una vez, en producción)

En el panel: **Authentication → Emails → SMTP Settings → Enable custom SMTP**.

| Campo | Valor |
|---|---|
| Sender email | Una dirección del dominio del gimnasio, p. ej. `no-reply@<dominio>` |
| Sender name | `Nivel Gym` |
| Host / Port / User / Password | Los del proveedor SMTP (Resend, Brevo, Postmark, SES, …) |

Pasos:

1. Elige un proveedor y **verifica el dominio** (registros SPF y DKIM; DMARC recomendado). Sin esto los correos
   caen en spam.
2. Crea una credencial SMTP exclusiva para Nivel. No la pegues en el repo ni en el chat: va solo en el panel de
   Supabase (y en el gestor de contraseñas del dueño).
3. Introduce los datos en *SMTP Settings* y guarda.
4. **Sube el límite de envío**: *Authentication → Rate Limits → Rate limit for sending emails*. Con SMTP propio el
   valor por defecto es bajo (30/hora); ajústalo a la demanda esperada de un gimnasio (p. ej. 100/hora).
5. **Plantillas en español**: *Authentication → Emails → Templates*. Traduce *Confirm signup*, *Magic link* /
   *Reset password* y *Change email*. Conserva las variables (`{{ .ConfirmationURL }}`, `{{ .Token }}`, …) tal cual.
6. Comprueba que *Authentication → URL Configuration* tiene como **Site URL** la URL de producción y que los
   enlaces del correo apuntan a ella.

## Verificación

- Pide un correo de acceso con una cuenta que **no** sea miembro del proyecto de Supabase: debe llegar en español,
  desde el remitente configurado y a la bandeja de entrada (no a spam).
- Pide 3 correos seguidos en menos de una hora: ninguno debe responder `429 over_email_send_rate_limit`.
- Revisa *Logs → Auth* en Supabase buscando `over_email_send_rate_limit`: no debe aparecer.

## Otros ambientes

| Ambiente | Correo |
|---|---|
| Local (`supabase start`) | Buzón de pruebas Mailpit en el puerto 54324 (`[local_smtp]` de `config.toml`); `enable_confirmations = false`, no se envía nada real |
| Staging | Correo integrado de Supabase; basta para pruebas y entra con Google, que no envía correo |
| Producción | SMTP propio (este documento) |

## Alternativa sin correo

El inicio de sesión con **Google** no envía correo y no cuenta contra el límite. Mientras el SMTP propio no esté
listo, dirige a los clientes a «Continuar con Google».
