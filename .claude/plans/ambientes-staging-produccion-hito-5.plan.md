# Plan: Configuración de Supabase por ambiente en el repo

**Source PRD**: .claude/prds/ambientes-staging-produccion.prd.md
**Selected Milestone**: 5 — Configuración de Supabase por ambiente en el repo
**Complexity**: Medium

## Summary
Declarar en `supabase/config.toml` un bloque `[remotes.staging]` con los ajustes de Auth propios de staging (URL del sitio, URLs de retorno y Google con secretos como `env()`), y aplicarlo desde `supabase-staging.yml` con `supabase config push` antes de las migraciones, detrás del guardia ampliado. Producción no tiene bloque ni pasos nuevos: su camino es traer y comparar ajustes en local, documentado en la guía. Pruebas sin credenciales mantienen el bloque acotado y los flujos de producción sin comandos de configuración.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `scripts/staging-guard.sh:1` | Script bash con cabecera de uso, `set -euo pipefail`, flags `--kebab`, argumentos desconocidos salen con 2 |
| Errors | `scripts/staging-guard.sh:33` | `::error::` en español con nombres de variables, nunca valores; `exit 1` |
| Logging | `scripts/staging-guard.sh:55` | `::notice::` al pasar |
| Data access | `.github/workflows/supabase-staging.yml:60` | Paso "Guardia de staging" con `env:` de secretos `STAGING_*`, luego `setup-cli` 3.1.0 |
| Tests | `tests/unit/ci/stagingGuard.test.ts:17` | `spawnSync('bash', [GUARD, ...args])` con env mínimo y helper `validEnvWithout` |
| Tests | `tests/unit/ci/stagingWorkflow.test.ts:12` | Lectura de texto de workflows con helpers `read`, `config`, `job` |
| Tests | `tests/unit/ci/ambientesGuide.test.ts` | Cada `secrets.*`/`vars.*` del workflow de staging aparece en `docs/ambientes.md` |

## Files to Change
| File | Action | Why |
|---|---|---|
| `tests/unit/ci/stagingConfig.test.ts` | CREATE | Reglas del bloque de staging en `config.toml`: único remoto, marcador válido distinto de producción, claves permitidas, secretos solo como `env()`, base sin `env()` |
| `tests/unit/ci/stagingGuard.test.ts` | UPDATE | Casos de `--check-config` |
| `tests/unit/ci/stagingWorkflow.test.ts` | UPDATE | `config push` en staging antes de `link`, con selección del bloque; flujos de producción sin `config` ni `SUPABASE_REMOTES` |
| `scripts/staging-guard.sh` | UPDATE | Flag `--check-config`: bloque presente, sin otros remotos, selección igual al ref de staging, marcador distinto de producción, `env()` del bloque definidos |
| `supabase/config.toml` | UPDATE | Bloque `[remotes.staging]` (dispara un redespliegue sin cambios de la función de producción, aceptado en el PRD) |
| `.github/workflows/supabase-staging.yml` | UPDATE | Paso "Aplicar configuración de staging" con guardia `--check-config` y `config push --remote <ref> --yes` |
| `docs/ambientes.md` | UPDATE | 2.2 y 2.4: secretos de Google de staging; camino de producción (traer y comparar en local); avisos de redespliegue y de cambios en el panel |
| `docs/adr/ADR-003-ambientes-staging-produccion.md` | UPDATE | Nota de la configuración por código |
| `DEVELOPMENT.md` | UPDATE | Línea sobre `config.toml` por ambiente |

No se tocan `package.json`, `package-lock.json`, `supabase/migrations/**`, `src/**` ni los flujos de producción.

## Tasks
### Task 1: Pruebas del bloque de staging (RED)
- **Action**: Crear `stagingConfig.test.ts` con un lector de secciones TOML mínimo (cabeceras y `clave = valor`).
- **Mirror**: `stagingWorkflow.test.ts`.
- **Validate**: `npx vitest --run tests/unit/ci/stagingConfig.test.ts` falla porque el bloque no existe.

### Task 2: Pruebas del guardia y del workflow (RED)
- **Action**: Agregar casos `--check-config` (con `STAGING_CONFIG_FILE` apuntando a archivos temporales) y casos del paso de configuración y de flujos de producción intactos.
- **Mirror**: `stagingGuard.test.ts`, `stagingWorkflow.test.ts`.
- **Validate**: `npx vitest --run tests/unit/ci` falla solo en los casos nuevos.

### Task 3: Guardia, configuración y workflow (GREEN)
- **Action**: Implementar `--check-config`, agregar el bloque a `config.toml` y el paso al workflow.
- **Mirror**: guardia existente.
- **Validate**: `npx vitest --run tests/unit/ci`; carga de configuración con CLI 3.1.0 sin variables (base) y con `SUPABASE_REMOTES_STAGING_PROJECT_ID` (bloque).

### Task 4: Documentación
- **Action**: Actualizar guía, ADR-003 y `DEVELOPMENT.md`.
- **Mirror**: secciones 2.2 y 2.4 de `docs/ambientes.md`.
- **Validate**: `npx vitest --run tests/unit/ci/ambientesGuide.test.ts`.

## Validation
```bash
npx vitest --run tests/unit/ci
npm run validate
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| Un `config push` alcanza producción con valores locales | Low | Sin bloque de producción; el push solo existe en el workflow de staging tras el guardia; prueba que los flujos de producción no tienen `config` |
| El cambio en `config.toml` redespliega la función de producción | High | Es la misma función; verificar la corrida después de integrar |
| Bloque mal formado rompe producción, local o E2E | Low | Marcador con formato válido; prueba de formato; carga probada con CLI 3.1.0 |
| Staging recibe valores locales si el bloque no se selecciona | Medium | El guardia exige que la variable de selección sea el ref de staging |
| Secreto de Google ausente se envía vacío | Medium | El guardia falla antes del push si un `env()` del bloque no está definido |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
