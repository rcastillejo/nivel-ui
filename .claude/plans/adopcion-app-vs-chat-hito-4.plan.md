# Plan: Lanzamiento acompañado en el grupo

**Source PRD**: `.claude/prds/adopcion-app-vs-chat.prd.md`
**Selected Milestone**: 4 — Lanzamiento acompañado en el grupo ("Los clientes piloto reciben una guía corta en el grupo y Diego recibe avisos de cada reserva")
**Complexity**: Small

## Summary
Los avisos push al entrenador ya están en producción (PRD `avisos-reservas`, hito 2), pero solo cuando el cliente actúa: si JP registra en la app la cita de un cliente en el horario de Diego (hito 2b), Diego no se entera. Este hito cierra ese hueco para que Diego reciba aviso de cada reserva hecha en su horario por otra persona, y deja lista la guía corta que se publica en el grupo, con la lista de lo que Diego y JP comprueban antes (avisos activos en su celular). Publicar la guía en el grupo es un paso de Ricardo o Diego; no se envía desde la app.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `supabase/migrations/20270102000000_bookings_created_by.sql:1` | Migración con encabezado que nombra el PRD y el hito; número libre tras el último de main |
| Data access | `supabase/migrations/20261227000000_booking_events.sql:133` | `pending_trainer_notices(p_limit)` SECURITY DEFINER, solo `service_role`; cambiar columnas exige DROP y CREATE con los mismos permisos (líneas 240-243) |
| Data access (TS) | `src/server/notifications/supabaseNoticeStore.ts:11` | Fila `snake_case` → `PendingTrainerNotice` en `toNotice` |
| Errors | `src/server/notifications/dispatchNotices.ts:65` | Fallos de aviso no rompen la reserva: `claimSafely` y `close` atrapan errores |
| Copy | `src/server/notifications/trainerNotice.ts:49` | `trainerNoticeMessage` arma título y cuerpo cortos, sin datos del plan; `shortName` limpia nombres |
| Tests (SQL) | `supabase/tests/bookings_created_by.test.sql:61` | Casos con `tc.eq`, personas y entrenadores de prueba, cuenta en `pending_trainer_notices(500)`, ROLLBACK |
| Tests (unit) | `tests/unit/server/notifications/trainerNotice.test.ts:39` | Vitest, un `it` por tipo de aviso con el texto exacto |
| Logging | — | Los avisos se registran en `notification_log`, sin logs nuevos |

## Files to Change
| File | Action | Why |
|---|---|---|
| `supabase/migrations/20270103000000_trainer_notices_registered_by.sql` | CREATE | `pending_trainer_notices` también incluye reservas creadas por otro entrenador en tu horario y devuelve `actor_name` |
| `supabase/tests/trainer_notices_registered_by.test.sql` | CREATE | JP registra en el horario de Diego → aviso a Diego con el nombre de JP; Diego registra en su horario → sin aviso; cliente reserva → igual que antes |
| `src/server/notifications/types.ts` | UPDATE | `PendingTrainerNotice.registeredBy: string \| null` |
| `src/server/notifications/supabaseNoticeStore.ts` | UPDATE | Mapear `actor_name` |
| `src/server/notifications/trainerNotice.ts` | UPDATE | "JP registró la cita de Ana el lun 15 dic, 07:00 en el gym." |
| `tests/unit/server/notifications/trainerNotice.test.ts`, `supabaseNoticeStore.test.ts` | UPDATE | Casos nuevos |
| `supabase/functions/notices/index.js` | UPDATE | Paquete regenerado con `npm run build:functions` |
| `docs/lanzamiento-grupo.md` | CREATE | Mensaje corto para el grupo (borrador) y lista previa para Diego y JP |
| `docs/adopcion-piloto.md` | UPDATE | Enlace a la guía de lanzamiento |

## Tasks
### Task 1: Avisar al entrenador cuando otro registra en su horario
- **Action**: nueva migración que recrea `pending_trainer_notices`: la condición `r.actor_id = r.client_id` pasa a `(r.actor_id = r.client_id OR (r.kind = 'created' AND r.actor_id IS NOT NULL))`, se mantiene `t.user_id IS DISTINCT FROM r.actor_id` (nadie se avisa a sí mismo) y se agrega `actor_name` (primer nombre del perfil del actor, solo si no es el cliente). DROP + CREATE + REVOKE/GRANT idénticos.
- **Mirror**: `20261227000000_booking_events.sql:133-243`.
- **Validate**: `TEST_DATABASE_URL=postgresql://postgres@localhost:5433/postgres bash scripts/test-db.sh`

### Task 2: Texto del aviso
- **Action**: `registeredBy` en el tipo y el almacén; `kind === 'created' && registeredBy` → título "Nueva reserva", cuerpo "{entrenador} registró la cita de {cliente} el {fecha} {zona}."
- **Mirror**: `trainerNotice.ts:49`, `shortName`.
- **Validate**: `npx vitest run tests/unit/server/notifications` y `npm run build:functions`.

### Task 3: Guía de lanzamiento
- **Action**: `docs/lanzamiento-grupo.md` con (a) el mensaje para el grupo, de pocas líneas: enlace a la app, "Continuar con Google", tu hora de siempre en un toque, el chat sigue valiendo; (b) lista previa: Diego y JP activan avisos en su celular y hacen una reserva de prueba, SMTP propio (`docs/correo-acceso.md`), reglas de convivencia confirmadas, invitar en tandas.
- **Validate**: revisión del documento.

## Validation
```bash
npm run validate
npm run build:functions
TEST_DATABASE_URL=postgresql://postgres@localhost:5433/postgres bash scripts/test-db.sh
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| Otro hilo crea una migración con el mismo número | Media | Revisar main antes de integrar y renombrar si hace falta |
| Diego no tiene los avisos activos en su celular | Media | Lista previa con reserva de prueba antes de publicar en el grupo |
| Avisos de más si un entrenador registra muchas citas seguidas | Baja | Solo avisa al dueño del horario, nunca al que registra |
| La guía se publica antes de que Diego y JP confirmen las reglas (hito 1) | Media | La lista previa lo pide como primer paso |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
