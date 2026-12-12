# Ambientes de staging y producción en una cuenta de Supabase para Nivel

## Problem
Ricardo, el único que despliega Nivel, no tiene dónde probar cambios de base de datos ni de la función de reservas antes de que lleguen a los clientes: cada migración y cada cambio de la función se aplican directamente al proyecto de producción al integrar en `main`. La cuenta actual de Supabase ya tiene sus dos proyectos gratuitos activos y Ricardo no quiere pausar ninguno, así que hoy no puede crear un segundo proyecto. Si no se resuelve, cada cambio de datos sigue probándose por primera vez con los clientes reales (Diego, JP y sus alumnos).

## Evidence
- Los flujos de despliegue de migraciones y de la función de reservas apuntan solo al proyecto de producción y corren en cada integración a `main`.
- Las 15 migraciones del repo se aplicaron directo a producción; los 8 hitos de planes de entrenamiento se integraron en un solo día sin un ambiente intermedio.
- La cuenta de Supabase tiene 2 proyectos activos (nivel-gym2026 y expense-ingest), el máximo del plan gratuito; los demás están pausados.
- El ajuste del flag de planes obligatorios en producción sigue pendiente porque no hay dónde probarlo antes.
- Pedido de Ricardo (2026-12-12): "Opto por la alternativa A pero sin pausar los proyectos existentes. Evalúa la creación de otra cuenta enfocada en Nivel y con ello contar con 2 proyectos: staging y production."
- Revisión de arquitecto (2026-12-12): el despliegue de la función también se dispara al cambiar la configuración local de Supabase o el archivo de dependencias; sin variables de Supabase la app pasa sin aviso a modo local; los datos de prueba del repo crean usuarios con una contraseña conocida.
- Assumption — que las previews de Vercel usan hoy la base de producción; needs validation via revisión de variables del proyecto en Vercel (sin acceso de lectura).

## Users
- **Primary**: Ricardo, desarrollador y único responsable de desplegar; necesita validar migraciones y la función de reservas antes de cada salida a producción.
- **Not for**: los clientes del gimnasio ni los entrenadores; para ellos la app no debe cambiar.

## Hypothesis
We believe **un proyecto de staging aislado, en una cuenta de Supabase dedicada a Nivel, con un despliegue que pase primero por staging** will **permitir validar cambios de datos y de la función de reservas antes de producción** for **Ricardo**.
We'll know we're right when **la siguiente migración se aplica y revisa en staging antes de llegar a producción, y la preparación del repo no provoca ningún despliegue ni cambio en producción**.

## Success Metrics
| Metric | Target | How measured |
|---|---|---|
| Despliegues a producción causados por la preparación del repo | 0 | Historial de ejecuciones de los flujos de producción tras integrar |
| Migraciones y despliegues de la función de reservas que pasan por staging antes de producción | 100% desde la activación | Historial de ejecuciones de staging frente a producción |
| Pasos manuales de Ricardo documentados para la migración de cuenta | 100% con orden y verificación | Revisión de la guía de migración |
| Datos y usuarios de producción conservados tras mover el proyecto | Sin pérdida | Conteo de usuarios y reservas antes y después |

## Scope
**MVP** — El repositorio queda listo para un ambiente de staging, con una guía paso a paso para que Ricardo cree la cuenta dedicada, active staging y, después, mueva producción con el mínimo cambio. Requisitos del MVP:
- Mientras staging no se active de forma explícita, producción se comporta exactamente igual que hoy y la preparación no dispara ningún despliegue a producción.
- Staging nunca puede usar credenciales de producción; una vez activo, si faltan sus credenciales el despliegue falla a la vista, no se salta en silencio.
- Tras la activación, toda migración y todo cambio de la función de reservas que llega a producción pasó antes por staging; existe un camino definido para un arreglo urgente y para staging pausado por inactividad.
- Las previews apuntan a staging, nunca a producción, una vez activo.
- Staging replica la configuración que no está en las migraciones (inicio de sesión, direcciones de retorno, proveedor de Google, correos, secretos de la función como el flag de planes obligatorios) y se comprueba, solo leyendo, que el esquema de producción coincide con las migraciones.
- Staging usa datos de prueba sin credenciales publicadas en el repo, y la carga de datos de prueba no puede apuntarse a producción.
- La decisión queda registrada como decisión de arquitectura y en la guía de desarrollo, porque cambia el modelo vigente de "integrar en main despliega a producción".

**Out of scope**
- Crear la cuenta, la organización o los proyectos de Supabase, y ejecutar la transferencia — son pasos de Ricardo.
- Crear un proyecto de producción nuevo y migrar datos y usuarios si la transferencia no es posible — cambia URL y llaves, invalida sesiones y obliga a migrar usuarios de Google; sería otro PRD.
- Copiar datos reales de producción a staging — staging usa datos de prueba.
- Planes pagos, branching de Supabase o ambientes personalizados de Vercel — se descartaron por costo.
- Pausar o mover expense-ingest u otros proyectos existentes — pedido explícito de Ricardo.
- Pruebas E2E con Supabase local en CI — las lleva otro trabajo.
- Cambios de funcionalidad de la app.

## Delivery Milestones
<!-- Status: pending | in-progress | complete -->

| # | Milestone | Outcome | Status | Plan |
|---|---|---|---|---|
| 1 | Repo listo para staging sin tocar producción | Existe un camino de despliegue a staging, apagado de forma explícita y aislado de las credenciales de producción; los flujos de producción y los archivos que los disparan no cambian | complete | [ambientes-staging-produccion-hito-1.plan.md](../plans/ambientes-staging-produccion-hito-1.plan.md) |
| 2 | Guía de migración y decisión registrada | Ricardo tiene en el repo los pasos en orden, con verificación en cada uno, para crear la cuenta, activar staging y mover producción; la decisión de ambientes queda registrada | complete | [ambientes-staging-produccion-hito-2.plan.md](../plans/ambientes-staging-produccion-hito-2.plan.md) |
| 3 | Staging activo en la cuenta de Nivel | Tras los pasos de Ricardo, staging vive en la cuenta nueva con producción aún donde está, y la primera migración se revisa en staging antes de producción | pending (depende de Ricardo) | — |
| 4 | Producción en la cuenta de Nivel | Con las preguntas sobre la transferencia resueltas y un respaldo hecho, producción se mueve conservando dirección, llaves, datos e inicio de sesión con Google | pending (opcional, depende de Ricardo) | — |

## Open Questions
- [ ] ¿Supabase permite transferir un proyecto fuera de una organización administrada por Vercel Marketplace? TBD — needs validation via intento en el panel de Supabase o soporte.
- [ ] Si las variables de Supabase en Vercel están sincronizadas por la integración, ¿se borran al mover el proyecto? TBD — needs validation via revisión de variables en Vercel.
- [ ] ¿Las credenciales de Supabase en GitHub están como secretos del repo o del ambiente de producción? Si son del repo, cualquier ambiente nuevo las hereda. TBD — needs validation via configuración de GitHub (sin acceso de lectura).
- [ ] Con staging y producción en la misma cuenta, ¿la cuenta de Nivel tiene acceso a credenciales de despliegue limitadas a un solo proyecto? Supabase las ofrece en alfa pública y por despliegue gradual; sin ellas, el aislamiento depende solo del identificador del proyecto. TBD — needs validation via panel de la cuenta nueva.
- [ ] ¿La cuenta actual de Ricardo entra a la nueva organización como Developer, para no sumar al límite gratuito? TBD — needs validation via Ricardo.
- [ ] ¿El esquema de producción coincide hoy con las migraciones del repo? La decisión de arquitectura anterior indicaba crear el esquema desde el panel. TBD — needs validation via comparación de solo lectura.
- [ ] Un proyecto gratuito se pausa tras 7 días sin actividad; ¿es aceptable para staging? Supuesto: sí, se reactiva al usarlo.

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Un despliegue de staging usa por error las credenciales de producción | Media | Alto | Aislamiento de credenciales como requisito comprobable antes de activar |
| La preparación del repo dispara sin querer un despliegue a producción | Media | Alto | No tocar los archivos que disparan los flujos de producción ni sus pasos en el hito 1 |
| La transferencia falla o queda bloqueada por la integración de Vercel | Media | Medio | Hito 4 separado y opcional; staging funciona aunque producción no se mueva |
| Las variables de Vercel se pierden al mover el proyecto | Media | Alto | Revisarlas antes de transferir y verificar la app al terminar |
| Sin variables de Supabase la app pasa sin avisar a guardar datos solo en el navegador, y se nota recién en el siguiente despliegue | Media | Alto | Verificar tras cada despliegue que la app corre conectada a Supabase, en producción y en previews |
| Staging da falsa confianza porque su configuración difiere de producción | Media | Medio | Requisito de paridad de configuración y comprobación del esquema |
| Datos de prueba con credenciales conocidas quedan expuestos en un proyecto accesible desde internet | Alta | Alto | Requisito de datos de prueba sin credenciales publicadas |
| La credencial de CI deja de tener permisos tras el cambio de cuenta | Media | Medio | Incluido en la guía de migración |

---
*Status: DRAFT — requirements only. Implementation planning pending via /plan.*
