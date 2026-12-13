# TDD: hito 7 — Configuración de producción declarada en el repo

**Plan:** [ambientes-staging-produccion-hito-7.plan.md](../plans/ambientes-staging-produccion-hito-7.plan.md)
**PRD:** [ambientes-staging-produccion.prd.md](../prds/ambientes-staging-produccion.prd.md)

## Recorridos

- Como Ricardo, corro `scripts/produccion-config.sh traer` en mi computadora y veo qué ajustes que cambié en el
  panel de producción faltan en `supabase/config.toml`, sin que producción cambie.
- Como Ricardo, con `traer --aplicar` esos ajustes quedan en el bloque `[remotes.production]`, con los secretos como
  `env(PRODUCTION_*)` y sus valores en `supabase/.env.produccion` (ignorado por git), listos para un PR.
- Como Ricardo, `comparar` me dice si el archivo y el panel de producción coinciden (código 0) o no (código 2).
- Como mantenedor, CI rechaza un bloque de producción con el ref real, secciones fuera de auth/api/storage,
  secretos escritos o formatos que esconderían algo a la revisión, y ningún workflow puede elegir ese bloque.

## Tareas

| Tarea | Prueba | RED | GREEN |
|---|---|---|---|
| `scripts/produccion-config.sh` (`traer`, `--aplicar`, `comparar`) | `tests/unit/ci/produccionConfig.test.ts` (22, luego 26) | fallaban (no existía el script) | 26 passed |
| Guardia del bloque de producción en `scripts/staging-guard.sh` | `tests/unit/ci/stagingGuard.test.ts` (+8, luego +3) | fallaban | passed |
| Regla de secretos en todo el archivo y formato simple de los remotos | `tests/unit/ci/stagingConfig.test.ts` (+3) | la regla anterior marcaba `enable_refresh_token_rotation`; se ancló | passed |
| Ningún workflow selecciona producción ni llama al script | `tests/unit/ci/stagingWorkflow.test.ts` (+1) | — | passed |
| CLI falso: anexa lo traído a la copia temporal y registra variables `SUPABASE_REMOTES_*`/`PRODUCTION_*` | `tests/unit/ci/helpers/fakeCli.ts` | — | usado por las suites |

Revisión de seguridad (agente `security-reviewer`) tras el primer GREEN; se cerró con pruebas nuevas en RED:

- Secretos que la lista no veía (`secrets` de hooks de Auth, `access_key` de MessageBird): la regla pasa a
  `^(secret|secrets|password|pass|key|token|[a-z0-9_]+_(secret|secrets|password|key|token))$` en script, guardia y prueba.
- Tablas inline, claves con punto o comillas: el script se detiene sin escribir y la guardia falla. Listas de varias
  líneas se aceptan si solo llevan textos.
- Cabeceras `[remotes . production]`, `[remotes."production"]` o tabla `[remotes]`, y escapes `\u`: la guardia falla.
- El archivo de secretos se escribe en un temporal 600 de la misma carpeta y se mueve: no sigue un enlace.
- El registro de `config pull` ya no se muestra al fallar.

Evidencia:

- RED (primera vuelta): `npx vitest run tests/unit/ci` → `21 failed | 1239 passed (1260)` (suite completa).
- GREEN: `npx vitest run tests/unit/ci` → `Tests 155 passed (155)`.
- RED (revisión de seguridad): `npx vitest run tests/unit/ci` → `6 failed | 157 passed (163)`.
- GREEN: `npx vitest run tests/unit/ci` → `Tests 163 passed (163)`.
- `npm run validate` → exit 0 (pruebas, `tsc --noEmit`, lint sin errores).
- El gancho de pre-commit corre `validate` completo, así que el RED no se pudo guardar como commit propio sin
  saltarlo; no se saltó. La evidencia RED queda aquí.

## Huecos conocidos

- Nada se corrió contra Supabase real: esta sesión no tiene token y la API está bloqueada. El formato que escribe
  `supabase config pull` 3.6.0 se tomó de su ayuda y de pruebas locales con 3.1.0; si cambia, el script se detiene
  sin escribir en vez de copiar algo sin revisar.
- `supabase/config.toml` no cambia en este PR: el bloque lo escribe Ricardo al correr `traer --aplicar`.
