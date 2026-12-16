#!/usr/bin/env bash
# Genera las claves de los avisos (VAPID) y las guarda en Supabase. Lo corre el Action
# .github/workflows/vapid-rotar.yml. Guía: docs/avisos-push.md.
#
# La app pide la clave pública a la función `notices` de Supabase (claves hito 3), así que
# no se toca Vercel ni hay que redesplegar.
#
# Pasos, en este orden:
#   1. Valida las entradas sin llamar a nada.
#   2. Lee solo los NOMBRES de los secretos de Supabase. Si ya hay claves, se niega a
#      cambiarlas salvo con ROTAR_CONFIRMACION=ROTAR.
#   3. Genera un par P-256 nuevo con node (base64url: pública de 65 bytes, privada de 32).
#   4. Guarda VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY y VAPID_SUBJECT en Supabase.
#
# Entradas (variables de entorno):
#   SUPABASE_ACCESS_TOKEN  token de acceso de Supabase
#   SUPABASE_PROJECT_ID    ref del proyecto de producción
#   VAPID_SUBJECT          contacto del remitente: un correo (se le agrega mailto:),
#                          mailto:correo o https://sitio
#   ROTAR_CONFIRMACION     ROTAR para cambiar claves que ya existen (opcional)
#
# Seguridad: la privada nunca se imprime (en Actions se enmascara antes de usarla), nunca
# va como argumento de un comando y nunca se escribe en disco. El token viaja en un
# archivo de configuración de curl privado (staging-lib.sh). Nada de `set -x`.
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=scripts/staging-lib.sh
source "$here/staging-lib.sh"

SUPABASE_API=${SUPABASE_API_URL:-https://api.supabase.com}

fallar() {
  echo "✗ $*" >&2
  exit 1
}

fallar_http() {
  fallar "No se pudo $1 (HTTP $(staging_http_status))."
}

# Un correo escrito solo pasa a mailto:correo; quita espacios al inicio y al final.
normalizar_remitente() {
  local valor=$1
  valor=${valor#"${valor%%[![:space:]]*}"}
  valor=${valor%"${valor##*[![:space:]]}"}
  if [[ "$valor" != mailto:* && "$valor" != *://* && "$valor" == *@* ]]; then
    valor="mailto:$valor"
  fi
  printf '%s' "$valor"
}

# Devuelve 0 si el remitente es mailto:correo o una URL https sin espacios ni comillas.
remitente_valido() {
  local valor=$1
  if [[ "$valor" == mailto:* ]]; then
    staging_correo_valido "${valor#mailto:}"
    return
  fi
  [[ "$valor" == https://?* && "$valor" != *[!ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._~:/-]* ]]
}

# --- 1. Entradas ------------------------------------------------------------------

token=${SUPABASE_ACCESS_TOKEN:-}
ref=${SUPABASE_PROJECT_ID:-}
subject=$(normalizar_remitente "${VAPID_SUBJECT:-}")
confirmacion=${ROTAR_CONFIRMACION:-}

staging_token_valido "$token" || fallar "Falta SUPABASE_ACCESS_TOKEN o no tiene forma de token."
staging_ref_valido "$ref" || fallar "SUPABASE_PROJECT_ID no tiene forma de ref de Supabase (20 letras minúsculas)."
remitente_valido "$subject" ||
  fallar "El contacto debe ser un correo (o mailto:correo, o https://sitio), sin espacios."

staging_tmp_init

# --- 2. ¿Ya hay claves? (solo nombres) ------------------------------------------------

secretos=$(staging_http GET "$SUPABASE_API/v1/projects/$ref/secrets" "$token" | jq -r '.[].name') ||
  fallar_http "leer los nombres de los secretos de Supabase"

existentes=""
grep -qx VAPID_PUBLIC_KEY <<<"$secretos" && existentes+=" VAPID_PUBLIC_KEY (Supabase)"
grep -qx VAPID_PRIVATE_KEY <<<"$secretos" && existentes+=" VAPID_PRIVATE_KEY (Supabase)"

if [[ -n "$existentes" ]]; then
  if [[ "$confirmacion" != ROTAR ]]; then
    fallar "Ya hay claves:$existentes. Cambiarlas obliga a cada celular a tocar «Activar avisos» otra vez. Si es lo que quieres, ejecuta de nuevo con la confirmación ROTAR."
  fi
  echo "· Ya había claves:$existentes. Se cambian por la confirmación ROTAR."
else
  echo "· No hay claves todavía: se crean por primera vez."
fi

# --- 3. Par nuevo ---------------------------------------------------------------------

publica=""
privada=""
{ IFS= read -r publica && IFS= read -r privada; } < <(node -e '
  const ecdh = require("crypto").createECDH("prime256v1");
  ecdh.generateKeys();
  const p = ecdh.getPrivateKey();
  const privada = Buffer.concat([Buffer.alloc(32 - p.length), p]);
  process.stdout.write(ecdh.getPublicKey().toString("base64url") + "\n" + privada.toString("base64url") + "\n");
') || true
[[ ${#publica} -eq 87 && ${#privada} -eq 43 ]] || fallar "No se pudo generar el par de claves."
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then
  echo "::add-mask::$privada"
fi
echo "✓ Par nuevo generado. La pública termina en …${publica: -8}."

# --- 4. Supabase ----------------------------------------------------------------------

if ! PUB="$publica" PRIV="$privada" SUBJ="$subject" \
  jq -n '[{name: "VAPID_PUBLIC_KEY", value: env.PUB}, {name: "VAPID_PRIVATE_KEY", value: env.PRIV},
          {name: "VAPID_SUBJECT", value: env.SUBJ}]' |
  staging_http POST "$SUPABASE_API/v1/projects/$ref/secrets" "$token" >/dev/null; then
  privada=""
  fallar "No se pudieron guardar los secretos en Supabase (HTTP $(staging_http_status)). No se cambió nada; ejecuta de nuevo."
fi
privada=""
echo "✓ VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY y VAPID_SUBJECT guardados en Supabase."
echo "✓ Listo. La app pide la clave a Supabase, así que no hay que tocar Vercel. En unos minutos, abre la app en el celular y toca «Activar avisos»."
