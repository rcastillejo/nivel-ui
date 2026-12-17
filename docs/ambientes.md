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

### 0.1 Revisión automática

Desde la raíz del repo, con `gh` autenticado (`gh auth login`), `jq` y `curl`:

```bash
export PRODUCCION_SUPABASE_TOKEN=...   # token de la cuenta actual (Account → Access Tokens)
export VERCEL_TOKEN=...                # token de Vercel (Account Settings → Tokens)
bash scripts/staging-revisar.sh
```

`scripts/staging-revisar.sh` solo lee y muestra nombres, nunca valores:

- **GitHub:** si `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_ID` y `SUPABASE_DB_PASSWORD` están en el
  repositorio o en el ambiente `production`. Si están a nivel de repositorio, cualquier ambiente nuevo los puede
  leer; por eso staging usa nombres propios (`STAGING_*`) y un guardia (`scripts/staging-guard.sh`) que se niega
  a desplegar al ref de producción. Moverlos al ambiente `production` es opcional y más seguro.
- **Vercel:** qué variables existen y en qué ambientes. La app lee `NEXT_PUBLIC_SUPABASE_URL` y
  `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Una variable marcada **compartida con producción** (una sola fila para
  Production y Preview) hay que separarla en el panel antes de la fase 2: el script de preparación se niega a
  tocarla. Si alguna la administra la integración de Supabase (Vercel Marketplace), anótalo: decide la fase 4.
- **Migraciones:** si producción tiene aplicadas las mismas migraciones que el repo. Usa la API con el ref
  explícito; nunca enlaza el repo a producción.

Sin uno de los tokens, esa parte queda como pendiente y el resto se revisa igual. No guardes los tokens en el repo.

### 0.2 Respaldo de producción

Fuera del repo (contiene datos personales de clientes), con la CLI de Supabase:

```bash
mkdir -p ~/respaldos/nivel && cd ~/respaldos/nivel
supabase link --project-ref bmnlxwgftqrbifycrrsz     # pide la clave de la base de producción
supabase db dump --linked --role-only -f roles.sql
supabase db dump --linked -f schema.sql
supabase db dump --linked --data-only --use-copy -f data.sql
```

### 0.3 ¿El esquema de producción coincide con las migraciones? (opcional)

0.1 compara la lista de migraciones. ADR-002 indicaba crear el esquema desde el panel, así que puede haber
cambios hechos a mano que no figuren en ninguna migración. Para verlos (necesita Docker), en la carpeta del
respaldo, no en el repo:

```bash
supabase db diff --linked           # no debería mostrar cambios
```

Si muestra cambios, conviértelos en una migración antes de la fase 2; si no, staging (que se arma solo con
migraciones) no se parecerá a producción.

**Verificación de la fase 0:** la revisión no muestra pendientes ni variables compartidas, el respaldo existe y
las migraciones coinciden.

---

## 1. Cuenta de Supabase de Nivel

El plan gratuito permite **2 proyectos activos por cuenta**, sumando todas las organizaciones donde la
cuenta es Owner o Admin. Otra organización con la misma cuenta no sirve: hace falta otra cuenta.

1. Crea una cuenta en supabase.com con un correo dedicado a Nivel (por ejemplo, uno del gimnasio). Créala
   directamente en Supabase, no desde Vercel.
2. Crea la organización **Nivel**, plan Free. Anota su id (Organization settings → General).
3. Invita a tu cuenta actual como **Developer** (no Owner ni Admin): así no suma sus proyectos al límite
   de la organización y puede ver y operar los proyectos de Nivel.
4. Con la cuenta de Nivel: Account → Access Tokens → crea un token para el script y para CI.

**Verificación:** la organización Nivel existe sin proyectos, tu cuenta actual la ve como miembro y tienes el token.

---

## 2. Activar staging

`scripts/staging-preparar.sh` hace la fase por código: crea `nivel-staging` en us-east-1, el ambiente `staging` de
GitHub con sus secretos, las variables de Preview de Vercel, la rama `staging` y, al final, enciende
`STAGING_ENABLED`. Puedes correrlo las veces que quieras: lo que ya existe se conserva.

Qué no hace: no crea la cuenta ni el token (fase 1), no crea el cliente OAuth de Google (Google no tiene API para
eso), no toca producción ni las variables de Production de Vercel, y no lanza el primer despliegue.

### 2.1 Primera corrida: ver sin cambiar

Necesitas `gh` autenticado, `jq`, `curl`, `openssl` y `git` con `origin` apuntando al repo.

```bash
export NIVEL_SUPABASE_TOKEN=...            # token de la fase 1 (si no lo defines, lo pide sin mostrarlo)
export NIVEL_SUPABASE_ORG_ID=...           # id de la organización Nivel
export STAGING_BOOKINGS_REQUIRE_PLAN=...   # true o false; desde el hito 12 de planes la función ya no lo lee
export VERCEL_TOKEN=...                    # token de Vercel
export STAGING_TRAINER_EMAIL=...           # opcional: correo de tu entrenador de prueba
bash scripts/staging-preparar.sh           # solo muestra lo que haría
```

### 2.2 Segunda corrida: crear el proyecto

```bash
bash scripts/staging-preparar.sh --aplicar
```

Crea el proyecto y manda su clave (generada) directo al secreto `STAGING_SUPABASE_DB_PASSWORD`; nunca la muestra.
Espera a que el proyecto responda, carga `BOOKINGS_REQUIRE_PLAN` en la función, guarda los secretos `STAGING_*`,
la variable `PRODUCTION_SUPABASE_PROJECT_ID`, las variables de Preview de Vercel y crea la rama `staging`.
Como todavía falta Google, termina mostrando la URL de retorno para el cliente OAuth y deja staging apagado.

### 2.3 Cliente de Google

Google Cloud → APIs & Services → Credentials → crea un cliente OAuth (aplicación web) para staging con la URL de
retorno que mostró el script: `https://<ref-staging>.supabase.co/auth/v1/callback`.

### 2.4 Tercera corrida: encender staging

```bash
export STAGING_GOOGLE_CLIENT_ID=...
export STAGING_GOOGLE_CLIENT_SECRET=...
bash scripts/staging-preparar.sh --aplicar
```

Guarda los dos secretos de Google y, si todo está listo, pone `STAGING_ENABLED=true`. Luego lanza el primer
despliegue tú: Actions → **Supabase Staging Deploy** → Run workflow → rama `staging`. El workflow valida, corre el
guardia, aplica la configuración de `config.toml`, aplica las migraciones, prepara el entrenador de prueba y
despliega `bookings`, en ese orden. Si falta un secreto o el ref es el de producción, falla con el nombre de lo que
falta, antes de cambiar nada.

Para apagarlo de nuevo, borra `STAGING_ENABLED` o ponla en `false`.

### 2.5 Qué cuida el script

- Se niega con el ref de producción, aunque el proyecto se llame `nivel-staging`.
- Usa solo el token de Nivel con el ref de staging explícito; no usa la CLI de Supabase ni enlaza el repo.
- Los secretos van por entrada estándar o en archivos temporales privados, nunca como argumentos ni en pantalla.
  No guarda ni muestra la llave de servicio.
- Secretos solo en el ambiente `staging` de GitHub, limitado a la rama `staging`. En Vercel solo escribe en
  Preview y se niega si la variable también alcanza Production.
- Conserva los secretos existentes. Para reemplazarlos (por ejemplo, un token nuevo), corre con
  `--aplicar --reemplazar-secretos`.
- Si el proyecto ya existe pero GitHub no tiene su clave, se detiene: cambia la clave en el panel (Project Settings
  → Database → Reset database password) y corre con `STAGING_SUPABASE_DB_PASSWORD=<la nueva>`.
- Carga las variables de Vercel antes de crear la rama, para que la primera preview no se compile sin Supabase, y
  enciende `STAGING_ENABLED` al final.

### 2.6 Configuración que vive en el repo

Las URLs de Auth y el inicio de sesión con Google de staging **viven en el repo**: el bloque `[remotes.staging]` de
`supabase/config.toml`, que **Supabase Staging Deploy** aplica en cada despliegue (ver
[Configuración por código](#configuración-por-código)). No los copies en el panel: lo que cambies ahí a mano se
pierde en el siguiente despliegue. Staging usa el correo integrado de Supabase; no hace falta SMTP propio
(producción sí: ver [correo-acceso.md](correo-acceso.md)).

El despliegue también aplica a staging la base de `config.toml` (la que usa el entorno local): contraseña de 6
caracteres como mínimo, registro abierto, sin confirmación de correo y sesión de 1 hora. Si producción usa otros
valores, quedarán en el bloque `[remotes.production]` al correr
[Producción: traer y comparar](#producción-traer-y-comparar); decide entonces si staging debe igualarlos.

### 2.7 Datos de prueba

No uses `seed.sql`. Si definiste `STAGING_TRAINER_EMAIL`, el workflow (paso **Entrenador de prueba**, con
`scripts/staging-entrenador.sh`) da el rol de entrenador a ese usuario después de las migraciones:

1. Entra una vez con Google en la preview de `staging` con ese correo (entra como cliente).
2. Vuelve a correr **Supabase Staging Deploy**: el paso lo convierte en entrenador. Si aún no había entrado, el
   paso lo avisa y no falla.
   Solo cuenta un usuario con el correo confirmado (Google lo confirma al entrar; si lo creas en Authentication →
   Add user, marca *Auto Confirm User*).

En producción el alta de entrenadores es un paso manual: ver [alta-entrenadores.md](alta-entrenadores.md).

Para clientes de prueba, entra con otras cuentas de Google o crea usuarios en Authentication → Add user con
contraseñas propias que no se publiquen en ningún lado.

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
- **`[remotes.production]`** declara lo que producción tiene distinto de la base: lo que se cambió a mano en el
  panel. Su `project_id` es otro marcador (`yyyy…`) que ningún workflow selecciona, así que **nada aplica este
  bloque a producción**; es el registro de cómo está configurada. Solo admite secciones de Auth, API y
  almacenamiento, y sus secretos van como `env(PRODUCTION_...)` con los valores en `supabase/.env.produccion`
  (ignorado por git, solo en tu computadora). `scripts/staging-guard.sh` lo revisa en CI.

Lo que no aparece en el archivo tiene el valor por defecto de Supabase. Por eso la regla es: **si cambias un ajuste
en el panel de producción, tráelo al archivo** con [Producción: traer y comparar](#producción-traer-y-comparar).

Para cambiar un ajuste de staging, edita `config.toml` y sigue el **cambio normal**. `supabase config push`
aplica solo lo que el archivo declara; lo demás queda como está en el panel.

Cualquier cambio en `config.toml` dispara también **Supabase Functions Deploy** en producción al integrar en
`main`: vuelve a desplegar la misma función `bookings`, sin cambiar ajustes de producción. Revisa que esa corrida
termine bien.

### Producción: traer y comparar

Solo en tu computadora, con la herramienta de Supabase 3.6.0 o más nueva y la sesión iniciada en la cuenta donde
está producción (`supabase login`). El script se niega en CI y ninguno de sus modos cambia producción.

```bash
# 1. Ver qué traería del panel de producción a config.toml, sin escribir nada.
bash scripts/produccion-config.sh traer

# 2. Escribir el bloque [remotes.production] en config.toml y los secretos en supabase/.env.produccion.
bash scripts/produccion-config.sh traer --aplicar

# 3. Confirmar que el archivo y producción coinciden (código 0) o ver las diferencias (código 2).
bash scripts/produccion-config.sh comparar
```

Qué hace `traer`:

- Trabaja en una copia temporal del repo; tu `config.toml` solo cambia con `--aplicar`.
- Cambia el ref real por el marcador, guarda solo Auth, API y almacenamiento (avisa qué deja fuera) y convierte
  cada secreto en `env(PRODUCTION_...)`. Muestra los nombres de los secretos, nunca sus valores.
- Antes de escribir secretos revisa que git ignore `supabase/.env.produccion`, y lo deja con permiso 600.

Después de `--aplicar`, revisa `git diff supabase/config.toml` y súbelo con un PR (el archivo ya no tiene valores
secretos). No subas `supabase/.env.produccion`. Si un secreto llegó a un commit por error, cámbialo en su origen
(por ejemplo, el cliente de Google) y vuelve a correr `traer --aplicar`.

Corre `comparar` cada vez que cambies algo en el panel de producción o en la base de `config.toml`: el bloque de
producción se suma a la base, así que un cambio en la base también puede abrir una diferencia.

Nunca corras `supabase config push --remote bmnlxwgftqrbifycrrsz`: aplicaría a producción el archivo tal como
está. Si en el futuro quieres aplicar el archivo a producción, será un cambio propio, con su revisión.

Staging no hereda el bloque de producción. Si un ajuste debe ser igual en los dos, súbelo a la base (vale para
local, E2E y staging) o cópialo en `[remotes.staging]`.

### Staging pausado

Un proyecto gratuito se pausa tras 7 días sin actividad. Si el workflow falla porque el proyecto está pausado,
restáuralo en el panel de Supabase y vuelve a correr **Supabase Staging Deploy** a mano.

---

## 4. Mover producción a la cuenta de Nivel (opcional)

**Solo si** las fases 0 a 2 están hechas, tienes el respaldo de 0.2 y la revisión de 0.1 no mostró variables de la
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

---

## Anexo: activar staging a mano

Solo si no puedes correr `scripts/staging-preparar.sh`. Hace lo mismo, en este orden:

1. **Proyecto:** en la organización Nivel, crea `nivel-staging` en **us-east-1**. Guarda la clave de la base.
2. **Función:** `supabase secrets set BOOKINGS_REQUIRE_PLAN=<mismo valor que producción> --project-ref <ref-staging>`.
   Desde el hito 12 de planes la función ya no lee este secreto: exigir plan es el ajuste `gym_settings.require_plan`
   de cada base (ver DEVELOPMENT.md).
3. **GitHub:** Settings → Environments → New environment `staging`, con *Deployment branches* limitado a la rama
   `staging`. En ese ambiente, los secretos `STAGING_SUPABASE_ACCESS_TOKEN` (token de la fase 1),
   `STAGING_SUPABASE_PROJECT_ID` (ref), `STAGING_SUPABASE_DB_PASSWORD`, `STAGING_GOOGLE_CLIENT_ID`,
   `STAGING_GOOGLE_CLIENT_SECRET` y, opcional, `STAGING_TRAINER_EMAIL`. Variable de repositorio
   `PRODUCTION_SUPABASE_PROJECT_ID` = `bmnlxwgftqrbifycrrsz`.
4. **Vercel:** solo para **Preview**, `NEXT_PUBLIC_SUPABASE_URL` (URL de `nivel-staging`) y
   `NEXT_PUBLIC_SUPABASE_ANON_KEY` (clave anon). No toques Production.
5. **Rama:** `git push origin main:staging`.
6. **Encender:** variable `STAGING_ENABLED` = `true` y Run workflow de **Supabase Staging Deploy** en `staging`.

