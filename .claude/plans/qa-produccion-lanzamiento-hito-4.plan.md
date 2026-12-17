# Plan: QA producción — Hito 4, Coherencia de datos y avisos

**Source PRD**: `.claude/prds/qa-produccion-lanzamiento.prd.md`
**Selected Milestone**: 4 — Coherencia de datos y avisos
**Complexity**: Medium

## Summary
Dos desajustes del issue #297. (1) Hay planes `active` con fin pasado (3 en producción, sin sesiones usadas): la app ya los muestra vencidos (`statusOnDate`) y las reservas los refrescan, pero la tabla no se corrige hasta una nueva reserva. (2) Un aviso sin celulares registrados queda como `failed`, igual que un envío roto; debe quedar como `skipped`.

## Diagnóstico (medido en producción)
- 3 planes `active` con `end_date < hoy` (Lima), `used_sessions = 0`.
- Lecturas de la app: `getProgramsByClient`, `getProgramsByTrainer` y `getClientIdsWithoutOngoingPlan` pasan por `statusOnDate`. Ya están alineadas y cubiertas por `ProgramModel.test.ts` (plan vigente con fin pasado se lista como vencido); no requieren cambio.
- SQL: `pick_program_for_booking` llama a `refresh_program_status` antes de elegir; `refresh_program_status` y `program_manual_start_due` ya miran `end_date`. La causa es solo que nadie recalcula una fila sin actividad.
- `notification_log.status` admite `sending|sent|failed`; los avisos sin celulares se cierran `failed` con `sin_celulares`.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| SQL tests | `supabase/tests/programs_freeze.test.sql` | helpers `th.*`, casos en transacción con ROLLBACK |
| Backfill test | `supabase/tests/before/` | datos previos a una migración |
| Funciones | `20261230000000_security_hardening.sql` | `search_path` fijo, GRANT explícitos |
| Dispatch | `src/server/notifications/dispatchNotices.ts` | `Delivery` y `DispatchResult` |

## Files to Change
| File | Action | Why |
|---|---|---|
| `supabase/migrations/20261231000000_expire_due_programs_and_skipped_notices.sql` | CREATE | `expire_due_programs()`, backfill, `pg_cron` diario si existe, trigger `guard_client_program_update` que deja pasar lo que no trae sesión (`auth.uid()` nulo: migración, cron, servidor), estado `skipped` y `finish_notice` |
| `supabase/tests/expire_due_programs.test.sql` | CREATE | función, backfill de filas viejas y estado `skipped` |
| `supabase/tests/before/20261231000000_expire_due_programs_and_skipped_notices.sql` | CREATE | planes vencidos sembrados antes de la migración |
| `src/server/notifications/types.ts` | UPDATE | `finish` acepta `skipped` |
| `src/server/notifications/dispatchNotices.ts` | UPDATE | sin celulares → `skipped` |
| `tests/unit/server/notifications/dispatchNotices.test.ts` | UPDATE | expectativas de `skipped` |
| `docs/avisos-push.md` | UPDATE | `skipped` en lugar de `failed` |
| `src/server/notifications/supabaseNoticeStore.ts` | UPDATE | tipo de `finish` acepta `skipped` |

## Tasks
1. **RED**: pruebas SQL (función, backfill, `skipped`) y unitarias (dispatch, lecturas del modelo). Validar: fallan.
2. **GREEN**: migración y cambios de dispatch. Validar: `TEST_DATABASE_URL=... bash scripts/test-db.sh` y `npx vitest run`.
3. **Docs**: `docs/avisos-push.md`.

## Validation
```bash
TEST_DATABASE_URL="postgresql://postgres@localhost:54329/postgres" bash scripts/test-db.sh
npm run typecheck && npm run lint && npx vitest run
```

## Hallazgo durante la implementación
El trigger `guard_client_program_update` rechazaba toda actualización de `programs` sin rol de entrenador, incluida la de una migración (`supabase db push` no lleva JWT) y la de `pg_cron`. Se corrige para que solo proteja con sesión (`auth.uid()` no nulo); la prueba cubre que un cliente con sesión sigue sin poder cambiar el estado.

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| `pg_cron` no se puede crear en producción | Media | Bloque con `EXCEPTION`: sin cron la migración sigue y la función se puede llamar a mano; el backfill ya corrigió las filas |
| La migración se aplica sola en producción al integrar | Alta | Cambios idempotentes; el backfill solo toca `active` con fin pasado |

## Acceptance
- [ ] Ningún plan `active` con fin pasado tras la migración
- [ ] Sin celulares → `skipped` (`sin_celulares`)
- [ ] Validación pasa; el CI en verde
