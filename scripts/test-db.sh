#!/usr/bin/env bash
# Prueba las migraciones SQL contra un Postgres desechable.
#
# Uso:
#   TEST_DATABASE_URL=postgres://postgres@localhost:5432/postgres npm run test:db
#
# Crea una base temporal, aplica supabase/tests/bootstrap.sql, todas las
# migraciones en orden (cada una en su transacción, como `supabase db push`) y luego cada supabase/tests/*.test.sql. Un test falla
# lanzando una excepción (ASSERT o RAISE), lo que detiene psql con error.
# Al terminar borra la base temporal. Nunca apuntar a producción.
set -euo pipefail

: "${TEST_DATABASE_URL:?Define TEST_DATABASE_URL con la URL de un Postgres de pruebas}"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB="nivel_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1)

"${PSQL[@]}" "$TEST_DATABASE_URL" -c "CREATE DATABASE $DB"
trap '"${PSQL[@]}" "$TEST_DATABASE_URL" -c "DROP DATABASE IF EXISTS $DB WITH (FORCE)" >/dev/null' EXIT

# Misma base, otro nombre de base de datos en la URL
TARGET="$("${PSQL[@]}" "$TEST_DATABASE_URL" -tAc "SELECT 1" >/dev/null && python3 - "$TEST_DATABASE_URL" "$DB" <<'PY'
import sys, urllib.parse as u
url, db = sys.argv[1], sys.argv[2]
p = u.urlsplit(url)
print(u.urlunsplit((p.scheme, p.netloc, '/' + db, p.query, p.fragment)))
PY
)"

"${PSQL[@]}" "$TARGET" -f "$ROOT/supabase/tests/bootstrap.sql"

# supabase/tests/before/<migración>.sql, si existe, carga datos previos a esa
# migración (p. ej. filas como las de producción para probar un backfill).
for f in "$ROOT"/supabase/migrations/*.sql; do
  before="$ROOT/supabase/tests/before/$(basename "$f")"
  if [ -f "$before" ]; then
    "${PSQL[@]}" "$TARGET" -f "$before"
  fi
  "${PSQL[@]}" "$TARGET" --single-transaction -f "$f"
done
echo "Migraciones aplicadas"

shopt -s nullglob
status=0
for t in "$ROOT"/supabase/tests/*.test.sql; do
  if "${PSQL[@]}" "$TARGET" -f "$t"; then
    echo "PASS $(basename "$t")"
  else
    echo "FAIL $(basename "$t")"
    status=1
  fi
done
exit $status
