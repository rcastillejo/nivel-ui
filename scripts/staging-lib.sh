# shellcheck shell=bash
# Funciones compartidas por los scripts de staging (staging-preparar.sh,
# staging-revisar.sh y staging-entrenador.sh). Compatible con bash 3.2 (macOS).
#
# Los tokens nunca van como argumentos de un comando (se verían en la lista de
# procesos): staging_http los escribe en un archivo de configuración de curl con
# permisos 600, dentro de un directorio temporal privado que se borra al salir.
# Las respuestas de las APIs nunca se escriben en disco.

# Crea el directorio temporal privado y lo borra al terminar el script.
staging_tmp_init() {
  STAGING_TMP=$(mktemp -d)
  chmod 700 "$STAGING_TMP"
  trap 'rm -r -f "$STAGING_TMP"' EXIT
}

# staging_http MÉTODO URL TOKEN
# Con un método distinto de GET, el cuerpo JSON se lee de la entrada estándar.
# Imprime el cuerpo de la respuesta y devuelve 0 si el código HTTP es 2xx; si no,
# devuelve 1 sin imprimir nada. El código queda disponible con staging_http_status.
staging_http() {
  local method=$1 url=$2 token=$3
  local cfg="$STAGING_TMP/curl.cfg" respuesta status
  if ! staging_token_valido "$token"; then
    printf '000' >"$STAGING_TMP/status"
    return 1
  fi
  (umask 077 && printf 'header = "Authorization: Bearer %s"\n' "$token" >"$cfg")
  if [[ "$method" == GET ]]; then
    respuesta=$(curl -sS -K "$cfg" -X GET -o - -w '\n%{http_code}' "$url" </dev/null) || respuesta=$'\n000'
  else
    respuesta=$(curl -sS -K "$cfg" -X "$method" -H 'Content-Type: application/json' \
      --data-binary @- -o - -w '\n%{http_code}' "$url") || respuesta=$'\n000'
  fi
  rm -f "$cfg"
  status=${respuesta##*$'\n'}
  printf '%s' "$status" >"$STAGING_TMP/status"
  if [[ "$status" =~ ^2[0-9][0-9]$ ]]; then
    printf '%s' "${respuesta%$'\n'*}"
    return 0
  fi
  return 1
}

# Código HTTP de la última llamada de staging_http.
staging_http_status() {
  cat "$STAGING_TMP/status" 2>/dev/null || printf '000'
}

# staging_gh_leer RUTA [JQ]
# Lee la API de GitHub. Un 404 cuenta como vacío; cualquier otro error detiene el
# script con el mensaje de gh, para no confundir un fallo con «no existe».
staging_gh_leer() {
  local ruta=$1 filtro=${2:-} err="$STAGING_TMP/gh-error" salida
  if [[ -n "$filtro" ]]; then
    salida=$(gh api "$ruta" --jq "$filtro" 2>"$err") && { printf '%s' "$salida"; return 0; }
  else
    salida=$(gh api "$ruta" 2>"$err") && { printf '%s' "$salida"; return 0; }
  fi
  if grep -q 'HTTP 404' "$err"; then
    return 0
  fi
  echo "✗ No se pudo leer $ruta en GitHub: $(head -c 300 "$err")" >&2
  exit 1
}

# Devuelve 0 si el texto parece un correo. Solo letras ASCII, números y . _ % + -,
# sin comillas ni espacios: así puede ir dentro de un literal SQL sin escaparlo.
staging_correo_valido() {
  local patron='^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'
  # Además del patrón, solo caracteres ASCII de la lista, sea cual sea el idioma del sistema.
  [[ "$1" =~ $patron && "$1" != *[!ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._%+@-]* ]]
}

# Devuelve 0 si el texto tiene la forma de un ref de proyecto de Supabase (20 letras
# minúsculas). Así un valor con / ? # o .. no puede desviar una URL a otro proyecto.
staging_ref_valido() {
  [[ ${#1} -eq 20 && "$1" != *[!abcdefghijklmnopqrstuvwxyz]* ]]
}

# Devuelve 0 si el texto puede ser un token (sin comillas, espacios ni saltos de línea).
staging_token_valido() {
  [[ -n "$1" && "$1" != *[!ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._-]* ]]
}

# staging_pedir_secreto VARIABLE "descripción"
# Si la variable está vacía y hay una terminal, la pide sin mostrar lo que se escribe.
# No la exporta: solo la usa este script.
staging_pedir_secreto() {
  local nombre=$1 texto=$2 valor
  if [[ -z "${!nombre:-}" && -t 0 ]]; then
    printf '%s (%s, no se muestra): ' "$texto" "$nombre" >&2
    IFS= read -rs valor || valor=""
    printf '\n' >&2
    printf -v "$nombre" '%s' "$valor"
  fi
}
