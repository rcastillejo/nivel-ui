#!/usr/bin/env bash
# Ajustes de Supabase de producción declarados en supabase/config.toml (docs/ambientes.md).
# Lo corre Ricardo en su computadora, con `supabase login` en la cuenta donde está
# producción. Nunca cambia producción: solo lee y escribe archivos locales.
#
# Uso:
#   bash scripts/produccion-config.sh traer             muestra el bloque [remotes.production] que escribiría
#   bash scripts/produccion-config.sh traer --aplicar   lo escribe en config.toml y guarda los secretos aparte
#   bash scripts/produccion-config.sh comparar          compara config.toml con producción (código 2 si difieren)
#
# Los secretos quedan en config.toml como env(PRODUCTION_*) y sus valores en
# supabase/.env.produccion, que git ignora. Necesita la herramienta de Supabase 3.6.0 o más nueva.
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=scripts/staging-lib.sh
source "$here/staging-lib.sh"

# Fijos a propósito: no se toman del entorno.
PROD_REF=bmnlxwgftqrbifycrrsz
MARKER=yyyyyyyyyyyyyyyyyyyy

CONFIG=${NIVEL_CONFIG_FILE:-"$here/../supabase/config.toml"}
SECRETOS=${PRODUCCION_SECRETOS_FILE:-"$(dirname "$CONFIG")/.env.produccion"}

uso() { sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; }

modo=""
aplicar=false
for arg in "$@"; do
  case "$arg" in
    traer | comparar)
      if [[ -n "$modo" ]]; then uso >&2; exit 2; fi
      modo=$arg
      ;;
    --aplicar) aplicar=true ;;
    -h | --ayuda) uso; exit 0 ;;
    *) echo "Argumento desconocido: $arg (usa --ayuda)" >&2; exit 2 ;;
  esac
done
if [[ -z "$modo" ]]; then uso >&2; exit 2; fi
if [[ "$aplicar" == true && "$modo" != traer ]]; then
  echo "--aplicar solo sirve con traer." >&2
  exit 2
fi

if [[ -n "${CI:-}" || -n "${GITHUB_ACTIONS:-}" ]]; then
  echo "Este script se corre solo en tu computadora, nunca en CI: mostraría ajustes de producción en registros públicos." >&2
  exit 1
fi

if [[ ! -f "$CONFIG" ]]; then
  echo "No encuentro $CONFIG." >&2
  exit 1
fi

if ! command -v supabase >/dev/null 2>&1; then
  echo "Falta la herramienta de Supabase (3.6.0 o más nueva): https://supabase.com/docs/guides/local-development/cli/getting-started" >&2
  exit 1
fi
version=$(supabase --version 2>/dev/null | head -n 1 | sed -E 's/^[^0-9]*//; s/[^0-9.].*$//')
mayor=${version%%.*}
resto=${version#*.}
menor=${resto%%.*}
if [[ ! "$mayor" =~ ^[0-9]+$ || ! "$menor" =~ ^[0-9]+$ ]] || ((mayor < 3 || (mayor == 3 && menor < 6))); then
  echo "Necesitas la herramienta de Supabase 3.6.0 o más nueva (tienes ${version:-una desconocida}): trae config pull y config diff." >&2
  exit 1
fi

staging_tmp_init
trabajo="$STAGING_TMP/trabajo"
mkdir -p "$trabajo/supabase"

# El archivo sin el bloque [remotes.production] ni sus subtablas, sin líneas vacías al final.
sin_produccion() {
  awk '
    /^[[:space:]]*\[/ {
      header = $0; sub(/^[[:space:]]*\[/, "", header); sub(/\][[:space:]]*$/, "", header)
      skip = (header ~ /^remotes\.production([.]|$)/)
    }
    !skip { lines[++n] = $0 }
    END {
      while (n > 0 && lines[n] ~ /^[[:space:]]*$/) n--
      for (i = 1; i <= n; i++) print lines[i]
    }
  ' "$1"
}

# Claves que guardan secretos: van como env(PRODUCTION_*) y nunca con su valor.
es_secreto() {
  local seccion=$1 clave=$2
  [[ "$clave" =~ ^(secret|secrets|password|pass|key|token|[a-z0-9_]+_(secret|secrets|password|key|token))$ ]] && return 0
  [[ "$clave" == client_id && "$seccion" == remotes.production.auth.external.* ]] && return 0
  return 1
}

nombre_secreto() {
  local seccion=${1#remotes.production} clave=$2
  seccion=${seccion#.}
  if [[ -n "$seccion" ]]; then
    printf 'PRODUCTION_%s_%s' "$(tr '[:lower:].-' '[:upper:]__' <<<"$seccion")" "$(tr '[:lower:]' '[:upper:]' <<<"$clave")"
  else
    printf 'PRODUCTION_%s' "$(tr '[:lower:]' '[:upper:]' <<<"$clave")"
  fi
}

traer() {
  sin_produccion "$CONFIG" >"$trabajo/supabase/config.toml"

  echo "Traigo los ajustes de producción ($PROD_REF) a una copia temporal; producción no cambia."
  if ! (cd "$trabajo" && supabase config pull "--remote=$PROD_REF" --remote-label=production --workdir "$trabajo" --yes --force) \
    >"$STAGING_TMP/pull.log" 2>&1; then
    # El registro puede traer valores de producción: no se muestra.
    echo "No pude traer los ajustes. Revisa que iniciaste sesión con la cuenta donde está producción (supabase login) y vuelve a intentar." >&2
    exit 1
  fi

  local bloque="$STAGING_TMP/bloque" secretos="$STAGING_TMP/secretos"
  : >"$bloque"
  : >"$secretos"
  local seccion="" incluir=false marcador=false excluidas="" faltan="" linea clave valor nombre en_lista=false
  while IFS= read -r linea || [[ -n "$linea" ]]; do
    if [[ "$linea" =~ ^[[:space:]]*\[([^]]+)\][[:space:]]*$ ]]; then
      seccion=$(sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//' <<<"${BASH_REMATCH[1]}")
      if [[ "$seccion" =~ ^remotes\.production(\.(auth|api|storage)(\..*)?)?$ ]]; then
        incluir=true
        [[ -s "$bloque" ]] && echo >>"$bloque"
        echo "[$seccion]" >>"$bloque"
      else
        incluir=false
        [[ "$seccion" == remotes.production.* ]] && excluidas="$excluidas $seccion"
      fi
      continue
    fi
    [[ "$incluir" == true ]] || continue
    [[ -z "${linea//[[:space:]]/}" ]] && continue
    if [[ "$linea" == *'"""'* || "$linea" == *"'''"* ]]; then
      echo "La sección [$seccion] trae un texto de varias líneas que este script no sabe revisar. No escribí nada; cópiala a mano si hace falta." >&2
      exit 1
    fi
    # Continuación de una lista de varias líneas: solo textos entre comillas.
    if [[ "$en_lista" == true ]]; then
      if [[ ! "$linea" =~ ^[[:space:]]*(\"[^\"\\]*\"[[:space:]]*,?[[:space:]]*)*\]?[[:space:]]*$ ]]; then
        echo "Una lista de [$seccion] tiene un formato que este script no sabe revisar. No escribí nada; cópiala a mano si hace falta." >&2
        exit 1
      fi
      [[ "$linea" =~ \][[:space:]]*$ ]] && en_lista=false
      echo "$linea" >>"$bloque"
      continue
    fi
    # Solo `clave = valor` con clave simple: una tabla inline o una clave con punto o comillas podría esconder un secreto.
    if [[ ! "$linea" =~ ^[[:space:]]*([A-Za-z0-9_]+)[[:space:]]*=[[:space:]]*([^{[:space:]].*)$ ]]; then
      echo "Una línea de [$seccion] tiene un formato que este script no sabe revisar (tabla inline o clave con punto o comillas). No escribí nada; cópiala a mano si hace falta." >&2
      exit 1
    fi
    clave=${BASH_REMATCH[1]}
    valor=$(sed -E 's/[[:space:]]+$//' <<<"${BASH_REMATCH[2]}")
    if [[ "$valor" == \[* && ! "$valor" =~ \][[:space:]]*$ ]]; then
      if es_secreto "$seccion" "$clave"; then
        echo "[$seccion].$clave es un secreto en forma de lista; este script no sabe guardarlo. No escribí nada." >&2
        exit 1
      fi
      en_lista=true
      echo "$clave = $valor" >>"$bloque"
      continue
    fi
    if [[ "$seccion" == remotes.production && "$clave" == project_id ]]; then
      echo "project_id = \"$MARKER\"" >>"$bloque"
      marcador=true
      continue
    fi
    if es_secreto "$seccion" "$clave"; then
      nombre=$(nombre_secreto "$seccion" "$clave")
      echo "$clave = \"env($nombre)\"" >>"$bloque"
      if [[ "$valor" =~ ^\"env\([A-Za-z0-9_]+\)\"$ ]]; then
        faltan="$faltan $nombre"
      else
        [[ "$valor" =~ ^\"(.*)\"$ ]] && valor=${BASH_REMATCH[1]}
        printf '%s=%s\n' "$nombre" "$valor" >>"$secretos"
      fi
      continue
    fi
    echo "$clave = $valor" >>"$bloque"
  done <"$trabajo/supabase/config.toml"

  if [[ "$marcador" != true ]]; then
    echo "La herramienta no escribió el bloque [remotes.production]. No escribí nada." >&2
    exit 1
  fi

  local nuevo="$STAGING_TMP/config.toml"
  {
    sin_produccion "$CONFIG"
    echo
    echo "# Ajustes de producción traídos con scripts/produccion-config.sh (docs/ambientes.md)."
    echo "# El project_id es un marcador: ningún flujo de CI elige este bloque."
    echo "# Los secretos van como env(PRODUCTION_*); sus valores viven en supabase/.env.produccion (ignorado por git)."
    cat "$bloque"
  } >"$nuevo"

  echo
  if diff -u --label "supabase/config.toml (actual)" --label "supabase/config.toml (con producción)" "$CONFIG" "$nuevo"; then
    echo "El archivo ya tiene estos ajustes de producción."
  fi
  echo
  [[ -n "$excluidas" ]] && echo "No se guardan en el archivo (solo auth, api y storage):$excluidas"
  [[ -s "$secretos" ]] && echo "Secretos que irían a $(basename "$SECRETOS"): $(cut -d= -f1 "$secretos" | tr '\n' ' ')"
  [[ -n "$faltan" ]] && echo "Sin valor conocido; cópialo del panel a $(basename "$SECRETOS"):$faltan"

  if [[ "$aplicar" != true ]]; then
    echo
    echo "Solo mostré los cambios; no escribí nada. Para escribirlos: bash scripts/produccion-config.sh traer --aplicar"
    return 0
  fi

  if [[ -s "$secretos" ]] && ! git -C "$(dirname "$SECRETOS")" check-ignore -q "$SECRETOS"; then
    echo "git no ignora $SECRETOS; no escribo secretos ahí. No cambié nada." >&2
    exit 1
  fi

  if [[ -s "$secretos" ]]; then
    local combinados="$STAGING_TMP/secretos-combinados" nombres
    nombres=$(cut -d= -f1 "$secretos")
    : >"$combinados"
    if [[ -f "$SECRETOS" ]]; then
      while IFS= read -r linea || [[ -n "$linea" ]]; do
        if ! grep -qxF "${linea%%=*}" <<<"$nombres"; then echo "$linea" >>"$combinados"; fi
      done <"$SECRETOS"
    fi
    cat "$secretos" >>"$combinados"
    # Archivo nuevo en la misma carpeta y luego mv: no sigue un enlace ni deja los secretos con otro permiso.
    local nuevo_secretos
    nuevo_secretos=$(umask 077 && mktemp "$(dirname "$SECRETOS")/.env.produccion.XXXXXX")
    cat "$combinados" >"$nuevo_secretos"
    chmod 600 "$nuevo_secretos"
    mv -f "$nuevo_secretos" "$SECRETOS"
  fi
  cat "$nuevo" >"$CONFIG"

  echo
  echo "Listo: escribí el bloque [remotes.production] en supabase/config.toml."
  echo "Revisa el cambio con git diff, confirma con: bash scripts/produccion-config.sh comparar"
  echo "y súbelo con un PR. No subas $(basename "$SECRETOS")."
}

comparar() {
  if ! grep -qE '^[[:space:]]*\[remotes\.production\][[:space:]]*$' "$CONFIG"; then
    echo "supabase/config.toml no tiene el bloque [remotes.production]. Primero corre: bash scripts/produccion-config.sh traer --aplicar" >&2
    exit 1
  fi
  cp "$CONFIG" "$trabajo/supabase/config.toml"

  local faltan="" nombre
  while IFS= read -r nombre; do
    [[ -z "$nombre" ]] && continue
    if [[ ! -f "$SECRETOS" ]] || ! grep -q "^$nombre=" "$SECRETOS"; then faltan="$faltan $nombre"; fi
  done < <(grep -oE 'env\(PRODUCTION_[A-Z0-9_]+\)' "$CONFIG" | sed -E 's/^env\((.*)\)$/\1/' | sort -u)
  if [[ -n "$faltan" ]]; then
    echo "Faltan valores en $(basename "$SECRETOS"):$faltan. La comparación marcará esos campos."
  fi

  echo "Comparo supabase/config.toml con producción ($PROD_REF); nada cambia."
  echo
  local codigo=0
  (
    if [[ -f "$SECRETOS" ]]; then
      while IFS= read -r linea || [[ -n "$linea" ]]; do
        [[ "$linea" =~ ^(PRODUCTION_[A-Z0-9_]+)=(.*)$ ]] || continue
        export "${BASH_REMATCH[1]}=${BASH_REMATCH[2]}"
      done <"$SECRETOS"
    fi
    export SUPABASE_REMOTES_PRODUCTION_PROJECT_ID="$PROD_REF"
    cd "$trabajo"
    exec supabase config diff "--remote=$PROD_REF" --workdir "$trabajo" --exit-code
  ) || codigo=$?

  echo
  case "$codigo" in
    0) echo "El archivo y producción coinciden." ;;
    2)
      echo "Hay diferencias entre el archivo y producción (arriba)."
      echo "Si el cambio del panel es el bueno, corre traer --aplicar; si no, deshazlo en el panel."
      exit 2
      ;;
    *)
      echo "No pude comparar. Revisa que iniciaste sesión con la cuenta donde está producción (supabase login)." >&2
      exit 1
      ;;
  esac
}

"$modo"
