# Plan: Guía de migración y decisión registrada

**Source PRD**: .claude/prds/ambientes-staging-produccion.prd.md
**Selected Milestone**: 2 — Guía de migración y decisión registrada
**Complexity**: Small

## Summary
Escribir en el repo la guía que Ricardo sigue para crear la cuenta de Supabase de Nivel, activar staging (hito 3) y, si se puede, mover producción (hito 4), con una verificación en cada paso. Registrar la estrategia de ambientes como ADR-003 y reflejar en `DEVELOPMENT.md` el nuevo orden: rama → staging → `main` → producción. Una prueba mantiene la guía sincronizada con los secretos y variables que usa el workflow de staging.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `docs/adr/ADR-002-produccion-mvp-deployment.md` | ADR `ADR-NNN-titulo-kebab.md`, en español, entrada en el índice de `docs/adr/README.md` |
| Errors | `DEVELOPMENT.md:131` | Pasos en orden obligatorio, numerados, con el porqué al lado |
| Data access | `DEVELOPMENT.md:157` | Comandos `supabase secrets set ... --project-ref <ref>` en bloques de código |
| Tests | `tests/unit/ci/stagingWorkflow.test.ts` | Pruebas de texto con `readFileSync` en entorno node |
| Logging | — | No aplica (solo documentación) |

## Files to Change
| File | Action | Why |
|---|---|---|
| `docs/ambientes.md` | CREATE | Guía paso a paso: antes de empezar, cuenta de Nivel, staging, flujo de trabajo, producción |
| `docs/adr/ADR-003-ambientes-staging-produccion.md` | CREATE | Decisión de ambientes, modelo de promoción y ubicación de proyectos |
| `docs/adr/README.md` | UPDATE | Índice con ADR-003 |
| `DEVELOPMENT.md` | UPDATE | Sección "Ambientes" que remite a la guía y fija el orden migración → función → pantalla también en staging |
| `tests/unit/ci/ambientesGuide.test.ts` | CREATE | Cada secreto y variable del workflow de staging aparece en la guía; ADR-003 está en el índice |

No se tocan `package.json`, `package-lock.json`, `supabase/**`, `src/**` ni `scripts/build-edge-functions.mjs`.

## Tasks
### Task 1: Prueba de sincronía (TDD)
- **Action**: Prueba que extrae `secrets.*` y `vars.*` de `supabase-staging.yml` y exige que cada nombre aparezca en `docs/ambientes.md`; que la guía nombre las fases y la verificación del banner de datos locales; que `docs/adr/README.md` enlace ADR-003.
- **Mirror**: `tests/unit/ci/stagingWorkflow.test.ts`.
- **Validate**: `npx vitest --run tests/unit/ci/ambientesGuide.test.ts`

### Task 2: Guía de ambientes
- **Action**: Escribir `docs/ambientes.md` con fases: 0 antes de empezar (solo lectura: variables de Vercel, dónde viven los secretos de GitHub, respaldo, comparar esquema con migraciones), 1 cuenta de Nivel, 2 activar staging (proyecto, Auth, secretos de la función, GitHub, rama, usuarios de prueba, previews de Vercel), 3 flujo de trabajo (promoción, arreglo urgente, staging pausado), 4 mover producción (condiciones, transferencia, verificación, token de CI). Sin valores de credenciales.
- **Mirror**: estilo de `DEVELOPMENT.md`.
- **Validate**: misma prueba.

### Task 3: ADR-003 y DEVELOPMENT.md
- **Action**: ADR con plantilla; índice; sección corta en `DEVELOPMENT.md`.
- **Mirror**: `docs/adr/TEMPLATE.adr.md`.
- **Validate**: `npm run validate`

## Validation
```bash
npm run validate
git diff --name-only origin/main -- supabase src scripts/build-edge-functions.mjs package.json package-lock.json  # debe salir vacío
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| La guía queda desfasada del workflow | Media | Prueba de sincronía de nombres |
| Un paso de la guía no funciona igual en el panel real (Vercel Marketplace) | Media | Cada fase tiene un punto de verificación y una salida "detenerse aquí" |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
