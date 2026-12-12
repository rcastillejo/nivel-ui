# TDD: Planes de entrenamiento, hito 1, PR C (registro por catálogo y vistas)

**Plan fuente**: `.claude/plans/planes-entrenamiento-hito-1.plan.md` (Tasks 5 y 6)
**PRD**: `.claude/prds/planes-entrenamiento.prd.md`
**Rama**: `feat/planes-hito1-ui` (desde `main` 543dcbf, con PR A y PR B integrados)

## User journeys

- Como entrenador, quiero registrar un plan eligiendo Mensual, Bimestral, Trimestral u Otro y 8, 12, 16 u Otro
  sesiones, sin escribir fechas, para no calcular inicio y fin a mano.
- Como entrenador, quiero que un cliente no pueda tener dos planes en curso (pendiente, vigente o congelado),
  para que termine el plan actual antes de cambiar.
- Como entrenador, quiero ver los planes pendientes entre los planes en curso y saber cuándo vencería un plan si
  empezara hoy.
- Como cliente, quiero ver si mi plan está pendiente de inicio o hasta cuándo dura.

## Task report

### Task 5: registro por catálogo (Model, ViewModel, formulario)
- Resumen: `ProgramModel.createProgram` recibe tipo de plan y sesiones, crea el plan `pending` sin fechas con los
  datos de `PLAN_CATALOG` (meses y días de congelamiento) o los días de "Otro", nombre sugerido si no se escribe y
  descripción opcional. Rechaza registrar si el cliente ya tiene un plan pending, active o frozen.
  `computeEndDate` usa `programEndDate`, la misma regla que la base de datos.
- RED: `npx vitest run` → `Tests  56 failed | 717 passed (773)` en 7 archivos, todos por la implementación que
  faltaba (detalle en la lista de fallos guardada al validar RED).
- GREEN: `npx vitest run` → `Test Files  42 passed (42)`, `Tests  773 passed (773)`.

### Task 6: vistas y E2E
- Resumen: `ProgramListView` agrupa pending/active/frozen en "Planes en curso" y solo ofrece Renovar en planes
  vigentes. `ClientProgramView` muestra "Pendiente de inicio" o "Vigente hasta el …". El E2E
  `e2e/trainer-programs-flow.spec.ts` se adaptó al formulario por catálogo. `DEVELOPMENT.md` documenta el orden
  de despliegue migración → función → pantalla.
- Validación: `npx tsc --noEmit` OK; `npm run lint` → 0 errores, 7 advertencias (las mismas que en `main`);
  `npm run build` OK; `npm run build:functions` OK.

## Test specification

| # | Qué se garantiza | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 1 | Un plan mensual nace pendiente, sin fechas, con 1 mes y 7 días de congelamiento | `ProgramModel.test.ts` › registra un plan mensual pendiente | unit | PASS |
| 2 | Bimestral 2 meses/10 días, trimestral 3 meses/14 días | `ProgramModel.test.ts` › bimestral… trimestral | unit | PASS |
| 3 | "Otro" guarda sus días, sin meses ni congelamiento, y se rechaza sin días | `ProgramModel.test.ts` › "Otro"… | unit | PASS |
| 4 | Sin nombre usa "Mensual · 12 sesiones"; nombre y descripción se recortan | `ProgramModel.test.ts` › sin nombre… / respeta el nombre | unit | PASS |
| 5 | Se rechaza un segundo plan si hay uno pending, active o frozen; se permite si los anteriores vencieron | `ProgramModel.test.ts` › rechaza si… (it.each) / permite registrar | unit | PASS |
| 6 | El aviso nombra al cliente y dice "ya tiene un plan en curso" | `ProgramModel.test.ts` › el aviso nombra al cliente | unit | PASS |
| 7 | La vista previa del fin coincide con Postgres (31 ene → 27 feb) | `ProgramModel.test.ts` › computeEndDate | unit | PASS |
| 8 | El plan en curso del cliente es active, si no frozen, si no pending | `ProgramModel.test.ts` › getCurrentProgram | unit | PASS |
| 9 | El ViewModel arma el plan desde los desplegables y bloquea el envío sin datos | `ProgramViewModel.test.ts` | unit | PASS |
| 10 | El formulario no pide fechas, ofrece el catálogo sin dúo y muestra la vista previa | `CreateProgramForm.test.tsx` › registro por catálogo | unit | PASS |
| 11 | Un plan pendiente aparece en "Planes en curso" y los vencidos en el historial | `ProgramListView.test.tsx` › planes en curso | unit | PASS |
| 12 | El cliente ve "Pendiente de inicio" o "Vigente hasta el …" | `ClientProgramView.test.tsx` | unit | PASS |
| 13 | Un plan registrado por el ViewModel se persiste pendiente | `ProgramFlow.integration.test.ts` | integration | PASS |
| 14 | Un plan registrado por catálogo queda pendiente y la primera reserva lo activa | `ProgramPlanBooking.integration.test.ts` | integration | PASS |

## Coverage and known gaps

- No hay herramienta de cobertura instalada en el repo; no se midió el porcentaje.
- El E2E de Playwright se actualizó pero no se ejecutó: las descargas de navegador están deshabilitadas en este
  entorno. Tampoco corre en CI.
- El flujo "el cliente reserva y el plan pasa a vigente con fechas" queda cubierto en integración (fila 14), no en
  E2E, porque exige dos sesiones (entrenador y cliente) que este spec no maneja.
- Las pruebas E2E de Renovar ya se saltaban si no había un programa activo; ahora un plan recién registrado queda
  pendiente, así que dependen de un plan vigente en los datos.
- El formulario aún permite marcar varios clientes. El plan dúo es el hito 5; no se cambió aquí.

## Merge evidence

RED 56 fallidas / 717 pasadas → GREEN 773/773, tsc, lint sin errores nuevos, build y build:functions OK.
