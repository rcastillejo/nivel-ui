# Plan: Lectura de la prueba

**Source PRD**: `.claude/prds/adopcion-app-vs-chat.prd.md`
**Selected Milestone**: 5 — Lectura de la prueba ("Decisión con datos: publicar a todos, ajustar o volver al chat")
**Complexity**: Small

## Summary
Al terminar las 4 semanas de piloto, Ricardo, Diego y JP tienen que decidir con datos si publican la app a todos, la ajustan o vuelven al chat. Hoy los números de la app salen de una consulta que hay que copiar y editar semana por semana (`docs/adopcion-piloto.md` 3.4). Este hito deja una sola función de lectura que devuelve las 4 semanas de los piloto de una vez y una guía de lectura con la regla de decisión (propuesta, a confirmar con Diego y JP porque las metas del PRD siguen en TBD).

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `supabase/migrations/20270103000000_trainer_notices_registered_by.sql:1` | Migración con encabezado que nombra el PRD y el hito; número libre tras el último de main |
| Data access | `supabase/migrations/20270103000000_trainer_notices_registered_by.sql:77` | Función `SECURITY DEFINER`, `SET search_path = pg_catalog, public`, `REVOKE ... FROM PUBLIC, anon, authenticated` y `GRANT EXECUTE ... TO service_role` (el SQL Editor corre como dueño) |
| Data (origen) | `supabase/migrations/20270102000000_bookings_created_by.sql:16` | `bookings.created_by` vacío = la hizo el cliente; con valor = la registró el entrenador |
| Errors | `supabase/migrations/20270101000000_gym_settings_onboarding_guide.sql:43` | Validar entradas con `RAISE EXCEPTION` y mensaje en español |
| Tests (SQL) | `supabase/tests/trainer_notices_registered_by.test.sql:14` | `tc.eq`, `tc.make_person`, `tc.make_trainer`, `tc.booking`; cada caso con ROLLBACK |
| Docs | `docs/adopcion-piloto.md:136` | Tablas por semana que Ricardo llena; consultas para el SQL Editor en bloques `sql` |
| Logging | — | No aplica: lectura sin efectos |

## Files to Change
| File | Action | Why |
|---|---|---|
| `supabase/migrations/20270104000000_pilot_weekly_report.sql` | CREATE | `pilot_weekly_report(p_emails TEXT[], p_from DATE, p_weeks INT DEFAULT 4)`: por semana, reservas hechas por el cliente, registradas por el entrenador, canceladas y piloto cuya primera reserva la hicieron solos |
| `supabase/tests/pilot_weekly_report.test.sql` | CREATE | Casos: origen cliente vs entrenador por semana, canceladas aparte, primera reserva sola, otros clientes fuera, entradas inválidas |
| `docs/lectura-prueba.md` | CREATE | Cómo leer la prueba: correr la función, completar la tabla con los datos del chat y las observaciones, regla de decisión publicar / ajustar / volver al chat |
| `docs/adopcion-piloto.md` | UPDATE | En 3.4, apuntar a la función y a la guía de lectura |
| `.claude/prds/adopcion-app-vs-chat.prd.md` | UPDATE | Fila 5 a `in-progress` con este plan; `complete` al cerrar |

## Tasks
### Task 1: Prueba SQL primero (RED)
- **Action**: Escribir `supabase/tests/pilot_weekly_report.test.sql` con dos piloto y un cliente fuera de la lista; reservas en la semana 1 y 2 con y sin `created_by`, una cancelada. Esperar 4 filas, conteos exactos y `first_self_booked` = 1 solo en la semana de la primera reserva hecha por el cliente.
- **Mirror**: `supabase/tests/trainer_notices_registered_by.test.sql`
- **Validate**: `TEST_DATABASE_URL=postgresql://postgres@localhost:5433/postgres bash scripts/test-db.sh` falla porque la función no existe.

### Task 2: Función de lectura (GREEN)
- **Action**: Crear la migración. Semanas de lunes a lunes desde `p_from` (se exige lunes), por `created_at` de la reserva, solo clientes cuyo `user_profiles.email` está en `p_emails` (sin distinguir mayúsculas). Columnas: `week`, `week_start`, `booked_by_client`, `registered_by_trainer`, `cancelled`, `first_self_booked`. Rechazar lista vacía, `p_weeks` fuera de 1..12 y fecha que no sea lunes.
- **Mirror**: permisos y `search_path` de `20270103000000`.
- **Validate**: `scripts/test-db.sh` pasa todos los archivos.

### Task 3: Guía de lectura
- **Action**: Crear `docs/lectura-prueba.md`: qué juntar (función, conteo del chat, observaciones de 3.2 y 3.3), tabla final y regla propuesta: publicar si los piloto reservan solos la mayoría de las veces y la app no es más lenta que el mensaje; ajustar si es más lenta o el entrenador sigue registrando casi todo; volver al chat si casi nadie la usa. Las metas exactas quedan para Diego y JP. Enlazar desde 3.4 de `adopcion-piloto.md`.
- **Mirror**: tono y formato de `docs/adopcion-piloto.md`.
- **Validate**: Revisión de enlaces relativos.

## Validation
```bash
TEST_DATABASE_URL=postgresql://postgres@localhost:5433/postgres bash scripts/test-db.sh
npm run typecheck && npm run lint && npx vitest run
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| Correos de piloto mal escritos dejan fuera reservas | Media | Comparar sin mayúsculas y que la guía pida revisar que cada correo devuelva datos |
| Las metas del PRD siguen en TBD y la regla se toma como definitiva | Media | La guía marca la regla como propuesta a confirmar con Diego y JP |
| Reservas anteriores al hito 2b sin `created_by` cuentan como del cliente | Baja | Advertirlo en la guía; la prueba empieza después del hito 2b |
| Choque de número de migración con otro hilo | Baja | Revisar main antes de crear la migración |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
