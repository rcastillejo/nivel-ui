#!/usr/bin/env bash
# Revisión de solo lectura antes de preparar staging (docs/ambientes.md, fase 0).
# Lo corre Ricardo en su computadora. No escribe nada, no usa la CLI de Supabase
# y nunca enlaza el repo a un proyecto. Muestra nombres, nunca valores.
#
# Uso: bash scripts/staging-revisar.sh
# Entradas opcionales:
#   PRODUCCION_SUPABASE_TOKEN  token de la cuenta actual, para comparar las migraciones
#                              de producción con las del repo
#   VERCEL_TOKEN               token de Vercel, para listar las variables y sus ambientes
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=scripts/staging-lib.sh
source "$here/staging-lib.sh"

for arg in "$@"; do
  case "$arg" in
    -h | --ayuda) sed -n '2,11p' "$0"; exit 0 ;;
    *) echo "Argumento desconocido: $arg (este script solo lee; usa --ayuda)" >&2; exit 2 ;;
  esac
done

REPO=${GITHUB_REPO:-rcastillejo/nivel-ui}
PROD_REF=${PRODUCTION_SUPABASE_PROJECT_ID:-bmnlxwgftqrbifycrrsz}
VERCEL_PROJECT=${VERCEL_PROJECT:-nivel-ui}
VERCEL_TEAM_SLUG=${VERCEL_TEAM_SLUG:-ricardocastillejo-2326s-projects}
SUPABASE_API=${SUPABASE_API_URL:-https://api.supabase.com}
VERCEL_API=${VERCEL_API_URL:-https://api.vercel.com}
MIGRACIONES=${MIGRACIONES_DIR:-"$here/../supabase/migrations"}

staging_tmp_init
pendientes=""

echo "Revisión de solo lectura (no cambia nada)."
echo

# --- GitHub: dónde están los secretos de producción -------------------------------

echo "GitHub ($REPO):"
repo_secretos=$(gh api "repos/$REPO/actions/secrets" --jq '.secrets[].name' 2>/dev/null || true)
ambientes=$(gh api "repos/$REPO/environments" --jq '.environments[].name' 2>/dev/null || true)
for nombre in SUPABASE_ACCESS_TOKEN SUPABASE_PROJECT_ID SUPABASE_DB_PASSWORD; do
  lugares=""
  grep -qx "$nombre" <<<"$repo_secretos" && lugares+=", repositorio"
  while IFS= read -r ambiente; do
    [[ -n "$ambiente" ]] || continue
    if gh api "repos/$REPO/environments/$ambiente/secrets" --jq '.secrets[].name' 2>/dev/null | grep -qx "$nombre"; then
      lugares+=", ambiente $ambiente"
    fi
  done <<<"$ambientes"
  echo "  $nombre: ${lugares#, }"
  [[ -n "$lugares" ]] || echo "    (no aparece; revisa la configuración del repo)"
done
variables=$(gh api "repos/$REPO/actions/variables" --jq '.variables[].name' 2>/dev/null || true)
for nombre in PRODUCTION_SUPABASE_PROJECT_ID STAGING_ENABLED; do
  if grep -qx "$nombre" <<<"$variables"; then
    echo "  Variable $nombre: existe."
  else
    echo "  Variable $nombre: todavía no existe (la crea staging-preparar.sh)."
  fi
done
echo

# --- Vercel: variables y a qué ambientes llegan -----------------------------------

echo "Vercel ($VERCEL_PROJECT):"
if [[ -z "${VERCEL_TOKEN:-}" ]]; then
  echo "  Pendiente: define VERCEL_TOKEN para listar las variables."
  pendientes+=" VERCEL_TOKEN"
elif envs=$(staging_http GET "$VERCEL_API/v10/projects/$VERCEL_PROJECT/env?slug=$VERCEL_TEAM_SLUG" "$VERCEL_TOKEN"); then
  lineas=$(jq -r '.envs[]
    | ((.target // []) | if type == "array" then . else [.] end) as $t
    | "  \(.key): \($t | join(", "))\(if .gitBranch then " (rama \(.gitBranch))" else "" end)"
      + (if ($t | index("production")) and (($t | length) > 1) then " — compartida con producción; sepárala antes de preparar staging" else "" end)' <<<"$envs")
  if [[ -n "$lineas" ]]; then echo "$lineas"; else echo "  (sin variables)"; fi
else
  echo "  No se pudieron leer las variables (HTTP $(staging_http_status))."
fi
echo

# --- Supabase: migraciones de producción contra el repo ----------------------------

echo "Migraciones de producción ($PROD_REF) contra el repo:"
if [[ -z "${PRODUCCION_SUPABASE_TOKEN:-}" ]]; then
  echo "  Pendiente: define PRODUCCION_SUPABASE_TOKEN (token de la cuenta actual) para compararlas."
  pendientes+=" PRODUCCION_SUPABASE_TOKEN"
elif remotas=$(staging_http GET "$SUPABASE_API/v1/projects/$PROD_REF/database/migrations" "$PRODUCCION_SUPABASE_TOKEN"); then
  remotas=$(jq -r '.[].version' <<<"$remotas" | sort)
  locales=$(find "$MIGRACIONES" -maxdepth 1 -name '*.sql' -exec basename {} \; | cut -d_ -f1 | sort)
  faltan=$(comm -23 <(echo "$locales") <(echo "$remotas") | grep . || true)
  sobran=$(comm -13 <(echo "$locales") <(echo "$remotas") | grep . || true)
  if [[ -z "$faltan" && -z "$sobran" ]]; then
    echo "  Las $(grep -c . <<<"$locales") migraciones coinciden."
  else
    [[ -z "$faltan" ]] || { echo "  En el repo pero no en producción:"; sed 's/^/    /' <<<"$faltan"; }
    [[ -z "$sobran" ]] || { echo "  En producción pero no en el repo:"; sed 's/^/    /' <<<"$sobran"; }
  fi
else
  echo "  No se pudieron leer (HTTP $(staging_http_status))."
fi

if [[ -n "$pendientes" ]]; then
  echo
  echo "Para completar la revisión, define:$pendientes"
fi
