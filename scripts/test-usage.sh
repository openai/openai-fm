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

# Run the exact production preflight as a restricted role on this cluster.
query "CREATE ROLE fm_app;
       CREATE TABLE public.shares (id uuid PRIMARY KEY);
       REVOKE EXECUTE ON FUNCTION public.fm_reserve(text,int,int) FROM PUBLIC;
       GRANT SELECT, INSERT ON public.shares TO fm_app;
       GRANT SELECT, INSERT ON public.tts_usage_limits TO fm_app"
readiness() {
  query "SET ROLE fm_app; $(cat scripts/check-usage.sql)"
}
test "$(readiness)" = f
query "GRANT EXECUTE ON FUNCTION public.fm_reserve(text,int,int) TO fm_app"
test "$(readiness)" = f
query "GRANT UPDATE ON public.tts_usage_limits TO fm_app"
test "$(readiness)" = t
query "ALTER FUNCTION public.fm_reserve(text,int,int) STRICT"
test "$(readiness)" = f
query "ALTER FUNCTION public.fm_reserve(text,int,int) CALLED ON NULL INPUT"
test "$(readiness)" = t
query "CREATE SCHEMA fm_app AUTHORIZATION fm_app;
       CREATE TABLE fm_app.shares (id uuid PRIMARY KEY);
       GRANT SELECT ON fm_app.shares TO fm_app"
test "$(readiness)" = f
query "GRANT INSERT ON fm_app.shares TO fm_app"
test "$(readiness)" = t
query "REVOKE EXECUTE ON FUNCTION public.fm_reserve(text,int,int) FROM fm_app"
test "$(readiness)" = f
query "DROP FUNCTION public.fm_reserve(text,int,int)"
test -z "$(readiness)"
query "CREATE FUNCTION public.fm_reserve(text,int,int) RETURNS SETOF text
       LANGUAGE sql AS 'SELECT NULL::text';
       GRANT EXECUTE ON FUNCTION public.fm_reserve(text,int,int) TO fm_app"
test "$(readiness)" = f
echo 'Quota function and runtime permission checks passed.'
