# TDD: Ambientes staging y producción — hito 2

**Plan fuente**: `.claude/plans/ambientes-staging-produccion-hito-2.plan.md`
**PRD**: `.claude/prds/ambientes-staging-produccion.prd.md` (hito 2: Guía de migración y decisión registrada)

## Recorridos

- Como dueño del repo, quiero una guía en orden (antes de empezar → cuenta de Nivel → staging → flujo → mover
  producción) con verificación en cada paso, para crear la cuenta y activar staging sin romper producción.
- Como quien mantiene el repo, quiero que la guía no se desalinee del workflow de staging: todo secreto o
  variable que el workflow usa debe estar documentado.
- Como lector futuro, quiero la decisión registrada en un ADR enlazado desde el índice y desde DEVELOPMENT.md.

## Tareas

| Tarea | Resumen | Validación | Resultado |
|---|---|---|---|
| 1. Prueba de sincronía | `tests/unit/ci/ambientesGuide.test.ts` compara secretos/variables del workflow con la guía, orden de secciones, aviso de `seed.sql`, texto del banner, ADR e índice, enlace en DEVELOPMENT.md | `npx vitest --run tests/unit/ci/ambientesGuide.test.ts` | RED: 7 failed (7) |
| 2. Guía | `docs/ambientes.md` con secciones 0–4 y verificación por paso | misma prueba | GREEN parcial |
| 3. ADR-003 y DEVELOPMENT.md | ADR con la plantilla, fila en el índice, sección "Ambientes" | `npx vitest --run tests/unit/ci` | GREEN: 28 passed (28) |

## Especificación

| # | Qué se garantiza | Prueba | Tipo | Resultado |
|---|---|---|---|---|
| 1 | Cada `secrets.*` y `vars.*` de `supabase-staging.yml` aparece en la guía | `ambientesGuide.test.ts` | unit | PASS |
| 2 | La guía tiene las secciones 0 a 4 en orden | `ambientesGuide.test.ts` | unit | PASS |
| 3 | La guía cita el banner de "Supabase no está configurado" para verificar | `ambientesGuide.test.ts` | unit | PASS |
| 4 | La guía advierte sobre `seed.sql` y no indica `--include-seed` | `ambientesGuide.test.ts` | unit | PASS |
| 5 | ADR-003 existe y está en el índice | `ambientesGuide.test.ts` | unit | PASS |
| 6 | DEVELOPMENT.md enlaza `docs/ambientes.md` | `ambientesGuide.test.ts` | unit | PASS |

## Validación completa

`npm run validate`: 50 archivos, 1073 pruebas pasan; typecheck limpio; lint 0 errores (8 avisos previos).

## Notas

- El punto de control RED no se guardó como commit aparte: el hook pre-commit rechaza pruebas fallidas y no se
  omitió. La evidencia RED queda en esta tabla.
- Solo documentación y pruebas: no se tocan rutas que disparan despliegues a producción.
