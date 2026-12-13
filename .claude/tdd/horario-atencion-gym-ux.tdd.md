# TDD: horario de atención, revisión de UX en teléfono

**Fuente**: revisión de UX (ecc:frontend-design-direction) del PRD `.claude/prds/horario-atencion-gym.prd.md`, con capturas a 390x844 y 1440x900 del PR temporal #278 (no integrado).

## Recorrido

Como administrador del gimnasio, quiero abrir "Horario del gimnasio" y "Ajustes de reservas" desde el teléfono sin que la página se mueva de lado, para editar el horario con comodidad.

## Hallazgos de las capturas

| Captura | Observación |
|---|---|
| movil-390x844-02-pestanas | La 4.ª pestaña se sale del panel; la captura de página completa mide 466 px en un viewport de 390 px |
| movil-390x844-06-foco | Al pasar el foco con Tab a "Lunes", la página entera se desplaza de lado (desborde real); el anillo de foco se ve |
| movil-390x844-04/07 | Editor, aviso de confirmación y botones caben en el ancho; sin problemas |
| escritorio-1440x900-08 | Guardado, cambios programados e historial se leen bien |

## Tarea

| # | Qué se garantiza | Prueba | Tipo | RED | GREEN |
|---|---|---|---|---|---|
| 1 | Con cuenta en gym_admins y 5 pestañas, la página no es más ancha que el teléfono en Disponibilidad, Horario del gimnasio y Ajustes de reservas | `e2e-supabase/responsive-movil.spec.ts: con las pestañas del administrador el panel cabe en el ancho del teléfono` | E2E | CI commit 2a888f7: `administrador, disponibilidad: la página se sale 178px de la pantalla` (1 failed, 17 passed) | CI del commit del arreglo (ver PR #279) |

## Arreglo

`src/app/trainer/page.tsx`: `nav` con `overflow-x-auto` y `aria-label`; pestañas con `shrink-0 whitespace-nowrap px-4 sm:px-6`. La barra se desliza dentro del panel y la pestaña siguiente asoma cortada, lo que indica que hay más.

## Validación local

`npm run validate` (husky) en verde. Sin navegadores locales: el E2E corre solo en CI.

## Pendiente / no probado

- No se probó en un teléfono real ni con lector de pantalla.
- La pestaña activa no se centra sola al entrar; si queda fuera de vista hay que deslizar.

## Tarea 2: fallo intermitente del plan dúo (encontrado por la CI de este PR)

En la corrida del commit b9d66aa falló `e2e-supabase/planes-duo.spec.ts` ("se ofrece el gabinete a un cliente con plan dúo"), que había pasado en la corrida anterior. Causa: `BookingView` pedía el plan con `vm.clientId` vacío, porque su efecto corre antes que el del proveedor que fija el id; esa carga sin cliente devolvía null y, si llegaba después de la carga buena de `ClientProgramView`, borraba el plan dúo y la pantalla volvía a ofrecer el gabinete.

| # | Qué se garantiza | Prueba | Tipo | RED | GREEN |
|---|---|---|---|---|---|
| 2 | Sin id de cliente no se consulta ni se borra el plan ya cargado | `ProgramViewModel.test.ts: sin id de cliente no consulta ni borra el plan ya cargado` | unit | `expected "spy" to not be called at all, but actually been called 1 times` | 82/82 |
| 3 | Si dos cargas del plan se cruzan, gana la última pedida | `ProgramViewModel.test.ts: si dos cargas se cruzan, gana la última que se pidió aunque llegue antes` | unit | recibió `id: "viejo"` en vez de `"nuevo"` | 82/82 |

Arreglo: `loadActiveProgram` sale sin hacer nada con id vacío y descarta respuestas de cargas que ya no son la última; `BookingView` carga el plan cuando el id del cliente está disponible.
