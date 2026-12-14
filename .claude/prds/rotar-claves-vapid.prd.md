# Generar y rotar las claves VAPID desde un Action

## Problem
Para que los avisos push funcionen, Ricardo debe generar a mano un par de claves VAPID, copiar la pública a Vercel, guardar la privada y dos datos más como secretos de Supabase y redesplegar (`docs/avisos-push.md`, "Pasos de Ricardo"). Son cinco pasos manuales en tres sitios; un error deja los avisos rotos sin que nadie lo note, y no hay forma ordenada de rotar la clave si se filtra. Los hitos 1 a 3 de avisos están construidos pero sin probar en un celular real porque falta este paso.

## Evidence
- `docs/avisos-push.md`: pasos 1 a 5 manuales; "Si cambias las claves" dice que cada persona debe reactivar los avisos.
- `.github/workflows/supabase-functions.yml`: ya usa `SUPABASE_ACCESS_TOKEN` y `SUPABASE_PROJECT_ID` como secretos de GitHub.
- `src/core/services/BrowserPushDevice.ts:42`: `subscribe` no maneja una suscripción existente con otra clave; el navegador la rechaza con `InvalidStateError` (comportamiento estándar de Push API, por verificar en un celular).
- Decisión de Ricardo (2026-12-14): frontend en Vercel; opción A (Action manual `workflow_dispatch`).
- Referencia: `rcastillejo/expense-ingest` (mismo dueño) ya resolvió esto: un solo secret `VAPID_KEYS` en Supabase, la función `push-config` (con JWT) entrega la clave pública derivada del secret, el contacto VAPID es la URL de la página y el workflow `rotar-vapid.yml` solo escribe ese secret. Con ese diseño no hacen falta ni el correo de contacto, ni la variable de Vercel, ni un token de Vercel, ni redeploy (`.claude/plans/pwa-notificaciones-push.plan.md`, sección "Rotación de VAPID_KEYS").

## Users
- **Primary**: Ricardo (administra el despliegue); quiere activar y rotar los avisos con una sola ejecución, sin tocar Vercel.
- **Secondary**: entrenadores y clientes; tras una rotación deben poder reactivar los avisos con un toque.
- **Not for**: staging (usa sus propios secretos; ver Out of scope).

## Hypothesis
We believe **un Action manual que genera el par VAPID y lo guarda en Supabase** will **dejar los avisos listos o rotados con una sola ejecución** for **Ricardo**.
We'll know we're right when **la primera ejecución deja los avisos funcionando en producción sin pasos manuales y una rotación se completa en una ejecución, sin que la clave privada aparezca en logs ni artefactos**.

## Success Metrics
| Metric | Target | How measured |
|---|---|---|
| Pasos manuales para activar los avisos | 1 (ejecutar el Action); 0 en Vercel | Guía `docs/avisos-push.md` |
| Fugas de la clave privada | 0 | Revisión de logs del Action y prueba que busca la clave en la salida |
| Celulares que no pueden reactivar tras rotar | 0 | Prueba unitaria del dispositivo + prueba en un celular |
| Costo | S/ 0 | GitHub Actions y APIs gratuitas |

## Scope
**MVP**
- Action `workflow_dispatch` para producción, solo desde `main`, con entorno `vapid` de GitHub (aprobación recomendada) y confirmación escrita (`ROTAR`).
- Genera el par con Node (`crypto`, ECDH P-256), sin dependencias nuevas.
- **Solo escribe secretos de Supabase** (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`) con el `SUPABASE_ACCESS_TOKEN` que ya existe. No toca Vercel y no redespliega.
- `VAPID_SUBJECT` es la URL de la app (`https://nivel-ui.vercel.app`), no un correo.
- Una función `push-config` (con sesión) entrega la clave pública al navegador; la app deja de leer `NEXT_PUBLIC_VAPID_PUBLIC_KEY`.
- La privada se enmascara y nunca se imprime ni se sube como artefacto.
- Tras rotar, la app deja reactivar los avisos: `subscribe` descarta la suscripción vieja con otra clave y vuelve a suscribir; el botón no queda en "Avisos activados" con una suscripción muerta.
- Actualizar `docs/avisos-push.md`.

**Out of scope**
- Staging — su Supabase y sus Previews usan otros secretos; se evalúa aparte.
- Rotación sin pérdida (clave pública por suscripción y reactivación automática de los celulares): es la "fase 2" de `expense-ingest`; se evalúa después de ver cuántos celulares hay.
- Aviso proactivo a los usuarios de que deben reactivar los avisos.
- Probar un envío real a un celular desde el Action.

## Delivery Milestones
| # | Milestone | Outcome | Status | Plan |
|---|---|---|---|---|
| 1 | La app obtiene la clave pública del servidor y puede reactivar tras un cambio | Rotar la clave no exige compilar la app; si cambia, tocar "Activar avisos" crea una suscripción nueva en lugar de fallar | pending | `.claude/plans/rotar-claves-vapid-hito-1.plan.md` |
| 2 | Action de generación y rotación | Ricardo ejecuta un workflow y las claves quedan en Supabase, sin tocar Vercel | pending | `.claude/plans/rotar-claves-vapid-hito-2.plan.md` |

## Open Questions
- [ ] ¿Las suscripciones viejas deben marcarse como deshabilitadas en la base al rotar, o basta con que cada celular reactive?

Resueltas al adoptar el diseño de `expense-ingest`: correo de contacto (se usa la URL), variable en Vercel (ya no se usa) y token de Vercel (ya no hace falta).

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Rotar invalida todos los celulares activos | Alta | Medio | Hito 1 deja reactivar con un toque; confirmación escrita |
| Entre rotar el secreto y que cada celular reactive, los envíos fallan | Alta | Bajo | La rotación solo se hace ante una sospecha de filtración; el hito 1 hace la reactivación de un toque |
| La privada pasa por el runner de GitHub | Media | Medio | `::add-mask::`, sin `set -x`, sin artefactos; los valores van a la CLI por archivo `600` y no por la línea de comandos |
| El `SUPABASE_ACCESS_TOKEN` es de toda la cuenta | Media | Alto | Workflow que solo escribe los secretos VAPID, solo desde `main`, entorno `vapid` con aprobación; proteger `main` |

---
*Status: DRAFT — requirements only.*
