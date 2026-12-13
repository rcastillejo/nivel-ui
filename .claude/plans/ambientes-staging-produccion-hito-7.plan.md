# Plan: Configuración de producción declarada en el repo

**Source PRD**: .claude/prds/ambientes-staging-produccion.prd.md
**Selected Milestone**: 7 — Configuración de producción declarada en el repo
**Complexity**: Medium

## Summary
Un script que Ricardo corre en su computadora trae los ajustes de producción con `supabase config pull` en una
copia temporal, los limpia (marcador en vez del ref, solo secciones de Auth, API y almacenamiento, secretos como
`env(PRODUCTION_*)` con sus valores en un archivo local que git ignora) y reemplaza el bloque
`[remotes.production]` de `supabase/config.toml`. Otro modo compara el archivo con producción y termina con error
si hay diferencias. El guardia de staging y las pruebas aceptan el bloque con sus reglas, y ningún flujo de CI
lo elige. Este PR no toca `supabase/config.toml`: el bloque lo escribe la corrida de Ricardo.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `scripts/staging-preparar.sh:1` | Script en español, `--aplicar` para escribir, sin él solo muestra; `--ayuda` imprime la cabecera |
| Errors | `scripts/staging-lib.sh` | `set -euo pipefail`, directorio temporal privado con trap, mensajes en español a stderr, código 2 para argumentos |
| Guard | `scripts/staging-guard.sh:76` | `--check-config` lee cabeceras `[remotes.*]` con sed/awk y falla con `::error::` |
| Tests | `tests/unit/ci/stagingPreparar.test.ts` | Vitest node con `runWithFakeCli` y reglas por expresión regular |
| Tests | `tests/unit/ci/stagingConfig.test.ts:9` | Lector mínimo de TOML y listas cerradas de claves |

## Files to Change
| File | Action | Why |
|---|---|---|
| `scripts/produccion-config.sh` | CREATE | Modos `traer` (solo muestra o `--aplicar`) y `comparar` |
| `scripts/staging-guard.sh` | UPDATE | Aceptar `[remotes.production]` con marcador propio; fallar si CI define `SUPABASE_REMOTES_PRODUCTION_PROJECT_ID` |
| `tests/unit/ci/helpers/fakeCli.ts` | UPDATE | Stub de `supabase config pull` que escribe en `--workdir`; registrar variables `SUPABASE_REMOTES_*` y `PRODUCTION_*` |
| `tests/unit/ci/produccionConfig.test.ts` | CREATE | Comportamiento del script |
| `tests/unit/ci/stagingGuard.test.ts` | UPDATE | Reglas del bloque de producción |
| `tests/unit/ci/stagingConfig.test.ts` | UPDATE | Bloque de producción opcional con sus reglas; ningún secreto con valor en ningún bloque |
| `tests/unit/ci/stagingWorkflow.test.ts` | UPDATE | Ningún workflow define la variable del bloque de producción ni usa el script |
| `docs/ambientes.md` | UPDATE | Reemplazar "Producción: traer y comparar": regla de única fuente, pasos, prohibiciones |
| `docs/adr/ADR-003-ambientes-staging-produccion.md` | UPDATE | Nota del hito 7 |
| `DEVELOPMENT.md` | UPDATE | El script se corre a mano |

## Tasks
### Task 1: Pruebas del bloque de producción (RED)
- **Action**: pruebas de guardia y de configuración con fixtures: un bloque `production` con marcador distinto pasa; con el ref real, con el marcador de staging, con secciones `functions`/`db`, o con secreto con valor, falla; CI con `SUPABASE_REMOTES_PRODUCTION_PROJECT_ID` falla.
- **Mirror**: `stagingGuard.test.ts` (configFile + runGuard).
- **Validate**: `npx vitest run tests/unit/ci`

### Task 2: Pruebas del script (RED)
- **Action**: con stubs, `traer` sin `--aplicar` no cambia el archivo y no imprime la salida de la herramienta; con `--aplicar` escribe el bloque limpio, mueve secretos con valor al archivo local con permisos 600 y nunca los imprime; se niega si la herramienta no tiene `config pull`; `comparar` pasa el ref real solo por la variable del bloque, carga el archivo local sin imprimirlo y devuelve el código de la comparación; nunca llama `config push`, `link` ni `db`.
- **Validate**: `npx vitest run tests/unit/ci/produccionConfig.test.ts`

### Task 3: Implementar guardia y script (GREEN)
- **Action**: cambios en `staging-guard.sh`; crear `produccion-config.sh` (bash 3.2, sin imprimir valores, ref de producción fijo, marcador `yyyyyyyyyyyyyyyyyyyy`).
- **Validate**: `npm run validate`

### Task 4: Documentación
- **Action**: guía, ADR, DEVELOPMENT.
- **Validate**: revisión de enlaces internos.

## Validation
```bash
npx vitest run tests/unit/ci
npm run validate
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| La herramienta escribe en el bloque claves o secciones que no esperamos | Media | El script solo guarda secciones permitidas y lista las que deja fuera |
| La salida de `config pull` muestra secretos | Media | Se redirige a un archivo temporal privado que se borra; solo se muestran errores |
| El archivo local de secretos se sube por error | Baja | Ignorado por `.env*`; el script comprueba con `git check-ignore` antes de escribir |
| Cambiar el guardia rompe el despliegue de staging | Media | Pruebas del guardia con y sin bloque de producción |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
