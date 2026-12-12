# Ambientes: staging y producción en la cuenta de Supabase de Nivel

Guía paso a paso para pasar de un solo ambiente (producción) a dos: **staging** para probar
migraciones y la función `bookings` antes de que lleguen a los clientes, y **producción**. Ambos
proyectos viven en una cuenta de Supabase dedicada a Nivel. Decisión y alternativas: [ADR-003](adr/ADR-003-ambientes-staging-produccion.md).

| Fase | Qué logra | Quién | ¿Toca producción? |
|---|---|---|---|
| 0. Antes de empezar | Saber cómo está todo hoy y tener un respaldo | Ricardo | No, solo lectura |
| 1. Cuenta de Nivel | Cuenta y organización nuevas, sin proyectos | Ricardo | No |
| 2. Activar staging | Proyecto de staging, CI y previews apuntando a él | Ricardo | No |
| 3. Flujo de trabajo | Cómo pasa un cambio de staging a producción | Todos | Sí, como hoy |
| 4. Mover producción (opcional) | `nivel-gym2026` pasa a la organización de Nivel sin cambiar URL ni llaves | Ricardo | Sí |

Producción puede quedarse donde está para siempre: las fases 1 a 3 funcionan igual con producción
en la cuenta actual. La fase 4 solo libera un cupo gratuito en la cuenta actual y deja todo Nivel junto.

> **Nunca** cargues `supabase/seed.sql` en un proyecto alojado (staging o producción): crea usuarios
> con una contraseña fija que está publicada en el repo. El workflow de staging no lo carga.

---

## 0. Antes de empezar (solo lectura)

### 0.1 Variables de Vercel

Vercel → proyecto `nivel-ui` → Settings → Environment Variables. Anota, sin copiar valores aquí:

- Qué variables de Supabase existen y en qué ambientes (Production, Preview, Development). La app lee
  `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
- Si alguna aparece como administrada por la integración de Supabase (Vercel Marketplace). La
  integración sincroniza otros nombres (`SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, …), así
  que las dos que lee la app probablemente se agregaron a mano. Esto decide la fase 4.

### 0.2 Secretos de GitHub

GitHub → Settings → Secrets and variables → Actions. Anota si `SUPABASE_ACCESS_TOKEN`,
`SUPABASE_PROJECT_ID` y `SUPABASE_DB_PASSWORD` están en **Repository secrets** o en el ambiente
`production` (Settings → Environments → production). Si están a nivel de repositorio, cualquier ambiente
nuevo los puede leer; por eso staging usa nombres propios (`STAGING_*`) y un guardia
(`scripts/staging-guard.sh`) que se niega a desplegar al ref de producción. Moverlos al ambiente
`production` es opcional y más seguro.

### 0.3 Respaldo de producción

Fuera del repo (contiene datos personales de clientes), con la CLI de Supabase:

```bash
mkdir -p ~/respaldos/nivel && cd ~/respaldos/nivel
supabase link --project-ref bmnlxwgftqrbifycrrsz     # pide la clave de la base de producción
supabase db dump --linked --role-only -f roles.sql
supabase db dump --linked -f schema.sql
supabase db dump --linked --data-only --use-copy -f data.sql
```

### 0.4 ¿El esquema de producción coincide con las migraciones?

ADR-002 indicaba crear el esquema desde el panel, así que puede haber diferencias. Desde la raíz del repo:

```bash
supabase link --project-ref bmnlxwgftqrbifycrrsz
supabase migration list --linked    # todas las migraciones locales deben figurar como aplicadas
supabase db diff --linked           # necesita Docker; no debería mostrar cambios
```

Si `db diff` muestra cambios, conviértelos en una migración antes de la fase 2; si no, staging (que se
arma solo con migraciones) no se parecerá a producción.

**Verificación de la fase 0:** tienes la lista de variables de Vercel, sabes dónde están los secretos de
GitHub, el respaldo existe y el esquema coincide.

---

## 1. Cuenta de Supabase de Nivel

El plan gratuito permite **2 proyectos activos por cuenta**, sumando todas las organizaciones donde la
cuenta es Owner o Admin. Otra organización con la misma cuenta no sirve: hace falta otra cuenta.

1. Crea una cuenta en supabase.com con un correo dedicado a Nivel (por ejemplo, uno del gimnasio). Créala
   directamente en Supabase, no desde Vercel.
2. Crea la organización **Nivel**, plan Free.
3. Invita a tu cuenta actual como **Developer** (no Owner ni Admin): así no suma sus proyectos al límite
   de la organización y puede ver y operar los proyectos de Nivel.

**Verificación:** la organización Nivel existe sin proyectos y tu cuenta actual la ve como miembro.

---

## 2. Activar staging

### 2.1 Proyecto

En la organización Nivel, crea el proyecto `nivel-staging` en la región **us-east-1** (la misma de
producción). Guarda la clave de la base en tu gestor de contraseñas.

### 2.2 Configuración que no viaja en las migraciones

Las URLs de Auth y el inicio de sesión con Google de staging **viven en el repo**: el bloque
`[remotes.staging]` de `supabase/config.toml`, que **Supabase Staging Deploy** aplica en cada despliegue (ver
[Configuración por código](#configuración-por-código)). No los copies en el panel: lo que cambies ahí a mano se
pierde en el siguiente despliegue.

Lo que sí haces tú:

- **Google Cloud → Credentials:** crea un cliente OAuth para staging (o agrega a uno existente) con la URL de
  callback `https://<ref-staging>.supabase.co/auth/v1/callback`. Su Client ID y Client Secret van como secretos
  de GitHub en 2.4, no en el repo ni en el panel.
- **Authentication → Emails / SMTP:** staging usa el correo integrado de Supabase; no hace falta SMTP propio.
- **Edge Functions → Secrets:** mismo valor de `BOOKINGS_REQUIRE_PLAN` que producción:

  ```bash
  supabase secrets set BOOKINGS_REQUIRE_PLAN=<mismo valor que producción> --project-ref <ref-staging>
  ```

El despliegue también aplica a staging la base de `config.toml` (la que usa el entorno local): contraseña de 6
caracteres como mínimo, registro abierto, sin confirmación de correo y sesión de 1 hora. Si producción usa otros
valores, compáralos con [Producción: traer y comparar](#producción-traer-y-comparar) y decide si staging debe
igualarlos.

### 2.3 Token para CI

En la cuenta de Nivel: Account → Access Tokens. Si te ofrece elegir permisos (tokens con alcance, en alfa
pública), crea uno limitado a `nivel-staging`. Si no, uno clásico de la cuenta de Nivel.

### 2.4 GitHub

1. Settings → Environments → **New environment** `staging`. Opcional: en *Deployment branches*, permite solo
   la rama `staging`.
2. En el ambiente `staging`, agrega los secretos:
   - `STAGING_SUPABASE_ACCESS_TOKEN` — el token de 2.3.
   - `STAGING_SUPABASE_PROJECT_ID` — el ref de `nivel-staging`.
   - `STAGING_SUPABASE_DB_PASSWORD` — la clave de la base de 2.1.
   - `STAGING_GOOGLE_CLIENT_ID` — Client ID del cliente OAuth de 2.2.
   - `STAGING_GOOGLE_CLIENT_SECRET` — Client Secret de ese cliente.
3. Settings → Secrets and variables → Actions → **Variables** → New repository variable
   `PRODUCTION_SUPABASE_PROJECT_ID` = `bmnlxwgftqrbifycrrsz`. El guardia la usa para negarse a desplegar a
   producción desde staging. `SUPABASE_PROJECT_ID` (el secreto de producción) también se compara si es visible.

### 2.5 Rama `staging`

```bash
git push origin main:staging
```

Mientras la variable `STAGING_ENABLED` no exista, Actions muestra **Supabase Staging Deploy → Staging
apagado** y no despliega nada. Es lo esperado.

### 2.6 Encender staging

1. Settings → Secrets and variables → Actions → Variables → `STAGING_ENABLED` = `true`.
2. Actions → **Supabase Staging Deploy** → Run workflow → rama `staging`.
3. El workflow valida, corre el guardia, aplica la configuración de `config.toml`, aplica las migraciones y
   despliega `bookings`, en ese orden. Si falta un secreto (también los de Google) o el ref es el de producción,
   falla con el nombre de lo que falta, antes de cambiar nada.

Para apagarlo de nuevo, borra `STAGING_ENABLED` o ponla en `false`.

### 2.7 Datos de prueba

No uses `seed.sql`. En staging:

1. Inserta en `trainers` (Table Editor) un entrenador con un correo de prueba tuyo **antes** de que ese
   usuario entre: el disparador `handle_new_user` le asigna el rol de entrenador por correo.
2. Entra con Google o crea usuarios en Authentication → Add user con contraseñas propias que no se
   publiquen en ningún lado.

### 2.8 Previews de Vercel

Vercel → `nivel-ui` → Settings → Environment Variables. Para el ambiente **Preview** solamente:

- `NEXT_PUBLIC_SUPABASE_URL` → URL de `nivel-staging` (Project Settings → API).
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` → clave anon o publicable de `nivel-staging`.

No toques los valores de **Production**. Estas variables se fijan al compilar: vuelve a desplegar la preview
de `staging` para que las tome.

**Verificación de la fase 2:**

- En la preview de `staging` **no** aparece el aviso «Supabase no está configurado — usando datos de
  demostración guardados solo en este navegador». Si aparece, la app no encontró las variables y está
  guardando todo solo en el navegador.
- Puedes entrar, el entrenador de prueba ve su panel, y un cliente de prueba reserva y cancela.
- En el panel de `nivel-staging` están todas las migraciones del repo aplicadas y la función `bookings` desplegada.
- Producción sigue igual: https://nivel-ui.vercel.app funciona y no tiene el aviso.

---

## 3. Flujo de trabajo

### Cambio normal

1. Rama de trabajo → PR hacia **`staging`** (CI valida).
2. Integra el PR: si cambió algo de base o de la función, **Supabase Staging Deploy** aplica migraciones y
   luego despliega `bookings` en staging.
3. Revisa en la preview de `staging`.
4. PR de `staging` → **`main`**: al integrar, los workflows de producción hacen lo de siempre.

El orden **migración → función → pantalla** de [DEVELOPMENT.md](../DEVELOPMENT.md) vale igual en staging:
pruébalo ahí primero.

### Arreglo urgente

Un PR directo a `main` sigue funcionando como hoy. Después integra `main` en `staging` para que las dos ramas
no se separen:

```bash
git checkout staging && git pull && git merge origin/main && git push
```

### Configuración por código

`supabase/config.toml` declara los ajustes de Supabase (Auth, API, almacenamiento):

- **La base** (arriba del archivo) es la del entorno local y las pruebas E2E.
- **`[remotes.staging]`** cambia solo lo propio de staging: URL del sitio, URLs de retorno y Google. Su
  `project_id` es un marcador; el workflow de staging pasa el ref real con `SUPABASE_REMOTES_STAGING_PROJECT_ID`.
  Los secretos van como `env(STAGING_...)` y viven en el ambiente `staging` de GitHub.
- **Producción no tiene bloque** y ningún workflow le aplica configuración.

Para cambiar un ajuste de staging, edita `config.toml` y sigue el **cambio normal**. `supabase config push`
aplica solo lo que el archivo declara; lo demás queda como está en el panel.

Cualquier cambio en `config.toml` dispara también **Supabase Functions Deploy** en producción al integrar en
`main`: vuelve a desplegar la misma función `bookings`, sin cambiar ajustes de producción. Revisa que esa corrida
termine bien.

### Producción: traer y comparar

Solo en tu computadora, con la cuenta donde está producción (`supabase login`). Ninguno de estos comandos
cambia producción:

```bash
# Diferencias entre config.toml y producción (solo lectura).
supabase config diff --remote bmnlxwgftqrbifycrrsz

# Lo que se escribiría en config.toml, sin escribirlo.
supabase config pull --remote bmnlxwgftqrbifycrrsz --dry-run
```

No subas al repo lo que traigas de producción: el repo es público. Y nunca corras
`supabase config push --remote bmnlxwgftqrbifycrrsz`: aplicaría a producción los valores locales de la base.

### Staging pausado

Un proyecto gratuito se pausa tras 7 días sin actividad. Si el workflow falla porque el proyecto está pausado,
restáuralo en el panel de Supabase y vuelve a correr **Supabase Staging Deploy** a mano.

---

## 4. Mover producción a la cuenta de Nivel (opcional)

**Solo si** las fases 0 a 2 están hechas, tienes el respaldo de 0.3 y la fase 0.1 no mostró variables de la
app administradas por la integración de Vercel.

La transferencia de proyecto de Supabase conserva el ref, la URL, las llaves, los datos y los usuarios. Requisitos:
ser Owner de la organización de origen (lo eres), ser al menos miembro de la de destino (Developer, fase 1),
no tener conectada la integración de GitHub de Supabase ni log drains. La organización de Nivel queda con 2
proyectos activos (staging y producción), dentro del límite gratuito.

### 4.1 Antes

- La organización actual la administra Vercel Marketplace y la documentación de Supabase no dice si permite
  transferir proyectos hacia fuera. Si el panel no ofrece la opción o la rechaza, **detente aquí**: producción
  se queda donde está y staging sigue funcionando. No crees una producción nueva para copiar datos: cambia URL
  y llaves, cierra sesiones y obliga a migrar los usuarios de Google; sería otro proyecto.
- Si las variables de la app en Vercel resultaron administradas por la integración, pregunta antes al soporte
  de Supabase qué pasa con ellas al transferir.

### 4.2 Transferir

`nivel-gym2026` → Project Settings → General → **Transfer project** → organización Nivel.

### 4.3 Verificar

- El ref (`bmnlxwgftqrbifycrrsz`) y la URL no cambiaron.
- En Vercel, las variables de Production siguen en su sitio.
- https://nivel-ui.vercel.app no muestra el aviso «Supabase no está configurado», se puede entrar con Google y
  un cliente reserva y cancela.

### 4.4 Token de producción en GitHub

Crea un token en la cuenta de Nivel (con alcance a `nivel-gym2026` si está disponible) y reemplaza
`SUPABASE_ACCESS_TOKEN` en GitHub. `SUPABASE_PROJECT_ID` y `SUPABASE_DB_PASSWORD` no cambian.

Tu cuenta actual queda con un solo proyecto activo (expense-ingest).
