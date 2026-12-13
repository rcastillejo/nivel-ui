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

  # Cabeceras de remotos escritas solo como [remotes.<nombre>...]: con espacios, comillas o como tabla
  # [remotes] el CLI las leería, pero esta guardia no las vería.
  odd_headers=$(grep -nE '^[[:space:]]*\[[^]]*remotes' "$config_file" |
    grep -vE '^[0-9]+:[[:space:]]*\[remotes\.[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*\][[:space:]]*(#.*)?$' | cut -d: -f1 | tr '\n' ' ' || true)
  if [[ -n "$odd_headers" ]]; then
    echo "::error::supabase/config.toml escribe una cabecera de remoto con espacios, comillas o como [remotes] (líneas $odd_headers); usa la forma [remotes.<nombre>]." >&2
    exit 1
  fi

  # Cabeceras [remotes.<nombre>...] declaradas en el archivo.
  remote_names=$(sed -n -E 's/^[[:space:]]*\[remotes\.([A-Za-z0-9_-]+).*\][[:space:]]*$/\1/p' "$config_file" | sort -u)
  if ! grep -qx 'staging' <<<"$remote_names"; then
    echo "::error::supabase/config.toml no declara el bloque [remotes.staging]; no hay ajustes de staging que aplicar." >&2
    exit 1
  fi
  other_remotes=$(grep -vxE 'staging|production' <<<"$remote_names" || true)
  if [[ -n "$other_remotes" ]]; then
    echo "::error::supabase/config.toml declara remotos distintos de staging y production: $(sed 's/^/remotes./' <<<"$other_remotes" | tr '\n' ' ')." >&2
    exit 1
  fi

  # El bloque de producción nunca se elige en CI: solo la máquina de Ricardo lo asocia
  # a producción (scripts/produccion-config.sh comparar).
  if [[ -n "${SUPABASE_REMOTES_PRODUCTION_PROJECT_ID:-}" ]]; then
    echo "::error::SUPABASE_REMOTES_PRODUCTION_PROJECT_ID no puede estar definida en CI: elegiría el bloque [remotes.production]." >&2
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

  if grep -qx 'production' <<<"$remote_names"; then
    # Líneas del bloque [remotes.production] y sus subtablas, como "sección<TAB>línea".
    production_lines=$(awk '
      /^[[:space:]]*\[/ {
        header = $0; sub(/^[[:space:]]*\[/, "", header); sub(/\][[:space:]]*$/, "", header)
        inside = (header ~ /^remotes\.production([.]|$)/)
        if (inside) print header "\t"
        next
      }
      inside && NF { print header "\t" $0 }
    ' "$config_file")

    bad_sections=$(cut -f1 <<<"$production_lines" | sort -u | grep -vE '^remotes\.production(\.(auth|api|storage)(\..*)?)?$' || true)
    if [[ -n "$bad_sections" ]]; then
      echo "::error::El bloque [remotes.production] solo puede declarar ajustes de auth, api y storage; sobran: $(tr '\n' ' ' <<<"$bad_sections")." >&2
      exit 1
    fi

    production_marker=$(awk -F'\t' '$1 == "remotes.production" { print $2 }' <<<"$production_lines" |
      sed -n -E 's/^[[:space:]]*project_id[[:space:]]*=[[:space:]]*"([^"]*)".*$/\1/p' | head -n 1)
    if [[ ${#production_marker} -ne 20 || "$production_marker" == *[!abcdefghijklmnopqrstuvwxyz]* ]]; then
      echo "::error::El bloque [remotes.production] necesita un project_id marcador de 20 letras minúsculas." >&2
      exit 1
    fi
    for forbidden in "${production_refs[@]}" "$placeholder" "$STAGING_SUPABASE_PROJECT_ID"; do
      if [[ "$production_marker" == "$forbidden" ]]; then
        echo "::error::El bloque [remotes.production] debe usar un marcador propio, no un ref real ni el marcador de staging." >&2
        exit 1
      fi
    done

    # Formato simple: `clave = valor` con clave sin punto ni comillas, sin tablas inline ni escapes \u, y
    # listas de varias líneas solo con textos. Así ningún secreto ni ref queda fuera de la revisión.
    in_list=false
    while IFS=$'\t' read -r section line; do
      [[ -z "$line" || "$line" =~ ^[[:space:]]*# ]] && continue
      if [[ "$line" == *'\u'* || "$line" == *'\U'* ]]; then
        echo "::error::$section en [remotes.production] usa un escape \\u; escribe el texto tal cual." >&2
        exit 1
      fi
      if [[ "$in_list" == true ]]; then
        if [[ ! "$line" =~ ^[[:space:]]*(\"[^\"\\]*\"[[:space:]]*,?[[:space:]]*)*\]?[[:space:]]*$ ]]; then
          echo "::error::$section en [remotes.production] tiene una lista con un formato no permitido." >&2
          exit 1
        fi
        [[ "$line" =~ \][[:space:]]*$ ]] && in_list=false
        continue
      fi
      if [[ ! "$line" =~ ^[[:space:]]*[A-Za-z0-9_]+[[:space:]]*=[[:space:]]*[^{[:space:]] ]]; then
        echo "::error::$section en [remotes.production] tiene una línea con tabla inline o clave con punto o comillas; usa \`clave = valor\`." >&2
        exit 1
      fi
      [[ "$line" =~ =[[:space:]]*\[[^]]*$ ]] && in_list=true
    done <<<"$production_lines"

    # Secretos: solo referencias env(PRODUCTION_*). Se nombra la clave, nunca el valor.
    while IFS=$'\t' read -r section line; do
      [[ -z "$line" ]] && continue
      key=$(sed -n -E 's/^[[:space:]]*([A-Za-z0-9_]+)[[:space:]]*=.*$/\1/p' <<<"$line")
      [[ -z "$key" ]] && continue
      is_secret=false
      if [[ "$key" =~ ^(secret|secrets|password|pass|key|token|[a-z0-9_]+_(secret|secrets|password|key|token))$ ]]; then
        is_secret=true
      elif [[ "$key" == client_id && "$section" == remotes.production.auth.external.* ]]; then
        is_secret=true
      fi
      if [[ "$is_secret" == true && ! "$line" =~ ^[[:space:]]*[A-Za-z0-9_]+[[:space:]]*=[[:space:]]*\"env\(PRODUCTION_[A-Z0-9_]+\)\"[[:space:]]*$ ]]; then
        echo "::error::$section.$key en [remotes.production] debe ser una referencia env(PRODUCTION_...), no un valor." >&2
        exit 1
      fi
    done <<<"$production_lines"
  fi

  echo "::notice::Bloque [remotes.staging] listo para aplicar."
fi

echo "::notice::Credenciales de staging presentes y distintas de producción."
