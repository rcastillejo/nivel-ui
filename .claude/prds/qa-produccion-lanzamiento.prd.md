# QA de producción: errores y desajustes antes del lanzamiento

**Origen**: issue #297 (QA en producción del 16 dic 2026, commit `4d5c673`).

## Problem
En la prueba de extremo a extremo en producción, con una cuenta de entrenador y una de cliente, el flujo principal funciona, pero hay 6 errores visibles y 11 desajustes que dañan la confianza antes del lanzamiento. El entrenador queda con el botón "Registrar plan" bloqueado y recibe un mensaje de rechazo equivocado. El cliente ve promesas falsas (un correo que no llega), contadores incorrectos y una guía que no se completa. Si no se corrige, el primer día de uso real genera consultas de soporte y pérdida de confianza.

## Evidence
- Prueba en producción (nivel-ui.vercel.app, commit `4d5c673`) con cuentas creadas para la prueba y ya eliminadas, documentada en el issue #297.
- Logs de Supabase del 16 dic: 2 respuestas `429 over_email_send_rate_limit` en `/otp` del 16 dic, con el servidor de correo por defecto.
- Linter de Supabase (`get_issues`): avisos de seguridad en funciones `SECURITY DEFINER`, `search_path` mutable y protección contra contraseñas filtradas desactivada.
- Observado en el código: `ProgramViewModel.createProgram()` llama a `resetForm()`, que vacía `trainerId`, y nada lo restablece después (la causa está en el ViewModel, no en el componente); `SuccessModal.tsx:69` promete correo; `ClientProgramView.tsx:136` muestra `usedSessions` como "Sesiones realizadas".

## Users
- **Primary (entrenador)**: registra planes, define disponibilidad y atiende citas; necesita que registrar varios planes seguidos funcione y que los mensajes digan la verdad.
- **Primary (cliente)**: reserva, reprograma y cancela; necesita contadores y avisos fiables.
- **Not for**: administradores del gym (sin cambios en sus pantallas) y el flujo de avisos push (hito 4 de avisos, aparte).

## Hypothesis
We believe **corregir los 6 errores y los desajustes priorizados** will **eliminar los bloqueos y los mensajes engañosos del flujo principal** for **entrenadores y clientes del gym**.
We'll know we're right when **una nueva ronda de QA en producción recorre el flujo completo sin errores y sin ítems abiertos de severidad media o alta en el issue #297**.

## Success Metrics
| Metric | Target | How measured |
|---|---|---|
| Errores concretos del issue (6) corregidos | 6 de 6 | Cada uno con test que falla antes y pasa después; casillas del issue marcadas |
| Ningún mensaje de infraestructura llega a la UI | 0 | Tests del ViewModel: el mensaje mostrado siempre sale de un error de dominio |
| Avisos de seguridad de Supabase de severidad warning en el esquema `public` | 0 salvo los justificados por escrito | `get_issues` tras las migraciones |
| Bloqueo del botón "Registrar plan" tras crear un plan | 0 casos | Tests del ViewModel (alta doble, error tras éxito, éxito tras error) y prueba E2E de dos altas seguidas |
| Mensajes que prometen funciones inexistentes | 0 | Revisión de textos de la UI del cliente |

## Scope
**MVP**: milestones 1 y 2 (los 6 errores concretos del issue, con pruebas y verificación de UX).

**Incluido después del MVP** (milestones 3 a 6): desajustes que se resuelven dentro del repositorio.

**Out of scope**
- Configurar el servidor de correo propio y las plantillas en español: depende de una cuenta de proveedor de correo y de ajustes en el panel de Supabase, fuera del repositorio. Se entrega solo un documento con los pasos (milestone 7).
- Correos de confirmación de reserva: pertenecen al hito 4 de avisos; aquí solo se quita la promesa falsa.
- Flujo de alta de entrenadores nuevos: requiere una decisión de negocio (ver preguntas abiertas).
- Probar la vista de citas del entrenador y los avisos push en el dispositivo: el issue los marca como no probados; se registran como verificación pendiente.

## Delivery Milestones
<!-- Status: pending | in-progress | complete -->

| # | Milestone | Outcome | Status | Plan |
|---|---|---|---|---|
| 1 | Alta de planes sin bloqueos | El entrenador registra planes seguidos sin recargar la página; al rechazar un plan, el mensaje es correcto (error de dominio concreto), único y no convive con el aviso de éxito anterior | complete | `.claude/plans/qa-produccion-lanzamiento-hito-1.plan.md` |
| 2 | Textos y contadores del cliente | "Sesiones realizadas" cuenta solo citas confirmadas ya pasadas (dato nuevo; `usedSessions` no cambia); el aviso de reserva no promete correos; sin la errata "sesiónes"; el paso "Revisa tus citas" se completa al ver Mis citas por cualquier vía (pestaña, enlace, guía, recarga directa) con un único punto de marcado | complete | `.claude/plans/qa-produccion-lanzamiento-hito-2.plan.md` |
| 3 | Seguridad de la base de datos | Funciones con `search_path` fijo y permisos mínimos sobre un inventario de las RPC que usa la app; sin avisos de seguridad sin justificar; protección contra contraseñas filtradas documentada para activar en el panel | complete | `.claude/plans/qa-produccion-lanzamiento-hito-3.plan.md` |
| 4 | Coherencia de datos y avisos | Ninguna lectura ni función SQL trata como activo un plan vencido (alineadas con `statusOnDate`); los avisos sin dispositivos quedan como `skipped` (cambio de esquema) | complete | `.claude/plans/qa-produccion-lanzamiento-hito-4.plan.md` |
| 5 | Duración de reserva y aforo | La duración de una reserva coincide con la disponibilidad en franjas de 30 minutos, en reserva, reprogramación y aforo | complete | `.claude/plans/qa-produccion-lanzamiento-hito-5.plan.md` |
| 6 | Reservas y calendario | "Horas disponibles" refleja horas reales; etiquetas de accesibilidad del calendario en español; al reprogramar se preselecciona la ubicación actual; `client_timezone` solo guarda zonas válidas | complete | `.claude/plans/qa-produccion-lanzamiento-hito-6.plan.md` |
| 7 | Documentación de lanzamiento | Pasos documentados para el correo de acceso propio (remitente, español, límite de envío) y para el alta de entrenadores; el documento de ambientes concuerda con `config.toml` | complete | `.claude/plans/qa-produccion-lanzamiento-hito-7.plan.md` |

## Open Questions
Se resuelven con el valor por defecto indicado; solo las marcadas **[consultar]** requieren decisión del usuario antes del milestone que las usa.
- [x] **[resuelto 17 dic 2026: sin festivos por ahora; si luego se definen, las citas ya reservadas se mantienen]** Festivos del calendario: ¿se bloquean solo 25 de diciembre y 1 de enero, o el gym define sus propios cierres? Por defecto: lista configurable con esas dos fechas. Hay citas posibles en fechas muy cercanas; falta definir qué pasa con las ya reservadas (avisar o cancelar). Afecta al milestone 6.
- [x] **[resuelto: 60 minutos, ocupa dos franjas]** Duración de la reserva: ¿una sesión dura 60 minutos (y ocupa dos franjas de 30) o 30 minutos? Por defecto: 60 minutos y ocupar dos franjas. Afecta al milestone 5.
- [x] **[resuelto 17 dic 2026: procedimiento manual documentado]** Alta de entrenadores nuevos: ¿los da de alta un administrador o se registran solos? Por defecto: documentar el alta manual por un administrador. Afecta al milestone 7.
- [ ] "Sesión cumplida" (milestone 2): cita confirmada con inicio pasado. ¿Cuentan las no asistidas? Por defecto: sí cuentan, porque la sesión se consumió. TBD — confirmar en el plan.
- [x] Planes vencidos que siguen como `active`: el Model ya recalcula al leer (`withStatusOnDate`); el diagnóstico (qué lectura o función SQL aún ve `active`) va en el plan del milestone 4.
- [x] Un aviso sin dispositivos registrados: estado `skipped`, con cambio de esquema en el milestone 4.

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Migración de permisos de funciones rompe llamadas RPC que la app usa | Media | Alto | Probar contra la base local de Supabase; no revocar permisos de funciones que la app invoca; migración reversible |
| Cambiar el cálculo de "Sesiones realizadas" altera otras pantallas que usan `usedSessions` | Media | Medio | Nuevo dato derivado desde las reservas; `usedSessions` mantiene su significado (saldo) |
| Cambiar la duración de reserva altera aforo, reserva y reprogramación | Media | Alto | Milestone propio, con pruebas contra Supabase local y decisión del usuario previa |
| Una migración nueva con fecha anterior a las existentes (hasta `20261229000000`) queda sobrescrita | Media | Alto | Timestamps posteriores a la última migración; cada `CREATE OR REPLACE` con `search_path` fijo y `GRANT` explícitos |
| Un `CHECK` nuevo falla sobre filas existentes (`client_timezone`, festivos) | Media | Medio | Validar las filas existentes antes de añadirlo |
| Bloquear festivos afecta citas ya reservadas en esas fechas | Media | Medio | Validar en Model y base de datos; revisar las reservas existentes antes de aplicar la regla |
| Un cambio de configuración del panel de Supabase queda sin hacer | Alta | Medio | Dejarlo como paso documentado y como casilla visible en el issue |

## Revisión de arquitecto
Resultado de la revisión del agente `architect` (sin implementación detallada):
- **Orden**: 1 y 2 son independientes y forman el MVP. El milestone 3 (seguridad) va antes de los que redefinen funciones SQL (4, 5 y 6), para que nazcan con `search_path` y permisos correctos. El milestone 5 va antes del 6, porque la duración condiciona "Horas disponibles" y la reprogramación.
- **Capas**: la lógica de negocio (sesión cumplida, festivos, zona horaria válida, duración) vive en el Model y se refuerza en la base de datos; el estado de UI (mensaje de error, aviso de éxito, formulario) en el ViewModel; los componentes solo muestran. No se mantienen reglas duplicadas en componentes.
- **Restricciones transversales de migraciones**: timestamp posterior al de la última migración existente; cada función nueva o reescrita con `search_path` fijo y `GRANT` explícitos; validar filas existentes antes de añadir un `CHECK`; test o smoke de las RPC que la app invoca tras cada migración.
- **Errores**: ningún mensaje de infraestructura llega a la UI; si hace falta un error nuevo, va en `src/core/types/errors.ts`.

---
*Status: APPROVED — revisión de arquitecto incorporada. Pendiente: planes por milestone vía /plan.*
