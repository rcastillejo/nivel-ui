# Plan: Inicio de sesión real en CI (E2E con Supabase local)

**Source PRD**: .claude/prds/e2e-planes-supabase-local.prd.md
**Selected Milestone**: 1 — Inicio de sesión real en CI
**Complexity**: Medium

## Summary
Un workflow nuevo de GitHub Actions levanta, en cada PR a `main` o `staging`, un Supabase local con las migraciones y la función `bookings` compilada del commit del PR, arranca la app compilada contra ese Supabase y corre una suite Playwright aparte (`e2e-supabase/`). La suite crea con la clave del stack local un entrenador y un cliente temporales, comprueba que cada uno entra a su pantalla y los borra al terminar. Se mide la duración del job para responder la pregunta abierta de tiempo de CI.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `e2e/trainer-programs-flow.spec.ts:1` | Specs en kebab-case `*.spec.ts`; scripts npm `test:e2e*` (`package.json:14`) |
| Errors | `scripts/test-db.sh:13`, `scripts/staging-guard.sh:36` | Fallar a la vista con mensaje en español (`::error::` en CI) cuando falta configuración o apunta a donde no debe |
| Data access | `src/lib/supabase.ts:6`, `src/server/edge/bookings.ts:35` | La app lee `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`; la función usa `SUPABASE_SERVICE_ROLE_KEY` o `SUPABASE_SECRET_KEYS` |
| Roles | `supabase/migrations/20260621000001_trainer_role_by_email.sql:14`, `src/core/services/SupabaseAuthService.ts:66` | Entrenador = fila activa en `trainers` con su email y `user_profiles.role = 'trainer'` |
| Tests | `tests/unit/ci/stagingWorkflow.test.ts:1-30` | Pruebas Vitest (`@vitest-environment node`) que leen el YAML sin comentarios y aíslan un job con `config()` / `job()` |
| Logging | `playwright.config.ts:9` | Reporter `github` en CI; no hay otro patrón de logs para E2E |

## Files to Change
| File | Action | Why |
|---|---|---|
| `tests/unit/ci/e2eWorkflow.test.ts` | CREATE | RED: fija disparadores, orden (compilar función antes de levantar Supabase), cero secretos, artefactos en fallo y config de Playwright sin reintentos |
| `tests/unit/e2e/localSupabaseGuard.test.ts` | CREATE | RED: el guard rechaza cualquier URL que no sea `localhost`/`127.0.0.1` y exige las variables |
| `e2e-supabase/support/localSupabaseGuard.ts` | CREATE | Lee y valida las variables del stack local; se niega a correr contra otra URL |
| `e2e-supabase/support/accounts.ts` | CREATE | Crea y borra cuentas temporales (entrenador con fila en `trainers` y rol; cliente) con correos únicos y contraseñas aleatorias que nunca se imprimen |
| `e2e-supabase/support/auth.ts` | CREATE | Inicia sesión por la pantalla de login (`login-email`, `login-password`, `login-submit`) |
| `e2e-supabase/login.spec.ts` | CREATE | Entrenador llega a `/trainer` (pestaña `tab-programs` visible); cliente llega a `/client` (`link-my-appointments` visible) |
| `playwright.supabase.config.ts` | CREATE | testDir `e2e-supabase`, `retries: 0`, `workers: 1`, `timezoneId: 'America/Lima'`, trace/screenshot/video al fallar, reporters `github` + `html`, webServer `npm run start` |
| `.github/workflows/e2e.yml` | CREATE | Job "E2E (Supabase local)": checkout, Node 20, `npm ci`, `npm run build:functions`, `supabase/setup-cli` con versión fija, `supabase start` sin servicios que no se usan, comprobar que la función responde, exportar URL y claves de `supabase status`, `npm run build`, instalar Chromium, `npm run test:e2e:supabase`, subir reporte, rastros y logs de Supabase si falla, `supabase stop` |
| `package.json` | UPDATE | Script `test:e2e:supabase` |
| `.gitignore` | UPDATE | `playwright-report/`, `test-results/`, `blob-report/` |
| `DEVELOPMENT.md` | UPDATE | Cómo correr la suite localmente (Docker + `supabase start`) y qué cubre |
| `.claude/prds/e2e-planes-supabase-local.prd.md` | UPDATE | Fila 1 a `complete` con la duración medida del job |

## Tasks
### Task 1: Pruebas RED del workflow y del guard
- **Action**: Escribir `tests/unit/ci/e2eWorkflow.test.ts` (existe `e2e.yml`; dispara en `pull_request` a `main` y `staging`; `build:functions` antes de `supabase start`; no contiene `secrets.`; sube artefactos con `if: failure()`; `playwright.supabase.config.ts` con `retries: 0`, `timezoneId: 'America/Lima'` y testDir `e2e-supabase`) y `tests/unit/e2e/localSupabaseGuard.test.ts`.
- **Mirror**: `tests/unit/ci/stagingWorkflow.test.ts` (helpers `config()` y `job()`).
- **Validate**: `npx vitest run tests/unit/ci/e2eWorkflow.test.ts tests/unit/e2e/localSupabaseGuard.test.ts` falla por archivos ausentes.

### Task 2: Guard y cuentas temporales
- **Action**: Implementar `localSupabaseGuard.ts` (exige `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`; host `127.0.0.1` o `localhost`, si no lanza error) y `accounts.ts` (admin `createUser` con `email_confirm: true`, correo `e2e-<rol>-<id>@example.test`, contraseña de `crypto.randomBytes`; entrenador: insertar en `trainers` y poner `role = 'trainer'`; `deleteAccount` con `deleteUser`).
- **Mirror**: mensajes en español y fallo a la vista como `scripts/staging-guard.sh`.
- **Validate**: la prueba del guard pasa; `npx tsc --noEmit`.

### Task 3: Config de Playwright, spec de login y script
- **Action**: Crear `playwright.supabase.config.ts`, `e2e-supabase/support/auth.ts` y `e2e-supabase/login.spec.ts` (cada prueba crea sus cuentas en `beforeAll` y las borra en `afterAll`); agregar `test:e2e:supabase` y las entradas de `.gitignore`.
- **Mirror**: selectores `data-testid` existentes en `src/app/login/page.tsx` y `src/app/trainer/page.tsx`.
- **Validate**: `npx playwright test -c playwright.supabase.config.ts --list` lista las 2 pruebas; las pruebas de config de Task 1 pasan.

### Task 4: Workflow de CI
- **Action**: Crear `.github/workflows/e2e.yml` como en Files to Change; versión del CLI fijada; `supabase start -x` excluyendo studio, imgproxy, storage, realtime, logflare, vector y supavisor; comprobar que `/functions/v1/bookings` responde antes de correr la suite (si no, servirla con `supabase functions serve` en segundo plano); exportar variables desde `supabase status -o env`.
- **Mirror**: estructura de `.github/workflows/ci.yml` (checkout, setup-node con cache npm, `npm ci`).
- **Validate**: todas las pruebas de `tests/unit/ci` en verde; el job corre en el PR y queda verde.

### Task 5: Documentación, duración y cierre del hito
- **Action**: Sección en `DEVELOPMENT.md`; anotar la duración del job del PR en el informe TDD y en la fila 1 del PRD; marcar la fila 1 como `complete`.
- **Mirror**: secciones de E2E/QA ya presentes en `DEVELOPMENT.md`.
- **Validate**: `npm run validate`.

## Validation
```bash
npx vitest run tests/unit/ci tests/unit/e2e
npm run validate
npx playwright test -c playwright.supabase.config.ts --list
# En CI: job "E2E (Supabase local)" del workflow e2e.yml en verde
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| No se puede levantar Supabase local en el contenedor de desarrollo (sin descarga de imágenes Docker), así que la suite solo se verifica en CI | Alta | Pruebas unitarias del workflow y del guard localmente; el job del PR es la verificación real |
| `supabase start` no sirve la función `bookings` en la versión del CLI usada | Media | Paso que comprueba la función y la sirve aparte si no responde |
| Nombres de claves de `supabase status -o env` cambian entre versiones del CLI | Media | Versión del CLI fijada; el guard falla a la vista si falta una variable |
| El job tarda demasiado por la descarga de imágenes | Media | Excluir servicios no usados; medir y reportar la duración en este hito |
| El ruteo tras el login depende de la carga del rol y la prueba ve una pantalla intermedia "Cargando…" | Media | Esperar la pestaña o enlace propio de cada pantalla, no la URL sola |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
