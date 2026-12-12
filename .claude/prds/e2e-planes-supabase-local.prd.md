# Pruebas E2E de los planes de entrenamiento con Supabase local en CI

## Problem
Ricardo integra los PR del equipo y de las sesiones de Claude, y no tiene forma automática de saber si los recorridos de planes de entrenamiento funcionan de punta a punta: pantalla, funciones SQL y función de reservas juntas. Los 7 hitos de planes llegaron a producción con más de 1000 pruebas automáticas en verde, pero ningún recorrido se probó en un navegador. Si no se resuelve, un fallo entre esas piezas aparece recién cuando lo usa Diego, JP o uno de sus clientes.

## Evidence
- Las pruebas E2E del repo corren contra el servidor de desarrollo sin Supabase, con datos guardados en el navegador y sin inicio de sesión; no pasan por las funciones SQL de reservas, dúo ni congelamiento, ni por la función de reservas.
- El workflow de CI corre pruebas unitarias, tipos, lint, build y pruebas SQL, pero no las pruebas E2E.
- Los 7 hitos de planes se integraron con 1031 pruebas automáticas en verde y ningún recorrido de entrenador o cliente probado en un navegador.
- Probar a mano exigía crear cuentas en producción, que quedarían a la vista de Diego, JP y los clientes: el cliente ve a todos los entrenadores activos y cada entrenador ve a todos los clientes.
- Revisión de arquitecto (2026-12-12): la configuración actual de Playwright reintenta 2 veces en CI, así que un fallo intermitente sale verde; el Supabase local declara Postgres 17 y las pruebas SQL usan Postgres 16; las funciones SQL calculan el día en America/Lima y el navegador del runner está en UTC; las pruebas corren en paralelo sobre una sola base y se verían entre sí; la función de reservas se genera al compilar y no está en el repo; el Supabase local no confirma correos.
- Assumption — que hoy existen fallos de integración en los recorridos de planes; needs validation via la primera corrida de la suite E2E.

## Users
- **Primary**: Ricardo, quien integra los PR del equipo y de las sesiones de Claude; necesita saber antes de integrar si los recorridos de planes siguen funcionando. De rebote, Diego y JP y sus clientes, que reciben menos fallos en producción.
- **Not for**: los entrenadores y clientes como usuarios de la suite; la suite no cambia nada que ellos vean.

## Hypothesis
We believe **una suite E2E que corre en cada PR contra un Supabase local, con cuentas que la misma prueba crea y borra** will **detectar los fallos entre pantallas, funciones SQL y función de reservas antes de producción** for **Ricardo, y de rebote para Diego, JP y sus clientes**.
We'll know we're right when **cada PR a main corre los recorridos de planes y la suite pasa 10 corridas seguidas sin fallos intermitentes**.

## Success Metrics
| Metric | Target | How measured |
|---|---|---|
| PR a main que corren los recorridos de planes | 100% | Historial de ejecuciones de CI |
| Corridas seguidas sin fallos intermitentes | 10 | Historial de ejecuciones de CI; un recorrido que pasa solo al reintentar cuenta como fallo |
| Cuentas y datos de prueba que quedan después de una corrida | 0 | El Supabase local se descarta al terminar el job |
| Conexiones de la suite a producción | 0 | El job no tiene credenciales de producción |
| Duración aceptable del job por PR | TBD — needs validation via Ricardo; se mide en el hito 1 antes de sumar recorridos | Duración del job en CI |

## Scope
**MVP** — Un job de CI que levanta Supabase local con las migraciones y la función de reservas, crea y borra sus propias cuentas, y recorre: el entrenador da de alta un plan, el cliente reserva y eso activa el plan, y el cliente lo ve en Mi Plan. Después, como hitos aparte, el plan dúo (2 cupos, solo gym) y las vistas Plan → Sesiones → Clientes. Requisitos del MVP:
- La función de reservas y las migraciones que prueba la suite son las del commit del PR, no una versión anterior.
- Las cuentas de prueba las crea la propia suite con la clave del Supabase local, que no es un secreto de producción; la suite no usa los usuarios con contraseña conocida de los datos de prueba del repo.
- Las pruebas no se ven entre sí: cupos, entrenadores y clientes de una prueba no afectan a otra.
- El resultado no depende de la hora de la corrida: el día de la reserva y la zona horaria del navegador coinciden con America/Lima, como en las funciones SQL.
- El bloqueo de reservas sin plan queda como en producción (apagado), salvo que Ricardo decida otra cosa.
- Cuando un recorrido falla, el PR deja a la vista la evidencia para entenderlo: capturas, rastro del navegador y registros de Supabase y de la función.
- Lo que se comprueba es lo que ve el usuario en pantalla; una consulta a la base solo complementa.
- Un solo navegador: Chromium de escritorio.

**Out of scope**
- Probar contra la app desplegada en Vercel — opción descartada por Ricardo; exige la clave de servicio y deja cuentas a la vista mientras corre.
- Congelar y renovar planes — fuera de los recorridos pedidos.
- Iniciar sesión con Google — depende de un proveedor externo.
- Comparar capturas de pantalla — no pedido.
- Pantallas de celular — no pedido.
- Ambientes de staging y producción — los lleva el PRD ambientes-staging-produccion, que a su vez deja estas E2E a este PRD.
- Otros navegadores — Chromium de escritorio alcanza para el MVP.

## Delivery Milestones
<!-- Business outcomes, not engineering tasks. /plan turns each into a plan. -->
<!-- Status: pending | in-progress | complete -->

| # | Milestone | Outcome | Status | Plan |
|---|---|---|---|---|
| 1 | Inicio de sesión real en CI | Cada PR levanta un Supabase local, crea un entrenador y un cliente temporales, y ambos entran a su pantalla; se conoce la duración del job (2 min 31 s en la corrida verde del PR #249) | complete | [e2e-planes-supabase-local-hito-1.plan.md](../plans/e2e-planes-supabase-local-hito-1.plan.md) |
| 2 | Recorrido base de planes | Cada PR comprueba en pantalla que el entrenador da de alta un plan, que la primera reserva del cliente lo activa y descuenta una sesión, y que el cliente lo ve en Mi Plan | complete | [e2e-planes-supabase-local-hito-2.plan.md](../plans/e2e-planes-supabase-local-hito-2.plan.md) |
| 3 | Recorrido del plan dúo | Cada PR comprueba en pantalla que una cita dúo ocupa 2 cupos, descuenta una sesión y solo se ofrece en el gym | complete | [e2e-planes-supabase-local-hito-3.plan.md](../plans/e2e-planes-supabase-local-hito-3.plan.md) |
| 4 | Recorrido de las vistas de Planes | Cada PR comprueba en pantalla que el entrenador navega las vistas de Planes del hito 8 (Plan → Sesiones → Clientes) y ve a sus clientes con las sesiones tomadas | in-progress | [e2e-planes-supabase-local-hito-4.plan.md](../plans/e2e-planes-supabase-local-hito-4.plan.md) |

## Open Questions
- [ ] ¿El job debe bloquear la integración del PR, o solo avisar al principio? TBD — needs validation via Ricardo.
- [ ] ¿Se prueba también con el bloqueo de reservas sin plan activado? TBD — needs validation via Ricardo.
- [ ] ¿Qué se hace con las E2E actuales que corren sin Supabase: se mantienen, se adaptan o se quitan? TBD — needs validation via Ricardo.
- [x] ¿Las pruebas de las vistas de Planes esperan a que se integre el hito 8? Resuelta: el hito 8 se integró el 2026-12-12 (#245) y el hito 4 de este PRD prueba esas vistas.
- [ ] ¿Cuánto tiempo de CI es aceptable por PR? TBD — needs validation via Ricardo con la duración medida en el hito 1.
- [ ] ¿Qué versiones de Postgres, autenticación y función de reservas tiene producción, y quién mantiene la paridad con el Supabase local? TBD — needs validation via panel de Supabase de producción.
- [ ] ¿Producción confirma correos al crear cuentas? El Supabase local no lo hace. TBD — needs validation via configuración de autenticación de producción.
- [ ] ¿La suite prueba la app como se despliega (compilada) o como en desarrollo? TBD — needs validation via /plan del hito 1.
- [ ] ¿El job corre en todo PR o solo cuando cambian la app, la base o las pruebas? Afecta la métrica del 100%. TBD — needs validation via Ricardo.

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| La suite falla de forma intermitente y Ricardo deja de confiar en ella | Media | Alto | Meta de 10 corridas seguidas sin fallos, contando como fallo lo que pasa solo al reintentar |
| Los reintentos automáticos ocultan fallos intermitentes | Alta | Alto | La métrica cuenta los reintentos como fallo |
| El día de la prueba difiere entre el navegador (UTC) y las funciones SQL (America/Lima) y la suite falla según la hora | Alta | Alto | Requisito de que el resultado no dependa de la hora de la corrida |
| Las pruebas comparten base y se pisan cupos, entrenadores o clientes | Alta | Alto | Requisito de aislamiento entre pruebas |
| La suite prueba una función de reservas vieja porque no se generó con el código del PR | Media | Alto | Requisito de que la función y las migraciones sean las del commit del PR |
| Sin evidencia del fallo, Ricardo no puede saber qué rompió | Media | Medio | Requisito de capturas, rastro y registros en cada fallo |
| Levantar Supabase local hace el job demasiado lento | Media | Medio | Medir la duración en el hito 1 frente al límite que defina Ricardo |
| La configuración del Supabase local difiere de producción (versión de Postgres, confirmación de correos, secretos) y la suite da falsa confianza | Media | Medio | Preguntas abiertas de paridad; registrar qué configuración usa la suite frente a producción |
| Cambios de pantallas, como el hito 8, rompen las pruebas sin que la app falle | Alta | Medio | Probar por roles y textos accesibles que ve el usuario, y revisarlo en cada PR |

---
*Status: DRAFT — requirements only. Implementation planning pending via /plan.*
