# Generar y rotar las claves VAPID desde un Action

## Problem
Para que los avisos push funcionen, Ricardo debe generar a mano un par de claves VAPID, copiar la pública a Vercel, guardar la privada y dos datos más como secretos de Supabase y redesplegar (`docs/avisos-push.md`, "Pasos de Ricardo"). Son cinco pasos manuales en tres sitios; un error deja los avisos rotos sin que nadie lo note, y no hay forma ordenada de rotar la clave si se filtra. Los hitos 1 a 3 de avisos están construidos pero sin probar en un celular real porque falta este paso.

## Evidence
- `docs/avisos-push.md`: pasos 1 a 5 manuales; "Si cambias las claves" dice que cada persona debe reactivar los avisos.
- `docs/ambientes.md` y `scripts/staging-preparar.sh`: ya cargan variables en Vercel con su API (`POST /v10/projects/{p}/env?upsert=true`) con `VERCEL_TOKEN`.
- `.github/workflows/supabase-functions.yml`: ya usa `SUPABASE_ACCESS_TOKEN` y `SUPABASE_PROJECT_ID` como secretos de GitHub.
- `src/core/services/BrowserPushDevice.ts:42`: `subscribe` no maneja una suscripción existente con otra clave; el navegador la rechaza con `InvalidStateError` (comportamiento estándar de Push API, por verificar en un celular).
- Decisión de Ricardo (2026-12-14): frontend en Vercel; opción A (Action manual `workflow_dispatch`).
- Assumption — "redeploy" de Vercel por API vuelve a compilar con las variables actuales; needs validation en la primera ejecución real.
- Ricardo (2026-12-16, hilo de avisos): "Necesito que el token en vercel tambien sea creado". No se crean tokens de acceso por él; ante la alternativa de quitar el token, eligió "Cambiar la app".
- Memoria del proyecto (2026-12-13, PR #281): Vercel Hobby llegó al límite diario de despliegues ("retry in 24 hours"); un Action que redespliega puede quedar a medias por ese límite.

## Users
- **Primary**: Ricardo (administra el despliegue); quiere activar y rotar los avisos sin tocar tres paneles.
- **Secondary**: entrenadores y clientes; tras una rotación deben poder reactivar los avisos con un toque.
- **Not for**: staging (usa sus propios secretos; ver Out of scope).

## Hypothesis
We believe **un Action manual que genera el par VAPID y lo reparte a Supabase y Vercel** will **dejar los avisos listos o rotados con una sola ejecución** for **Ricardo**.
We'll know we're right when **la primera ejecución deja los avisos funcionando en producción sin pasos manuales y una rotación se completa en una ejecución, sin que la clave privada aparezca en logs ni artefactos**.

Hito 3: We believe **que la app lea la clave pública desde Supabase** will **quitar el token de Vercel, la variable de GitHub y el redespliegue** for **Ricardo**.
We'll know we're right when **activar los avisos en producción solo requiere ejecutar el Action escribiendo el correo de contacto, y el botón "Activar avisos" aparece sin redesplegar**.

## Success Metrics
| Metric | Target | How measured |
|---|---|---|
| Pasos manuales para activar los avisos | 1 (ejecutar el Action) | Guía `docs/avisos-push.md` |
| Credenciales nuevas que Ricardo debe crear (hito 3) | 0 | El Action solo usa secretos que ya existen en GitHub |
| Redespliegues de Vercel al activar o rotar (hito 3) | 0 | El Action no llama a Vercel |
| Fugas de la clave privada | 0 | Revisión de logs del Action y prueba que busca la clave en la salida |
| Celulares que no pueden reactivar tras rotar | 0 | Prueba unitaria del dispositivo + prueba en un celular |
| Costo | S/ 0 | GitHub Actions y APIs gratuitas |

## Scope
**MVP**
- Action `workflow_dispatch` para producción, con entorno `production` de GitHub y confirmación escrita (`ROTAR`) cuando ya existen claves.
- Genera el par con Node (`crypto`, ECDH P-256), sin dependencias nuevas.
- Guarda la privada, la pública y `VAPID_SUBJECT` como secretos de Supabase; guarda la pública en Vercel (Production) y redespliega.
- Sin claves existentes genera sin pedir confirmación; con claves existentes se niega salvo `rotar = true` y la confirmación.
- La privada se enmascara y nunca se imprime ni se sube como artefacto.
- Tras rotar, la app deja reactivar los avisos: `subscribe` descarta la suscripción vieja con otra clave y vuelve a suscribir; el botón no queda en "Avisos activados" con una suscripción muerta.
- Actualizar `docs/avisos-push.md`.

**MVP del hito 3**
- La app pide la clave pública al servidor de avisos de Supabase, con la sesión de quien entró, y solo muestra "Activar avisos" si el servidor tiene las tres claves válidas.
- El Action deja de usar Vercel: guarda solo los secretos de Supabase, sin token de Vercel ni redespliegue.
- El correo de contacto se escribe como entrada al ejecutar el Action (sin variable aparte); si se escribe solo el correo, se le agrega `mailto:`.
- Sin conexión a Supabase (modo local), la app sigue usando la variable de entorno como antes.

**Out of scope**
- Staging — su Supabase y sus Previews usan otros secretos; se evalúa aparte.
- ~~Mover la clave pública a la función para evitar el redeploy (opción D del análisis).~~ Entra en el hito 3 por pedido de Ricardo (2026-12-16).
- Borrar `NEXT_PUBLIC_VAPID_PUBLIC_KEY` de Vercel si existe — en Supabase la app ya no la usa; es un paso de panel opcional.
- Aviso proactivo a los usuarios de que deben reactivar los avisos.
- Probar un envío real a un celular desde el Action.

## Delivery Milestones
| # | Milestone | Outcome | Status | Plan |
|---|---|---|---|---|
| 1 | Los celulares pueden reactivar los avisos tras cambiar la clave | Si cambia la clave VAPID, tocar "Activar avisos" crea una suscripción nueva en lugar de fallar | complete (PR #292) | `.claude/plans/rotar-claves-vapid-hito-1.plan.md` |
| 2 | Action de generación y rotación | Ricardo ejecuta un workflow y las claves quedan en Supabase y Vercel, con redeploy | complete (PR #293) | `.claude/plans/rotar-claves-vapid-hito-2.plan.md` |
| 3 | La clave pública viene de Supabase | Ricardo ejecuta el Action escribiendo solo el correo de contacto; sin token de Vercel ni redespliegue, el botón aparece | complete (PR #295) | `.claude/plans/rotar-claves-vapid-hito-3.plan.md` |

## Open Questions
- [ ] ¿`VAPID_SUBJECT` (un `mailto:` del gym) es el correo de Ricardo o uno del gym? (Hito 3: Ricardo lo escribe al ejecutar el Action.)
- [ ] ¿Tras guardar los secretos, las instancias ya abiertas de la función siguen con las claves viejas hasta reiniciarse? TBD — needs validation en la primera ejecución real.
- [ ] ¿Pedir la clave exige sesión o puede ser pública? Se asume con sesión: solo quien entró ve el botón.
- [ ] ¿La variable `NEXT_PUBLIC_VAPID_PUBLIC_KEY` ya existe en Vercel y está compartida con Preview?
- [ ] ¿El proyecto de Vercel lo administra la integración de Supabase (Marketplace)? Si es así, puede bloquear escrituras (ver `docs/ambientes.md`).
- [ ] ¿Las suscripciones viejas deben marcarse como deshabilitadas en la base al rotar, o basta con que cada celular reactive?

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Rotar invalida todos los celulares activos | Alta | Medio | Hito 1 deja reactivar con un toque; pedir confirmación escrita |
| Ventana entre guardar la privada y terminar el redeploy: los envíos fallan | Alta | Bajo | Orden: Vercel (sin efecto hasta compilar), Supabase, redeploy al final; la ejecución es repetible |
| La privada pasa por el runner de GitHub | Media | Medio | `::add-mask::`, sin `set -x`, sin artefactos, entorno `production` con revisor |
| El redeploy no toma la variable nueva | Media | Alto | Verificación posterior: el Action lee el despliegue y avisa si no está `READY` |
| El token de Vercel tiene demasiado alcance | Media | Alto | Hito 3: el Action deja de usar token de Vercel |
| La consulta de la clave falla o tarda y el botón no aparece | Media | Medio | Reintentar al volver a abrir la app; sin clave el botón queda oculto como hoy |
| Una variable vieja en Vercel con otra clave confunde | Baja | Medio | Con Supabase la app ignora la variable; documentar que se puede borrar |

---
*Status: DRAFT — requirements only.*
