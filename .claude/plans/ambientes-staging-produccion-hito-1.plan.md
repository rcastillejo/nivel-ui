# Plan: Repo listo para staging sin tocar producción

**Source PRD**: .claude/prds/ambientes-staging-produccion.prd.md
**Selected Milestone**: 1 — Repo listo para staging sin tocar producción
**Complexity**: Small

## Summary
Agregar un flujo de despliegue a staging (migraciones y luego la función `bookings`) que solo corre desde la rama `staging` y solo cuando la variable de repositorio `STAGING_ENABLED` vale `true`. Usa credenciales con nombre propio (`STAGING_*`), falla a la vista si faltan una vez encendido y se niega a apuntar al proyecto de producción. Los flujos de producción y los archivos que los disparan no cambian.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `.github/workflows/supabase-functions.yml:1` | Workflows `supabase-*.yml`, nombre legible, cabecera de comentarios en español con secretos requeridos |
| Errors | `scripts/test-db.sh:11-13` | Bash con `set -euo pipefail` y `: "${VAR:?mensaje}"` para cortar con mensaje claro |
| Data access | `.github/workflows/supabase-migrate.yml` | `supabase/setup-cli@v1` versión 3.1.0, `supabase link` + `supabase db push --linked --yes`, función después de migración |
| Tests | `tests/unit/server/bookingsHandler.test.ts:1` | Vitest `describe/it/expect`, tests en `tests/unit/` separados de `src/` |
| Logging | — | No hay patrón de logging en scripts; se usan mensajes `::error::` / `::notice::` de GitHub Actions |

## Files to Change
| File | Action | Why |
|---|---|---|
| `scripts/staging-guard.sh` | CREATE | Verifica credenciales de staging y que el proyecto no sea el de producción |
| `.github/workflows/supabase-staging.yml` | CREATE | Despliegue a staging: validar → migraciones → función, apagado por defecto |
| `.github/workflows/ci.yml` | UPDATE | Validar también los PR hacia `staging` (solo el disparador; pasos sin cambios) |
| `tests/unit/ci/stagingGuard.test.ts` | CREATE | Comportamiento del guardia |
| `tests/unit/ci/stagingWorkflow.test.ts` | CREATE | Aislamiento del flujo de staging y que producción sigue igual |

No se tocan `package.json`, `package-lock.json`, `supabase/**`, `src/**` ni `scripts/build-edge-functions.mjs`: cambiar `package.json` activa la sincronización del lockfile y el lockfile dispara el despliegue de la función a producción.

## Tasks
### Task 1: Guardia de staging (TDD)
- **Action**: Tests primero para `scripts/staging-guard.sh`: sale con error si falta `STAGING_SUPABASE_PROJECT_ID`, `STAGING_SUPABASE_ACCESS_TOKEN` o `STAGING_SUPABASE_DB_PASSWORD` (este último solo con `--need-db-password`); sale con error si el ref de staging es igual a `PRODUCTION_SUPABASE_PROJECT_ID` o `SUPABASE_PROJECT_ID` cuando estén presentes; sale bien en el caso correcto. Nunca imprime valores.
- **Mirror**: `scripts/test-db.sh` (bash estricto, mensajes en español).
- **Validate**: `npx vitest --run tests/unit/ci/stagingGuard.test.ts`

### Task 2: Flujo de staging (TDD)
- **Action**: Tests primero sobre el texto del workflow: dispara solo en push a `staging` (mismos filtros de rutas que producción) y `workflow_dispatch`; cada job de despliegue tiene `if: vars.STAGING_ENABLED == 'true'`; usa `environment: staging`, nunca `production`; referencias a credenciales de Supabase solo `STAGING_*` (las de producción solo como entrada del guardia); la función depende de la migración; nunca `--include-seed` ni `db reset`; el guardia corre antes del CLI. Luego crear el workflow.
- **Mirror**: `supabase-migrate.yml` y `supabase-functions.yml`.
- **Validate**: `npx vitest --run tests/unit/ci/stagingWorkflow.test.ts`

### Task 3: Producción intacta (TDD)
- **Action**: Tests que fijan que `supabase-migrate.yml` y `supabase-functions.yml` siguen disparando solo en `main`/`master`, con `environment: production` y sin referencias a `STAGING`. Agregar `staging` a los `branches` del `pull_request` de `ci.yml`.
- **Mirror**: mismos tests de texto.
- **Validate**: `npm run test:run`

## Validation
```bash
npm run test:run
npx tsc --noEmit
npm run lint
bash -n scripts/staging-guard.sh
git diff --name-only origin/main -- supabase src scripts/build-edge-functions.mjs package.json package-lock.json  # debe salir vacío
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| El secreto de producción `SUPABASE_PROJECT_ID` vive en el ambiente `production` y no es visible desde `staging` | Media | El guardia también acepta la variable de repo `PRODUCTION_SUPABASE_PROJECT_ID` (la guía del hito 2 pide crearla) |
| Integrar este PR dispara un despliegue a producción | Baja | Ningún archivo cambiado coincide con los filtros de rutas de producción; se verifica con el diff |
| La rama `staging` se crea antes de tener credenciales | Media | Con `STAGING_ENABLED` distinto de `true` los jobs quedan omitidos de forma visible |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
