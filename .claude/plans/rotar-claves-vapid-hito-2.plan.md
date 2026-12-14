# Plan: Rotar claves VAPID, hito 2: Action de generación y rotación

**Source PRD**: `.claude/prds/rotar-claves-vapid.prd.md`
**Selected Milestone**: 2. Action de generación y rotación
**Complexity**: Medium

## Summary
Un workflow `workflow_dispatch` ejecuta `scripts/vapid-rotar.sh`, que genera el par VAPID con Node, guarda la privada, la pública y el `VAPID_SUBJECT` como secretos de Supabase, guarda la pública en las variables de Production de Vercel y dispara un redeploy. La lógica vive en el script (probable con dobles de `curl` y `supabase`), el workflow solo le pasa secretos y entradas.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `scripts/staging-*.sh`, `scripts/staging-lib.sh` | Scripts en español, `fallar`, validadores de token y ref, `staging_http` |
| Data access | `scripts/staging-preparar.sh:306-327` | Vercel: `GET /v10/projects/{p}/env`, `POST ...?upsert=true`, `slug` del equipo |
| Config | `.github/workflows/supabase-migrate.yml` | `environment: production`, `supabase/setup-cli` con versión fija |
| Errors | `scripts/staging-guard.sh` | Valida credenciales antes de tocar nada y nunca imprime valores |
| Tests | `tests/unit/ci/stagingGuard.test.ts`, `stagingWorkflow.test.ts` | Pruebas del script ejecutándolo y del YAML leyéndolo |

## Files to Change
| File | Action | Why |
|---|---|---|
| `scripts/vapid-rotar.sh` | CREATE | Valida entradas; detecta claves existentes (`supabase secrets list`, solo nombres); se niega sin `ROTAR_CONFIRMACION=ROTAR` si existen; genera el par con `node` (ECDH `prime256v1`, base64url); enmascara la privada; orden: Vercel, Supabase, redeploy |
| `.github/workflows/vapid-rotar.yml` | CREATE | `workflow_dispatch` con entradas `rotar` y `confirmacion`; `environment: production`; permisos mínimos; sin artefactos; `concurrency` para una sola ejecución |
| `tests/unit/ci/vapidRotar.test.ts` | CREATE | Par válido (largos de 65 y 32 bytes, base64url), nunca imprime la privada, se niega si existen y no hay confirmación, orden de llamadas, errores de HTTP |
| `tests/unit/ci/vapidRotarWorkflow.test.ts` | CREATE | Solo `workflow_dispatch`, entorno `production`, sin `upload-artifact`, sin `set -x`, secretos esperados |
| `docs/avisos-push.md` | UPDATE | Reemplazar "Pasos de Ricardo" por: crear los secretos de GitHub y ejecutar el Action; dejar los pasos manuales como alternativa |

## Tasks
### Task 1: Generación del par
- **Action**: Prueba primero (formato y longitud, dos ejecuciones distintas); luego la función del script que usa `node -e` con `crypto`.
- **Validate**: `npx vitest --run tests/unit/ci/vapidRotar.test.ts`

### Task 2: Guardas y orden
- **Action**: Pruebas primero con `curl` y `supabase` simulados: rechaza credenciales mal formadas, rechaza rotar sin confirmación, escribe en Vercel antes que en Supabase y redespliega al final, y falla con HTTP no 2xx sin imprimir valores.
- **Mirror**: `staging-lib.sh`.
- **Validate**: `npx vitest --run tests/unit/ci`

### Task 3: Workflow
- **Action**: Pruebas del YAML primero; luego el workflow con `VERCEL_TOKEN`, `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_ID`, y la variable `VAPID_SUBJECT`.
- **Validate**: `npx vitest --run tests/unit/ci`

### Task 4: Guía y primera ejecución
- **Action**: Actualizar la guía; crear el token de Vercel y los secretos; ejecutar el Action en producción (primera vez, sin claves) y verificar el redeploy; probar un celular.
- **Validate**: `npm run validate && npm run build`

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| La privada aparece en un log | Baja | Alto | `::add-mask::`, sin `set -x`, prueba que busca la clave en stdout y stderr |
| Vercel bloquea la escritura (variable administrada por una integración) | Media | Medio | El script falla con el HTTP y no continúa con Supabase |
| El redeploy no recompila con la variable nueva | Media | Alto | Verificación del estado del despliegue y paso manual documentado |
| Se ejecuta por error en producción | Media | Alto | Confirmación escrita y revisor en el entorno `production` |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
