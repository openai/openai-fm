-- Apply once as the database owner. Preserve any existing counters.
CREATE TABLE IF NOT EXISTS public.tts_usage_limits (
  ip_hash text NOT NULL,
  action text NOT NULL,
  window_start timestamptz NOT NULL,
  count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ip_hash, action, window_start)
);

-- One HTTP query reserves both actions or neither. NULL skips a counter.
CREATE OR REPLACE FUNCTION public.fm_reserve(
  client_hash text, daily integer, weekly integer
) RETURNS text LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog
SET lock_timeout = '1s'
AS $$
DECLARE
  bucket record;
BEGIN
  FOR bucket IN
    SELECT * FROM (VALUES
      ('generation', daily, date_trunc('day', now(), 'UTC')),
      ('download', weekly, date_trunc('week', now(), 'UTC'))
    ) AS limits(kind, maximum, starts)
    WHERE maximum IS NOT NULL ORDER BY kind
  LOOP
    INSERT INTO public.tts_usage_limits AS usage (ip_hash, action, window_start, count)
    VALUES (client_hash, bucket.kind, bucket.starts, 1)
    ON CONFLICT (ip_hash, action, window_start) DO UPDATE
      SET count = usage.count + 1, updated_at = now()
      WHERE usage.count < bucket.maximum;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'FM001', MESSAGE = bucket.kind;
    END IF;
  END LOOP;
  RETURN 'allowed';
EXCEPTION WHEN SQLSTATE 'FM001' THEN
  -- PostgreSQL rolls back both writes before entering this handler.
  RETURN SQLERRM;
END;
$$;
