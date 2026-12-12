# shellcheck shell=bash
# Funciones compartidas por los scripts de staging (staging-preparar.sh,
# staging-revisar.sh y staging-entrenador.sh). Compatible con bash 3.2 (macOS).
#
# Los tokens nunca van como argumentos de un comando (se verían en la lista de
# procesos): staging_http los escribe en un archivo de configuración de curl con
# permisos 600, dentro de un directorio temporal privado que se borra al salir.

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
  local cfg="$STAGING_TMP/curl.cfg" out="$STAGING_TMP/respuesta" status
  (umask 077 && printf 'header = "Authorization: Bearer %s"\n' "$token" >"$cfg")
  : >"$out"
  if [[ "$method" == GET ]]; then
    status=$(curl -sS -K "$cfg" -X GET -o "$out" -w '%{http_code}' "$url" </dev/null) || status=000
  else
    status=$(curl -sS -K "$cfg" -X "$method" -H 'Content-Type: application/json' \
      --data-binary @- -o "$out" -w '%{http_code}' "$url") || status=000
  fi
  rm -f "$cfg"
  printf '%s' "$status" >"$STAGING_TMP/status"
  if [[ "$status" =~ ^2[0-9][0-9]$ ]]; then
    cat "$out"
    : >"$out"
    return 0
  fi
  : >"$out"
  return 1
}

# Código HTTP de la última llamada de staging_http.
staging_http_status() {
  cat "$STAGING_TMP/status" 2>/dev/null || printf '000'
}

# Devuelve 0 si el texto parece un correo. Solo letras, números y . _ % + -,
# sin comillas ni espacios: así puede ir dentro de un literal SQL sin escaparlo.
staging_correo_valido() {
  local patron='^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'
  [[ "$1" =~ $patron ]]
}

# staging_pedir_secreto VARIABLE "descripción"
# Si la variable está vacía y hay una terminal, la pide sin mostrar lo que se escribe.
staging_pedir_secreto() {
  local nombre=$1 texto=$2 valor
  if [[ -z "${!nombre:-}" && -t 0 ]]; then
    printf '%s (%s, no se muestra): ' "$texto" "$nombre" >&2
    IFS= read -rs valor || valor=""
    printf '\n' >&2
    printf -v "$nombre" '%s' "$valor"
    export "${nombre?}"
  fi
}
