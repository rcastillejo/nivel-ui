# Plan: Staging preparado con un script

**Source PRD**: .claude/prds/ambientes-staging-produccion.prd.md
**Selected Milestone**: 6 — Staging preparado con un script
**Complexity**: Large

## Summary
Un script bash que Ricardo corre en su computadora (`scripts/staging-preparar.sh`) deja staging listo por código usando la API de gestión de Supabase con el token de la cuenta de Nivel, `gh` y la API de Vercel: proyecto en us-east-1, secreto de la función, ambiente `staging` de GitHub limitado a su rama con sus secretos, variables del repo, variables de previews y rama `staging`; enciende `STAGING_ENABLED` al final solo si todo existe. Por defecto solo muestra lo que haría; `--aplicar` hace los cambios. Un segundo script de solo lectura (`scripts/staging-revisar.sh`) cubre la fase 0. El entrenador de prueba pasa al workflow de staging como un paso idempotente que promueve a un usuario existente con el correo de un secreto. Las pruebas reemplazan `curl`, `gh` y `git` por stubs: nada toca servicios reales.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `scripts/staging-guard.sh:1` | Script bash con cabecera de uso, `set -euo pipefail`, flags `--kebab`, argumento desconocido sale con 2 |
| Errors | `scripts/staging-guard.sh:47` | Mensajes en español que nombran variables, nunca valores; `exit 1` |
| Logging | `scripts/staging-guard.sh:118` | `::notice::` / `::error::` en CI; en local, líneas legibles |
| Data access | `.github/workflows/supabase-staging.yml:60` | Paso con `env:` de secretos `STAGING_*` y guardia antes de cualquier llamada |
| Tests | `tests/unit/ci/stagingGuard.test.ts:20` | `spawnSync('bash', [SCRIPT, ...args])` con env mínimo |
| Tests | `tests/unit/ci/stagingWorkflow.test.ts:20` | Helpers `read`, `config`, `job` sobre el texto del workflow |
| Tests | `tests/unit/ci/ambientesGuide.test.ts:15` | Cada `secrets.*`/`vars.*` del workflow de staging aparece en la guía |

No hay en el repo un patrón de stubs de comandos en `PATH`; se crea uno nuevo en `tests/unit/ci/helpers/fakeCli.ts`, pequeño y solo para estas pruebas.

## Files to Change
| File | Action | Why |
|---|---|---|
| `tests/unit/ci/helpers/fakeCli.ts` | CREATE | Stubs de `curl`, `gh` y `git` que registran llamadas y stdin, y responden según reglas |
| `tests/unit/ci/stagingPreparar.test.ts` | CREATE | Comportamiento del script de preparación |
| `tests/unit/ci/stagingRevisar.test.ts` | CREATE | Revisión de solo lectura |
| `tests/unit/ci/stagingEntrenador.test.ts` | CREATE | SQL del entrenador de prueba y validación del correo |
| `tests/unit/ci/stagingWorkflow.test.ts` | UPDATE | Paso del entrenador después de las migraciones |
| `scripts/staging-lib.sh` | CREATE | Llamadas HTTP con token en archivo temporal y cuerpo por stdin |
| `scripts/staging-preparar.sh` | CREATE | Preparación idempotente de staging |
| `scripts/staging-revisar.sh` | CREATE | Fase 0 de solo lectura |
| `scripts/staging-entrenador.sh` | CREATE | Promueve a entrenador al usuario de `STAGING_TRAINER_EMAIL` |
| `.github/workflows/supabase-staging.yml` | UPDATE | Paso "Entrenador de prueba" tras `db push`; secreto opcional |
| `docs/ambientes.md` | UPDATE | Fase 0 y fase 2 con los scripts; pasos manuales en un anexo |
| `docs/adr/ADR-003-ambientes-staging-produccion.md` | UPDATE | Nota del hito 6 |
| `DEVELOPMENT.md` | UPDATE | Mención de los scripts |

Ninguno es un archivo que dispare los flujos de producción.

## Tasks
### Task 1: Stubs de CLIs para pruebas
- **Action**: `fakeCli` crea un directorio temporal con `curl`, `gh` y `git` falsos (bash) que agregan a un registro JSONL los argumentos y el stdin, y responden según un archivo de reglas (método + patrón de URL o argumentos → salida y código).
- **Mirror**: spawnSync de `stagingGuard.test.ts`.
- **Validate**: `npx vitest --run tests/unit/ci`

### Task 2: Pruebas del script de preparación (RED)
- **Action**: casos — sin `--aplicar` no escribe nada (solo GET); se niega con el ref de producción; sin token falla nombrando la variable; crea el proyecto en us-east-1 si no existe y guarda la clave en GitHub antes de cualquier otra escritura; si el proyecto existe y falta la clave en GitHub se detiene; conserva secretos existentes salvo `--reemplazar-secretos`; los secretos viajan por stdin y nunca aparecen en argumentos ni en la salida; no pide ni guarda la llave de servicio; ambiente limitado a la rama `staging`; Vercel solo en `preview` y se niega si una variable existente alcanza producción; variables de Vercel antes de crear la rama; sin datos de Google muestra la dirección de retorno y no enciende staging; con todo, enciende `STAGING_ENABLED` al final; segunda corrida no duplica.
- **Validate**: RED con `npx vitest --run tests/unit/ci/stagingPreparar.test.ts`

### Task 3: Implementar `staging-lib.sh` y `staging-preparar.sh` (GREEN)
- **Action**: API de Supabase (`/v1/projects`, `/v1/projects/{ref}`, `/api-keys`, `/secrets`), `gh api` y `gh secret set --env staging` (stdin), `gh variable set`, `git ls-remote`/`git push`, API de Vercel (`/v10/projects/{id}/env`, `upsert`). Token en archivo de configuración de curl con permisos 600 dentro de `mktemp -d`, borrado al salir.
- **Validate**: GREEN con la misma prueba.

### Task 4: Revisión de solo lectura (RED → GREEN)
- **Action**: `staging-revisar.sh` lista dónde están los secretos de Supabase en GitHub (repo o ambiente), nombres y ambientes de las variables de Vercel sin valores, y compara migraciones aplicadas en producción con las del repo. Solo GET; nunca enlaza el repo.
- **Validate**: `npx vitest --run tests/unit/ci/stagingRevisar.test.ts`

### Task 5: Entrenador de prueba en el workflow (RED → GREEN)
- **Action**: `staging-entrenador.sh` valida el correo, se niega con el ref de producción, arma un SQL idempotente (inserta en `trainers` si el usuario existe y no está, y sube su rol) y lo envía a `/v1/projects/{ref}/database/query`; si el usuario no existe, aviso con instrucciones. Paso nuevo en `migrate` tras `db push`, solo si el secreto existe.
- **Validate**: `npx vitest --run tests/unit/ci/stagingEntrenador.test.ts tests/unit/ci/stagingWorkflow.test.ts`

### Task 6: Documentación
- **Action**: guía (fase 0 con `staging-revisar.sh`, fase 2 con `staging-preparar.sh` y sus entradas, anexo manual), ADR-003, DEVELOPMENT.md.
- **Validate**: `npx vitest --run tests/unit/ci/ambientesGuide.test.ts`

## Validation
```bash
npx vitest --run tests/unit/ci
npm run validate
bash -n scripts/staging-*.sh
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| Campos de la API de Supabase o Vercel distintos a lo supuesto | Media | Modo de solo mostrar por defecto; errores con el código HTTP y sin cuerpo con secretos; guía pide la primera corrida sin `--aplicar` |
| Las pruebas pasan por el stub pero el script real falla | Media | Stubs fieles a las rutas documentadas; queda anotado como no probado contra servicios reales |
| Secreto expuesto en la lista de procesos | Baja | Token en archivo 600, cuerpos y secretos por stdin, pruebas que revisan los argumentos |
| El paso del entrenador muestra el correo en registros públicos | Baja | El correo viene de un secreto (enmascarado) y el script no lo imprime |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
