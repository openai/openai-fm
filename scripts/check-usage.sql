-- Run as the pooled application role. Check the reservation path without
-- reading client rows or consuming any allowance.
SELECT
  NOT current_setting('transaction_read_only')::boolean
  AND has_schema_privilege('public', 'USAGE')
  AND has_function_privilege(p.oid, 'EXECUTE')
  AND NOT p.prosecdef
  -- Single-action reservations pass NULL for the other counter.
  AND p.prokind = 'f' AND NOT p.proisstrict AND NOT p.proretset
  AND p.prorettype = 'text'::regtype
  -- Column checks include table grants. Check each operation separately
  -- since a comma-separated privilege list succeeds if *any* one is granted.
  AND (SELECT bool_and(
         has_column_privilege('public.tts_usage_limits', col, 'SELECT') AND
         has_column_privilege('public.tts_usage_limits', col, 'INSERT'))
       FROM (VALUES ('ip_hash'), ('action'), ('window_start'), ('count')) AS required(col))
  AND has_column_privilege('public.tts_usage_limits', 'count', 'UPDATE')
  AND has_column_privilege('public.tts_usage_limits', 'updated_at', 'UPDATE')
  -- The share handler resolves this table on the runtime role's search path.
  AND (SELECT bool_and(
         has_column_privilege('shares', col, 'SELECT') AND
         has_column_privilege('shares', col, 'INSERT'))
       FROM (VALUES ('id'), ('input'), ('prompt'), ('voice')) AS required(col)) AS ready
FROM pg_catalog.pg_proc p
WHERE p.oid = to_regprocedure('public.fm_reserve(text,integer,integer)');
