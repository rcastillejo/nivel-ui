#!/usr/bin/env bash
# Guardia de staging: corre antes de cualquier comando de Supabase CLI en el
# workflow supabase-staging.yml.
#
# Uso:
#   bash scripts/staging-guard.sh [--need-db-password]
#
# Variables (las entrega el workflow; nunca se imprimen sus valores):
#   STAGING_SUPABASE_PROJECT_ID    — ref del proyecto de staging (obligatoria)
#   STAGING_SUPABASE_ACCESS_TOKEN  — token de la cuenta de Nivel (obligatoria)
#   STAGING_SUPABASE_DB_PASSWORD   — clave de la base de staging (con --need-db-password)
#   PRODUCTION_SUPABASE_PROJECT_ID — ref de producción (variable de repo)
#   SUPABASE_PROJECT_ID            — secreto de producción, si es visible desde staging
#
# Falla si falta una credencial de staging, si no conoce el ref de producción o
# si el ref de staging es el de producción. Así staging nunca despliega a ciegas
# ni contra producción.
set -euo pipefail

need_db_password=false
for arg in "$@"; do
  case "$arg" in
    --need-db-password) need_db_password=true ;;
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

echo "::notice::Credenciales de staging presentes y distintas de producción."
