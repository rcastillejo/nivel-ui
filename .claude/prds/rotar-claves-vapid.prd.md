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

## Users
- **Primary**: Ricardo (administra el despliegue); quiere activar y rotar los avisos sin tocar tres paneles.
- **Secondary**: entrenadores y clientes; tras una rotación deben poder reactivar los avisos con un toque.
- **Not for**: staging (usa sus propios secretos; ver Out of scope).

## Hypothesis
We believe **un Action manual que genera el par VAPID y lo reparte a Supabase y Vercel** will **dejar los avisos listos o rotados con una sola ejecución** for **Ricardo**.
We'll know we're right when **la primera ejecución deja los avisos funcionando en producción sin pasos manuales y una rotación se completa en una ejecución, sin que la clave privada aparezca en logs ni artefactos**.

## Success Metrics
| Metric | Target | How measured |
|---|---|---|
| Pasos manuales para activar los avisos | 1 (ejecutar el Action) | Guía `docs/avisos-push.md` |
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

**Out of scope**
- Staging — su Supabase y sus Previews usan otros secretos; se evalúa aparte.
- Mover la clave pública a la función para evitar el redeploy (opción D del análisis).
- Aviso proactivo a los usuarios de que deben reactivar los avisos.
- Probar un envío real a un celular desde el Action.

## Delivery Milestones
| # | Milestone | Outcome | Status | Plan |
|---|---|---|---|---|
| 1 | Los celulares pueden reactivar los avisos tras cambiar la clave | Si cambia la clave VAPID, tocar "Activar avisos" crea una suscripción nueva en lugar de fallar | pending | `.claude/plans/rotar-claves-vapid-hito-1.plan.md` |
| 2 | Action de generación y rotación | Ricardo ejecuta un workflow y las claves quedan en Supabase y Vercel, con redeploy | pending | `.claude/plans/rotar-claves-vapid-hito-2.plan.md` |

## Open Questions
- [ ] ¿`VAPID_SUBJECT` (un `mailto:` del gym) es el correo de Ricardo o uno del gym?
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
| El token de Vercel tiene demasiado alcance | Media | Alto | Token propio del Action, limitado al equipo; solo se usa el proyecto `nivel-ui` |

---
*Status: DRAFT — requirements only.*
