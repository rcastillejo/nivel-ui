# Plan: Rotar claves VAPID, hito 2: Action de generación y rotación

**Source PRD**: `.claude/prds/rotar-claves-vapid.prd.md`
**Selected Milestone**: 2. Action de generación y rotación
**Complexity**: Small

## Summary
Un workflow `workflow_dispatch` ejecuta `scripts/vapid-rotar.sh`, que genera el par VAPID con Node y guarda `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` y `VAPID_SUBJECT` (la URL de la app) como secretos de Supabase. No toca Vercel ni redespliega: la app obtiene la clave pública de `push-config` (hito 1). Mismo diseño que `rotar-vapid.yml` de `rcastillejo/expense-ingest`. La lógica vive en el script (probable con una CLI `supabase` falsa); el workflow solo le pasa el token y las entradas.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `scripts/staging-*.sh`, `scripts/staging-lib.sh` | Scripts en español, `fallar`, validadores de token y ref, `staging_http` |
| Reference | `expense-ingest/.github/workflows/rotar-vapid.yml`, `scripts/rotar-vapid.sh` | Solo desde `main`, entorno propio, confirmación `ROTAR`, valores por archivo `600` con `supabase secrets set --env-file --yes`, comprobación final |
| Config | `.github/workflows/supabase-migrate.yml` | `environment: production`, `supabase/setup-cli` con versión fija |
| Errors | `scripts/staging-guard.sh` | Valida credenciales antes de tocar nada y nunca imprime valores |
| Tests | `tests/unit/ci/stagingGuard.test.ts`, `stagingWorkflow.test.ts` | Pruebas del script ejecutándolo y del YAML leyéndolo |

## Files to Change
| File | Action | Why |
|---|---|---|
| `scripts/vapid-rotar.sh` | CREATE | Valida el token y el ref; se niega sin confirmación `ROTAR`; genera el par con `node` (ECDH `prime256v1`, base64url); enmascara la privada; la escribe con `supabase secrets set --env-file` (archivo `600` que se borra al salir) y `--yes`; comprueba al final que `push-config` responde la clave pública nueva |
| `.github/workflows/vapid-rotar.yml` | CREATE | `workflow_dispatch` con la entrada `confirmar`; solo si `github.ref == refs/heads/main`; `environment: vapid`; `permissions: contents: read`; sin artefactos; `concurrency` |
| `tests/unit/ci/vapidRotar.test.ts` | CREATE | Par válido (largos de 65 y 32 bytes, base64url), nunca imprime la privada ni la pasa por la línea de comandos, se niega sin confirmación, falla sin imprimir valores si la CLI falla |
| `tests/unit/ci/vapidRotarWorkflow.test.ts` | CREATE | Solo `workflow_dispatch`, guarda de `main`, entorno `vapid`, sin `upload-artifact`, sin `set -x`, solo el secreto `SUPABASE_ACCESS_TOKEN` |
| `docs/avisos-push.md` | UPDATE | Reemplazar "Pasos de Ricardo" por: crear el entorno `vapid` en GitHub y ejecutar el Action; dejar los pasos manuales como alternativa |

## Tasks
### Task 1: Generación del par
- **Action**: Prueba primero (formato y longitud, dos ejecuciones distintas); luego la función del script que usa `node -e` con `crypto`.
- **Validate**: `npx vitest --run tests/unit/ci/vapidRotar.test.ts`

### Task 2: Guardas y escritura
- **Action**: Pruebas primero con `supabase` simulado: rechaza token o ref mal formados, rechaza rotar sin confirmación, escribe las tres variables por archivo y falla sin imprimir valores si la CLI falla.
- **Mirror**: `staging-lib.sh`, `expense-ingest/scripts/rotar-vapid.sh`.
- **Validate**: `npx vitest --run tests/unit/ci`

### Task 3: Workflow
- **Action**: Pruebas del YAML primero; luego el workflow con `SUPABASE_ACCESS_TOKEN` y `SUPABASE_PROJECT_ID`.
- **Validate**: `npx vitest --run tests/unit/ci`

### Task 4: Guía y primera ejecución
- **Action**: Actualizar la guía; crear el entorno `vapid`; ejecutar el Action en producción (primera vez) y comprobar `push-config`; probar un celular.
- **Validate**: `npm run validate && npm run build`

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| La privada aparece en un log | Baja | Alto | `::add-mask::`, sin `set -x`, prueba que busca la clave en stdout y stderr |
| El token de Supabase es de toda la cuenta | Media | Alto | El script solo escribe los tres secretos VAPID; guarda de `main` y entorno `vapid` con aprobación; proteger `main` |
| Se ejecuta por error en producción | Media | Alto | Confirmación escrita y revisor en el entorno `vapid` |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
