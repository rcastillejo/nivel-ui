# TDD: Guía de primeros pasos — hito 3 (ayuda en pantallas vacías)

**Source plan**: `.claude/plans/guia-primeros-pasos-hito-3.plan.md`
**PR**: #288 (rama `feat/guia-primeros-pasos-hito-3`)

## User journeys
- Como cliente sin plan, quiero que Mi Plan me diga qué hacer, para no quedarme sin saber por qué no veo nada.
- Como cliente (al reservar o mover una cita), quiero saber por qué un día no tiene horas, para elegir otro día.
- Como entrenador, quiero saber por qué no veo clientes al registrar un plan, para pedirles que entren una vez.

## Task report
| Task | Resumen | Validación | Evidencia |
|---|---|---|---|
| 1 Cliente sin plan | Tarjeta `client-program-none` tras cargar sin error | CI Validate | RED: falló "sin plan en curso ni vencido, tras cargar, explica cómo conseguir el plan". GREEN: pasa, junto con "mientras carga" y "si la carga falla" |
| 2 Día sin horas | `no-slots-message` con `role="status"`; prop `isLoadingSlots` en reservar y mover cita | CI Validate | RED: fallaron "explica por qué no hay horas…" y "sin entrenadores también lo explica". GREEN: pasan |
| 3 Lista de clientes vacía | `clients-empty` explica que el cliente debe entrar una vez | CI Validate | RED: falló "explica que el cliente aparece después de entrar una vez con su correo". GREEN: pasa |
| 4 E2E | `guia-cliente.spec.ts` comprueba la tarjeta sin plan | CI E2E (Supabase local) | GREEN: `24 passed (53.6s)` |

RED (commit `test:` de la rama, Validate): `Test Files 3 failed | 92 passed (95)`, `Tests 4 failed | 1697 passed (1701)`.
GREEN (commit `c2e1d9f`): Validate `Test Files 95 passed (95)`, `Tests 1701 passed (1701)`, lint `0 errors, 8 warnings` (advertencias previas), build correcto; E2E `24 passed (53.6s)`.

## Test specification
| # | Qué se garantiza | Prueba | Tipo |
|---|---|---|---|
| 1 | Un cliente sin plan ve "Aún no tienes un plan" con qué hacer, en `#mi-plan` | `ClientProgramView.test.tsx`, `guia-cliente.spec.ts` | unit, E2E |
| 2 | Mientras el plan carga, o si la carga falla, no se dice que no hay plan | `ClientProgramView.test.tsx` | unit |
| 3 | Un día sin horas explica la razón y pide otro día; también sin entrenadores | `TimeSelectionView.test.tsx` | unit |
| 4 | No aparece mientras cargan las horas ni si algún entrenador tiene horas | `TimeSelectionView.test.tsx` | unit |
| 5 | La lista de clientes vacía explica que el cliente debe entrar una vez | `CreateProgramForm.test.tsx` | unit |

## Coverage and known gaps
- Cobertura no medida (pruebas solo en CI).
- El mensaje de día sin horas en "mover cita" se cubre por la prueba del componente compartido, no por un E2E propio.
- No probado en un navegador real fuera de CI ni con lector de pantalla.
