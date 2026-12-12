# TDD: Ambientes staging y producción — hito 5

**Plan fuente**: `.claude/plans/ambientes-staging-produccion-hito-5.plan.md`
**PRD**: `.claude/prds/ambientes-staging-produccion.prd.md` (hito 5: Configuración de Supabase por ambiente en el repo)

## Recorridos

- Como dueño del repo, quiero que los ajustes de Auth de staging vivan en `supabase/config.toml` y se apliquen al
  desplegar staging, para no copiarlos a mano en el panel.
- Como dueño de producción, quiero que ningún flujo aplique configuración a producción y que traerla y compararla
  sea un paso local que no cambia nada.
- Como quien mantiene el repo, quiero que el despliegue de staging falle antes de cambiar algo si el bloque no
  queda seleccionado o falta un secreto, y que local, E2E y producción no pidan variables nuevas.

## Tareas

| Tarea | Resumen | Validación | Resultado |
|---|---|---|---|
| 1. Pruebas del bloque | `stagingConfig.test.ts`: único remoto, marcador válido distinto de producción, claves permitidas, secretos como `env()`, URLs de Vercel o localhost, base sin `env()` | `npx vitest --run tests/unit/ci/stagingConfig.test.ts` | RED: 5 failed, 2 passed (7) |
| 2. Pruebas del guardia y del workflow | 10 casos de `--check-config`; `config push` antes de `link` con selección; sin `config pull/diff` en staging; flujos de producción, E2E y CI sin `config` ni `SUPABASE_REMOTES_` | `npx vitest --run tests/unit/ci` | RED: 14 failed, 51 passed (65) |
| 3. Guardia, configuración y workflow | `--check-config` en `staging-guard.sh`; bloque `[remotes.staging]`; paso "Aplicar configuración de staging" | `npx vitest --run tests/unit/ci` | 64 passed, 1 failed (la guía no nombraba los secretos nuevos) |
| 4. Documentación | `docs/ambientes.md` (2.2, 2.4, 2.6, Configuración por código, Producción: traer y comparar), ADR-003, DEVELOPMENT.md | `npx vitest --run tests/unit/ci` | GREEN: 65 passed (65) |

RED no se guardó como commit aparte: el hook pre-commit corre `npm run validate` y rechaza commits con pruebas
en rojo. La evidencia queda en esta tabla.

## Especificación

| # | Qué se garantiza | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 1 | `config.toml` declara `[remotes.staging]` y ningún otro remoto | `stagingConfig.test.ts` | unit | PASS |
| 2 | El `project_id` del bloque es un marcador de 20 letras, no `env()` ni el ref de producción | `stagingConfig.test.ts` | unit | PASS |
| 3 | El bloque solo declara URL del sitio, URLs de retorno y Google | `stagingConfig.test.ts` | unit | PASS |
| 4 | Client ID y secreto de Google son `env(STAGING_...)`, nunca valores | `stagingConfig.test.ts` | unit | PASS |
| 5 | La base no usa `env()` (local, E2E y producción sin variables nuevas) | `stagingConfig.test.ts` | unit | PASS |
| 6 | El guardia falla si falta el bloque, hay otro remoto, la selección no es el ref de staging, el marcador es producción o falta un secreto referenciado | `stagingGuard.test.ts` | unit | PASS |
| 7 | El guardia no exige secretos referenciados fuera del bloque y nunca imprime valores | `stagingGuard.test.ts` | unit | PASS |
| 8 | Staging corre guardia → `config push --remote <ref de staging> --yes` → `link`, con el bloque seleccionado | `stagingWorkflow.test.ts` | unit | PASS |
| 9 | Ningún flujo de producción, E2E ni CI corre `supabase config` ni usa `SUPABASE_REMOTES_` | `stagingWorkflow.test.ts` | unit | PASS |
| 10 | La guía nombra cada secreto del workflow de staging, incluidos los de Google | `ambientesGuide.test.ts` | unit | PASS |

## Verificación con la CLI 3.1.0

Copia temporal de `supabase/`, token falso, sin red hacia la API:

- Sin variables: `config diff --remote <ref>` → "Comparing against project … using base config".
- Con `SUPABASE_REMOTES_STAGING_PROJECT_ID=<ref>`: "… using [remotes.staging]".
- `functions deploy bookings --project-ref <ref>` carga el archivo sin error de configuración.

## Cobertura y huecos

- `npm run validate`: 57 archivos, 1138 pruebas en verde; lint con 8 advertencias que ya existían.
- No probado: un `config push` real contra staging (el proyecto no existe aún; hito 3). Lo que el CLI envía con
  un secreto vacío no se verificó; el guardia falla antes.
- Integrar este cambio redespliega la misma función `bookings` en producción (aceptado en el PRD).
