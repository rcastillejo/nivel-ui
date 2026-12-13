# ADR-003: Ambientes de staging y producción en una cuenta de Supabase de Nivel

**Fecha**: 2026-12-12
**Estado**: Accepted
**Autores**: Ricardo Castillejo
**Issues relacionados**: PRD `.claude/prds/ambientes-staging-produccion.prd.md`

---

## Contexto

ADR-002 eligió Vercel + Supabase con un solo ambiente: integrar en `main` despliega a producción las
migraciones (`supabase-migrate.yml`) y la función `bookings` (`supabase-functions.yml`). Cada cambio de
datos se prueba por primera vez con los clientes reales. La cuenta de Supabase ya tiene sus 2 proyectos
gratuitos activos (el límite cuenta todas las organizaciones donde la cuenta es Owner o Admin) y no se
quiere pausar ninguno ni pagar un plan.

## Decisión

- Usamos **dos proyectos de Supabase gratuitos en una cuenta dedicada a Nivel**: `nivel-staging` y
  producción. La cuenta personal entra a esa organización como Developer.
- Producción se mueve, si Supabase lo permite, con **Project Transfer** (conserva ref, URL, llaves, datos y
  usuarios). Si no lo permite, producción se queda en la cuenta actual y staging funciona igual.
- **Modelo de promoción**: rama de trabajo → `staging` (despliega a `nivel-staging`) → `main` (despliega a
  producción, como hoy). Un arreglo urgente puede ir directo a `main` y luego se integra `main` en `staging`.
- `supabase-staging.yml` está **apagado** hasta que la variable `STAGING_ENABLED` vale `true`; usa secretos
  `STAGING_*` del ambiente `staging` de GitHub y un guardia que se niega a desplegar al ref de producción.
- Las previews de Vercel (ambiente Preview) apuntan a staging; Production no cambia.
- Staging se arma solo con migraciones y datos de prueba sin contraseñas publicadas; `seed.sql` no se carga
  en proyectos alojados.

## Consecuencias

### Positivas
- Migraciones y función se prueban en Supabase alojado antes de producción, sin costo.
- La preparación del repo no cambia nada de producción.
- Si la transferencia no es posible, el beneficio principal (staging) se mantiene.

### Negativas / Trade-offs
- Nada impide técnicamente integrar en `main` sin pasar por `staging`: depende de seguir el flujo.
- Los secretos de la función y el SMTP se configuran a mano en cada proyecto y pueden desalinearse. Los ajustes
  de Auth de staging viven en `supabase/config.toml` (bloque `[remotes.staging]`); los de producción siguen en
  su panel, comparables en local con `supabase config diff`.
- Un proyecto gratuito se pausa tras 7 días sin uso; staging hay que reactivarlo a veces.
- Dos cuentas de Supabase que administrar.

### Neutras
- Vercel sigue en un solo proyecto Hobby; se usan los ambientes Production y Preview que ya existen.

## Alternativas Consideradas

### Alternativa 1: Staging y producción en un mismo proyecto (otro esquema)

- **Pros**: sin proyecto ni cuenta nuevos.
- **Contras**: Auth, función y secretos compartidos; las migraciones nombran `public.` explícitamente.
- **Razón de rechazo**: no aísla lo que se quiere probar.

### Alternativa 2: Supabase Branching

- **Pros**: ramas de base por PR, integradas con GitHub.
- **Contras**: requiere plan pago y cobra por hora cada rama.
- **Razón de rechazo**: costo.

### Alternativa 3: Pausar un proyecto de la cuenta actual

- **Pros**: sin cuenta nueva.
- **Contras**: obliga a pausar expense-ingest u otro proyecto en uso.
- **Razón de rechazo**: decisión explícita del dueño de no pausar proyectos.

### Alternativa 4: Crear producción nueva y migrar datos

- **Pros**: no depende de que la transferencia sea posible.
- **Contras**: cambia URL y llaves, cierra sesiones y obliga a migrar usuarios de Google.
- **Razón de rechazo**: no es lo mínimo necesario; quedaría para otro PRD.

## Notas de Implementación

- Guía paso a paso: [`docs/ambientes.md`](../ambientes.md).
- Workflow: `.github/workflows/supabase-staging.yml`; guardia: `scripts/staging-guard.sh`.
- Configuración por código: bloque `[remotes.staging]` de `supabase/config.toml`, aplicado con
  `supabase config push` en el workflow de staging tras `staging-guard.sh --check-config`.
- Producción declarada (hito 7): el bloque `[remotes.production]` de `supabase/config.toml` registra lo que
  producción tiene distinto de la base, para que el archivo sea la única fuente de la verdad. Lo escribe
  `scripts/produccion-config.sh traer --aplicar` (solo lectura sobre producción, en la computadora de Ricardo) y
  `comparar` detecta diferencias con `supabase config diff --exit-code`. Su `project_id` es un marcador que
  ningún workflow selecciona: el repo no aplica configuración a producción. Secretos como `env(PRODUCTION_*)`
  con valores en `supabase/.env.produccion`, ignorado por git.
- Preparación por código (hito 6): `scripts/staging-preparar.sh` crea el proyecto, el ambiente y los secretos de
  GitHub, las variables de Preview de Vercel y la rama `staging`, y enciende `STAGING_ENABLED` al final; lo corre
  Ricardo en su computadora, nunca CI. `scripts/staging-revisar.sh` es la revisión de solo lectura de la fase 0.
  `scripts/staging-entrenador.sh` da el rol al entrenador de prueba en el workflow de staging. Siguen manuales la
  cuenta, el token, el cliente OAuth de Google (sin API pública) y la transferencia de producción. Se descartó
  Terraform por ahora: un solo ambiente que se prepara una vez no justifica su estado ni sus credenciales.
