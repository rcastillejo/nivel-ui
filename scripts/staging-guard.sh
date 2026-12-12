#!/usr/bin/env bash
# Guardia de staging: corre antes de cualquier comando de Supabase CLI en el
# workflow supabase-staging.yml.
#
# Uso:
#   bash scripts/staging-guard.sh [--need-db-password] [--check-config]
#
# Variables (las entrega el workflow; nunca se imprimen sus valores):
#   STAGING_SUPABASE_PROJECT_ID    — ref del proyecto de staging (obligatoria)
#   STAGING_SUPABASE_ACCESS_TOKEN  — token de la cuenta de Nivel (obligatoria)
#   STAGING_SUPABASE_DB_PASSWORD   — clave de la base de staging (con --need-db-password)
#   PRODUCTION_SUPABASE_PROJECT_ID — ref de producción (variable de repo)
#   SUPABASE_PROJECT_ID            — secreto de producción, si es visible desde staging
#
# Con --check-config, antes de `supabase config push` (ajustes de staging en
# supabase/config.toml, bloque [remotes.staging]):
#   SUPABASE_REMOTES_STAGING_PROJECT_ID — debe ser el ref de staging, para que el CLI
#                                         use el bloque y no los valores locales de la base
#   STAGING_CONFIG_FILE                 — otro config.toml (solo pruebas)
#   STAGING_*  referenciados con env()  — cada secreto que el bloque nombra debe existir
#
# Falla si falta una credencial de staging, si no conoce el ref de producción o
# si el ref de staging es el de producción. Así staging nunca despliega a ciegas
# ni contra producción. Con --check-config también falla si el bloque de staging
# falta, no queda seleccionado, usa el ref de producción, hay otro remoto o falta
# un secreto que el bloque referencia.
set -euo pipefail

need_db_password=false
check_config=false
for arg in "$@"; do
  case "$arg" in
    --need-db-password) need_db_password=true ;;
    --check-config) check_config=true ;;
    *) echo "::error::Argumento desconocido: $arg" >&2; exit 2 ;;
  esac
done

missing=()
[[ -n "${STAGING_SUPABASE_PROJECT_ID:-}" ]] || missing+=("STAGING_SUPABASE_PROJECT_ID")
[[ -n "${STAGING_SUPABASE_ACCESS_TOKEN:-}" ]] || missing+=("STAGING_SUPABASE_ACCESS_TOKEN")
if [[ "$need_db_password" == true && -z "${STAGING_SUPABASE_DB_PASSWORD:-}" ]]; then
  missing+=("STAGING_SUPABASE_DB_PASSWORD")
fi

if (( ${#missing[@]} > 0 )); then
  echo "::error::Staging está encendido pero faltan secretos del ambiente staging: ${missing[*]}" >&2
  exit 1
fi

production_refs=()
[[ -n "${PRODUCTION_SUPABASE_PROJECT_ID:-}" ]] && production_refs+=("$PRODUCTION_SUPABASE_PROJECT_ID")
[[ -n "${SUPABASE_PROJECT_ID:-}" ]] && production_refs+=("$SUPABASE_PROJECT_ID")

if (( ${#production_refs[@]} == 0 )); then
  echo "::error::No se conoce el ref de producción. Define la variable de repositorio PRODUCTION_SUPABASE_PROJECT_ID para que staging pueda comprobar que no apunta a producción." >&2
  exit 1
fi

for production_ref in "${production_refs[@]}"; do
  if [[ "$STAGING_SUPABASE_PROJECT_ID" == "$production_ref" ]]; then
    echo "::error::STAGING_SUPABASE_PROJECT_ID apunta al proyecto de producción. Staging no despliega ahí." >&2
    exit 1
  fi
done

# Un ref de Supabase son 20 letras minúsculas. Así un valor con / ? # o .. no puede
# pasar la comparación de arriba y aun así llevar las llamadas a producción.
if [[ ${#STAGING_SUPABASE_PROJECT_ID} -ne 20 || "$STAGING_SUPABASE_PROJECT_ID" == *[!abcdefghijklmnopqrstuvwxyz]* ]]; then
  echo "::error::STAGING_SUPABASE_PROJECT_ID no tiene la forma de un ref de Supabase (20 letras minúsculas)." >&2
  exit 1
fi

if [[ "$check_config" == true ]]; then
  config_file="${STAGING_CONFIG_FILE:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/supabase/config.toml}"
  if [[ ! -f "$config_file" ]]; then
    echo "::error::No existe el archivo de configuración de Supabase: $config_file" >&2
    exit 1
  fi

  # Cabeceras [remotes.<nombre>...] declaradas en el archivo.
  remote_names=$(sed -n -E 's/^[[:space:]]*\[remotes\.([A-Za-z0-9_-]+).*\][[:space:]]*$/\1/p' "$config_file" | sort -u)
  if ! grep -qx 'staging' <<<"$remote_names"; then
    echo "::error::supabase/config.toml no declara el bloque [remotes.staging]; no hay ajustes de staging que aplicar." >&2
    exit 1
  fi
  other_remotes=$(grep -vx 'staging' <<<"$remote_names" || true)
  if [[ -n "$other_remotes" ]]; then
    echo "::error::supabase/config.toml declara remotos distintos de staging: $(sed 's/^/remotes./' <<<"$other_remotes" | tr '\n' ' '). Producción no se configura desde el repo." >&2
    exit 1
  fi

  if [[ "${SUPABASE_REMOTES_STAGING_PROJECT_ID:-}" != "$STAGING_SUPABASE_PROJECT_ID" ]]; then
    echo "::error::SUPABASE_REMOTES_STAGING_PROJECT_ID debe ser el ref de staging para que el CLI use el bloque [remotes.staging] y no los valores locales." >&2
    exit 1
  fi

  # Líneas dentro de [remotes.staging] y sus subtablas.
  staging_block=$(awk '
    /^[[:space:]]*\[/ { inside = ($0 ~ /^[[:space:]]*\[remotes\.staging([.\]])/) ; next }
    inside { print }
  ' "$config_file")

  placeholder=$(sed -n -E 's/^[[:space:]]*project_id[[:space:]]*=[[:space:]]*"([^"]*)".*$/\1/p' <<<"$staging_block" | head -n 1)
  for production_ref in "${production_refs[@]}"; do
    if [[ "$placeholder" == "$production_ref" ]]; then
      echo "::error::El bloque [remotes.staging] usa el ref de producción como project_id." >&2
      exit 1
    fi
  done

  missing_env=()
  while IFS= read -r name; do
    [[ -z "$name" ]] && continue
    [[ -n "${!name:-}" ]] || missing_env+=("$name")
  done < <(grep -oE 'env\([A-Za-z_][A-Za-z0-9_]*\)' <<<"$staging_block" | sed -E 's/^env\((.*)\)$/\1/' | sort -u)

  if (( ${#missing_env[@]} > 0 )); then
    echo "::error::El bloque [remotes.staging] referencia secretos que no están definidos en el ambiente staging: ${missing_env[*]}" >&2
    exit 1
  fi

  echo "::notice::Bloque [remotes.staging] listo para aplicar."
fi

echo "::notice::Credenciales de staging presentes y distintas de producción."
