# TDD: Repo listo para staging sin tocar producción (hito 1)

**Source plan**: `.claude/plans/ambientes-staging-produccion-hito-1.plan.md`
**PRD**: `.claude/prds/ambientes-staging-produccion.prd.md` (hito 1)

## User journeys
- Como Ricardo, quiero que el despliegue a staging quede apagado hasta que yo lo encienda, para preparar el repo antes de que exista la cuenta de Nivel.
- Como Ricardo, quiero que staging se niegue a usar el proyecto o las credenciales de producción, para no romper producción por error.
- Como Ricardo, quiero que, ya encendido, staging falle a la vista si le falta una credencial, para no creer que desplegó cuando no lo hizo.
- Como Ricardo, quiero que los flujos de producción sigan exactamente igual, para que integrar este cambio no despliegue nada.

## Task report
| Plan task | Summary | Validation | RED | GREEN |
|---|---|---|---|---|
| 1 Guardia | `scripts/staging-guard.sh`: exige `STAGING_*`, conoce el ref de producción y se niega a desplegar ahí; nunca imprime valores | `npx vitest --run tests/unit/ci/stagingGuard.test.ts` | 6 de 9 fallaban (script inexistente; los 3 restantes solo esperaban salida distinta de 0) | 9/9 |
| 2 Flujo de staging | `.github/workflows/supabase-staging.yml`: push a `staging` o a mano, interruptor `STAGING_ENABLED`, ambiente `staging`, guardia antes del CLI, función después de migración, sin datos de prueba | `npx vitest --run tests/unit/ci/stagingWorkflow.test.ts` | 9 fallaban (archivo inexistente) | 9/9 |
| 3 Producción intacta | Tests que fijan disparadores y ambiente de `supabase-migrate.yml` y `supabase-functions.yml`; `ci.yml` valida también PR hacia `staging` | idem | 1 fallaba (`ci.yml`), 2 ya pasaban (producción sin cambios) | 3/3 |

RED (`npx vitest --run tests/unit/ci`): `Tests 16 failed | 5 passed (21)`.
GREEN (`npx vitest --run tests/unit/ci`): `Tests 21 passed (21)`.
Suite completa (`npm run test:run`): `Test Files 49 passed (49)`, `Tests 1066 passed (1066)`; `npx tsc --noEmit` sin errores; `npm run lint` 0 errores (11 advertencias previas, ninguna en archivos nuevos).

El checkpoint RED no se guardó como commit propio: el hook `pre-commit` corre `npm run validate` y rechaza un commit con pruebas fallando. No se saltó el hook; la evidencia RED queda en este informe.

## Test specification
| # | What is guaranteed | Test | Type | Result |
|---|---|---|---|---|
| 1 | El guardia pasa con credenciales de staging y un ref distinto de producción | `stagingGuard.test.ts` | unit | PASS |
| 2 | Falta o vacío de `STAGING_SUPABASE_PROJECT_ID` o `STAGING_SUPABASE_ACCESS_TOKEN` corta el despliegue | idem | unit | PASS |
| 3 | La clave de la base solo se exige donde se usa (migraciones) | idem | unit | PASS |
| 4 | Staging nunca despliega al ref de producción, venga de la variable de repo o del secreto | idem | unit | PASS |
| 5 | Sin ref de producción conocido, staging no despliega a ciegas | idem | unit | PASS |
| 6 | Los valores de credenciales nunca salen en el log | idem | unit | PASS |
| 7 | Staging dispara solo en `staging` o a mano, con los mismos filtros de rutas que producción | `stagingWorkflow.test.ts` | unit | PASS |
| 8 | Todos los jobs que despliegan dependen de `STAGING_ENABLED == 'true'` | idem | unit | PASS |
| 9 | Staging usa el ambiente `staging` y solo credenciales `STAGING_*` para el CLI | idem | unit | PASS |
| 10 | El guardia corre antes de `supabase link` y de `functions deploy`; la función espera a la migración | idem | unit | PASS |
| 11 | Staging nunca carga `seed.sql` ni reinicia la base | idem | unit | PASS |
| 12 | Los flujos de producción siguen en `main`/`master` con ambiente `production` y sin referencias a staging | idem | unit | PASS |

## Coverage and known gaps
- Vitest no mide cobertura de bash ni de YAML; la garantía viene de ejecutar el guardia real y de aserciones sobre el texto de los workflows.
- La ejecución real del workflow en GitHub Actions queda para el hito 3, cuando exista el proyecto de staging. Hasta entonces el job visible es "Staging apagado".
- No se cambió `package.json`, `package-lock.json`, `supabase/**`, `src/**` ni `scripts/build-edge-functions.mjs`: integrar no dispara los flujos de producción.
