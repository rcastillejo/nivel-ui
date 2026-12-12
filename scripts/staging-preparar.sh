#!/usr/bin/env bash
# Prepara el ambiente de staging de Nivel por código. Lo corre Ricardo en su
# computadora, nunca en CI. Guía: docs/ambientes.md, fase 2.
#
# Uso:
#   bash scripts/staging-preparar.sh                          # solo muestra lo que haría
#   bash scripts/staging-preparar.sh --aplicar                # hace los cambios
#   bash scripts/staging-preparar.sh --aplicar --reemplazar-secretos
#
# Entradas (variables de entorno; si falta el token y hay terminal, lo pide sin eco):
#   NIVEL_SUPABASE_TOKEN          token de acceso de la cuenta de Supabase de Nivel (obligatorio);
#                                 queda también como STAGING_SUPABASE_ACCESS_TOKEN en GitHub
#   STAGING_BOOKINGS_REQUIRE_PLAN true o false, el mismo valor que producción (obligatorio)
#   NIVEL_SUPABASE_ORG_ID         organización de Nivel; solo hace falta para crear el proyecto
#   STAGING_GOOGLE_CLIENT_ID      cliente OAuth de Google de staging (opcional, va junto
#   STAGING_GOOGLE_CLIENT_SECRET  con su secreto); sin ellos staging no se enciende
#   STAGING_TRAINER_EMAIL         correo del entrenador de prueba (opcional)
#   STAGING_SUPABASE_DB_PASSWORD  solo si el proyecto existe y GitHub no tiene su clave
#   STAGING_SUPABASE_PROJECT_ID   ref de staging, si no se quiere buscar por nombre (opcional)
#   VERCEL_TOKEN                  token de Vercel (opcional); sin él no toca previews,
#                                 no crea la rama ni enciende staging
# Valores que se pueden cambiar: GITHUB_REPO, STAGING_PROJECT_NAME, STAGING_REGION,
#   VERCEL_PROJECT, VERCEL_TEAM_SLUG. El ref de producción está fijo en el script.
#
# Seguridad:
#   - Se niega con el ref de producción (fijo, no se toma del entorno) y se detiene si
#     la variable del repo PRODUCTION_SUPABASE_PROJECT_ID dice otro. Usa solo el token de Nivel, siempre con el ref
#     de staging explícito; no usa la CLI de Supabase ni enlaza el repo a un proyecto.
#   - Los secretos viajan por entrada estándar o en archivos temporales privados, nunca
#     como argumentos, y nunca se imprimen. La clave de la base se genera y va directo a
#     GitHub. No guarda ni muestra la llave de servicio.
#   - Solo escribe secretos en el ambiente `staging` de GitHub y variables de previews en
#     Vercel; se niega si una variable de Vercel también alcanza producción.
#   - Correrlo de nuevo no duplica nada: conserva los secretos que ya existen salvo con
#     --reemplazar-secretos. STAGING_ENABLED se enciende al final y solo si todo está listo.
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=scripts/staging-lib.sh
source "$here/staging-lib.sh"

aplicar=false
reemplazar=false
for arg in "$@"; do
  case "$arg" in
    --aplicar) aplicar=true ;;
    --reemplazar-secretos) reemplazar=true ;;
    -h | --ayuda) sed -n '2,36p' "$0"; exit 0 ;;
    *) echo "Argumento desconocido: $arg (usa --ayuda)" >&2; exit 2 ;;
  esac
done

REPO=${GITHUB_REPO:-rcastillejo/nivel-ui}
# Ref de producción fijo: un valor viejo en el entorno no puede apagar la protección.
PROD_REF=bmnlxwgftqrbifycrrsz
NOMBRE=${STAGING_PROJECT_NAME:-nivel-staging}
REGION=${STAGING_REGION:-us-east-1}
VERCEL_PROJECT=${VERCEL_PROJECT:-nivel-ui}
VERCEL_TEAM_SLUG=${VERCEL_TEAM_SLUG:-ricardocastillejo-2326s-projects}
SUPABASE_API=${SUPABASE_API_URL:-https://api.supabase.com}
VERCEL_API=${VERCEL_API_URL:-https://api.vercel.com}
ESPERA_SEGUNDOS=${STAGING_ESPERA_SEGUNDOS:-10}
ESPERA_INTENTOS=${STAGING_ESPERA_INTENTOS:-60}

fallar() {
  echo "✗ $*" >&2
  exit 1
}

fallar_http() {
  fallar "No se pudo $1 (HTTP $(staging_http_status))."
}

# --- Entradas -----------------------------------------------------------------

staging_pedir_secreto NIVEL_SUPABASE_TOKEN "Token de acceso de la cuenta de Supabase de Nivel"

token=${NIVEL_SUPABASE_TOKEN:-}
plan_obligatorio=${STAGING_BOOKINGS_REQUIRE_PLAN:-}
google_id=${STAGING_GOOGLE_CLIENT_ID:-}
google_secret=${STAGING_GOOGLE_CLIENT_SECRET:-}
correo=${STAGING_TRAINER_EMAIL:-}
clave_dada=${STAGING_SUPABASE_DB_PASSWORD:-}
ref=${STAGING_SUPABASE_PROJECT_ID:-}

errores=""
if [[ -z "$token" ]]; then
  errores+=$'\n'"Falta NIVEL_SUPABASE_TOKEN (token de acceso de la cuenta de Supabase de Nivel)."
elif ! staging_token_valido "$token"; then
  errores+=$'\n'"NIVEL_SUPABASE_TOKEN no parece un token (tiene espacios, comillas u otros caracteres)."
fi
if [[ -n "${VERCEL_TOKEN:-}" ]] && ! staging_token_valido "$VERCEL_TOKEN"; then
  errores+=$'\n'"VERCEL_TOKEN no parece un token (tiene espacios, comillas u otros caracteres)."
fi
case "$plan_obligatorio" in
  true | false) ;;
  *) errores+=$'\n'"STAGING_BOOKINGS_REQUIRE_PLAN debe ser true o false (el mismo valor que producción)." ;;
esac
if [[ -n "$google_id" && -z "$google_secret" ]]; then
  errores+=$'\n'"Falta STAGING_GOOGLE_CLIENT_SECRET: los dos datos de Google van juntos."
fi
if [[ -z "$google_id" && -n "$google_secret" ]]; then
  errores+=$'\n'"Falta STAGING_GOOGLE_CLIENT_ID: los dos datos de Google van juntos."
fi
if [[ -n "$correo" ]] && ! staging_correo_valido "$correo"; then
  errores+=$'\n'"STAGING_TRAINER_EMAIL no parece un correo válido."
fi
if [[ -n "$ref" && "$ref" == "$PROD_REF" ]]; then
  errores+=$'\n'"STAGING_SUPABASE_PROJECT_ID es el ref de producción. Este script nunca toca producción."
elif [[ -n "$ref" ]] && ! staging_ref_valido "$ref"; then
  errores+=$'\n'"STAGING_SUPABASE_PROJECT_ID no tiene la forma de un ref de Supabase (20 letras minúsculas)."
fi
if [[ -n "$errores" ]]; then
  printf '%s\n' "${errores#$'\n'}" | sed 's/^/✗ /' >&2
  exit 1
fi

staging_tmp_init

if $aplicar; then
  echo "Preparando staging (se aplican los cambios)."
else
  echo "Modo de solo mostrar: no se cambia nada. Para aplicar, corre de nuevo con --aplicar."
fi

# --- Lectura: proyecto y secretos existentes -------------------------------------

variable_prod=$(staging_gh_leer "repos/$REPO/actions/variables/PRODUCTION_SUPABASE_PROJECT_ID" '.value')
if [[ -n "$variable_prod" && "$variable_prod" != "$PROD_REF" ]]; then
  fallar "La variable PRODUCTION_SUPABASE_PROJECT_ID del repo no coincide con el ref de producción conocido. Revísala antes de seguir; el guardia de CI depende de ella."
fi

proyectos=$(staging_http GET "$SUPABASE_API/v1/projects" "$token") ||
  fallar_http "listar los proyectos con el token de Nivel"

if [[ -n "$ref" ]]; then
  existe=$(REF="$ref" jq -r 'any(.[]; .id == env.REF)' <<<"$proyectos")
  [[ "$existe" == true ]] || fallar "El token de Nivel no ve el proyecto de STAGING_SUPABASE_PROJECT_ID."
else
  refs=$(NOMBRE="$NOMBRE" jq -r '.[] | select(.name == env.NOMBRE) | .id' <<<"$proyectos")
  if [[ $(grep -c . <<<"$refs" || true) -gt 1 ]]; then
    fallar "Hay más de un proyecto llamado $NOMBRE; indica cuál con STAGING_SUPABASE_PROJECT_ID."
  fi
  ref=$refs
fi
if [[ -n "$ref" && "$ref" == "$PROD_REF" ]]; then
  fallar "El proyecto $NOMBRE es el de producción. Este script nunca toca producción."
fi
if [[ -n "$ref" ]] && ! staging_ref_valido "$ref"; then
  fallar "El ref del proyecto $NOMBRE no tiene la forma esperada."
fi

secretos=$(staging_gh_leer "repos/$REPO/environments/staging/secrets" '.secrets[].name')
tiene_secreto() { grep -qx "$1" <<<"$secretos"; }

if [[ -z "$ref" ]]; then
  if $aplicar && [[ -z "${NIVEL_SUPABASE_ORG_ID:-}" ]]; then
    fallar "Falta NIVEL_SUPABASE_ORG_ID para crear el proyecto $NOMBRE (Organization settings → General)."
  fi
elif [[ -z "$clave_dada" ]] && ! tiene_secreto STAGING_SUPABASE_DB_PASSWORD; then
  fallar "El proyecto $NOMBRE existe pero GitHub no tiene STAGING_SUPABASE_DB_PASSWORD y la clave no se puede leer. Cámbiala en Supabase (Project Settings → Database → Reset database password) y corre de nuevo con STAGING_SUPABASE_DB_PASSWORD."
fi

# --- 1. Ambiente staging de GitHub, limitado a la rama staging -------------------

ambiente=$(staging_gh_leer "repos/$REPO/environments/staging")
politicas=""
custom=false
if [[ -n "$ambiente" ]]; then
  custom=$(jq -r '.deployment_branch_policy.custom_branch_policies // false' <<<"$ambiente")
  politicas=$(staging_gh_leer "repos/$REPO/environments/staging/deployment-branch-policies" \
    '[.branch_policies[] | "\(.type // "branch"):\(.name)"] | join(",")')
fi
if [[ -n "$politicas" && "$politicas" != "branch:staging" ]]; then
  fallar "El ambiente staging de GitHub admite otras ramas ($politicas). Deja solo la rama staging en Settings → Environments → staging y corre de nuevo."
elif [[ "$custom" == true && "$politicas" == "branch:staging" ]]; then
  echo "✓ Ambiente staging de GitHub: existe y solo acepta la rama staging."
elif $aplicar; then
  jq -n '{deployment_branch_policy: {protected_branches: false, custom_branch_policies: true}}' |
    gh api -X PUT "repos/$REPO/environments/staging" --input - >/dev/null
  if [[ -z "$politicas" ]]; then
    gh api -X POST "repos/$REPO/environments/staging/deployment-branch-policies" \
      -f name=staging -f type=branch >/dev/null
  fi
  echo "✓ Ambiente staging de GitHub: listo, solo para la rama staging."
else
  echo "→ Haría: crear el ambiente staging de GitHub, limitado a la rama staging."
fi

# guardar_secreto NOMBRE VALOR [siempre]
guardados=""
guardar_secreto() {
  local nombre=$1 valor=$2 siempre=${3:-false}
  if tiene_secreto "$nombre" && ! $reemplazar && [[ "$siempre" != true ]]; then
    echo "· $nombre: ya existe, se conserva."
    guardados+=" $nombre"
  elif $aplicar; then
    printf '%s' "$valor" | gh secret set "$nombre" --env staging --repo "$REPO" >/dev/null
    echo "✓ $nombre: guardado en el ambiente staging."
    guardados+=" $nombre"
  else
    echo "→ Haría: guardar $nombre en el ambiente staging."
  fi
}

# --- 2. Proyecto de Supabase y su clave -----------------------------------------

if [[ -z "$ref" ]]; then
  if $aplicar; then
    clave=$(openssl rand -hex 24)
    respuesta=$(DB_PASS="$clave" ORG="$NIVEL_SUPABASE_ORG_ID" NOMBRE="$NOMBRE" REGION="$REGION" \
      jq -n '{name: env.NOMBRE, organization_id: env.ORG, region: env.REGION, db_pass: env.DB_PASS}' |
      staging_http POST "$SUPABASE_API/v1/projects" "$token") || fallar_http "crear el proyecto $NOMBRE"
    ref=$(jq -r '.id // empty' <<<"$respuesta")
    [[ -n "$ref" && "$ref" != "$PROD_REF" ]] || fallar "La API no devolvió un ref de staging válido."
    # La clave va a GitHub antes que cualquier otra cosa: si algo falla después, no se pierde.
    printf '%s' "$clave" | gh secret set STAGING_SUPABASE_DB_PASSWORD --env staging --repo "$REPO" >/dev/null
    clave=""
    guardados+=" STAGING_SUPABASE_DB_PASSWORD"
    echo "✓ Proyecto $NOMBRE creado en $REGION ($ref). Su clave quedó solo en GitHub; si la necesitas, cámbiala en el panel."
  else
    echo "→ Haría: crear el proyecto $NOMBRE en $REGION y guardar su clave (generada) en GitHub."
  fi
else
  echo "✓ Proyecto de Supabase: $NOMBRE ($ref)."
  if [[ -n "$clave_dada" ]]; then
    guardar_secreto STAGING_SUPABASE_DB_PASSWORD "$clave_dada" true
  else
    echo "· STAGING_SUPABASE_DB_PASSWORD: ya existe, se conserva."
    guardados+=" STAGING_SUPABASE_DB_PASSWORD"
  fi
fi

# --- 3. Esperar a que el proyecto responda ---------------------------------------

saludable=false
if [[ -n "$ref" ]]; then
  intentos=$ESPERA_INTENTOS
  $aplicar || intentos=1
  estado=""
  for ((i = 1; i <= intentos; i++)); do
    estado=$(staging_http GET "$SUPABASE_API/v1/projects/$ref" "$token" | jq -r '.status // empty' || true)
    if [[ "$estado" == ACTIVE_HEALTHY ]]; then
      saludable=true
      break
    fi
    if ((i < intentos)); then sleep "$ESPERA_SEGUNDOS"; fi
  done
  if ! $saludable; then
    if $aplicar; then
      fallar "El proyecto $NOMBRE todavía no responde (estado: ${estado:-desconocido}). Espera unos minutos y corre de nuevo."
    fi
    echo "! El proyecto todavía no responde (estado: ${estado:-desconocido}); los pasos que leen sus llaves quedan para después."
  fi
fi

# --- 4. Secreto de la función de reservas ----------------------------------------

if $saludable && $aplicar; then
  VALOR="$plan_obligatorio" jq -n '[{name: "BOOKINGS_REQUIRE_PLAN", value: env.VALOR}]' |
    staging_http POST "$SUPABASE_API/v1/projects/$ref/secrets" "$token" >/dev/null ||
    fallar_http "cargar BOOKINGS_REQUIRE_PLAN en la función de staging"
  echo "✓ BOOKINGS_REQUIRE_PLAN=$plan_obligatorio en la función de staging."
else
  echo "→ Haría: fijar BOOKINGS_REQUIRE_PLAN=$plan_obligatorio en la función de staging."
fi

# --- 5. Secretos y variables de GitHub -------------------------------------------

guardar_secreto STAGING_SUPABASE_ACCESS_TOKEN "$token"
if [[ -n "$ref" ]]; then
  guardar_secreto STAGING_SUPABASE_PROJECT_ID "$ref" true
else
  echo "→ Haría: guardar STAGING_SUPABASE_PROJECT_ID cuando exista el proyecto."
fi
if [[ -n "$google_id" ]]; then
  guardar_secreto STAGING_GOOGLE_CLIENT_ID "$google_id"
  guardar_secreto STAGING_GOOGLE_CLIENT_SECRET "$google_secret"
else
  for nombre in STAGING_GOOGLE_CLIENT_ID STAGING_GOOGLE_CLIENT_SECRET; do
    if tiene_secreto "$nombre"; then
      echo "· $nombre: ya existe, se conserva."
      guardados+=" $nombre"
    fi
  done
fi
if [[ -n "$correo" ]]; then
  guardar_secreto STAGING_TRAINER_EMAIL "$correo"
fi

if $aplicar; then
  gh variable set PRODUCTION_SUPABASE_PROJECT_ID --body "$PROD_REF" --repo "$REPO" >/dev/null
  echo "✓ Variable PRODUCTION_SUPABASE_PROJECT_ID: ref de producción, para que el guardia se niegue a desplegar ahí."
else
  echo "→ Haría: fijar la variable PRODUCTION_SUPABASE_PROJECT_ID con el ref de producción."
fi

# --- 6. Variables de previews en Vercel ------------------------------------------

vercel_listo=false
if [[ -z "${VERCEL_TOKEN:-}" ]]; then
  echo "! Previews de Vercel: pendiente. Define VERCEL_TOKEN para cargarlas; sin ellas no se crea la rama ni se enciende staging."
elif ! $saludable; then
  echo "→ Haría: cargar en las previews de Vercel la URL y la llave anon de staging, cuando el proyecto responda."
else
  envs=$(staging_http GET "$VERCEL_API/v10/projects/$VERCEL_PROJECT/env?slug=$VERCEL_TEAM_SLUG" "$VERCEL_TOKEN") ||
    fallar_http "leer las variables de Vercel"
  for clave_vercel in NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY; do
    compartida=$(KEY="$clave_vercel" jq -r '[.envs[] | select(.key == env.KEY)
      | (.target // []) | (if type == "array" then . else [.] end) | select(index("production") != null)] | length' <<<"$envs")
    if [[ "$compartida" != 0 ]]; then
      fallar "La variable $clave_vercel de Vercel también se usa en producción. Sepárala en el panel (una para Production y otra para Preview) y corre de nuevo; este script no toca producción."
    fi
  done
  if $aplicar; then
    anon=$(staging_http GET "$SUPABASE_API/v1/projects/$ref/api-keys?reveal=false" "$token" |
      jq -r '.[] | select(.name == "anon") | .api_key') || fallar_http "leer la llave anon de staging"
    [[ -n "$anon" ]] || fallar "No se encontró la llave anon de staging."
    url="https://$ref.supabase.co"
    for par in "NEXT_PUBLIC_SUPABASE_URL:url" "NEXT_PUBLIC_SUPABASE_ANON_KEY:anon"; do
      clave_vercel=${par%%:*}
      origen=${par#*:}
      KEY="$clave_vercel" VALOR="${!origen}" \
        jq -n '{key: env.KEY, value: env.VALOR, type: "encrypted", target: ["preview"]}' |
        staging_http POST "$VERCEL_API/v10/projects/$VERCEL_PROJECT/env?upsert=true&slug=$VERCEL_TEAM_SLUG" "$VERCEL_TOKEN" >/dev/null ||
        fallar_http "guardar $clave_vercel en las previews de Vercel"
      echo "✓ $clave_vercel: cargada solo para previews de Vercel."
    done
    anon=""
    vercel_listo=true
  else
    echo "→ Haría: cargar NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY solo para previews de Vercel."
  fi
fi

# --- 7. Rama staging --------------------------------------------------------------

rama=false
if git ls-remote --exit-code --heads origin staging >/dev/null 2>&1; then
  echo "✓ Rama staging: existe."
  rama=true
elif $aplicar && $vercel_listo; then
  git fetch -q origin main
  git push -q origin "refs/remotes/origin/main:refs/heads/staging"
  echo "✓ Rama staging: creada desde main."
  rama=true
elif $aplicar; then
  echo "! Rama staging: pendiente hasta cargar las variables de previews (si no, la primera preview se compila sin Supabase)."
else
  echo "→ Haría: crear la rama staging desde main, después de cargar las variables de previews."
fi

# --- 8. Encender staging ----------------------------------------------------------

faltan=""
for nombre in STAGING_SUPABASE_ACCESS_TOKEN STAGING_SUPABASE_PROJECT_ID STAGING_SUPABASE_DB_PASSWORD STAGING_GOOGLE_CLIENT_ID STAGING_GOOGLE_CLIENT_SECRET; do
  [[ " $guardados " == *" $nombre "* ]] || faltan+=" $nombre"
done

callback="https://${ref:-<ref-de-staging>}.supabase.co/auth/v1/callback"
if [[ " $faltan " == *" STAGING_GOOGLE_CLIENT_ID "* ]]; then
  echo
  echo "Falta el cliente OAuth de Google de staging. Créalo en Google Cloud → APIs & Services → Credentials"
  echo "con esta URL de retorno autorizada:"
  echo "  $callback"
  echo "y corre de nuevo con STAGING_GOOGLE_CLIENT_ID y STAGING_GOOGLE_CLIENT_SECRET."
fi

if [[ -z "$faltan" ]] && $vercel_listo && $rama; then
  gh variable set STAGING_ENABLED --body true --repo "$REPO" >/dev/null
  echo "✓ STAGING_ENABLED=true: staging encendido."
  echo
  echo "Siguiente paso: GitHub → Actions → Supabase Staging Deploy → Run workflow (rama staging)."
elif $aplicar; then
  echo
  echo "Staging sigue apagado: falta${faltan:- nada en GitHub}$($vercel_listo || echo ', las previews de Vercel')$($rama || echo ', la rama staging'). Corre de nuevo cuando lo tengas."
else
  echo
  echo "Nada cambió. Revisa la lista y corre con --aplicar."
fi
