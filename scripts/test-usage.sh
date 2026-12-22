#!/usr/bin/env bash
# Exercise the production SQL on a disposable cluster. Never use POSTGRES_URL.
set -euo pipefail
PATH="$(pg_config --bindir):$PATH"
unset PGSERVICE PGHOSTADDR PGOPTIONS
PGHOST="$(mktemp -d /tmp/fm-sql.XXXXXXXX)"
export PGHOST PGDATABASE=postgres PGUSER=fm_test PGPORT=54001
trap 'pg_ctl -D "$PGHOST/data" -m fast -w stop || true; rm -rf -- "$PGHOST"' EXIT
initdb -D "$PGHOST/data" -U "$PGUSER" --no-locale -A trust >/dev/null
pg_ctl -D "$PGHOST/data" -l "$PGHOST/log" -o "-k $PGHOST -p $PGPORT -c listen_addresses=" -w start
psql -X -v ON_ERROR_STOP=1 -f src/hosted/usage.sql
query() { psql -X -v ON_ERROR_STOP=1 -qAtc "$1"; }

query "INSERT INTO tts_usage_limits (ip_hash, action, window_start, count)
       VALUES ('existing', 'generation', date_trunc('day', now(), 'UTC'), 2)"
psql -X -v ON_ERROR_STOP=1 -f src/hosted/usage.sql
test "$(query "SELECT fm_reserve('existing', 2, 3)")" = generation
test "$(query "SELECT count(*) FROM tts_usage_limits WHERE action = 'download'")" = 0

for i in {1..16}; do
  query "SELECT fm_reserve('race', 5, NULL)" > "$PGHOST/$i.out" &
done
wait
test "$(grep -hxc allowed "$PGHOST"/*.out | grep -cx 1)" = 5
test "$(grep -hxc generation "$PGHOST"/*.out | grep -cx 1)" = 11
test "$(query "SELECT fm_reserve('race', NULL, 1)")" = allowed
test "$(query "SELECT fm_reserve('race', NULL, 1)")" = download
test "$(query "SELECT count FROM tts_usage_limits WHERE ip_hash = 'race' AND action = 'generation'")" = 5
echo 'Quota concurrency, rollback and migration checks passed.'
