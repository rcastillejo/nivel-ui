#!/usr/bin/env bash
# Genera las claves de los avisos (VAPID) y las reparte en producción. Lo corre el
# Action .github/workflows/vapid-rotar.yml. Guía: docs/avisos-push.md.
#
# Pasos, en este orden:
#   1. Valida las entradas sin llamar a nada.
#   2. Lee solo los NOMBRES de los secretos de Supabase y las variables de Vercel. Si
#      ya hay claves, se niega a cambiarlas salvo con ROTAR_CONFIRMACION=ROTAR.
#   3. Genera un par P-256 nuevo con node (base64url: pública de 65 bytes, privada de 32).
#   4. Guarda la pública en Vercel (NEXT_PUBLIC_VAPID_PUBLIC_KEY, solo Production).
#   5. Guarda VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY y VAPID_SUBJECT en Supabase.
#   6. Redespliega producción en Vercel (la pública se compila en la app) y espera.
#
# Entradas (variables de entorno):
#   SUPABASE_ACCESS_TOKEN  token de acceso de Supabase
#   SUPABASE_PROJECT_ID    ref del proyecto de producción
#   VERCEL_TOKEN           token de Vercel con acceso al proyecto
#   VAPID_SUBJECT          contacto del remitente: mailto:correo o https://sitio
#   ROTAR_CONFIRMACION     ROTAR para cambiar claves que ya existen (opcional)
# Valores que se pueden cambiar: VERCEL_PROJECT, VERCEL_TEAM_SLUG,
#   VAPID_ESPERA_SEGUNDOS, VAPID_INTENTOS.
#
# Seguridad: la privada nunca se imprime (en Actions se enmascara antes de usarla), nunca
# va como argumento de un comando y nunca se escribe en disco. Los tokens viajan en un
# archivo de configuración de curl privado (staging-lib.sh). Nada de `set -x`.
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=scripts/staging-lib.sh
source "$here/staging-lib.sh"

VERCEL_PROJECT=${VERCEL_PROJECT:-nivel-ui}
VERCEL_TEAM_SLUG=${VERCEL_TEAM_SLUG:-ricardocastillejo-2326s-projects}
SUPABASE_API=${SUPABASE_API_URL:-https://api.supabase.com}
VERCEL_API=${VERCEL_API_URL:-https://api.vercel.com}
ESPERA_SEGUNDOS=${VAPID_ESPERA_SEGUNDOS:-10}
ESPERA_INTENTOS=${VAPID_INTENTOS:-90}
CLAVE_VERCEL=NEXT_PUBLIC_VAPID_PUBLIC_KEY

fallar() {
  echo "✗ $*" >&2
  exit 1
}

fallar_http() {
  fallar "No se pudo $1 (HTTP $(staging_http_status))."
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
vercel=${VERCEL_TOKEN:-}
subject=${VAPID_SUBJECT:-}
confirmacion=${ROTAR_CONFIRMACION:-}

staging_token_valido "$token" || fallar "Falta SUPABASE_ACCESS_TOKEN o no tiene forma de token."
staging_ref_valido "$ref" || fallar "SUPABASE_PROJECT_ID no tiene forma de ref de Supabase (20 letras minúsculas)."
staging_token_valido "$vercel" || fallar "Falta VERCEL_TOKEN o no tiene forma de token."
remitente_valido "$subject" ||
  fallar "VAPID_SUBJECT debe ser mailto:correo o https://sitio, sin espacios (variable del repositorio en GitHub)."
[[ "$ESPERA_SEGUNDOS" =~ ^[0-9]+$ && "$ESPERA_INTENTOS" =~ ^[1-9][0-9]*$ ]] ||
  fallar "VAPID_ESPERA_SEGUNDOS y VAPID_INTENTOS deben ser números."

staging_tmp_init

# --- 2. ¿Ya hay claves? (solo nombres) ----------------------------------------------

secretos=$(staging_http GET "$SUPABASE_API/v1/projects/$ref/secrets" "$token" | jq -r '.[].name') ||
  fallar_http "leer los nombres de los secretos de Supabase"
envs=$(staging_http GET "$VERCEL_API/v10/projects/$VERCEL_PROJECT/env?slug=$VERCEL_TEAM_SLUG" "$vercel") ||
  fallar_http "leer las variables de Vercel"

# Variables de Vercel con esta clave que alcanzan producción: nombre, destinos e integración.
en_produccion=$(KEY="$CLAVE_VERCEL" jq -c '[.envs[] | select(.key == env.KEY)
  | {target: ((.target // []) | if type == "array" then . else [.] end), integracion: (.configurationId != null)}
  | select(.target | index("production") != null)]' <<<"$envs")

if [[ $(jq '[.[] | select(.integracion)] | length' <<<"$en_produccion") != 0 ]]; then
  fallar "$CLAVE_VERCEL de Vercel la administra una integración; este script no puede cambiarla. Revísala en el panel de Vercel."
fi
if [[ $(jq '[.[] | select(.target != ["production"])] | length' <<<"$en_produccion") != 0 ]]; then
  fallar "$CLAVE_VERCEL de Vercel se comparte entre Production y otros ambientes. Sepárala en el panel (una solo para Production) y corre de nuevo."
fi

existentes=""
grep -qx VAPID_PUBLIC_KEY <<<"$secretos" && existentes+=" VAPID_PUBLIC_KEY (Supabase)"
grep -qx VAPID_PRIVATE_KEY <<<"$secretos" && existentes+=" VAPID_PRIVATE_KEY (Supabase)"
[[ $(jq length <<<"$en_produccion") != 0 ]] && existentes+=" $CLAVE_VERCEL (Vercel)"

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

# --- 4. Vercel ------------------------------------------------------------------------

KEY="$CLAVE_VERCEL" VALOR="$publica" \
  jq -n '{key: env.KEY, value: env.VALOR, type: "encrypted", target: ["production"]}' |
  staging_http POST "$VERCEL_API/v10/projects/$VERCEL_PROJECT/env?upsert=true&slug=$VERCEL_TEAM_SLUG" "$vercel" >/dev/null ||
  fallar_http "guardar $CLAVE_VERCEL en Vercel. No se tocó Supabase"
echo "✓ $CLAVE_VERCEL guardada en Vercel (Production)."

# --- 5. Supabase ----------------------------------------------------------------------

if ! PUB="$publica" PRIV="$privada" SUBJ="$subject" \
  jq -n '[{name: "VAPID_PUBLIC_KEY", value: env.PUB}, {name: "VAPID_PRIVATE_KEY", value: env.PRIV},
          {name: "VAPID_SUBJECT", value: env.SUBJ}]' |
  staging_http POST "$SUPABASE_API/v1/projects/$ref/secrets" "$token" >/dev/null; then
  privada=""
  fallar "No se pudieron guardar los secretos en Supabase (HTTP $(staging_http_status)). Vercel ya tiene la pública nueva pero no se redesplegó; ejecuta de nuevo con la confirmación ROTAR."
fi
privada=""
echo "✓ VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY y VAPID_SUBJECT guardados en Supabase."

# --- 6. Redespliegue ----------------------------------------------------------------------

proyecto=$(staging_http GET "$VERCEL_API/v9/projects/$VERCEL_PROJECT?slug=$VERCEL_TEAM_SLUG" "$vercel" | jq -r '.id // empty') ||
  fallar_http "leer el proyecto de Vercel"
[[ -n "$proyecto" ]] || fallar "Vercel no devolvió el id del proyecto $VERCEL_PROJECT."
ultimo=$(staging_http GET "$VERCEL_API/v6/deployments?projectId=$proyecto&target=production&state=READY&limit=1&slug=$VERCEL_TEAM_SLUG" "$vercel" |
  jq -r '.deployments[0].uid // empty') || fallar_http "leer el último despliegue de producción"
[[ -n "$ultimo" ]] || fallar "No hay un despliegue de producción listo para redesplegar. Despliega desde el panel de Vercel."

nuevo=$(NAME="$VERCEL_PROJECT" ID="$ultimo" jq -n '{name: env.NAME, deploymentId: env.ID, target: "production"}' |
  staging_http POST "$VERCEL_API/v13/deployments?forceNew=1&slug=$VERCEL_TEAM_SLUG" "$vercel" | jq -r '.id // empty') ||
  fallar_http "redesplegar producción en Vercel. Las claves ya están guardadas: redespliega desde el panel"
[[ -n "$nuevo" ]] || fallar "Vercel no devolvió el despliegue nuevo. Redespliega desde el panel."
echo "· Redespliegue de producción iniciado ($nuevo)."

estado=""
for ((intento = 1; intento <= ESPERA_INTENTOS; intento++)); do
  estado=$(staging_http GET "$VERCEL_API/v13/deployments/$nuevo?slug=$VERCEL_TEAM_SLUG" "$vercel" | jq -r '.readyState // empty') ||
    fallar_http "leer el estado del despliegue $nuevo"
  case "$estado" in
    READY)
      echo "✓ Producción redesplegada y lista. En el celular, abre la app y toca «Activar avisos»."
      exit 0
      ;;
    ERROR | CANCELED) fallar "El despliegue $nuevo terminó en $estado. Revísalo en el panel de Vercel; las claves ya están guardadas." ;;
  esac
  sleep "$ESPERA_SEGUNDOS"
done
fallar "El despliegue $nuevo sigue en ${estado:-espera} tras $ESPERA_INTENTOS intentos. Revísalo en el panel de Vercel; las claves ya están guardadas."
