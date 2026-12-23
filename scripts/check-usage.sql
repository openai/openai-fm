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
  AND has_table_privilege('public.tts_usage_limits', 'SELECT')
  AND has_table_privilege('public.tts_usage_limits', 'INSERT')
  AND has_table_privilege('public.tts_usage_limits', 'UPDATE')
  -- The share handler resolves this table on the runtime role's search path.
  AND has_table_privilege('shares', 'SELECT')
  AND has_table_privilege('shares', 'INSERT') AS ready
FROM pg_catalog.pg_proc p
WHERE p.oid = to_regprocedure('public.fm_reserve(text,integer,integer)');
