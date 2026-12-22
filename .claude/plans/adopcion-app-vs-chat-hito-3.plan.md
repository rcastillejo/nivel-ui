# Plan: Primer acceso sin fricción

**Source PRD**: `.claude/prds/adopcion-app-vs-chat.prd.md`
**Selected Milestone**: 3 — Primer acceso sin fricción ("Un cliente nuevo entra y reserva su primera sesión sin pedir ayuda, sin fallos de envío de correo")
**Complexity**: Small

## Summary
Hoy un cliente nuevo solo puede crear su cuenta con «Continuar con Google» (la app no tiene registro por correo), pero la pantalla de acceso pone primero el formulario de correo y contraseña, no dice que Google es el camino para la primera vez, y muestra los errores de Supabase en inglés ("Invalid login credentials"). Este hito pone Google como camino principal con una indicación para la primera vez, traduce los errores de acceso al español (incluido el límite de envío de correo `over_email_send_rate_limit`), aclara el error de vuelta desde Google y prueba de punta a punta que un cliente nuevo entra y hace su primera reserva sin ayuda. El SMTP propio de producción sigue siendo un paso del panel de Supabase (`docs/correo-acceso.md`), fuera del repo.

## Patterns to Mirror
| Category | Source | Pattern |
|---|---|---|
| Naming | `src/core/services/SupabaseAuthService.ts:8` | Servicio implementa `IAuthService`; métodos `signIn`, `signInWithGoogle` con tipos de retorno explícitos |
| Errors | `src/core/types/errors.ts:5` | `AuthenticationError extends Error` con mensaje en español; `AuthModel` (`src/core/models/AuthModel.ts:17`) no reenvuelve un `AuthenticationError` |
| Errors (VM) | `src/core/view-models/AuthViewModel.ts:50` | El ViewModel guarda `error` como texto para mostrar; el componente solo lo muestra (`login-error`) |
| Data access | `src/core/services/SupabaseAuthService.ts:9` | `const { data, error } = await this.client.auth...; if (error) throw ...` |
| Tests (unit) | `tests/unit/core/models/AuthModel.test.ts:80` | Vitest, `describe` por método, mocks de `IAuthService` con `vi.fn()` |
| Tests (e2e) | `e2e-supabase/guia-cliente.spec.ts:11` | Playwright contra Supabase local, `createTestAccount`/`deleteTestAccount`, `signIn`, reserva con `bookGymSlot` de `support/booking.ts:54` |
| Logging | — | El acceso no registra logs propios (solo `console.error` en `onAuthStateChange`); no se agregan |

## Files to Change
| File | Action | Why |
|---|---|---|
| `src/core/services/authErrorMessages.ts` | CREATE | Traduce un error de Supabase Auth (código/estado) a `AuthenticationError` con mensaje en español |
| `src/core/services/SupabaseAuthService.ts` | UPDATE | Usar la traducción en `signIn`, `signInWithGoogle` y `signOut` |
| `src/app/login/page.tsx` | UPDATE | Google primero con indicación «¿Primera vez? Entra con tu cuenta de Google…»; correo y contraseña debajo |
| `src/app/auth/callback/page.tsx` | UPDATE | Mensaje claro en español cuando falla la vuelta desde Google |
| `tests/unit/core/services/authErrorMessages.test.ts` | CREATE | Casos de traducción por código y estado |
| `tests/unit/core/services/SupabaseAuthService.test.ts` | UPDATE | `signIn` con credenciales inválidas lanza el mensaje en español |
| `tests/unit/app/LoginPage.test.tsx` (o la ubicación existente de pruebas de páginas) | CREATE | Orden: Google antes que el formulario; indicación de primera vez visible |
| `e2e-supabase/primer-acceso.spec.ts` | CREATE | Cliente nuevo: ve el camino de primera vez, error en español con clave errada, primera reserva sin ayuda |
| `docs/adopcion-piloto.md` | UPDATE | Lista previa al lanzamiento: primer acceso con Google y SMTP propio (`docs/correo-acceso.md`) |

## Tasks
### Task 1: Traducir errores de acceso
- **Action**: `toAuthenticationError(error)` que lea `code`/`status` de Supabase: `invalid_credentials` → «El correo o la contraseña no son correctos»; `email_not_confirmed` → «Confirma tu correo antes de entrar»; `over_email_send_rate_limit` → «No pudimos enviar el correo de acceso en este momento. Entra con Google o inténtalo más tarde»; `over_request_rate_limit` / 429 → «Demasiados intentos. Espera un momento y vuelve a intentarlo»; error de red (`AuthRetryableFetchError` / sin estado) → «No hay conexión. Revisa tu internet y vuelve a intentarlo»; otro → «No pudimos iniciar sesión. Inténtalo de nuevo».
- **Mirror**: `AuthenticationError` de `errors.ts:5`; `AuthModel` no reenvuelve.
- **Validate**: `npx vitest run tests/unit/core/services`

### Task 2: Google como camino principal en el acceso
- **Action**: botón `login-google` arriba con texto de apoyo `login-first-time`; separador «o con tu correo y contraseña»; formulario debajo. Mantener `data-testid` existentes.
- **Mirror**: estilos de `buttonStyles.ts`; componente `observer` actual.
- **Validate**: `npx vitest run tests/unit/app` y `e2e-supabase/login.spec.ts` sigue verde.

### Task 3: Error claro al volver de Google
- **Action**: `callback-error` dice «No pudimos entrar con Google. Te llevamos al inicio para intentarlo de nuevo.»
- **Mirror**: estructura actual de `auth/callback/page.tsx`.
- **Validate**: typecheck y lint.

### Task 4: Prueba de punta a punta del primer acceso
- **Action**: `primer-acceso.spec.ts`: la pantalla de acceso muestra Google antes que el formulario y la indicación de primera vez; una contraseña errada muestra el mensaje en español; un cliente recién creado entra y reserva su primera sesión con `bookGymSlot` y la ve en Mis citas.
- **Mirror**: `guia-cliente.spec.ts`, `reserva-habitual.spec.ts`.
- **Validate**: CI «E2E (Supabase local)».

### Task 5: Guía del piloto
- **Action**: sección «Primer acceso de los clientes piloto»: entrar con Google; antes de invitar a más de dos personas por hora, confirmar el SMTP propio según `docs/correo-acceso.md`.
- **Validate**: revisión del documento.

## Validation
```bash
npm run validate
npm run build:functions
TEST_DATABASE_URL=postgresql://postgres@localhost:5433/postgres bash scripts/test-db.sh
# E2E en CI: workflow "E2E (Supabase local)"
```

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| El SMTP propio no se configura antes del lanzamiento y vuelven los 429 | Media | Google como camino principal (no envía correo); mensaje claro si ocurre; paso del panel documentado para Ricardo |
| Un cliente sin cuenta de Google no puede entrar | Baja | Pregunta abierta del PRD (perfil real); el entrenador puede crear cuenta con correo y contraseña |
| No se puede probar el inicio con Google en CI | Alta | Prueba unitaria del orden y del texto; e2e con cuenta por contraseña para la primera reserva |
| Supabase cambia códigos de error | Baja | Caída a mensaje genérico en español |

## Acceptance
- [ ] All tasks complete
- [ ] Validation passes
- [ ] Patterns mirrored, not reinvented
