#!/usr/bin/env bash
# Applies every migration to an empty Postgres and runs the tests in this folder. Used by CI; locally:
#   PGHOST=localhost PGUSER=postgres PGPASSWORD=postgres supabase/tests/run-local.sh
# It creates (and first drops) a database called alarm_calendar_test on that server, nothing else.
set -euo pipefail
cd "$(dirname "$0")/.."

export PGOPTIONS='--client-min-messages=warning'
psql -qX -v ON_ERROR_STOP=1 -d postgres -c 'drop database if exists alarm_calendar_test' -c 'create database alarm_calendar_test'
run() { psql -qX -v ON_ERROR_STOP=1 -d alarm_calendar_test "$@"; }

run -f tests/local-setup.sql
for migration in migrations/*.sql; do
  echo "applying ${migration#migrations/}"
  run --single-transaction -f "$migration"
done

failed=0
for test in tests/security_checks.sql tests/*.test.sql; do
  # Every check is a row that ends in PASS or FAIL (or t / f for the wallet tests).
  output=$(run -At -f "$test")
  bad=$(printf '%s\n' "$output" | grep -E '\|(FAIL|f)$' || true)
  total=$(printf '%s\n' "$output" | grep -cE '\|(PASS|FAIL|t|f)$' || true)
  if [ -n "$bad" ] || [ "$total" -eq 0 ]; then
    echo "$test: FAILED"
    printf '%s\n' "$bad"
    failed=1
  else
    echo "$test: $total checks pass"
  fi
done
exit "$failed"
