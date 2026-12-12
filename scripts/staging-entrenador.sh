#!/usr/bin/env bash
# Da el rol de entrenador al usuario de prueba de staging. Lo corre el workflow de
# staging (supabase-staging.yml) después de aplicar las migraciones. Si el usuario
# todavía no entró nunca, no hace nada: basta con entrar una vez en una preview y
# volver a correr el workflow. Correrlo varias veces no duplica nada.
#
# Entradas: STAGING_SUPABASE_PROJECT_ID, STAGING_SUPABASE_ACCESS_TOKEN,
#   STAGING_TRAINER_EMAIL (si está vacío no hace nada) y el ref de producción en
#   PRODUCTION_SUPABASE_PROJECT_ID (obligatorio) y SUPABASE_PROJECT_ID (opcional),
#   para negarse a tocar producción.
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=scripts/staging-lib.sh
source "$here/staging-lib.sh"

SUPABASE_API=${SUPABASE_API_URL:-https://api.supabase.com}
correo=${STAGING_TRAINER_EMAIL:-}
ref=${STAGING_SUPABASE_PROJECT_ID:-}
token=${STAGING_SUPABASE_ACCESS_TOKEN:-}
prod=${PRODUCTION_SUPABASE_PROJECT_ID:-}
prod_secreto=${SUPABASE_PROJECT_ID:-}

if [[ -z "$correo" ]]; then
  echo "::notice::Sin STAGING_TRAINER_EMAIL: no hay entrenador de prueba que preparar."
  exit 0
fi
if ! staging_correo_valido "$correo"; then
  echo "::error::STAGING_TRAINER_EMAIL no parece un correo válido."
  exit 1
fi
if [[ -z "$prod" ]]; then
  echo "::error::Falta la variable PRODUCTION_SUPABASE_PROJECT_ID; sin ella no se puede comprobar que esto no es producción."
  exit 1
fi
if [[ -z "$ref" || "$ref" == "$prod" || ( -n "$prod_secreto" && "$ref" == "$prod_secreto" ) ]]; then
  echo "::error::El ref de staging falta o es el de producción. No se toca producción."
  exit 1
fi
if ! staging_ref_valido "$ref"; then
  echo "::error::STAGING_SUPABASE_PROJECT_ID no tiene la forma de un ref de Supabase (20 letras minúsculas)."
  exit 1
fi
if [[ -z "$token" ]]; then
  echo "::error::Falta STAGING_SUPABASE_ACCESS_TOKEN."
  exit 1
fi
if ! staging_token_valido "$token"; then
  echo "::error::STAGING_SUPABASE_ACCESS_TOKEN no parece un token."
  exit 1
fi

# El correo ya pasó la validación (sin comillas), así que va seguro como literal.
# Solo cuenta un usuario con el correo confirmado (Google lo confirma al entrar), para
# que nadie se registre con ese correo sin confirmarlo y reciba el rol.
sql="with usuario as (
  select id, email,
         coalesce(nullif(raw_user_meta_data->>'full_name', ''), split_part(email, '@', 1)) as nombre
  from auth.users
  where lower(email) = lower('$correo') and email_confirmed_at is not null
  order by created_at
  limit 1
), entrenador as (
  insert into public.trainers (user_id, name, email)
  select u.id, u.nombre, u.email from usuario u
  where not exists (select 1 from public.trainers t where t.user_id = u.id)
  returning id
), rol as (
  update public.user_profiles p set role = 'trainer'
  from usuario u
  where p.id = u.id and p.role is distinct from 'trainer'
  returning p.id
)
select (select count(*) from usuario) as usuarios,
       (select count(*) from entrenador) as entrenadores_nuevos,
       (select count(*) from rol) as roles_cambiados;"

staging_tmp_init
if ! respuesta=$(SQL="$sql" jq -n '{query: env.SQL}' |
  staging_http POST "$SUPABASE_API/v1/projects/$ref/database/query" "$token"); then
  echo "::error::No se pudo preparar el entrenador de prueba (HTTP $(staging_http_status))."
  exit 1
fi

usuarios=$(jq -r '.[0].usuarios // 0' <<<"$respuesta")
if [[ "$usuarios" == 0 ]]; then
  echo "::notice::El entrenador de prueba todavía no entró nunca. Que entre una vez con Google en una preview y vuelve a correr este workflow."
  exit 0
fi
nuevos=$(jq -r '.[0].entrenadores_nuevos // 0' <<<"$respuesta")
roles=$(jq -r '.[0].roles_cambiados // 0' <<<"$respuesta")
if [[ "$nuevos" == 0 && "$roles" == 0 ]]; then
  echo "::notice::El entrenador de prueba ya estaba listo."
else
  echo "::notice::Entrenador de prueba listo."
fi
