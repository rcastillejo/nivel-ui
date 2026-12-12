# TDD: planes de entrenamiento, hito 3, PR C (pantallas)

**Plan**: `.claude/plans/planes-entrenamiento-hito-3.plan.md` (Task 3)
**PRD**: `.claude/prds/planes-entrenamiento.prd.md`, hito 3

## Recorridos
- Como entrenador, registro el siguiente plan de un cliente eligiendo tipo, sesiones y días (si es "Otro") con los mismos desplegables del formulario de alta, y sé que empieza cuando termine el actual.
- Como entrenador, veo cuál plan pendiente es el siguiente de un cliente y no se me ofrece registrar otro.
- Como entrenador, termino un plan vigente o congelado; antes de confirmar sé cuántas citas futuras tiene y que se mantienen.
- Como cliente, veo mi siguiente plan bajo el plan actual.

## Reporte por tarea
**Task 3 – pantallas**
- Resumen: `RenewProgramModal` pasa a "Registrar siguiente plan" con los desplegables del catálogo; `ProgramListView` muestra "Registrar siguiente plan" y "Terminar plan" en planes vigentes o congelados, la etiqueta "Siguiente" y una confirmación con el número de citas futuras; `ClientProgramView` muestra "Siguiente plan: {nombre}".
- RED: `npx vitest run tests/unit/components` → 14 fallidas de 114 (7 en `ProgramListView`, 6 en `RenewProgramModal`, 1 en `ClientProgramView`), todas por la conducta que faltaba (botón y etiqueta inexistentes, título y desplegables del modal, línea del siguiente plan).
- GREEN: `npx vitest run tests/unit/components` → 114/114. Se agregó luego la prueba del texto en singular ("1 cita futura") y su implementación.
- Validación completa: `npx vitest run` → 872/872; `npx tsc --noEmit` sin errores; `npx eslint src tests` 0 errores (7 avisos que ya existían).

## Garantías
| # | Qué se garantiza | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 1 | El modal se llama "Registrar siguiente plan" y dice que empieza cuando termine el actual | `RenewProgramModal.test.tsx` | unit | PASS |
| 2 | Propone el tipo y las sesiones del plan actual, con "Otro" si no está en el catálogo | `RenewProgramModal.test.tsx` | unit | PASS |
| 3 | Envía tipo, sesiones y días elegidos; con "Otro" no deja registrar sin días | `RenewProgramModal.test.tsx` | unit | PASS |
| 4 | Si falla, muestra el aviso y no cierra | `RenewProgramModal.test.tsx` | unit | PASS |
| 5 | Vigente o congelado: "Registrar siguiente plan" (si no hay uno) y "Terminar plan"; pendiente: ninguno | `ProgramListView.test.tsx: hito 3` | unit | PASS |
| 6 | Un pendiente de un cliente con plan en curso lleva "Siguiente" | `ProgramListView.test.tsx: hito 3` | unit | PASS |
| 7 | La confirmación dice cuántas citas futuras hay (plural y singular) y nada si no hay | `ProgramListView.test.tsx: hito 3` | unit | PASS |
| 8 | Confirmar termina el plan y recarga; cancelar no hace nada | `ProgramListView.test.tsx: hito 3` | unit | PASS |
| 9 | El cliente ve "Siguiente plan: {nombre}" solo si existe | `ClientProgramView.test.tsx: hito 3` | unit | PASS |

## Cobertura y huecos
- Recorrido del entrenador no probado en navegador (las descargas de navegadores de Playwright están desactivadas en este entorno).
- Supuesto del plan pendiente de validar con el cliente: las citas futuras de un plan terminado se mantienen.

## Evidencia para el squash
RED y GREEN arriba, con los comandos y resultados reales.
