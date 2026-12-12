# TDD: hito 6 — Staging preparado con un script

**Plan:** [ambientes-staging-produccion-hito-6.plan.md](../plans/ambientes-staging-produccion-hito-6.plan.md)
**PRD:** [ambientes-staging-produccion.prd.md](../prds/ambientes-staging-produccion.prd.md)

## Recorridos

- Como Ricardo, corro un script de solo lectura y sé dónde están los secretos de producción, qué variables de
  Vercel hay y si las migraciones coinciden, sin enlazar el repo a producción.
- Como Ricardo, corro un script (dos o tres veces) que crea `nivel-staging`, configura GitHub y Vercel, crea la
  rama `staging` y enciende staging, sin tocar producción y sin ver ni pasar secretos por la línea de comandos.
- Como Ricardo, el workflow de staging da el rol de entrenador a mi usuario de prueba después de las migraciones.

## Tareas

| Tarea | Prueba | RED | GREEN |
|---|---|---|---|
| Herramienta de CLIs falsos (`curl`, `gh`, `git`, `supabase`) | `tests/unit/ci/helpers/fakeCli.ts` | — | usada por las 3 suites |
| `scripts/staging-preparar.sh` | `tests/unit/ci/stagingPreparar.test.ts` (29, luego 36) | fallaban (no existía el script) | 29 passed |
| `scripts/staging-revisar.sh` | `tests/unit/ci/stagingRevisar.test.ts` (8) | fallaban | 8 passed |
| `scripts/staging-entrenador.sh` | `tests/unit/ci/stagingEntrenador.test.ts` (8) | fallaban | 8 passed |
| Paso «Entrenador de prueba» en `supabase-staging.yml` y aislamiento de los scripts | `tests/unit/ci/stagingWorkflow.test.ts` (+2) | fallaban | passed |
| Guía con el flujo del script | `tests/unit/ci/ambientesGuide.test.ts` | falló al agregar `STAGING_TRAINER_EMAIL` al workflow | passed tras actualizar `docs/ambientes.md` |

Evidencia:

- RED: `npx vitest --run tests/unit/ci` → `40 failed | 72 passed (112)`.
- GREEN: `npx vitest --run tests/unit/ci` → `Test Files 8 passed (8)`, `Tests 112 passed (112)`.
- `npm run validate` → exit 0 (60 archivos, 1185 pruebas; lint sin errores; `tsc --noEmit` sin errores).
- `bash -n scripts/staging-*.sh` sin errores.

## Qué garantizan las pruebas

| # | Garantía | Prueba |
|---|---|---|
| 1 | Con el ref de producción, o si `nivel-staging` resulta ser producción, el script se niega sin llamar a nada | stagingPreparar: producción |
| 2 | Ninguna llamada a la API lleva el ref de producción; no se usa la CLI de Supabase ni `link` | stagingPreparar: producción |
| 3 | Sin `--aplicar` no hay ninguna escritura | stagingPreparar: modo de solo mostrar |
| 4 | El proyecto se crea en us-east-1 con una clave generada de 32+ caracteres que va directo a GitHub por entrada estándar, antes de cualquier otro cambio, y nunca se muestra | stagingPreparar: proyecto y clave |
| 5 | Si el proyecto existe sin su clave en GitHub, se detiene sin escribir secretos | stagingPreparar: proyecto y clave |
| 6 | Proyecto que no responde: falla sin leer llaves ni encender staging | stagingPreparar: proyecto y clave |
| 7 | Secretos solo en el ambiente `staging`, por entrada estándar; se conservan salvo `--reemplazar-secretos` | stagingPreparar: GitHub |
| 8 | Ambiente `staging` limitado a la rama `staging` | stagingPreparar: GitHub |
| 9 | Vercel: solo `preview`, con URL y llave anon de staging; se niega si la variable alcanza producción; nunca la llave de servicio | stagingPreparar: Vercel |
| 10 | Orden: Vercel antes de crear la rama; `STAGING_ENABLED` es la última escritura y solo con todo listo | stagingPreparar: orden y encendido |
| 11 | Sin Google muestra la URL de retorno y no enciende; una segunda corrida no crea nada de nuevo | stagingPreparar: orden y encendido |
| 12 | Ningún secreto aparece en la salida ni en argumentos de ningún comando | stagingPreparar / stagingRevisar / stagingEntrenador |
| 13 | La revisión solo lee, muestra nombres y ambientes sin valores, marca variables compartidas y compara migraciones | stagingRevisar |
| 14 | El entrenador de prueba: SQL idempotente con correo validado, se niega con producción, avisa sin fallar si el usuario no entró | stagingEntrenador |
| 15 | El workflow corre el entrenador después de `db push`; ningún workflow de producción usa los scripts nuevos | stagingWorkflow |

## Endurecimiento tras la revisión de seguridad

Una revisión de seguridad (agente ecc:security-reviewer, solo lectura) no encontró secretos impresos ni inyección
SQL, y señaló puntos para endurecer. Se escribieron primero las pruebas y luego los arreglos:

| Hallazgo | Arreglo | Prueba |
|---|---|---|
| Un ref como `x/../<prod>` pasaba la comparación y curl lo normalizaba hacia producción | Ref de 20 letras minúsculas en los tres scripts y en `staging-guard.sh` | stagingPreparar, stagingEntrenador, stagingGuard |
| El ref de producción se podía cambiar desde el entorno local | Ref fijo en `staging-preparar.sh`; se detiene si la variable del repo dice otro | stagingPreparar: endurecimiento |
| Política de ramas débil (cualquier política llamada staging) | Exige `custom_branch_policies` y exactamente `branch:staging`; si hay otras, se detiene sin escribir | stagingPreparar: endurecimiento |
| Un error al leer GitHub parecía «sin secretos» | `staging_gh_leer`: 404 es vacío, otro error detiene el script | stagingPreparar: endurecimiento |
| Rol de entrenador a una cuenta sin confirmar | SQL exige `email_confirmed_at is not null` y ordena por `created_at` | stagingEntrenador |
| Token con comillas podía agregar opciones a la configuración de curl | Tokens validados antes de cualquier llamada | stagingPreparar, stagingEntrenador |
| Respuestas de la API (incluida la llave de servicio) escritas en un archivo temporal | Respuestas solo en memoria (`-o -`) | stagingPreparar: endurecimiento |
| Token exportado a procesos hijos | `staging_pedir_secreto` ya no exporta | — |
| `${{ secrets.* }}` dentro de `run:` en el workflow | Pasan por `env:` | stagingWorkflow |
| Clases de letras dependientes del idioma | Listas ASCII explícitas | — |

- RED: `npx vitest --run tests/unit/ci` → `12 failed | 111 passed (123)` (el hook de pre-commit corre la validación
  completa, así que este RED no quedó en un commit propio).
- GREEN: `npx vitest --run tests/unit/ci` → `123 passed (123)`.

## Brechas conocidas

- Los scripts no se corrieron contra servicios reales (decisión del PRD: los corre Ricardo). Las respuestas de
  las APIs de Supabase, GitHub y Vercel se simulan con la forma documentada; si cambian, el script falla con el
  código HTTP.
- No se probó en bash 3.2 de macOS; se evitaron construcciones de bash 4 (arreglos asociativos, `mapfile`, `${x,,}`).
- El SQL del entrenador no se probó contra una base; se escribió contra `20260101000000_initial_schema.sql`
  (`trainers.name` y `trainers.email` obligatorios, `user_profiles.role`).
