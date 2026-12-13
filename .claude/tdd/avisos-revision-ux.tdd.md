# TDD: revisión de interfaz del botón de avisos

**Origen**: revisión final de UX del PRD `.claude/prds/avisos-reservas.prd.md` (ecc:frontend-design-direction).
**Prueba**: `e2e-supabase/avisos-ux.spec.ts` (Playwright contra Supabase local, 390x844 y 1440x900).

## Recorridos
- Como cliente o entrenador, veo y activo los avisos desde la cabecera sin que los demás botones se muevan.
- Como cliente con iPhone sin instalar, veo cómo agregar Nivel a inicio.
- Si el permiso está bloqueado o el navegador no tiene avisos, entiendo por qué no hay botón.

## Ciclo
| Paso | Commit | Resultado |
|---|---|---|
| RED 1 | 81745f9 | 2 problemas: en el teléfono el botón saltaba a la derecha (x=255 y x=224) con el error y la ayuda de iPhone |
| GREEN 1 | e7dc84a | `items-start sm:items-end`; 26 pruebas pasan |
| RED 2 | 4ef8104 | 12 problemas: Cerrar sesión bajaba de fila con error, ayuda, bloqueado y sin soporte, y en el entrenador apagado en computadora |
| GREEN 2 | 0fb4fa9 | La ayuda, el error y el estado ocupan su fila al final (`basis-full order-last`); el correo ocupa la primera fila; 26 pruebas pasan |

## Garantías
| # | Garantía | Prueba | Resultado |
|---|---|---|---|
| 1 | El botón se alcanza con Tab y muestra foco | avisos-ux.spec.ts (apagado) | PASS |
| 2 | Activado muestra "Avisos activados" y aria-pressed true | avisos-ux.spec.ts (on) | PASS |
| 3 | El error se anuncia (role=alert) y el botón sigue habilitado | avisos-ux.spec.ts (error) | PASS |
| 4 | Ayuda de iPhone, bloqueado y sin soporte se muestran con su texto | avisos-ux.spec.ts | PASS |
| 5 | Sin desplazamiento lateral, nada cortado, botón de 24px o más | avisos-ux.spec.ts | PASS |
| 6 | Cerrar sesión en la fila del botón; el texto va debajo de los botones | avisos-ux.spec.ts | PASS |

## Huecos
- Capturas de CI con un celular simulado (permiso y suscripción falsos); no se probó en un iPhone ni un Android reales.
- Sin lector de pantalla.
- Prueba unitaria del componente sin cambios: `npm run validate` pasa (1602 pruebas).
