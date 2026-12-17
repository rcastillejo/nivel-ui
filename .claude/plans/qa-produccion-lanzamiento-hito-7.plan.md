# Plan: QA producción — Hito 7, Documentación de lanzamiento

**Source PRD**: `.claude/prds/qa-produccion-lanzamiento.prd.md`
**Selected Milestone**: 7 — Documentación de lanzamiento
**Complexity**: Small (solo documentación, sin migraciones ni código de producción)

## Summary
Documentar tres cosas que hoy solo viven en la cabeza del equipo: el correo de acceso propio (límite de ~2 correos/hora del SMTP de Supabase → `429 over_email_send_rate_limit`), el alta manual de entrenadores (decisión del usuario: "Documentar el paso manual") y la conciliación de `docs/ambientes.md` con `supabase/config.toml`.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Docs operativas | `docs/avisos-push.md`, `docs/seguridad-rpc.md` | Español, secciones numeradas, pasos con comandos y verificación |
| Alta de entrenador | `scripts/staging-entrenador.sh` | Inserta `trainers` y pone `user_profiles.role = 'trainer'`, idempotente |
| Rol | `supabase/migrations/20261228000000_user_profiles_role_guard.sql` | El rol no se puede cambiar con sesión de cliente; solo service_role / SQL editor |

## Files to Change
| File | Action | Why |
|---|---|---|
| `docs/alta-entrenadores.md` | CREATE | Procedimiento manual paso a paso con SQL de verificación |
| `docs/correo-acceso.md` | CREATE | SMTP propio, remitente, plantillas en español, límites de envío |
| `docs/ambientes.md` | UPDATE | Concordar con `config.toml` y enlazar los dos documentos nuevos |
| `.claude/prds/qa-produccion-lanzamiento.prd.md` | UPDATE | M6 y M7 `complete` |

## Tasks
### Task 1: Alta de entrenadores
- **Action**: documentar que la persona entra una vez (queda como cliente), luego un admin inserta `trainers` y sube el rol; incluir verificación y cómo desactivar.
- **Validate**: el SQL coincide con `scripts/staging-entrenador.sh`.

### Task 2: Correo de acceso
- **Action**: SMTP propio, remitente, plantillas, límites; qué hace la app ante el 429.
- **Validate**: revisión contra `config.toml` (`[auth.email]`, `[local_smtp]`).

### Task 3: Conciliar `ambientes.md`
- **Action**: aclarar que producción no se configura desde el repo y enlazar los documentos.

## Validation
```bash
npm run typecheck && npm run lint && npx vitest run
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| Documentar ajustes del panel que cambian de nombre | Media | Describir el objetivo y la ruta del menú, sin capturas |

## Acceptance
- [ ] Documentos creados y enlazados
- [ ] `ambientes.md` concuerda con `config.toml`
- [ ] Validación pasa
