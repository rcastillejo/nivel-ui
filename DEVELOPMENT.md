# Development Guide

## CI/CD Local Validation

Este proyecto incluye scripts y configuraciones para ejecutar las mismas validaciones del CI pipeline localmente antes de hacer commits.

### Scripts Disponibles

#### Validaciones Básicas
```bash
npm run validate          # Ejecuta tests, typecheck y lint
npm run validate:full     # Ejecuta validate + build en producción
npm run typecheck         # Solo verificación de TypeScript
```

#### Verificaciones Individuales
```bash
npm run test:run          # Ejecuta todos los tests una vez
npm run lint              # Ejecuta ESLint
npm run build             # Construye el proyecto en modo producción
```

### Git Hooks Automáticos

El proyecto está configurado con **Husky** para ejecutar validaciones automáticamente:

#### Pre-commit Hook
```bash
# Se ejecuta automáticamente antes de cada commit
npm run precommit         # Equivalente a: npm run validate
```
Verifica:
- ✅ Tests unitarios y de integración
- ✅ TypeScript (sin errores de compilación)
- ✅ ESLint (sin errores, warnings permitidos)

#### Pre-push Hook
```bash
# Se ejecuta automáticamente antes de cada push
npm run prepush          # Equivalente a: npm run validate:full
```
Verifica todo lo anterior más:
- ✅ Build en modo producción

### Uso Recomendado

#### Flujo de Desarrollo Normal
1. Hace cambios en el código
2. `git add .` 
3. `git commit -m "tu mensaje"` - Las validaciones se ejecutan automáticamente
4. `git push` - Se ejecuta la validación completa incluyendo el build

#### Validación Manual Antes de Commit
```bash
# Para verificar rápidamente si todo está ordenado
npm run validate

# Para validación completa (igual al CI)
npm run validate:full
```

#### Omitir Hooks (en casos excepcionales)
```bash
# NO RECOMENDADO - Solo para commits urgentes o debugging
git commit --no-verify -m "mensaje"
git push --no-verify
```

### Comparación con CI Pipeline

| Validación | Local Pre-commit | Local Pre-push | GitHub Actions CI |
|------------|------------------|----------------|-------------------|
| Tests      | ✅               | ✅             | ✅                |
| Typecheck  | ✅               | ✅             | ✅                |
| Lint       | ✅               | ✅             | ✅                |
| Build      | ❌               | ✅             | ✅                |

### Ventajas de Validación Local

- **Feedback rápido**: Detectas errores sin esperar al CI
- **Menos re-trabajos**: Evitas commits fallidos
- **Productividad**: No interrumpe tu flujo de desarrollo
- **Calidad**: Mantiene el mismo estándar que el CI

### Configuración

Los git hooks están en:
- `.husky/pre-commit` - Ejecuta `npm run precommit`
- `.husky/pre-push` - Ejecuta `npm run prepush`

Los scripts están definidos en `package.json` en la sección `"scripts"`.

### Troubleshooting

#### Si un hook falla:
1. Revisa el output del comando fallido
2. Corrige los errores indicados
3. Vuelve a intentar el commit/push

#### Si necesitas hacer cambios urgentes:
```bash
# Último recurso - omite las validaciones
git commit --no-verify -m "fix urgente"
```

#### Si los hooks no se ejecutan:
```bash
# Reinstalar husky
npm install --save-dev husky
npx husky init
chmod +x .husky/pre-commit .husky/pre-push
## Pruebas E2E con Supabase local

El workflow `e2e.yml` corre en cada PR contra `main` o `staging`. Levanta un Supabase local en el runner con las
migraciones y la Edge Function `bookings` del propio commit, compila la app y corre `npm run test:e2e:supabase`
(Playwright, solo Chromium de escritorio, hora de Lima, sin reintentos). No usa secretos ni toca staging ni producción.

- Cada prueba crea sus cuentas temporales (`e2e-<rol>-<id>@example.test`) con la clave de servicio local y las borra
  al terminar (`e2e-supabase/support/accounts.ts`). Las cuentas de `supabase/seed.sql` no se usan.
- La guardia `e2e-supabase/support/localSupabaseGuard.ts` detiene la suite si la URL de Supabase no es `127.0.0.1`
  o `localhost`.
- Si una prueba falla, el job sube el artefacto `e2e-artifacts` con el reporte HTML, capturas, video, traza y los logs
  de los contenedores de Supabase.
- Las E2E de `e2e/` siguen corriendo sin Supabase con `npm run test:e2e`.

Para correrla en tu máquina (necesita Docker):

```bash
npm run build:functions
supabase start
eval "$(supabase status -o env \
  --override-name api.url=NEXT_PUBLIC_SUPABASE_URL \
  --override-name auth.anon_key=NEXT_PUBLIC_SUPABASE_ANON_KEY \
  --override-name auth.service_role_key=SUPABASE_SERVICE_ROLE_KEY \
  | sed 's/^/export /')"
npm run build && npm run test:e2e:supabase
```

## Ambientes: staging y producción

Hay dos ambientes de Supabase: **staging** (`supabase-staging.yml`, rama `staging`) y **producción**
(`supabase-migrate.yml` y `supabase-functions.yml`, rama `main`). Un cambio de base o de la función va primero
a `staging`, se revisa en la preview de esa rama y después pasa a `main`. El orden **migración → función →
pantalla** de las secciones siguientes se aplica igual en staging.

Los ajustes de Auth de staging viven en el bloque `[remotes.staging]` de `supabase/config.toml` y se aplican al
desplegar staging. Los de producción están declarados en `[remotes.production]`, pero ningún workflow los aplica:
si cambias algo en el panel de producción, tráelo con `bash scripts/produccion-config.sh traer --aplicar` y
confírmalo con `comparar` (a mano, nunca en CI). Un cambio en `config.toml` vuelve a desplegar la función
`bookings` en producción al integrar en `main`.

Staging está apagado hasta que la variable de repositorio `STAGING_ENABLED` vale `true`. `scripts/staging-revisar.sh`
(solo lectura) y `scripts/staging-preparar.sh` (crea y enciende staging) se corren a mano, nunca en CI. Cómo crear
la cuenta de Nivel, activar staging y mover producción: [docs/ambientes.md](docs/ambientes.md) y
[ADR-003](docs/adr/ADR-003-ambientes-staging-produccion.md).

## Edge Function `bookings` (reservar y cancelar citas)

Las reglas de negocio de reservar y cancelar (anticipación mínima de 1 h en gym / 24 h en
gabinete, devolución de la sesión del programa, instante UTC `starts_at`) se ejecutan en el
backend como una **Supabase Edge Function**. La función reutiliza `src/core` sin cambios: se
empaqueta con esbuild en un único archivo (`supabase/functions/bookings/index.js`, generado y
no versionado).

```bash
npm run build:functions        # genera supabase/functions/bookings/index.js
supabase start                 # stack local (Docker)
supabase functions serve       # sirve la función en http://127.0.0.1:54321/functions/v1/bookings
```

- Código: `src/server/` (handler HTTP, autenticación) y `src/core/models/BookingCommandsModel.ts`.
- La función es la única que escribe reservas con el service role. Sin Supabase configurado
  (modo local) la app ejecuta los mismos casos de uso en el navegador (`LocalBookingCommands`).
- Tras cambiar `src/core` o `src/server`, vuelve a ejecutar `npm run build:functions`.

### Puesta en producción (orden obligatorio)

1. Mergear `20261110000000_bookings_starts_at.sql` (aditiva): `supabase-migrate.yml` la aplica.
2. `supabase-functions.yml` despliega la función. Verifica reservar y cancelar con una cuenta de cliente.
3. Desplegar la app (Vercel) que llama a la función.
4. **Recién entonces** mergear `20261111000000_close_direct_writes.sql`: `starts_at` pasa a NOT NULL y se
   cierran las escrituras directas del cliente sobre `bookings` y `programs`. Aplicarla antes impide reservar
   y cancelar. Aborta si queda alguna reserva sin `starts_at` (rellénala antes, no se adivina su zona horaria).

### Planes de entrenamiento por catálogo (orden de despliegue)

El entrenador registra el plan con dos desplegables (Mensual, Bimestral, Trimestral u Otro; 8, 12, 16 u Otro
sesiones). El plan nace **pendiente y sin fechas**: la primera reserva lo activa, descuenta la sesión y fija inicio
y fin. Reservar y cancelar pasan por las funciones SQL `book_with_program` y `cancel_booking_with_program`, que
solo llama la función `bookings`.

El cambio sale en tres piezas y **el orden es migración → función → pantalla**:

1. Migraciones `20261212000000_programs_plan_catalog.sql` y `20261212100000_programs_booking_functions.sql`
   (aditivas): `supabase-migrate.yml` las aplica.
2. La función `bookings` que llama a las funciones SQL: `supabase-functions.yml` la despliega. Espera a que termine.
3. La pantalla de registro por catálogo (Vercel).

Si la pantalla sale antes que la función, un plan pendiente no se activa con la primera reserva porque la función
desplegada aún no conoce las fechas automáticas.

### Reservar solo con plan vigente (ajuste del gimnasio)

Con el bloqueo activo, reservar y reprogramar exigen un plan usable: vigente o pendiente, con sesiones libres y
con la fecha dentro de su periodo. Si no, el cliente ve el motivo (sin plan, sin sesiones o fuera de fechas). Un
plan vigente vence al pasar su fin o al agotar sus sesiones sin citas por venir; cancelar una cita lo vuelve a
vigente si aún está dentro de fechas.

El bloqueo salió en tres piezas, **migración → función → pantalla**:

1. Migración `20261213000000_programs_require_plan.sql`: `book_with_program` gana `p_require_plan` (por defecto
   `false`), y hay `reschedule_booking_with_program` y `refresh_program_status`.
2. La función `bookings`, que pasa `p_require_plan` según el ajuste del gimnasio.
3. La pantalla: los planes vencidos salen como «Vencido», el cliente ve «Tu plan venció» y el entrenador ve
   «Clientes sin plan en curso (n)» en la lista de planes.

Desde el hito 12 de planes (migración `20261224000000_gym_settings_require_plan.sql`) el bloqueo es un **ajuste del
gimnasio** en la tabla `gym_settings` (una sola fila, `require_plan`), y no el secreto `BOOKINGS_REQUIRE_PLAN`, que la
función ya no lee. La función consulta `gym_require_plan()` en cada reserva y reprogramación, así que un cambio rige
en la siguiente, sin volver a desplegar nada. Si no puede leer el ajuste, la reserva falla en vez de suponer un valor.

El ajuste nace **apagado**. Solo un administrador del gimnasio (`gym_admins`, ver el PRD de horario) puede cambiarlo,
con `set_gym_require_plan(true|false)`; cada cambio queda en `gym_settings_changes` con quién y cuándo. Antes de
encenderlo, revisa con los entrenadores la lista «Clientes sin plan en curso»: cada cliente de esa lista no podrá
reservar. Mientras no exista el interruptor en la pantalla del administrador, se puede ver y cambiar con SQL en el
editor de Supabase (como dueño del proyecto, que no pasa por `is_gym_admin()`):

```sql
SELECT require_plan, updated_at FROM public.gym_settings;   -- ver
UPDATE public.gym_settings SET require_plan = true, updated_at = now();   -- encender (false para apagar)
```

Un plan vencido por fecha se muestra como «Vencido» de inmediato, pero la base de datos lo marca en la siguiente
reserva del cliente; no hay tarea programada.

### Añadir una acción nueva a la función (p. ej. `reschedule`)

Parte el cambio en dos PRs, **backend primero y pantalla después**:

1. Mergear el backend. `supabase-functions.yml` corre `Validate` y despliega la función; espera a que termine y
   comprueba que `bookings` subió de versión.
2. Solo entonces mergear la pantalla que usa la acción nueva.

Si la app sale antes que la función, el cliente recibe 422 «Comando inválido» porque la función desplegada aún no
conoce la acción. Vercel y el despliegue de la función son independientes y no se esperan entre sí.
