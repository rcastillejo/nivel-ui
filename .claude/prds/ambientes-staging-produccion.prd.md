# Ambientes de staging y producción en una cuenta de Supabase para Nivel

## Problem
Ricardo, el único que despliega Nivel, no tiene dónde probar cambios de base de datos ni de la función de reservas antes de que lleguen a los clientes: cada migración y cada cambio de la función se aplican directamente al proyecto de producción al integrar en `main`. La cuenta actual de Supabase ya tiene sus dos proyectos gratuitos activos y Ricardo no quiere pausar ninguno, así que hoy no puede crear un segundo proyecto. Si no se resuelve, cada cambio de datos sigue probándose por primera vez con los clientes reales (Diego, JP y sus alumnos). Además, con dos proyectos la configuración que no está en las migraciones (inicio de sesión, direcciones de retorno, Google, correos) se copia a mano en el panel de cada uno y puede desalinearse sin que nadie lo note. Y aun con la configuración en el repo, activar staging sigue siendo una lista larga de pasos a mano en cuatro paneles (Supabase, Google, GitHub y Vercel), con secretos copiados uno por uno; un error se nota recién al desplegar. Por último, el archivo de configuración solo declara la base local y staging: los ajustes que Ricardo cambió a mano en el panel de producción durante las pruebas no están en ningún lado, así que otro ambiente (staging, o producción tras moverla) no los replica y nadie nota si el panel se aparta del repo.

## Evidence
- Los flujos de despliegue de migraciones y de la función de reservas apuntan solo al proyecto de producción y corren en cada integración a `main`.
- Las 15 migraciones del repo se aplicaron directo a producción; los 8 hitos de planes de entrenamiento se integraron en un solo día sin un ambiente intermedio.
- La cuenta de Supabase tiene 2 proyectos activos (nivel-gym2026 y expense-ingest), el máximo del plan gratuito; los demás están pausados.
- El ajuste del flag de planes obligatorios en producción sigue pendiente porque no hay dónde probarlo antes.
- Pedido de Ricardo (2026-12-12): "Opto por la alternativa A pero sin pausar los proyectos existentes. Evalúa la creación de otra cuenta enfocada en Nivel y con ello contar con 2 proyectos: staging y production."
- Revisión de arquitecto (2026-12-12): el despliegue de la función también se dispara al cambiar la configuración local de Supabase o el archivo de dependencias; sin variables de Supabase la app pasa sin aviso a modo local; los datos de prueba del repo crean usuarios con una contraseña conocida.
- Pedido de Ricardo (2026-12-12): "Existe mecanismos para manejar los ambientes y configuraciones por codigo (IaaC)?"; tras la evaluación eligió "Agregar hito" para la configuración de Supabase por ambiente.
- La configuración de Supabase del repo solo tiene valores locales (dirección del sitio en la máquina local, sin ajustes por ambiente); la guía de migración pide configurar a mano el inicio de sesión, Google y correos del proyecto de staging.
- Supabase ofrece configuración como código nativa (comparar, traer y aplicar ajustes de un proyecto alojado desde la configuración del repo), sin costo ni estado externo; no maneja cómputo, dominios ni versión de la base.
- El repositorio es público, por lo que los registros de GitHub Actions son visibles para cualquiera.
- Prueba con la herramienta de Supabase 3.1.0, la versión fijada en CI (2026-12-12): un bloque por ambiente cuyo identificador no tiene el formato válido rompe la carga de la configuración en todos los comandos, también en los de producción y en el arranque local; un identificador escrito como referencia a variable pasa la validación pero no se usa para elegir el bloque, y la herramienta aplica entonces los valores generales; el bloque se elige bien cuando su identificador llega por la variable de entorno propia de ese bloque. Al aplicar, solo se envían los ajustes que el archivo declara, y la comparación no muestra secretos.
- Revisión de arquitecto (2026-12-12, hito 5): los flujos de producción también cargan esta configuración, así que un bloque de producción cambiaría su despliegue; aplicar a staging con los valores generales lo dejaría con la dirección local; traer los ajustes de producción los escribiría en un archivo de un repo público.
- Pedido de Ricardo (2026-12-12): "Revisa si la configuracion manual se puede hacer por codigo como el caso de vercel con vercel.toml. La idea es reducir los pasos manuales y soportar todo por codigo"; entre script y Terraform eligió "Script".
- La guía de activación de staging pide unos 12 pasos a mano: crear el proyecto, cargar el secreto de la función, crear el ambiente de GitHub con 5 secretos y 2 variables, crear la rama, cargar 2 variables de Vercel para previews y agregar un entrenador de prueba.
- La configuración de Vercel en archivo (vercel.json, vercel.toml o vercel.ts) no fija valores de variables por ambiente; las herramientas de línea de comandos de Supabase, GitHub y Vercel sí crean proyectos, secretos, variables y ramas.
- Google retiró en enero de 2025 la API para crear clientes OAuth; se crean en su consola. No se confirmó una API para transferir un proyecto entre organizaciones de Supabase.
- Revisión de arquitecto (2026-12-12, hito 6): el cliente de Google necesita el ref de staging, que solo existe tras crear el proyecto; la tabla de entrenadores solo existe tras el primer despliegue de staging; la clave de la base y los secretos de GitHub no se pueden volver a leer; una variable de Vercel compartida entre producción y previews cambiaría producción al editarla; la sesión de Supabase de Ricardo también alcanza producción.
- Pedido de Ricardo (2026-12-13): "Los ajustes que se encuentran en el panel de supabase, se encuentran en toml? [...] si no es el caso y fue editado manualmente (durante las pruebas lo hice) debe estar en el archivo para asegurar que la configuracion se replique en otro ambiente [...] aseguramos como unica fuente de la verdad".
- La configuración de Supabase del repo no tiene bloque de producción: el hito 5 lo dejó fuera a propósito y la guía pide no subir al repo lo que se traiga de producción.
- La herramienta de Supabase 3.6.0 permite comparar el archivo con un proyecto sin cambiar nada, y traer los ajustes de un proyecto a un bloque con nombre, con un modo que solo muestra lo que escribiría. Leer los ajustes de producción requiere la sesión de Ricardo; desde aquí no hay acceso.
- Revisión de arquitecto (2026-12-13, hito 7): la herramienta elige el bloque cuyo identificador coincide con el ref del comando, así que un bloque con el ref real de producción se cargaría también en sus despliegues; el bloque se aplica encima de la base local, por lo que la comparación con producción marca diferencias en todo lo que la base fija con valores locales (dirección del sitio, largo de contraseña, confirmación de correo) aunque producción use el valor por defecto; el chequeo actual de staging rechaza cualquier bloque que no sea staging y rompería su despliegue.
- Prueba con la herramienta 3.1.0 (2026-12-13), sin conexión a Supabase: dos bloques con el mismo identificador hacen fallar la carga en todos los comandos; una clave desconocida en un bloque solo genera un aviso; un bloque elegido con referencias a variables sin definir no falla al cargar. Los registros del flujo de migraciones de producción no muestran ajustes de producción.
- Assumption — que las previews de Vercel usan hoy la base de producción; needs validation via revisión de variables del proyecto en Vercel (sin acceso de lectura).

## Users
- **Primary**: Ricardo, desarrollador y único responsable de desplegar; necesita validar migraciones y la función de reservas antes de cada salida a producción.
- **Not for**: los clientes del gimnasio ni los entrenadores; para ellos la app no debe cambiar.

## Hypothesis
We believe **un proyecto de staging aislado, en una cuenta de Supabase dedicada a Nivel, con un despliegue que pase primero por staging** will **permitir validar cambios de datos y de la función de reservas antes de producción** for **Ricardo**.
We'll know we're right when **la siguiente migración se aplica y revisa en staging antes de llegar a producción, y la preparación del repo no provoca ningún despliegue ni cambio en producción**. Para el hito 7: **la comparación entre el archivo y el panel de producción no muestra diferencias tras la corrida de Ricardo**.

## Success Metrics
| Metric | Target | How measured |
|---|---|---|
| Despliegues a producción causados por la preparación del repo | 0 | Historial de ejecuciones de los flujos de producción tras integrar |
| Migraciones y despliegues de la función de reservas que pasan por staging antes de producción | 100% desde la activación | Historial de ejecuciones de staging frente a producción |
| Pasos manuales de Ricardo documentados para la migración de cuenta | 100% con orden y verificación | Revisión de la guía de migración |
| Datos y usuarios de producción conservados tras mover el proyecto | Sin pérdida | Conteo de usuarios y reservas antes y después |
| Ajustes de inicio de sesión, retorno y correos de staging configurados a mano en el panel | 0 (los secretos se cargan aparte) | Ejecución del flujo de staging y guía |
| Ajustes de producción cambiados por el hito de configuración como código | 0 | Comparación de ajustes de producción antes y después de integrar |
| Pasos a mano para activar staging | Solo cuenta y organización, token de acceso y cliente de Google, más el mismo script corrido una o dos veces y el primer despliegue | Guía de activación |
| Cambios a producción, o secretos mostrados en pantalla, al correr el script | 0 | Salida del script y pruebas sin servicios reales |
| Diferencias entre el archivo y los ajustes de producción tras traerlos | 0 | Comparación de solo lectura en la máquina de Ricardo |
| Secretos con valor escrito en el archivo de configuración | 0 | Chequeo sin credenciales en CI |

## Scope
**MVP** — El repositorio queda listo para un ambiente de staging, con una guía paso a paso para que Ricardo cree la cuenta dedicada, active staging y, después, mueva producción con el mínimo cambio. Requisitos del MVP:
- Mientras staging no se active de forma explícita, producción se comporta exactamente igual que hoy y la preparación no dispara ningún despliegue a producción.
- Staging nunca puede usar credenciales de producción; una vez activo, si faltan sus credenciales el despliegue falla a la vista, no se salta en silencio.
- Tras la activación, toda migración y todo cambio de la función de reservas que llega a producción pasó antes por staging; existe un camino definido para un arreglo urgente y para staging pausado por inactividad.
- Las previews apuntan a staging, nunca a producción, una vez activo.
- Staging replica la configuración que no está en las migraciones (inicio de sesión, direcciones de retorno, proveedor de Google, correos, secretos de la función como el flag de planes obligatorios) y se comprueba, solo leyendo, que el esquema de producción coincide con las migraciones.
- Staging usa datos de prueba sin credenciales publicadas en el repo, y la carga de datos de prueba no puede apuntarse a producción.
- La decisión queda registrada como decisión de arquitectura y en la guía de desarrollo, porque cambia el modelo vigente de "integrar en main despliega a producción".
- La configuración de Supabase de staging vive en el repo y el despliegue de staging la aplica; los secretos aparecen solo como referencias, nunca como valores.
- Para producción hay un camino documentado para traer sus ajustes actuales y compararlos en la máquina de Ricardo; el hito 5 no aplica ajustes a producción, no agrega un bloque de producción y no publica sus valores en el repo ni en registros públicos.
- Hito 7: el archivo de configuración es la única fuente de la verdad también para producción. Declara, en un bloque propio de producción, todo lo que difiere entre producción y el resultado efectivo de la base más ese bloque, incluidos los campos que la base fija con valores locales; lo que la base no fija y producción deja por defecto no se repite.
- Hito 7: el bloque de producción nunca se elige en CI. Su identificador es un marcador con formato válido, distinto del de staging y de cualquier ref real, y solo la máquina de Ricardo lo asocia a producción; así los despliegues de producción cargan la misma configuración que hoy.
- Hito 7: el bloque de producción solo declara ajustes de inicio de sesión, API y almacenamiento, nunca de funciones ni de base de datos, y el archivo sigue cargando con la herramienta fijada en CI.
- Hito 7: el chequeo de staging y las pruebas aceptan el bloque de producción con sus propias reglas; el despliegue de staging sigue funcionando.
- Hito 7: los valores de los secretos de producción viven solo en un archivo local que git ignora; nunca en la línea de comandos ni en el repo. Si un secreto llega a un commit, se rota, porque el historial es público.
- Hito 7: los ajustes de producción se traen con un procedimiento que Ricardo corre en su computadora, que lee producción sin cambiarla, escribe solo en el archivo local y deja ver los cambios antes de integrarlos.
- Hito 7: ningún secreto queda escrito con su valor en el archivo, en ningún bloque: va solo como referencia a una variable. El procedimiento se detiene sin dejar el archivo cambiado si lo traído trae un secreto con valor, y un chequeo sin credenciales en CI rechaza cualquier secreto con valor.
- Hito 7: existe una comparación de solo lectura entre el archivo y producción que Ricardo puede repetir y que termina con error si hay diferencias, para detectar cambios hechos a mano en el panel.
- Hito 7: agregar el bloque de producción no cambia lo que hacen los despliegues de producción (migraciones y función de reservas) y ningún flujo de CI aplica ajustes a producción ni los imprime.
- Hito 7: la guía establece que un ajuste de Supabase se cambia en el archivo y no en el panel, en ambos ambientes; que tras cambiar la base se repite la comparación con producción; y mantiene la prohibición de aplicar el archivo a producción.
- Si el bloque de staging no se puede elegir para el proyecto de staging, o falta cualquier secreto que referencia, el despliegue de staging falla antes de aplicar nada.
- El arranque local, las pruebas E2E y los despliegues de producción siguen funcionando sin variables nuevas.
- Un chequeo sin credenciales en CI limita qué ajustes puede llevar un bloque por ambiente y exige que los secretos vayan solo como referencias.
- Ricardo prepara staging con un script en su computadora: proyecto de staging en us-east-1, secreto de la función, ambiente de GitHub `staging` con sus secretos (limitado a la rama staging), variables del repo, variables de previews en Vercel y rama. Lo que no tiene API (cuenta y organización, token de acceso, cliente de Google) lo carga él y el script lo recibe. Como el cliente de Google necesita el ref del proyecto, el script puede correrse una vez sin los datos de Google, mostrar la dirección de retorno que hay que registrar y terminar en una segunda corrida.
- Todo lo que el script hace en Supabase usa el token de la cuenta de Nivel que Ricardo le da, siempre con el ref de staging explícito y sin dejar el repo enlazado a ningún proyecto. Se niega si cualquier ref es el de producción. Ese chequeo no depende de la organización, porque tras el hito 4 staging y producción comparten organización.
- El script se puede correr de nuevo sin duplicar nada. Un secreto que ya existe se conserva salvo que Ricardo pida reemplazarlo. Si el proyecto ya existe pero falta su clave en GitHub, el script se detiene y explica cómo obtener una nueva, en vez de crear otra cosa. La clave de la base se genera y va directo a GitHub, sin mostrarse; si Ricardo la necesita, la cambia en el panel.
- El orden evita estados a medias: la clave se guarda en GitHub justo después de crear el proyecto; las llaves se leen cuando el proyecto ya responde; las variables de previews se cargan antes de crear la rama; el interruptor de staging se enciende al final y solo si todos los secretos existen. El primer despliegue lo lanza Ricardo.
- El script nunca muestra secretos ni los pone en la línea de comandos, nunca guarda ni muestra la llave de servicio, y solo escribe secretos en el ambiente `staging` de GitHub, no en el repo. En Vercel solo escribe variables de previews y se niega si una variable existente también alcanza producción. Tiene un modo que solo muestra lo que haría.
- El valor del flag de planes obligatorios de staging lo da Ricardo, porque el de producción no se puede leer.
- El entrenador de prueba se agrega con un correo que no queda en el repo, después de que las migraciones crean sus tablas.
- Las revisiones previas de la fase 0 (dónde están los secretos, qué variables tiene Vercel, si las migraciones de producción coinciden) se pueden correr con un comando que solo lee y no deja el repo enlazado a producción.
- Queda documentado que integrar un cambio en la configuración de Supabase vuelve a desplegar la función de reservas en producción, y que los cambios hechos a mano en el panel de staging se pierden en el siguiente despliegue.

**Out of scope**
- Crear la cuenta y la organización de Supabase, el token de acceso, el cliente OAuth de Google y ejecutar la transferencia — no tienen API o son decisiones de Ricardo; el script los recibe.
- Correr el script desde CI o que Claude lo corra contra servicios reales — lo corre Ricardo con sus sesiones.
- Cambiar variables de Vercel de producción o de desarrollo — el script solo toca previews.
- Crear un proyecto de producción nuevo y migrar datos y usuarios si la transferencia no es posible — cambia URL y llaves, invalida sesiones y obliga a migrar usuarios de Google; sería otro PRD.
- Copiar datos reales de producción a staging — staging usa datos de prueba.
- Planes pagos, branching de Supabase o ambientes personalizados de Vercel — se descartaron por costo.
- Pausar o mover expense-ingest u otros proyectos existentes — pedido explícito de Ricardo.
- Pruebas E2E con Supabase local en CI — las lleva otro trabajo.
- Cambios de funcionalidad de la app.
- Aplicar ajustes a producción desde CI — el hito 7 solo los declara y compara; aplicarlos automáticamente es otra decisión.
- Comparar el archivo con producción desde CI — el repo es público y la comparación mostraría ajustes de producción en registros visibles.
- Igualar staging con los ajustes de producción — se decide después de ver qué trae Ricardo.
- Terraform u otra herramienta con estado externo — Ricardo eligió el script; Terraform guardaría la clave de la base en su estado y sumaría otra cuenta.
- Detectar cambios hechos a mano después de la corrida — volver a correr el script los corrige.
- Ajustes que la configuración nativa de Supabase no maneja (tamaño de cómputo, dominios propios, versión de la base).
- Correo propio de staging — staging usa el correo integrado de Supabase.
- Cambiar la versión de la herramienta de Supabase en CI — es un cambio a producción y no hace falta: la 3.1.0 ya compara y aplica ajustes.

## Delivery Milestones
<!-- Status: pending | in-progress | complete -->

| # | Milestone | Outcome | Status | Plan |
|---|---|---|---|---|
| 1 | Repo listo para staging sin tocar producción | Existe un camino de despliegue a staging, apagado de forma explícita y aislado de las credenciales de producción; los flujos de producción y los archivos que los disparan no cambian | complete | [ambientes-staging-produccion-hito-1.plan.md](../plans/ambientes-staging-produccion-hito-1.plan.md) |
| 2 | Guía de migración y decisión registrada | Ricardo tiene en el repo los pasos en orden, con verificación en cada uno, para crear la cuenta, activar staging y mover producción; la decisión de ambientes queda registrada | complete | [ambientes-staging-produccion-hito-2.plan.md](../plans/ambientes-staging-produccion-hito-2.plan.md) |
| 3 | Staging activo en la cuenta de Nivel | Tras los pasos de Ricardo, staging vive en la cuenta nueva con producción aún donde está, y la primera migración se revisa en staging antes de producción | pending (depende de Ricardo) | — |
| 4 | Producción en la cuenta de Nivel | Con las preguntas sobre la transferencia resueltas y un respaldo hecho, producción se mueve conservando dirección, llaves, datos e inicio de sesión con Google | pending (opcional, depende de Ricardo) | — |
| 5 | Configuración de Supabase por ambiente en el repo | Los ajustes de staging viven en el repo y se aplican al desplegar staging; producción tiene un camino para traer y comparar sus ajustes sin que cambien | complete | [ambientes-staging-produccion-hito-5.plan.md](../plans/ambientes-staging-produccion-hito-5.plan.md) |
| 6 | Staging preparado con un script | Ricardo activa staging con un script que puede repetir sin riesgo, y solo hace a mano la cuenta, el token y el cliente de Google; la fase 0 tiene un chequeo de solo lectura | complete | [ambientes-staging-produccion-hito-6.plan.md](../plans/ambientes-staging-produccion-hito-6.plan.md) |
| 7 | Configuración de producción declarada en el repo | Los ajustes que Ricardo cambió en el panel de producción quedan en el archivo de configuración, sin secretos escritos, y una comparación de solo lectura muestra si el panel se aparta del archivo; producción no cambia | complete | [ambientes-staging-produccion-hito-7.plan.md](../plans/ambientes-staging-produccion-hito-7.plan.md) |

## Open Questions
- [ ] ¿Supabase permite transferir un proyecto fuera de una organización administrada por Vercel Marketplace? TBD — needs validation via intento en el panel de Supabase o soporte.
- [ ] Si las variables de Supabase en Vercel están sincronizadas por la integración, ¿se borran al mover el proyecto? TBD — needs validation via revisión de variables en Vercel.
- [ ] ¿Las credenciales de Supabase en GitHub están como secretos del repo o del ambiente de producción? Si son del repo, cualquier ambiente nuevo las hereda. TBD — needs validation via configuración de GitHub (sin acceso de lectura).
- [ ] Con staging y producción en la misma cuenta, ¿la cuenta de Nivel tiene acceso a credenciales de despliegue limitadas a un solo proyecto? Supabase las ofrece en alfa pública y por despliegue gradual; sin ellas, el aislamiento depende solo del identificador del proyecto. TBD — needs validation via panel de la cuenta nueva.
- [ ] ¿La cuenta actual de Ricardo entra a la nueva organización como Developer, para no sumar al límite gratuito? TBD — needs validation via Ricardo.
- [ ] ¿El esquema de producción coincide hoy con las migraciones del repo? La decisión de arquitectura anterior indicaba crear el esquema desde el panel. TBD — needs validation via comparación de solo lectura.
- [ ] Un proyecto gratuito se pausa tras 7 días sin actividad; ¿es aceptable para staging? Supuesto: sí, se reactiva al usarlo.
- [x] ¿El identificador del bloque de staging admite una referencia a variable? No para elegir el bloque; sí llega por la variable de entorno propia del bloque (probado con 3.1.0).
- [x] ¿Cómo se combinan los bloques con los valores generales? El bloque elegido se aplica encima de los generales (código fuente de la herramienta).
- [x] ¿La 3.1.0 compara y aplica ajustes? Sí (probado).
- [ ] ¿Qué envía la herramienta al aplicar si un secreto referenciado no está definido? TBD — needs validation via prueba contra un proyecto real; mitigado con el requisito de fallar antes si falta.
- [ ] ¿La herramienta de Vercel permite fijar variables solo para previews sin pedir confirmaciones interactivas en todas las versiones? TBD — needs validation via corrida de Ricardo en modo de solo mostrar.
- [ ] ¿Las previews de otras ramas deben apuntar también a staging o solo la de la rama staging? Supuesto: todas las previews, como pide el MVP.
- [ ] Tras este hito, ¿los pasos manuales de la fase 2 quedan en la guía como alternativa? Supuesto: sí, en un anexo, por si una herramienta falla.
- [ ] ¿Ricardo quiere revisar antes de lanzar el primer despliegue de staging? Supuesto: sí; el script no lo lanza.
- [ ] ¿La cuenta actual de Ricardo, como Developer en la organización de Nivel, puede crear proyectos ahí, o el script debe correr con la sesión de la cuenta de Nivel? TBD — needs validation via corrida de Ricardo.
- [ ] Al traer ajustes de producción, ¿la herramienta escribe los secretos como referencias o con su valor? TBD — needs validation via modo de solo mostrar en la corrida de Ricardo; mitigado con el chequeo que detiene el procedimiento.
- [ ] ¿La herramienta escribe en el bloque solo lo que difiere de los valores generales o todo? TBD — needs validation via modo de solo mostrar.
- [x] ¿La herramienta fijada en CI rechaza claves desconocidas? No, solo avisa (probado con 3.1.0).
- [x] ¿Acepta dos bloques con el mismo marcador? No: falla la carga en todos los comandos (probado); los marcadores deben ser distintos.
- [x] ¿El enlace del flujo de migraciones imprime ajustes de producción? No (registro de la última corrida).
- [ ] ¿Qué ajustes comunes a todos los ambientes deben subir a la base, y cuáles quedan por ambiente? Subir algo a la base cambia el arranque local y las E2E. TBD — needs validation via Ricardo tras ver lo traído.
- [ ] ¿Los ajustes que Ricardo cambió a mano en producción deben aplicarse también a staging? TBD — needs validation via Ricardo tras ver lo traído.
- [ ] ¿Los ajustes de producción que hoy difieren de los valores generales (largo de contraseña, confirmación de correo, vencimiento de sesión) deben copiarse a staging? TBD — needs validation via comparación local de Ricardo.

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
| Aplicar la configuración del repo a producción reemplaza sus ajustes de inicio de sesión con valores locales | Media | Alto | El hito 5 no aplica nada a producción; traer y revisar sus ajustes antes de cualquier aplicación |
| Cambiar la configuración de Supabase del repo vuelve a desplegar la función de reservas en producción | Alta | Bajo | Es la misma función sin cambios; verificar que el despliegue termina bien |
| Ajustes de producción quedan visibles en registros públicos de CI | Media | Medio | No traer ni imprimir ajustes de producción desde CI; compararlos fuera de CI |
| Un bloque por ambiente mal formado rompe los despliegues de producción y el arranque local | Media | Alto | Identificador siempre con formato válido y chequeo en CI antes de integrar |
| Staging recibe los valores locales porque el bloque no se eligió | Media | Medio | El despliegue de staging falla si el bloque no corresponde al proyecto |
| El script, corrido con la sesión de la cuenta actual, apunta a producción | Media | Alto | Usa solo el token de Nivel, ref explícito, se niega con el ref de producción y tiene modo de solo mostrar |
| Un secreto queda en el historial de la terminal, la lista de procesos o la salida | Media | Alto | Los secretos se piden sin eco o se generan, viajan por entrada estándar y nunca se imprimen |
| El script falla a mitad y deja un proyecto sin clave conocida | Media | Medio | La clave se guarda apenas se crea el proyecto; si falta, el script se detiene y explica |
| La primera preview de staging se compila sin variables y guarda datos solo en el navegador | Media | Medio | Variables de previews antes de crear la rama |
| El script cambia variables de Vercel de producción | Baja | Alto | Solo escribe en previews y las pruebas lo verifican |
| Las herramientas cambian sus opciones y el script falla a medias | Media | Medio | Volver a correrlo es seguro; versiones mínimas comprobadas al empezar |
| El bloque de producción se elige en los despliegues de producción y los cambia | Baja con marcador | Alto | Marcador distinto del ref; ninguna variable de CI lo asocia a producción |
| Un cambio en la base altera la configuración efectiva de producción sin que se note | Media | Medio | Repetir la comparación tras cambiar la base |
| El chequeo de staging rechaza el nuevo bloque y rompe su despliegue | Alta si no se ajusta | Medio | Requisito explícito y prueba |
| Un secreto de producción queda publicado en el repo al traer sus ajustes | Media | Alto | El procedimiento se detiene si encuentra un secreto con valor y el chequeo de CI lo rechaza antes de integrar |
| El bloque de producción cambia el despliegue de la función o de las migraciones | Baja | Alto | Requisito de que esos despliegues no cambien, comprobado con la herramienta fijada en CI |
| Alguien aplica el archivo a producción y pisa un ajuste no traído | Baja | Alto | Ningún flujo lo aplica; la guía lo prohíbe hasta que la comparación muestre cero diferencias |
| Los cambios del panel vuelven a apartarse del archivo | Media | Medio | Comparación repetible con error si hay diferencias y regla en la guía |

---
*Status: DRAFT — requirements only. Implementation planning pending via /plan.*
