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

### Añadir una acción nueva a la función (p. ej. `reschedule`)

Parte el cambio en dos PRs, **backend primero y pantalla después**:

1. Mergear el backend. `supabase-functions.yml` corre `Validate` y despliega la función; espera a que termine y
   comprueba que `bookings` subió de versión.
2. Solo entonces mergear la pantalla que usa la acción nueva.

Si la app sale antes que la función, el cliente recibe 422 «Comando inválido» porque la función desplegada aún no
conoce la acción. Vercel y el despliegue de la función son independientes y no se esperan entre sí.
