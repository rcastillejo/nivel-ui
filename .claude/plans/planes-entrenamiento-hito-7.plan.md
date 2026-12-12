# Plan: Plan en la pantalla del cliente

**Source PRD**: `.claude/prds/planes-entrenamiento.prd.md`
**Selected Milestone**: 7. Plan en la pantalla del cliente
**Complexity**: Small

## Summary
En las pantallas que ve el cliente, "Programa" pasa a llamarse "Plan" y se quita el recuadro de sesiones recomendadas ("Se necesitan al menos 12 sesiones..." / "¡Ya ves resultados!"). Solo cambia texto y se quita un bloque; no hay cambios de datos, reglas ni pantallas del entrenador (fuera del hito según el PRD, que nombra al cliente como usuario secundario).

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `src/components/ClientProgramView.tsx:31` | Los textos nuevos ya dicen "plan" ("Tu plan venció", "Pendiente de inicio: tu plan empieza…"); el resto del componente se alinea a ese vocabulario |
| Naming | `src/components/TimeSelectionView.tsx:31` | Resumen de sesiones al reservar con etiqueta en negrita seguida de dos puntos |
| Errors | `src/core/view-models/ProgramViewModel.ts:141` | Mensaje de error de respaldo en español al cargar el plan del cliente; se muestra si la carga falla |
| Tests | `tests/unit/components/client/ClientProgramView.test.tsx:50` | `describe` por hito con `mockProgramVM` y aserciones por `getByText`/`getByTestId`; los textos visibles se prueban literalmente |
| Tests | `tests/unit/components/TimeSelectionView.test.tsx:174` | Aserción del encabezado del resumen de sesiones por texto exacto |

## Files to Change
| File | Action | Why |
|---|---|---|
| `src/components/ClientProgramView.tsx` | UPDATE | "Mi Programa" → "Mi Plan", "renovar el programa" → "renovar el plan", "¡Programa completado!" → "¡Plan completado!"; quitar el recuadro de sesiones recomendadas y la constante `MINIMUM_SESSIONS_FOR_RESULTS` |
| `src/components/TimeSelectionView.tsx` | UPDATE | "Mi Programa:" → "Mi Plan:", "última sesión del programa" → "última sesión del plan" (lo ve el cliente al reservar y al reprogramar) |
| `src/core/view-models/ProgramViewModel.ts` | UPDATE | Mensaje de respaldo al cargar el plan del cliente: "Error cargando programa activo" → "Error cargando tu plan" |
| `tests/unit/components/client/ClientProgramView.test.tsx` | UPDATE | Nuevo `describe` del hito 7: encabezado "Mi Plan", sin "Programa" en la pantalla, sin recuadro de sesiones recomendadas; actualizar la aserción existente de "Mi Programa" |
| `tests/unit/components/TimeSelectionView.test.tsx` | UPDATE | Aserciones a "Mi Plan:" y texto de última sesión |
| `tests/unit/components/client/RescheduleDialog.test.tsx` | UPDATE | Aserción negativa a "Mi Plan:" |
| `tests/unit/core/view-models/ProgramViewModel.test.ts` | UPDATE | Mensaje de respaldo al fallar la carga del plan del cliente |

## Tasks
### Task 1: Pantalla "Mi Plan" sin sesiones recomendadas
- **Action**: Pruebas primero en `ClientProgramView.test.tsx` (encabezado "Mi Plan"; ningún texto "Programa" en la tarjeta con plan vigente, con pocas sesiones ni con plan completado; sin "Sesiones recomendadas" ni "Ya ves resultados" aunque haya 12 o más sesiones usadas). Luego cambiar los textos y quitar el recuadro y la constante.
- **Mirror**: Vocabulario "plan" de los avisos de los hitos 2 a 4 en el mismo componente.
- **Validate**: `npx vitest run tests/unit/components/client/ClientProgramView.test.tsx`

### Task 2: "Mi Plan" al reservar y reprogramar
- **Action**: Actualizar primero las aserciones de `TimeSelectionView.test.tsx` y `RescheduleDialog.test.tsx` (incluida la de última sesión); luego cambiar los textos de `TimeSelectionView`.
- **Mirror**: Etiqueta en negrita con dos puntos ya existente.
- **Validate**: `npx vitest run tests/unit/components/TimeSelectionView.test.tsx tests/unit/components/client/RescheduleDialog.test.tsx`

### Task 3: Mensaje de error del plan del cliente
- **Action**: Prueba primero en `ProgramViewModel.test.ts`: si `loadActiveProgram` falla sin `Error`, el mensaje es "Error cargando tu plan". Luego cambiar el respaldo.
- **Mirror**: Respaldos en español del mismo view model.
- **Validate**: `npx vitest run tests/unit/core/view-models/ProgramViewModel.test.ts`

## Validation
```bash
npx vitest run
npx tsc --noEmit
npx eslint src tests
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| Queda "Programa" en otro texto que ve el cliente | Low | Búsqueda de "rograma" en componentes del cliente y prueba que recorre la tarjeta completa |
| El entrenador sigue viendo "Programa" en su pantalla | Medium | Fuera del hito 7 según el PRD; se anota para decidirlo con el cliente |
| Mensajes de error del servidor con "programa" (plan no encontrado o vencido) | Low | No se tocan: los ve el cliente solo en casos raros y cambiarlos toca la función de reservas; se anota |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
