#!/usr/bin/env bash
# Apply migrations to a local isolated database and run RLS tests.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB_NAME="${RLS_TEST_DB:-vistoly_rls_isolation}"
PSQL=(sudo -u postgres psql -v ON_ERROR_STOP=1)

"${PSQL[@]}" -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${DB_NAME}' and pid <> pg_backend_pid();" >/dev/null
"${PSQL[@]}" -c "drop database if exists ${DB_NAME};"
"${PSQL[@]}" -c "create database ${DB_NAME};"

run_sql() {
  local output
  output="$("${PSQL[@]}" -d "${DB_NAME}" -f "$1")"
  printf '%s\n' "${output}"
  if printf '%s\n' "${output}" | grep -Eq 'not ok|Looks like you'; then
    echo "pgTAP failure in $1" >&2
    exit 1
  fi
}

run_sql "${ROOT}/supabase/tests/local_supabase_bootstrap.sql"

for migration in "${ROOT}"/supabase/migrations/*.sql; do
  echo "Applying $(basename "${migration}")"
  run_sql "${migration}"
done

echo "Running existing RLS suites"
run_sql "${ROOT}/supabase/tests/rls_fase1.sql"
run_sql "${ROOT}/supabase/tests/rls_phase3_groups_agencies.sql"
run_sql "${ROOT}/supabase/tests/consent.sql"

echo "Running data-isolation suite"
run_sql "${ROOT}/supabase/tests/rls_data_isolation.sql"

echo "RLS isolation tests passed"
