# TDD: horario de atención, hito 3 — PR B (pantalla del administrador)

**Source plan**: `.claude/plans/horario-atencion-gym-hito-3.plan.md` (PRD `.claude/prds/horario-atencion-gym.prd.md`, hito 3).
PR A (#269) dejó la base y el dominio; este PR agrega la pantalla, la pestaña, la guía, la prueba en navegador
y el permiso de administrador para ricardo@nivel.gym (pedido de Ricardo el 2026-12-13).

## User journeys

- Como administrador del gimnasio, quiero ver el horario que rige hoy y los cambios programados.
- Como administrador, quiero armar un horario semanal nuevo, elegir desde cuándo rige, ver cuántas reservas
  confirmadas quedan fuera y guardar, para que los clientes solo reserven en horario de atención.
- Como administrador, quiero ver quién cambió el horario, cuándo y desde cuándo rige.
- Como entrenador sin permiso, no quiero ver la pestaña del horario.
- Como cliente, no puedo elegir un día que el horario nuevo cierra desde su fecha.

## Task report

| Tarea | RED | GREEN |
|---|---|---|
| `BusinessHoursViewModel` | `npx vitest run tests/unit/core/view-models/BusinessHoursViewModel.test.ts`: falla, el módulo no existe | 16/16 |
| `BusinessHoursEditor` | `npx vitest run tests/unit/components/trainer/BusinessHoursEditor.test.tsx`: falla, el módulo no existe | 13/13 |
| Pestaña en `trainer/page.tsx` | `npx vitest run tests/unit/app/TrainerDashboard.test.tsx`: 2 fallan (no se llama `checkAdmin`, no aparece la pestaña) | 3/3 |
| `limaMondayAfterDays` (soporte E2E) | `npx vitest run tests/unit/e2e/limaDate.test.ts`: `limaMondayAfterDays is not a function` | 10/10 |
| E2E `horario-atencion.spec.ts` (administrador) | Se ejecuta en CI contra Supabase local | Resultado en el check "E2E (Supabase local)" del PR |
| Migración `20261223000000_gym_admin_ricardo.sql` | — (migración de datos idempotente) | `scripts/test-db.sh` aplica todas las migraciones sin error: 10/10 PASS |

El hook pre-commit corre `npm run validate`, así que no se puede guardar un commit en RED; la evidencia RED queda aquí.

## Test specification

| # | Qué se garantiza | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 1 | Si falla la consulta de permiso, no se muestra la pestaña | VM `checkAdmin` | unit | PASS |
| 2 | Un historial que no carga muestra su propio error sin ocultar el horario | VM `load` | unit | PASS |
| 3 | No se puede revisar sin fecha, con fecha pasada o con un día mal armado | VM `problem`/`canReview` | unit | PASS |
| 4 | Revisar cuenta reservas fuera; guardar recarga y deja el estado guardado | VM `review`/`confirmSave` | unit | PASS |
| 5 | El aviso distingue 0, 1 y N reservas fuera y dice que no se cancelan | Editor | unit | PASS |
| 6 | Estados de carga, error con Reintentar, guardado y "Hacer otro cambio" | Editor | unit | PASS |
| 7 | Historial con "Cuenta eliminada" cuando no hay autor | Editor | unit | PASS |
| 8 | La pestaña solo aparece para administradores | TrainerDashboard | unit | PASS |
| 9 | Un administrador cierra un lunes desde la app y el calendario del cliente lo bloquea desde esa fecha | `e2e-supabase/horario-atencion.spec.ts` | E2E | CI |

## Validación completa

- `npx vitest run`: 68 archivos, 1429/1429.
- `npx tsc --noEmit -p .`: sin errores.
- `npm run validate`: 0 errores, 8 avisos previos.
- `scripts/test-db.sh`: 10/10 PASS.

## Known gaps

- La grilla del entrenador usa el horario de hoy (documentado en `docs/horario-atencion.md`).
- No se puede leer producción desde aquí: tras el despliegue, el log de "Supabase Migrate" dice si ricardo@nivel.gym
  existía y quedó como administrador.

## Corrección: domingo habilitado cuando el horario llega tarde (pedido el 2026-12-13)

El E2E "el cliente no puede elegir un domingo en el calendario" falló en los PR #270 y #271 (04:13 UTC) con el mismo
código que pasó en #269 y #272. El log de CI mostró el domingo 13 con `aria-disabled="false"` y la clase `normal-day`
(el navegador corre en hora de Lima, así que no era "hoy"): no era un desfase de zona horaria.

Causa: `BookingView` y `RescheduleDialog` pasaban `(date) => vm.isDateOpen(date)`. El horario se lee dentro de
react-datepicker, fuera del dibujo observado por MobX, así que la vista no se volvía a dibujar cuando llegaba el horario.
Si los entrenadores llegaban antes que el horario, el calendario quedaba con todos los días habilitados.

| Paso | Comando | Resultado |
|---|---|---|
| RED | `npx vitest run tests/unit/components/CalendarBusinessHoursRefresh.test.tsx` | 2 fallan: tras llegar el horario, el domingo sigue con `aria-disabled="false"` (reservar y reprogramar) |
| GREEN | mismo comando, más `tests/unit/core/view-models tests/unit/components tests/integration` | 29 archivos, 559/559 |

Arreglo: `openDateFilter(schedule)` en `businessHours.ts`; los view models exponen `dateFilter` (computado, cambia con
el horario) y las dos vistas lo leen al dibujar. Garantía: el calendario bloquea los días cerrados aunque el horario
llegue después del primer dibujo.
